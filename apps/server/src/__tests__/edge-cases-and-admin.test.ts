import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import type {
  AdminRoomInfo,
  AuthUser,
  GameAction,
  PlayerGameView,
  RoomStatusResponse,
  ServerMessage,
} from '@notn/shared';
import type { D1LikeDatabase, D1LikeStatement } from '../accounts-service.js';
import { handleApiRequest, type ApiEnv } from '../api.js';
import {
  RoomHost,
  type ConnectionMeta,
  type RoomConnection,
  type RoomStorageAdapter,
} from '../room-host.js';
import { RoomRegistryService } from '../room-registry.js';

const MIGRATION_1 = readFileSync(
  resolve(import.meta.dirname, '../../migrations/0001_accounts_and_stats.sql'),
  'utf8',
);
const MIGRATION_2 = readFileSync(
  resolve(import.meta.dirname, '../../migrations/0002_room_registry.sql'),
  'utf8',
);

function createTestD1(): D1LikeDatabase {
  const raw = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON;');
  raw.exec(MIGRATION_1);
  raw.exec(MIGRATION_2);

  const makeStatement = (query: string, bound: unknown[] = []): D1LikeStatement => ({
    bind(...values: unknown[]) {
      return makeStatement(query, values);
    },
    async first<T = Record<string, unknown>>(): Promise<T | null> {
      const row = raw.prepare(query).get(...(bound as SQLInputValue[]));
      return (row as T | undefined) ?? null;
    },
    async all<T = Record<string, unknown>>(): Promise<{ results: T[] }> {
      const rows = raw.prepare(query).all(...(bound as SQLInputValue[]));
      return { results: rows as T[] };
    },
    async run(): Promise<unknown> {
      return raw.prepare(query).run(...(bound as SQLInputValue[]));
    },
  });

  return {
    prepare(query: string) {
      return makeStatement(query);
    },
  };
}

class MemoryStorage implements RoomStorageAdapter {
  private map = new Map<string, unknown>();
  public alarmAt: number | null = null;
  async get<T>(key: string): Promise<T | undefined> {
    const val = this.map.get(key);
    return val === undefined ? undefined : (JSON.parse(JSON.stringify(val)) as T);
  }
  async put<T>(key: string, value: T): Promise<void> {
    this.map.set(key, JSON.parse(JSON.stringify(value)));
  }
  async setAlarm(ts: number): Promise<void> {
    this.alarmAt = ts;
  }
  async deleteAlarm(): Promise<void> {
    this.alarmAt = null;
  }
}

class MockSocket implements RoomConnection {
  public meta: ConnectionMeta | null = null;
  public closed = false;
  public closeCode?: number;
  public parsedMessages: ServerMessage[] = [];
  public latestView: PlayerGameView | null = null;
  public playerId: string | null = null;
  public rejoinCode: string | null = null;

  constructor(public readonly id: string) {}

  send(payload: string): void {
    const msg = JSON.parse(payload) as ServerMessage;
    this.parsedMessages.push(msg);
    if (msg.type === 'WELCOME') {
      this.playerId = msg.playerId;
      this.rejoinCode = msg.rejoinCode;
    } else if (msg.type === 'STATE') {
      this.latestView = msg.view;
    }
  }
  close(code?: number): void {
    this.closed = true;
    this.closeCode = code;
  }
  getMeta(): ConnectionMeta | null {
    return this.meta;
  }
  setMeta(meta: ConnectionMeta): void {
    this.meta = meta;
  }
}

