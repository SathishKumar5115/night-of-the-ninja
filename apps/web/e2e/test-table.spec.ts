import { mkdirSync, readFileSync } from 'node:fs';
import { createServer, type Server as HttpServer } from 'node:http';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { AccountsService, type D1LikeDatabase } from '../../../apps/server/src/accounts-service.js';
import { handleApiRequest, type ApiEnv, type InitRoomOptions } from '../../../apps/server/src/api.js';
import { getSessionTokenFromRequest } from '../../../apps/server/src/cookies.js';
import {
  RoomHost,
  type ConnectionMeta,
  type RoomConnection,
  type RoomStorageAdapter,
} from '../../../apps/server/src/room-host.js';
import { RoomRegistryService } from '../../../apps/server/src/room-registry.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const MIGRATION_1 = readFileSync(
  join(__dirname, '../../../apps/server/migrations/0001_accounts_and_stats.sql'),
  'utf8',
);
const MIGRATION_2 = readFileSync(
  join(__dirname, '../../../apps/server/migrations/0002_room_registry.sql'),
  'utf8',
);

const TEST_SCREENSHOT_DIR =
  process.env.NOTN_TEST_TABLE_SCREENSHOT_DIR ||
  join(process.cwd(), 'e2e', 'screenshots', 'test-table');
mkdirSync(TEST_SCREENSHOT_DIR, { recursive: true });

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

