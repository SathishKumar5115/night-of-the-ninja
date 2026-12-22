import {
  applyAction,
  chooseBotAction,
  createInitialGameState,
  playerNeedsAction,
  projectStateForPlayer,
  type GameState,
} from '@notn/engine';
import {
  ClientMessageSchema,
  type RoomRegistryStatus,
  type RoomSettings,
  type ServerMessage,
  type TestTableMeta,
  type TestTableSeatInfo,
  type WaitingGuestInfo,
} from '@notn/shared';
import type { MatchPlayerStatCommit } from './accounts-service.js';
import { generateRejoinCode, normalizeRejoinCode } from './room-code.js';
import type { RoomRegistryMember, RoomRegistrySnapshot } from './room-registry.js';

export interface RoomStorageAdapter {
  get<T>(key: string): Promise<T | undefined>;
  put<T>(key: string, value: T): Promise<void>;
  setAlarm(timestampMs: number): Promise<void>;
  deleteAlarm(): Promise<void>;
}

export interface ConnectionMeta {
  playerId: string | null;
  sessionToken: string | null;
  guestName?: string | null;
  /** Verified logged-in account ID (from HttpOnly session cookie; never trusted from client payload) */
  accountId?: string | null;
  accountDisplayName?: string | null;
  accountAvatarStandee?: number | null;
  /** Admin test tables only: which seat this connection is currently viewing/acting as */
  actingAsPlayerId?: string | null;
}

export interface RoomConnection {
  id: string;
  send(payload: string): void;
  close(code?: number, reason?: string): void;
  getMeta(): ConnectionMeta | null;
  setMeta(meta: ConnectionMeta): void;
}

export interface TestTableLifecycleState {
  enabled: boolean;
  ownerAccountId: string | null;
  ownerSessionToken: string | null;
  ownerPlayerId: string | null;
  botPlayerIds: string[];
  manualBotIds: string[];
  botRngSeed: number;
}

export interface RoomLifecycleState {
  created: boolean;
  status: 'ACTIVE' | 'EXPIRED' | 'CLOSED';
  kickedTokens: string[];
  kickedAccountIds: string[];
  lastActivityAt: number;
  allDisconnectedSince: number | null;
  expireAt: number | null;
  testTable?: TestTableLifecycleState;
}

export interface RoomHostOptions {
  roomCode: string;
  storage: RoomStorageAdapter;
  getConnections: () => Iterable<RoomConnection>;
  now?: () => number;
  seed?: number;
  settings?: Partial<RoomSettings>;
  /** When true, reject connections unless markCreated() was called (prevents phantom rooms on typo'd codes) */
  requireCreated?: boolean;
  /** Expiry window when an empty LOBBY has zero connected sockets (default: 15 min) */
  emptyLobbyExpireMs?: number;
  /** Expiry window when an empty IN_PROGRESS room has zero connected sockets (default: 30 min) */
  emptyGameExpireMs?: number;
  /** Expiry window when a GAME_OVER room has zero connected sockets (default: 10 min) */
  gameOverExpireMs?: number;
  /** Optional check enforcing one active room per account/browser */
  onCheckActiveRoom?: (opts: {
    accountId: string | null;
    sessionToken: string;
  }) => Promise<string | null> | string | null;
  /** Called on state/connection updates to keep the D1 room registry in sync (public info ONLY) */
  onRegistrySync?: (snapshot: RoomRegistrySnapshot) => Promise<void> | void;
  /** Called once when the match reaches GAME_OVER to persist logged-in players' stats */
  onGameOver?: (commits: MatchPlayerStatCommit[]) => Promise<void> | void;
}

const STORAGE_KEY_STATE = 'gameState';
const STORAGE_KEY_SESSIONS = 'sessions';
const STORAGE_KEY_REJOIN_CODES = 'rejoinCodes';
const STORAGE_KEY_ACCOUNT_SEATS = 'accountSeats';
const STORAGE_KEY_STATS_RECORDED = 'statsRecorded';
const STORAGE_KEY_LIFECYCLE = 'roomLifecycle';

const DEFAULT_EMPTY_LOBBY_EXPIRE_MS = 15 * 60 * 1000;
const DEFAULT_EMPTY_GAME_EXPIRE_MS = 30 * 60 * 1000;
const DEFAULT_GAME_OVER_EXPIRE_MS = 10 * 60 * 1000;

const SERVER_ONLY_ACTION_TYPES = new Set([
  'JOIN_PLAYER',
  'SET_CONNECTION',
  'ADVANCE_TIMEOUT',
]);

function randomSeed(): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0]! || 1337;
}

function sendMsg(conn: RoomConnection, msg: ServerMessage): void {
  try {
    conn.send(JSON.stringify(msg));
  } catch {
    // One dead/half-closed socket must never abort broadcasts to other players in the room
  }
}

/**
 * Authoritative room controller shared between the Cloudflare Durable Object
 * (`GameRoom`) and deterministic in-memory server tests.
 */
export class RoomHost {
  private readonly roomCode: string;
  private readonly storage: RoomStorageAdapter;
  private readonly getConnections: () => Iterable<RoomConnection>;
  private readonly now: () => number;
  private readonly initialSeed?: number;
  private readonly initialSettings?: Partial<RoomSettings>;
  private readonly requireCreated: boolean;
  private readonly emptyLobbyExpireMs: number;
  private readonly emptyGameExpireMs: number;
  private readonly gameOverExpireMs: number;
  private readonly onCheckActiveRoom?: RoomHostOptions['onCheckActiveRoom'];
  private readonly onRegistrySync?: RoomHostOptions['onRegistrySync'];
  private readonly onGameOver?: (commits: MatchPlayerStatCommit[]) => Promise<void> | void;

  private loaded = false;
  private state!: GameState;
  private tokenToPlayerId: Record<string, string> = {};
  private rejoinCodeToPlayerId: Record<string, string> = {};
  private accountIdToPlayerId: Record<string, string> = {};
  private statsRecorded = false;
  private lifecycle!: RoomLifecycleState;
  private stalledAlarmRunTimestamps: number[] = [];
  private totalAlarmRunTimestamps: number[] = [];

  constructor(options: RoomHostOptions) {
    this.roomCode = options.roomCode.toUpperCase();
    this.storage = options.storage;
    this.getConnections = options.getConnections;
    this.now = options.now ?? (() => Date.now());
    this.initialSeed = options.seed;
    this.initialSettings = options.settings;
    this.requireCreated = options.requireCreated ?? false;
    this.emptyLobbyExpireMs = options.emptyLobbyExpireMs ?? DEFAULT_EMPTY_LOBBY_EXPIRE_MS;
    this.emptyGameExpireMs = options.emptyGameExpireMs ?? DEFAULT_EMPTY_GAME_EXPIRE_MS;
    this.gameOverExpireMs = options.gameOverExpireMs ?? DEFAULT_GAME_OVER_EXPIRE_MS;
    this.onCheckActiveRoom = options.onCheckActiveRoom;
    this.onRegistrySync = options.onRegistrySync;
    this.onGameOver = options.onGameOver;
  }

