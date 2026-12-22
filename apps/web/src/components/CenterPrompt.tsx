import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { motion } from 'motion/react';
import type {
  GameAction,
  GamePhase,
  HouseCard,
  NinjaCard,
  NinjaCardKind,
  PlayerGameView,
  PlayerKnowledgeEntry,
  PublicLogEntry,
  PublicPlayerView,
  RoundSummary,
} from '@notn/shared';
import {
  CATEGORY_STYLES,
  formatCardLabel,
  formatHouse,
  formatHouseWords,
  getCardArtBase,
  getCardGuide,
  houseBadgeClass,
  phaseTitle,
  phaseToCategory,
  shortPhaseTitle,
} from '../lib/theme.js';
import { soundManager } from '../lib/audio.js';
import { classifyLogTone, formatCompactLog, isKillLog } from '../lib/log-format.js';
import { useMediaQuery } from '../hooks/useMediaQuery.js';
import { BrushSafeText, HouseCardFrame, NinjaCardFrame } from './CardFrame.js';
import { CategoryIcon, HouseIcon, ShurikenTokenIcon } from './PhaseIcon.js';
import { StandeeFigure } from './SeatTable.js';

export interface KillMomentNotice {
  id: string;
  text: string;
  cardKind?: NinjaCardKind;
}

interface CenterPromptProps {
  view: PlayerGameView;
  playerId: string | null;
  secondsLeft: number | null;
  isMyTurn: boolean;
  connected?: boolean;
  actionPending?: boolean;
  selectedTargets: string[];
  showNightRecap?: boolean;
  nightRecapEvents?: PlayerGameView['log'];
  onDismissNightRecap?: () => void;
  activePeekResult?: PlayerKnowledgeEntry | null;
  onDismissPeekResult?: () => void;
  activeKillMoment?: KillMomentNotice | null;
  onDismissKillMoment?: () => void;
  onToggleTarget: (targetId: string) => void;
  onAction: (action: GameAction) => boolean | void;
  onExplainCard: (card: NinjaCard) => void;
  onReturnHome: () => void;
}

function nameOf(players: PublicPlayerView[], id: string): string {
  return players.find((p) => p.id === id)?.name ?? id;
}

function YourTurnPill({ label = 'Your Turn' }: { label?: string }) {
  return (
    <div className="mb-1 flex justify-center">
      <span
        data-testid="your-turn-badge"
        className="inline-flex items-center gap-1.5 rounded-full border border-gold-bright/80 bg-gold-seal px-2.5 py-0.5 text-[0.65rem] font-extrabold uppercase tracking-widest text-night-deep shadow-[0_2px_0_var(--color-gold-deep),0_4px_14px_rgba(200,162,86,0.35)]"
      >
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-night-deep" />
        {label}
      </span>
    </div>
  );
}

/**
 * Measures its own available W x H on EVERY screen size and computes the optimal 5:7 card width
 * and arrangement (1-row OR 2+1 for 3 cards) so offered cards use maximum space with ZERO scrolling.
 */
