import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

const SCREENSHOT_DIR = join(process.cwd(), 'e2e', 'screenshots');
mkdirSync(SCREENSHOT_DIR, { recursive: true });

const VIEWPORTS = [
  { width: 360, height: 740, isMobile: true },
  { width: 375, height: 812, isMobile: true },
  { width: 390, height: 844, isMobile: true },
  { width: 768, height: 1024, isMobile: false },
  { width: 1280, height: 800, isMobile: false },
  { width: 1920, height: 1080, isMobile: false },
] as const;

const SCREENS = [
  { id: 'home', url: '/', hasTable: false, hasTimer: false, yourTurn: false },
  { id: 'lobby', url: '/?demo=lobby', hasTable: false, hasTimer: false, yourTurn: false },
  { id: 'house-view', url: '/?demo=house-view', hasTable: true, hasTimer: true, yourTurn: false },
  { id: 'draft', url: '/?demo=draft', hasTable: true, hasTimer: true, yourTurn: true },
  { id: 'table-4p', url: '/?demo=table-4p', hasTable: true, hasTimer: true, yourTurn: true },
  { id: 'table-11p', url: '/?demo=table-11p', hasTable: true, hasTimer: true, yourTurn: true },
  { id: 'night-declare', url: '/?demo=night-declare', hasTable: true, hasTimer: true, yourTurn: true },
  { id: 'night-waiting', url: '/?demo=night-waiting', hasTable: true, hasTimer: true, yourTurn: false },
  { id: 'night-react', url: '/?demo=night-react', hasTable: true, hasTimer: true, yourTurn: true },
  { id: 'pick-target', url: '/?demo=pick-target', hasTable: true, hasTimer: true, yourTurn: false },
  { id: 'grave-digger', url: '/?demo=grave-digger', hasTable: true, hasTimer: true, yourTurn: true },
  { id: 'house-reveal', url: '/?demo=house-reveal', hasTable: true, hasTimer: true, yourTurn: false },
  { id: 'game-over', url: '/?demo=game-over', hasTable: true, hasTimer: false, yourTurn: false },
  { id: 'guidebook', url: '/?demo=guidebook', hasTable: true, hasTimer: true, yourTurn: false },
  { id: 'guidebook-cards', url: '/?demo=guidebook-cards', hasTable: true, hasTimer: true, yourTurn: false },
  { id: 'card-explain', url: '/?demo=card-explain', hasTable: true, hasTimer: true, yourTurn: false },
  { id: 'tutorial', url: '/?demo=tutorial', hasTable: true, hasTimer: true, yourTurn: false },
  { id: 'auth', url: '/?demo=auth', hasTable: false, hasTimer: false, yourTurn: false },
  { id: 'profile', url: '/?demo=profile', hasTable: false, hasTimer: false, yourTurn: false },
  { id: 'leaderboard', url: '/?demo=leaderboard', hasTable: false, hasTimer: false, yourTurn: false },
  { id: 'settings', url: '/?demo=settings', hasTable: false, hasTimer: false, yourTurn: false },
  { id: 'admin', url: '/?demo=admin', hasTable: false, hasTimer: false, yourTurn: false },
] as const;

function rectsOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
  tolerancePx = 2,
): boolean {
  return (
    a.x + a.width - tolerancePx > b.x &&
    b.x + b.width - tolerancePx > a.x &&
    a.y + a.height - tolerancePx > b.y &&
    b.y + b.height - tolerancePx > a.y
  );
}

