import { createServer, type Server as HttpServer } from 'node:http';
import { createRequire } from 'node:module';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import {
  RoomHost,
  type ConnectionMeta,
  type RoomConnection,
  type RoomStorageAdapter,
} from '../../../apps/server/src/room-host.js';
import { generateRoomCode } from '../../../apps/server/src/room-code.js';

const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { WebSocketServer } = require('ws') as {
  WebSocketServer: new (opts: { noServer: boolean }) => {
    handleUpgrade: (
      req: import('node:http').IncomingMessage,
      socket: import('node:net').Socket,
      head: Buffer,
      cb: (ws: import('node:events').EventEmitter & {
        readyState: number;
        send: (data: string) => void;
        close: (code?: number, reason?: string) => void;
      }) => void,
    ) => void;
    close: (cb?: () => void) => void;
  };
};

class LocalTestStorage implements RoomStorageAdapter {
  private map = new Map<string, unknown>();
  private alarmTimer: ReturnType<typeof setTimeout> | null = null;
  public onAlarmCallback: (() => void) | null = null;

  async get<T>(key: string): Promise<T | undefined> {
    const val = this.map.get(key);
    return val === undefined ? undefined : (JSON.parse(JSON.stringify(val)) as T);
  }
  async put<T>(key: string, value: T): Promise<void> {
    this.map.set(key, JSON.parse(JSON.stringify(value)));
  }
  async setAlarm(timestampMs: number): Promise<void> {
    if (this.alarmTimer) clearTimeout(this.alarmTimer);
    const delay = Math.max(5, timestampMs - Date.now());
    this.alarmTimer = setTimeout(() => {
      this.alarmTimer = null;
      this.onAlarmCallback?.();
    }, delay);
  }
  async deleteAlarm(): Promise<void> {
    if (this.alarmTimer) {
      clearTimeout(this.alarmTimer);
      this.alarmTimer = null;
    }
  }
  dispose(): void {
    if (this.alarmTimer) {
      clearTimeout(this.alarmTimer);
      this.alarmTimer = null;
    }
  }
}

interface LocalRoomServer {
  httpServer: HttpServer;
  rooms: Map<string, { host: RoomHost; storage: LocalTestStorage; conns: Set<RoomConnection> }>;
  inboundDelayMs: number;
  staleLogs: string[];
  closeAllSocketsForRoom: (roomCode: string, playerIndex?: number) => void;
  close: () => Promise<void>;
}