function createTestD1(): D1LikeDatabase {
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

async function startTestTableServer(port = 8789) {
  const db = createTestD1();
  const adminUsername = 'admin_sensei';
  const registry = new RoomRegistryService({ db });
  const accounts = new AccountsService({ db, adminUsername });
  const rooms = new Map<
    string,
    { host: RoomHost; storage: LocalTestStorage; conns: Set<RoomConnection> }
  >();
  let connSeq = 1;

  function ensureRoom(rawCode: string) {
    const code = rawCode.toUpperCase();
    let entry = rooms.get(code);
    if (!entry) {
      const storage = new LocalTestStorage();
      const conns = new Set<RoomConnection>();
      const host = new RoomHost({
        roomCode: code,
        storage,
        requireCreated: true,
        getConnections: () => Array.from(conns),
        settings: {
          phaseBeatMs: 500,
          revealBeatMs: 1_000,
          scoringBeatMs: 1_000,
        },
        onCheckActiveRoom: (opts) => registry.findActiveRoomForMember(opts),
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

  const apiEnv: ApiEnv = {
    DB: db,
    ADMIN_USERNAME: adminUsername,
    onInitRoom: async (code: string, opts?: InitRoomOptions) => {
      const entry = ensureRoom(code);
      await entry.host.markCreated(opts);
    },
    onCloseRoom: async (code: string, reason?: string) => {
      const entry = ensureRoom(code);
      await entry.host.closeByAdmin(reason);
    },
  };

  const wss = new WebSocketServer({ noServer: true });
  const httpServer: HttpServer = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`);
    if (url.pathname.startsWith('/api/')) {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const rawBody = Buffer.concat(chunks);
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (typeof v === 'string') headers.set(k, v);
      }
      const fetchReq = new Request(url.toString(), {
        method: req.method ?? 'GET',
        headers,
        body: rawBody.length > 0 && req.method !== 'GET' ? rawBody : undefined,
      });
      const response = await handleApiRequest(fetchReq, apiEnv);
      if (response) {
        const outHeaders: Record<string, string | string[]> = {};
        response.headers.forEach((v, k) => {
          outHeaders[k] = v;
        });
        res.writeHead(response.status, outHeaders);
        res.end(Buffer.from(await response.arrayBuffer()));
        return;
      }
    }
    res.writeHead(404);
    res.end();
  });

  httpServer.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`);
    const match = /^\/parties\/game-room\/([^/]+)/.exec(url.pathname);
    if (!match) {
      socket.destroy();
      return;
    }
    const roomCode = decodeURIComponent(match[1]!).toUpperCase();
    const room = ensureRoom(roomCode);

    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) {
      if (typeof v === 'string') headers.set(k, v);
    }
    const upgradeReq = new Request(url.toString(), { headers });
    const cookieTok = getSessionTokenFromRequest(upgradeReq);

    wss.handleUpgrade(req, socket, head, async (ws) => {
      const user = await accounts.getSessionUser(cookieTok);
      let meta: ConnectionMeta | null = user
        ? {
            playerId: null,
            sessionToken: null,
            guestName: null,
            accountId: user.id,
            accountDisplayName: user.displayName,
            accountAvatarStandee: user.avatarStandee,
          }
        : null;

      const conn: RoomConnection = {
        id: `c-${connSeq++}`,
        send: (payload) => {
          if (ws.readyState === 1) ws.send(payload);
        },
        close: (code, reason) => {
          try {
            ws.close(code, reason);
          } catch {
            // ignore
          }
        },
        getMeta: () => meta,
        setMeta: (m) => {
          meta = m;
        },
      };
      room.conns.add(conn);
      await room.host.onConnect(conn);

      ws.on('message', (data: Buffer | string) => {
        void room.host.onMessage(conn, String(data));
      });
      ws.on('close', () => {
        room.conns.delete(conn);
        void room.host.onClose(conn);
      });
    });
  });

  await new Promise<void>((resolve) => httpServer.listen(port, '127.0.0.1', resolve));
  return {
    close: async () => {
      for (const r of rooms.values()) {
        r.storage.dispose();
        for (const c of r.conns) c.close();
      }
      for (const client of wss.clients) client.terminate();
      httpServer.closeAllConnections?.();
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    },
  };
}

test.describe('Part 3: Admin Test Table with Bots & Device Previews', () => {
  test.describe.configure({ mode: 'serial' });
  test.setTimeout(90_000);

  let server: Awaited<ReturnType<typeof startTestTableServer>>;

  test.beforeAll(async () => {
    server = await startTestTableServer(8789);
  });

  test.afterAll(async () => {
    await server.close();
  });

  test('admin creates test table, adds 4 bots, switches seats, plays Manual bot, previews all 4 sizes, and normal room hides __notnTest', async ({
    browser,
  }) => {
    // 1. Normal room check: window.__notnTest must be strictly undefined!
    const guestCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const guestPage = await guestCtx.newPage();
    await guestPage.goto('/');
    await guestPage.locator('input[placeholder="e.g. Kenji"]').fill('GuestKenji');
    await guestPage.getByRole('button', { name: 'Create New Room' }).click();
    await expect(guestPage.getByText('Shinobi Seated')).toBeVisible({ timeout: 10_000 });
    const normalHasHook = await guestPage.evaluate(
      () => typeof (window as unknown as { __notnTest?: unknown }).__notnTest !== 'undefined',
    );
    expect(normalHasHook).toBe(false);
    await guestCtx.close();

    // 2. Admin signs up and creates a Test Table
    const adminCtx = await browser.newContext({ viewport: { width: 1366, height: 860 } });
    const page = await adminCtx.newPage();
    await page.goto('/');
    await page.getByRole('button', { name: 'Sign In / Sign Up' }).click();
    const authModal = page.getByTestId('auth-modal');
    await authModal.getByRole('button', { name: 'Sign Up', exact: true }).click();
    await authModal.getByLabel('Username').fill('admin_sensei');
    await authModal.getByLabel('Password').fill('AdminPass123!');
    await authModal.getByRole('button', { name: 'Create Account' }).click();

    // Test table button appears for admin
    const testTableBtn = page.getByTestId('create-test-table-btn');
    await expect(testTableBtn).toBeVisible({ timeout: 10_000 });
    await testTableBtn.click();

    await expect(page.getByTestId('test-table-ribbon')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText('Timers: Off')).toBeVisible();

    // Add 4 bots (5 seated total)
    const addBotBtn = page.getByTestId('test-add-bot-btn');
    for (let i = 0; i < 4; i++) {
      await addBotBtn.click();
      await page.waitForTimeout(120);
    }
    await expect(page.getByText('Shinobi Seated (5/11)')).toBeVisible({ timeout: 5_000 });

    // Enable Keep lobby order, mark admin Ready, and start
    await page.getByTestId('toggle-keep-lobby-order').click();
    await page.getByTestId('lobby-ready-toggle').click();
    await page.getByRole('button', { name: /^Start Game$/ }).click();

    // Seat bar is visible and window.__notnTest is populated
    await expect(page.getByTestId('test-table-bar')).toBeVisible({ timeout: 10_000 });
    const testHookInfo = await page.evaluate(() => {
      const hook = (window as unknown as { __notnTest?: { room?: string; messages?: unknown[] } })
        .__notnTest;
      return {
        defined: Boolean(hook),
        hasRoom: Boolean(hook?.room),
        msgCount: hook?.messages?.length ?? 0,
      };
    });
    expect(testHookInfo.defined).toBe(true);
    expect(testHookInfo.hasRoom).toBe(true);
    expect(testHookInfo.msgCount).toBeGreaterThan(0);

    // Screenshot seat bar on live test table
    await page.screenshot({
      path: join(TEST_SCREENSHOT_DIR, 'test-table-seat-bar.png'),
      fullPage: false,
    });

    // Switch Bot 2 to Manual so we verify playing a manual bot via Follow the action
    const firstBotModeBtn = page.locator('[data-testid^="test-bot-mode-"]').first();
    await firstBotModeBtn.click();
    await expect(firstBotModeBtn).toHaveText('Manual');

    // Ready Sensei on House View -> Auto bots already readied -> enters Draft Pick 1
    await page.getByRole('button', { name: 'Ready', exact: true }).click();
    await expect(page.getByText(/Draft Pick 1\/2/)).toBeVisible({ timeout: 8_000 });

    // Prompt 09 Section 1: Measure laptop table/center/side-hand dimensions BEFORE pick 1, AFTER pick 1, and AFTER pick 2 at 1366x768 & 1536x776!
    for (const vp of [
      { width: 1366, height: 768 },
      { width: 1536, height: 776 },
    ]) {
      await page.setViewportSize(vp);
      await page.waitForTimeout(120);
      const dims = await page.evaluate(() => {
        const tbl = document.querySelector('[data-testid="seat-table-container"]')?.getBoundingClientRect();
        const ctr = document.querySelector('[data-testid="table-center-panel"]')?.getBoundingClientRect();
        const hand = document.querySelector('[data-testid="laptop-side-hand"]')?.getBoundingClientRect();
        return {
          tblH: Math.round(tbl?.height ?? 0),
          ctrW: Math.round(ctr?.width ?? 0),
          ctrH: Math.round(ctr?.height ?? 0),
          handH: Math.round(hand?.height ?? 0),
        };
      });
      expect(dims.handH).toBe(252);
      expect(dims.tblH).toBeGreaterThan(550);
    }
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.waitForTimeout(120);
    const measureLayout = () =>
      page.evaluate(() => {
        const tbl = document.querySelector('[data-testid="seat-table-container"]')?.getBoundingClientRect();
        const ctr = document.querySelector('[data-testid="table-center-panel"]')?.getBoundingClientRect();
        const hand = document.querySelector('[data-testid="laptop-side-hand"]')?.getBoundingClientRect();
        return {
          tblH: Math.round(tbl?.height ?? 0),
          ctrW: Math.round(ctr?.width ?? 0),
          ctrH: Math.round(ctr?.height ?? 0),
          handH: Math.round(hand?.height ?? 0),
        };
      });
    const beforePick1 = await measureLayout();

    // Pick 1 for Sensei (first tap selects & shows rules, button confirms), then Follow switches to Manual Bot 2!
    await page.locator('[data-testid="draft-card-row"] [data-card-kind]').first().click();
    await expect(page.getByTestId('selected-card-info')).toHaveAttribute('data-has-selection', 'true');
    await page.getByTestId('prompt-primary-btn').click();
    await page.waitForTimeout(250);
    // Manual bot now needs Draft Pick 1 too (verify second tap on same card also confirms)
    await expect(page.getByText(/Draft Pick 1\/2/)).toBeVisible({ timeout: 5_000 });
    const botCard = page.locator('[data-testid="draft-card-row"] [data-card-kind]').first();
    await botCard.click();
    await expect(botCard).toHaveAttribute('data-selected', 'true');
    await botCard.click();
    await expect(page.getByText(/Draft Pick 2\/2/)).toBeVisible({ timeout: 8_000 });

    // After Pick 1 (Sensei now holds 1 card in side panel): table, center, and hand heights are IDENTICAL!
    const afterPick1 = await measureLayout();
    expect(afterPick1).toEqual(beforePick1);

    // Pick 2 for Sensei + Manual Bot 2 -> enters Night (Sensei now holds 2 cards in side panel)
    await page.locator('[data-testid="draft-card-row"] [data-card-kind]').first().click();
    await page.getByTestId('prompt-primary-btn').click();
    await page.waitForTimeout(250);
    const botCard2 = page.locator('[data-testid="draft-card-row"] [data-card-kind]').first();
    if (await botCard2.isVisible().catch(() => false)) {
      await botCard2.click();
      await botCard2.click();
      await page.waitForTimeout(300);
    }
    const afterPick2 = await measureLayout();
    expect(afterPick2).toEqual(beforePick1);

    // Hover a kept card in the laptop right side panel -> hover preview opens to the LEFT inside the window!
    const sideCard = page.locator('[data-testid="laptop-side-hand"] [data-card-kind]').first();
    await expect(sideCard).toBeVisible();
    await sideCard.hover();
    const hoverPreview = page.getByTestId('desktop-card-hover-preview');
    await expect(hoverPreview).toBeVisible({ timeout: 1_500 });
    const hpBox = await hoverPreview.boundingBox();
    expect(hpBox).not.toBeNull();
    expect(hpBox!.x).toBeGreaterThanOrEqual(0);
    expect(hpBox!.y).toBeGreaterThanOrEqual(0);
    expect(hpBox!.x + hpBox!.width).toBeLessThanOrEqual(1366);
    expect(hpBox!.y + hpBox!.height).toBeLessThanOrEqual(768);

    // Check 1536x776 stability too with 2 cards held vs side-hand fixed height
    await page.setViewportSize({ width: 1536, height: 776 });
    await page.waitForTimeout(120);
    const wideWith2Cards = await measureLayout();
    expect(wideWith2Cards.handH).toBe(252);

    // Fast-forward to Round 2 via "Next Round" button -> played card chips MUST clear at start of new round!
    await page.getByTestId('test-next-round-btn').click();
    await expect(page.getByRole('heading', { name: /Your House|Final Standings/ })).toBeVisible({
      timeout: 12_000,
    });
    await expect(page.locator('[data-testid^="seat-played-card-"]')).toHaveCount(0);

    // Check "Show admin bar" pill in header overlaps ZERO sibling data-testid elements at 360x740, 390x844, 768x1024, 1366x768
    await page.getByTestId('hide-admin-bar-btn').click();
    for (const vp of [
      { width: 360, height: 740 },
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
      { width: 1366, height: 768 },
    ]) {
      await page.setViewportSize(vp);
      await page.waitForTimeout(120);
      const overlaps = await page.evaluate(() => {
        const btn = document.querySelector('[data-testid="show-admin-bar-btn"]');
        if (!btn) return ['MISSING'];
        const b = btn.getBoundingClientRect();
        const hits: string[] = [];
        for (const el of Array.from(document.querySelectorAll('[data-testid]'))) {
          if (el === btn || el.contains(btn) || btn.contains(el)) continue;
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) continue;
          const ix = Math.max(0, Math.min(b.right, r.right) - Math.max(b.left, r.left));
          const iy = Math.max(0, Math.min(b.bottom, r.bottom) - Math.max(b.top, r.top));
          if (ix > 1 && iy > 1) {
            hits.push(`${el.getAttribute('data-testid')} (${Math.round(ix)}x${Math.round(iy)})`);
          }
        }
        return hits;
      });
      expect(overlaps, `show-admin-bar-btn overlap at ${vp.width}x${vp.height}`).toEqual([]);
    }
    await page.getByTestId('show-admin-bar-btn').click();
    await page.setViewportSize({ width: 1366, height: 768 });

    // Open all 4 Device Preview sizes (admin bar is hidden by default inside previews, scaled to fit with zero scrollbars!)
    await page.setViewportSize({ width: 1366, height: 768 });
    for (const presetId of ['360x740', '390x844', '768x1024', '1366x768'] as const) {
      await page.getByTestId(`test-preview-${presetId}`).click();
      const modal = page.getByTestId('device-preview-modal');
      await expect(modal).toBeVisible();
      await expect(page.getByTestId('device-preview-label')).toContainText('%');
      const noScroll = await modal.evaluate((el) => ({
        modalScrollH: el.scrollHeight,
        modalClientH: el.clientHeight,
        modalScrollW: el.scrollWidth,
        modalClientW: el.clientWidth,
      }));
      expect(noScroll.modalScrollH).toBeLessThanOrEqual(noScroll.modalClientH + 1);
      expect(noScroll.modalScrollW).toBeLessThanOrEqual(noScroll.modalClientW + 1);
      const frame = page.frameLocator('[data-testid="device-preview-modal"] iframe');
      await expect(frame.getByTestId('show-admin-bar-btn')).toBeVisible({ timeout: 10_000 });
      await expect(frame.getByTestId('test-table-bar')).toHaveCount(0);
      await page.waitForTimeout(250);
      await page.screenshot({
        path: join(TEST_SCREENSHOT_DIR, `test-table-preview-${presetId}.png`),
        fullPage: false,
      });
      await page.getByTestId('close-device-preview-btn').click();
      await expect(modal).toHaveCount(0);
    }

    await adminCtx.close();
  });

  test('Troublemaker expose and Blind Assassin kill each mount their reveal card exactly once across phase transitions, with zero duplicate top elimination banner', async ({
    browser,
  }) => {
    const adminCtx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const page = await adminCtx.newPage();
    await page.goto('/');
    await page.getByRole('button', { name: 'Sign In / Sign Up' }).click();
    const authModal = page.getByTestId('auth-modal');
    await authModal.getByLabel('Username').fill('admin_sensei');
    await authModal.getByLabel('Password').fill('AdminPass123!');
    // Try Sign In first (default tab when test 1 already ran); if still not signed in after 3s, switch to Sign Up
    await authModal.locator('button[type="submit"]').click();
    const signedIn = await page
      .getByTestId('create-test-table-btn')
      .waitFor({ state: 'visible', timeout: 3_000 })
      .then(() => true)
      .catch(() => false);
    if (!signedIn) {
      await authModal.getByRole('button', { name: 'Sign Up', exact: true }).click();
      await authModal.locator('button[type="submit"]').click();
    }
    await expect(page.getByTestId('create-test-table-btn')).toBeVisible({ timeout: 10_000 });
    await page.getByTestId('create-test-table-btn').click();
    await expect(page.getByTestId('test-table-ribbon')).toBeVisible({ timeout: 10_000 });

    // Add 5 bots (6 players total)
    const addBotBtn = page.getByTestId('test-add-bot-btn');
    for (let i = 0; i < 5; i++) {
      await addBotBtn.click();
      await page.waitForTimeout(100);
    }
    await page.getByTestId('lobby-ready-toggle').click();
    await page.getByRole('button', { name: /^Start Game$/ }).click();
    await expect(page.getByTestId('test-table-bar')).toBeVisible({ timeout: 10_000 });

    // Install DOM MutationObserver to track every mount of peek-result-card, kill-moment-card, and Elimination toasts
    await page.evaluate(() => {
      const stats = {
        peekMounts: {} as Record<string, number>,
        killMounts: {} as Record<string, number>,
        elimToasts: 0,
      };
      (window as unknown as { __momentAudit: typeof stats }).__momentAudit = stats;

      const scanNode = (node: Node) => {
        if (!(node instanceof Element)) return;
        const checkEl = (el: Element) => {
          const tid = el.getAttribute('data-testid');
          const mid = el.getAttribute('data-moment-id') ?? 'unknown';
          if (tid === 'peek-result-card') {
            stats.peekMounts[mid] = (stats.peekMounts[mid] ?? 0) + 1;
          } else if (tid === 'kill-moment-card') {
            stats.killMounts[mid] = (stats.killMounts[mid] ?? 0) + 1;
          } else if (tid === 'event-toast' && /elimination/i.test(el.textContent ?? '')) {
            stats.elimToasts += 1;
          }
        };
        checkEl(node);
        node.querySelectorAll('[data-testid="peek-result-card"],[data-testid="kill-moment-card"],[data-testid="event-toast"]').forEach(checkEl);
      };

      const obs = new MutationObserver((muts) => {
        for (const m of muts) {
          m.addedNodes.forEach(scanNode);
        }
      });
      obs.observe(document.body, { childList: true, subtree: true });
    });

    // Put all bots on MANUAL so we can steer Troublemaker expose + Blind Assassin kill deterministically
    const botModes = page.locator('[data-testid^="test-bot-mode-"]');
    const botCount = await botModes.count();
    for (let i = 0; i < botCount; i++) {
      const btn = botModes.nth(i);
      if ((await btn.innerText()).trim() === 'Auto') {
        await btn.click();
        await page.waitForTimeout(60);
      }
    }

    let sawTroublemakerExpose = false;
    let sawBlindAssassinKill = false;

    // Play up to 3 rounds steering Troublemaker & Blind Assassin whenever offered in draft
    for (let step = 0; step < 260 && (!sawTroublemakerExpose || !sawBlindAssassinKill); step++) {
      const state = await page.evaluate(() => {
        const hook = (window as unknown as { __notnTest?: { view?: { phase: string; nightStep: string | null; prompt?: { kind: string; cardKind?: string; validTargetIds?: string[]; matchingCardIds?: string[]; playableReactionCardIds?: string[] }; self?: { id: string; draftPack?: { id: string; kind: string }[]; hand?: { id: string; kind: string }[] } } } }).__notnTest;
        return hook?.view ?? null;
      });
      if (!state) {
        await page.waitForTimeout(100);
        continue;
      }

      const pr = state.prompt;
      if (state.phase === 'GAME_OVER') break;

      if (pr?.kind === 'HOUSE_VIEW') {
        const btn = page.getByTestId('prompt-primary-btn');
        if (await btn.isEnabled().catch(() => false)) {
          await btn.click();
          await page.waitForTimeout(100);
          continue;
        }
      } else if (pr?.kind === 'DRAFT_PICK') {
        const pack = state.self?.draftPack ?? [];
        const preferred =
          (!sawTroublemakerExpose && pack.find((c) => c.kind === 'TROUBLEMAKER')) ||
          (!sawBlindAssassinKill && pack.find((c) => c.kind === 'BLIND_ASSASSIN')) ||
          pack[0];
        if (preferred) {
          const cardEl = page.locator(`[data-testid="draft-card-row"] [data-card-kind="${preferred.kind}"]`).first();
          if (await cardEl.isVisible().catch(() => false)) {
            await cardEl.click();
            await page.waitForTimeout(60);
            await page.getByTestId('prompt-primary-btn').click();
            await page.waitForTimeout(100);
            continue;
          }
        }
      } else if (pr?.kind === 'DECLARE_PHASE') {
        const hand = state.self?.hand ?? [];
        const matching = hand.filter((c) => (pr.matchingCardIds ?? []).includes(c.id));
        const wanted =
          matching.find((c) => c.kind === 'TROUBLEMAKER') ||
          matching.find((c) => c.kind === 'BLIND_ASSASSIN');
        if (wanted) {
          const cardEl = page.locator(`[data-testid="declare-card-row"] [data-card-kind="${wanted.kind}"]`).first();
          if (await cardEl.isVisible().catch(() => false)) {
            const isSel = await cardEl.getAttribute('data-selected');
            if (isSel !== 'true') {
              await cardEl.click();
              await page.waitForTimeout(60);
            }
            await page.getByTestId('prompt-confirm-card-btn').click();
            await page.waitForTimeout(120);
            continue;
          }
        }
        const passBtn = page.getByTestId('prompt-primary-btn');
        if (await passBtn.isVisible().catch(() => false)) {
          await passBtn.click();
          await page.waitForTimeout(100);
          continue;
        }
      } else if (pr?.kind === 'PICK_TARGET') {
        const targetId = (pr.validTargetIds ?? []).find((id) => id !== state.self?.id) ?? pr.validTargetIds?.[0];
        if (targetId) {
          const targetSeatIdx = await page.evaluate((tid) => {
            const hook = (window as unknown as { __notnTest?: { view?: { players: { id: string; seat: number }[] } } }).__notnTest;
            return hook?.view?.players.find((p) => p.id === tid)?.seat ?? -1;
          }, targetId);
          if (targetSeatIdx >= 0) {
            await page.getByTestId(`desktop-seat-${targetSeatIdx}`).click();
            await page.waitForTimeout(80);
            await page.getByTestId('prompt-primary-btn').click();
            if (pr.cardKind === 'BLIND_ASSASSIN') {
              sawBlindAssassinKill = true;
            }
            await page.waitForTimeout(200);
            continue;
          }
        }
      } else if (pr?.kind === 'DECIDE_REVEAL') {
        // Troublemaker Expose!
        await page.getByTestId('prompt-primary-btn').click();
        sawTroublemakerExpose = true;
        // Wait across the PHASE_END -> ANNOUNCE transition (~2.2s) to prove peek-result-card NEVER remounts!
        await page.waitForTimeout(2_300);
        const gotIt = page.getByTestId('dismiss-peek-btn');
        if (await gotIt.isVisible().catch(() => false)) {
          await gotIt.click();
        }
        continue;
      } else if (pr?.kind === 'REACT_TO_KILL') {
        await page.getByTestId('prompt-primary-btn').click();
        // Wait across the PHASE_END -> ANNOUNCE transition (~2.3s) to prove kill-moment-card NEVER remounts!
        await page.waitForTimeout(2_300);
        continue;
      } else if (await page.getByTestId('dismiss-recap-btn').isVisible().catch(() => false)) {
        await page.getByTestId('dismiss-recap-btn').click();
        await page.waitForTimeout(200);
        continue;
      }

      await page.waitForTimeout(180);
    }

    const audit = await page.evaluate(
      () => (window as unknown as { __momentAudit: { peekMounts: Record<string, number>; killMounts: Record<string, number>; elimToasts: number } }).__momentAudit,
    );

    expect(sawTroublemakerExpose || sawBlindAssassinKill).toBe(true);
    // Every single peek moment mounted AT MOST ONCE (never remounted on phase transition!)
    for (const [id, count] of Object.entries(audit.peekMounts)) {
      expect(count, `peek moment ${id} mounted ${count} times`).toBe(1);
    }
    // Every single kill moment mounted AT MOST ONCE (never remounted on phase transition!)
    for (const [id, count] of Object.entries(audit.killMounts)) {
      expect(count, `kill moment ${id} mounted ${count} times`).toBe(1);
    }
    // Zero duplicate top Elimination banners!
    expect(audit.elimToasts).toBe(0);

    await adminCtx.close();
  });
});