for (const vp of VIEWPORTS) {
  test.describe(`Viewport ${vp.width}x${vp.height}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });

    for (const screen of SCREENS) {
      test(`renders ${screen.id} cleanly and captures screenshot`, async ({ page }) => {
        await page.goto(screen.url, { waitUntil: 'networkidle' });
        // Allow initial Motion transitions (uniform 280ms) to settle cleanly
        await page.waitForTimeout(380);

        // Verify no horizontal page overflow
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        );
        expect(overflow).toBeLessThanOrEqual(2);

        // Verify responsive <picture> background with portrait & landscape WebP sources
        const sources = page.locator('picture source[type="image/webp"]');
        await expect(sources).toHaveCount(2);

        // Verify every visible <img> loaded cleanly with non-zero natural dimensions
        await expect
          .poll(
            async () =>
              page.evaluate(() => {
                const imgs = Array.from(document.querySelectorAll('img'));
                return imgs
                  .filter((img) => {
                    const style = window.getComputedStyle(img);
                    const rect = img.getBoundingClientRect();
                    return (
                      style.display !== 'none' &&
                      style.visibility !== 'hidden' &&
                      rect.width > 0 &&
                      rect.height > 0
                    );
                  })
                  .filter((img) => !img.complete || img.naturalWidth === 0)
                  .map((img) => img.currentSrc || img.src);
              }),
            { timeout: 6_000 },
          )
          .toEqual([]);

        if (screen.id === 'lobby') {
          await expect(page.getByTestId('room-settings-panel')).toBeVisible();
          await expect(page.getByTestId('setting-winning-honor')).toHaveText('10');
          // Verify room code is rendered in plain monospace, not brush font
          const roomCodeClasses = await page
            .getByTestId('lobby-room-code')
            .getAttribute('class');
          expect(roomCodeClasses).toContain('font-mono');
          // Expand collapsible Room Settings to verify zero default browser number inputs remain
          await page.getByTestId('toggle-room-settings-btn').click();
          await expect(page.locator('input[type="number"]')).toHaveCount(0);
          await expect(
            page.getByRole('button', { name: 'Increase House View seconds' }),
          ).toBeVisible();
        }

        if (screen.id === 'auth') {
          await expect(page.getByTestId('auth-modal')).toBeVisible();
        }
        if (screen.id === 'profile') {
          await expect(page.getByTestId('profile-modal')).toBeVisible();
          await expect(page.getByText('House Allegiance')).toBeVisible();
        }
        if (screen.id === 'leaderboard') {
          await expect(page.getByTestId('leaderboard-modal')).toBeVisible();
          await expect(page.getByText('Win Rate (5+ Games)')).toBeVisible();
        }
        if (screen.id === 'settings') {
          await expect(page.getByTestId('settings-modal')).toBeVisible();
          await expect(page.getByTestId('toggle-reduce-motion')).toBeVisible();
          await expect(page.getByTestId('toggle-large-text')).toBeVisible();
          await expect(page.getByTestId('title-font-brush')).toBeVisible();
          await expect(page.getByTestId('title-font-classic')).toBeVisible();
          await expect(page.getByTestId('title-font-plain')).toBeVisible();
        }
        if (screen.id === 'admin') {
          await expect(page.getByTestId('admin-modal')).toBeVisible();
          await expect(page.getByTestId('admin-room-NINJ')).toBeVisible();
        }

        if (screen.hasTable) {
          const expectsSidePanel =
            vp.width >= 1024 || (vp.width >= 768 && vp.width > vp.height);
          const phoneFocus =
            vp.isMobile &&
            (await page.getByTestId('game-screen').getAttribute('data-phone-focus')) ===
              'true';
          const tableFocus =
            (await page.getByTestId('game-screen').getAttribute('data-table-focus')) ===
            'true';

          // "What do I do?" button and "Click to read" pill must be completely removed everywhere
          await expect(page.getByTestId('what-do-i-do-btn')).toHaveCount(0);
          await expect(page.getByTestId('card-hover-read-hint')).toHaveCount(0);

          if (vp.isMobile) {
            if (phoneFocus) {
              await expect(page.getByTestId('phone-seat-grid')).toHaveCount(0);
              await expect(page.getByTestId('bottom-hand-tray')).toHaveCount(0);
            } else {
              await expect(page.getByTestId('phone-seat-grid')).toBeVisible();
              await expect(page.getByTestId('bottom-hand-tray')).toBeVisible();
            }
            await expect(page.getByTestId('focus-status-chips')).toBeVisible();
            await expect(page.getByTestId('desktop-seat-ring')).toHaveCount(0);
            await expect(page.getByTestId('mobile-header-menu-btn')).toBeVisible();
            await expect(page.getByTestId('mobile-intel-btn')).toBeVisible();
          } else {
            if (tableFocus) {
              await expect(page.getByTestId('desktop-seat-ring')).toHaveCount(0);
            } else {
              await expect(page.getByTestId('desktop-seat-ring')).toBeVisible();
            }
            await expect(page.getByTestId('phone-seat-grid')).toHaveCount(0);
            if (vp.width >= 1024) {
              await expect(page.getByTestId('laptop-side-hand')).toBeVisible();
              await expect(page.getByTestId('bottom-hand-tray')).toHaveCount(0);
            } else {
              await expect(page.getByTestId('bottom-hand-tray')).toBeVisible();
            }
          }
          if (expectsSidePanel) {
            await expect(page.getByTestId('desktop-recent-events')).toBeVisible();
            await expect(page.getByTestId('mobile-latest-event')).toBeHidden();
          } else {
            await expect(page.getByTestId('mobile-latest-event')).toBeVisible();
            await expect(page.getByTestId('desktop-recent-events')).toBeHidden();
          }
          await expect(page.getByTestId('status-line')).toBeVisible();
        }

        if (screen.id === 'house-reveal') {
          await expect(page.getByTestId('last-night-recap-card')).toBeVisible();
          await expect(page.getByTestId('dismiss-recap-btn')).toBeVisible();
        }

        // Waiting-on names stay strictly in the status line, never duplicated inside the prompt
        await expect(page.getByTestId('waiting-on-names')).toHaveCount(0);

        if (screen.id === 'game-over') {
          if (vp.isMobile) {
            await expect(page.getByTestId('header-phase-pill')).toContainText('Game Over');
          } else {
            await expect(page.getByText('R4 · Match Complete')).toBeVisible();
          }
          await expect(page.getByText('R0 · Match Complete')).toHaveCount(0);
        }

        if (screen.hasTimer && !['guidebook', 'guidebook-cards', 'card-explain', 'tutorial'].includes(screen.id)) {
          await expect(page.getByTestId('countdown-ring')).toBeVisible();
        }

        if (screen.yourTurn) {
          await expect(page.getByTestId('your-turn-badge')).toBeVisible();
        }

        if (vp.width >= 1280 && (screen.id === 'house-reveal' || screen.id === 'night-react')) {
          const seatContainer = page.getByTestId('desktop-seat-ring');
          await expect(seatContainer.getByTestId('standee-alive').first()).toBeVisible();
          await expect(seatContainer.getByTestId('standee-dead').first()).toBeVisible();
        }

        // Verify 4, 7, and 11 player desktop seats stay inside seat-table-container (never overlapping recent events column or centre panel)
        if (
          vp.width >= 1280 &&
          (screen.id === 'table-4p' || screen.id === 'draft' || screen.id === 'table-11p')
        ) {
          const tableBox = await page.getByTestId('seat-table-container').boundingBox();
          const centerBox = await page.getByTestId('table-center-panel').boundingBox();
          expect(tableBox).not.toBeNull();
          expect(centerBox).not.toBeNull();
          const seats = page
            .getByTestId('desktop-seat-ring')
            .locator(':scope > div > [data-testid^="desktop-seat-"]');
          const seatCount = await seats.count();
          const expectedCount =
            screen.id === 'table-4p' ? 4 : screen.id === 'draft' ? 7 : 11;
          expect(seatCount).toBe(expectedCount);

          for (let i = 0; i < seatCount; i++) {
            const box = await seats.nth(i).boundingBox();
            expect(box).not.toBeNull();
            expect(box!.x).toBeGreaterThanOrEqual(tableBox!.x - 2);
            expect(box!.x + box!.width).toBeLessThanOrEqual(
              tableBox!.x + tableBox!.width + 2,
            );
            expect(rectsOverlap(box!, centerBox!, 4)).toBe(false);
          }
        }

        // Verify eye badges replace old PRIVATE pill notes on desktop seats
        if (screen.id === 'night-declare' && vp.width >= 1280) {
          await expect(page.getByTestId('seat-eye-badge-1')).toBeVisible();
          await expect(page.getByTestId('seat-eye-badge-1')).toContainText('Crane 1');
          await expect(page.getByTestId('seat-eye-badge-1')).toHaveAttribute('data-eye-visibility', 'private');
          await expect(page.getByTestId('seat-eye-badge-5')).toContainText('Crane 2');
          await expect(page.getByTestId('seat-eye-badge-5')).toHaveAttribute('data-eye-visibility', 'public');
          // Seat without known House shows no eye badge
          await expect(page.getByTestId('seat-eye-badge-3')).toHaveCount(0);
        }

        // Verify 5:7 aspect ratio & WebP srcset on visible cards
        if (screen.id === 'draft' || screen.id === 'night-declare' || screen.id === 'night-react') {
          const firstCardImg = page.locator('img[srcset*="card-"][srcset*="320w"]').first();
          await expect(firstCardImg).toBeVisible();
          const srcset = await firstCardImg.getAttribute('srcset');
          expect(srcset).toContain('320w');
          expect(srcset).toContain('640w');
          expect(srcset).toContain('960w');

          const box = await firstCardImg.boundingBox();
          expect(box).not.toBeNull();
          const ratio = box!.width / box!.height;
          expect(Math.abs(ratio - 5 / 7)).toBeLessThan(0.08);
        }

        await page.screenshot({
          path: join(SCREENSHOT_DIR, `${screen.id}-${vp.width}w.png`),
          fullPage: false,
        });

        // Interactive check: open seat notes modal, set a private guess tag, and verify it shows
        if (screen.id === 'night-declare' && vp.width >= 1280) {
          await page.getByTestId('desktop-seat-notes-btn-3').click();
          await expect(page.getByTestId('seat-notes-modal')).toBeVisible();
          await page.getByTestId('seat-notes-modal').getByRole('button', { name: 'Lotus?' }).click();
          await page.getByTestId('seat-notes-modal').getByRole('button', { name: 'Close' }).click();
          await expect(page.getByTestId('desktop-seat-3')).toContainText('Lotus?');
        }
        if (screen.id === 'night-waiting' && vp.isMobile) {
          await page.getByTestId('mobile-seat-3').click();
          await expect(page.getByTestId('seat-notes-modal')).toBeVisible();
          await page.getByTestId('seat-notes-modal').getByRole('button', { name: 'Lotus?' }).click();
          await page.getByTestId('seat-notes-modal').getByRole('button', { name: 'Close' }).click();
          await page.getByTestId('mobile-seat-3').click();
          await expect(page.getByTestId('seat-notes-modal')).toContainText('Lotus?');
          await page.getByTestId('seat-notes-modal').getByRole('button', { name: 'Close' }).click();
        }

        // Verify Guidebook chapter nav stays pinned/in-view while the rules content scrolls
        if (screen.id === 'guidebook') {
          const nav = page.getByTestId('guidebook-chapter-nav');
          const scroller = page.getByTestId('guidebook-rules-scroll');
          await expect(nav).toBeVisible();
          await expect(scroller).toBeVisible();

          const beforeBox = await nav.boundingBox();
          expect(beforeBox).not.toBeNull();

          // Switch to the longest chapter ("FAQ & Tricky Cases") so scrolling is guaranteed at all 4 viewports
          await nav.getByRole('button', { name: 'FAQ & Tricky Cases' }).click();
          await page.waitForTimeout(100);

          const scrollResult = await scroller.evaluate((el) => {
            const maxScroll = el.scrollHeight - el.clientHeight;
            el.scrollTop = maxScroll;
            return { scrollTop: el.scrollTop, maxScroll };
          });
          expect(scrollResult.maxScroll).toBeGreaterThan(20);
          expect(scrollResult.scrollTop).toBeGreaterThan(20);

          const afterBox = await nav.boundingBox();
          expect(afterBox).not.toBeNull();
          expect(afterBox!.y).toBeGreaterThanOrEqual(0);
          expect(afterBox!.y + afterBox!.height).toBeLessThanOrEqual(vp.height);
          expect(Math.abs(afterBox!.y - beforeBox!.y)).toBeLessThanOrEqual(2);
        }
      });
    }
  });
}

test.describe('Part 2 F2 & F3: Card Readability (All Fonts) & 44px Hint Touch Targets', () => {
  for (const font of ['brush', 'classic', 'plain'] as const) {
    test(`renders all 13 Ninja cards at sm, md, lg with zero name truncation in "${font}" font`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 360, height: 740 });
      await page.goto(`/?demo=card-gallery&font=${font}`, { waitUntil: 'networkidle' });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(250);

      await expect(page.getByTestId('card-gallery')).toBeVisible();
      const attr = await page.evaluate(() =>
        document.documentElement.getAttribute('data-title-font'),
      );
      expect(attr).toBe(font);

      const failures = await page.evaluate(() => {
        const names = Array.from(document.querySelectorAll('[data-testid="card-name"]'));
        const issues: string[] = [];
        for (const el of names) {
          const text = el.textContent?.trim() ?? '';
          const card = el.closest('[data-card-kind]');
          const kind = card?.getAttribute('data-card-kind') ?? '?';
          const size = card?.getAttribute('data-card-size') ?? '?';
          if (!text) {
            issues.push(`${kind}@${size}: empty name`);
          }
          if (text.includes('…') || text.includes('...')) {
            issues.push(`${kind}@${size}: contains ellipsis ("${text}")`);
          }
          if (el.scrollWidth > el.clientWidth + 1) {
            issues.push(
              `${kind}@${size}: horizontal overflow scrollWidth=${el.scrollWidth} > clientWidth=${el.clientWidth} ("${text}")`,
            );
          }
        }
        return { total: names.length, issues };
      });

      expect(failures.total).toBe(39); // 13 card kinds x 3 sizes (sm, md, lg)
      expect(failures.issues).toEqual([]);
    });
  }

  test('zero "?" badges, no rules text on card faces, and no opaque element covers > 25% of card art', async ({
    page,
  }) => {
    const checkArtCoverage = async (label: string) => {
      // Zero "?" explain badges anywhere
      await expect(page.getByTestId('card-explain-btn')).toHaveCount(0);
      // Zero rules <p> inside Ninja cards
      await expect(page.locator('[data-card-kind] p')).toHaveCount(0);

      const issues = await page.evaluate((ctxLabel) => {
        const problems: string[] = [];
        const cards = Array.from(
          document.querySelectorAll('[data-card-kind], [data-house-card]'),
        );
        for (const card of cards) {
          const cardRect = card.getBoundingClientRect();
          if (cardRect.width <= 0 || cardRect.height <= 0) continue;
          const cardArea = cardRect.width * cardRect.height;
          const cardId =
            card.getAttribute('data-card-kind') ??
            card.getAttribute('data-house-card') ??
            'card';

          // Check slim name band <= 25% of card height (spec <= ~22%)
          const band = card.querySelector('[data-testid="card-name-band"]');
          if (band) {
            const bandRect = band.getBoundingClientRect();
            const heightPct = bandRect.height / cardRect.height;
            if (heightPct > 0.25) {
              problems.push(
                `${ctxLabel}:${cardId} name band too tall (${Math.round(heightPct * 100)}%)`,
              );
            }
          }

          // Check no opaque descendant covers > 25% of the card art area
          for (const el of Array.from(card.querySelectorAll('*'))) {
            if (el.tagName === 'IMG' || el.tagName === 'SVG' || el.tagName === 'PATH') {
              continue;
            }
            const style = window.getComputedStyle(el);
            const bg = style.backgroundColor;
            // Parse rgb(...) or rgba(..., a)
            const match = /rgba?\(\s*\d+[\s,]+\d+[\s,]+\d+(?:[\s,/]+([\d.]+))?\s*\)/.exec(bg);
            if (!match) continue;
            const alpha = match[1] !== undefined ? Number(match[1]) : 1;
            if (alpha < 0.85) continue;
            const r = el.getBoundingClientRect();
            if (r.width <= 0 || r.height <= 0) continue;
            const coverage = (r.width * r.height) / cardArea;
            if (coverage > 0.25) {
              problems.push(
                `${ctxLabel}:${cardId} opaque ${el.tagName} covers ${Math.round(coverage * 100)}% of art`,
              );
            }
          }
        }
        return problems;
      }, label);

      expect(issues).toEqual([]);
    };

    // 1. All 39 Ninja cards in card gallery
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto('/?demo=card-gallery', { waitUntil: 'networkidle' });
    await page.waitForTimeout(250);
    await checkArtCoverage('card-gallery');

    // 2. Draft, reaction, and hand tray (night-waiting)
    for (const demo of ['draft', 'night-react', 'night-waiting'] as const) {
      await page.goto(`/?demo=${demo}`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(250);
      await checkArtCoverage(demo);
    }

    // 3. Face-down House card: full art visible, single small "Tap to reveal" pill, no "SECRET HOUSE" box
    await page.goto('/?demo=house-view', { waitUntil: 'networkidle' });
    await page.waitForTimeout(250);
    await checkArtCoverage('house-face-up');
    await page.locator('[data-house-card]').first().click();
    await page.waitForTimeout(400);
    await expect(page.locator('[data-card-face="down"]')).toBeVisible();
    await expect(page.getByTestId('house-back-pill')).toHaveText('Tap to reveal');
    await expect(
      page.locator('[data-card-face="down"]').getByText('Secret House'),
    ).toHaveCount(0);
    await checkArtCoverage('house-face-down');
  });

  test('laptop hover/focus previews rules, single click selects (never confirms), X clears selection, hand tray opens explain sheet', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1366, height: 768 });

    // Draft: hover shows rules, mouse leave restores hint, keyboard focus shows rules, click selects, X clears
    await page.goto('/?demo=draft', { waitUntil: 'networkidle' });
    await page.waitForTimeout(280);

    const info = page.getByTestId('selected-card-info');
    await expect(info).toHaveText('');
    await expect(page.getByTestId('prompt-primary-btn')).toBeDisabled();

    const spyCard = page.locator('[data-testid="draft-card-row"] [data-card-kind="SPY"]');
    const shapeCard = page.locator(
      '[data-testid="draft-card-row"] [data-card-kind="SHAPESHIFTER"]',
    );

    // Hover Spy -> shows rules text without selecting
    await spyCard.hover();
    await expect(info).toContainText("Look at another player's HOUSE card.");
    await expect(info).toHaveAttribute('data-has-selection', 'false');
    await expect(page.getByTestId('prompt-primary-btn')).toBeDisabled();

    // Move mouse away -> reverts to empty reserved box
    await page.mouse.move(10, 10);
    await expect(info).toHaveText('');

    // Keyboard focus on Shapeshifter -> shows rules text
    await shapeCard.locator('button').focus();
    await expect(info).toContainText('secretly swap them around');
    await shapeCard.locator('button').blur();
    await expect(info).toHaveText('');

    // Single click selects Spy (never confirms), button says "Keep Spy", X button is >= 44x44px
    await spyCard.click();
    await expect(spyCard).toHaveAttribute('data-selected', 'true');
    await expect(info).toHaveAttribute('data-has-selection', 'true');
    await expect(page.getByTestId('prompt-primary-btn')).toHaveText('Keep Spy');

    // Hovering another card while Spy is selected temporarily previews it, then moving off restores Spy
    await shapeCard.hover();
    await expect(info).toContainText('secretly swap them around');
    await page.mouse.move(10, 10);
    await expect(info).toContainText("Look at another player's HOUSE card.");

    // Clicking X clears selection back to empty reserved box (and verifies >= 44x44px tap area)
    const clearBtn = page.getByTestId('clear-card-selection-btn');
    await expect(clearBtn).toBeVisible();
    const clearBox = await clearBtn.boundingBox();
    expect(clearBox).not.toBeNull();
    expect(clearBox!.width).toBeGreaterThanOrEqual(44);
    expect(clearBox!.height).toBeGreaterThanOrEqual(44);
    await clearBtn.click();
    await expect(spyCard).toHaveAttribute('data-selected', 'false');
    await expect(info).toHaveText('');
    await expect(page.getByTestId('prompt-primary-btn')).toBeDisabled();

    // Hand tray inside right side panel (night-waiting): no "Click to read" pill, hover zoom opens to LEFT inside window, clicking opens explain sheet
    await page.goto('/?demo=night-waiting', { waitUntil: 'networkidle' });
    await page.waitForTimeout(250);
    await expect(page.getByTestId('card-hover-read-hint')).toHaveCount(0);
    await expect(page.getByTestId('laptop-side-hand')).toBeVisible();
    await expect(page.getByTestId('bottom-hand-tray')).toHaveCount(0);
    const handCard = page.locator('[data-testid="hand-card-tray"] [data-card-kind]').first();
    await handCard.hover();
    const preview = page.getByTestId('desktop-card-hover-preview');
    await expect(preview).toBeVisible({ timeout: 1_500 });
    const previewBox = await preview.boundingBox();
    const sideBox = await page.getByTestId('desktop-recent-events').boundingBox();
    expect(previewBox).not.toBeNull();
    expect(sideBox).not.toBeNull();
    expect(previewBox!.x).toBeGreaterThanOrEqual(0);
    expect(previewBox!.y).toBeGreaterThanOrEqual(0);
    expect(previewBox!.x + previewBox!.width).toBeLessThanOrEqual(sideBox!.x + 2);
    expect(previewBox!.y + previewBox!.height).toBeLessThanOrEqual(768);
    await handCard.click();
    await expect(page.getByTestId('card-explain-modal')).toBeVisible();
  });

  test('tablet landscape shows 240px side panel, Dawn recap dismisses and reopens from header', async ({
    page,
  }) => {
    // Tablet landscape (900x640)
    await page.setViewportSize({ width: 900, height: 640 });
    await page.goto('/?demo=house-reveal', { waitUntil: 'networkidle' });
    await page.waitForTimeout(300);

    const sidePanel = page.getByTestId('desktop-recent-events');
    await expect(sidePanel).toBeVisible();
    await expect(page.getByTestId('mobile-latest-event')).toBeHidden();
    const panelBox = await sidePanel.boundingBox();
    expect(panelBox).not.toBeNull();
    expect(Math.round(panelBox!.width)).toBe(240);

    // Dawn "Last night" recap card dismisses with "Got it" and reopens via header button
    await expect(page.getByTestId('last-night-recap-card')).toBeVisible();
    await page.getByTestId('dismiss-recap-btn').click();
    await expect(page.getByTestId('last-night-recap-card')).toHaveCount(0);
    await expect(page.getByText('Lotus wins')).toBeVisible();

    const reopenBtn = page.getByTestId('reopen-last-night-btn');
    await expect(reopenBtn).toBeVisible();
    await reopenBtn.click();
    await expect(page.getByTestId('last-night-recap-card')).toBeVisible();
  });
});

test.describe('Play-test Polish: Zero Scroll, Readable Names, Brush-Digit Guard, Tablet & Laptop Ring', () => {
  const PHONE_VIEWPORTS = [
    { width: 360, height: 560 },
    { width: 360, height: 740 },
    { width: 390, height: 844 },
    { width: 412, height: 780 },
    { width: 540, height: 900 },
  ] as const;

  const ALL_PHONE_STATES = [
    { id: 'house-view', players: 7, focus: true, primaryTestId: 'prompt-primary-btn' },
    { id: 'table-4p', players: 4, focus: true, primaryTestId: 'prompt-primary-btn' },
    { id: 'draft', players: 7, focus: true, primaryTestId: 'prompt-primary-btn' },
    { id: 'night-declare', players: 7, focus: true, primaryTestId: 'prompt-primary-btn' },
    { id: 'no-matching-card', players: 7, focus: true, primaryTestId: 'prompt-primary-btn' },
    { id: 'table-11p', players: 11, focus: true, primaryTestId: 'prompt-primary-btn' },
    { id: 'pick-target', players: 11, focus: true, primaryTestId: 'prompt-primary-btn' },
    { id: 'night-react', players: 7, focus: true, primaryTestId: 'prompt-primary-btn' },
    { id: 'grave-digger', players: 7, focus: true, primaryTestId: 'prompt-primary-btn' },
    { id: 'phase-beat', players: 7, focus: false, primaryTestId: null },
    { id: 'night-waiting', players: 7, focus: false, primaryTestId: null },
    { id: 'night-waiting-11p', players: 11, focus: false, primaryTestId: null },
    { id: 'house-reveal', players: 7, focus: true, primaryTestId: 'dismiss-recap-btn' },
    { id: 'game-over', players: 7, focus: true, primaryTestId: 'prompt-primary-btn' },
  ] as const;

  const DESKTOP_VIEWPORTS = [
    { width: 768, height: 1024, expectsRingOnFocus: false },
    { width: 1024, height: 768, expectsRingOnFocus: false },
    { width: 1280, height: 720, expectsRingOnFocus: true },
    { width: 1366, height: 768, expectsRingOnFocus: true },
    { width: 1536, height: 720, expectsRingOnFocus: true },
    { width: 1920, height: 1080, expectsRingOnFocus: true },
  ] as const;

  const DESKTOP_PLAYER_SCREENS = [
    { id: 'table-4p', players: 4, mainTestId: 'prompt-primary-btn' },
    { id: 'draft', players: 7, mainTestId: 'prompt-primary-btn' },
    { id: 'table-11p', players: 11, mainTestId: 'prompt-primary-btn' },
  ] as const;

  for (const vp of PHONE_VIEWPORTS) {
    test(`phone ${vp.width}x${vp.height}: all 14 states have zero page scroll, zero inner scroll, readable cards & visible buttons`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });

      for (const sc of ALL_PHONE_STATES) {
        await page.goto(`/?demo=${sc.id}`, { waitUntil: 'networkidle' });
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(260);

        // 1. ZERO page scroll (including during phase beats & Dawn!)
        const pageOverflow = await page.evaluate(() => {
          const se = document.scrollingElement ?? document.documentElement;
          return {
            scrollH: se.scrollHeight,
            innerH: window.innerHeight,
            scrollW: se.scrollWidth,
            innerW: window.innerWidth,
          };
        });
        expect(
          pageOverflow.scrollH,
          `${sc.id} at ${vp.width}x${vp.height} page vertical scroll (${pageOverflow.scrollH} > ${pageOverflow.innerH})`,
        ).toBeLessThanOrEqual(pageOverflow.innerH + 1);
        expect(
          pageOverflow.scrollW,
          `${sc.id} at ${vp.width}x${vp.height} page horizontal scroll`,
        ).toBeLessThanOrEqual(pageOverflow.innerW + 2);

        // 2. ZERO inner scroll boxes (vertical OR horizontal) inside game-screen
        const innerScrollBoxes = await page.evaluate(() => {
          const root = document.querySelector('[data-testid="game-screen"]');
          if (!root) return ['missing game-screen'];
          const offenders: string[] = [];
          for (const el of [root, ...Array.from(root.querySelectorAll('*'))]) {
            const st = window.getComputedStyle(el);
            const hasY = st.overflowY === 'auto' || st.overflowY === 'scroll';
            const hasX = st.overflowX === 'auto' || st.overflowX === 'scroll';
            if (hasY && el.scrollHeight > el.clientHeight + 1) {
              offenders.push(`Y:${el.tagName}.${el.getAttribute('data-testid') ?? ''} (${el.scrollHeight}>${el.clientHeight})`);
            }
            if (hasX && el.scrollWidth > el.clientWidth + 1) {
              offenders.push(`X:${el.tagName}.${el.getAttribute('data-testid') ?? ''} (${el.scrollWidth}>${el.clientWidth})`);
            }
          }
          return offenders;
        });
        expect(innerScrollBoxes, `${sc.id} at ${vp.width}x${vp.height}`).toEqual([]);

        // 3. Card names inside viewport, never truncated, never covered by selected-card-info
        const cardIssues = await page.evaluate(
          ({ vw, vh }) => {
            const issues: string[] = [];
            const infoRect = document
              .querySelector('[data-testid="selected-card-info"]')
              ?.getBoundingClientRect();
            const cards = Array.from(document.querySelectorAll('[data-card-kind]'));
            for (const c of cards) {
              const r = c.getBoundingClientRect();
              if (r.width <= 0 || r.height <= 0) continue;
              if (r.left < -1 || r.right > vw + 1 || r.top < -1 || r.bottom > vh + 1) {
                issues.push(`card ${c.getAttribute('data-card-kind')} out of viewport`);
              }
              const nameEl = c.querySelector('[data-testid="card-name"]');
              if (nameEl) {
                const nr = nameEl.getBoundingClientRect();
                const text = nameEl.textContent?.trim() ?? '';
                if (!text || text.includes('…')) {
                  issues.push(`card ${c.getAttribute('data-card-kind')} bad name "${text}"`);
                }
                if (nameEl.scrollWidth > nameEl.clientWidth + 1) {
                  issues.push(`card ${c.getAttribute('data-card-kind')} name overflow`);
                }
                if (
                  infoRect &&
                  nr.bottom > infoRect.top + 1 &&
                  nr.top < infoRect.bottom - 1 &&
                  nr.right > infoRect.left + 1 &&
                  nr.left < infoRect.right - 1
                ) {
                  issues.push(`card ${c.getAttribute('data-card-kind')} name covered by text panel`);
                }
              }
            }
            return issues;
          },
          { vw: vp.width, vh: vp.height },
        );
        expect(cardIssues, `${sc.id} at ${vp.width}x${vp.height}`).toEqual([]);

        // 4. Primary button inside viewport & uncovered
        if (sc.primaryTestId) {
          const mainBtn = page.getByTestId(sc.primaryTestId);
          await expect(mainBtn).toBeVisible();
          const box = await mainBtn.boundingBox();
          expect(box).not.toBeNull();
          expect(box!.y).toBeGreaterThanOrEqual(0);
          expect(box!.y + box!.height).toBeLessThanOrEqual(vp.height + 1);
          const hitOk = await mainBtn.evaluate((el) => {
            const r = el.getBoundingClientRect();
            const topEl = document.elementFromPoint(
              r.left + r.width / 2,
              r.top + r.height / 2,
            );
            return Boolean(topEl && (topEl === el || el.contains(topEl)));
          });
          expect(hitOk, `${sc.id} primary button covered`).toBe(true);
        }
      }
    });

    test(`phone ${vp.width}x${vp.height}: every seat and target chip shows full names for Healer, Bot 4, and Shinobi #5711`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });

      // Waiting 11p seat chips
      await page.goto('/?demo=names-check-11p', { waitUntil: 'networkidle' });
      await page.waitForTimeout(250);
      for (const [seatIdx, expectedName] of [
        [0, 'Healer'],
        [3, 'Bot 4'],
        [5, 'Shinobi #5711'],
      ] as const) {
        const el = page.getByTestId(`phone-seat-name-${seatIdx}`);
        await expect(el).toBeVisible();
        await expect(el).toHaveText(expectedName);
        const metrics = await el.evaluate((node) => ({
          w: node.getBoundingClientRect().width,
          sw: node.scrollWidth,
          cw: node.clientWidth,
          fs: parseFloat(window.getComputedStyle(node).fontSize),
        }));
        expect(metrics.w).toBeGreaterThan(40);
        expect(metrics.sw).toBeLessThanOrEqual(metrics.cw + 1);
        expect(metrics.fs).toBeGreaterThanOrEqual(13);
      }

      // Target-picking 11p chips: self shows "You" (never "Healer*"), Bot 4 & Shinobi #5711 show full names
      await page.goto('/?demo=names-target-11p', { waitUntil: 'networkidle' });
      await page.waitForTimeout(250);
      await expect(page.getByTestId('target-chip-name-0')).toHaveText('You');
      await expect(page.getByText('Healer*')).toHaveCount(0);
      for (const [seatIdx, expectedName] of [
        [3, 'Bot 4'],
        [5, 'Shinobi #5711'],
      ] as const) {
        const el = page.getByTestId(`target-chip-name-${seatIdx}`);
        await expect(el).toBeVisible();
        await expect(el).toHaveText(expectedName);
        const metrics = await el.evaluate((node) => ({
          h: node.closest('button')!.getBoundingClientRect().height,
          sw: node.scrollWidth,
          cw: node.clientWidth,
          fs: parseFloat(window.getComputedStyle(node).fontSize),
        }));
        expect(metrics.h).toBeGreaterThanOrEqual(48);
        expect(metrics.sw).toBeLessThanOrEqual(metrics.cw + 1);
        expect(metrics.fs).toBeGreaterThanOrEqual(13);
      }
    });
  }

  test('Prompt 09 Section 6: titles with numbers and player names use ONE unified title font across Brush, Classic, and Plain', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const FONT_EXPECTATIONS = [
      { id: 'brush', expected: 'Yuji Boku' },
      { id: 'classic', expected: 'Shippori Mincho B1' },
      { id: 'plain', expected: 'Plus Jakarta Sans' },
    ] as const;

    for (const font of FONT_EXPECTATIONS) {
      // 1. Dawn headline contains a number ("Lotus wins round 2")
      await page.goto(`/?demo=house-reveal&font=${font.id}`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(180);
      const dawnAudit = await page.evaluate(() => {
        const h2 = document.querySelector('[data-testid="dawn-headline"]');
        const childFonts = h2
          ? Array.from(h2.querySelectorAll('*')).map((el) => getComputedStyle(el).fontFamily)
          : [];
        return {
          text: h2?.textContent?.trim() ?? '',
          h2Font: h2 ? getComputedStyle(h2).fontFamily : '',
          childFonts,
        };
      });
      expect(dawnAudit.text).toBe('Lotus wins round 2');
      expect(dawnAudit.h2Font).toContain(font.expected);
      for (const cf of dawnAudit.childFonts) {
        expect(cf).toContain(font.expected);
      }

      // 2. Waiting title contains a player name ("Waiting for Ren") — renders in ONE font with zero sans override
      await page.goto(`/?demo=night-waiting&font=${font.id}`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(180);
      const waitAudit = await page.evaluate(() => {
        const h2 = document.querySelector('[data-testid="waiting-action-panel"] h2.font-brush');
        return {
          text: h2?.textContent?.trim() ?? '',
          h2Font: h2 ? getComputedStyle(h2).fontFamily : '',
          overrideSpans: h2?.querySelectorAll('[data-brush-plain="true"]').length ?? 0,
        };
      });
      expect(waitAudit.text).toBe('Waiting for Ren');
      expect(waitAudit.h2Font).toContain(font.expected);
      expect(waitAudit.overrideSpans).toBe(0);
    }
  });

  test('select-then-confirm, single-card pre-select, peek result card, and target action labels', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });

    // 1. Draft: single tap selects & shows rules; tapping another switches; X clears; button says "Keep Spy"
    await page.goto('/?demo=draft', { waitUntil: 'networkidle' });
    await page.waitForTimeout(250);
    await expect(page.getByTestId('prompt-primary-btn')).toBeDisabled();
    await expect(page.getByTestId('prompt-primary-btn')).toHaveText('Keep');
    await page.locator('[data-testid="draft-card-row"] [data-card-kind="SPY"]').click();
    await expect(page.getByTestId('selected-card-info')).toContainText("Look at another player's HOUSE card.");
    await expect(page.getByTestId('prompt-primary-btn')).toHaveText('Keep Spy');
    await expect(page.getByTestId('prompt-primary-btn')).toBeEnabled();
    await page.locator('[data-testid="draft-card-row"] [data-card-kind="SHINOBI"]').click();
    await expect(page.getByTestId('prompt-primary-btn')).toHaveText('Keep Shinobi');
    await page.getByTestId('clear-card-selection-btn').click();
    await expect(page.getByTestId('selected-card-info')).toHaveText('');
    await expect(page.getByTestId('prompt-primary-btn')).toBeDisabled();

    // 2. One playable card (table-11p has 1 Spy): pre-selected automatically so "Play Spy" shows next to "Pass"
    await page.goto('/?demo=table-11p', { waitUntil: 'networkidle' });
    await page.waitForTimeout(250);
    await expect(page.getByTestId('prompt-confirm-card-btn')).toHaveText('Play Spy');
    await expect(page.getByTestId('prompt-primary-btn')).toHaveText('Pass');

    // 3. No matching card: shows dimmed hand cards + "No Spy card" + full-width Pass
    await page.goto('/?demo=no-matching-card', { waitUntil: 'networkidle' });
    await page.waitForTimeout(250);
    await expect(page.getByTestId('dimmed-hand-row')).toBeVisible();
    await expect(page.getByText('No Spy card')).toBeVisible();

    // 4. Night React: single tap selects Martyr -> "React with Martyr"
    await page.goto('/?demo=night-react', { waitUntil: 'networkidle' });
    await page.waitForTimeout(250);
    await page.locator('[data-testid="react-card-row"] [data-card-kind="MARTYR"]').click();
    await expect(page.getByTestId('prompt-confirm-card-btn')).toHaveText('React with Martyr');

    // 5. Pick Target (Blind Assassin): card context shown, self is "You", button says "Kill Bot 4"
    await page.goto('/?demo=names-target-11p', { waitUntil: 'networkidle' });
    await page.waitForTimeout(250);
    await expect(page.getByTestId('target-card-context')).toBeVisible();
    await page.getByTestId('target-chip-3').click();
    await expect(page.getByTestId('prompt-primary-btn')).toHaveText('Kill Bot 4');

    // 6. Peek result card: shows revealed House large with plain sentence and "Got it"
    await page.goto('/?demo=peek-result', { waitUntil: 'networkidle' });
    await page.waitForTimeout(250);
    await expect(page.getByTestId('peek-result-card')).toBeVisible();
    await expect(page.getByTestId('peek-result-card')).toContainText('Bot 4 is House Crane, rank 2.');
    await page.getByTestId('dismiss-peek-btn').click();
    await expect(page.getByTestId('peek-result-card')).toHaveCount(0);
  });

  test('Prompt 10: eye badges, status rings & dimming, played cards, long names, ink-line Dawn/log seals, mounted scroll frame, fitted House panel, and no duplicate pills', async ({
    page,
  }) => {
    // 1. Eye badges, played card chips, player bottom sheet, and zero intel rings on phone
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/?demo=night-declare', { waitUntil: 'networkidle' });
    await page.waitForTimeout(250);

    // Zero intel dashed rings remain anywhere
    await expect(page.getByTestId('standee-dashed-ring')).toHaveCount(0);
    // Aiko (seat 1) has private crossed eye + Crane 1; Taro (seat 5) has public open eye + Crane 2
    await expect(page.getByTestId('seat-eye-badge-1')).toHaveAttribute('data-eye-visibility', 'private');
    await expect(page.locator('[data-testid="seat-eye-badge-1"] [data-icon="crossed-eye"]')).toHaveCount(1);
    await expect(page.getByTestId('seat-eye-badge-5')).toHaveAttribute('data-eye-visibility', 'public');
    await expect(page.locator('[data-testid="seat-eye-badge-5"] [data-icon="open-eye"]')).toHaveCount(1);
    // Ren (seat 2) played two cards -> 2 card chips shown
    await expect(page.locator('[data-testid^="seat-played-card-2-"]')).toHaveCount(2);

    // Tapping Aiko opens bottom sheet with ONLY YOU KNOW (source line), EVERYONE KNOWS (played card), and YOUR NOTES
    await page.getByTestId('strip-player-1').click();
    const sheet = page.getByTestId('seat-notes-modal');
    await expect(sheet).toBeVisible();
    await expect(sheet).toHaveAttribute('data-sheet-variant', 'bottom-sheet');
    await expect(sheet.getByTestId('sheet-only-you-know')).toContainText('House Crane #1, House Leader');
    await expect(sheet.getByTestId('sheet-only-you-know')).toContainText('From your Mystic, night 2');
    await expect(sheet.getByTestId('sheet-everyone-knows')).toContainText('Played Mystic #4');
    await expect(sheet.getByPlaceholder('Your guess')).toBeVisible();
    await page.getByTestId('close-player-sheet-btn').click();
    await expect(sheet).toHaveCount(0);

    // Tapping Taro (no private intel, public House) omits ONLY YOU KNOW and shows House in EVERYONE KNOWS
    await page.getByTestId('strip-player-5').click();
    await expect(sheet).toBeVisible();
    await expect(sheet.getByTestId('sheet-only-you-know')).toHaveCount(0);
    await expect(sheet.getByTestId('sheet-everyone-knows')).toContainText('House Crane #2');
    await page.getByTestId('close-player-sheet-btn').click();

    // Tapping Ren lists BOTH played cards by name
    await page.getByTestId('strip-player-2').click();
    await expect(sheet.getByTestId('sheet-everyone-knows')).toContainText('Played Spy #2');
    await expect(sheet.getByTestId('sheet-everyone-knows')).toContainText('Played Shapeshifter #1');
    await page.getByTestId('close-player-sheet-btn').click();

    // 2. Status rings & glow (acting gold+glow, target crimson, deciding dimmed, zero status words)
    await page.goto('/?demo=house-view', { waitUntil: 'networkidle' });
    await page.waitForTimeout(250);
    // No duplicate "YOUR HOUSE" pill above "Your House"
    await expect(page.getByTestId('your-turn-badge')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Your House' })).toBeVisible();
    // Waiting players are dimmed (opacity <= 0.5) and zero status words appear
    const decidingAudit = await page.evaluate(() => {
      const strip = document.querySelector('[data-testid="focus-player-strip"]');
      const decider = document.querySelector('[data-testid="strip-player-3"]');
      const ready = document.querySelector('[data-testid="strip-player-1"]');
      return {
        stripText: strip?.textContent ?? '',
        deciderStatus: decider?.getAttribute('data-status'),
        deciderOpacity: decider ? Number(getComputedStyle(decider).opacity) : 1,
        readyOpacity: ready ? Number(getComputedStyle(ready).opacity) : 0,
      };
    });
    expect(decidingAudit.deciderStatus).toBe('deciding');
    expect(decidingAudit.deciderOpacity).toBeLessThanOrEqual(0.5);
    expect(decidingAudit.readyOpacity).toBeGreaterThanOrEqual(0.95);
    for (const forbidden of ['picking…', 'picked ✓', 'ready ✓', 'playing', 'target', 'done ✓']) {
      expect(decidingAudit.stripText).not.toContain(forbidden);
    }

    // Acting player has gold ring + gold glow, target has crimson ring on 5p night strip
    await page.goto('/?demo=night-5p-strip', { waitUntil: 'networkidle' });
    await page.waitForTimeout(250);
    await expect(page.getByTestId('mobile-seat-2')).toHaveAttribute('data-status', 'acting');
    await expect(page.getByTestId('mobile-seat-3')).toHaveAttribute('data-status', 'target');
    const actingShadow = await page.getByTestId('mobile-seat-2').evaluate((el) => getComputedStyle(el).boxShadow);
    expect(actingShadow).toContain('221, 192, 125');

    // Also check acting/target on laptop ring seats (1366x768)
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto('/?demo=night-5p-strip', { waitUntil: 'networkidle' });
    await page.waitForTimeout(250);
    await expect(page.getByTestId('desktop-seat-2')).toHaveAttribute('data-status', 'acting');
    await expect(page.getByTestId('desktop-seat-3')).toHaveAttribute('data-status', 'target');
    const desktopActingShadow = await page
      .getByTestId('desktop-seat-2')
      .evaluate((el) => getComputedStyle(el).boxShadow);
    expect(desktopActingShadow).toContain('221, 192, 125');

    // 3. Long 20-char one-word name checks (5p phone 390x844 <= 2 lines, 11p phone 360x740 1 line + no overlap/scroll, laptop 1366x768 1 line + full name in sheet)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/?demo=long-name-5p', { waitUntil: 'networkidle' });
    await page.waitForTimeout(220);
    const name5p = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="strip-player-name-1"]') as HTMLElement | null;
      if (!el) return null;
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return {
        fontSize: parseFloat(cs.fontSize),
        lineHeight: parseFloat(cs.lineHeight),
        height: r.height,
      };
    });
    expect(name5p).not.toBeNull();
    expect(name5p!.fontSize).toBeGreaterThanOrEqual(12);
    expect(name5p!.height).toBeLessThanOrEqual(name5p!.lineHeight * 2.35);

    // 11 players at 360x740: single row, zero overlap, zero scroll, 1-line compact name
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto('/?demo=long-name-11p', { waitUntil: 'networkidle' });
    await page.waitForTimeout(220);
    const strip11Audit = await page.evaluate(() => {
      const strip = document.querySelector('[data-testid="focus-player-strip"]') as HTMLElement | null;
      const items = Array.from(document.querySelectorAll('[data-testid^="strip-player-"]')).filter((el) =>
        /^strip-player-\d+$/.test(el.getAttribute('data-testid') ?? ''),
      );
      const nameEl = document.querySelector('[data-testid="strip-player-name-1"]') as HTMLElement | null;
      const rects = items.map((el) => el.getBoundingClientRect());
      let overlaps = 0;
      for (let i = 0; i < rects.length; i++) {
        for (let j = i + 1; j < rects.length; j++) {
          const a = rects[i]!;
          const b = rects[j]!;
          if (a.left + a.width - 1 > b.left && b.left + b.width - 1 > a.left && a.top + a.height - 1 > b.top && b.top + b.height - 1 > a.top) {
            overlaps++;
          }
        }
      }
      const ys = rects.map((r) => Math.round(r.top));
      const ncs = nameEl ? getComputedStyle(nameEl) : null;
      return {
        count: items.length,
        crowded: strip?.getAttribute('data-crowded'),
        scrollOverflow: strip ? strip.scrollWidth - strip.clientWidth : 99,
        maxRowDeltaY: ys.length ? Math.max(...ys) - Math.min(...ys) : 99,
        overlaps,
        nameHeight: nameEl?.getBoundingClientRect().height ?? 99,
        nameLineHeight: ncs ? parseFloat(ncs.lineHeight) : 10,
      };
    });
    expect(strip11Audit.count).toBe(11);
    expect(strip11Audit.crowded).toBe('true');
    expect(strip11Audit.scrollOverflow).toBeLessThanOrEqual(1);
    expect(strip11Audit.maxRowDeltaY).toBeLessThanOrEqual(2);
    expect(strip11Audit.overlaps).toBe(0);
    expect(strip11Audit.nameHeight).toBeLessThanOrEqual(strip11Audit.nameLineHeight * 1.45);

    // Laptop 1366x768 long name: 1 line with ellipsis on seat, full name in popup
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto('/?demo=long-name-5p', { waitUntil: 'networkidle' });
    await page.waitForTimeout(220);
    const deskName = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="desktop-seat-name-1"]') as HTMLElement | null;
      if (!el) return null;
      const cs = getComputedStyle(el);
      return {
        textOverflow: cs.textOverflow,
        whiteSpace: cs.whiteSpace,
        height: el.getBoundingClientRect().height,
        lineHeight: parseFloat(cs.lineHeight),
      };
    });
    expect(deskName?.textOverflow).toBe('ellipsis');
    expect(deskName?.whiteSpace).toBe('nowrap');
    expect(deskName!.height).toBeLessThanOrEqual(deskName!.lineHeight * 1.45);
    await page.getByTestId('desktop-seat-notes-btn-1').click();
    await expect(page.getByTestId('sheet-player-full-name')).toHaveText('MoonlitKatanaMasters');

    // 4. Display name 20-char limit + live counter in Auth Sign Up and Profile
    await page.goto('/?demo=auth', { waitUntil: 'networkidle' });
    await page.getByTestId('auth-modal').getByRole('button', { name: 'Sign Up', exact: true }).click();
    await expect(page.getByTestId('signup-display-name-counter')).toHaveText('0/20');
    await page.getByPlaceholder('Shown at the table (max 20)').fill('MoonlitKatanaMastersEXTRA');
    await expect(page.getByTestId('signup-display-name-counter')).toHaveText('20/20');

    // 5. Dawn recap & Recent Events: ink lines & seals, ZERO left stripes, ZERO tinted fills, ZERO PRIVATE pills, crimson seal on every death
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/?demo=house-reveal', { waitUntil: 'networkidle' });
    await page.waitForTimeout(250);
    await expect(page.getByTestId('dawn-headline')).toContainText('Lotus wins round 2');
    await expect(page.locator('[data-testid^="dawn-tile-"]')).toHaveCount(7);
    const dawnStyleAudit = await page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('[data-testid="dawn-recap-row"]'));
      return rows.map((row) => {
        const cs = getComputedStyle(row);
        return {
          tone: row.getAttribute('data-event-tone'),
          isPrivate: row.getAttribute('data-private') === 'true',
          borderLeftWidth: cs.borderLeftWidth,
          bg: cs.backgroundColor,
          color: cs.color,
          text: row.textContent?.trim() ?? '',
          hasDeathSeal: Boolean(row.querySelector('[data-seal="death"]')),
          hasCrossedEye: Boolean(row.querySelector('[data-icon="crossed-eye"]')),
        };
      });
    });
    expect(dawnStyleAudit.length).toBeGreaterThanOrEqual(3);
    for (const r of dawnStyleAudit) {
      expect(r.borderLeftWidth).toBe('0px');
      expect(r.bg).toBe('rgba(0, 0, 0, 0)');
      expect(r.text.toUpperCase().startsWith('PRIVATE')).toBe(false);
      if (r.tone === 'KILL') expect(r.hasDeathSeal).toBe(true);
      if (r.isPrivate) {
        expect(r.hasCrossedEye).toBe(true);
        expect(r.color).toBe('rgb(221, 192, 125)');
      }
    }

    // Check Recent Events on laptop (1366x768) for the exact same ink-line & seal rules
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto('/?demo=house-reveal', { waitUntil: 'networkidle' });
    await page.waitForTimeout(250);
    const recentAudit = await page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('[data-testid="recent-event-row"]'));
      return rows.map((row) => {
        const cs = getComputedStyle(row);
        return {
          tone: row.getAttribute('data-event-tone'),
          isPrivate: row.getAttribute('data-private') === 'true',
          borderLeftWidth: cs.borderLeftWidth,
          bg: cs.backgroundColor,
          color: cs.color,
          text: row.textContent?.trim() ?? '',
          hasDeathSeal: Boolean(row.querySelector('[data-seal="death"]')),
          hasCrossedEye: Boolean(row.querySelector('[data-icon="crossed-eye"]')),
        };
      });
    });
    expect(recentAudit.length).toBeGreaterThanOrEqual(3);
    for (const r of recentAudit) {
      expect(r.borderLeftWidth).toBe('0px');
      expect(r.bg).toBe('rgba(0, 0, 0, 0)');
      expect(r.text.toUpperCase().startsWith('PRIVATE')).toBe(false);
      if (r.tone === 'KILL') expect(r.hasDeathSeal).toBe(true);
      if (r.isPrivate) {
        expect(r.hasCrossedEye).toBe(true);
        expect(r.color).toBe('rgb(221, 192, 125)');
      }
    }

    // 6. Mounted scroll two-line frame at 390x844 + phone <= 48px vertical gap check
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/?demo=house-view', { waitUntil: 'networkidle' });
    await page.waitForTimeout(220);
    const phoneFrame = await page.evaluate(() => {
      const el = document.querySelector('[data-scroll-frame="true"]');
      if (!el) return null;
      const cs = getComputedStyle(el);
      const after = getComputedStyle(el, '::after');
      return {
        borderRadius: cs.borderRadius,
        outerBorderW: cs.borderTopWidth,
        innerBorderW: after.borderTopWidth,
        innerTop: after.top,
      };
    });
    expect(phoneFrame).not.toBeNull();
    expect(phoneFrame!.borderRadius).toBe('16px');
    expect(phoneFrame!.outerBorderW).toBe('1px');
    expect(phoneFrame!.innerBorderW).toBe('1px');
    expect(phoneFrame!.innerTop).toBe('5px');

    // Phone vertical gap <= 48px across key prompts at 360x740 & 390x844
    for (const vp of [
      { width: 360, height: 740 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(vp);
      for (const demo of ['draft', 'house-view', 'night-waiting', 'house-reveal']) {
        await page.goto(`/?demo=${demo}`, { waitUntil: 'networkidle' });
        await page.waitForTimeout(200);
        const gapPx = await page.evaluate(() => {
          const panel = document.querySelector('[data-scroll-frame="true"]');
          const bottomBar =
            document.querySelector('[data-testid="mobile-latest-event"]') ??
            document.querySelector('[data-testid="bottom-hand-tray"]');
          if (!panel || !bottomBar) return 0;
          return Math.round(bottomBar.getBoundingClientRect().top - panel.getBoundingClientRect().bottom);
        });
        expect(gapPx, `${demo} at ${vp.width}x${vp.height} empty gap=${gapPx}px`).toBeLessThanOrEqual(48);
      }
    }

    // 7. Fitted & centered House panel on laptop (1366x768 & 1536x776): smaller than max box, centered within 2px, <= 48px padding on all sides
    for (const vp of [
      { width: 1366, height: 768 },
      { width: 1536, height: 776 },
    ]) {
      await page.setViewportSize(vp);
      await page.goto('/?demo=house-view', { waitUntil: 'networkidle' });
      await page.waitForTimeout(220);
      await expect(page.getByTestId('your-turn-badge')).toHaveCount(0);
      const houseAudit = await page.evaluate(() => {
        const maxBox = document.querySelector('[data-testid="table-center-panel"]')?.getBoundingClientRect();
        const panel = document.querySelector('[data-testid="house-view-panel"]');
        const pr = panel?.getBoundingClientRect();
        if (!maxBox || !panel || !pr) return null;
        const children = Array.from(panel.children).map((c) => c.getBoundingClientRect());
        const contentLeft = Math.min(...children.map((r) => r.left));
        const contentRight = Math.max(...children.map((r) => r.right));
        const contentTop = Math.min(...children.map((r) => r.top));
        const contentBottom = Math.max(...children.map((r) => r.bottom));
        return {
          panelW: Math.round(pr.width),
          panelH: Math.round(pr.height),
          maxW: Math.round(maxBox.width),
          maxH: Math.round(maxBox.height),
          deltaCenterX: Math.abs(pr.left + pr.width / 2 - (maxBox.left + maxBox.width / 2)),
          deltaCenterY: Math.abs(pr.top + pr.height / 2 - (maxBox.top + maxBox.height / 2)),
          padLeft: Math.round(contentLeft - pr.left),
          padRight: Math.round(pr.right - contentRight),
          padTop: Math.round(contentTop - pr.top),
          padBottom: Math.round(pr.bottom - contentBottom),
        };
      });
      expect(houseAudit).not.toBeNull();
      expect(houseAudit!.panelW).toBeLessThan(houseAudit!.maxW);
      expect(houseAudit!.panelH).toBeLessThan(houseAudit!.maxH);
      expect(houseAudit!.deltaCenterX).toBeLessThanOrEqual(2);
      expect(houseAudit!.deltaCenterY).toBeLessThanOrEqual(2);
      expect(houseAudit!.padLeft).toBeLessThanOrEqual(48);
      expect(houseAudit!.padRight).toBeLessThanOrEqual(48);
      expect(houseAudit!.padTop).toBeLessThanOrEqual(48);
      expect(houseAudit!.padBottom).toBeLessThanOrEqual(48);
    }

    // 8. Pick target has NO duplicate "PICK A PLAYER" pill
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/?demo=pick-target', { waitUntil: 'networkidle' });
    await page.waitForTimeout(200);
    await expect(page.getByTestId('your-turn-badge')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Pick a player' })).toBeVisible();
  });

  for (const vp of DESKTOP_VIEWPORTS) {
    for (const sc of DESKTOP_PLAYER_SCREENS) {
      test(`desktop/tablet ${vp.width}x${vp.height} (${sc.players}p ${sc.id}): zero scroll, zero seat overlap & main button visible`, async ({
        page,
      }) => {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.goto(`/?demo=${sc.id}`, { waitUntil: 'networkidle' });
        await page.waitForTimeout(320);

        // Zero page scroll and zero inner scroll boxes in card row/prompt
        const scrollAudit = await page.evaluate(() => {
          const se = document.scrollingElement ?? document.documentElement;
          const inner: string[] = [];
          const center = document.querySelector('[data-testid="table-center-panel"]');
          if (center) {
            for (const el of [center, ...Array.from(center.querySelectorAll('*'))]) {
              const st = window.getComputedStyle(el);
              if ((st.overflowY === 'auto' || st.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 1) {
                inner.push(`Y:${el.tagName}`);
              }
              if ((st.overflowX === 'auto' || st.overflowX === 'scroll') && el.scrollWidth > el.clientWidth + 1) {
                inner.push(`X:${el.tagName}`);
              }
            }
          }
          return {
            pageH: se.scrollHeight,
            innerH: window.innerHeight,
            inner,
          };
        });
        expect(scrollAudit.pageH).toBeLessThanOrEqual(scrollAudit.innerH + 1);
        expect(scrollAudit.inner).toEqual([]);

        if (vp.expectsRingOnFocus) {
          const tableBox = await page.getByTestId('seat-table-container').boundingBox();
          const centerBox = await page.getByTestId('table-center-panel').boundingBox();
          expect(tableBox).not.toBeNull();
          expect(centerBox).not.toBeNull();

          const seats = page
            .getByTestId('desktop-seat-ring')
            .locator(':scope > div > [data-testid^="desktop-seat-"]');
          expect(await seats.count()).toBe(sc.players);

          for (let i = 0; i < sc.players; i++) {
            const box = await seats.nth(i).boundingBox();
            expect(box).not.toBeNull();
            expect(rectsOverlap(box!, centerBox!, 4)).toBe(false);
          }
        } else {
          // 768-1279px uses focus layout during your turn (no cramped seat ring)
          await expect(page.getByTestId('desktop-seat-ring')).toHaveCount(0);
        }

        const mainBtn = page.getByTestId(sc.mainTestId);
        await expect(mainBtn).toBeVisible();
        const btnBox = await mainBtn.boundingBox();
        expect(btnBox).not.toBeNull();
        expect(btnBox!.y).toBeGreaterThanOrEqual(0);
        expect(btnBox!.y + btnBox!.height).toBeLessThanOrEqual(vp.height + 1);

        const hitOk = await mainBtn.evaluate((el) => {
          const r = el.getBoundingClientRect();
          const cx = r.left + r.width / 2;
          const cy = r.top + r.height / 2;
          const topEl = document.elementFromPoint(cx, cy);
          return Boolean(topEl && (topEl === el || el.contains(topEl)));
        });
        expect(hitOk).toBe(true);
      });
    }
  }
});