function SmartCardStage({
  cardCount,
  gapPx = 8,
  allowTwoPlusOne = false,
  alignTop = false,
  extraHeightReservePx = 0,
  minCardWidthPx = 76,
  maxCardWidthPx,
  testId,
  children,
}: {
  cardCount: number;
  gapPx?: number;
  allowTwoPlusOne?: boolean;
  alignTop?: boolean;
  extraHeightReservePx?: number;
  minCardWidthPx?: number;
  maxCardWidthPx?: number;
  testId?: string;
  children: (layout: { cardWidthPx: number; useTwoPlusOne: boolean }) => ReactNode;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [box, setBox] = useState<{ w: number; h: number }>(() => {
    if (typeof window === 'undefined') return { w: 320, h: 240 };
    const isDesktop = window.innerWidth >= 1024;
    return {
      w: isDesktop ? Math.min(480, window.innerWidth - 520) : Math.max(240, window.innerWidth - 36),
      h: Math.max(150, window.innerHeight - 300),
    };
  });

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w > 0 && h > 0) {
        setBox((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
      }
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const n = Math.max(1, cardCount);
  const availW = Math.max(180, box.w - 4);
  const availH = Math.max(100, box.h - 10 - extraHeightReservePx);

  // 1-row candidate
  const oneRowW = Math.floor(
    Math.min((availW - gapPx * (n - 1)) / n, (availH * 5) / 7),
  );

  // Optional 2 + 1 candidate for 3 cards (gives ~170px cards on tall phones!)
  let useTwoPlusOne = false;
  let chosenW = oneRowW;
  if (allowTwoPlusOne && n === 3) {
    const twoPlusOneW = Math.floor(
      Math.min((availW - gapPx) / 2, ((availH - gapPx) / 2) * (5 / 7)),
    );
    if (twoPlusOneW > oneRowW + 8) {
      useTwoPlusOne = true;
      chosenW = twoPlusOneW;
    }
  }

  const cap = maxCardWidthPx ?? (n === 1 ? 260 : n === 2 ? 210 : 195);
  const clampedW = Math.max(
    Math.min(minCardWidthPx, Math.floor((availH * 5) / 7)),
    Math.min(chosenW, cap),
  );

  return (
    <div
      ref={containerRef}
      data-testid={testId}
      data-layout-mode={useTwoPlusOne ? '2+1' : 'row'}
      className={`relative flex min-h-0 w-full flex-1 justify-center overflow-hidden ${
        alignTop ? 'items-start pt-1' : 'items-center'
      }`}
    >
      {children({ cardWidthPx: Math.max(72, clampedW), useTwoPlusOne })}
    </div>
  );
}

const NIGHT_PHASE_STEPS: ReadonlyArray<{ phase: GamePhase; label: string; stepNum: number }> = [
  { phase: 'NIGHT_SPY', label: 'Spy', stepNum: 1 },
  { phase: 'NIGHT_MYSTIC', label: 'Mystic', stepNum: 2 },
  { phase: 'NIGHT_TRICKSTER', label: 'Trickster', stepNum: 3 },
  { phase: 'NIGHT_BLIND_ASSASSIN', label: 'Assassin', stepNum: 4 },
  { phase: 'NIGHT_SHINOBI', label: 'Shinobi', stepNum: 5 },
];

function getNightPhaseIndex(phase: GamePhase): number {
  return NIGHT_PHASE_STEPS.findIndex((s) => s.phase === phase);
}

function getCardNightStep(category: NinjaCard['category']): number | null {
  switch (category) {
    case 'SPY':
      return 1;
    case 'MYSTIC':
      return 2;
    case 'TRICKSTER':
      return 3;
    case 'BLIND_ASSASSIN':
      return 4;
    case 'SHINOBI':
      return 5;
    default:
      return null;
  }
}

function NightPhaseTracker({ currentPhase }: { currentPhase: GamePhase }) {
  const curIdx = getNightPhaseIndex(currentPhase);
  if (curIdx < 0) return null;
  return (
    <div
      data-testid="night-phase-tracker"
      className="relative flex flex-wrap items-center justify-center gap-1 text-[10px]"
    >
      {NIGHT_PHASE_STEPS.map((step, idx) => {
        const isDone = idx < curIdx;
        const isCurrent = idx === curIdx;
        return (
          <span
            key={step.phase}
            className={`rounded-md border px-1.5 py-0.5 font-semibold leading-none transition ${
              isCurrent
                ? 'border-gold-bright bg-gold-seal/20 font-bold text-gold-bright'
                : isDone
                  ? 'border-night-rim/30 bg-night-deep/40 text-moon-dim/55 line-through'
                  : 'border-night-rim/45 bg-night-deep/60 text-moon-muted'
            }`}
          >
            {step.label}
          </span>
        );
      })}
    </div>
  );
}

function buildPublicDisplayCard(
  cardKind: NinjaCardKind,
  actor?: PublicPlayerView,
): NinjaCard {
  const played = actor?.playedCards.find((c) => c.kind === cardKind);
  if (played) return played;
  const guide = getCardGuide(cardKind);
  return {
    id: `public-${cardKind}`,
    kind: cardKind,
    category: guide.category,
    name: guide.name,
    initiative: null,
    description: guide.printedText,
  };
}

function formatDawnHeadline(
  roundNumber: number,
  summary: RoundSummary | null | undefined,
): string {
  if (!summary) return `Round ${roundNumber} Dawn`;
  if (summary.winningHouse === 'LOTUS') {
    return `House Lotus wins round ${roundNumber}`;
  }
  if (summary.winningHouse === 'CRANE') {
    return `House Crane wins round ${roundNumber}`;
  }
  if (summary.mastermindPlayerId) {
    return `Ronin Mastermind — no House wins round ${roundNumber}`;
  }
  return `Total tie in round ${roundNumber}`;
}

function houseTileAccent(house: HouseCard | null): {
  ringClass: string;
  textClass: string;
} {
  if (!house) {
    return { ringClass: 'ring-1 ring-night-rim/60', textClass: 'text-moon-dim' };
  }
  if (house.house === 'LOTUS') {
    return { ringClass: 'ring-2 ring-sky-400', textClass: 'text-sky-200' };
  }
  if (house.house === 'CRANE') {
    return { ringClass: 'ring-2 ring-rose-400', textClass: 'text-rose-200' };
  }
  return { ringClass: 'ring-2 ring-purple-400', textClass: 'text-purple-200' };
}

/**
 * Shared Dawn Recap view (used both in the Dawn center panel and the reopened "Last night" modal):
 * - Brush headline ("House Lotus wins round 2")
 * - Full House reveal tile grid (4 cols on phone, 1 row on laptop) with light washi discs,
 *   House-coloured rings & labels, "out" on dead players, and gold borders on Honor winners
 * - Recap rows prioritizing EVERY death of the night (including self-kills & reactions),
 *   private intel, and honor awards
 */
export function DawnRecapBody({
  roundNumber,
  players,
  summary,
  events,
  isPhone,
  secondsLeft = null,
  onDismiss,
}: {
  roundNumber: number;
  players: PublicPlayerView[];
  summary: RoundSummary | null;
  events: PublicLogEntry[];
  isPhone: boolean;
  secondsLeft?: number | null;
  onDismiss?: () => void;
}) {
  const awardedSet = new Set(summary?.awardedPlayerIds ?? []);
  const playerNames = useMemo(() => players.map((p) => p.name), [players]);
  const headline = formatDawnHeadline(roundNumber, summary);

  // Guarantee EVERY death line is included first, followed by private intel & honor/other events
  const deathEvents = events.filter((e) => isKillLog(e));
  const otherEvents = events.filter((e) => !isKillLog(e));
  const orderedEvents = [...deathEvents, ...otherEvents];
  const maxRows = isPhone ? Math.max(deathEvents.length, 4) : Math.max(deathEvents.length, 6);
  const shownEvents = orderedEvents.slice(0, maxRows);
  const hiddenCount = orderedEvents.length - shownEvents.length;

  return (
    <div
      data-testid="last-night-recap-card"
      className="paper-panel paper-deckled flex h-full max-h-full min-h-0 flex-col justify-between gap-2 overflow-hidden rounded-2xl border-2 border-gold-seal/70 p-3 text-left backdrop-blur-md md:p-3.5"
    >
      <div className="relative flex shrink-0 items-center justify-between gap-2 border-b border-night-rim/50 pb-1.5">
        <div className="min-w-0">
          <p className="text-[0.62rem] font-bold uppercase tracking-[0.2em] text-gold-bright">
            Dawn · House Reveal
          </p>
          <h2
            data-testid="dawn-headline"
            className="font-brush text-lg leading-tight text-moon-cream sm:text-xl"
          >
            <BrushSafeText text={headline} plainWords={playerNames} />
          </h2>
        </div>
        {secondsLeft !== null && (
          <span className="shrink-0 font-mono text-xs font-semibold text-moon-dim">
            {secondsLeft}s
          </span>
        )}
      </div>

      {/* House Reveal Grid: 4 columns on phone, single horizontal row on laptop */}
      <div
        data-testid="dawn-house-reveal-grid"
        className="relative grid shrink-0 grid-cols-4 gap-1 md:flex md:flex-nowrap md:justify-center md:gap-1.5"
      >
        {players.map((p) => {
          const revealed = summary?.revealedHouses[p.id] ?? p.revealedHouse ?? null;
          const gotHonor = awardedSet.has(p.id);
          const accent = houseTileAccent(revealed);
          return (
            <div
              key={p.id}
              data-testid={`dawn-tile-${p.seat}`}
              data-awarded={gotHonor ? 'true' : 'false'}
              className={`flex min-w-0 flex-col items-center gap-0.5 rounded-xl border px-1 py-1 text-center md:flex-1 md:max-w-[96px] md:px-1.5 md:py-1.5 ${
                gotHonor
                  ? 'border-gold-bright bg-gold-seal/15 ring-1 ring-gold-seal/80'
                  : 'border-night-rim/50 bg-night-deep/60'
              }`}
            >
              <StandeeFigure
                standeeIndex={p.avatarStandee ? p.avatarStandee - 1 : p.seat}
                alive={p.alive}
                sizeClass={
                  players.length > 7
                    ? 'h-7 w-7 md:h-8 md:w-8'
                    : 'h-8 w-8 md:h-10 md:w-10'
                }
                shape="circle"
                ringClass={accent.ringClass}
                showDeadCross
              />
              <span
                className={`w-full truncate font-sans text-[11px] font-bold leading-tight ${
                  !p.alive ? 'text-moon-muted line-through' : 'text-moon-cream'
                }`}
              >
                {p.name}
              </span>
              {revealed ? (
                <span className={`text-[10px] font-bold leading-none ${accent.textClass}`}>
                  {formatHouse(revealed)}
                </span>
              ) : (
                <span className="text-[10px] font-semibold leading-none text-moon-dim">
                  {!p.alive ? 'out' : 'Hidden'}
                </span>
              )}
              {!p.alive && revealed && (
                <span className="text-[9px] font-bold leading-none text-rose-300">
                  out
                </span>
              )}
            </div>
          );
        })}
      </div>

      {/* Recap rows: every death of the night, private intel, reactions & honor */}
      <ol
        data-testid="dawn-recap-events"
        className="relative flex min-h-0 flex-1 flex-col justify-start gap-1 overflow-hidden text-[11.5px] md:text-xs"
      >
        {shownEvents.length === 0 ? (
          <li className="rounded-lg border border-night-rim/40 bg-night-deep/55 px-2.5 py-1.5 text-center text-moon-muted">
            A quiet night — no deaths or revelations.
          </li>
        ) : (
          shownEvents.map((entry) => {
            const tone = classifyLogTone(entry);
            const toneClass =
              tone === 'KILL'
                ? 'border-l-[3px] border-l-seal-crimson border-seal-crimson/45 bg-seal-crimson/15 text-rose-100'
                : tone === 'HONOR'
                  ? 'border-l-[3px] border-l-gold-seal border-gold-seal/45 bg-gold-seal/15 text-amber-100'
                  : entry.isPrivate
                    ? 'border-l-[3px] border-l-gold-bright border-gold-seal/55 bg-night-slate/92 text-moon-cream'
                    : 'border-l-[3px] border-l-night-rim border-night-rim/40 bg-night-deep/60 text-moon-cream';
            return (
              <li
                key={entry.id}
                className={`rounded-lg border px-2 py-1 leading-snug ${toneClass}`}
              >
                {entry.isPrivate && (
                  <span className="mr-1.5 inline-block rounded border border-gold-seal/65 bg-gold-seal/20 px-1 py-0.5 align-middle text-[0.55rem] font-extrabold uppercase tracking-wider text-gold-bright">
                    Private
                  </span>
                )}
                <span>{formatCompactLog(entry)}</span>
              </li>
            );
          })
        )}
        {hiddenCount > 0 && (
          <li className="text-center text-[0.65rem] text-moon-dim">
            +{hiddenCount} more in Full Log
          </li>
        )}
      </ol>

      {onDismiss && (
        <div
          data-testid="prompt-action-footer"
          className="relative flex shrink-0 items-center justify-center border-t border-night-rim/35 pt-1.5"
        >
          <button
            type="button"
            data-testid="dismiss-recap-btn"
            onClick={onDismiss}
            className="btn-seal min-h-[44px] px-7 py-2 text-sm"
          >
            Got it
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Fixed-height reserved rules panel beneath offered cards.
 * Never changes height when hovering/selecting a card, so cards NEVER jump or get covered.
 * Includes a 44×44px clear ("X") button whenever a card is actively selected.
 */
function SelectedCardInfo({
  card,
  hasSelection = false,
  onClearSelection,
  emptyHint = 'Select a card to read it',
}: {
  card: NinjaCard | null;
  hasSelection?: boolean;
  onClearSelection?: () => void;
  emptyHint?: string;
}) {
  if (!card) {
    return (
      <div
        data-testid="selected-card-info"
        data-has-selection="false"
        data-preview-card=""
        className="relative mx-auto flex h-[64px] w-full shrink-0 items-center justify-center rounded-lg border border-night-rim/45 bg-night-deep/65 px-3 text-center text-[0.72rem] leading-snug text-moon-muted lg:h-[56px]"
      >
        {emptyHint}
      </div>
    );
  }
  const style = CATEGORY_STYLES[card.category];
  return (
    <div
      data-testid="selected-card-info"
      data-has-selection={hasSelection ? 'true' : 'false'}
      data-preview-card={card.kind}
      className={`paper-sheet relative mx-auto flex h-[64px] w-full shrink-0 items-center justify-between gap-1 overflow-hidden rounded-lg border bg-night-deep/88 pl-2.5 pr-1 text-left lg:h-[56px] ${
        hasSelection ? 'border-gold-seal/75' : 'border-night-rim/65'
      }`}
    >
      <div className="min-w-0 flex-1 py-0.5 pr-1">
        <div className="flex flex-wrap items-center gap-1.5 text-[0.72rem] font-bold leading-tight text-gold-bright">
          <CategoryIcon category={card.category} className="h-3.5 w-3.5 shrink-0" />
          <span>{card.name}</span>
          {card.initiative !== null && (
            <span className="font-sans text-[0.66rem] text-moon-cream">
              #{card.initiative}
            </span>
          )}
          <span className="text-[0.6rem] font-semibold uppercase tracking-wide text-moon-dim">
            · {style.label}
          </span>
        </div>
        <p className="mt-0.5 line-clamp-2 text-[0.7rem] leading-snug text-moon-cream">
          {card.description}
        </p>
      </div>
      {hasSelection && onClearSelection && (
        <button
          type="button"
          data-testid="clear-card-selection-btn"
          aria-label="Clear selected card"
          onClick={onClearSelection}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-sm font-extrabold text-moon-muted transition hover:bg-night-slate/80 hover:text-moon-cream active:scale-95"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-full border border-night-rim/70 bg-night-deep/80">
            ✕
          </span>
        </button>
      )}
    </div>
  );
}

/**
 * Compact card context banner shown at the top of target-picking prompts
 * so players always see what card they are choosing a target for.
 */
function PlayedCardContextStrip({ cardKind }: { cardKind: NinjaCardKind }) {
  const guide = getCardGuide(cardKind);
  const style = CATEGORY_STYLES[guide.category];
  const artBase = getCardArtBase(cardKind);

  return (
    <div
      data-testid="target-card-context"
      className="mx-auto flex w-full max-w-md shrink-0 items-center gap-2 rounded-xl border border-night-rim/55 bg-night-deep/70 px-2.5 py-1.5 text-left"
    >
      <div
        className={`relative h-10 w-7 shrink-0 overflow-hidden rounded border ${style.border}`}
      >
        <img
          src={`${artBase}-320.webp`}
          alt=""
          className="h-full w-full scale-[1.15] origin-top-left object-cover object-top"
        />
      </div>
      <div className="min-w-0 flex-1 leading-tight">
        <div className="flex items-center gap-1.5 text-xs font-bold text-gold-bright">
          <CategoryIcon category={guide.category} className="h-3 w-3 shrink-0" />
          <span>{guide.name}</span>
        </div>
        <p className="mt-0.5 text-[0.68rem] leading-snug text-moon-cream">
          {guide.summary}
        </p>
      </div>
    </div>
  );
}

/**
 * Compact target grid for phones and tablets (< 1024px):
 * - 3 columns below 420px, 4 columns at 420px+
 * - At least 48px tall chips, full-width >=13px bold name (never truncated for <=14 chars)
 * - Self-target shown as "You" with a warning highlight (never "Healer*")
 */
function CompactTargetGrid({
  players,
  validTargetIds,
  selectedIds,
  selfId,
  showTokenCount = false,
  isLethal = false,
  onSelectTarget,
}: {
  players: PublicPlayerView[];
  validTargetIds: readonly string[];
  selectedIds: readonly string[];
  selfId: string | null;
  showTokenCount?: boolean;
  isLethal?: boolean;
  onSelectTarget: (targetId: string) => void;
}) {
  const validSet = new Set(validTargetIds);
  const selectedSet = new Set(selectedIds);
  const orderedValid = players.filter((p) => validSet.has(p.id));

  return (
    <div
      data-testid="focus-target-grid"
      className="grid w-full grid-cols-3 gap-1.5 min-[420px]:grid-cols-4"
    >
      {orderedValid.map((p) => {
        const isSel = selectedSet.has(p.id);
        const isSelf = p.id === selfId;
        const displayName = isSelf ? 'You' : p.name;
        return (
          <button
            key={p.id}
            type="button"
            data-testid={`target-chip-${p.seat}`}
            data-selected={isSel ? 'true' : 'false'}
            data-self-target={isSelf ? 'true' : 'false'}
            onClick={() => onSelectTarget(p.id)}
            className={`flex min-h-[48px] min-w-0 items-center gap-1.5 rounded-xl border px-1.5 py-1.5 text-left transition ${
              isSel
                ? 'border-gold-bright bg-night-mist/95 text-moon-cream ring-2 ring-gold-seal'
                : isSelf
                  ? 'border-amber-400/85 bg-seal-crimson/25 text-amber-100 hover:border-amber-300'
                  : 'border-night-rim/65 bg-night-slate/90 text-moon-cream hover:border-gold-seal/70'
            }`}
          >
            <StandeeFigure
              standeeIndex={p.avatarStandee ? p.avatarStandee - 1 : p.seat}
              alive={p.alive}
              sizeClass="h-7 w-7"
              shape="circle"
              ringClass={isSel ? 'ring-1 ring-gold-bright' : ''}
            />
            <div className="flex min-w-0 flex-1 flex-col justify-between">
              <div
                data-testid={`target-chip-name-${p.seat}`}
                className="w-full break-words text-[13px] font-bold leading-[1.12]"
              >
                {displayName}
              </div>
              <div className="mt-0.5 flex items-center justify-between gap-1 text-[10px]">
                <div className="flex items-center gap-1">
                  <span
                    aria-hidden="true"
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                      !p.alive
                        ? 'bg-seal-crimson'
                        : p.connected
                          ? 'bg-emerald-400'
                          : 'bg-moon-dim/55'
                    }`}
                  />
                  <span className="font-mono text-moon-dim">#{p.seat + 1}</span>
                </div>
                {isSelf && (
                  <span className="rounded bg-amber-500/30 px-1 py-px text-[9px] font-extrabold uppercase text-amber-200">
                    {isLethal ? 'Self!' : 'Self'}
                  </span>
                )}
                {showTokenCount && !isSelf && (
                  <span className="font-bold text-gold-bright">{p.tokenCount}t</span>
                )}
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
}

function getTargetActionMeta(
  cardKind: NinjaCardKind,
  targetName: string | null,
): { label: string; buttonClass: string } {
  if (!targetName) {
    return {
      label: 'Select a Player',
      buttonClass: 'btn-tab min-h-[44px] px-5 py-2 text-sm opacity-75',
    };
  }
  switch (cardKind) {
    case 'BLIND_ASSASSIN':
    case 'JUDGE':
      return {
        label: `Kill ${targetName}`,
        buttonClass: 'btn-seal-crimson min-h-[44px] px-6 py-2 text-sm',
      };
    case 'SPY':
    case 'TROUBLEMAKER':
      return {
        label: `Look at ${targetName}'s House`,
        buttonClass: 'btn-seal min-h-[44px] px-5 py-2 text-sm',
      };
    case 'MYSTIC':
      return {
        label: `Inspect ${targetName}`,
        buttonClass: 'btn-seal min-h-[44px] px-5 py-2 text-sm',
      };
    case 'SHINOBI':
      return {
        label: `Scout ${targetName}'s House`,
        buttonClass: 'btn-seal min-h-[44px] px-5 py-2 text-sm',
      };
    default:
      return {
        label: `Confirm ${targetName}`,
        buttonClass: 'btn-seal min-h-[44px] px-5 py-2 text-sm',
      };
  }
}

export function CenterPrompt({
  view,
  playerId,
  secondsLeft,
  isMyTurn,
  connected = true,
  actionPending = false,
  selectedTargets,
  showNightRecap = false,
  nightRecapEvents = [],
  onDismissNightRecap,
  activePeekResult = null,
  onDismissPeekResult,
  activeKillMoment = null,
  onDismissKillMoment,
  onToggleTarget,
  onAction,
  onExplainCard,
  onReturnHome,
}: CenterPromptProps) {
  const isPhone = useMediaQuery('(max-width: 767px)');
  const isLaptopPlus = useMediaQuery('(min-width: 1024px)');
  const playerNames = useMemo(
    () => view.players.map((p) => p.name),
    [view.players],
  );
  const [houseCovered, setHouseCovered] = useState(false);
  const [hoveredCardId, setHoveredCardId] = useState<string | null>(null);
  const [selectedDraftCardId, setSelectedDraftCardId] = useState<string | null>(null);
  const [keptDraftCard, setKeptDraftCard] = useState<{
    roundNumber: number;
    pickNumber: 1 | 2;
    card: NinjaCard;
  } | null>(null);
  const [selectedDeclareCardId, setSelectedDeclareCardId] = useState<string | null>(null);
  const [selectedReactCardId, setSelectedReactCardId] = useState<string | null>(null);
  const [smMyIdx, setSmMyIdx] = useState(0);
  const [smTheirIdx, setSmTheirIdx] = useState(0);
  const [thiefTokenIdx, setThiefTokenIdx] = useState(0);
  const [gdSelectedCardId, setGdSelectedCardId] = useState<string | null>(null);
  const [submittedStepId, setSubmittedStepId] = useState<string | null>(null);
  const submittedStepIdRef = useRef<string | null>(null);

  const prompt = view.prompt;
  const self = view.self;
  const stepId = view.stepId;

  // Reset per-step selections cleanly; pre-select when exactly 1 playable card exists in DECLARE_PHASE
  useEffect(() => {
    setHoveredCardId(null);
    setSelectedDraftCardId(null);
    setSelectedReactCardId(null);
    setSmMyIdx(0);
    setSmTheirIdx(0);
    setThiefTokenIdx(0);
    setGdSelectedCardId(null);
    submittedStepIdRef.current = null;
    setSubmittedStepId(null);

    if (
      prompt?.kind === 'DECLARE_PHASE' &&
      prompt.canAct &&
      !prompt.alreadyDeclared &&
      prompt.matchingCardIds.length === 1
    ) {
      setSelectedDeclareCardId(prompt.matchingCardIds[0]!);
    } else {
      setSelectedDeclareCardId(null);
    }
  }, [view.stepId, prompt?.kind]);

  // If the server rejected a non-stale action and cleared actionPending, unlock local guard too
  useEffect(() => {
    if (!actionPending && submittedStepIdRef.current !== null) {
      submittedStepIdRef.current = null;
      setSubmittedStepId(null);
    }
  }, [actionPending]);

  const isLocked = !connected || actionPending || submittedStepId === stepId;
  const activeCat = phaseToCategory(view.phase);

  const turnFrameClass = isMyTurn
    ? 'ring-2 ring-gold-seal/75 shadow-[0_0_26px_rgba(200,162,86,0.22)]'
    : '';

  const dispatchAction = (
    action: GameAction,
    sfx?: 'card-play' | 'card-deal' | 'house-flip',
  ) => {
    if (isLocked || submittedStepIdRef.current === stepId) return;
    const sent = onAction(action);
    if (sent === false) return;
    submittedStepIdRef.current = stepId;
    setSubmittedStepId(stepId);
    if (sfx) soundManager.play(sfx);
  };

  const renderPeekResultCard = (peek: PlayerKnowledgeEntry) => {
    let title = 'Private Intel';
    let line = '';
    let houseCard: HouseCard | null = null;
    let extraNinjaCard: NinjaCard | null = null;
    let secondHouse: { name: string; card: HouseCard } | null = null;
    let firstLabel = '';

    if (peek.kind === 'SPY_PEEK') {
      title = 'Spy Result';
      houseCard = peek.houseCard;
      firstLabel = nameOf(view.players, peek.targetId);
      line = `${firstLabel} is ${formatHouseWords(peek.houseCard)}.`;
    } else if (peek.kind === 'MYSTIC_PEEK') {
      title = 'Mystic Result';
      houseCard = peek.houseCard;
      extraNinjaCard = peek.ninjaCard;
      firstLabel = nameOf(view.players, peek.targetId);
      line = `${firstLabel} is ${formatHouseWords(peek.houseCard)}${
        peek.ninjaCard ? ` and holds ${formatCardLabel(peek.ninjaCard)}` : ''
      }.`;
    } else if (peek.kind === 'SPIRIT_MERCHANT_HOUSE') {
      title = 'Spirit Merchant';
      houseCard = peek.houseCard;
      firstLabel = nameOf(view.players, peek.targetId);
      line = `${firstLabel} is ${formatHouseWords(peek.houseCard)}.`;
    } else if (peek.kind === 'SPIRIT_MERCHANT_TOKEN') {
      title = 'Spirit Merchant';
      firstLabel = nameOf(view.players, peek.targetId);
      line = `${firstLabel}'s token #${peek.tokenIndex + 1} is worth ${peek.tokenValue} Honor.`;
    } else if (peek.kind === 'TROUBLEMAKER_PEEK') {
      title = 'Troublemaker';
      houseCard = peek.houseCard;
      firstLabel = nameOf(view.players, peek.targetId);
      line = `${firstLabel} is ${formatHouseWords(peek.houseCard)}${
        peek.revealed ? ' (exposed publicly)' : ' (kept hidden)'
      }.`;
    } else if (peek.kind === 'SHINOBI_PEEK') {
      title = 'Shinobi Scout';
      houseCard = peek.houseCard;
      firstLabel = nameOf(view.players, peek.targetId);
      line = `${firstLabel} is ${formatHouseWords(peek.houseCard)}.`;
    } else if (peek.kind === 'SHAPESHIFTER_RESULT') {
      title = 'Shapeshifter';
      houseCard = peek.houseA;
      firstLabel = nameOf(view.players, peek.targetAId);
      const secondName = nameOf(view.players, peek.targetBId);
      secondHouse = { name: secondName, card: peek.houseB };
      line = `${firstLabel} (${formatHouse(peek.houseA)}) & ${secondName} (${formatHouse(peek.houseB)}) — ${
        peek.swapped ? 'swapped!' : 'kept as-is.'
      }`;
    } else if (peek.kind === 'GRAVE_DIGGER_PICK') {
      title = 'Grave Digger';
      extraNinjaCard = peek.pickedCard;
      line = `Recovered ${formatCardLabel(peek.pickedCard)} (${
        peek.playedImmediately ? 'played immediately' : 'added to hand'
      }).`;
    }

    const cardCount = (houseCard ? 1 : 0) + (extraNinjaCard ? 1 : 0) + (secondHouse ? 1 : 0);

    // On laptop (>= 1024px) a single-card peek uses a spacious side-by-side card + text layout
    // so the revealed House / Ninja card displays large (~195-215px wide) even on 720px-tall screens!
    if (cardCount === 1) {
      return (
        <div
          data-testid="peek-result-card"
          data-moment-id={peek.id}
          className={`paper-panel paper-deckled flex h-full max-h-full min-h-0 overflow-hidden rounded-2xl border-2 border-gold-seal/80 shadow-[0_0_32px_rgba(200,162,86,0.3)] backdrop-blur-md ${
            isLaptopPlus
              ? 'flex-row items-center gap-5 p-4 text-left'
              : 'flex-col gap-2 p-3 text-center'
          }`}
        >
          {!isLaptopPlus && (
            <div className="relative shrink-0">
              <span className="inline-flex items-center gap-1 rounded-full border border-gold-seal/70 bg-gold-seal/20 px-2.5 py-0.5 text-[0.65rem] font-extrabold uppercase tracking-widest text-gold-bright">
                Private Result
              </span>
              <h2 className="font-brush mt-0.5 text-xl text-moon-cream">
                <BrushSafeText text={title} />
              </h2>
            </div>
          )}

          <div
            className={`relative flex min-h-0 flex-col items-center justify-center ${
              isLaptopPlus ? 'h-full w-[46%] flex-none' : 'w-full flex-1'
            }`}
          >
            <SmartCardStage
              cardCount={1}
              maxCardWidthPx={215}
              minCardWidthPx={140}
            >
              {({ cardWidthPx }) => (
                <div className="flex items-center justify-center">
                  {houseCard && (
                    <HouseCardFrame card={houseCard} customWidthPx={cardWidthPx} />
                  )}
                  {extraNinjaCard && (
                    <NinjaCardFrame
                      card={extraNinjaCard}
                      customWidthPx={cardWidthPx}
                      onExplain={onExplainCard}
                    />
                  )}
                </div>
              )}
            </SmartCardStage>
          </div>

          <div
            className={`relative flex flex-col ${
              isLaptopPlus ? 'flex-1 items-start gap-3' : 'shrink-0 items-center gap-2'
            }`}
          >
            {isLaptopPlus && (
              <div>
                <span className="inline-flex items-center gap-1 rounded-full border border-gold-seal/70 bg-gold-seal/20 px-2.5 py-0.5 text-[0.65rem] font-extrabold uppercase tracking-widest text-gold-bright">
                  Private Result
                </span>
                <h2 className="font-brush mt-1 text-2xl text-moon-cream">
                  <BrushSafeText text={title} />
                </h2>
              </div>
            )}

            <p className="w-full rounded-lg border border-gold-seal/45 bg-night-deep/75 px-3 py-2 text-sm font-semibold text-moon-cream">
              {line}
            </p>

            <button
              type="button"
              data-testid="dismiss-peek-btn"
              onClick={onDismissPeekResult}
              className="btn-seal min-h-[44px] px-7 py-2 text-sm"
            >
              Got it
            </button>
          </div>
        </div>
      );
    }

    return (
      <div
        data-testid="peek-result-card"
        data-moment-id={peek.id}
        className="paper-panel paper-deckled flex h-full max-h-full min-h-0 flex-col gap-2 overflow-hidden rounded-2xl border-2 border-gold-seal/80 p-3 text-center shadow-[0_0_32px_rgba(200,162,86,0.3)] backdrop-blur-md"
      >
        <div className="relative shrink-0">
          <span className="inline-flex items-center gap-1 rounded-full border border-gold-seal/70 bg-gold-seal/20 px-2.5 py-0.5 text-[0.65rem] font-extrabold uppercase tracking-widest text-gold-bright">
            Private Result
          </span>
          <h2 className="font-brush mt-0.5 text-xl text-moon-cream">
            <BrushSafeText text={title} />
          </h2>
        </div>

        {cardCount > 0 ? (
          <SmartCardStage
            cardCount={cardCount}
            gapPx={12}
            maxCardWidthPx={160}
            minCardWidthPx={105}
          >
            {({ cardWidthPx }) => (
              <div className="flex items-center justify-center gap-3">
                {houseCard && (
                  <div className="flex flex-col items-center gap-1">
                    {secondHouse && (
                      <span className="text-xs font-bold text-moon-cream">
                        {firstLabel}
                      </span>
                    )}
                    <HouseCardFrame card={houseCard} customWidthPx={cardWidthPx} />
                  </div>
                )}
                {secondHouse && (
                  <div className="flex flex-col items-center gap-1">
                    <span className="text-xs font-bold text-moon-cream">
                      {secondHouse.name}
                    </span>
                    <HouseCardFrame card={secondHouse.card} customWidthPx={cardWidthPx} />
                  </div>
                )}
                {extraNinjaCard && (
                  <NinjaCardFrame
                    card={extraNinjaCard}
                    customWidthPx={cardWidthPx}
                    onExplain={onExplainCard}
                  />
                )}
              </div>
            )}
          </SmartCardStage>
        ) : (
          <div className="relative flex flex-1 items-center justify-center">
            <div className="flex h-20 w-20 items-center justify-center rounded-full border-2 border-gold-seal bg-gold-seal/15">
              <ShurikenTokenIcon className="h-10 w-10" />
            </div>
          </div>
        )}

        <p className="relative shrink-0 rounded-lg border border-gold-seal/45 bg-night-deep/75 px-3 py-2 text-sm font-semibold text-moon-cream">
          {line}
        </p>

        <div className="relative flex shrink-0 justify-center pt-0.5">
          <button
            type="button"
            data-testid="dismiss-peek-btn"
            onClick={onDismissPeekResult}
            className="btn-seal min-h-[44px] px-7 py-2 text-sm"
          >
            Got it
          </button>
        </div>
      </div>
    );
  };

  const renderKillMomentCard = (kill: KillMomentNotice) => (
    <button
      type="button"
      data-testid="kill-moment-card"
      data-moment-id={kill.id}
      onClick={onDismissKillMoment}
      className="paper-panel paper-deckled flex w-full flex-col items-center justify-center gap-2 overflow-hidden rounded-2xl border-2 border-seal-crimson bg-night-indigo/95 p-4 text-center shadow-[0_0_36px_rgba(158,56,66,0.5)] backdrop-blur-md"
    >
      <span className="rounded-full border border-seal-crimson/80 bg-seal-crimson/30 px-3 py-0.5 text-[0.65rem] font-extrabold uppercase tracking-widest text-rose-100">
        Elimination
      </span>
      <h2 className="font-brush text-xl text-moon-cream">
        <BrushSafeText text={kill.text} plainWords={playerNames} />
      </h2>
      <span className="text-[0.65rem] text-moon-dim">Tap to dismiss</span>
    </button>
  );

  const renderContent = () => {
    // ONUW-style Peek Result card (shown right after your peek resolves, until "Got it" or next turn)
    if (activePeekResult && !isMyTurn && view.phase !== 'GAME_OVER') {
      return renderPeekResultCard(activePeekResult);
    }

    // Brief crimson Kill Moment card (2 seconds or tap to close, never blocks a turn)
    if (activeKillMoment && !isMyTurn && view.phase !== 'GAME_OVER') {
      return renderKillMomentCard(activeKillMoment);
    }

    // GAME OVER STANDINGS
    if (view.phase === 'GAME_OVER') {
      const standings = view.finalStandings ?? [];
      const visibleRows = isPhone ? standings.slice(0, 7) : standings;
      return (
        <div className="paper-panel paper-deckled flex h-full max-h-full min-h-0 flex-col justify-between gap-2 overflow-hidden rounded-2xl border-2 border-gold-seal/65 p-3 backdrop-blur-md md:h-auto md:p-3.5">
          <div className="relative shrink-0 text-center">
            <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-widest text-gold-bright">
              <ShurikenTokenIcon className="h-4 w-4" />
              Match Complete
            </p>
            <h2 className="font-brush mt-0.5 text-2xl text-moon-cream">
              Final Standings
            </h2>
            <p className="mt-0.5 text-xs text-moon-muted">
              Winner{view.winnerIds.length > 1 ? 's' : ''}:{' '}
              <span className="font-bold text-gold-bright">
                {view.winnerIds.map((id) => nameOf(view.players, id)).join(' & ')}
              </span>
            </p>
          </div>

          <ol className="relative flex min-h-0 flex-1 flex-col justify-center gap-1 overflow-hidden">
            {visibleRows.map((row) => (
              <li
                key={row.playerId}
                className={`flex items-center justify-between rounded-xl border px-3 py-1 ${
                  row.place === 1
                    ? 'border-gold-seal/75 bg-night-mist/75'
                    : 'border-night-rim/45 bg-night-deep/55'
                }`}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-black ${
                      row.place === 1
                        ? 'bg-gold-seal text-night-deep'
                        : 'bg-night-slate text-moon-cream'
                    }`}
                  >
                    #{row.place}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-xs font-bold text-moon-cream sm:text-sm">
                      {row.name}
                    </div>
                  </div>
                </div>
                <div className="inline-flex shrink-0 items-center gap-1 text-sm font-black text-gold-bright">
                  <ShurikenTokenIcon className="h-3.5 w-3.5" />
                  {row.score} pts
                </div>
              </li>
            ))}
          </ol>

          <div
            data-testid="prompt-action-footer"
            className="relative flex shrink-0 flex-wrap items-center justify-center gap-2 border-t border-night-rim/35 pt-2"
          >
            {playerId !== null && view.hostId === playerId ? (
              <button
                type="button"
                data-testid="prompt-primary-btn"
                disabled={isLocked}
                onClick={() =>
                  dispatchAction(
                    { type: 'REMATCH', playerId, stepId },
                    'card-deal',
                  )
                }
                className="btn-seal min-h-[44px] px-5 py-2 text-xs"
              >
                Play Again
              </button>
            ) : (
              <span className="text-[0.72rem] text-moon-muted">
                Waiting for host…
              </span>
            )}
            <button
              type="button"
              data-testid={playerId === view.hostId ? 'return-home-btn' : 'prompt-primary-btn'}
              onClick={onReturnHome}
              className="btn-tab min-h-[44px] px-4 py-2 text-xs"
            >
              Back to Home
            </button>
          </div>
        </div>
      );
    }

    // HOUSE REVEAL & SCORING — Unified Dawn Recap with House Reveal Grid + EVERY Death (zero noise, zero phone scroll!)
    if (view.phase === 'HOUSE_REVEAL' || view.phase === 'SCORING') {
      if (showNightRecap) {
        return (
          <DawnRecapBody
            roundNumber={view.roundNumber}
            players={view.players}
            summary={view.lastRoundSummary}
            events={nightRecapEvents}
            isPhone={isPhone}
            secondsLeft={secondsLeft}
            onDismiss={onDismissNightRecap}
          />
        );
      }

      const summary = view.lastRoundSummary;
      return (
        <div className="paper-panel paper-deckled flex h-full max-h-full min-h-0 flex-col justify-center gap-2.5 overflow-hidden rounded-2xl border-2 border-gold-seal/65 p-3.5 text-center backdrop-blur-md md:h-auto">
          <p className="relative inline-flex items-center justify-center gap-1.5 text-[0.7rem] font-bold uppercase tracking-widest text-gold-bright">
            <CategoryIcon category="REVEAL" className="h-3.5 w-3.5" />
            Round {view.roundNumber} ·{' '}
            {view.phase === 'HOUSE_REVEAL' ? 'Dawn House Reveal' : 'Honor Scoring'}
          </p>
          {summary && (
            <>
              <h2 className="font-brush relative text-2xl text-moon-cream">
                <BrushSafeText
                  text={
                    summary.winningHouse
                      ? `House ${summary.winningHouse === 'LOTUS' ? 'Lotus' : 'Crane'} Wins!`
                      : summary.mastermindPlayerId
                        ? 'Ronin Mastermind — No House Wins!'
                        : 'Total Tie!'
                  }
                  plainWords={playerNames}
                />
              </h2>
              <div className="paper-sheet relative rounded-xl border border-night-rim/55 p-2 text-xs text-moon-cream">
                <span className="mr-1 inline-flex items-center gap-1 font-semibold text-gold-bright">
                  <ShurikenTokenIcon className="h-3.5 w-3.5" />
                  Honor Awarded:
                </span>
                {summary.awardedPlayerIds.length > 0
                  ? summary.awardedPlayerIds
                      .map((id) => nameOf(view.players, id))
                      .join(', ')
                  : 'None'}
              </div>
            </>
          )}
          {secondsLeft !== null && (
            <p className="relative text-[0.7rem] text-moon-dim">
              Continuing in {secondsLeft}s…
            </p>
          )}
        </div>
      );
    }

    if (!prompt) return null;

    // HOUSE VIEW — Large House card (>= 200px wide on laptop & tablet, 60% width on phones), side-by-side on wide laptops so a 200x280px card fits effortlessly even at 720px tall
    if (prompt.kind === 'HOUSE_VIEW') {
      const phoneHouseTarget =
        typeof window !== 'undefined' ? Math.round(window.innerWidth * 0.62) : 220;
      const sideBySide = isLaptopPlus && Boolean(self);

      return (
        <div
          className={`paper-panel paper-deckled flex h-full max-h-full min-h-0 overflow-hidden rounded-2xl border backdrop-blur-md ${turnFrameClass} ${
            sideBySide
              ? 'flex-row items-center gap-5 p-4 text-left'
              : 'flex-col gap-2 p-2.5 text-center md:p-3'
          }`}
        >
          {!sideBySide && (
            <div className="relative shrink-0">
              {isMyTurn && <YourTurnPill label="Inspect & Confirm" />}
              <h2 className="font-brush text-lg text-moon-cream sm:text-xl">
                Inspect Your House Card
              </h2>
            </div>
          )}

          {self ? (
            <div
              className={`relative flex min-h-0 flex-col items-center justify-center ${
                sideBySide ? 'h-full w-[46%] flex-none' : 'w-full flex-1'
              }`}
            >
              <SmartCardStage
                cardCount={1}
                alignTop={!sideBySide}
                minCardWidthPx={isPhone ? 140 : 195}
                maxCardWidthPx={isPhone ? phoneHouseTarget : isLaptopPlus ? 230 : 270}
              >
                {({ cardWidthPx }) => (
                  <HouseCardFrame
                    card={self.seenHouseCard}
                    covered={houseCovered}
                    coveredLabel="Tap to reveal"
                    customWidthPx={cardWidthPx}
                    onClick={() => {
                      soundManager.play('house-flip');
                      setHouseCovered((c) => !c);
                    }}
                  />
                )}
              </SmartCardStage>
            </div>
          ) : (
            <div className="relative flex flex-1 items-center justify-center">
              <p className="text-xs text-moon-muted">
                Spectating · Players are viewing their secret House cards.
              </p>
            </div>
          )}

          {self && (
            <div
              className={`relative flex flex-col ${
                sideBySide ? 'flex-1 items-start gap-3' : 'shrink-0 items-center gap-2'
              }`}
            >
              {sideBySide && (
                <div>
                  {isMyTurn && (
                    <div className="mb-1.5 flex justify-start">
                      <span
                        data-testid="your-turn-badge"
                        className="inline-flex items-center gap-1.5 rounded-full border border-gold-bright/80 bg-gold-seal px-2.5 py-0.5 text-[0.65rem] font-extrabold uppercase tracking-widest text-night-deep shadow-[0_2px_0_var(--color-gold-deep),0_4px_14px_rgba(200,162,86,0.35)]"
                      >
                        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-night-deep" />
                        Inspect &amp; Confirm
                      </span>
                    </div>
                  )}
                  <h2 className="font-brush text-2xl leading-tight text-moon-cream">
                    Inspect Your House Card
                  </h2>
                  <p className="mt-1 text-xs leading-snug text-moon-muted">
                    Tap the card to cover or reveal it. Confirm when ready for the Ninja Draft.
                  </p>
                </div>
              )}

              <div
                data-testid="prompt-action-footer"
                className={`relative flex w-full shrink-0 flex-wrap items-center gap-2 ${
                  sideBySide
                    ? 'justify-start'
                    : 'justify-center border-t border-night-rim/35 pt-2'
                }`}
              >
                <button
                  type="button"
                  data-testid="prompt-primary-btn"
                  disabled={prompt.ready || isLocked}
                  onClick={() =>
                    dispatchAction(
                      {
                        type: 'READY_HOUSE_VIEW',
                        playerId: playerId!,
                        stepId,
                      },
                      'card-play',
                    )
                  }
                  className="btn-seal min-h-[44px] px-6 py-2 text-sm"
                >
                  {prompt.ready
                    ? 'Ready · Waiting for others…'
                    : isLocked
                      ? 'Confirming…'
                      : 'Ready for Draft'}
                </button>
              </div>
            </div>
          )}
        </div>
      );
    }

    // NINJA DRAFT — Smart 1-row OR 2+1 card sizing, fixed-height text panel, worded numbers in brush title
    if (prompt.kind === 'DRAFT_PICK') {
      const pack = self?.draftPack ?? [];
      const selectedCard =
        pack.find((c) => c.id === selectedDraftCardId) ?? null;
      const hoveredCard =
        pack.find((c) => c.id === hoveredCardId) ?? null;
      const previewCard = hoveredCard ?? selectedCard;

      const handleDraftCardTap = (card: NinjaCard) => {
        if (isLocked) return;
        if (selectedDraftCardId === card.id) {
          setKeptDraftCard({
            roundNumber: view.roundNumber,
            pickNumber: prompt.pickNumber,
            card,
          });
          dispatchAction(
            {
              type: 'DRAFT_PICK',
              playerId: playerId!,
              cardId: card.id,
              stepId,
            },
            'card-deal',
          );
        } else {
          setSelectedDraftCardId(card.id);
        }
      };

      return (
        <div
          className={`paper-panel paper-deckled flex h-full max-h-full min-h-0 flex-col gap-1.5 overflow-hidden rounded-2xl border p-2.5 text-center backdrop-blur-md md:gap-2 md:p-3 ${turnFrameClass}`}
        >
          <div className="relative shrink-0">
            {isMyTurn && (
              <YourTurnPill label={`Draft Pick ${prompt.pickNumber}/2`} />
            )}
            <h2 className="font-brush text-base text-moon-cream sm:text-lg">
              {prompt.alreadyPicked
                ? 'Card locked in — waiting for others…'
                : prompt.pickNumber === 1
                  ? 'Keep one Ninja card, pass two left'
                  : 'Keep one more card (discard the last)'}
            </h2>
          </div>

          {prompt.alreadyPicked ? (
            (() => {
              const lastKept =
                (keptDraftCard &&
                keptDraftCard.roundNumber === view.roundNumber &&
                keptDraftCard.pickNumber === prompt.pickNumber
                  ? keptDraftCard.card
                  : null) ??
                (self && self.hand.length > 0
                  ? self.hand[self.hand.length - 1]!
                  : null);
              const stillPickingNames = (
                view.submissionProgress?.waitingOnPlayerIds ?? []
              )
                .filter((id) => id !== playerId)
                .map((id) => nameOf(view.players, id));

              return (
                <div
                  data-testid="draft-locked-waiting"
                  className={`relative flex min-h-0 flex-1 items-center justify-center gap-4 px-2 ${
                    isLaptopPlus ? 'flex-row text-left' : 'flex-col text-center'
                  }`}
                >
                  {lastKept && (
                    <NinjaCardFrame
                      card={lastKept}
                      customWidthPx={isLaptopPlus ? 150 : 112}
                      enableHoverZoom
                      onClick={() => onExplainCard(lastKept)}
                      onExplain={onExplainCard}
                    />
                  )}
                  <div className="flex max-w-xs flex-col gap-2">
                    {lastKept && (
                      <p className="text-sm font-semibold leading-snug text-moon-cream">
                        You kept{' '}
                        <span className="text-gold-bright">
                          {formatCardLabel(lastKept)}
                        </span>
                        .{' '}
                        {prompt.pickNumber === 1
                          ? 'Your second pick comes next.'
                          : 'Your cards are set.'}
                      </p>
                    )}
                    {stillPickingNames.length > 0 && (
                      <p className="rounded-lg border border-gold-seal/45 bg-night-deep/70 px-3 py-1.5 text-xs text-moon-muted">
                        Still picking:{' '}
                        <span className="font-bold text-gold-bright">
                          {stillPickingNames.join(', ')}
                        </span>
                      </p>
                    )}
                  </div>
                </div>
              );
            })()
          ) : (
            self &&
            pack.length > 0 && (
              <>
                <SmartCardStage
                  cardCount={pack.length}
                  gapPx={pack.length >= 3 ? 8 : 12}
                  allowTwoPlusOne={isPhone}
                  alignTop={!isLaptopPlus}
                  maxCardWidthPx={isPhone ? 185 : isLaptopPlus ? 200 : 215}
                  testId="draft-card-row"
                >
                {({ cardWidthPx, useTwoPlusOne }) =>
                  useTwoPlusOne ? (
                    <div className="flex flex-col items-center justify-center gap-2">
                      <div className="flex items-center justify-center gap-2">
                        {pack.slice(0, 2).map((card) => (
                          <NinjaCardFrame
                            key={card.id}
                            card={card}
                            customWidthPx={cardWidthPx}
                            selected={selectedDraftCardId === card.id}
                            disabled={isLocked}
                            onClick={() => handleDraftCardTap(card)}
                            onExplain={onExplainCard}
                            onPreviewStart={() => setHoveredCardId(card.id)}
                            onPreviewEnd={() =>
                              setHoveredCardId((cur) => (cur === card.id ? null : cur))
                            }
                          />
                        ))}
                      </div>
                      {pack[2] && (
                        <NinjaCardFrame
                          key={pack[2].id}
                          card={pack[2]}
                          customWidthPx={cardWidthPx}
                          selected={selectedDraftCardId === pack[2].id}
                          disabled={isLocked}
                          onClick={() => handleDraftCardTap(pack[2]!)}
                          onExplain={onExplainCard}
                          onPreviewStart={() => setHoveredCardId(pack[2]!.id)}
                          onPreviewEnd={() =>
                            setHoveredCardId((cur) => (cur === pack[2]!.id ? null : cur))
                          }
                        />
                      )}
                    </div>
                  ) : (
                    <div className="flex flex-nowrap items-center justify-center gap-2">
                      {pack.map((card) => (
                        <NinjaCardFrame
                          key={card.id}
                          card={card}
                          customWidthPx={cardWidthPx}
                          selected={selectedDraftCardId === card.id}
                          disabled={isLocked}
                          enableHoverZoom
                          onClick={() => handleDraftCardTap(card)}
                          onExplain={onExplainCard}
                          onPreviewStart={() => setHoveredCardId(card.id)}
                          onPreviewEnd={() =>
                            setHoveredCardId((cur) => (cur === card.id ? null : cur))
                          }
                        />
                      ))}
                    </div>
                  )
                }
              </SmartCardStage>

              <SelectedCardInfo
                card={previewCard}
                hasSelection={selectedCard !== null}
                onClearSelection={() => {
                  setSelectedDraftCardId(null);
                  setHoveredCardId(null);
                }}
                emptyHint={
                  self.hand.length > 0 && isPhone
                    ? `First keep: ${self.hand[0]!.name} · Select a card to read it`
                    : 'Select a card to read it'
                }
              />

              <div
                data-testid="prompt-action-footer"
                className="relative flex shrink-0 flex-wrap items-center justify-center gap-2 border-t border-night-rim/35 pt-1.5"
              >
                <button
                  type="button"
                  data-testid="prompt-primary-btn"
                  disabled={!selectedCard || isLocked}
                  onClick={() => {
                    if (!selectedCard) return;
                    setKeptDraftCard({
                      roundNumber: view.roundNumber,
                      pickNumber: prompt.pickNumber,
                      card: selectedCard,
                    });
                    dispatchAction(
                      {
                        type: 'DRAFT_PICK',
                        playerId: playerId!,
                        cardId: selectedCard.id,
                        stepId,
                      },
                      'card-deal',
                    );
                  }}
                  className={
                    selectedCard
                      ? 'btn-seal min-h-[44px] px-6 py-2 text-sm'
                      : 'btn-tab min-h-[44px] px-5 py-2 text-sm opacity-75'
                  }
                >
                  {selectedCard ? `Keep ${selectedCard.name}` : 'Select a Card'}
                </button>
              </div>
            </>
            )
          )}
        </div>
      );
    }

    // FIXED PHASE BEATS — short compact banner across center panel (never triggers layout jump)
    if (prompt.kind === 'PHASE_BEAT') {
      const style = activeCat ? CATEGORY_STYLES[activeCat] : null;
      return (
        <div
          data-testid="phase-beat-banner"
          className={`paper-panel paper-deckled flex items-center justify-between gap-2 overflow-hidden rounded-2xl border-2 px-4 py-2.5 text-left backdrop-blur-md ${
            style ? style.border : 'border-gold-seal/65'
          }`}
        >
          <div className="flex min-w-0 items-center gap-2">
            {activeCat && (
              <CategoryIcon category={activeCat} className="h-5 w-5 shrink-0 text-gold-bright" />
            )}
            <div className="min-w-0">
              <p className="text-[0.62rem] font-bold uppercase tracking-[0.18em] text-gold-bright">
                {prompt.beat === 'ANNOUNCE' ? 'Phase Begins' : 'Phase Complete'}
              </p>
              <h2 className="font-brush truncate text-lg leading-tight text-moon-cream sm:text-xl">
                <BrushSafeText text={phaseTitle(view.phase)} />
              </h2>
            </div>
          </div>
          {secondsLeft !== null && (
            <span className="shrink-0 font-mono text-xs font-bold text-moon-dim">
              {secondsLeft}s
            </span>
          )}
        </div>
      );
    }

    // NIGHT DECLARE — single badge, auto-preselects when 1 playable card, dimmed hand when 0 matching cards
    if (prompt.kind === 'DECLARE_PHASE') {
      const matchingSet = new Set(prompt.matchingCardIds);
      const matchingCards = (self?.hand ?? []).filter((c) => matchingSet.has(c.id));
      const allHandCards = self?.hand ?? [];
      const style = activeCat ? CATEGORY_STYLES[activeCat] : null;
      const selectedCard =
        matchingCards.find((c) => c.id === selectedDeclareCardId) ?? null;
      const hoveredCard =
        matchingCards.find((c) => c.id === hoveredCardId) ?? null;
      const previewCard = hoveredCard ?? selectedCard;

      const handleDeclareCardTap = (card: NinjaCard) => {
        if (isLocked) return;
        if (selectedDeclareCardId === card.id) {
          dispatchAction(
            {
              type: 'DECLARE_PHASE_CARDS',
              playerId: playerId!,
              cardIds: [card.id],
              stepId,
            },
            'card-play',
          );
        } else {
          setSelectedDeclareCardId(card.id);
        }
      };

      return (
        <div
          className={`paper-panel paper-deckled flex h-full max-h-full min-h-0 flex-col gap-1.5 overflow-hidden rounded-2xl border-2 p-2.5 text-center backdrop-blur-md md:p-3 ${
            style ? style.border : 'border-night-rim'
          } ${turnFrameClass}`}
        >
          <div className="relative shrink-0">
            {isMyTurn && (
              <YourTurnPill label={`${shortPhaseTitle(view.phase)} · Play or Pass`} />
            )}
            <h2 className="font-brush text-base text-moon-cream sm:text-lg">
              {!prompt.canAct
                ? 'Waiting for living players to declare…'
                : prompt.alreadyDeclared
                  ? 'Locked in — waiting for others…'
                  : matchingCards.length > 0
                    ? 'Play a card or Pass?'
                    : `You have no ${shortPhaseTitle(view.phase)} card, so pass`}
            </h2>
          </div>

          {prompt.canAct && !prompt.alreadyDeclared && (
            <>
              {matchingCards.length > 0 ? (
                <>
                  <SmartCardStage
                    cardCount={matchingCards.length}
                    gapPx={10}
                    maxCardWidthPx={isPhone ? 185 : 160}
                    testId="declare-card-row"
                  >
                    {({ cardWidthPx }) => (
                      <div className="flex flex-nowrap items-center justify-center gap-2.5">
                        {matchingCards.map((card) => (
                          <NinjaCardFrame
                            key={card.id}
                            card={card}
                            customWidthPx={cardWidthPx}
                            selected={selectedDeclareCardId === card.id}
                            disabled={isLocked}
                            enableHoverZoom
                            onClick={() => handleDeclareCardTap(card)}
                            onExplain={onExplainCard}
                            onPreviewStart={() => setHoveredCardId(card.id)}
                            onPreviewEnd={() =>
                              setHoveredCardId((cur) => (cur === card.id ? null : cur))
                            }
                          />
                        ))}
                      </div>
                    )}
                  </SmartCardStage>

                  <SelectedCardInfo
                    card={previewCard}
                    hasSelection={selectedCard !== null}
                    onClearSelection={() => {
                      setSelectedDeclareCardId(null);
                      setHoveredCardId(null);
                    }}
                  />
                </>
              ) : (
                /* No matching card: show dimmed hand cards so the panel never feels like an empty box */
                <div className="relative flex min-h-0 flex-1 flex-col items-center justify-center gap-2 overflow-hidden">
                  {allHandCards.length > 0 ? (
                    <SmartCardStage
                      cardCount={allHandCards.length}
                      gapPx={10}
                      maxCardWidthPx={isPhone ? 155 : 140}
                      testId="dimmed-hand-row"
                    >
                      {({ cardWidthPx }) => (
                        <div className="flex flex-nowrap items-center justify-center gap-2.5 opacity-45">
                          {allHandCards.map((card) => (
                            <NinjaCardFrame
                              key={card.id}
                              card={card}
                              customWidthPx={cardWidthPx}
                              onClick={() => onExplainCard(card)}
                              onExplain={onExplainCard}
                            />
                          ))}
                        </div>
                      )}
                    </SmartCardStage>
                  ) : (
                    <p className="text-xs text-moon-muted">
                      Tap Pass to keep timing hidden from the table.
                    </p>
                  )}
                </div>
              )}

              <div
                data-testid="prompt-action-footer"
                className="relative flex shrink-0 flex-wrap items-center justify-center gap-2 border-t border-night-rim/35 pt-1.5"
              >
                {selectedCard && (
                  <button
                    type="button"
                    data-testid="prompt-confirm-card-btn"
                    disabled={isLocked}
                    onClick={() =>
                      dispatchAction(
                        {
                          type: 'DECLARE_PHASE_CARDS',
                          playerId: playerId!,
                          cardIds: [selectedCard.id],
                          stepId,
                        },
                        'card-play',
                      )
                    }
                    className="btn-seal min-h-[44px] px-5 py-2 text-sm"
                  >
                    Play {selectedCard.name}
                  </button>
                )}
                {matchingCards.length >= 2 && (
                  <button
                    type="button"
                    disabled={isLocked}
                    onClick={() =>
                      dispatchAction(
                        {
                          type: 'DECLARE_PHASE_CARDS',
                          playerId: playerId!,
                          cardIds: matchingCards.map((c) => c.id),
                          stepId,
                        },
                        'card-play',
                      )
                    }
                    className="btn-tab btn-tab-gold min-h-[44px] px-3.5 py-2 text-xs"
                  >
                    Play Both ({matchingCards.length})
                  </button>
                )}
                <button
                  type="button"
                  data-testid="prompt-primary-btn"
                  disabled={isLocked}
                  onClick={() =>
                    dispatchAction(
                      {
                        type: 'DECLARE_PHASE_CARDS',
                        playerId: playerId!,
                        cardIds: [],
                        stepId,
                      },
                      'card-deal',
                    )
                  }
                  className={
                    matchingCards.length === 0
                      ? 'btn-seal min-h-[44px] w-full px-5 py-2 text-sm'
                      : 'btn-tab min-h-[44px] px-5 py-2 text-sm'
                  }
                >
                  Pass
                </button>
              </div>
            </>
          )}
        </div>
      );
    }

    // WAITING FOR ACTION WITH NAMED TARGETS — Phase tracker + face-up played card + clear action line + private upcoming card hint
    if (prompt.kind === 'WAITING_FOR_ACTION') {
      const actor = view.players.find((p) => p.id === prompt.actorId);
      const actorName = actor?.name ?? prompt.actorId;
      const targetNames = prompt.targetIds.map((id) => nameOf(view.players, id));
      const style = activeCat ? CATEGORY_STYLES[activeCat] : null;
      const publicCard = buildPublicDisplayCard(prompt.cardKind, actor);
      const cardLabel = formatCardLabel(publicCard);
      const curPhaseIdx = getNightPhaseIndex(view.phase);
      const nextOwnCard =
        self &&
        (view.players.find((p) => p.id === self.id)?.alive ?? false) &&
        curPhaseIdx >= 0
          ? self.hand.find((c) => {
              const step = getCardNightStep(c.category);
              return step !== null && step - 1 > curPhaseIdx;
            }) ?? null
          : null;
      const nextOwnStep = nextOwnCard ? getCardNightStep(nextOwnCard.category) : null;

      return (
        <div
          data-testid="waiting-action-panel"
          className={`paper-panel paper-deckled flex flex-col gap-2 overflow-hidden rounded-2xl border p-3 text-left backdrop-blur-md md:p-4 ${
            style ? style.border : 'border-night-rim'
          }`}
        >
          <NightPhaseTracker currentPhase={view.phase} />

          <div className="relative flex items-center gap-3">
            <NinjaCardFrame
              card={publicCard}
              customWidthPx={74}
              onClick={() => onExplainCard(publicCard)}
              onExplain={onExplainCard}
            />
            <div className="min-w-0 flex-1 space-y-1">
              <p className="inline-flex items-center gap-1 text-[0.62rem] font-bold uppercase tracking-widest text-moon-muted">
                {activeCat && <CategoryIcon category={activeCat} className="h-3 w-3" />}
                {shortPhaseTitle(view.phase)} · Resolving
              </p>
              <h2 className="font-brush text-lg leading-tight text-moon-cream md:text-xl">
                <BrushSafeText
                  text={`Waiting for ${actorName}`}
                  plainWords={playerNames}
                />
              </h2>
              <p className="text-xs leading-snug text-moon-muted">
                <span className="font-bold text-moon-cream">{actorName}</span>{' '}
                played{' '}
                <span className="font-bold text-gold-bright">{cardLabel}</span>
                {targetNames.length > 0 ? (
                  <>
                    {' '}
                    on{' '}
                    <span className="font-bold text-moon-cream underline decoration-seal-crimson/80 underline-offset-2">
                      {targetNames.join(' and ')}
                    </span>
                  </>
                ) : (
                  ' — choosing a target…'
                )}
              </p>
            </div>
          </div>

          {nextOwnCard && nextOwnStep !== null && (
            <p
              data-testid="upcoming-phase-hint"
              className="relative rounded-lg border border-gold-seal/40 bg-night-deep/65 px-2.5 py-1 text-center text-[11px] font-medium text-gold-bright"
            >
              Your {nextOwnCard.name} acts in phase {nextOwnStep}
            </p>
          )}
        </div>
      );
    }

    // WAITING FOR REACTION — Phase tracker + face-up attacking card + clear action line
    if (prompt.kind === 'WAITING_FOR_REACTION') {
      const attacker = view.players.find((p) => p.id === prompt.attackerId);
      const attackerName = attacker?.name ?? prompt.attackerId;
      const targetName = nameOf(view.players, prompt.targetId);
      const attackCardKind: NinjaCardKind =
        view.phase === 'NIGHT_SHINOBI' ? 'SHINOBI' : 'BLIND_ASSASSIN';
      const publicCard = buildPublicDisplayCard(attackCardKind, attacker);
      const curPhaseIdx = getNightPhaseIndex(view.phase);
      const nextOwnCard =
        self &&
        (view.players.find((p) => p.id === self.id)?.alive ?? false) &&
        curPhaseIdx >= 0
          ? self.hand.find((c) => {
              const step = getCardNightStep(c.category);
              return step !== null && step - 1 > curPhaseIdx;
            }) ?? null
          : null;
      const nextOwnStep = nextOwnCard ? getCardNightStep(nextOwnCard.category) : null;

      return (
        <div
          data-testid="waiting-action-panel"
          className="paper-panel paper-deckled flex flex-col gap-2 overflow-hidden rounded-2xl border-2 border-seal-crimson/80 p-3 text-left backdrop-blur-md md:p-4"
        >
          <NightPhaseTracker currentPhase={view.phase} />

          <div className="relative flex items-center gap-3">
            <NinjaCardFrame
              card={publicCard}
              customWidthPx={74}
              onClick={() => onExplainCard(publicCard)}
              onExplain={onExplainCard}
            />
            <div className="min-w-0 flex-1 space-y-1">
              <p className="inline-flex items-center gap-1 text-[0.62rem] font-bold uppercase tracking-widest text-rose-200">
                <CategoryIcon category="REACTION" className="h-3 w-3" />
                Reaction Window
              </p>
              <h2 className="font-brush text-lg leading-tight text-moon-cream md:text-xl">
                <BrushSafeText
                  text={`Waiting for ${targetName}`}
                  plainWords={playerNames}
                />
              </h2>
              <p className="text-xs leading-snug text-moon-muted">
                <span className="font-bold text-gold-bright">{attackerName}</span>{' '}
                attacked{' '}
                <span className="font-bold text-moon-cream">{targetName}</span>{' '}
                with {formatCardLabel(publicCard)}
              </p>
            </div>
          </div>

          {nextOwnCard && nextOwnStep !== null && (
            <p
              data-testid="upcoming-phase-hint"
              className="relative rounded-lg border border-gold-seal/40 bg-night-deep/65 px-2.5 py-1 text-center text-[11px] font-medium text-gold-bright"
            >
              Your {nextOwnCard.name} acts in phase {nextOwnStep}
            </p>
          )}
        </div>
      );
    }

    // REACT TO KILL — Smart card sizing, fixed-height text panel, never 1-tap confirm
    if (prompt.kind === 'REACT_TO_KILL') {
      const reactCards = (self?.hand ?? []).filter((c) =>
        prompt.playableReactionCardIds.includes(c.id),
      );
      const selectedCard =
        reactCards.find((c) => c.id === selectedReactCardId) ?? null;
      const hoveredCard =
        reactCards.find((c) => c.id === hoveredCardId) ?? null;
      const previewCard = hoveredCard ?? selectedCard;

      const handleReactCardTap = (card: NinjaCard) => {
        if (isLocked) return;
        if (selectedReactCardId === card.id) {
          dispatchAction(
            {
              type: 'REACT_TO_KILL',
              playerId: playerId!,
              cardId: card.id,
              stepId,
            },
            'card-play',
          );
        } else {
          setSelectedReactCardId(card.id);
        }
      };

      return (
        <div className="paper-panel paper-deckled flex h-full max-h-full min-h-0 flex-col gap-1.5 overflow-hidden rounded-2xl border-2 border-seal-crimson p-2.5 text-center shadow-[0_0_32px_rgba(158,56,66,0.38)] backdrop-blur-md md:p-3">
          <div className="relative shrink-0">
            <YourTurnPill label="Under Attack · React!" />
            <h2 className="font-brush text-base text-moon-cream sm:text-xl">
              <BrushSafeText
                text={`${nameOf(view.players, prompt.attackerId)} chose to KILL you!`}
                plainWords={playerNames}
              />
            </h2>
          </div>

          {reactCards.length > 0 ? (
            <>
              <SmartCardStage
                cardCount={reactCards.length}
                gapPx={10}
                maxCardWidthPx={isPhone ? 185 : 165}
                testId="react-card-row"
              >
                {({ cardWidthPx }) => (
                  <div className="flex flex-nowrap items-center justify-center gap-2.5">
                    {reactCards.map((card) => (
                      <NinjaCardFrame
                        key={card.id}
                        card={card}
                        customWidthPx={cardWidthPx}
                        selected={selectedReactCardId === card.id}
                        disabled={isLocked}
                        enableHoverZoom
                        onClick={() => handleReactCardTap(card)}
                        onExplain={onExplainCard}
                        onPreviewStart={() => setHoveredCardId(card.id)}
                        onPreviewEnd={() =>
                          setHoveredCardId((cur) => (cur === card.id ? null : cur))
                        }
                      />
                    ))}
                  </div>
                )}
              </SmartCardStage>

              <SelectedCardInfo
                card={previewCard}
                hasSelection={selectedCard !== null}
                onClearSelection={() => {
                  setSelectedReactCardId(null);
                  setHoveredCardId(null);
                }}
              />
            </>
          ) : (
            <div className="relative flex flex-1 items-center justify-center">
              <p className="paper-sheet rounded-lg border border-night-rim/50 px-3 py-2 text-xs text-moon-muted">
                You have no reaction card. Tap Accept Fate to resolve.
              </p>
            </div>
          )}

          <div
            data-testid="prompt-action-footer"
            className="relative flex shrink-0 flex-wrap items-center justify-center gap-2 border-t border-night-rim/35 pt-1.5"
          >
            {selectedCard && (
              <button
                type="button"
                data-testid="prompt-confirm-card-btn"
                disabled={isLocked}
                onClick={() =>
                  dispatchAction(
                    {
                      type: 'REACT_TO_KILL',
                      playerId: playerId!,
                      cardId: selectedCard.id,
                      stepId,
                    },
                    'card-play',
                  )
                }
                className="btn-seal min-h-[44px] px-5 py-2 text-sm"
              >
                React with {selectedCard.name}
              </button>
            )}
            <button
              type="button"
              data-testid="prompt-primary-btn"
              disabled={isLocked}
              onClick={() =>
                dispatchAction({
                  type: 'REACT_TO_KILL',
                  playerId: playerId!,
                  cardId: null,
                  stepId,
                })
              }
              className="btn-seal-crimson min-h-[44px] px-5 py-2 text-sm"
            >
              {reactCards.length > 0 ? 'Do Not React (Die)' : 'Accept Fate'}
            </button>
          </div>
        </div>
      );
    }

    // ACTOR: PICK SINGLE TARGET — card context strip, action-specific button, laptop picks via ring seats!
    if (prompt.kind === 'PICK_TARGET') {
      const style = activeCat ? CATEGORY_STYLES[activeCat] : null;
      const chosenId = selectedTargets[0] ?? null;
      const chosenPlayer = view.players.find((p) => p.id === chosenId) ?? null;
      const chosenLabel = chosenPlayer
        ? chosenPlayer.id === playerId
          ? 'yourself'
          : chosenPlayer.name
        : null;
      const isLethal =
        prompt.cardKind === 'BLIND_ASSASSIN' ||
        prompt.cardKind === 'JUDGE' ||
        prompt.cardKind === 'SHINOBI';
      const actionMeta = getTargetActionMeta(prompt.cardKind, chosenLabel);

      const handlePickChip = (tid: string) => {
        if (isLocked) return;
        if (chosenId === tid) {
          dispatchAction(
            {
              type: 'SELECT_TARGET',
              playerId: playerId!,
              targetId: tid,
              stepId,
            },
            'card-play',
          );
        } else {
          onToggleTarget(tid);
        }
      };

      return (
        <div
          className={`paper-panel paper-deckled flex h-full max-h-full min-h-0 flex-col gap-2 overflow-hidden rounded-2xl border-2 p-2.5 text-center backdrop-blur-md md:p-3 ${
            style ? style.border : 'border-gold-seal/70'
          } ${turnFrameClass}`}
        >
          <div className="relative shrink-0">
            <YourTurnPill label="Choose Target" />
            <h2 className="font-brush text-lg text-moon-cream">
              Choose a player
            </h2>
          </div>

          <PlayedCardContextStrip cardKind={prompt.cardKind} />

          {isLaptopPlus ? (
            <div className="relative flex min-h-0 flex-1 flex-col items-center justify-center gap-1.5 px-2">
              <p className="text-xs text-moon-muted">
                {chosenPlayer
                  ? `Selected: ${chosenPlayer.id === playerId ? 'You (Warning: self-target!)' : chosenPlayer.name}`
                  : 'Click a highlighted seat around the table to select a target.'}
              </p>
            </div>
          ) : (
            <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden">
              <CompactTargetGrid
                players={view.players}
                validTargetIds={prompt.validTargetIds}
                selectedIds={chosenId ? [chosenId] : []}
                selfId={playerId}
                isLethal={isLethal}
                onSelectTarget={handlePickChip}
              />
            </div>
          )}

          <div
            data-testid="prompt-action-footer"
            className="relative flex shrink-0 flex-wrap items-center justify-center gap-2 border-t border-night-rim/35 pt-2"
          >
            <button
              type="button"
              data-testid="prompt-primary-btn"
              disabled={!chosenPlayer || isLocked}
              onClick={() => {
                if (!chosenPlayer) return;
                dispatchAction(
                  {
                    type: 'SELECT_TARGET',
                    playerId: playerId!,
                    targetId: chosenPlayer.id,
                    stepId,
                  },
                  'card-play',
                );
              }}
              className={actionMeta.buttonClass}
            >
              {actionMeta.label}
            </button>
          </div>
        </div>
      );
    }

    // ACTOR: SHAPESHIFTER PICK TWO TARGETS — card context, worded title, laptop picks via ring seats!
    if (prompt.kind === 'PICK_TWO_TARGETS') {
      const nameA = selectedTargets[0]
        ? selectedTargets[0] === playerId
          ? 'You'
          : nameOf(view.players, selectedTargets[0])
        : null;
      const nameB = selectedTargets[1]
        ? selectedTargets[1] === playerId
          ? 'You'
          : nameOf(view.players, selectedTargets[1])
        : null;

      return (
        <div
          className={`paper-panel paper-deckled flex h-full max-h-full min-h-0 flex-col gap-2 overflow-hidden rounded-2xl border-2 border-rose-400/70 p-2.5 text-center backdrop-blur-md md:p-3 ${turnFrameClass}`}
        >
          <div className="relative shrink-0">
            <YourTurnPill label={`Pick Two (${selectedTargets.length}/2)`} />
            <h2 className="font-brush text-lg text-moon-cream">
              Select two distinct players
            </h2>
          </div>

          <PlayedCardContextStrip cardKind="SHAPESHIFTER" />

          {isLaptopPlus ? (
            <div className="relative flex min-h-0 flex-1 items-center justify-center px-2">
              <p className="text-xs text-moon-muted">
                {nameA && nameB
                  ? `Selected: ${nameA} and ${nameB}`
                  : nameA
                    ? `First target: ${nameA} — click one more seat around the table.`
                    : 'Click two highlighted seats around the table.'}
              </p>
            </div>
          ) : (
            <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden">
              <CompactTargetGrid
                players={view.players}
                validTargetIds={prompt.validTargetIds}
                selectedIds={selectedTargets}
                selfId={playerId}
                onSelectTarget={onToggleTarget}
              />
            </div>
          )}

          <div
            data-testid="prompt-action-footer"
            className="relative flex shrink-0 flex-wrap items-center justify-center gap-2 border-t border-night-rim/35 pt-2"
          >
            <button
              type="button"
              data-testid="prompt-primary-btn"
              disabled={selectedTargets.length !== 2 || isLocked}
              onClick={() =>
                dispatchAction(
                  {
                    type: 'SELECT_TWO_TARGETS',
                    playerId: playerId!,
                    targetAId: selectedTargets[0]!,
                    targetBId: selectedTargets[1]!,
                    stepId,
                  },
                  'house-flip',
                )
              }
              className="btn-seal min-h-[44px] px-5 py-2 text-sm"
            >
              {nameA && nameB ? `Look at ${nameA} & ${nameB}` : 'Select Two Players'}
            </button>
          </div>
        </div>
      );
    }

    // ACTOR: SHAPESHIFTER DECIDE SWAP
    if (prompt.kind === 'DECIDE_SWAP') {
      const nameA = nameOf(view.players, prompt.targetAId);
      const nameB = nameOf(view.players, prompt.targetBId);
      return (
        <div
          className={`paper-panel paper-deckled flex h-full max-h-full min-h-0 flex-col gap-2 overflow-hidden rounded-2xl border-2 border-rose-400/70 p-2.5 text-center backdrop-blur-md md:p-3 ${turnFrameClass}`}
        >
          <div className="relative shrink-0">
            <YourTurnPill label="Shapeshifter · Swap?" />
            <h2 className="font-brush text-lg text-moon-cream">
              Swap these two Houses?
            </h2>
          </div>

          <SmartCardStage
            cardCount={2}
            gapPx={16}
            extraHeightReservePx={24}
            maxCardWidthPx={160}
          >
            {({ cardWidthPx }) => (
              <div className="flex items-center justify-center gap-4">
                <div className="flex flex-col items-center gap-1">
                  <span className="max-w-[130px] truncate text-xs font-bold text-moon-cream">
                    {nameA}
                  </span>
                  <HouseCardFrame card={prompt.houseA} customWidthPx={cardWidthPx} />
                </div>
                <div className="flex flex-col items-center gap-1">
                  <span className="max-w-[130px] truncate text-xs font-bold text-moon-cream">
                    {nameB}
                  </span>
                  <HouseCardFrame card={prompt.houseB} customWidthPx={cardWidthPx} />
                </div>
              </div>
            )}
          </SmartCardStage>

          <div
            data-testid="prompt-action-footer"
            className="relative flex shrink-0 flex-wrap items-center justify-center gap-2 border-t border-night-rim/35 pt-2"
          >
            <button
              type="button"
              data-testid="prompt-primary-btn"
              disabled={isLocked}
              onClick={() =>
                dispatchAction(
                  { type: 'SHAPESHIFTER_DECIDE', playerId: playerId!, swap: true, stepId },
                  'house-flip',
                )
              }
              className="btn-seal-crimson min-h-[44px] px-4 py-2 text-sm"
            >
              Swap {nameA} and {nameB}
            </button>
            <button
              type="button"
              disabled={isLocked}
              onClick={() =>
                dispatchAction(
                  { type: 'SHAPESHIFTER_DECIDE', playerId: playerId!, swap: false, stepId },
                  'card-deal',
                )
              }
              className="btn-tab min-h-[44px] px-4 py-2 text-sm"
            >
              Keep As-Is
            </button>
          </div>
        </div>
      );
    }

    // ACTOR: GRAVE DIGGER PICK — Smart sizing, fixed-height text panel, worded brush title
    if (prompt.kind === 'GRAVE_DIGGER_PICK') {
      const selectedCard =
        prompt.offeredCards.find((c) => c.id === gdSelectedCardId) ?? null;
      const hoveredCard =
        prompt.offeredCards.find((c) => c.id === hoveredCardId) ?? null;
      const previewCard = hoveredCard ?? selectedCard;
      const canPlayNow =
        selectedCard !== null &&
        prompt.immediatelyPlayableCardIds.includes(selectedCard.id);

      const handleGdCardTap = (card: NinjaCard) => {
        if (isLocked) return;
        if (gdSelectedCardId === card.id) {
          const playNow = prompt.immediatelyPlayableCardIds.includes(card.id);
          dispatchAction(
            {
              type: 'GRAVE_DIGGER_PICK',
              playerId: playerId!,
              cardId: card.id,
              playImmediately: playNow,
              stepId,
            },
            playNow ? 'card-play' : 'card-deal',
          );
        } else {
          setGdSelectedCardId(card.id);
        }
      };

      return (
        <div
          className={`paper-panel paper-deckled flex h-full max-h-full min-h-0 flex-col gap-1.5 overflow-hidden rounded-2xl border-2 border-rose-400/70 p-2.5 text-center backdrop-blur-md md:gap-2 md:p-3 ${turnFrameClass}`}
        >
          <div className="relative shrink-0">
            <YourTurnPill label="Grave Digger · Recover" />
            <h2 className="font-brush text-base text-moon-cream sm:text-lg">
              Pick one discarded card to play or keep
            </h2>
          </div>

          <SmartCardStage
            cardCount={prompt.offeredCards.length}
            gapPx={10}
            maxCardWidthPx={isPhone ? 185 : 160}
            testId="grave-digger-card-row"
          >
            {({ cardWidthPx }) => (
              <div className="flex flex-nowrap items-center justify-center gap-2.5">
                {prompt.offeredCards.map((card) => (
                  <NinjaCardFrame
                    key={card.id}
                    card={card}
                    customWidthPx={cardWidthPx}
                    selected={gdSelectedCardId === card.id}
                    disabled={isLocked}
                    enableHoverZoom
                    onClick={() => handleGdCardTap(card)}
                    onExplain={onExplainCard}
                    onPreviewStart={() => setHoveredCardId(card.id)}
                    onPreviewEnd={() =>
                      setHoveredCardId((cur) => (cur === card.id ? null : cur))
                    }
                  />
                ))}
              </div>
            )}
          </SmartCardStage>

          <SelectedCardInfo
            card={previewCard}
            hasSelection={selectedCard !== null}
            onClearSelection={() => {
              setGdSelectedCardId(null);
              setHoveredCardId(null);
            }}
          />

          <div
            data-testid="prompt-action-footer"
            className="relative flex shrink-0 flex-wrap items-center justify-center gap-2 border-t border-night-rim/35 pt-1.5"
          >
            {selectedCard ? (
              <>
                {canPlayNow && (
                  <button
                    type="button"
                    data-testid="prompt-primary-btn"
                    disabled={isLocked}
                    onClick={() =>
                      dispatchAction(
                        {
                          type: 'GRAVE_DIGGER_PICK',
                          playerId: playerId!,
                          cardId: selectedCard.id,
                          playImmediately: true,
                          stepId,
                        },
                        'card-play',
                      )
                    }
                    className="btn-seal min-h-[44px] px-4 py-2 text-sm"
                  >
                    Play {selectedCard.name}
                  </button>
                )}
                <button
                  type="button"
                  data-testid={canPlayNow ? 'prompt-keep-card-btn' : 'prompt-primary-btn'}
                  disabled={isLocked}
                  onClick={() =>
                    dispatchAction(
                      {
                        type: 'GRAVE_DIGGER_PICK',
                        playerId: playerId!,
                        cardId: selectedCard.id,
                        playImmediately: false,
                        stepId,
                      },
                      'card-deal',
                    )
                  }
                  className={
                    canPlayNow
                      ? 'btn-tab min-h-[44px] px-4 py-2 text-sm'
                      : 'btn-seal min-h-[44px] px-5 py-2 text-sm'
                  }
                >
                  Keep {selectedCard.name}
                </button>
              </>
            ) : (
              <button
                type="button"
                data-testid="prompt-primary-btn"
                disabled
                className="btn-tab min-h-[44px] px-5 py-2 text-sm opacity-75"
              >
                Select a Card
              </button>
            )}
          </div>
        </div>
      );
    }

    // ACTOR: TROUBLEMAKER DECIDE REVEAL
    if (prompt.kind === 'DECIDE_REVEAL') {
      const targetName = nameOf(view.players, prompt.targetId);
      return (
        <div
          className={`paper-panel paper-deckled flex h-full max-h-full min-h-0 flex-col gap-2 overflow-hidden rounded-2xl border-2 border-rose-400/70 p-2.5 text-center backdrop-blur-md md:p-3 ${turnFrameClass}`}
        >
          <div className="relative shrink-0">
            <YourTurnPill label="Troublemaker · Expose?" />
            <h2 className="font-brush text-lg text-moon-cream">
              <BrushSafeText text={`${targetName}'s House`} plainWords={playerNames} />
            </h2>
          </div>

          <SmartCardStage cardCount={1} maxCardWidthPx={210}>
            {({ cardWidthPx }) => (
              <HouseCardFrame card={prompt.houseCard} customWidthPx={cardWidthPx} />
            )}
          </SmartCardStage>

          <div
            data-testid="prompt-action-footer"
            className="relative flex shrink-0 flex-wrap items-center justify-center gap-2 border-t border-night-rim/35 pt-2"
          >
            <button
              type="button"
              data-testid="prompt-primary-btn"
              disabled={isLocked}
              onClick={() =>
                dispatchAction(
                  { type: 'TROUBLEMAKER_DECIDE', playerId: playerId!, reveal: true, stepId },
                  'house-flip',
                )
              }
              className="btn-seal-crimson min-h-[44px] px-4 py-2 text-sm"
            >
              Expose {targetName}
            </button>
            <button
              type="button"
              disabled={isLocked}
              onClick={() =>
                dispatchAction(
                  { type: 'TROUBLEMAKER_DECIDE', playerId: playerId!, reveal: false, stepId },
                  'card-deal',
                )
              }
              className="btn-tab min-h-[44px] px-4 py-2 text-sm"
            >
              Keep Hidden
            </button>
          </div>
        </div>
      );
    }

    // ACTOR: SPIRIT MERCHANT PEEK
    if (prompt.kind === 'SPIRIT_MERCHANT_PEEK') {
      const activeTargetId = selectedTargets[0] ?? prompt.validTargetIds[0] ?? null;
      const activeTarget = view.players.find((p) => p.id === activeTargetId);

      return (
        <div
          className={`paper-panel paper-deckled flex h-full max-h-full min-h-0 flex-col gap-2 overflow-hidden rounded-2xl border-2 border-rose-400/70 p-2.5 text-center backdrop-blur-md md:p-3 ${turnFrameClass}`}
        >
          <div className="relative shrink-0">
            <YourTurnPill label="Spirit Merchant · Inspect" />
            <h2 className="font-brush text-lg text-moon-cream">
              Pick a player to inspect
            </h2>
          </div>

          <PlayedCardContextStrip cardKind="SPIRIT_MERCHANT" />

          {isLaptopPlus ? (
            <div className="relative flex min-h-0 flex-1 items-center justify-center px-2">
              <p className="text-xs text-moon-muted">
                {activeTarget
                  ? `Inspecting: ${activeTarget.name} (click another seat to switch)`
                  : 'Click a highlighted seat around the table.'}
              </p>
            </div>
          ) : (
            <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden">
              <CompactTargetGrid
                players={view.players}
                validTargetIds={prompt.validTargetIds}
                selectedIds={activeTargetId ? [activeTargetId] : []}
                selfId={playerId}
                showTokenCount
                onSelectTarget={onToggleTarget}
              />
            </div>
          )}

          {activeTarget && (
            <div
              data-testid="prompt-action-footer"
              className="relative flex shrink-0 flex-wrap items-center justify-center gap-2 border-t border-night-rim/35 pt-2"
            >
              <button
                type="button"
                data-testid="prompt-primary-btn"
                disabled={isLocked}
                onClick={() =>
                  dispatchAction(
                    {
                      type: 'SPIRIT_MERCHANT_PEEK',
                      playerId: playerId!,
                      targetId: activeTarget.id,
                      peekType: 'HOUSE',
                      stepId,
                    },
                    'house-flip',
                  )
                }
                className="btn-seal min-h-[44px] px-4 py-2 text-xs"
              >
                Look at {activeTarget.name}&apos;s House
              </button>
              {Array.from({ length: activeTarget.tokenCount }, (_, idx) => (
                <button
                  key={idx}
                  type="button"
                  disabled={isLocked}
                  onClick={() =>
                    dispatchAction(
                      {
                        type: 'SPIRIT_MERCHANT_PEEK',
                        playerId: playerId!,
                        targetId: activeTarget.id,
                        peekType: 'TOKEN',
                        tokenIndex: idx,
                        stepId,
                      },
                      'card-deal',
                    )
                  }
                  className="btn-tab btn-tab-gold min-h-[44px] px-3 py-2 text-xs"
                >
                  Peek Token #{idx + 1}
                </button>
              ))}
            </div>
          )}
        </div>
      );
    }

    // ACTOR: SPIRIT MERCHANT SWAP
    if (prompt.kind === 'SPIRIT_MERCHANT_SWAP') {
      const myTokens = self?.tokens ?? [];
      const targetName = nameOf(view.players, prompt.targetId);
      const summaryLine = prompt.peekedHouse
        ? `${targetName} is ${formatHouseWords(prompt.peekedHouse)}`
        : `${targetName}'s Token #${(prompt.peekedTokenIndex ?? 0) + 1} = ${prompt.peekedTokenValue} Honor`;

      return (
        <div
          className={`paper-panel paper-deckled flex h-full max-h-full min-h-0 flex-col gap-2 overflow-hidden rounded-2xl border-2 border-rose-400/70 p-2.5 text-center backdrop-blur-md md:p-3 ${turnFrameClass}`}
        >
          <div className="relative shrink-0">
            <YourTurnPill label="Spirit Merchant · Swap?" />
            <h2 className="font-brush text-base text-moon-cream sm:text-lg">
              <BrushSafeText text={summaryLine} plainWords={playerNames} />
            </h2>
          </div>

          <div className="relative grid flex-1 content-center grid-cols-2 gap-2 text-xs">
            <div className="paper-sheet rounded-lg border border-night-rim/50 p-2">
              <div className="mb-1 text-[0.65rem] text-moon-dim">Your Token</div>
              <div className="flex flex-wrap justify-center gap-1">
                {myTokens.map((val, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setSmMyIdx(idx)}
                    className={
                      smMyIdx === idx
                        ? 'btn-seal px-2.5 py-1.5 text-xs'
                        : 'btn-tab px-2.5 py-1.5 text-xs'
                    }
                  >
                    {val} pts
                  </button>
                ))}
              </div>
            </div>
            <div className="paper-sheet rounded-lg border border-night-rim/50 p-2">
              <div className="mb-1 text-[0.65rem] text-moon-dim">Their Token</div>
              <div className="flex flex-wrap justify-center gap-1">
                {Array.from({ length: prompt.theirTokenCount }, (_, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setSmTheirIdx(idx)}
                    className={
                      smTheirIdx === idx
                        ? 'btn-seal px-2.5 py-1.5 text-xs'
                        : 'btn-tab px-2.5 py-1.5 text-xs'
                    }
                  >
                    #{idx + 1}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div
            data-testid="prompt-action-footer"
            className="relative flex shrink-0 flex-wrap items-center justify-center gap-2 border-t border-night-rim/35 pt-2"
          >
            <button
              type="button"
              data-testid="prompt-primary-btn"
              disabled={isLocked}
              onClick={() =>
                dispatchAction(
                  {
                    type: 'SPIRIT_MERCHANT_SWAP',
                    playerId: playerId!,
                    swap: true,
                    myTokenIndex: smMyIdx,
                    theirTokenIndex: smTheirIdx,
                    stepId,
                  },
                  'card-play',
                )
              }
              className="btn-seal min-h-[44px] px-4 py-2 text-sm"
            >
              Swap Tokens
            </button>
            <button
              type="button"
              disabled={isLocked}
              onClick={() =>
                dispatchAction({
                  type: 'SPIRIT_MERCHANT_SWAP',
                  playerId: playerId!,
                  swap: false,
                  stepId,
                })
              }
              className="btn-tab min-h-[44px] px-4 py-2 text-sm"
            >
              No Swap
            </button>
          </div>
        </div>
      );
    }

    // ACTOR: THIEF STEAL
    if (prompt.kind === 'THIEF_STEAL') {
      const chosenThiefId = selectedTargets[0] ?? null;
      const chosenThiefTarget =
        view.players.find((p) => p.id === chosenThiefId) ?? null;

      return (
        <div
          className={`paper-panel paper-deckled flex h-full max-h-full min-h-0 flex-col gap-2 overflow-hidden rounded-2xl border-2 border-rose-400/70 p-2.5 text-center backdrop-blur-md md:p-3 ${turnFrameClass}`}
        >
          <div className="relative shrink-0">
            <YourTurnPill label="Thief · Steal Honor" />
            <h2 className="font-brush text-lg text-moon-cream">
              Choose a player to steal from
            </h2>
          </div>

          <PlayedCardContextStrip cardKind="THIEF" />

          {isLaptopPlus ? (
            <div className="relative flex min-h-0 flex-1 items-center justify-center px-2">
              <p className="text-xs text-moon-muted">
                {chosenThiefTarget
                  ? `Stealing from ${chosenThiefTarget.name} (${chosenThiefTarget.tokenCount} tokens)`
                  : 'Click a highlighted seat around the table, or decline.'}
              </p>
            </div>
          ) : (
            <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden">
              <CompactTargetGrid
                players={view.players}
                validTargetIds={prompt.validTargetIds}
                selectedIds={chosenThiefId ? [chosenThiefId] : []}
                selfId={playerId}
                showTokenCount
                onSelectTarget={onToggleTarget}
              />
            </div>
          )}

          <div
            data-testid="prompt-action-footer"
            className="relative flex shrink-0 flex-wrap items-center justify-center gap-2 border-t border-night-rim/35 pt-2"
          >
            {chosenThiefTarget && (
              <button
                type="button"
                disabled={isLocked}
                onClick={() => {
                  const count = chosenThiefTarget.tokenCount || 1;
                  const idx = Math.min(thiefTokenIdx, count - 1);
                  setThiefTokenIdx(idx);
                  dispatchAction(
                    {
                      type: 'THIEF_STEAL',
                      playerId: playerId!,
                      targetId: chosenThiefTarget.id,
                      theirTokenIndex: idx,
                      stepId,
                    },
                    'card-play',
                  );
                }}
                className="btn-seal min-h-[44px] px-5 py-2 text-sm"
              >
                Steal from {chosenThiefTarget.name}
              </button>
            )}
            <button
              type="button"
              data-testid="prompt-primary-btn"
              disabled={isLocked}
              onClick={() =>
                dispatchAction({
                  type: 'THIEF_STEAL',
                  playerId: playerId!,
                  targetId: null,
                  stepId,
                })
              }
              className="btn-tab min-h-[44px] px-4 py-2 text-sm"
            >
              Decline Steal
            </button>
          </div>
        </div>
      );
    }

    // ACTOR: SHINOBI DECIDE KILL
    if (prompt.kind === 'SHINOBI_DECIDE_KILL') {
      const targetName = nameOf(view.players, prompt.targetId);
      return (
        <div
          className={`paper-panel paper-deckled flex h-full max-h-full min-h-0 flex-col gap-2 overflow-hidden rounded-2xl border-2 border-indigo-400/80 p-2.5 text-center backdrop-blur-md md:p-3 ${turnFrameClass}`}
        >
          <div className="relative shrink-0">
            <YourTurnPill label="Shinobi · Kill or Spare?" />
            <h2 className="font-brush text-lg text-moon-cream">
              <BrushSafeText text={`${targetName}'s House`} plainWords={playerNames} />
            </h2>
          </div>

          <SmartCardStage cardCount={1} maxCardWidthPx={210}>
            {({ cardWidthPx }) => (
              <HouseCardFrame card={prompt.houseCard} customWidthPx={cardWidthPx} />
            )}
          </SmartCardStage>

          <div
            data-testid="prompt-action-footer"
            className="relative flex shrink-0 flex-wrap items-center justify-center gap-2 border-t border-night-rim/35 pt-2"
          >
            <button
              type="button"
              data-testid="prompt-primary-btn"
              disabled={isLocked}
              onClick={() =>
                dispatchAction(
                  { type: 'SHINOBI_DECIDE', playerId: playerId!, kill: true, stepId },
                  'card-play',
                )
              }
              className="btn-seal-crimson min-h-[44px] px-5 py-2 text-sm"
            >
              Kill {targetName}
            </button>
            <button
              type="button"
              disabled={isLocked}
              onClick={() =>
                dispatchAction(
                  { type: 'SHINOBI_DECIDE', playerId: playerId!, kill: false, stepId },
                  'card-deal',
                )
              }
              className="btn-tab min-h-[44px] px-5 py-2 text-sm"
            >
              Spare {targetName}
            </button>
          </div>
        </div>
      );
    }

    return null;
  };

  const showingPeek =
    activePeekResult !== null && !isMyTurn && view.phase !== 'GAME_OVER';
  const showingKill =
    !showingPeek &&
    activeKillMoment !== null &&
    !isMyTurn &&
    view.phase !== 'GAME_OVER';

  // Keep a stable React key while a Peek Result or Kill Moment is displayed so
  // PHASE_END -> ANNOUNCE transitions NEVER unmount and remount the moment card!
  const motionKey = showingPeek
    ? `peek-${activePeekResult.id}`
    : showingKill
      ? `kill-${activeKillMoment.id}`
      : `${view.phase}-${view.nightStep ?? 'none'}-${view.stepId}`;

  const phoneAlignTop =
    isPhone &&
    !showingPeek &&
    !showingKill &&
    (prompt?.kind === 'WAITING_FOR_ACTION' ||
      prompt?.kind === 'WAITING_FOR_REACTION');

  return (
    <motion.div
      key={motionKey}
      initial={{ opacity: 0, scale: 0.98 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
      className={`flex h-full min-h-0 max-h-full flex-col overflow-hidden ${
        phoneAlignTop ? 'justify-start' : 'justify-center'
      }`}
    >
      {renderContent()}
    </motion.div>
  );
}