  async ensureLoaded(): Promise<void> {
    if (this.loaded) return;
    const savedState = await this.storage.get<GameState>(STORAGE_KEY_STATE);
    const savedSessions = await this.storage.get<Record<string, string>>(STORAGE_KEY_SESSIONS);
    const savedRejoinCodes = await this.storage.get<Record<string, string>>(
      STORAGE_KEY_REJOIN_CODES,
    );
    const savedAccountSeats = await this.storage.get<Record<string, string>>(
      STORAGE_KEY_ACCOUNT_SEATS,
    );
    const savedStatsRecorded = await this.storage.get<boolean>(STORAGE_KEY_STATS_RECORDED);
    const savedLifecycle = await this.storage.get<RoomLifecycleState>(STORAGE_KEY_LIFECYCLE);

    const nowMs = this.now();
    if (savedState) {
      this.state = savedState;
      this.tokenToPlayerId = savedSessions ?? {};
      this.rejoinCodeToPlayerId = savedRejoinCodes ?? {};
      this.accountIdToPlayerId = savedAccountSeats ?? {};
      this.statsRecorded = Boolean(savedStatsRecorded);
      this.lifecycle = savedLifecycle ?? {
        created: true,
        status: 'ACTIVE',
        kickedTokens: [],
        kickedAccountIds: [],
        lastActivityAt: nowMs,
        allDisconnectedSince: null,
        expireAt: null,
      };
    } else {
      this.state = createInitialGameState({
        roomCode: this.roomCode,
        seed: this.initialSeed ?? randomSeed(),
        settings: this.initialSettings,
      });
      this.tokenToPlayerId = {};
      this.rejoinCodeToPlayerId = {};
      this.accountIdToPlayerId = {};
      this.statsRecorded = false;
      this.lifecycle = savedLifecycle ?? {
        created: !this.requireCreated,
        status: 'ACTIVE',
        kickedTokens: [],
        kickedAccountIds: [],
        lastActivityAt: nowMs,
        allDisconnectedSince: null,
        expireAt: null,
      };
      if (this.lifecycle.created) {
        await this.persist();
      }
    }
    this.loaded = true;
  }

  /** Marks a newly provisioned room as officially created (via POST /api/rooms). */
  async markCreated(options?: {
    testTable?: boolean;
    ownerAccountId?: string | null;
    ownerSessionToken?: string | null;
  }): Promise<void> {
    await this.ensureLoaded();
    const nowMs = this.now();
    this.lifecycle.created = true;
    this.lifecycle.status = 'ACTIVE';
    this.lifecycle.lastActivityAt = nowMs;
    this.lifecycle.allDisconnectedSince = nowMs;
    this.lifecycle.expireAt = nowMs + this.emptyLobbyExpireMs;
    if (options?.testTable) {
      this.lifecycle.testTable = {
        enabled: true,
        ownerAccountId: options.ownerAccountId ?? null,
        ownerSessionToken: options.ownerSessionToken ?? null,
        ownerPlayerId: null,
        botPlayerIds: [],
        manualBotIds: [],
        botRngSeed: randomSeed(),
      };
      // Timers default to Off in test tables
      this.state.settings.timersEnabled = false;
    }
    await this.persist();
    await this.syncAlarm(nowMs);
    await this.syncRegistry();
  }

  private isTestTable(): boolean {
    return Boolean(this.lifecycle.testTable?.enabled);
  }

  private isTestTableOwner(
    accountId: string | null | undefined,
    sessionToken: string | null | undefined,
  ): boolean {
    const tt = this.lifecycle.testTable;
    if (!tt?.enabled) return false;
    if (tt.ownerAccountId) {
      return Boolean(accountId && accountId === tt.ownerAccountId);
    }
    if (tt.ownerSessionToken) {
      return Boolean(sessionToken && sessionToken === tt.ownerSessionToken);
    }
    return false;
  }

  private isAuthorizedTestOwnerConn(conn: RoomConnection): boolean {
    const meta = conn.getMeta();
    if (!meta) return false;
    return this.isTestTableOwner(meta.accountId, meta.sessionToken);
  }

  private ensureBotsReadyInLobby(): void {
    const tt = this.lifecycle.testTable;
    if (!tt?.enabled || this.state.phase !== 'LOBBY') return;
    for (const botId of tt.botPlayerIds) {
      if (
        this.state.players.some((p) => p.id === botId) &&
        !this.state.lobbyReadyIds.includes(botId)
      ) {
        this.state.lobbyReadyIds.push(botId);
      }
    }
  }

  private buildTestTableMetaFor(conn: RoomConnection): TestTableMeta | null {
    const tt = this.lifecycle.testTable;
    if (!tt?.enabled || !this.isAuthorizedTestOwnerConn(conn)) return null;
    const meta = conn.getMeta();
    const actingAs = meta?.actingAsPlayerId ?? meta?.playerId ?? tt.ownerPlayerId ?? null;
    const seats: TestTableSeatInfo[] = this.state.players.map((p) => {
      const isBot = tt.botPlayerIds.includes(p.id);
      const isManual = tt.manualBotIds.includes(p.id);
      const view = projectStateForPlayer(this.state, p.id);
      return {
        playerId: p.id,
        name: p.name,
        seat: p.seat,
        isBot,
        botMode: isBot && isManual ? 'MANUAL' : 'AUTO',
        waitingForAction: playerNeedsAction(view),
      };
    });
    return {
      enabled: true,
      actingAsPlayerId: actingAs,
      ownerPlayerId: tt.ownerPlayerId,
      keepLobbyOrder: Boolean(this.state.settings.keepLobbyOrder),
      seats,
    };
  }

  private sendTestMetaTo(conn: RoomConnection): void {
    const testMeta = this.buildTestTableMetaFor(conn);
    if (testMeta) {
      sendMsg(conn, { type: 'TEST_META', meta: testMeta });
    }
  }

  private broadcastTestMeta(): void {
    if (!this.isTestTable()) return;
    for (const conn of this.getConnections()) {
      this.sendTestMetaTo(conn);
    }
  }

  /**
   * Synchronously drains all Auto bot moves in the current server run without scheduling extra alarms.
   */
  private drainAutoBots(nowMs: number, maxSteps = 80): number {
    const tt = this.lifecycle.testTable;
    if (!tt?.enabled) return 0;
    let executed = 0;

    while (executed < maxSteps) {
      if (this.state.phase === 'LOBBY' || this.state.phase === 'GAME_OVER') break;
      let actedThisPass = false;

      for (const botId of tt.botPlayerIds) {
        if (tt.manualBotIds.includes(botId)) continue;
        const botView = projectStateForPlayer(this.state, botId);
        if (!playerNeedsAction(botView)) continue;
        const pick = chooseBotAction(botView, tt.botRngSeed);
        tt.botRngSeed = pick.nextSeed;
        if (!pick.action) continue;
        const res = applyAction(this.state, pick.action, nowMs);
        if (res.ok) {
          this.state = res.state;
          this.lifecycle.lastActivityAt = nowMs;
          executed++;
          actedThisPass = true;
          break;
        }
      }

      if (!actedThisPass) break;
    }

    return executed;
  }

  /** Admin action: forcibly close a stuck room, disconnect all clients, and free member locks. */
  async closeByAdmin(reason = 'This room was closed by an administrator.'): Promise<void> {
    await this.ensureLoaded();
    this.lifecycle.status = 'CLOSED';
    this.lifecycle.expireAt = null;
    this.lifecycle.lastActivityAt = this.now();

    for (const conn of this.getConnections()) {
      sendMsg(conn, { type: 'ROOM_CLOSED', reason });
      conn.setMeta({ playerId: null, sessionToken: null, guestName: null });
      conn.close(4003, reason);
    }

    await this.storage.deleteAlarm();
    await this.persist();
    await this.syncRegistry();
  }

  /** Exposed strictly for server-side diagnostics / unit tests (never sent to clients). */
  getAuthoritativeState(): GameState {
    return this.state;
  }

  /** Exposed strictly for server-side diagnostics / unit tests. */
  getLifecycleForTest(): Readonly<RoomLifecycleState> {
    return { ...this.lifecycle };
  }

