import { createServer, type Server as HttpServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import type { D1LikeDatabase, D1LikeStatement } from '../../../apps/server/src/accounts-service.js';
import { handleApiRequest } from '../../../apps/server/src/api.js';
import {
  RoomHost,
  type ConnectionMeta,
  type RoomConnection,
  type RoomStorageAdapter,
} from '../../../apps/server/src/room-host.js';
import { RoomRegistryService } from '../../../apps/server/src/room-registry.js';

const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { WebSocketServer } = require('ws') as {
  WebSocketServer: new (opts: { noServer: boolean }) => {
    handleUpgrade: (
      req: import('node:http').IncomingMessage,
      socket: import('node:net').Socket,
      head: Buffer,
      cb: (
        ws: import('node:events').EventEmitter & {
          readyState: number;
          send: (data: string) => void;
          close: (code?: number, reason?: string) => void;
        },
      ) => void,
    ) => void;
    close: (cb?: () => void) => void;
  };
};

const MIGRATION_1 = readFileSync(
  resolve(process.cwd(), '../server/migrations/0001_accounts_and_stats.sql'),
  'utf8',
);
const MIGRATION_2 = readFileSync(
  resolve(process.cwd(), '../server/migrations/0002_room_registry.sql'),
  'utf8',
);

function createSqliteD1(): D1LikeDatabase {
  const raw = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON;');
  raw.exec(MIGRATION_1);
  raw.exec(MIGRATION_2);
  const makeStmt = (query: string, bound: unknown[] = []): D1LikeStatement => ({
    bind(...values: unknown[]) {
      return makeStmt(query, values);
    },
    async first<T = Record<string, unknown>>() {
      return ((raw.prepare(query).get(...(bound as SQLInputValue[])) as T | undefined) ?? null);
    },
    async all<T = Record<string, unknown>>() {
      return { results: raw.prepare(query).all(...(bound as SQLInputValue[])) as T[] };
    },
    async run() {
      return raw.prepare(query).run(...(bound as SQLInputValue[]));
    },
  });
  return { prepare: (q) => makeStmt(q) };
}

class LocalStorage implements RoomStorageAdapter {
  private map = new Map<string, unknown>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  public onAlarmCallback: (() => void) | null = null;
  async get<T>(k: string) {
    const v = this.map.get(k);
    return v === undefined ? undefined : (JSON.parse(JSON.stringify(v)) as T);
  }
  async put<T>(k: string, v: T) {
    this.map.set(k, JSON.parse(JSON.stringify(v)));
  }
  async setAlarm(ts: number) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.onAlarmCallback?.();
    }, Math.max(5, ts - Date.now()));
  }
  async deleteAlarm() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
  dispose() {
    if (this.timer) clearTimeout(this.timer);
  }
}

