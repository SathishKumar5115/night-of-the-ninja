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
  { id: 'house-view', url: '/?demo=house-view', hasTable: true, hasTimer: true, yourTurn: true },
  { id: 'draft', url: '/?demo=draft', hasTable: true, hasTimer: true, yourTurn: true },
  { id: 'table-4p', url: '/?demo=table-4p', hasTable: true, hasTimer: true, yourTurn: true },
  { id: 'table-11p', url: '/?demo=table-11p', hasTable: true, hasTimer: true, yourTurn: true },
  { id: 'night-declare', url: '/?demo=night-declare', hasTable: true, hasTimer: true, yourTurn: true },
  { id: 'night-waiting', url: '/?demo=night-waiting', hasTable: true, hasTimer: true, yourTurn: false },
  { id: 'night-react', url: '/?demo=night-react', hasTable: true, hasTimer: true, yourTurn: true },
  { id: 'pick-target', url: '/?demo=pick-target', hasTable: true, hasTimer: true, yourTurn: true },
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
          // Verify zero default browser number inputs remain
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

          // "What do I do?" button must be completely removed everywhere
          await expect(page.getByTestId('what-do-i-do-btn')).toHaveCount(0);

          if (vp.isMobile) {
            if (phoneFocus) {
              await expect(page.getByTestId('phone-seat-grid')).toHaveCount(0);
              await expect(page.getByTestId('bottom-hand-tray')).toHaveCount(0);
              await expect(page.getByTestId('focus-status-chips')).toBeVisible();
            } else {
              await expect(page.getByTestId('phone-seat-grid')).toBeVisible();
              await expect(page.getByTestId('bottom-hand-tray')).toBeVisible();
            }
            await expect(page.getByTestId('desktop-seat-ring')).toBeHidden();
            await expect(page.getByTestId('mobile-header-menu-btn')).toBeVisible();
            await expect(page.getByTestId('mobile-intel-btn')).toBeVisible();
          } else {
            await expect(page.getByTestId('desktop-seat-ring')).toBeVisible();
            await expect(page.getByTestId('phone-seat-grid')).toBeHidden();
            await expect(page.getByTestId('bottom-hand-tray')).toBeVisible();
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

        if (screen.id === 'house-view' || screen.id === 'draft' || screen.id === 'table-4p') {
          if (vp.isMobile) {
            // On phones, Waiting on appears once in status-line, never duplicated inside prompt
            await expect(page.getByTestId('waiting-on-names')).toHaveCount(0);
          } else {
            await expect(page.getByTestId('waiting-on-names')).toBeVisible();
          }
        }
        if (screen.id === 'night-declare' || screen.id === 'night-react' || screen.id === 'table-11p') {
          await expect(page.getByTestId('waiting-on-names')).toHaveCount(0);
        }

        if (screen.id === 'game-over') {
          await expect(page.getByText('R4 · Match Complete')).toBeVisible();
          await expect(page.getByText('R0 · Match Complete')).toHaveCount(0);
        }

        if (screen.hasTimer && !['guidebook', 'guidebook-cards', 'card-explain', 'tutorial'].includes(screen.id)) {
          await expect(page.getByTestId('countdown-ring')).toBeVisible();
        }

        if (screen.yourTurn) {
          await expect(page.getByTestId('your-turn-badge')).toBeVisible();
        }

        if (screen.id === 'house-reveal' || (screen.id === 'night-react' && !vp.isMobile)) {
          const seatContainer = vp.isMobile
            ? page.getByTestId('phone-seat-grid')
            : page.getByTestId('desktop-seat-ring');
          await expect(seatContainer.getByTestId('standee-alive').first()).toBeVisible();
          await expect(seatContainer.getByTestId('standee-dead').first()).toBeVisible();
        }

        // Verify 4, 7, and 11 player desktop seats stay inside seat-table-container (never overlapping recent events column or centre panel)
        if (
          !vp.isMobile &&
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

        // Verify seat notes render ONLY when present, show private intel + swap marker, and support private guess tags
        if (screen.id === 'night-declare') {
          if (!vp.isMobile) {
            await expect(page.getByTestId('desktop-seat-notes-1')).toBeVisible();
            await expect(page.getByTestId('desktop-seat-notes-1')).toContainText('Crane #1');
            await expect(page.getByTestId('desktop-seat-notes-4')).toContainText('before swap');
            // Seat without private intel or guess takes zero notes space
            await expect(page.getByTestId('desktop-seat-notes-3')).toHaveCount(0);
          }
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
        if (screen.id === 'night-declare' && !vp.isMobile) {
          await page.getByTestId('desktop-seat-notes-btn-3').click();
          await expect(page.getByTestId('seat-notes-modal')).toBeVisible();
          await page.getByTestId('seat-notes-modal').getByRole('button', { name: 'Lotus?' }).click();
          await page.getByTestId('seat-notes-modal').getByRole('button', { name: 'Close' }).click();
          await expect(page.getByTestId('desktop-seat-notes-3')).toContainText('Lotus?');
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
    await expect(page.getByText('Secret House', { exact: true })).toHaveCount(0);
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
    await expect(info).toContainText('Select a card to read it');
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

    // Move mouse away -> reverts to hint
    await page.mouse.move(10, 10);
    await expect(info).toContainText('Select a card to read it');

    // Keyboard focus on Shapeshifter -> shows rules text
    await shapeCard.locator('button').focus();
    await expect(info).toContainText('secretly swap them around');
    await shapeCard.locator('button').blur();
    await expect(info).toContainText('Select a card to read it');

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

    // Clicking X clears selection back to hint (and verifies >= 44x44px tap area)
    const clearBtn = page.getByTestId('clear-card-selection-btn');
    await expect(clearBtn).toBeVisible();
    const clearBox = await clearBtn.boundingBox();
    expect(clearBox).not.toBeNull();
    expect(clearBox!.width).toBeGreaterThanOrEqual(44);
    expect(clearBox!.height).toBeGreaterThanOrEqual(44);
    await clearBtn.click();
    await expect(spyCard).toHaveAttribute('data-selected', 'false');
    await expect(info).toContainText('Select a card to read it');
    await expect(page.getByTestId('prompt-primary-btn')).toBeDisabled();

    // Hand tray (night-waiting): clicking any card opens its explain sheet
    await page.goto('/?demo=night-waiting', { waitUntil: 'networkidle' });
    await page.waitForTimeout(250);
    const handCard = page.locator('[data-testid="hand-card-tray"] [data-card-kind]').first();
    await expect(handCard.getByTestId('card-hover-read-hint')).toHaveText('Click to read');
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
    await expect(page.getByText('House Lotus Wins!')).toBeVisible();

    const reopenBtn = page.getByTestId('reopen-last-night-btn');
    await expect(reopenBtn).toBeVisible();
    await reopenBtn.click();
    await expect(page.getByTestId('last-night-recap-card')).toBeVisible();
  });
});