  /** Exposed strictly for server-side wire-leak tests (never broadcast). */
  getRejoinCodeMapForTest(): Readonly<Record<string, string>> {
    return { ...this.rejoinCodeToPlayerId };
  }

  private async persist(): Promise<void> {
    await this.storage.put(STORAGE_KEY_STATE, this.state);
    await this.storage.put(STORAGE_KEY_SESSIONS, this.tokenToPlayerId);
    await this.storage.put(STORAGE_KEY_REJOIN_CODES, this.rejoinCodeToPlayerId);
    await this.storage.put(STORAGE_KEY_ACCOUNT_SEATS, this.accountIdToPlayerId);
    await this.storage.put(STORAGE_KEY_STATS_RECORDED, this.statsRecorded);
    await this.storage.put(STORAGE_KEY_LIFECYCLE, this.lifecycle);
  }

  private computeRegistryStatus(): RoomRegistryStatus {
    if (this.lifecycle.status === 'CLOSED') return 'CLOSED';
    if (this.lifecycle.status === 'EXPIRED') return 'EXPIRED';
    if (this.state.phase === 'LOBBY') return 'LOBBY';
    if (this.state.phase === 'GAME_OVER') return 'GAME_OVER';
    return 'IN_PROGRESS';
  }

  private async syncRegistry(): Promise<void> {
    if (!this.onRegistrySync || !this.lifecycle.created) return;

    const playerToAccount = new Map<string, string>();
    for (const [accId, pid] of Object.entries(this.accountIdToPlayerId)) {
      playerToAccount.set(pid, accId);
    }
    const playerToToken = new Map<string, string>();
    for (const [tok, pid] of Object.entries(this.tokenToPlayerId)) {
      playerToToken.set(pid, tok);
    }

    const members: RoomRegistryMember[] = this.state.players.map((p) => ({
      playerId: p.id,
      accountId: playerToAccount.get(p.id) ?? null,
      sessionToken: playerToToken.get(p.id) ?? null,
    }));

    const snapshot: RoomRegistrySnapshot = {
      roomCode: this.roomCode,
      status: this.computeRegistryStatus(),
      phase: this.state.phase,
      roundNumber: this.state.round?.number ?? this.state.lastRoundSummary?.roundNumber ?? 0,
      // Strictly public player info ONLY (name, connected, isHost)
      players: this.state.players.map((p) => ({
        name: p.name,
        connected: p.connected,
        isHost: p.id === this.state.hostId,
      })),
      lastActivityAt: this.lifecycle.lastActivityAt,
      members,
      ...(this.isTestTable() ? { isTestTable: true } : {}),
    };

    try {
      await this.onRegistrySync(snapshot);
    } catch {
      // Never break live room flow if registry sync fails transiently
    }
  }

  private revokeTokensForPlayer(playerId: string): string[] {
    const revoked: string[] = [];
    for (const [tok, pid] of Object.entries(this.tokenToPlayerId)) {
      if (pid === playerId) {
        revoked.push(tok);
        delete this.tokenToPlayerId[tok];
      }
    }
    return revoked;
  }

  private revokeRejoinCodesForPlayer(playerId: string): void {
    for (const [code, pid] of Object.entries(this.rejoinCodeToPlayerId)) {
      if (pid === playerId) {
        delete this.rejoinCodeToPlayerId[code];
      }
    }
  }

  private revokeAccountsForPlayer(playerId: string): string[] {
    const revoked: string[] = [];
    for (const [accId, pid] of Object.entries(this.accountIdToPlayerId)) {
      if (pid === playerId) {
        revoked.push(accId);
        delete this.accountIdToPlayerId[accId];
      }
    }
    return revoked;
  }

  private async maybeRecordMatchStats(): Promise<void> {
    if (this.isTestTable()) return;
    if (this.state.phase !== 'GAME_OVER' || this.statsRecorded || !this.onGameOver) {
      return;
    }

    const playerIdToAccountId = new Map<string, string>();
    for (const [accountId, playerId] of Object.entries(this.accountIdToPlayerId)) {
      playerIdToAccountId.set(playerId, accountId);
    }

    const commits: MatchPlayerStatCommit[] = [];
    for (const player of this.state.players) {
      const accountId = playerIdToAccountId.get(player.id);
      if (!accountId) continue; // Guests are not recorded
      const stats = this.state.matchStats[player.id] ?? {
        roundsPlayed: 0,
        roundsSurvived: 0,
        kills: this.state.eliminations[player.id] ?? 0,
        lotusRounds: 0,
        lotusWins: 0,
        craneRounds: 0,
        craneWins: 0,
        roninRounds: 0,
        roninWins: 0,
        cardsPlayed: {},
      };
      commits.push({
        accountId,
        won: this.state.winnerIds.includes(player.id),
        stats,
      });
    }

    try {
      await this.onGameOver(commits);
      this.statsRecorded = true;
      await this.storage.put(STORAGE_KEY_STATS_RECORDED, true);
    } catch {
      // Do not break room broadcast if stats persistence fails transiently
    }
  }

  private getRejoinCodeForPlayer(playerId: string): string {
    for (const [code, pid] of Object.entries(this.rejoinCodeToPlayerId)) {
      if (pid === playerId) return code;
    }
    return this.mintRejoinCodeForPlayer(playerId);
  }

  private mintRejoinCodeForPlayer(playerId: string): string {
    this.revokeRejoinCodesForPlayer(playerId);
    let code = generateRejoinCode();
    while (this.rejoinCodeToPlayerId[code] !== undefined) {
      code = generateRejoinCode();
    }
    this.rejoinCodeToPlayerId[code] = playerId;
    return code;
  }

  private countActiveHelloSockets(excludingConnId?: string): number {
    let count = 0;
    for (const conn of this.getConnections()) {
      if (excludingConnId && conn.id === excludingConnId) continue;
      const meta = conn.getMeta();
      if (meta && meta.sessionToken) count++;
    }
    return count;
  }

  private sendHostRoster(): void {
    if (!this.state.hostId) return;
    let hostConn: RoomConnection | null = null;
    const waitingGuests: WaitingGuestInfo[] = [];

    for (const conn of this.getConnections()) {
      const meta = conn.getMeta();
      if (!meta) continue;
      if (meta.playerId === this.state.hostId) {
        hostConn = conn;
      } else if (meta.playerId === null && meta.sessionToken) {
        waitingGuests.push({
          connectionId: conn.id,
          name: meta.guestName?.trim() || `Guest (${conn.id.slice(-4)})`,
        });
      }
    }

    if (hostConn) {
      sendMsg(hostConn, { type: 'HOST_ROSTER', waitingGuests });
    }
  }

  private async syncAlarm(nowMs = this.now()): Promise<void> {
    if (this.lifecycle.status !== 'ACTIVE') {
      await this.storage.deleteAlarm();
      return;
    }

    // Active sockets mean the room is not empty; clear any stale empty-room expiry
    if (this.lifecycle.expireAt !== null && this.countActiveHelloSockets() > 0) {
      this.lifecycle.expireAt = null;
      this.lifecycle.allDisconnectedSince = null;
    }

    const candidates: number[] = [];
    if (!this.state.paused && this.state.deadline !== null) {
      if (this.state.deadline > nowMs) {
        candidates.push(this.state.deadline);
      } else {
        // Never schedule an alarm in the past; clear stale past deadline
        console.warn(
          JSON.stringify({
            event: 'STALE_PAST_DEADLINE_CLEARED',
            roomCode: this.roomCode,
            phase: this.state.phase,
            stepId: this.state.stepId,
            deadline: this.state.deadline,
            nowMs,
          }),
        );
        this.state.deadline = null;
      }
    }
    if (this.lifecycle.expireAt !== null) {
      if (this.lifecycle.expireAt > nowMs) {
        candidates.push(this.lifecycle.expireAt);
      } else {
        this.lifecycle.expireAt = null;
      }
    }

    if (candidates.length > 0) {
      await this.storage.setAlarm(Math.min(...candidates));
    } else {
      await this.storage.deleteAlarm();
    }
  }

