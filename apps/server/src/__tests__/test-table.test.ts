import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { chooseBotAction, playerNeedsAction } from '@notn/engine';
import type {
  AdminRoomInfo,
  PlayerGameView,
  ServerMessage,
  TestTableMeta,
} from '@notn/shared';
import type { D1LikeDatabase, MatchPlayerStatCommit } from '../accounts-service.js';
import { handleApiRequest, type ApiEnv } from '../api.js';
import {
  RoomHost,
  type ConnectionMeta,
  type RoomConnection,
  type RoomStorageAdapter,
} from '../room-host.js';
import { RoomRegistryService } from '../room-registry.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const MIGRATION_1 = readFileSync(
  join(__dirname, '../../migrations/0001_accounts_and_stats.sql'),
  'utf8',
);
const MIGRATION_2 = readFileSync(
  join(__dirname, '../../migrations/0002_room_registry.sql'),
  'utf8',
);

function createSqliteD1(): D1LikeDatabase {
  const db = new DatabaseSync(':memory:');
  db.exec(MIGRATION_1);
  db.exec(MIGRATION_2);
  return {
    prepare(query: string) {
      let bound: unknown[] = [];
      const stmt = {
        bind(...values: unknown[]) {
          bound = values;
          return stmt;
        },
        async first<T = Record<string, unknown>>() {
          const row = db.prepare(query).get(...(bound as never[]));
          return (row ?? null) as T | null;
        },
        async all<T = Record<string, unknown>>() {
          const rows = db.prepare(query).all(...(bound as never[]));
          return { results: rows as T[] };
        },
        async run() {
          const info = db.prepare(query).run(...(bound as never[]));
          return { success: true, meta: { changes: Number(info.changes) } };
        },
      };
      return stmt;
    },
  };
}

class TrackedStorage implements RoomStorageAdapter {
  private map = new Map<string, unknown>();
  public alarmAt: number | null = null;
  public setAlarmCount = 0;

  async get<T>(key: string): Promise<T | undefined> {
    const v = this.map.get(key);
    return v === undefined ? undefined : (JSON.parse(JSON.stringify(v)) as T);
  }
  async put<T>(key: string, value: T): Promise<void> {
    this.map.set(key, JSON.parse(JSON.stringify(value)));
  }
  async setAlarm(ts: number): Promise<void> {
    this.setAlarmCount++;
    this.alarmAt = ts;
  }
  async deleteAlarm(): Promise<void> {
    this.alarmAt = null;
  }
}

class TestSocket implements RoomConnection {
  public meta: ConnectionMeta | null = null;
  public closed = false;
  public closeCode?: number;
  public messages: ServerMessage[] = [];
  public latestView: PlayerGameView | null = null;
  public latestTestMeta: TestTableMeta | null = null;

  constructor(public readonly id: string) {}