async function startFullLocalServer(port = 8789) {
  const db = createSqliteD1();
  const registry = new RoomRegistryService({ db });
  const rooms = new Map<
    string,
    { host: RoomHost; storage: LocalStorage; conns: Set<RoomConnection> }
  >();
  let connSeq = 1;

  function getOrCreateRoom(rawCode: string) {
    const code = rawCode.toUpperCase();
    let entry = rooms.get(code);
    if (!entry) {
      const storage = new LocalStorage();
      const conns = new Set<RoomConnection>();
      const host = new RoomHost({
        roomCode: code,
        storage,
        requireCreated: true,
        getConnections: () => Array.from(conns),
        seed: 555123,
        settings: {
          houseViewMs: 12_000,
          draftPickMs: 12_000,
          phaseBeatMs: 500,
          declareMs: 12_000,
          resolveActionMs: 12_000,
          reactionMs: 8_000,
          revealBeatMs: 1_000,
          scoringBeatMs: 1_000,
          winningHonorScore: 10,
        },
        onCheckActiveRoom: (arg) => registry.findActiveRoomForMember(arg),
        onRegistrySync: (snap) => registry.syncRoomSnapshot(snap),
      });
      storage.onAlarmCallback = () => {
        void host.onAlarm();
      };
      entry = { host, storage, conns };
      rooms.set(code, entry);
    }
    return entry;
  }

  const wss = new WebSocketServer({ noServer: true });
  const httpServer: HttpServer = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = chunks.length > 0 ? Buffer.concat(chunks) : undefined;
    const url = `http://127.0.0.1:${port}${req.url ?? '/'}`;
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) {
      if (typeof v === 'string') headers.set(k, v);
      else if (Array.isArray(v)) headers.set(k, v.join(', '));
    }
    const webReq = new Request(url, {
      method: req.method ?? 'GET',
      headers,
      body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body,
    });
    const apiRes = await handleApiRequest(webReq, {
      DB: db,
      ADMIN_USERNAME: 'admin_tester',
      onInitRoom: async (code) => {
        await getOrCreateRoom(code).host.markCreated();
      },
      onCloseRoom: async (code, reason) => {
        await getOrCreateRoom(code).host.closeByAdmin(reason);
      },
    });
    if (!apiRes) {
      res.statusCode = 404;
      res.end('Not found');
      return;
    }
    res.statusCode = apiRes.status;
    apiRes.headers.forEach((v, k) => res.setHeader(k, v));
    const buf = Buffer.from(await apiRes.arrayBuffer());
    res.end(buf);
  });

  httpServer.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`);
    const match = /^\/parties\/game-room\/([^/]+)/.exec(url.pathname);
    if (!match) {
      socket.destroy();
      return;
    }
    const room = getOrCreateRoom(match[1]!);
    wss.handleUpgrade(req, socket, head, (ws) => {
      let meta: ConnectionMeta | null = null;
      const wrapped: RoomConnection = {
        id: `edge-conn-${connSeq++}`,
        send: (payload) => {
          if (ws.readyState === 1) ws.send(payload);
        },
        close: (code, reason) => ws.close(code, reason),
        getMeta: () => meta,
        setMeta: (m) => {
          meta = m;
        },
      };
      room.conns.add(wrapped);
      void room.host.onConnect(wrapped);

      ws.on('message', (data: Buffer | string) => {
        const raw = typeof data === 'string' ? data : data.toString('utf8');
        void room.host.onMessage(wrapped, raw);
      });
      ws.on('close', () => {
        room.conns.delete(wrapped);
        void room.host.onClose(wrapped);
      });
    });
  });

  await new Promise<void>((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(port, '127.0.0.1', () => resolve());
  });

  return {
    rooms,
    async close() {
      for (const r of rooms.values()) {
        r.storage.dispose();
        for (const c of r.conns) c.close(1000, 'Teardown');
      }
      await new Promise<void>((r) => wss.close(() => r()));
      await new Promise<void>((r) => httpServer.close(() => r()));
    },
  };
}

async function openFreshPage(context: BrowserContext): Promise<Page> {
  const page = await context.newPage();
  await page.addInitScript(() => {
    window.localStorage.setItem('notn_tutorial_seen', '1');
  });
  return page;
}

test.describe.serial('Edge Cases, Admin Console, and Player Settings E2E', () => {
  let srv: Awaited<ReturnType<typeof startFullLocalServer>>;

  test.beforeAll(async () => {
    srv = await startFullLocalServer(8789);
  });

  test.afterAll(async () => {
    await srv?.close();
  });

  test('covers wrong code, duplicate/emoji names, two tabs, kicked ban, lobby ready guard, host handoff while paused, spectator mid-game, and one-active-room banner', async ({
    browser,
  }) => {
    const ctxs = await Promise.all([
      browser.newContext(),
      browser.newContext(),
      browser.newContext(),
      browser.newContext(),
      browser.newContext(),
    ]);

    try {
      const p1 = await openFreshPage(ctxs[0]!);
      await p1.goto('/');

      // 1. Typing a wrong/non-existent room code shows clear error (never creates a phantom room)
      await p1.getByPlaceholder('e.g. Kenji').fill('Kenji');
      await p1.getByLabel('4-letter room code').fill('ZZZZ');
      await p1.getByRole('button', { name: 'Join Room' }).click();
      await expect(p1.getByText(/Room ZZZZ does not exist/i)).toBeVisible();

      // 2. Player 1 creates a real room
      await p1.getByRole('button', { name: 'Create New Room' }).click();
      await expect(p1.getByText('Shinobi Seated')).toBeVisible({ timeout: 10_000 });
      const roomCode = (await p1.getByTestId('lobby-room-code').innerText()).trim();

      // 3. Same browser opening Home in a second tab sees "Active Game in Progress" with Return link
      const p1HomeTab = await openFreshPage(ctxs[0]!);
      await p1HomeTab.goto('/');
      await expect(p1HomeTab.getByTestId('active-room-banner')).toContainText(roomCode, {
        timeout: 5_000,
      });
      await p1HomeTab.close();

      // 4. Two tabs of the same player opening the same room -> Tab 1 gets "Seat Open Elsewhere"
      const p1DupTab = await openFreshPage(ctxs[0]!);
      await p1DupTab.goto(`/?room=${roomCode}`);
      await expect(p1DupTab.getByText('Shinobi Seated')).toBeVisible({ timeout: 8_000 });
      await expect(p1.getByText('Seat Open Elsewhere')).toBeVisible({ timeout: 5_000 });
      // Click "Use This Tab Instead" on Tab 1 -> Tab 1 reclaims, Tab 2 gets replaced
      await p1.getByRole('button', { name: 'Use This Tab Instead' }).click();
      await expect(p1.getByText('Shinobi Seated')).toBeVisible({ timeout: 8_000 });
      await expect(p1DupTab.getByText('Seat Open Elsewhere')).toBeVisible({ timeout: 5_000 });
      await p1DupTab.close();

      // 5. Join 3 more players including a duplicate name ("kenji") and an emoji name ("🥷🌸")
      const joinNames = ['kenji', '🥷🌸', 'Sora'];
      const others: Page[] = [];
      for (let i = 0; i < 3; i++) {
        const page = await openFreshPage(ctxs[i + 1]!);
        await page.goto(`/?room=${roomCode}`);
        await page.getByPlaceholder('e.g. Kenji').fill(joinNames[i]!);
        await page.getByRole('button', { name: 'Join Room' }).click();
        await expect(page.getByText('Shinobi Seated')).toBeVisible({ timeout: 8_000 });
        others.push(page);
      }

      // Duplicate disambiguated & emoji preserved!
      await expect(p1.getByText('kenji (2)')).toBeVisible();
      await expect(p1.getByText('🥷🌸')).toBeVisible();

      // 6. Join a 5th player, kick them, and verify they CANNOT rejoin via room link
      const p5 = await openFreshPage(ctxs[4]!);
      await p5.goto(`/?room=${roomCode}`);
      await p5.getByPlaceholder('e.g. Kenji').fill('Intruder');
      await p5.getByRole('button', { name: 'Join Room' }).click();
      await expect(p1.getByText('Intruder')).toBeVisible({ timeout: 8_000 });

      await p1
        .locator('li', { hasText: 'Intruder' })
        .getByRole('button', { name: 'Kick' })
        .click();
      await expect(p5.getByText('Removed from Room')).toBeVisible({ timeout: 5_000 });

      // Reloading the join link keeps kicked player blocked
      await p5.goto(`/?room=${roomCode}`);
      await expect(p5.getByText('Removed from Room')).toBeVisible({ timeout: 5_000 });

      // 7. Start Game MUST be disabled until all 4 players click Mark Ready!
      const startBtn = p1.getByRole('button', { name: /Start Game|Waiting on Ready/ });
      await expect(startBtn).toBeDisabled();

      const all4 = [p1, others[0]!, others[1]!, others[2]!];
      for (const page of all4) {
        await page.getByTestId('lobby-ready-toggle').click();
      }
      await expect(p1.getByRole('button', { name: /^Start Game$/ })).toBeEnabled({
        timeout: 5_000,
      });
      await p1.getByRole('button', { name: /^Start Game$/ }).click();

      for (const page of all4) {
        await expect(page.getByRole('heading', { name: 'Your House' })).toBeVisible({
          timeout: 10_000,
        });
      }

      // 8. Host pauses game, then closes tab -> next connected player becomes host and can Resume!
      await p1.getByRole('button', { name: 'Pause' }).click();
      await expect(others[0]!.getByText('Paused', { exact: true })).toBeVisible({ timeout: 5_000 });
      await p1.close();

      // One of the remaining 3 players now has the Resume button (new host!)
      await expect
        .poll(
          async () => {
            for (const p of others) {
              if (await p.getByRole('button', { name: 'Resume' }).isVisible().catch(() => false)) {
                return true;
              }
            }
            return false;
          },
          { timeout: 6_000 },
        )
        .toBe(true);

      // 9. A fresh browser joining mid-game becomes a read-only Spectator (never takes a seat)
      const specCtx = await browser.newContext();
      try {
        const specPage = await openFreshPage(specCtx);
        await specPage.goto(`/?room=${roomCode}`);
        await specPage.getByPlaceholder('e.g. Kenji').fill('SpectatorSam');
        await specPage.getByRole('button', { name: 'Join Room' }).click();
        await expect(specPage.getByText(/Spectating · Public view|Spectator Mode/)).toBeVisible({
          timeout: 8_000,
        });
      } finally {
        await specCtx.close();
      }
    } finally {
      await Promise.all(ctxs.map((c) => c.close()));
    }
  });

  test('Player Settings toggles apply Reduce Motion & Larger Text, and Admin Console lists & closes stuck rooms with confirm step', async ({
    browser,
  }) => {
    const adminCtx = await browser.newContext();
    const playerCtx = await browser.newContext();

    try {
      // 1. Player opens Settings modal -> toggles Reduce Motion & Larger Text
      const playerPage = await openFreshPage(playerCtx);
      await playerPage.goto('/');
      await playerPage.getByRole('button', { name: 'Settings' }).click();
      await expect(playerPage.getByTestId('settings-modal')).toBeVisible();
      await playerPage.getByTestId('toggle-reduce-motion').click();
      await playerPage.getByTestId('toggle-large-text').click();

      const attrs = await playerPage.evaluate(() => ({
        reduceMotion: document.documentElement.getAttribute('data-reduce-motion'),
        largeText: document.documentElement.getAttribute('data-large-text'),
      }));
      expect(attrs).toEqual({ reduceMotion: 'true', largeText: 'true' });

      await playerPage.getByRole('button', { name: 'Close' }).click();

      // Player creates a room so there's an open room for Admin to inspect & close
      await playerPage.getByPlaceholder('e.g. Kenji').fill('StuckHost');
      await playerPage.getByRole('button', { name: 'Create New Room' }).click();
      await expect(playerPage.getByText('Shinobi Seated')).toBeVisible({ timeout: 8_000 });
      const stuckCode = (await playerPage.getByTestId('lobby-room-code').innerText()).trim();

      // 2. Admin signs up as configured ADMIN_USERNAME ("admin_tester") and opens Admin Console
      const adminPage = await openFreshPage(adminCtx);
      await adminPage.goto('/');
      await adminPage.getByRole('button', { name: 'Sign In / Sign Up' }).click();
      await adminPage
        .getByTestId('auth-modal')
        .getByRole('button', { name: 'Sign Up', exact: true })
        .click();
      await adminPage.getByLabel('Username').fill('admin_tester');
      await adminPage.getByLabel('Password').fill('admin-pass-12345');
      await adminPage.getByRole('button', { name: 'Create Account' }).click();

      await expect(adminPage.getByRole('button', { name: 'Admin' })).toBeVisible({
        timeout: 8_000,
      });
      await adminPage.getByRole('button', { name: 'Admin' }).click();
      await expect(adminPage.getByTestId('admin-modal')).toBeVisible();

      // Room is listed with code, stage, player name, and zero hidden game info
      const roomCard = adminPage.getByTestId(`admin-room-${stuckCode}`);
      await expect(roomCard).toBeVisible({ timeout: 8_000 });
      await expect(roomCard).toContainText('StuckHost');
      await expect(roomCard).toContainText('Lobby');

      // 2-step confirm close
      await roomCard.getByRole('button', { name: 'Close Room' }).click();
      await roomCard.getByRole('button', { name: `Confirm Close ${stuckCode}` }).click();

      // Player in that room immediately sees "Room Closed"
      await expect(playerPage.getByText('Room Closed')).toBeVisible({ timeout: 8_000 });
      await expect(adminPage.getByTestId(`admin-room-${stuckCode}`)).toHaveCount(0);
    } finally {
      await adminCtx.close();
      await playerCtx.close();
    }
  });
});