  private sendViewTo(conn: RoomConnection): void {
    const meta = conn.getMeta();
    const viewerId = this.isTestTable()
      ? (meta?.actingAsPlayerId ?? meta?.playerId ?? null)
      : (meta ? meta.playerId : null);
    const view = projectStateForPlayer(this.state, viewerId);
    sendMsg(conn, { type: 'STATE', view });
  }

  private broadcastViews(): void {
    for (const conn of this.getConnections()) {
      // Only push views to sockets that have completed HELLO
      const meta = conn.getMeta();
      if (meta !== null && meta.sessionToken !== null) {
        this.sendViewTo(conn);
      }
    }
  }

  async onConnect(_conn: RoomConnection): Promise<void> {
    await this.ensureLoaded();
  }

  async onMessage(conn: RoomConnection, rawMessage: string): Promise<void> {
    await this.ensureLoaded();

    let json: unknown;
    try {
      json = JSON.parse(rawMessage);
    } catch {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'INVALID_JSON',
        message: 'Message must be valid JSON.',
      });
      return;
    }

    const parsed = ClientMessageSchema.safeParse(json);
    if (!parsed.success) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'BAD_MESSAGE',
        message: parsed.error.issues.map((i) => i.message).join('; '),
      });
      return;
    }

    const msg = parsed.data;
    const nowMs = this.now();

    if (msg.type === 'PING') {
      sendMsg(conn, { type: 'PONG', serverTime: nowMs });
      return;
    }

    if (msg.type === 'SYNC') {
      const meta = conn.getMeta();
      if (meta && meta.sessionToken) {
        this.sendViewTo(conn);
        this.sendTestMetaTo(conn);
      }
      return;
    }

    if (
      msg.type === 'TEST_ADD_BOT' ||
      msg.type === 'TEST_REMOVE_BOT' ||
      msg.type === 'TEST_SET_SEAT' ||
      msg.type === 'TEST_SET_BOT_MODE' ||
      msg.type === 'TEST_STEP_BOTS' ||
      msg.type === 'TEST_RUN_TO_NEXT_ROUND'
    ) {
      await this.handleTestMessage(conn, msg, nowMs);
      return;
    }

    if (msg.type === 'HELLO') {
      await this.handleHello(
        conn,
        msg.sessionToken,
        msg.name,
        msg.rejoinCode,
        Boolean(msg.spectateOnly),
        nowMs,
      );
      return;
    }

    if (this.lifecycle.status === 'CLOSED') {
      sendMsg(conn, {
        type: 'ROOM_CLOSED',
        reason: 'This room was closed by an administrator.',
      });
      return;
    }
    if (this.lifecycle.status === 'EXPIRED') {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'ROOM_EXPIRED',
        message: 'This room has expired due to inactivity.',
      });
      return;
    }

    if (msg.type === 'REASSIGN_SEAT') {
      await this.handleReassignSeat(
        conn,
        msg.targetPlayerId,
        msg.targetConnectionId,
        nowMs,
      );
      return;
    }

    if (msg.type === 'ACTION') {
      await this.handleClientAction(conn, msg.action, nowMs);
    }
  }

  private dropExistingConnectionsForSeat(
    playerId: string,
    exceptConnId: string,
    reason: string,
  ): void {
    for (const other of this.getConnections()) {
      if (other.id !== exceptConnId && other.getMeta()?.playerId === playerId) {
        sendMsg(other, { type: 'REPLACED', reason });
        other.setMeta({ playerId: null, sessionToken: null, guestName: null });
        other.close(4001, reason);
      }
    }
  }

  private markRoomActive(nowMs: number): void {
    this.lifecycle.lastActivityAt = nowMs;
    this.lifecycle.allDisconnectedSince = null;
    this.lifecycle.expireAt = null;
  }

  private async handleHello(
    conn: RoomConnection,
    sessionToken: string,
    name: string | undefined,
    rejoinCode: string | undefined,
    spectateOnly: boolean,
    nowMs: number,
  ): Promise<void> {
    // 0. Room existence / lifecycle checks
    if (this.lifecycle.status === 'CLOSED') {
      sendMsg(conn, {
        type: 'ROOM_CLOSED',
        reason: 'This room was closed by an administrator.',
      });
      conn.close(4003, 'Room closed');
      return;
    }
    if (this.lifecycle.status === 'EXPIRED') {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'ROOM_EXPIRED',
        message: 'This room has expired due to inactivity.',
      });
      conn.close(4004, 'Room expired');
      return;
    }
    if (this.requireCreated && !this.lifecycle.created) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'ROOM_NOT_FOUND',
        message: `Room ${this.roomCode} does not exist.`,
      });
      conn.close(4004, 'Room not found');
      return;
    }

    const existingMeta = conn.getMeta();
    const authFields = {
      accountId: existingMeta?.accountId ?? null,
      accountDisplayName: existingMeta?.accountDisplayName ?? null,
      accountAvatarStandee: existingMeta?.accountAvatarStandee ?? null,
    };

    // 0a. Private admin test table gate: ONLY the owner can connect (never spectators or other users)
    if (this.isTestTable()) {
      if (!this.isTestTableOwner(authFields.accountId, sessionToken)) {
        sendMsg(conn, {
          type: 'ERROR',
          code: 'TEST_TABLE_PRIVATE',
          message: 'This is a private test table.',
        });
        conn.close(4003, 'Private test table');
        return;
      }

      const tt = this.lifecycle.testTable!;
      let ownerSeat = tt.ownerPlayerId
        ? this.state.players.find((p) => p.id === tt.ownerPlayerId)
        : undefined;

      if (!ownerSeat && this.state.phase === 'LOBBY') {
        const ownerId = `p-${this.state.nextSeq}`;
        const joinName = authFields.accountDisplayName || name || 'Admin';
        const res = applyAction(
          this.state,
          {
            type: 'JOIN_PLAYER',
            playerId: ownerId,
            name: joinName,
            avatarStandee: authFields.accountId ? authFields.accountAvatarStandee : null,
            profileId: authFields.accountId ?? null,
          },
          nowMs,
        );
        if (res.ok) {
          this.state = res.state;
          tt.ownerPlayerId = ownerId;
          ownerSeat = this.state.players.find((p) => p.id === ownerId);
          this.tokenToPlayerId[sessionToken] = ownerId;
          if (authFields.accountId) {
            this.accountIdToPlayerId[authFields.accountId] = ownerId;
          }
          this.mintRejoinCodeForPlayer(ownerId);
        }
      }

      const activeSeatId = ownerSeat?.id ?? tt.ownerPlayerId ?? null;
      if (ownerSeat) {
        const connRes = applyAction(
          this.state,
          { type: 'SET_CONNECTION', playerId: ownerSeat.id, connected: true },
          nowMs,
        );
        if (connRes.ok) this.state = connRes.state;
      }

      // Do NOT kick other owner connections (allows Device Preview iframes with independent actingAsPlayerId!)
      conn.setMeta({
        ...authFields,
        playerId: activeSeatId,
        sessionToken,
        guestName: null,
        actingAsPlayerId: existingMeta?.actingAsPlayerId ?? activeSeatId,
      });

      this.markRoomActive(nowMs);
      await this.persist();
      await this.syncAlarm(nowMs);
      sendMsg(conn, {
        type: 'WELCOME',
        playerId: conn.getMeta()?.actingAsPlayerId ?? activeSeatId,
        sessionToken,
        roomCode: this.roomCode,
        rejoinCode: activeSeatId ? this.getRejoinCodeForPlayer(activeSeatId) : null,
      });
      this.broadcastViews();
      this.broadcastTestMeta();
      await this.syncRegistry();
      return;
    }

    // 0b. Kicked-player ban check (blocks rejoining via link OR rejoin code)
    const isKicked =
      this.lifecycle.kickedTokens.includes(sessionToken) ||
      Boolean(
        authFields.accountId &&
          this.lifecycle.kickedAccountIds.includes(authFields.accountId),
      );
    if (isKicked) {
      sendMsg(conn, {
        type: 'KICKED',
        reason: 'You were removed from this room by the host and cannot rejoin.',
      });
      conn.close(4002, 'Kicked from room');
      return;
    }

    // 1. Rejoin via private rejoin code from another device (takes over seat & drops old connection)
    if (rejoinCode) {
      const normalized = normalizeRejoinCode(rejoinCode);
      const targetPlayerId = this.rejoinCodeToPlayerId[normalized];
      const targetSeat = targetPlayerId
        ? this.state.players.find((p) => p.id === targetPlayerId)
        : undefined;

      if (!targetSeat) {
        sendMsg(conn, {
          type: 'ERROR',
          code: 'INVALID_REJOIN_CODE',
          message: 'Invalid rejoin code.',
        });
        return;
      }

      this.dropExistingConnectionsForSeat(
        targetSeat.id,
        conn.id,
        'Seat was taken over from another device.',
      );
      this.revokeTokensForPlayer(targetSeat.id);
      this.tokenToPlayerId[sessionToken] = targetSeat.id;
      const freshRejoinCode = this.mintRejoinCodeForPlayer(targetSeat.id);

      conn.setMeta({ ...authFields, playerId: targetSeat.id, sessionToken, guestName: null });
      const res = applyAction(
        this.state,
        { type: 'SET_CONNECTION', playerId: targetSeat.id, connected: true },
        nowMs,
      );
      if (res.ok) {
        this.state = res.state;
      }
      this.markRoomActive(nowMs);
      await this.persist();
      await this.syncAlarm();
      sendMsg(conn, {
        type: 'WELCOME',
        playerId: targetSeat.id,
        sessionToken,
        roomCode: this.roomCode,
        rejoinCode: freshRejoinCode,
      });
      this.broadcastViews();
      this.sendHostRoster();
      await this.syncRegistry();
      return;
    }

    // 2. Reconnect via verified logged-in account (even from a brand new device mid-game)
    if (authFields.accountId) {
      const accountSeatId = this.accountIdToPlayerId[authFields.accountId];
      const accountSeat = accountSeatId
        ? this.state.players.find((p) => p.id === accountSeatId)
        : undefined;

      if (accountSeat) {
        this.dropExistingConnectionsForSeat(
          accountSeat.id,
          conn.id,
          'This seat is now open in another tab or device.',
        );
        this.revokeTokensForPlayer(accountSeat.id);
        this.tokenToPlayerId[sessionToken] = accountSeat.id;
        const freshRejoinCode = this.mintRejoinCodeForPlayer(accountSeat.id);

        conn.setMeta({ ...authFields, playerId: accountSeat.id, sessionToken, guestName: null });
        const res = applyAction(
          this.state,
          { type: 'SET_CONNECTION', playerId: accountSeat.id, connected: true },
          nowMs,
        );
        if (res.ok) {
          this.state = res.state;
        }
        this.markRoomActive(nowMs);
        await this.persist();
        await this.syncAlarm();
        sendMsg(conn, {
          type: 'WELCOME',
          playerId: accountSeat.id,
          sessionToken,
          roomCode: this.roomCode,
          rejoinCode: freshRejoinCode,
        });
        this.broadcastViews();
        this.sendHostRoster();
        await this.syncRegistry();
        return;
      }
    }

    // 3. Reconnect via existing sessionToken (same browser/device refresh or phone unlock)
    const existingPlayerId = this.tokenToPlayerId[sessionToken];
    const existingSeat = existingPlayerId
      ? this.state.players.find((p) => p.id === existingPlayerId)
      : undefined;

    if (existingSeat) {
      this.dropExistingConnectionsForSeat(
        existingSeat.id,
        conn.id,
        'This seat is now open in another tab or device.',
      );

      conn.setMeta({ ...authFields, playerId: existingSeat.id, sessionToken, guestName: null });
      const res = applyAction(
        this.state,
        { type: 'SET_CONNECTION', playerId: existingSeat.id, connected: true },
        nowMs,
      );
      if (res.ok) {
        this.state = res.state;
      }
      const seatRejoinCode = this.getRejoinCodeForPlayer(existingSeat.id);
      this.markRoomActive(nowMs);
      await this.persist();
      await this.syncAlarm();
      sendMsg(conn, {
        type: 'WELCOME',
        playerId: existingSeat.id,
        sessionToken,
        roomCode: this.roomCode,
        rejoinCode: seatRejoinCode,
      });
      this.broadcastViews();
      this.sendHostRoster();
      await this.syncRegistry();
      return;
    }

    // 4. New player joining lobby (unless explicitly requesting spectateOnly)
    const joinName = authFields.accountId
      ? (authFields.accountDisplayName || name)
      : name;
    if (!spectateOnly && joinName && this.state.phase === 'LOBBY') {
      // Enforce one active game per account and per browser
      if (this.onCheckActiveRoom) {
        const otherRoom = await this.onCheckActiveRoom({
          accountId: authFields.accountId,
          sessionToken,
        });
        if (otherRoom && otherRoom.toUpperCase() !== this.roomCode) {
          sendMsg(conn, {
            type: 'ALREADY_IN_ROOM',
            activeRoomCode: otherRoom.toUpperCase(),
            message: `You are already seated in room ${otherRoom.toUpperCase()}. Return there or leave its lobby first.`,
          });
          conn.close(4005, 'Already in another room');
          return;
        }
      }

      const playerId = `p-${this.state.nextSeq}`;
      const res = applyAction(
        this.state,
        {
          type: 'JOIN_PLAYER',
          playerId,
          name: joinName,
          avatarStandee: authFields.accountId ? authFields.accountAvatarStandee : null,
          profileId: authFields.accountId ?? null,
        },
        nowMs,
      );
      if (!res.ok) {
        sendMsg(conn, { type: 'ERROR', code: res.code, message: res.error });
        return;
      }
      this.state = res.state;
      this.tokenToPlayerId[sessionToken] = playerId;
      if (authFields.accountId) {
        this.accountIdToPlayerId[authFields.accountId] = playerId;
      }
      const seatRejoinCode = this.mintRejoinCodeForPlayer(playerId);
      conn.setMeta({ ...authFields, playerId, sessionToken, guestName: null });
      this.markRoomActive(nowMs);
      await this.persist();
      await this.syncAlarm();
      sendMsg(conn, {
        type: 'WELCOME',
        playerId,
        sessionToken,
        roomCode: this.roomCode,
        rejoinCode: seatRejoinCode,
      });
      this.broadcastViews();
      this.sendHostRoster();
      await this.syncRegistry();
      return;
    }

    // 5. Read-only spectator / waiting guest (never takes a seat automatically)
    conn.setMeta({
      ...authFields,
      playerId: null,
      sessionToken,
      guestName: authFields.accountDisplayName ?? name ?? null,
    });
    this.markRoomActive(nowMs);
    await this.persist();
    await this.syncAlarm(nowMs);
    sendMsg(conn, {
      type: 'WELCOME',
      playerId: null,
      sessionToken,
      roomCode: this.roomCode,
      rejoinCode: null,
    });
    this.sendViewTo(conn);
    this.sendHostRoster();
  }

  private async handleReassignSeat(
    conn: RoomConnection,
    targetPlayerId: string,
    targetConnectionId: string,
    nowMs: number,
  ): Promise<void> {
    const meta = conn.getMeta();
    if (!meta || !meta.playerId || meta.playerId !== this.state.hostId) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'NOT_HOST',
        message: 'Only the host can reassign a disconnected seat.',
      });
      return;
    }

    const seat = this.state.players.find((p) => p.id === targetPlayerId);
    if (!seat) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'UNKNOWN_PLAYER',
        message: 'Target seat not found.',
      });
      return;
    }
    if (seat.connected) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'SEAT_STILL_CONNECTED',
        message: 'Can only reassign a disconnected seat.',
      });
      return;
    }

    let targetConn: RoomConnection | null = null;
    for (const c of this.getConnections()) {
      if (c.id === targetConnectionId) {
        targetConn = c;
        break;
      }
    }
    const targetMeta = targetConn?.getMeta();
    if (!targetConn || !targetMeta || targetMeta.playerId !== null || !targetMeta.sessionToken) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'INVALID_CONNECTION',
        message: 'Target connection is not an available unassigned guest.',
      });
      return;
    }

    // Rebind disconnected seat to the waiting connection's sessionToken + rotate rejoinCode
    this.revokeTokensForPlayer(seat.id);
    this.tokenToPlayerId[targetMeta.sessionToken] = seat.id;
    const freshRejoinCode = this.mintRejoinCodeForPlayer(seat.id);
    targetConn.setMeta({
      ...targetMeta,
      playerId: seat.id,
      sessionToken: targetMeta.sessionToken,
      guestName: null,
    });

    const res = applyAction(
      this.state,
      { type: 'SET_CONNECTION', playerId: seat.id, connected: true },
      nowMs,
    );
    if (res.ok) {
      this.state = res.state;
    }
    this.markRoomActive(nowMs);
    await this.persist();
    await this.syncAlarm(nowMs);

    sendMsg(targetConn, {
      type: 'WELCOME',
      playerId: seat.id,
      sessionToken: targetMeta.sessionToken,
      roomCode: this.roomCode,
      rejoinCode: freshRejoinCode,
    });
    this.broadcastViews();
    this.sendHostRoster();
    await this.syncRegistry();
  }

  private async handleClientAction(
    conn: RoomConnection,
    action: import('@notn/shared').GameAction,
    nowMs: number,
  ): Promise<void> {
    const meta = conn.getMeta();
    if (!meta) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'NOT_AUTHENTICATED',
        message: 'Must send HELLO before sending actions.',
      });
      return;
    }
    const effectivePlayerId = this.isTestTable()
      ? (meta.actingAsPlayerId ?? meta.playerId)
      : meta.playerId;
    if (!effectivePlayerId) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'SPECTATOR_READ_ONLY',
        message: 'Spectators cannot perform game actions.',
      });
      return;
    }
    if (SERVER_ONLY_ACTION_TYPES.has(action.type)) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'FORBIDDEN_ACTION',
        message: `Action ${action.type} is server-managed.`,
      });
      return;
    }
    if ('playerId' in action && action.playerId !== effectivePlayerId) {
      // In a test table, allow the owner to send host-level lobby/rematch controls even if viewing another seat
      const isOwnerHostAction =
        this.isTestTable() &&
        this.isAuthorizedTestOwnerConn(conn) &&
        (action.type === 'START_GAME' ||
          action.type === 'UPDATE_SETTINGS' ||
          action.type === 'REMATCH' ||
          action.type === 'TOGGLE_PAUSE') &&
        action.playerId === this.state.hostId;
      if (!isOwnerHostAction) {
        sendMsg(conn, {
          type: 'ERROR',
          code: 'SPOOFED_PLAYER',
          message: 'Action playerId does not match authenticated seat.',
        });
        return;
      }
    }

    const res = applyAction(this.state, action, nowMs);
    if (!res.ok) {
      if (res.code === 'STALE_STEP') {
        console.warn(
          JSON.stringify({
            event: 'STALE_STEP_IGNORED',
            roomCode: this.roomCode,
            playerId: meta.playerId,
            actionType: action.type,
            sentStepId: 'stepId' in action ? (action.stepId ?? null) : null,
            currentStepId: this.state.stepId,
            phase: this.state.phase,
            roundNumber: this.state.round?.number ?? 0,
          }),
        );
        // Quietly ignore stale action and immediately resync this player with the latest view (no ERROR banner)
        this.sendViewTo(conn);
        return;
      }
      sendMsg(conn, { type: 'ERROR', code: res.code, message: res.error });
      return;
    }

    this.state = res.state;
    this.markRoomActive(nowMs);

    // If host kicked someone in lobby, ban their session token & account from rejoining this room
    if (action.type === 'KICK_PLAYER') {
      const kickedId = action.targetPlayerId;
      const revokedTokens = this.revokeTokensForPlayer(kickedId);
      const revokedAccounts = this.revokeAccountsForPlayer(kickedId);
      this.revokeRejoinCodesForPlayer(kickedId);

      for (const tok of revokedTokens) {
        if (!this.lifecycle.kickedTokens.includes(tok)) {
          this.lifecycle.kickedTokens.push(tok);
        }
      }
      for (const acc of revokedAccounts) {
        if (!this.lifecycle.kickedAccountIds.includes(acc)) {
          this.lifecycle.kickedAccountIds.push(acc);
        }
      }

      for (const other of this.getConnections()) {
        if (other.getMeta()?.playerId === kickedId) {
          sendMsg(other, {
            type: 'KICKED',
            reason: 'You were removed from the lobby by the host.',
          });
          other.setMeta({ playerId: null, sessionToken: null, guestName: null });
          other.close(4002, 'Kicked by host');
        }
      }
    }

    // If player voluntarily left lobby, revoke their session token + rejoin code + account binding
    if (action.type === 'LEAVE_PLAYER') {
      const leftId = action.playerId;
      this.revokeTokensForPlayer(leftId);
      this.revokeRejoinCodesForPlayer(leftId);
      this.revokeAccountsForPlayer(leftId);
      conn.setMeta({
        playerId: null,
        sessionToken: null,
        guestName: null,
        accountId: meta.accountId ?? null,
        accountDisplayName: meta.accountDisplayName ?? null,
        accountAvatarStandee: meta.accountAvatarStandee ?? null,
      });
      if (this.isTestTable()) {
        this.lifecycle.status = 'CLOSED';
        this.lifecycle.expireAt = null;
        this.lifecycle.lastActivityAt = nowMs;
        await this.storage.deleteAlarm();
        await this.persist();
        await this.syncRegistry();
        return;
      }
    }

    // Rematch resets statsRecorded so the next completed match records fresh stats
    if (action.type === 'REMATCH') {
      this.statsRecorded = false;
    }

    // In test tables: bots stay always ready in lobby, and Auto bots act synchronously in the same run
    if (this.isTestTable()) {
      this.ensureBotsReadyInLobby();
      this.drainAutoBots(nowMs);
    }

    await this.persist();
    await this.syncAlarm(nowMs);
    this.broadcastViews();
    this.sendHostRoster();
    this.broadcastTestMeta();
    await this.syncRegistry();
    await this.maybeRecordMatchStats();
  }

  private async handleTestMessage(
    conn: RoomConnection,
    msg: Extract<
      import('@notn/shared').ClientMessage,
      {
        type:
          | 'TEST_ADD_BOT'
          | 'TEST_REMOVE_BOT'
          | 'TEST_SET_SEAT'
          | 'TEST_SET_BOT_MODE'
          | 'TEST_STEP_BOTS'
          | 'TEST_RUN_TO_NEXT_ROUND';
      }
    >,
    nowMs: number,
  ): Promise<void> {
    if (!this.isTestTable()) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'TEST_TABLE_ONLY',
        message: 'Test table controls are not available in normal rooms.',
      });
      return;
    }
    if (!this.isAuthorizedTestOwnerConn(conn)) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'TEST_TABLE_FORBIDDEN',
        message: 'Only the test table owner can use test controls.',
      });
      return;
    }

    const tt = this.lifecycle.testTable!;

    if (msg.type === 'TEST_ADD_BOT') {
      if (this.state.phase !== 'LOBBY') {
        sendMsg(conn, {
          type: 'ERROR',
          code: 'INVALID_PHASE',
          message: 'Can only add bots in the lobby.',
        });
        return;
      }
      if (this.state.players.length >= 11) {
        sendMsg(conn, {
          type: 'ERROR',
          code: 'ROOM_FULL',
          message: 'Room is already full (11 players).',
        });
        return;
      }
      const existingNames = new Set(this.state.players.map((p) => p.name));
      let botNum = 2;
      while (existingNames.has(`Bot ${botNum}`) && botNum < 99) {
        botNum++;
      }
      const botId = `bot-${this.state.nextSeq}`;
      const joinRes = applyAction(
        this.state,
        { type: 'JOIN_PLAYER', playerId: botId, name: `Bot ${botNum}` },
        nowMs,
      );
      if (!joinRes.ok) {
        sendMsg(conn, { type: 'ERROR', code: joinRes.code, message: joinRes.error });
        return;
      }
      this.state = joinRes.state;
      tt.botPlayerIds.push(botId);
      this.ensureBotsReadyInLobby();
      this.markRoomActive(nowMs);
      await this.persist();
      await this.syncAlarm(nowMs);
      this.broadcastViews();
      this.broadcastTestMeta();
      await this.syncRegistry();
      return;
    }

    if (msg.type === 'TEST_REMOVE_BOT') {
      if (this.state.phase !== 'LOBBY') {
        sendMsg(conn, {
          type: 'ERROR',
          code: 'INVALID_PHASE',
          message: 'Can only remove bots in the lobby.',
        });
        return;
      }
      if (!tt.botPlayerIds.includes(msg.playerId)) {
        sendMsg(conn, {
          type: 'ERROR',
          code: 'NOT_A_BOT',
          message: 'Target player is not a bot.',
        });
        return;
      }
      const leaveRes = applyAction(
        this.state,
        { type: 'LEAVE_PLAYER', playerId: msg.playerId },
        nowMs,
      );
      if (leaveRes.ok) {
        this.state = leaveRes.state;
      }
      tt.botPlayerIds = tt.botPlayerIds.filter((id) => id !== msg.playerId);
      tt.manualBotIds = tt.manualBotIds.filter((id) => id !== msg.playerId);
      // Reset any connection that was viewing the removed bot back to owner
      for (const c of this.getConnections()) {
        const m = c.getMeta();
        if (m && m.actingAsPlayerId === msg.playerId) {
          c.setMeta({ ...m, actingAsPlayerId: tt.ownerPlayerId });
        }
      }
      this.markRoomActive(nowMs);
      await this.persist();
      await this.syncAlarm(nowMs);
      this.broadcastViews();
      this.broadcastTestMeta();
      await this.syncRegistry();
      return;
    }

    if (msg.type === 'TEST_SET_SEAT') {
      const target = this.state.players.find((p) => p.id === msg.playerId);
      if (!target) {
        sendMsg(conn, {
          type: 'ERROR',
          code: 'UNKNOWN_PLAYER',
          message: 'Seat not found.',
        });
        return;
      }
      const meta = conn.getMeta()!;
      conn.setMeta({ ...meta, actingAsPlayerId: target.id });
      this.sendViewTo(conn);
      this.sendTestMetaTo(conn);
      return;
    }

    if (msg.type === 'TEST_SET_BOT_MODE') {
      if (!tt.botPlayerIds.includes(msg.playerId)) {
        sendMsg(conn, {
          type: 'ERROR',
          code: 'NOT_A_BOT',
          message: 'Only bot seats can switch Auto/Manual mode.',
        });
        return;
      }
      if (msg.mode === 'MANUAL') {
        if (!tt.manualBotIds.includes(msg.playerId)) {
          tt.manualBotIds.push(msg.playerId);
        }
      } else {
        tt.manualBotIds = tt.manualBotIds.filter((id) => id !== msg.playerId);
        this.drainAutoBots(nowMs);
      }
      this.markRoomActive(nowMs);
      await this.persist();
      await this.syncAlarm(nowMs);
      this.broadcastViews();
      this.broadcastTestMeta();
      await this.syncRegistry();
      return;
    }

    if (msg.type === 'TEST_STEP_BOTS') {
      if (this.state.phase === 'LOBBY' || this.state.phase === 'GAME_OVER') return;
      let stepped = false;
      // 1. Try one waiting bot action first
      for (const botId of tt.botPlayerIds) {
        const botView = projectStateForPlayer(this.state, botId);
        if (!playerNeedsAction(botView)) continue;
        const pick = chooseBotAction(botView, tt.botRngSeed);
        tt.botRngSeed = pick.nextSeed;
        if (!pick.action) continue;
        const res = applyAction(this.state, pick.action, nowMs);
        if (res.ok) {
          this.state = res.state;
          stepped = true;
          break;
        }
      }
      // 2. If no bot needed an action, advance a non-interactive beat (ANNOUNCE / PHASE_END / REVEAL / SCORING)
      if (!stepped) {
        const specView = projectStateForPlayer(this.state, null);
        if (
          !specView.prompt ||
          specView.prompt.kind === 'PHASE_BEAT' ||
          this.state.phase === 'HOUSE_REVEAL' ||
          this.state.phase === 'SCORING'
        ) {
          const beatRes = applyAction(
            this.state,
            { type: 'ADVANCE_TIMEOUT', stepId: this.state.stepId },
            nowMs,
          );
          if (beatRes.ok) {
            this.state = beatRes.state;
            stepped = true;
          }
        }
      }
      if (stepped) {
        this.markRoomActive(nowMs);
        await this.persist();
        await this.syncAlarm(nowMs);
        this.broadcastViews();
        this.broadcastTestMeta();
        await this.syncRegistry();
      }
      return;
    }

    if (msg.type === 'TEST_RUN_TO_NEXT_ROUND') {
      if (this.state.phase === 'LOBBY' || this.state.phase === 'GAME_OVER') return;
      const startRound = this.state.round?.number ?? 0;
      for (let i = 0; i < 250; i++) {
        if (this.state.phase === 'GAME_OVER' || this.state.phase === 'LOBBY') break;
        const curRound = this.state.round?.number ?? 0;
        if (curRound > startRound && this.state.phase === 'HOUSE_VIEW') break;

        let acted = false;
        for (const p of this.state.players) {
          const pView = projectStateForPlayer(this.state, p.id);
          if (!playerNeedsAction(pView)) continue;
          const pick = chooseBotAction(pView, tt.botRngSeed);
          tt.botRngSeed = pick.nextSeed;
          if (!pick.action) continue;
          const res = applyAction(this.state, pick.action, nowMs);
          if (res.ok) {
            this.state = res.state;
            acted = true;
            break;
          }
        }

        if (!acted) {
          const beatRes = applyAction(
            this.state,
            { type: 'ADVANCE_TIMEOUT', stepId: this.state.stepId },
            nowMs,
          );
          if (beatRes.ok) {
            this.state = beatRes.state;
          } else {
            break;
          }
        }
      }
      // Also drain auto bots ready for the new round's HOUSE_VIEW
      this.drainAutoBots(nowMs);
      this.markRoomActive(nowMs);
      await this.persist();
      await this.syncAlarm(nowMs);
      this.broadcastViews();
      this.broadcastTestMeta();
      await this.syncRegistry();
    }
  }

  async onClose(conn: RoomConnection): Promise<void> {
    await this.ensureLoaded();
    const nowMs = this.now();
    const meta = conn.getMeta();
    const playerId = meta?.playerId;

    if (playerId) {
      // Check if another active socket already took over this playerId
      let hasOtherSocket = false;
      for (const other of this.getConnections()) {
        if (other.id !== conn.id && other.getMeta()?.playerId === playerId) {
          hasOtherSocket = true;
          break;
        }
      }
      if (!hasOtherSocket) {
        const seat = this.state.players.find((p) => p.id === playerId);
        if (seat) {
          const res = applyAction(
            this.state,
            { type: 'SET_CONNECTION', playerId, connected: false },
            nowMs,
          );
          if (res.ok) {
            this.state = res.state;
          }
        }
      }
    }

    // If nobody is connected anymore:
    // - Test tables end immediately when the admin leaves so they don't sit in the room list.
    // - Normal rooms survive and schedule empty-room expiration.
    const remainingSockets = this.countActiveHelloSockets(conn.id);
    if (remainingSockets === 0 && this.lifecycle.status === 'ACTIVE') {
      if (this.isTestTable()) {
        this.lifecycle.status = 'CLOSED';
        this.lifecycle.expireAt = null;
        this.lifecycle.allDisconnectedSince = nowMs;
        this.lifecycle.lastActivityAt = nowMs;
        await this.storage.deleteAlarm();
        await this.persist();
        await this.syncRegistry();
        return;
      }
      const ttl =
        this.state.phase === 'LOBBY'
          ? this.emptyLobbyExpireMs
          : this.state.phase === 'GAME_OVER'
            ? this.gameOverExpireMs
            : this.emptyGameExpireMs;
      this.lifecycle.allDisconnectedSince = nowMs;
      this.lifecycle.expireAt = nowMs + ttl;
    }

    await this.persist();
    await this.syncAlarm();
    this.broadcastViews();
    this.sendHostRoster();
    await this.syncRegistry();
  }

  async onAlarm(): Promise<void> {
    await this.ensureLoaded();
    if (this.lifecycle.status !== 'ACTIVE') {
      await this.storage.deleteAlarm();
      return;
    }

    const nowMs = this.now();
    const ALARM_DUE_GRACE_MS = 10;

    // Global flood safety guard (even if stepId kept advancing abnormally fast)
    this.totalAlarmRunTimestamps = this.totalAlarmRunTimestamps.filter(
      (ts) => ts > nowMs - 10_000,
    );
    this.totalAlarmRunTimestamps.push(nowMs);
    if (this.totalAlarmRunTimestamps.length > 25) {
      console.error(
        JSON.stringify({
          event: 'ALARM_CIRCUIT_BREAKER_TRIPPED',
          reason: 'GLOBAL_FLOOD',
          roomCode: this.roomCode,
          phase: this.state.phase,
          stepId: this.state.stepId,
          runsInLast10s: this.totalAlarmRunTimestamps.length,
          deadline: this.state.deadline,
          expireAt: this.lifecycle.expireAt,
          nowMs,
        }),
      );
      await this.storage.deleteAlarm();
      return;
    }

    // Stalled-alarm safety guard: > 5 runs in 10 seconds without advancing stepId
    this.stalledAlarmRunTimestamps = this.stalledAlarmRunTimestamps.filter(
      (ts) => ts > nowMs - 10_000,
    );
    if (this.stalledAlarmRunTimestamps.length >= 5) {
      this.stalledAlarmRunTimestamps.push(nowMs);
      console.error(
        JSON.stringify({
          event: 'ALARM_CIRCUIT_BREAKER_TRIPPED',
          reason: 'STALLED_LOOP',
          roomCode: this.roomCode,
          phase: this.state.phase,
          stepId: this.state.stepId,
          runsInLast10s: this.stalledAlarmRunTimestamps.length,
          deadline: this.state.deadline,
          expireAt: this.lifecycle.expireAt,
          nowMs,
        }),
      );
      await this.storage.deleteAlarm();
      return;
    }

    let lifecycleDirty = false;

    // 1. Check empty-room expiration first (10ms grace avoids extra wakeups if timer fires 1-2ms early)
    if (
      this.lifecycle.expireAt !== null &&
      nowMs + ALARM_DUE_GRACE_MS >= this.lifecycle.expireAt
    ) {
      if (this.countActiveHelloSockets() === 0) {
        this.lifecycle.status = 'EXPIRED';
        this.lifecycle.expireAt = null;
        this.lifecycle.lastActivityAt = nowMs;
        this.stalledAlarmRunTimestamps = [];
        await this.storage.deleteAlarm();
        await this.persist();
        await this.syncRegistry();
        return;
      }
      // Sockets are connected, so room is active — clear stale expireAt instead of looping
      this.lifecycle.expireAt = null;
      this.lifecycle.allDisconnectedSince = null;
      lifecycleDirty = true;
    }

    // 2. Otherwise advance active game step timer (if unpaused and deadline elapsed)
    if (
      !this.state.paused &&
      this.state.deadline !== null &&
      nowMs + ALARM_DUE_GRACE_MS >= this.state.deadline
    ) {
      const effectiveNow = Math.max(nowMs, this.state.deadline);
      const prevStepId = this.state.stepId;
      const res = applyAction(
        this.state,
        { type: 'ADVANCE_TIMEOUT', stepId: this.state.stepId },
        effectiveNow,
      );
      if (res.ok) {
        this.state = res.state;
        this.lifecycle.lastActivityAt = effectiveNow;
        if (this.isTestTable()) {
          this.drainAutoBots(effectiveNow);
        }
        if (this.state.stepId !== prevStepId) {
          this.stalledAlarmRunTimestamps = [];
        } else {
          this.stalledAlarmRunTimestamps.push(nowMs);
        }
        await this.syncAlarm(effectiveNow);
        await this.persist();
        this.broadcastViews();
        this.broadcastTestMeta();
        await this.syncRegistry();
        await this.maybeRecordMatchStats();
        return;
      }

      // ADVANCE_TIMEOUT failed (e.g. NO_ACTIVE_TIMER): clear stale deadline instead of rescheduling in the past
      this.stalledAlarmRunTimestamps.push(nowMs);
      console.warn(
        JSON.stringify({
          event: 'ALARM_TIMEOUT_FAILED_CLEARED',
          roomCode: this.roomCode,
          phase: this.state.phase,
          stepId: this.state.stepId,
          code: res.code,
          error: res.error,
          deadline: this.state.deadline,
          nowMs,
        }),
      );
      this.state.deadline = null;
      await this.syncAlarm(nowMs);
      await this.persist();
      return;
    }

    // No state transition occurred on this wake; count toward stalled-alarm breaker
    this.stalledAlarmRunTimestamps.push(nowMs);

    // Reschedule only strictly future alarms (or delete if none remain)
    await this.syncAlarm(nowMs);
    if (lifecycleDirty) {
      await this.persist();
    }
  }
}