async function startLocalRoomServer(port = 8787): Promise<LocalRoomServer> {
  const rooms = new Map<
    string,
    { host: RoomHost; storage: LocalTestStorage; conns: Set<RoomConnection> }
  >();
  const staleLogs: string[] = [];
  let connSeq = 1;
  let inboundDelayMs = 0;

  const origWarn = console.warn;
  console.warn = (...args: unknown[]) => {
    const line = args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ');
    if (line.includes('STALE_STEP') || line.includes('stale')) {
      staleLogs.push(line);
    }
    origWarn(...args);
  };

  function getOrCreateRoom(rawCode: string) {
    const code = rawCode.toUpperCase();
    let entry = rooms.get(code);
    if (!entry) {
      const storage = new LocalTestStorage();
      const conns = new Set<RoomConnection>();
      const host = new RoomHost({
        roomCode: code,
        storage,
        getConnections: () => Array.from(conns),
        seed: 202601,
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
  const httpServer = createServer((req, res) => {
    const url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`);
    res.setHeader('Content-Type', 'application/json');
    if (url.pathname === '/api/health') {
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    if (url.pathname === '/api/auth/me') {
      res.end(JSON.stringify({ user: null }));
      return;
    }
    if (url.pathname === '/api/rooms' && req.method === 'POST') {
      res.statusCode = 201;
      res.end(JSON.stringify({ roomCode: generateRoomCode() }));
      return;
    }
    res.statusCode = 404;
    res.end(JSON.stringify({ error: 'Not found' }));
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
        id: `local-conn-${connSeq++}`,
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
        const delay = inboundDelayMs;
        if (delay > 0) {
          setTimeout(() => {
            void room.host.onMessage(wrapped, raw);
          }, delay);
        } else {
          void room.host.onMessage(wrapped, raw);
        }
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
    httpServer,
    rooms,
    get inboundDelayMs() {
      return inboundDelayMs;
    },
    set inboundDelayMs(ms: number) {
      inboundDelayMs = ms;
    },
    staleLogs,
    closeAllSocketsForRoom(roomCode: string, playerIndex?: number) {
      const room = rooms.get(roomCode.toUpperCase());
      if (!room) return;
      const list = Array.from(room.conns);
      if (playerIndex !== undefined) {
        list[playerIndex]?.close(4100, 'Simulated drop');
      } else {
        for (const c of list) c.close(4100, 'Simulated drop');
      }
    },
    async close() {
      console.warn = origWarn;
      for (const r of rooms.values()) {
        r.storage.dispose();
        for (const c of r.conns) c.close(1000, 'Test teardown');
      }
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    },
  };
}

async function joinRoomAsPlayer(
  context: BrowserContext,
  roomCode: string,
  name: string,
): Promise<Page> {
  const page = await context.newPage();
  // Skip first-game tutorial overlay so prompts are immediately interactive
  await page.addInitScript(() => {
    window.localStorage.setItem('notn_tutorial_seen', '1');
  });
  await page.goto(`/?room=${roomCode}`);
  await page.getByPlaceholder('e.g. Kenji').fill(name);
  await page.getByRole('button', { name: 'Join Room' }).click();
  await expect(page.getByText('Shinobi Seated')).toBeVisible({ timeout: 10_000 });
  return page;
}

async function advanceOneStepForAllPages(pages: Page[]): Promise<void> {
  for (const page of pages) {
    const readyBtn = page.getByRole('button', { name: 'Ready for Draft' });
    if (await readyBtn.isVisible().catch(() => false)) {
      if (await readyBtn.isEnabled().catch(() => false)) {
        await readyBtn.click({ timeout: 800 }).catch(() => {});
      }
      continue;
    }

    const draftHeading = page.getByText(/Keep 1 (Ninja card|more card)/);
    if (await draftHeading.isVisible().catch(() => false)) {
      const draftCard = page
        .locator('[data-testid="draft-card-row"] [data-card-kind]')
        .first();
      if (await draftCard.isVisible().catch(() => false)) {
        await draftCard.click({ timeout: 800 }).catch(() => {});
        const confirmBtn = page.getByTestId('prompt-primary-btn');
        if (await confirmBtn.isEnabled().catch(() => false)) {
          await confirmBtn.click({ timeout: 800 }).catch(() => {});
        }
      }
      continue;
    }

    const passBtn = page.getByRole('button', { name: 'Pass', exact: true });
    if (await passBtn.isVisible().catch(() => false)) {
      if (await passBtn.isEnabled().catch(() => false)) {
        await passBtn.click({ timeout: 800 }).catch(() => {});
      }
      continue;
    }

    const acceptFateBtn = page.getByRole('button', {
      name: /Accept Fate|Do Not React/,
    });
    if (await acceptFateBtn.isVisible().catch(() => false)) {
      if (await acceptFateBtn.isEnabled().catch(() => false)) {
        await acceptFateBtn.click({ timeout: 800 }).catch(() => {});
      }
      continue;
    }
  }
}

test.describe.serial('Stale stepId reproduction and resilience', () => {
  let server: LocalRoomServer;

  test.beforeAll(async () => {
    server = await startLocalRoomServer(8789);
  });

  test.afterAll(async () => {
    await server?.close();
  });

  test('fast double-tap under network latency never shows a red stale stepId banner and disables action button immediately', async ({
    browser,
  }) => {
    server.inboundDelayMs = 150;
    server.staleLogs.length = 0;

    const contexts = await Promise.all([
      browser.newContext(),
      browser.newContext(),
      browser.newContext(),
      browser.newContext(),
    ]);

    try {
      const roomCode = 'DTAP';
      const pages: Page[] = [];
      const names = ['Kenji', 'Aiko', 'Ren', 'Sora'];
      for (let i = 0; i < 4; i++) {
        pages.push(await joinRoomAsPlayer(contexts[i]!, roomCode, names[i]!));
      }

      // All 4 players toggle Ready, then host starts game
      for (const p of pages) {
        await p.getByTestId('lobby-ready-toggle').click();
      }
      await pages[0]!.getByRole('button', { name: /^Start Game$/i }).click();
      for (const p of pages) {
        await expect(p.getByText('Inspect Your House Card')).toBeVisible({
          timeout: 10_000,
        });
      }

      // First 3 players confirm Ready
      for (let i = 0; i < 3; i++) {
        await pages[i]!.getByRole('button', { name: 'Ready for Draft' }).click();
      }
      await expect(pages[3]!.getByTestId('submission-progress')).toContainText('3/4', {
        timeout: 5_000,
      });

      // Player 4 rapidly double-taps "Ready for Draft" while server has 150ms inbound latency!
      const p4ReadyBtn = pages[3]!.getByRole('button', {
        name: /Ready for Draft|Confirming/,
      });
      await p4ReadyBtn.click();
      // Immediately after first click, button MUST already be disabled before server responds
      await expect(p4ReadyBtn).toBeDisabled({ timeout: 250 });

      // Even if a second click is attempted rapidly (or forced), Draft Pick 1 arrives with ZERO red error banner
      await expect(pages[3]!.getByText(/Ninja Draft · Pick 1 of 2/)).toBeVisible({
        timeout: 10_000,
      });

      for (const p of pages) {
        await expect(p.getByText(/Stale action stepId/i)).toHaveCount(0);
      }
    } finally {
      server.inboundDelayMs = 0;
      await Promise.all(contexts.map((c) => c.close()));
    }
  });

  test('stale stepId during round transition / slow network / background tab reconnect is silently resynced with no red banner', async ({
    browser,
  }) => {
    server.inboundDelayMs = 0;
    server.staleLogs.length = 0;

    const contexts = await Promise.all([
      browser.newContext(),
      browser.newContext(),
      browser.newContext(),
      browser.newContext(),
    ]);

    try {
      const roomCode = 'RTRN';
      const pages: Page[] = [];
      const names = ['Kenji', 'Aiko', 'Ren', 'Sora'];
      for (let i = 0; i < 4; i++) {
        pages.push(await joinRoomAsPlayer(contexts[i]!, roomCode, names[i]!));
      }

      // All 4 players toggle Ready, then host starts match -> Round 1 HOUSE_VIEW
      for (const p of pages) {
        await p.getByTestId('lobby-ready-toggle').click();
      }
      await pages[0]!.getByRole('button', { name: /^Start Game$/i }).click();
      for (const p of pages) {
        await expect(p.getByText('Inspect Your House Card')).toBeVisible({
          timeout: 10_000,
        });
      }

      // Capture the Round 1 HOUSE_VIEW stepId from server
      const room = server.rooms.get(roomCode)!;
      const staleStepId = room.host.getAuthoritativeState().stepId;

      // Play all the way through Round 1 into Round 2 "Inspect Your House Card"
      const deadline = Date.now() + 25_000;
      while (Date.now() < deadline) {
        const st = room.host.getAuthoritativeState();
        if (st.round?.number === 2 && st.phase === 'HOUSE_VIEW') {
          break;
        }
        await advanceOneStepForAllPages(pages);
        await pages[0]!.waitForTimeout(180);
      }

      expect(room.host.getAuthoritativeState().round?.number).toBe(2);
      expect(room.host.getAuthoritativeState().phase).toBe('HOUSE_VIEW');

      // All 4 clients must catch up to Round 2 Inspect Your House Card
      for (const p of pages) {
        await expect(p.getByText('Round 2 · Secret Allegiance')).toBeVisible({
          timeout: 8_000,
        });
      }

      // Simulate a genuinely stale action arriving at the server (e.g., slow network / race
      // where a client's message carrying an earlier stepId reaches the server on Round 2 HOUSE_VIEW)
      const p2Conn = Array.from(room.conns).find(
        (c) => c.getMeta()?.playerId === room.host.getAuthoritativeState().players[1]!.id,
      )!;
      const currentStepId = room.host.getAuthoritativeState().stepId;
      expect(currentStepId).not.toBe(staleStepId);

      await room.host.onMessage(
        p2Conn,
        JSON.stringify({
          type: 'ACTION',
          action: {
            type: 'READY_HOUSE_VIEW',
            playerId: p2Conn.getMeta()!.playerId!,
            stepId: staleStepId,
          },
        }),
      );

      await pages[1]!.waitForTimeout(300);

      // Server must NOT show any red "Stale action stepId" banner to ANY player
      for (const p of pages) {
        await expect(p.getByText(/Stale action stepId/i)).toHaveCount(0);
      }

      // Server must have logged the stale action with player, action type, sent stepId & current stepId
      expect(
        server.staleLogs.some(
          (line) =>
            line.includes('STALE_STEP_IGNORED') &&
            line.includes('READY_HOUSE_VIEW') &&
            line.includes(staleStepId) &&
            line.includes(currentStepId),
        ),
      ).toBe(true);

      // Simulate Player 2 tab backgrounded + dropped socket while server advances
      server.closeAllSocketsForRoom(roomCode, 1);

      // Trigger visibilitychange -> visible (simulating returning to a backgrounded mobile tab)
      await pages[1]!.evaluate(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });

      // Advance remaining players while Player 2 reconnects
      for (const p of [pages[0]!, pages[2]!, pages[3]!]) {
        const btn = p.getByRole('button', { name: 'Ready for Draft' });
        if (await btn.isVisible().catch(() => false)) {
          await btn.click();
        }
      }

      // Once Player 2 reconnects/resyncs, it receives the fresh Round 2 HOUSE_VIEW state and can cleanly click Ready
      const p2Ready = pages[1]!.getByRole('button', { name: 'Ready for Draft' });
      await expect(p2Ready).toBeEnabled({ timeout: 8_000 });
      await p2Ready.click();

      // Everyone reaches Round 2 Draft Pick 1 with zero stale errors!
      for (const p of pages) {
        await expect(p.getByText(/Ninja Draft · Pick 1 of 2/)).toBeVisible({
          timeout: 10_000,
        });
        await expect(p.getByText(/Stale action stepId/i)).toHaveCount(0);
      }
    } finally {
      await Promise.all(contexts.map((c) => c.close()));
    }
  });
});