  send(payload: string): void {
    const msg = JSON.parse(payload) as ServerMessage;
    this.messages.push(msg);
    if (msg.type === 'STATE') this.latestView = msg.view;
    if (msg.type === 'TEST_META') this.latestTestMeta = msg.meta;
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

describe('Admin Test Table & Bot Sandbox', () => {
  it('enforces admin-only creation (403 for non-admin), private owner-only join, and refuses TEST_* in normal rooms', async () => {
    const db = createSqliteD1();
    const env: ApiEnv = {
      DB: db,
      ADMIN_USERNAME: 'boss_admin',
    };

    // Sign up regular player & admin
    const signupReq = (username: string, displayName: string) =>
      handleApiRequest(
        new Request('http://local/api/auth/signup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password: 'Password123!', displayName }),
        }),
        env,
      );

    const userRes = (await signupReq('normal_user', 'Kenji'))!;
    const userCookie = userRes.headers.get('Set-Cookie')!.split(';')[0]!;
    const adminRes = (await signupReq('boss_admin', 'Sensei'))!;
    const adminCookie = adminRes.headers.get('Set-Cookie')!.split(';')[0]!;
    const adminBody = (await adminRes.json()) as { user: { id: string } };

    // 1. Non-admin gets 403 TEST_TABLE_ADMIN_ONLY
    const denied = (await handleApiRequest(
      new Request('http://local/api/rooms', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: userCookie,
          'X-Session-Token': 'tok-user',
        },
        body: JSON.stringify({ testTable: true }),
      }),
      env,
    ))!;
    expect(denied.status).toBe(403);
    const deniedJson = (await denied.json()) as { code: string };
    expect(deniedJson.code).toBe('TEST_TABLE_ADMIN_ONLY');

    // 2. Guest also gets 403
    const guestDenied = (await handleApiRequest(
      new Request('http://local/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ testTable: true }),
      }),
      env,
    ))!;
    expect(guestDenied.status).toBe(403);

    // 3. Admin succeeds & room is tagged isTestTable in Admin room list
    const okRes = (await handleApiRequest(
      new Request('http://local/api/rooms', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: adminCookie,
          'X-Session-Token': 'tok-admin',
        },
        body: JSON.stringify({ testTable: true }),
      }),
      env,
    ))!;
    expect(okRes.status).toBe(201);
    const created = (await okRes.json()) as { roomCode: string; testTable: boolean };
    expect(created.testTable).toBe(true);

    const listRes = (await handleApiRequest(
      new Request('http://local/api/admin/rooms', {
        method: 'GET',
        headers: { Cookie: adminCookie },
      }),
      env,
    ))!;
    const listJson = (await listRes.json()) as { rooms: AdminRoomInfo[] };
    const listed = listJson.rooms.find((r) => r.roomCode === created.roomCode);
    expect(listed?.isTestTable).toBe(true);

    // 4. RoomHost: non-owner cannot join test table (not even as spectator)
    const storage = new TrackedStorage();
    const conns: TestSocket[] = [];
    const statCommits: MatchPlayerStatCommit[][] = [];
    const registry = new RoomRegistryService({ db });

    const testHost = new RoomHost({
      roomCode: created.roomCode,
      storage,
      getConnections: () => conns,
      onRegistrySync: (snap) => registry.syncRoomSnapshot(snap),
      onGameOver: (commits) => {
        statCommits.push(commits);
      },
    });
    await testHost.markCreated({
      testTable: true,
      ownerAccountId: adminBody.user.id,
      ownerSessionToken: 'tok-admin',
    });

    const intruder = new TestSocket('c-intruder');
    intruder.setMeta({
      playerId: null,
      sessionToken: null,
      accountId: 'someone-else',
    });
    conns.push(intruder);
    await testHost.onMessage(
      intruder,
      JSON.stringify({ type: 'HELLO', sessionToken: 'tok-intruder', name: 'Sneak', spectateOnly: true }),
    );
    expect(intruder.closed).toBe(true);
    expect(intruder.closeCode).toBe(4003);
    expect(intruder.messages.some((m) => m.type === 'ERROR' && m.code === 'TEST_TABLE_PRIVATE')).toBe(
      true,
    );
    // Intruder trying TEST_ADD_BOT is refused
    await testHost.onMessage(intruder, JSON.stringify({ type: 'TEST_ADD_BOT' }));
    expect(intruder.messages.some((m) => m.type === 'ERROR' && m.code === 'TEST_TABLE_FORBIDDEN')).toBe(
      true,
    );

    // 5. Normal room refuses every TEST_* message
    const normalStorage = new TrackedStorage();
    const normalConns: TestSocket[] = [];
    const normalHost = new RoomHost({
      roomCode: 'NORM',
      storage: normalStorage,
      getConnections: () => normalConns,
    });
    await normalHost.markCreated();
    const normalSock = new TestSocket('c-norm');
    normalConns.push(normalSock);
    await normalHost.onMessage(
      normalSock,
      JSON.stringify({ type: 'HELLO', sessionToken: 'tok-n1', name: 'Kenji' }),
    );
    for (const testMsg of [
      { type: 'TEST_ADD_BOT' },
      { type: 'TEST_REMOVE_BOT', playerId: 'p-1' },
      { type: 'TEST_SET_SEAT', playerId: 'p-1' },
      { type: 'TEST_SET_BOT_MODE', playerId: 'p-1', mode: 'MANUAL' },
      { type: 'TEST_STEP_BOTS' },
      { type: 'TEST_RUN_TO_NEXT_ROUND' },
    ]) {
      await normalHost.onMessage(normalSock, JSON.stringify(testMsg));
    }
    const refused = normalSock.messages.filter(
      (m) => m.type === 'ERROR' && m.code === 'TEST_TABLE_ONLY',
    );
    expect(refused).toHaveLength(6);
    expect(normalSock.latestTestMeta).toBeNull();
  });

  it('plays a full 5-player test game with 4 Auto bots, writes 0 match stats, and uses no more alarm runs than 5 humans', async () => {
    const runMatch = async (mode: 'TEST_WITH_4_BOTS' | '5_HUMANS') => {
      let clock = 1_000_000;
      const storage = new TrackedStorage();
      const conns: TestSocket[] = [];
      let statsRecordedCount = 0;
      let alarmRuns = 0;

      const host = new RoomHost({
        roomCode: mode === 'TEST_WITH_4_BOTS' ? 'TBOT' : 'THUM',
        storage,
        getConnections: () => conns,
        now: () => clock,
        seed: 777,
        settings: { timersEnabled: false, winningHonorScore: 6 },
        onGameOver: () => {
          statsRecordedCount++;
        },
      });

      if (mode === 'TEST_WITH_4_BOTS') {
        await host.markCreated({
          testTable: true,
          ownerAccountId: 'acc-admin',
          ownerSessionToken: 'tok-admin',
        });
        const owner = new TestSocket('c-owner');
        owner.setMeta({
          playerId: null,
          sessionToken: null,
          accountId: 'acc-admin',
          accountDisplayName: 'Sensei',
        });
        conns.push(owner);
        await host.onMessage(
          owner,
          JSON.stringify({ type: 'HELLO', sessionToken: 'tok-admin', name: 'Sensei' }),
        );
        // Add 4 bots (total 5 players)
        for (let i = 0; i < 4; i++) {
          await host.onMessage(owner, JSON.stringify({ type: 'TEST_ADD_BOT' }));
        }
        expect(owner.latestView!.players).toHaveLength(5);
        expect(owner.latestView!.settings.timersEnabled).toBe(false);

        // Ready owner (bots are already ready) and start game
        const ownerId = owner.latestView!.hostId!;
        await host.onMessage(
          owner,
          JSON.stringify({ type: 'ACTION', action: { type: 'TOGGLE_LOBBY_READY', playerId: ownerId } }),
        );
        await host.onMessage(
          owner,
          JSON.stringify({
            type: 'ACTION',
            action: { type: 'START_GAME', playerId: ownerId, stepId: owner.latestView!.stepId },
          }),
        );

        let rng = 555;
        let guard = 0;
        while (host.getAuthoritativeState().phase !== 'GAME_OVER' && guard < 1_000) {
          guard++;
          const view = owner.latestView!;
          if (playerNeedsAction(view)) {
            const pick = chooseBotAction(view, rng);
            rng = pick.nextSeed;
            await host.onMessage(
              owner,
              JSON.stringify({ type: 'ACTION', action: pick.action! }),
            );
          } else if (storage.alarmAt !== null) {
            clock = Math.max(clock + 10, storage.alarmAt);
            alarmRuns++;
            await host.onAlarm();
          } else {
            break;
          }
        }
        const rounds = owner.latestView?.roundNumber ?? 1;
        expect(host.getAuthoritativeState().phase).toBe('GAME_OVER');
        return { alarmRuns, rounds, alarmsPerRound: alarmRuns / Math.max(1, rounds), statsRecordedCount };
      } else {
        await host.markCreated();
        const sockets: TestSocket[] = [];
        for (let i = 0; i < 5; i++) {
          const s = new TestSocket(`c-${i}`);
          conns.push(s);
          sockets.push(s);
          await host.onMessage(
            s,
            JSON.stringify({ type: 'HELLO', sessionToken: `tok-${i}`, name: `P${i + 1}` }),
          );
          const pid = s.latestView!.self!.id;
          await host.onMessage(
            s,
            JSON.stringify({ type: 'ACTION', action: { type: 'TOGGLE_LOBBY_READY', playerId: pid } }),
          );
        }
        await host.onMessage(
          sockets[0]!,
          JSON.stringify({
            type: 'ACTION',
            action: {
              type: 'START_GAME',
              playerId: sockets[0]!.latestView!.hostId!,
              stepId: sockets[0]!.latestView!.stepId,
            },
          }),
        );

        let rng = 555;
        let guard = 0;
        while (host.getAuthoritativeState().phase !== 'GAME_OVER' && guard < 1_500) {
          guard++;
          let acted = false;
          for (const s of sockets) {
            if (s.latestView && playerNeedsAction(s.latestView)) {
              const pick = chooseBotAction(s.latestView, rng);
              rng = pick.nextSeed;
              await host.onMessage(
                s,
                JSON.stringify({ type: 'ACTION', action: pick.action! }),
              );
              acted = true;
              break;
            }
          }
          if (!acted) {
            if (storage.alarmAt !== null) {
              clock = Math.max(clock + 10, storage.alarmAt);
              alarmRuns++;
              await host.onAlarm();
            } else {
              break;
            }
          }
        }
        const rounds = sockets[0]?.latestView?.roundNumber ?? 1;
        expect(host.getAuthoritativeState().phase).toBe('GAME_OVER');
        return { alarmRuns, rounds, alarmsPerRound: alarmRuns / Math.max(1, rounds), statsRecordedCount };
      }
    };

    const botResult = await runMatch('TEST_WITH_4_BOTS');
    const humanResult = await runMatch('5_HUMANS');

    // Test table writes ZERO match stats
    expect(botResult.statsRecordedCount).toBe(0);
    // Test game with 4 Auto bots uses no more alarm runs per round than 5 humans (fixed beats only, 0 per-bot alarms)
    expect(botResult.alarmsPerRound).toBeLessThanOrEqual(humanResult.alarmsPerRound + 0.5);
    expect(botResult.alarmsPerRound).toBeLessThanOrEqual(12);
  });

  it('closes a test table immediately when the admin leaves so it does not linger in the room list', async () => {
    const storage = new TrackedStorage();
    const conns: TestSocket[] = [];
    let lastRegistryStatus: string | null = null;
    const host = new RoomHost({
      roomCode: 'TEND',
      storage,
      getConnections: () => conns,
      onRegistrySync: (snap) => {
        lastRegistryStatus = snap.status;
      },
    });
    await host.markCreated({ testTable: true, ownerAccountId: 'acc-admin' });

    const owner = new TestSocket('c-owner');
    owner.setMeta({
      playerId: null,
      sessionToken: null,
      guestName: null,
      accountId: 'acc-admin',
      accountDisplayName: 'Admin',
      accountAvatarStandee: 1,
    });
    conns.push(owner);
    await host.onMessage(owner, JSON.stringify({ type: 'HELLO', sessionToken: 'tok-admin', name: 'Admin' }));
    expect(lastRegistryStatus).toBe('LOBBY');

    // Admin disconnects -> test table closes immediately (no lingering open room)
    conns.length = 0;
    await host.onClose(owner);
    expect(host.getLifecycleForTest().status).toBe('CLOSED');
    expect(lastRegistryStatus).toBe('CLOSED');
    expect(storage.alarmAt).toBeNull();
  });
});