test.describe('Part 1 & 2: Phone Focus Mode (No Scroll Boxes), Select-to-Confirm, & Laptop Sticky Footer', () => {
  const PHONE_VIEWPORTS = [
    { width: 360, height: 640 },
    { width: 360, height: 740 },
    { width: 390, height: 844 },
    { width: 412, height: 915 },
    { width: 500, height: 760 },
  ] as const;

  const PHONE_FOCUS_DEMOS = [
    { id: 'house-view', players: 7, hasTargets: false },
    { id: 'table-4p', players: 4, hasTargets: false },
    { id: 'draft', players: 7, hasTargets: false },
    { id: 'night-declare', players: 7, hasTargets: false },
    { id: 'night-react', players: 7, hasTargets: false },
    { id: 'table-11p', players: 11, hasTargets: false },
    { id: 'pick-target', players: 11, hasTargets: true },
    { id: 'grave-digger', players: 7, hasTargets: false },
  ] as const;

  const LAPTOP_CHECKS = [
    { width: 1280, height: 720 },
    { width: 1366, height: 768 },
    { width: 1920, height: 1080 },
  ] as const;

  const LAPTOP_PLAYER_SCREENS = [
    { id: 'table-4p', players: 4, mainTestId: 'prompt-primary-btn' },
    { id: 'draft', players: 7, mainTestId: 'prompt-primary-btn' },
    { id: 'table-11p', players: 11, mainTestId: 'prompt-primary-btn' },
  ] as const;

  for (const vp of PHONE_VIEWPORTS) {
    for (const sc of PHONE_FOCUS_DEMOS) {
      test(`phone focus ${vp.width}x${vp.height} (${sc.players}p ${sc.id}): zero inner scrollbars, all cards/names & button in viewport`, async ({
        page,
      }) => {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.goto(`/?demo=${sc.id}`, { waitUntil: 'networkidle' });
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(320);

        // No "What do I do?" button
        await expect(page.getByTestId('what-do-i-do-btn')).toHaveCount(0);

        // Focus mode hides seat grid & hand tray; target-picking shows compact target grid inside prompt
        await expect(page.getByTestId('phone-seat-grid')).toHaveCount(0);
        await expect(page.getByTestId('bottom-hand-tray')).toHaveCount(0);
        await expect(page.getByTestId('focus-status-chips')).toBeVisible();
        await expect(page.getByTestId('mobile-latest-event')).toHaveAttribute(
          'data-compact-focus',
          'true',
        );
        if (sc.hasTargets) {
          await expect(page.getByTestId('focus-target-grid')).toBeVisible();
          expect(
            await page.locator('[data-testid^="target-chip-"]').count(),
          ).toBe(sc.players);
        }

        // NO element inside the game screen may have its own vertical scrollbar
        const innerScrollBoxes = await page.evaluate(() => {
          const root = document.querySelector('[data-testid="game-screen"]');
          if (!root) return ['missing game-screen'];
          const offenders: string[] = [];
          const all = [root, ...Array.from(root.querySelectorAll('*'))];
          for (const el of all) {
            const style = window.getComputedStyle(el);
            const oy = style.overflowY;
            if (oy === 'auto' || oy === 'scroll') {
              if (el.scrollHeight > el.clientHeight + 1) {
                offenders.push(
                  `${el.tagName}.${el.getAttribute('data-testid') ?? el.className.toString().slice(0, 30)} (${el.scrollHeight}>${el.clientHeight})`,
                );
              }
            }
          }
          return offenders;
        });
        expect(innerScrollBoxes).toEqual([]);

        // Every offered Ninja card and its full name are inside the viewport with zero truncation
        const cardIssues = await page.evaluate(
          ({ vw, vh }) => {
            const issues: string[] = [];
            const cards = Array.from(document.querySelectorAll('[data-card-kind]'));
            for (const c of cards) {
              const r = c.getBoundingClientRect();
              if (r.width <= 0 || r.height <= 0) continue;
              if (r.left < -1 || r.right > vw + 1 || r.top < -1 || r.bottom > vh + 1) {
                issues.push(
                  `card ${c.getAttribute('data-card-kind')} out of viewport (${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.right)},${Math.round(r.bottom)}) vs ${vw}x${vh}`,
                );
              }
              const nameEl = c.querySelector('[data-testid="card-name"]');
              if (nameEl) {
                const text = nameEl.textContent?.trim() ?? '';
                if (!text || text.includes('…')) {
                  issues.push(`card ${c.getAttribute('data-card-kind')} bad name: "${text}"`);
                }
                if (nameEl.scrollWidth > nameEl.clientWidth + 1) {
                  issues.push(
                    `card ${c.getAttribute('data-card-kind')} name overflow ${nameEl.scrollWidth}>${nameEl.clientWidth}`,
                  );
                }
              }
            }
            return issues;
          },
          { vw: vp.width, vh: vp.height },
        );
        expect(cardIssues).toEqual([]);

        // Main action button is fully inside viewport and not covered
        const mainBtn = page.getByTestId('prompt-primary-btn');
        await expect(mainBtn).toBeVisible();
        const box = await mainBtn.boundingBox();
        expect(box).not.toBeNull();
        expect(box!.y).toBeGreaterThanOrEqual(0);
        expect(box!.y + box!.height).toBeLessThanOrEqual(vp.height + 1);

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

    // Non-turn phone layout (7p & 11p): zero inner scroll boxes; 11p drops standee pictures
    test(`phone non-turn ${vp.width}x${vp.height} (11p night-waiting-11p): zero inner scroll boxes & drops standees for >8 players`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/?demo=night-waiting-11p', { waitUntil: 'networkidle' });
      await page.waitForTimeout(300);

      const grid = page.getByTestId('phone-seat-grid');
      await expect(grid).toBeVisible();
      await expect(grid).toHaveAttribute('data-compact', 'no-standee');
      await expect(grid.locator('[data-testid^="standee-"]')).toHaveCount(0);
      await expect(page.getByTestId('bottom-hand-tray')).toBeVisible();

      const innerScrollBoxes = await page.evaluate(() => {
        const root = document.querySelector('[data-testid="game-screen"]');
        if (!root) return ['missing game-screen'];
        const offenders: string[] = [];
        for (const el of [root, ...Array.from(root.querySelectorAll('*'))]) {
          const oy = window.getComputedStyle(el).overflowY;
          if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight + 1) {
            offenders.push(`${el.tagName}.${el.getAttribute('data-testid') ?? ''}`);
          }
        }
        return offenders;
      });
      expect(innerScrollBoxes).toEqual([]);
    });
  }

  test('select-then-confirm on card prompts shows full rules text and names the card on the action button', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });

    // 1. Draft: single tap selects & shows rules text; tapping another card switches; X clears; button says "Keep Spy"
    await page.goto('/?demo=draft', { waitUntil: 'networkidle' });
    await page.waitForTimeout(250);
    await expect(page.getByTestId('prompt-primary-btn')).toBeDisabled();
    await page.locator('[data-testid="draft-card-row"] [data-card-kind="SPY"]').click();
    await expect(page.getByTestId('selected-card-info')).toContainText("Look at another player's HOUSE card.");
    await expect(page.getByTestId('prompt-primary-btn')).toHaveText('Keep Spy');
    await expect(page.getByTestId('prompt-primary-btn')).toBeEnabled();
    // Tap another card to switch selection
    await page.locator('[data-testid="draft-card-row"] [data-card-kind="SHINOBI"]').click();
    await expect(page.getByTestId('prompt-primary-btn')).toHaveText('Keep Shinobi');
    // Tap X (44x44px) to clear selection
    const clearBtn = page.getByTestId('clear-card-selection-btn');
    await clearBtn.click();
    await expect(page.getByTestId('selected-card-info')).toContainText('Select a card to read it');
    await expect(page.getByTestId('prompt-primary-btn')).toBeDisabled();

    // 2. Night Declare: single tap selects & shows rules text; button says "Play Shapeshifter"
    await page.goto('/?demo=night-declare', { waitUntil: 'networkidle' });
    await page.waitForTimeout(250);
    await page.locator('[data-testid="declare-card-row"] [data-card-kind="SHAPESHIFTER"]').click();
    await expect(page.getByTestId('selected-card-info')).toContainText('secretly swap them around');
    await expect(page.getByTestId('prompt-confirm-card-btn')).toHaveText('Play Shapeshifter');

    // 3. Night React: single tap selects Martyr; button says "React with Martyr"
    await page.goto('/?demo=night-react', { waitUntil: 'networkidle' });
    await page.waitForTimeout(250);
    await page.locator('[data-testid="react-card-row"] [data-card-kind="MARTYR"]').click();
    await expect(page.getByTestId('selected-card-info')).toContainText('Gain an HONOR token.');
    await expect(page.getByTestId('prompt-confirm-card-btn')).toHaveText('React with Martyr');

    // 4. Grave Digger: single tap selects Blind Assassin; buttons say "Play Blind Assassin" & "Keep Blind Assassin"
    await page.goto('/?demo=grave-digger', { waitUntil: 'networkidle' });
    await page.waitForTimeout(250);
    await expect(page.getByTestId('prompt-primary-btn')).toBeDisabled();
    await page.locator('[data-testid="grave-digger-card-row"] [data-card-kind="BLIND_ASSASSIN"]').click();
    await expect(page.getByTestId('selected-card-info')).toContainText('Choose a player and KILL them.');
    await expect(page.getByTestId('prompt-primary-btn')).toHaveText('Play Blind Assassin');
    await expect(page.getByTestId('prompt-keep-card-btn')).toHaveText('Keep Blind Assassin');

    // 5. Pick Target: single tap selects chip with gold outline & updates button
    await page.goto('/?demo=pick-target', { waitUntil: 'networkidle' });
    await page.waitForTimeout(250);
    await expect(page.getByTestId('prompt-primary-btn')).toBeDisabled();
    await page.getByTestId('target-chip-2').click();
    await expect(page.getByTestId('target-chip-2')).toHaveAttribute('data-selected', 'true');
    await expect(page.getByTestId('prompt-primary-btn')).toHaveText('Target Ren');
  });

  for (const vp of LAPTOP_CHECKS) {
    for (const sc of LAPTOP_PLAYER_SCREENS) {
      test(`laptop ${vp.width}x${vp.height} (${sc.players}p ${sc.id}): zero seat overlap & main button visible and uncovered`, async ({
        page,
      }) => {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.goto(`/?demo=${sc.id}`, { waitUntil: 'networkidle' });
        await page.waitForTimeout(320);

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