async function apiJson<T>(
  env: ApiEnv,
  path: string,
  opts: {
    method?: string;
    body?: unknown;
    cookie?: string;
    sessionToken?: string;
    now?: () => number;
  } = {},
): Promise<{ status: number; data: T; cookie: string }> {
  const headers = new Headers();
  if (opts.body !== undefined) headers.set('Content-Type', 'application/json');
  if (opts.cookie) headers.set('Cookie', opts.cookie);
  if (opts.sessionToken) headers.set('X-Session-Token', opts.sessionToken);
  const req = new Request(`https://nightoftheninja.tabletop-game.workers.dev${path}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const res = await handleApiRequest(req, env, opts.now);
  if (!res) throw new Error(`No API match for ${path}`);
  const data = (await res.json()) as T;
  const setCookie = res.headers.get('Set-Cookie');
  return {
    status: res.status,
    data,
    cookie: setCookie ? setCookie.split(';')[0] ?? '' : '',
  };
}

function createCluster(db: D1LikeDatabase, opts: { adminUsername?: string } = {}) {
  let clock = 100_000;
  let sockSeq = 1;
  const registry = new RoomRegistryService({ db, now: () => clock });
  const rooms = new Map<
    string,
    { host: RoomHost; storage: MemoryStorage; sockets: Map<string, MockSocket> }
  >();

  function getRoom(roomCode: string) {
    const code = roomCode.toUpperCase();
    let r = rooms.get(code);
    if (!r) {
      const storage = new MemoryStorage();
      const sockets = new Map<string, MockSocket>();
      const host = new RoomHost({
        roomCode: code,
        storage,
        requireCreated: true,
        emptyLobbyExpireMs: 60_000,
        emptyGameExpireMs: 120_000,
        gameOverExpireMs: 30_000,
        getConnections: () => Array.from(sockets.values()).filter((s) => !s.closed),
        now: () => clock,
        seed: 777,
        onCheckActiveRoom: (arg) => registry.findActiveRoomForMember(arg),
        onRegistrySync: (snap) => registry.syncRoomSnapshot(snap),
      });
      r = { host, storage, sockets };
      rooms.set(code, r);
    }
    return r;
  }

  const env: ApiEnv = {
    DB: db,
    ADMIN_USERNAME: opts.adminUsername,
    onInitRoom: async (code) => {
      await getRoom(code).host.markCreated();
    },
    onCloseRoom: async (code, reason) => {
      await getRoom(code).host.closeByAdmin(reason);
    },
  };

  async function connect(
    roomCode: string,
    sessionToken: string,
    opts2: {
      name?: string;
      rejoinCode?: string;
      spectateOnly?: boolean;
      account?: { id: string; displayName: string; avatarStandee: number };
    } = {},
  ): Promise<MockSocket> {
    const r = getRoom(roomCode);
    const sock = new MockSocket(`sock-${sockSeq++}`);
    r.sockets.set(sock.id, sock);
    if (opts2.account) {
      sock.setMeta({
        playerId: null,
        sessionToken: null,
        guestName: null,
        accountId: opts2.account.id,
        accountDisplayName: opts2.account.displayName,
        accountAvatarStandee: opts2.account.avatarStandee,
      });
    }
    await r.host.onConnect(sock);
    await r.host.onMessage(
      sock,
      JSON.stringify({
        type: 'HELLO',
        sessionToken,
        ...(opts2.name !== undefined ? { name: opts2.name } : {}),
        ...(opts2.rejoinCode ? { rejoinCode: opts2.rejoinCode } : {}),
        ...(opts2.spectateOnly ? { spectateOnly: true } : {}),
      }),
    );
    return sock;
  }

  async function sendAction(roomCode: string, sock: MockSocket, action: GameAction) {
    clock += 50;
    await getRoom(roomCode).host.onMessage(sock, JSON.stringify({ type: 'ACTION', action }));
  }

  async function disconnect(roomCode: string, sock: MockSocket) {
    const r = getRoom(roomCode);
    sock.closed = true;
    await r.host.onClose(sock);
    r.sockets.delete(sock.id);
  }

  return {
    env,
    registry,
    getRoom,
    connect,
    sendAction,
    disconnect,
    advanceClock(ms: number) {
      clock += ms;
    },
    getClock: () => clock,
  };
}

describe('Part 1 Edge Cases & Part 2 Admin Room Registry', () => {
  it('enforces one active room per account and per browser, with return link, and releases lock on leave', async () => {
    const db = createTestD1();
    const cluster = createCluster(db);

    const alice = await apiJson<{ user: AuthUser }>(cluster.env, '/api/auth/signup', {
      method: 'POST',
      body: { username: 'alice_onegame', password: 'password-12345', displayName: 'Alice' },
    });

    // Create Room 1 and seat Alice (with account) + Guest Bob (browser token)
    const r1 = await apiJson<{ roomCode: string }>(cluster.env, '/api/rooms', {
      method: 'POST',
      cookie: alice.cookie,
      sessionToken: 'tok-alice-browser',
    });
    expect(r1.status).toBe(201);
    const code1 = r1.data.roomCode;

    const aliceSock = await cluster.connect(code1, 'tok-alice-browser', {
      account: alice.data.user,
    });
    const bobSock = await cluster.connect(code1, 'tok-bob-browser', { name: 'Bob' });
    expect(aliceSock.playerId).not.toBeNull();
    expect(bobSock.playerId).not.toBeNull();

    // Alice tries to create a second room from another browser/device with the same account -> 409 ALREADY_IN_ROOM
    const dupCreateAcc = await apiJson<{ code: string; activeRoomCode: string }>(
      cluster.env,
      '/api/rooms',
      {
        method: 'POST',
        cookie: alice.cookie,
        sessionToken: 'tok-alice-second-phone',
      },
    );
    expect(dupCreateAcc.status).toBe(409);
    expect(dupCreateAcc.data.code).toBe('ALREADY_IN_ROOM');
    expect(dupCreateAcc.data.activeRoomCode).toBe(code1);

    // Guest Bob tries to create a second room from the same browser -> 409 ALREADY_IN_ROOM
    const dupCreateBrowser = await apiJson<{ code: string; activeRoomCode: string }>(
      cluster.env,
      '/api/rooms',
      {
        method: 'POST',
        sessionToken: 'tok-bob-browser',
      },
    );
    expect(dupCreateBrowser.status).toBe(409);
    expect(dupCreateBrowser.data.activeRoomCode).toBe(code1);

    // Create a legitimate Room 2 by Carol; Bob trying to join Room 2 via WS gets ALREADY_IN_ROOM
    const r2 = await apiJson<{ roomCode: string }>(cluster.env, '/api/rooms', {
      method: 'POST',
      sessionToken: 'tok-carol-browser',
    });
    const code2 = r2.data.roomCode;
    const bobBlocked = await cluster.connect(code2, 'tok-bob-browser', { name: 'Bob' });
    expect(bobBlocked.closed).toBe(true);
    expect(bobBlocked.parsedMessages.at(-1)).toMatchObject({
      type: 'ALREADY_IN_ROOM',
      activeRoomCode: code1,
    });

    // Once Bob leaves Room 1's lobby, he can immediately join Room 2!
    await cluster.sendAction(code1, bobSock, {
      type: 'LEAVE_PLAYER',
      playerId: bobSock.playerId!,
    });
    const bobInR2 = await cluster.connect(code2, 'tok-bob-browser', { name: 'Bob' });
    expect(bobInR2.playerId).not.toBeNull();
  });

  it('hands off host on leave/disconnect in lobby and mid-game (even while paused!), and supports Rematch', async () => {
    const db = createTestD1();
    const cluster = createCluster(db);

    const { data: created } = await apiJson<{ roomCode: string }>(cluster.env, '/api/rooms', {
      method: 'POST',
    });
    const code = created.roomCode;

    const s1 = await cluster.connect(code, 'tok-1', { name: 'Kenji' });
    const s2 = await cluster.connect(code, 'tok-2', { name: 'Aiko' });
    const s3 = await cluster.connect(code, 'tok-3', { name: 'Ren' });
    const s4 = await cluster.connect(code, 'tok-4', { name: 'Sora' });

    expect(s1.latestView!.hostId).toBe(s1.playerId);

    // Lobby: START_GAME blocked until all 4 toggle Ready
    await cluster.sendAction(code, s1, {
      type: 'START_GAME',
      playerId: s1.playerId!,
    });
    expect(s1.parsedMessages.at(-1)).toMatchObject({
      type: 'ERROR',
      code: 'PLAYERS_NOT_READY',
    });

    // Host configures custom winningHonorScore = 4 (resets ready ticks)
    for (const s of [s1, s2, s3, s4]) {
      await cluster.sendAction(code, s, {
        type: 'TOGGLE_LOBBY_READY',
        playerId: s.playerId!,
      });
    }
    await cluster.sendAction(code, s1, {
      type: 'UPDATE_SETTINGS',
      playerId: s1.playerId!,
      settings: { winningHonorScore: 4 },
    });
    expect(s1.latestView!.players.every((p) => !p.lobbyReady)).toBe(true);

    // Host disconnects in lobby -> host automatically hands off to next connected player (s2)
    await cluster.disconnect(code, s1);
    expect(s2.latestView!.hostId).toBe(s2.playerId);

    // s1 reconnects (does NOT steal host back from connected s2)
    const s1Back = await cluster.connect(code, 'tok-1', { name: 'Kenji' });
    expect(s1Back.latestView!.hostId).toBe(s2.playerId);

    // All 4 ready up and new host s2 starts the game
    for (const s of [s1Back, s2, s3, s4]) {
      await cluster.sendAction(code, s, {
        type: 'TOGGLE_LOBBY_READY',
        playerId: s.playerId!,
      });
    }
    await cluster.sendAction(code, s2, {
      type: 'START_GAME',
      playerId: s2.playerId!,
    });
    expect(s2.latestView!.phase).toBe('HOUSE_VIEW');

    // Host s2 pauses the game while timer is running, then disconnects!
    await cluster.sendAction(code, s2, {
      type: 'TOGGLE_PAUSE',
      playerId: s2.playerId!,
    });
    expect(s3.latestView!.paused).toBe(true);
    expect(cluster.getRoom(code).storage.alarmAt).toBeNull();

    await cluster.disconnect(code, s2);
    // Host MUST hand off to a connected player while game stays paused so it can be resumed!
    const newHostId = s3.latestView!.hostId!;
    expect(newHostId).not.toBe(s2.playerId);
    expect(s3.latestView!.paused).toBe(true);

    const newHostSock = [s1Back, s3, s4].find((s) => s.playerId === newHostId)!;
    await cluster.sendAction(code, newHostSock, {
      type: 'TOGGLE_PAUSE',
      playerId: newHostId,
    });
    expect(newHostSock.latestView!.paused).toBe(false);
    expect(cluster.getRoom(code).storage.alarmAt).not.toBeNull();

    // Joining mid-game -> spectator ONLY (never takes a seat)
    const lateSpectator = await cluster.connect(code, 'tok-late', { name: 'LateGuest' });
    expect(lateSpectator.playerId).toBeNull();
    expect(lateSpectator.latestView!.self).toBeNull();

    // Drive game to GAME_OVER via timeouts (winningHonorScore = 4 so it finishes quickly)
    const room = cluster.getRoom(code);
    for (let i = 0; i < 200; i++) {
      if (room.host.getAuthoritativeState().phase === 'GAME_OVER') break;
      const target = room.storage.alarmAt ?? cluster.getClock() + 5_000;
      cluster.advanceClock(Math.max(10, target - cluster.getClock() + 10));
      await room.host.onAlarm();
    }
    expect(room.host.getAuthoritativeState().phase).toBe('GAME_OVER');

    // Host triggers REMATCH -> returns to LOBBY with same 4 players & winningHonorScore = 4 preserved!
    const activeHostId = newHostSock.latestView!.hostId!;
    const activeHostSock = [s1Back, s3, s4].find((s) => s.playerId === activeHostId)!;
    await cluster.sendAction(code, activeHostSock, {
      type: 'REMATCH',
      playerId: activeHostId,
      stepId: activeHostSock.latestView!.stepId,
    });
    expect(activeHostSock.latestView!.phase).toBe('LOBBY');
    expect(activeHostSock.latestView!.players).toHaveLength(4);
    expect(activeHostSock.latestView!.settings.winningHonorScore).toBe(4);
    expect(activeHostSock.latestView!.finalStandings).toBeNull();
  });

  it('handles everyone disconnecting (survives until expiry, then expires), kicked player ban, names (blank/dup/long/emoji), wrong/full rooms, and two tabs', async () => {
    const db = createTestD1();
    const cluster = createCluster(db);

    // 1. Wrong/non-existent room code
    const wrongStatus = await apiJson<RoomStatusResponse>(cluster.env, '/api/rooms/ZZZZ');
    expect(wrongStatus.data.exists).toBe(false);
    expect(wrongStatus.data.status).toBe('NOT_FOUND');

    const wrongWs = await cluster.connect('ZZZZ', 'tok-typo', { name: 'Kenji' });
    expect(wrongWs.closed).toBe(true);
    expect(wrongWs.parsedMessages.at(-1)).toMatchObject({
      type: 'ERROR',
      code: 'ROOM_NOT_FOUND',
    });

    // 2. Create a room and test name handling (blank/invisible, duplicate, very long, emoji)
    const { data: r } = await apiJson<{ roomCode: string }>(cluster.env, '/api/rooms', {
      method: 'POST',
    });
    const code = r.roomCode;

    // Invisible zero-width blank name rejected
    const blankSock = await cluster.connect(code, 'tok-blank', { name: '\u200B   ' });
    expect(blankSock.playerId).toBeNull();
    expect(blankSock.parsedMessages.at(-1)).toMatchObject({
      type: 'ERROR',
      code: 'INVALID_NAME',
    });

    const p1 = await cluster.connect(code, 'tok-p1', { name: 'Kenji' });
    const p2 = await cluster.connect(code, 'tok-p2', { name: 'kenji' }); // duplicate case-insensitive!
    const p3 = await cluster.connect(code, 'tok-p3', { name: '🥷🌸 Ninja' }); // emoji preserved!
    const p4 = await cluster.connect(code, 'tok-p4', {
      name: 'SuperExtremelyLongShinobiNameBeyondLimit1234567890',
    });

    const names = p1.latestView!.players.map((p) => p.name);
    expect(names[0]).toBe('Kenji');
    expect(names[1]).toBe('kenji (2)');
    expect(names[2]).toBe('🥷🌸 Ninja');
    expect(Array.from(names[3]!).length).toBeLessThanOrEqual(20);

    // 3. Two tabs of the same player open at once -> Tab 1 gets REPLACED
    const p1Tab2 = await cluster.connect(code, 'tok-p1', { name: 'Kenji' });
    expect(p1.closed).toBe(true);
    expect(p1.parsedMessages.some((m) => m.type === 'REPLACED')).toBe(true);
    expect(p1Tab2.playerId).toBe(p1.playerId);

    // 4. Kicked player CANNOT rejoin via room link OR via old rejoin code
    const p2OldCode = p2.rejoinCode!;
    await cluster.sendAction(code, p1Tab2, {
      type: 'KICK_PLAYER',
      playerId: p1Tab2.playerId!,
      targetPlayerId: p2.playerId!,
    });
    expect(p2.closed).toBe(true);

    const p2RejoinByLink = await cluster.connect(code, 'tok-p2', { name: 'Kenji' });
    expect(p2RejoinByLink.closed).toBe(true);
    expect(p2RejoinByLink.parsedMessages.at(-1)).toMatchObject({ type: 'KICKED' });

    const p2RejoinByCode = await cluster.connect(code, 'tok-p2-other', {
      rejoinCode: p2OldCode,
    });
    expect(p2RejoinByCode.parsedMessages.at(-1)).toMatchObject({
      type: 'ERROR',
      code: 'INVALID_REJOIN_CODE',
    });

    // 5. Fill lobby to 11 seats -> 12th player gets ROOM_FULL, but spectateOnly succeeds
    const extraSocks: MockSocket[] = [];
    for (let i = 0; i < 8; i++) {
      extraSocks.push(
        await cluster.connect(code, `tok-extra-${i}`, { name: `Shinobi${i}` }),
      );
    }
    expect(p1Tab2.latestView!.players).toHaveLength(11);

    const twelfth = await cluster.connect(code, 'tok-12', { name: 'Twelfth' });
    expect(twelfth.playerId).toBeNull();
    expect(twelfth.parsedMessages.at(-1)).toMatchObject({
      type: 'ERROR',
      code: 'ROOM_FULL',
    });

    const specOnFull = await cluster.connect(code, 'tok-12-spec', {
      name: 'Watcher',
      spectateOnly: true,
    });
    expect(specOnFull.playerId).toBeNull();
    expect(specOnFull.latestView!.players).toHaveLength(11);

    // 6. Everyone disconnects -> room survives before expiry, then expires cleanly after TTL
    for (const s of [p1Tab2, p3, p4, ...extraSocks, specOnFull]) {
      await cluster.disconnect(code, s);
    }
    const room = cluster.getRoom(code);
    expect(room.host.getLifecycleForTest().expireAt).not.toBeNull();

    // Reconnecting BEFORE expiry resumes the room cleanly!
    cluster.advanceClock(30_000); // < 60_000 emptyLobbyExpireMs
    const p1Returns = await cluster.connect(code, 'tok-p1', { name: 'Kenji' });
    expect(p1Returns.playerId).toBe(p1Tab2.playerId);
    expect(room.host.getLifecycleForTest().expireAt).toBeNull();

    // Now disconnect again and let expiry alarm fire
    await cluster.disconnect(code, p1Returns);
    cluster.advanceClock(65_000);
    await room.host.onAlarm();
    expect(room.host.getLifecycleForTest().status).toBe('EXPIRED');

    const expiredStatus = await apiJson<RoomStatusResponse>(cluster.env, `/api/rooms/${code}`);
    expect(expiredStatus.data.status).toBe('EXPIRED');

    const afterExpiry = await cluster.connect(code, 'tok-p1', { name: 'Kenji' });
    expect(afterExpiry.closed).toBe(true);
    expect(afterExpiry.parsedMessages.at(-1)).toMatchObject({
      type: 'ERROR',
      code: 'ROOM_EXPIRED',
    });
  });

  it('Admin page lists open rooms with ZERO hidden game info, rejects non-admins, and closes stuck rooms cleanly', async () => {
    const db = createTestD1();
    const cluster = createCluster(db, { adminUsername: 'sensei_root' });

    const admin = await apiJson<{ user: AuthUser }>(cluster.env, '/api/auth/signup', {
      method: 'POST',
      body: { username: 'sensei_root', password: 'admin-password-123', displayName: 'Sensei' },
    });
    const normal = await apiJson<{ user: AuthUser }>(cluster.env, '/api/auth/signup', {
      method: 'POST',
      body: { username: 'normal_user', password: 'user-password-123', displayName: 'Kenji' },
    });

    // Non-admin blocked from admin rooms endpoints (403)
    const deniedList = await apiJson(cluster.env, '/api/admin/rooms', {
      cookie: normal.cookie,
    });
    expect(deniedList.status).toBe(403);

    // Start a real 4-player game so Houses & hands exist on the server
    const { data: created } = await apiJson<{ roomCode: string }>(cluster.env, '/api/rooms', {
      method: 'POST',
    });
    const code = created.roomCode;
    const s1 = await cluster.connect(code, 'tok-a1', { account: normal.data.user });
    const s2 = await cluster.connect(code, 'tok-a2', { name: 'Aiko' });
    const s3 = await cluster.connect(code, 'tok-a3', { name: 'Ren' });
    const s4 = await cluster.connect(code, 'tok-a4', { name: 'Sora' });

    for (const s of [s1, s2, s3, s4]) {
      await cluster.sendAction(code, s, {
        type: 'TOGGLE_LOBBY_READY',
        playerId: s.playerId!,
      });
    }
    await cluster.sendAction(code, s1, { type: 'START_GAME', playerId: s1.playerId! });

    // Admin fetches open rooms -> sees room code, stage, player names, connected status, lastActivityAt
    const listRes = await apiJson<{ rooms: AdminRoomInfo[] }>(
      cluster.env,
      '/api/admin/rooms',
      { cookie: admin.cookie },
    );
    expect(listRes.status).toBe(200);
    expect(listRes.data.rooms).toHaveLength(1);
    const listed = listRes.data.rooms[0]!;
    expect(listed.roomCode).toBe(code);
    expect(listed.phase).toBe('HOUSE_VIEW');
    expect(listed.roundNumber).toBe(1);
    expect(listed.players).toHaveLength(4);
    expect(listed.lastActivityAt).toBeGreaterThan(0);

    // STRICT LEAK CHECK: Admin response MUST NEVER contain Houses, hands, tokens, or login usernames
    const serialized = JSON.stringify(listRes.data);
    expect(serialized).not.toContain('LOTUS');
    expect(serialized).not.toContain('CRANE');
    expect(serialized).not.toContain('RONIN');
    expect(serialized).not.toContain('houseCard');
    expect(serialized).not.toContain('hand');
    expect(serialized).not.toContain('tokens');
    expect(serialized).not.toContain('normal_user');

    // Non-admin cannot close room (403)
    const deniedClose = await apiJson(cluster.env, `/api/admin/rooms/${code}/close`, {
      method: 'POST',
      cookie: normal.cookie,
    });
    expect(deniedClose.status).toBe(403);

    // Admin closes the stuck room -> all players receive ROOM_CLOSED & sockets close, room leaves open list, member lock freed!
    const closeRes = await apiJson<{ ok: boolean }>(
      cluster.env,
      `/api/admin/rooms/${code}/close`,
      { method: 'POST', cookie: admin.cookie },
    );
    expect(closeRes.status).toBe(200);
    for (const s of [s1, s2, s3, s4]) {
      expect(s.closed).toBe(true);
      expect(s.parsedMessages.some((m) => m.type === 'ROOM_CLOSED')).toBe(true);
    }

    const listAfter = await apiJson<{ rooms: AdminRoomInfo[] }>(
      cluster.env,
      '/api/admin/rooms',
      { cookie: admin.cookie },
    );
    expect(listAfter.data.rooms).toHaveLength(0);

    // Normal user's active room lock was cleared so they can create a new room immediately!
    const activeAfter = await apiJson<{ activeRoomCode: string | null }>(
      cluster.env,
      '/api/rooms/active',
      { cookie: normal.cookie, sessionToken: 'tok-a1' },
    );
    expect(activeAfter.data.activeRoomCode).toBeNull();
  });

  it('handles unreachable Durable Objects gracefully on create (no D1 orphan, 503 DAILY_LIMIT / ROOMS_UNAVAILABLE), admin close (roomReached: false), and D1-only stale cleanup', async () => {
    const db = createTestD1();
    let clock = 10_000_000;
    const nowFn = () => clock;

    const baseEnv: ApiEnv = {
      DB: db,
      ADMIN_USERNAME: 'sensei_root',
    };

    const admin = await apiJson<{ user: AuthUser }>(baseEnv, '/api/auth/signup', {
      method: 'POST',
      body: { username: 'sensei_root', password: 'admin-password-123', displayName: 'Sensei' },
    });

    // 1. onInitRoom throws Cloudflare free-tier daily cap error -> 503 DAILY_LIMIT, ZERO row left in D1
    const capEnv: ApiEnv = {
      ...baseEnv,
      onInitRoom: async () => {
        throw new Error('Exceeded allowed volume of requests in Durable Objects free tier.');
      },
    };
    const capRes = await apiJson<{ code: string; error: string }>(capEnv, '/api/rooms', {
      method: 'POST',
      cookie: admin.cookie,
      sessionToken: 'tok-cap-1',
    });
    expect(capRes.status).toBe(503);
    expect(capRes.data.code).toBe('DAILY_LIMIT');

    // No orphan row in admin list and no ALREADY_IN_ROOM lock
    const afterCapList = await apiJson<{ rooms: AdminRoomInfo[] }>(baseEnv, '/api/admin/rooms', {
      cookie: admin.cookie,
    });
    expect(afterCapList.data.rooms).toHaveLength(0);
    const afterCapActive = await apiJson<{ activeRoomCode: string | null }>(
      baseEnv,
      '/api/rooms/active',
      { cookie: admin.cookie, sessionToken: 'tok-cap-1' },
    );
    expect(afterCapActive.data.activeRoomCode).toBeNull();

    // 2. onInitRoom throws generic error -> 503 ROOMS_UNAVAILABLE, ZERO row left in D1
    const errEnv: ApiEnv = {
      ...baseEnv,
      onInitRoom: async () => {
        throw new Error('Transient DO outage');
      },
    };
    const errRes = await apiJson<{ code: string; error: string }>(errEnv, '/api/rooms', {
      method: 'POST',
      sessionToken: 'tok-cap-2',
    });
    expect(errRes.status).toBe(503);
    expect(errRes.data.code).toBe('ROOMS_UNAVAILABLE');

    // 3. Admin close when onCloseRoom throws -> D1 row STILL closed, returns { ok: true, roomReached: false }
    const created = await apiJson<{ roomCode: string }>(
      { ...baseEnv, onInitRoom: async () => {} },
      '/api/rooms',
      { method: 'POST' },
    );
    expect(created.status).toBe(201);
    const stuckCode = created.data.roomCode;

    const failCloseEnv: ApiEnv = {
      ...baseEnv,
      onCloseRoom: async () => {
        throw new Error('Exceeded allowed volume of requests in Durable Objects free tier.');
      },
    };
    const closeRes = await apiJson<{ ok: boolean; roomCode: string; roomReached: boolean }>(
      failCloseEnv,
      `/api/admin/rooms/${stuckCode}/close`,
      { method: 'POST', cookie: admin.cookie },
    );
    expect(closeRes.status).toBe(200);
    expect(closeRes.data).toEqual({
      ok: true,
      roomCode: stuckCode,
      roomReached: false,
    });

    const listAfterFailClose = await apiJson<{ rooms: AdminRoomInfo[] }>(
      baseEnv,
      '/api/admin/rooms',
      { cookie: admin.cookie },
    );
    expect(listAfterFailClose.data.rooms).toHaveLength(0);

    // 4. Admin "Remove stale rooms" closes empty rooms inactive > 1 hour (D1 only, never calls DO)
    const registry = new RoomRegistryService({ db, now: nowFn });
    await registry.createRoom('STAL'); // empty, created at t=10_000_000
    await registry.syncRoomSnapshot({
      roomCode: 'OCCU',
      status: 'LOBBY',
      phase: 'LOBBY',
      roundNumber: 0,
      players: [{ name: 'Kenji', connected: false, isHost: true }],
      lastActivityAt: clock,
      members: [],
    });

    // Advance 65 minutes and create one fresh empty room
    clock += 65 * 60_000;
    await registry.createRoom('FRSH');

    let doCalled = false;
    const cleanupRes = await handleApiRequest(
      new Request('http://local/api/admin/rooms/cleanup-stale', {
        method: 'POST',
        headers: { Cookie: admin.cookie! },
      }),
      {
        ...baseEnv,
        onCloseRoom: async () => {
          doCalled = true;
        },
      },
      nowFn,
    );
    expect(cleanupRes!.status).toBe(200);
    const cleanupJson = (await cleanupRes!.json()) as {
      ok: boolean;
      closedCount: number;
      roomCodes: string[];
    };
    expect(doCalled).toBe(false);
    expect(cleanupJson.closedCount).toBe(1);
    expect(cleanupJson.roomCodes).toEqual(['STAL']);

    const remaining = await registry.listOpenRooms();
    expect(remaining.map((r) => r.roomCode).sort()).toEqual(['FRSH', 'OCCU']);
  });
});
