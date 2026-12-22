import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { motion } from 'motion/react';
import type {
  GameAction,
  NinjaCard,
  PlayerGameView,
  PublicPlayerView,
} from '@notn/shared';
import {
  CATEGORY_STYLES,
  formatHouse,
  houseBadgeClass,
  phaseTitle,
  phaseToCategory,
} from '../lib/theme.js';
import { soundManager } from '../lib/audio.js';
import { formatCompactLog } from '../lib/log-format.js';
import { useMediaQuery } from '../hooks/useMediaQuery.js';
import { HouseCardFrame, NinjaCardFrame } from './CardFrame.js';
import { CategoryIcon, HouseIcon, ShurikenTokenIcon } from './PhaseIcon.js';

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
 * Measures its own available box on phones and computes the exact 5:7 card width
 * so every offered card fits side-by-side without horizontal swipe or vertical scroll.
 */
function PhoneFitCardStage({
  cardCount,
  gapPx = 8,
  extraHeightReservePx = 0,
  maxCardWidthPx,
  testId,
  children,
}: {
  cardCount: number;
  gapPx?: number;
  extraHeightReservePx?: number;
  maxCardWidthPx?: number;
  testId?: string;
  children: (cardWidthPx: number) => ReactNode;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [box, setBox] = useState<{ w: number; h: number }>(() => {
    if (typeof window === 'undefined') return { w: 320, h: 240 };
    return {
      w: Math.max(240, window.innerWidth - 36),
      h: Math.max(150, window.innerHeight - 310),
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
  const byWidth = Math.floor((availW - gapPx * (n - 1)) / n);
  const byHeight = Math.floor((availH * 5) / 7);
  const cap = maxCardWidthPx ?? (n === 1 ? 220 : n === 2 ? 175 : 140);
  const cardWidthPx = Math.max(72, Math.min(byWidth, byHeight, cap));

  return (
    <div
      ref={containerRef}
      data-testid={testId}
      className="relative flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden"
    >
      <div
        className="flex flex-nowrap items-center justify-center"
        style={{ gap: `${gapPx}px` }}
      >
        {children(cardWidthPx)}
      </div>
    </div>
  );
}

/**
 * Single line-wrapped rules panel shown directly beneath offered cards whenever
 * the player hovers/focuses or selects a card (first tap selects; second tap or button confirms).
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
        className="relative mx-auto w-full shrink-0 rounded-lg border border-night-rim/45 bg-night-deep/65 px-2.5 py-2 text-center text-[0.7rem] leading-snug text-moon-muted"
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
      className={`paper-sheet relative mx-auto flex w-full shrink-0 items-center justify-between gap-1 rounded-lg border bg-night-deep/85 pl-2.5 pr-1 py-1.5 text-left ${
        hasSelection ? 'border-gold-seal/75' : 'border-night-rim/65'
      }`}
    >
      <div className="min-w-0 flex-1 py-0.5 pr-1">
        <div className="flex flex-wrap items-center gap-1.5 text-[0.72rem] font-bold text-gold-bright">
          <CategoryIcon category={card.category} className="h-3.5 w-3.5 shrink-0" />
          <span>{card.name}</span>
          {card.initiative !== null && (
            <span className="font-mono text-[0.66rem] text-moon-cream">
              #{card.initiative}
            </span>
          )}
          <span className="text-[0.62rem] font-semibold uppercase tracking-wide text-moon-dim">
            · {style.label}
          </span>
        </div>
        <p className="mt-0.5 text-[0.7rem] leading-snug text-moon-cream">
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
 * Compact 4-column target grid (36px chips) inside the prompt so all 11 seats fit in 3 rows on phones.
 */
function CompactTargetGrid({
  players,
  validTargetIds,
  selectedIds,
  selfId,
  showTokenCount = false,
  onSelectTarget,
}: {
  players: PublicPlayerView[];
  validTargetIds: readonly string[];
  selectedIds: readonly string[];
  selfId: string | null;
  showTokenCount?: boolean;
  onSelectTarget: (targetId: string) => void;
}) {
  const validSet = new Set(validTargetIds);
  const selectedSet = new Set(selectedIds);
  const orderedValid = players.filter((p) => validSet.has(p.id));

  return (
    <div
      data-testid="focus-target-grid"
      className="grid w-full grid-cols-4 gap-1.5"
    >
      {orderedValid.map((p) => {
        const isSel = selectedSet.has(p.id);
        const isSelf = p.id === selfId;
        return (
          <button
            key={p.id}
            type="button"
            data-testid={`target-chip-${p.seat}`}
            data-selected={isSel ? 'true' : 'false'}
            onClick={() => onSelectTarget(p.id)}
            className={`flex h-[36px] min-w-0 items-center gap-1 rounded-lg border px-1.5 text-left transition ${
              isSel
                ? 'border-gold-bright bg-night-mist/95 text-moon-cream ring-2 ring-gold-seal'
                : 'border-night-rim/60 bg-night-slate/90 text-moon-cream hover:border-gold-seal/70'
            }`}
          >
            <span
              aria-hidden="true"
              className={`h-2 w-2 shrink-0 rounded-full ${
                !p.alive
                  ? 'bg-seal-crimson'
                  : p.connected
                    ? 'bg-emerald-400'
                    : 'bg-moon-dim/55'
              }`}
            />
            <div className="min-w-0 flex-1 leading-none">
              <div className="truncate text-[0.68rem] font-bold">
                {p.name}
                {isSelf ? '*' : ''}
              </div>
              <div className="mt-0.5 flex items-center gap-1 font-mono text-[0.55rem] text-moon-dim">
                <span>#{p.seat + 1}</span>
                {showTokenCount && (
                  <span className="text-gold-bright">{p.tokenCount}t</span>
                )}
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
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
  onToggleTarget,
  onAction,
  onExplainCard,
  onReturnHome,
}: CenterPromptProps) {
  const isPhone = useMediaQuery('(max-width: 767px)');
  const isShortViewport = useMediaQuery('(max-height: 819px)');
  const desktopCardSize = isShortViewport ? 'md' : 'md';
  const [houseCovered, setHouseCovered] = useState(false);
  const [hoveredCardId, setHoveredCardId] = useState<string | null>(null);
  const [selectedDraftCardId, setSelectedDraftCardId] = useState<string | null>(null);
  const [selectedDeclareCardId, setSelectedDeclareCardId] = useState<string | null>(null);
  const [selectedReactCardId, setSelectedReactCardId] = useState<string | null>(null);
  const [selectedSingleTargetId, setSelectedSingleTargetId] = useState<string | null>(null);
  const [smTargetId, setSmTargetId] = useState<string | null>(null);
  const [smMyIdx, setSmMyIdx] = useState(0);
  const [smTheirIdx, setSmTheirIdx] = useState(0);
  const [thiefTargetId, setThiefTargetId] = useState<string | null>(null);
  const [thiefTokenIdx, setThiefTokenIdx] = useState(0);
  const [gdSelectedCardId, setGdSelectedCardId] = useState<string | null>(null);
  const [submittedStepId, setSubmittedStepId] = useState<string | null>(null);
  const submittedStepIdRef = useRef<string | null>(null);

  useEffect(() => {
    setHoveredCardId(null);
    setSelectedDraftCardId(null);
    setSelectedDeclareCardId(null);
    setSelectedReactCardId(null);
    setSelectedSingleTargetId(null);
    setSmTargetId(null);
    setSmMyIdx(0);
    setSmTheirIdx(0);
    setThiefTargetId(null);
    setThiefTokenIdx(0);
    setGdSelectedCardId(null);
    submittedStepIdRef.current = null;
    setSubmittedStepId(null);
  }, [view.stepId]);

  // If the server rejected a non-stale action and cleared actionPending, unlock local guard too
  useEffect(() => {
    if (!actionPending && submittedStepIdRef.current !== null) {
      submittedStepIdRef.current = null;
      setSubmittedStepId(null);
    }
  }, [actionPending]);

  const prompt = view.prompt;
  const self = view.self;
  const stepId = view.stepId;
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

  const renderContent = () => {
    // GAME OVER STANDINGS
    if (view.phase === 'GAME_OVER') {
      const standings = view.finalStandings ?? [];
      return (
        <div className="paper-panel paper-deckled space-y-3 overflow-hidden rounded-2xl border-2 border-gold-seal/65 p-3.5 backdrop-blur-md">
          <div className="relative text-center">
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

          <ol className="relative space-y-1.5">
            {standings.map((row) => (
              <li
                key={row.playerId}
                className={`flex items-center justify-between rounded-xl border px-3 py-1.5 ${
                  row.place === 1
                    ? 'border-gold-seal/75 bg-night-mist/75'
                    : 'border-night-rim/45 bg-night-deep/55'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <span
                    className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-black ${
                      row.place === 1
                        ? 'bg-gold-seal text-night-deep'
                        : 'bg-night-slate text-moon-cream'
                    }`}
                  >
                    #{row.place}
                  </span>
                  <div>
                    <div className="text-sm font-bold text-moon-cream">
                      {row.name}
                    </div>
                    <div className="text-[0.65rem] text-moon-dim">
                      Tokens:{' '}
                      {row.tokens.length > 0 ? row.tokens.join(', ') : 'None'}
                    </div>
                  </div>
                </div>
                <div className="inline-flex items-center gap-1 text-base font-black text-gold-bright">
                  <ShurikenTokenIcon className="h-4 w-4" />
                  {row.score} pts
                </div>
              </li>
            ))}
          </ol>

          <div className="relative flex flex-wrap items-center justify-center gap-2 pt-1">
            {playerId !== null && view.hostId === playerId ? (
              <button
                type="button"
                disabled={isLocked}
                onClick={() =>
                  dispatchAction(
                    { type: 'REMATCH', playerId, stepId },
                    'card-deal',
                  )
                }
                className="btn-seal px-5 py-2 text-xs"
              >
                Play Again (Same Room)
              </button>
            ) : (
              <span className="text-[0.72rem] text-moon-muted">
                Waiting for host to start a rematch…
              </span>
            )}
            <button
              type="button"
              onClick={onReturnHome}
              className="btn-tab px-4 py-2 text-xs"
            >
              Back to Home
            </button>
          </div>
        </div>
      );
    }

    // HOUSE REVEAL & SCORING (with "Last night" recap card on every screen size)
    if (view.phase === 'HOUSE_REVEAL' || view.phase === 'SCORING') {
      if (showNightRecap && nightRecapEvents.length > 0) {
        return (
          <div
            data-testid="last-night-recap-card"
            className="paper-panel paper-deckled space-y-3 overflow-hidden rounded-2xl border-2 border-gold-seal/70 p-4 text-left backdrop-blur-md"
          >
            <div className="relative flex items-center justify-between gap-2 border-b border-night-rim/50 pb-2">
              <div>
                <p className="text-[0.65rem] font-bold uppercase tracking-[0.2em] text-gold-bright">
                  Round {view.roundNumber} · Dawn Recap
                </p>
                <h2 className="font-brush text-xl text-moon-cream">
                  Last Night
                </h2>
              </div>
              {secondsLeft !== null && (
                <span className="text-[0.68rem] font-semibold text-moon-dim">
                  {secondsLeft}s
                </span>
              )}
            </div>

            <ol className="relative space-y-1.5 text-xs md:max-h-[145px] md:overflow-y-auto md:pr-1">
              {nightRecapEvents.map((entry) => (
                <li
                  key={entry.id}
                  className={`rounded-lg border px-2.5 py-1.5 leading-snug ${
                    entry.isPrivate
                      ? 'border-gold-seal/55 bg-night-slate/92 text-moon-cream'
                      : 'border-night-rim/40 bg-night-deep/60 text-moon-muted'
                  }`}
                >
                  {entry.isPrivate && (
                    <span className="mr-1.5 inline-block rounded border border-gold-seal/65 bg-gold-seal/20 px-1 py-0.5 align-middle text-[0.55rem] font-extrabold uppercase tracking-wider text-gold-bright">
                      Private
                    </span>
                  )}
                  <span>{formatCompactLog(entry)}</span>
                </li>
              ))}
            </ol>

            <div className="relative flex items-center justify-center pt-1">
              <button
                type="button"
                data-testid="dismiss-recap-btn"
                onClick={onDismissNightRecap}
                className="btn-seal min-h-[44px] px-6 py-2 text-sm"
              >
                Got it
              </button>
            </div>
          </div>
        );
      }

      const summary = view.lastRoundSummary;
      const revealedEntries = summary
        ? Object.entries(summary.revealedHouses)
        : [];

      return (
        <div className="paper-panel paper-deckled space-y-3 overflow-hidden rounded-2xl border-2 border-gold-seal/65 p-4 text-center backdrop-blur-md">
          <p className="relative inline-flex items-center gap-1.5 text-[0.7rem] font-bold uppercase tracking-widest text-gold-bright">
            <CategoryIcon category="REVEAL" className="h-3.5 w-3.5" />
            Round {view.roundNumber} ·{' '}
            {view.phase === 'HOUSE_REVEAL' ? 'Dawn House Reveal' : 'Honor Scoring'}
          </p>

          {summary && (
            <>
              <h2 className="font-brush relative text-2xl text-moon-cream">
                {summary.winningHouse
                  ? `House ${summary.winningHouse === 'LOTUS' ? 'Lotus' : 'Crane'} Wins!`
                  : summary.mastermindPlayerId
                    ? 'Ronin Mastermind — No House Wins!'
                    : 'Total Tie!'}
              </h2>

              {summary.mastermindPlayerId && (
                <p className="relative rounded-lg border border-gold-seal/60 bg-night-slate/85 px-2.5 py-1.5 text-xs font-semibold text-gold-bright">
                  Mastermind triggered by{' '}
                  {nameOf(view.players, summary.mastermindPlayerId)}!
                </p>
              )}

              <div className="relative flex flex-wrap justify-center gap-1.5">
                {revealedEntries.map(([pid, house]) => (
                  <span
                    key={pid}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-semibold ${houseBadgeClass(house)}`}
                  >
                    <HouseIcon house={house.house} className="h-3 w-3" />
                    {nameOf(view.players, pid)}: {formatHouse(house)}
                  </span>
                ))}
              </div>

              <div className="paper-sheet relative rounded-xl border border-night-rim/55 p-2.5 text-xs text-moon-cream">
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

              {self && (
                <p className="relative text-xs text-moon-muted">
                  Your secret Honor total:{' '}
                  <span className="font-bold text-gold-bright">
                    {self.totalHonor} pts
                  </span>{' '}
                  ({self.tokens.length} token{self.tokens.length === 1 ? '' : 's'})
                </p>
              )}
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

    // HOUSE VIEW
    if (prompt.kind === 'HOUSE_VIEW') {
      return (
        <div
          className={`paper-panel paper-deckled flex h-full max-h-full min-h-0 flex-col overflow-hidden rounded-2xl border p-2.5 text-center backdrop-blur-md md:h-auto md:p-3 ${turnFrameClass}`}
        >
          <div className="relative shrink-0">
            {isMyTurn && <YourTurnPill label="Inspect & Confirm" />}
            {!isPhone && (
              <p className="text-[0.68rem] font-bold uppercase tracking-widest text-gold-bright">
                Round {view.roundNumber} · Secret Allegiance
              </p>
            )}
            <h2 className="font-brush text-lg text-moon-cream sm:text-xl">
              Inspect Your House Card
            </h2>
          </div>

          {isPhone ? (
            self ? (
              <PhoneFitCardStage cardCount={1} maxCardWidthPx={230}>
                {(cardW) => (
                  <HouseCardFrame
                    card={self.seenHouseCard}
                    covered={houseCovered}
                    coveredLabel="Tap to reveal"
                    customWidthPx={cardW}
                    onClick={() => {
                      soundManager.play('house-flip');
                      setHouseCovered((c) => !c);
                    }}
                  />
                )}
              </PhoneFitCardStage>
            ) : (
              <div className="relative flex flex-1 items-center justify-center">
                <p className="text-xs text-moon-muted">
                  Spectating · Players are viewing their secret House cards.
                </p>
              </div>
            )
          ) : (
            <div className="relative my-2 flex min-h-0 flex-1 flex-col items-center justify-center gap-2 md:overflow-y-auto">
              {self ? (
                <HouseCardFrame
                  card={self.seenHouseCard}
                  covered={houseCovered}
                  coveredLabel="Tap to reveal"
                  size={isShortViewport ? 'sm' : 'md'}
                  onClick={() => {
                    soundManager.play('house-flip');
                    setHouseCovered((c) => !c);
                  }}
                />
              ) : (
                <p className="text-xs text-moon-muted">
                  Spectating · Players are viewing their secret House cards.
                </p>
              )}

              {view.submissionProgress?.waitingOnPlayerIds &&
                view.submissionProgress.waitingOnPlayerIds.length > 0 && (
                  <p
                    data-testid="waiting-on-names"
                    className="rounded-lg border border-night-rim/45 bg-night-deep/60 px-2.5 py-1 text-[0.66rem] text-moon-muted"
                  >
                    <span className="font-semibold text-gold-bright">
                      Waiting on:{' '}
                    </span>
                    {view.submissionProgress.waitingOnPlayerIds
                      .map((id) => nameOf(view.players, id))
                      .join(', ')}
                  </p>
                )}
            </div>
          )}

          {self && (
            <div
              data-testid="prompt-action-footer"
              className="relative flex shrink-0 flex-wrap items-center justify-center gap-2 border-t border-night-rim/35 pt-2"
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
          )}
        </div>
      );
    }

    // NINJA DRAFT (1 of 3, then 1 of 2) — First tap selects + shows rules, second tap or button confirms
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
          className={`paper-panel paper-deckled flex h-full max-h-full min-h-0 flex-col gap-1.5 overflow-hidden rounded-2xl border p-2.5 text-center backdrop-blur-md md:h-auto md:gap-2 md:p-3 ${turnFrameClass}`}
        >
          <div className="relative shrink-0">
            {isMyTurn && (
              <YourTurnPill label={`Draft Pick ${prompt.pickNumber}/2`} />
            )}
            {!isPhone && (
              <p className="text-[0.68rem] font-bold uppercase tracking-widest text-gold-bright">
                Ninja Draft · Pick {prompt.pickNumber} of 2
              </p>
            )}
            <h2 className="font-brush text-base text-moon-cream sm:text-lg">
              {prompt.alreadyPicked
                ? 'Card locked in — waiting for others…'
                : prompt.pickNumber === 1
                  ? 'Keep 1 Ninja card (pass 2 left)'
                  : 'Keep 1 more card (discard the last)'}
            </h2>
          </div>

          {!prompt.alreadyPicked && self && pack.length > 0 && (
            <>
              {isPhone ? (
                <PhoneFitCardStage
                  cardCount={pack.length}
                  gapPx={pack.length >= 3 ? 6 : 12}
                  testId="draft-card-row"
                >
                  {(cardW) =>
                    pack.map((card) => (
                      <NinjaCardFrame
                        key={card.id}
                        card={card}
                        customWidthPx={cardW}
                        selected={selectedDraftCardId === card.id}
                        disabled={isLocked}
                        onClick={() => handleDraftCardTap(card)}
                        onExplain={onExplainCard}
                        onPreviewStart={() => setHoveredCardId(card.id)}
                        onPreviewEnd={() =>
                          setHoveredCardId((cur) => (cur === card.id ? null : cur))
                        }
                      />
                    ))
                  }
                </PhoneFitCardStage>
              ) : (
                <div className="relative min-h-0 flex-1 md:overflow-y-auto">
                  <motion.div
                    key={`draft-pack-${prompt.pickNumber}`}
                    initial={{ opacity: 0, x: 24 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ duration: 0.28, ease: 'easeOut' }}
                    data-testid="draft-card-row"
                    className="flex flex-nowrap items-center justify-center gap-2 py-0.5"
                  >
                    {pack.map((card) => (
                      <NinjaCardFrame
                        key={card.id}
                        card={card}
                        size={desktopCardSize}
                        customWidthPx={
                          pack.length >= 3 && isShortViewport ? 108 : undefined
                        }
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
                  </motion.div>

                  {self.hand.length > 0 && (
                    <p className="mt-1 text-[0.66rem] text-moon-muted">
                      First keep pinned in your hand tray below ({self.hand[0]!.name}).
                    </p>
                  )}

                  {view.submissionProgress?.waitingOnPlayerIds &&
                    view.submissionProgress.waitingOnPlayerIds.length > 0 && (
                      <p
                        data-testid="waiting-on-names"
                        className="mt-1.5 rounded-lg border border-night-rim/45 bg-night-deep/60 px-2.5 py-1 text-[0.64rem] text-moon-muted"
                      >
                        <span className="font-semibold text-gold-bright">
                          Waiting on:{' '}
                        </span>
                        {view.submissionProgress.waitingOnPlayerIds
                          .map((id) => nameOf(view.players, id))
                          .join(', ')}
                      </p>
                    )}
                </div>
              )}

              <SelectedCardInfo
                card={previewCard}
                hasSelection={selectedCard !== null}
                onClearSelection={() => {
                  setSelectedDraftCardId(null);
                  setHoveredCardId(null);
                }}
                emptyHint={
                  self.hand.length > 0 && isPhone
                    ? `First keep: ${self.hand[0]!.name}. Select a card to read it`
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
          )}
        </div>
      );
    }

    // FIXED PHASE BEATS (ANNOUNCE / PHASE_END — identical fixed duration animation, no leak!)
    if (prompt.kind === 'PHASE_BEAT') {
      const style = activeCat ? CATEGORY_STYLES[activeCat] : null;
      return (
        <div
          className={`paper-panel paper-deckled overflow-hidden rounded-2xl border-2 px-5 py-6 text-center backdrop-blur-md ${
            style ? style.border : 'border-gold-seal/65'
          }`}
        >
          <p className="relative inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.2em] text-gold-bright">
            {activeCat && <CategoryIcon category={activeCat} className="h-4 w-4" />}
            {prompt.beat === 'ANNOUNCE' ? 'Phase Begins' : 'Phase Complete'}
          </p>
          <h2 className="font-brush relative mt-1 text-2xl text-moon-cream">
            {phaseTitle(view.phase)}
          </h2>
          {secondsLeft !== null && (
            <p className="relative mt-2 text-xs text-moon-dim">
              Advancing in {secondsLeft}s…
            </p>
          )}
        </div>
      );
    }

    // NIGHT DECLARE (No-Tell Play or Pass for every living player)
    if (prompt.kind === 'DECLARE_PHASE') {
      const matchingSet = new Set(prompt.matchingCardIds);
      const matchingCards = (self?.hand ?? []).filter((c) => matchingSet.has(c.id));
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
          className={`paper-panel paper-deckled flex h-full max-h-full min-h-0 flex-col gap-1.5 overflow-hidden rounded-2xl border-2 text-center backdrop-blur-md md:h-auto ${
            isShortViewport || isPhone ? 'p-2.5' : 'p-3'
          } ${
            style ? style.border : 'border-night-rim'
          } ${turnFrameClass}`}
        >
          <div className="relative shrink-0">
            {isMyTurn && (
              <div className={isShortViewport ? 'mb-0.5 flex justify-center' : ''}>
                <YourTurnPill label={`${phaseTitle(view.phase)} · Play or Pass`} />
              </div>
            )}
            {!isPhone && (
              <p className="inline-flex items-center gap-1.5 text-[0.65rem] font-bold uppercase tracking-widest text-gold-bright">
                {activeCat && (
                  <CategoryIcon category={activeCat} className="h-3 w-3" />
                )}
                {phaseTitle(view.phase)} · Declare
              </p>
            )}
            {(!isShortViewport || isPhone || !prompt.canAct || prompt.alreadyDeclared) && (
              <h2 className="font-brush text-base text-moon-cream sm:text-lg">
                {!prompt.canAct
                  ? 'Waiting for living players to declare…'
                  : prompt.alreadyDeclared
                    ? 'Locked in — waiting for others…'
                    : matchingCards.length > 0
                      ? 'Play a card or Pass?'
                      : 'No matching card — tap Pass'}
              </h2>
            )}
          </div>

          {prompt.canAct && !prompt.alreadyDeclared && (
            <>
              {matchingCards.length > 0 ? (
                <>
                  {isPhone ? (
                    <PhoneFitCardStage
                      cardCount={matchingCards.length}
                      gapPx={10}
                      testId="declare-card-row"
                    >
                      {(cardW) =>
                        matchingCards.map((card) => (
                          <NinjaCardFrame
                            key={card.id}
                            card={card}
                            customWidthPx={cardW}
                            selected={selectedDeclareCardId === card.id}
                            disabled={isLocked}
                            onClick={() => handleDeclareCardTap(card)}
                            onExplain={onExplainCard}
                            onPreviewStart={() => setHoveredCardId(card.id)}
                            onPreviewEnd={() =>
                              setHoveredCardId((cur) => (cur === card.id ? null : cur))
                            }
                          />
                        ))
                      }
                    </PhoneFitCardStage>
                  ) : (
                    <div className="relative min-h-0 flex-1 md:overflow-y-auto">
                      <div
                        data-testid="declare-card-row"
                        className="flex flex-wrap justify-center gap-2 py-0.5"
                      >
                        {matchingCards.map((card) => (
                          <NinjaCardFrame
                            key={card.id}
                            card={card}
                            size={desktopCardSize}
                            selected={selectedDeclareCardId === card.id}
                            disabled={isLocked}
                            onClick={() => handleDeclareCardTap(card)}
                            onExplain={onExplainCard}
                            onPreviewStart={() => setHoveredCardId(card.id)}
                            onPreviewEnd={() =>
                              setHoveredCardId((cur) => (cur === card.id ? null : cur))
                            }
                          />
                        ))}
                      </div>
                    </div>
                  )}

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
                <div className="relative flex flex-1 items-center justify-center">
                  <p className="paper-sheet rounded-lg border border-night-rim/50 px-3 py-2 text-xs text-moon-muted">
                    No matching card in hand. Tap Pass to keep timing hidden from the table.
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
                  className="btn-tab min-h-[44px] px-5 py-2 text-sm"
                >
                  Pass
                </button>
              </div>
            </>
          )}
        </div>
      );
    }

    // WAITING FOR ACTION WITH NAMED TARGETS
    if (prompt.kind === 'WAITING_FOR_ACTION') {
      const actorName = nameOf(view.players, prompt.actorId);
      const targetNames = prompt.targetIds.map((id) => nameOf(view.players, id));
      const style = activeCat ? CATEGORY_STYLES[activeCat] : null;
      return (
        <div
          className={`paper-panel paper-deckled space-y-2 overflow-hidden rounded-2xl border p-4 text-center backdrop-blur-md ${
            style ? style.border : 'border-night-rim'
          }`}
        >
          <p className="relative inline-flex items-center gap-1.5 text-[0.7rem] font-bold uppercase tracking-widest text-moon-muted">
            {activeCat && <CategoryIcon category={activeCat} className="h-3.5 w-3.5" />}
            {phaseTitle(view.phase)} · Resolving
          </p>
          <h2 className="font-brush relative text-xl text-moon-cream">
            Waiting for {actorName}
          </h2>
          <p className="relative text-xs text-moon-muted">
            Resolving{' '}
            <span className="font-bold text-gold-bright">
              {prompt.cardKind.replace(/_/g, ' ')}
            </span>
            {targetNames.length > 0 ? (
              <>
                {' '}
                on{' '}
                <span className="font-bold text-moon-cream underline decoration-seal-crimson/80 underline-offset-2">
                  {targetNames.join(' & ')}
                </span>
              </>
            ) : (
              ' — choosing a target…'
            )}
          </p>
        </div>
      );
    }

    // WAITING FOR REACTION
    if (prompt.kind === 'WAITING_FOR_REACTION') {
      return (
        <div className="paper-panel paper-deckled space-y-2 overflow-hidden rounded-2xl border-2 border-seal-crimson/80 p-4 text-center backdrop-blur-md">
          <p className="relative inline-flex items-center gap-1.5 text-[0.7rem] font-bold uppercase tracking-widest text-rose-200">
            <CategoryIcon category="REACTION" className="h-3.5 w-3.5" />
            Lethal Attack · Reaction Window
          </p>
          <h2 className="font-brush relative text-xl text-moon-cream">
            Waiting for {nameOf(view.players, prompt.targetId)} to react…
          </h2>
          <p className="relative text-xs text-moon-muted">
            <span className="font-bold text-gold-bright">
              {nameOf(view.players, prompt.attackerId)}
            </span>{' '}
            ({prompt.sourceCardKind.replace(/_/g, ' ')}) targeted{' '}
            <span className="font-bold text-moon-cream">
              {nameOf(view.players, prompt.targetId)}
            </span>
            !
          </p>
        </div>
      );
    }

    // REACT TO KILL (Target's no-tell reaction prompt) — First tap selects, second tap or button confirms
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
        <div className="paper-panel paper-deckled flex h-full max-h-full min-h-0 flex-col gap-1.5 overflow-hidden rounded-2xl border-2 border-seal-crimson p-2.5 text-center shadow-[0_0_32px_rgba(158,56,66,0.38)] backdrop-blur-md md:h-auto md:p-3">
          <div className="relative shrink-0">
            <YourTurnPill label="Under Attack · React!" />
            {!isPhone && (
              <p className="inline-flex items-center gap-1.5 text-[0.68rem] font-bold uppercase tracking-widest text-rose-200">
                <CategoryIcon category="REACTION" className="h-3.5 w-3.5" />
                Lethal Attack
              </p>
            )}
            <h2 className="font-brush text-base text-moon-cream sm:text-xl">
              {nameOf(view.players, prompt.attackerId)} chose to KILL you!
            </h2>
          </div>

          {reactCards.length > 0 ? (
            <>
              {isPhone ? (
                <PhoneFitCardStage
                  cardCount={reactCards.length}
                  gapPx={10}
                  testId="react-card-row"
                >
                  {(cardW) =>
                    reactCards.map((card) => (
                      <NinjaCardFrame
                        key={card.id}
                        card={card}
                        customWidthPx={cardW}
                        selected={selectedReactCardId === card.id}
                        disabled={isLocked}
                        onClick={() => handleReactCardTap(card)}
                        onExplain={onExplainCard}
                        onPreviewStart={() => setHoveredCardId(card.id)}
                        onPreviewEnd={() =>
                          setHoveredCardId((cur) => (cur === card.id ? null : cur))
                        }
                      />
                    ))
                  }
                </PhoneFitCardStage>
              ) : (
                <div className="relative min-h-0 flex-1 md:overflow-y-auto">
                  <div
                    data-testid="react-card-row"
                    className="flex flex-wrap justify-center gap-2 py-0.5"
                  >
                    {reactCards.map((card) => (
                      <NinjaCardFrame
                        key={card.id}
                        card={card}
                        size={desktopCardSize}
                        selected={selectedReactCardId === card.id}
                        disabled={isLocked}
                        onClick={() => handleReactCardTap(card)}
                        onExplain={onExplainCard}
                        onPreviewStart={() => setHoveredCardId(card.id)}
                        onPreviewEnd={() =>
                          setHoveredCardId((cur) => (cur === card.id ? null : cur))
                        }
                      />
                    ))}
                  </div>
                </div>
              )}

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

    // ACTOR: PICK SINGLE TARGET (4-col 36px chips inside prompt; first tap selects gold outline, button/second tap confirms)
    if (prompt.kind === 'PICK_TARGET') {
      const style = activeCat ? CATEGORY_STYLES[activeCat] : null;
      const cardLabel = prompt.cardKind.replace(/_/g, ' ');
      const chosenPlayer =
        view.players.find((p) => p.id === selectedSingleTargetId) ?? null;

      const handlePickChip = (tid: string) => {
        if (isLocked) return;
        if (selectedSingleTargetId === tid) {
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
          setSelectedSingleTargetId(tid);
        }
      };

      return (
        <div
          className={`paper-panel paper-deckled flex h-full max-h-full min-h-0 flex-col gap-2 overflow-hidden rounded-2xl border-2 p-2.5 text-center backdrop-blur-md md:h-auto md:p-3.5 ${
            style ? style.border : 'border-gold-seal/70'
          } ${turnFrameClass}`}
        >
          <div className="relative shrink-0">
            <YourTurnPill label={`${cardLabel} · Choose Target`} />
            <h2 className="font-brush text-lg text-moon-cream">
              Choose a player
            </h2>
          </div>

          <div className="relative flex min-h-0 flex-1 items-center justify-center md:overflow-y-auto">
            <CompactTargetGrid
              players={view.players}
              validTargetIds={prompt.validTargetIds}
              selectedIds={selectedSingleTargetId ? [selectedSingleTargetId] : []}
              selfId={playerId}
              onSelectTarget={handlePickChip}
            />
          </div>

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
              className={
                chosenPlayer
                  ? 'btn-seal min-h-[44px] px-6 py-2 text-sm'
                  : 'btn-tab min-h-[44px] px-5 py-2 text-sm opacity-75'
              }
            >
              {chosenPlayer
                ? `Target ${chosenPlayer.name}`
                : 'Select a Player'}
            </button>
          </div>
        </div>
      );
    }

    // ACTOR: SHAPESHIFTER PICK TWO TARGETS
    if (prompt.kind === 'PICK_TWO_TARGETS') {
      return (
        <div
          className={`paper-panel paper-deckled flex h-full max-h-full min-h-0 flex-col gap-2 overflow-hidden rounded-2xl border-2 border-rose-400/70 p-2.5 text-center backdrop-blur-md md:h-auto md:p-3.5 ${turnFrameClass}`}
        >
          <div className="relative shrink-0">
            <YourTurnPill label="Shapeshifter · Pick 2" />
            <h2 className="font-brush text-lg text-moon-cream">
              Select 2 distinct players ({selectedTargets.length}/2)
            </h2>
          </div>

          <div className="relative flex min-h-0 flex-1 items-center justify-center md:overflow-y-auto">
            <CompactTargetGrid
              players={view.players}
              validTargetIds={prompt.validTargetIds}
              selectedIds={selectedTargets}
              selfId={playerId}
              onSelectTarget={onToggleTarget}
            />
          </div>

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
              Inspect Both Houses
            </button>
          </div>
        </div>
      );
    }

    // ACTOR: SHAPESHIFTER DECIDE SWAP
    if (prompt.kind === 'DECIDE_SWAP') {
      return (
        <div
          className={`paper-panel paper-deckled flex h-full max-h-full min-h-0 flex-col gap-2 overflow-hidden rounded-2xl border-2 border-rose-400/70 p-2.5 text-center backdrop-blur-md md:h-auto md:p-3.5 ${turnFrameClass}`}
        >
          <div className="relative shrink-0">
            <YourTurnPill label="Shapeshifter · Swap?" />
            <h2 className="font-brush text-lg text-moon-cream">
              Swap these two Houses?
            </h2>
          </div>

          {isPhone ? (
            <PhoneFitCardStage
              cardCount={2}
              gapPx={18}
              extraHeightReservePx={24}
              maxCardWidthPx={155}
            >
              {(cardW) => (
                <>
                  <div className="flex flex-col items-center gap-1">
                    <span className="max-w-[130px] truncate text-xs font-bold text-moon-cream">
                      {nameOf(view.players, prompt.targetAId)}
                    </span>
                    <HouseCardFrame card={prompt.houseA} customWidthPx={cardW} />
                  </div>
                  <div className="flex flex-col items-center gap-1">
                    <span className="max-w-[130px] truncate text-xs font-bold text-moon-cream">
                      {nameOf(view.players, prompt.targetBId)}
                    </span>
                    <HouseCardFrame card={prompt.houseB} customWidthPx={cardW} />
                  </div>
                </>
              )}
            </PhoneFitCardStage>
          ) : (
            <div className="relative flex flex-wrap items-center justify-center gap-4 py-1">
              <div className="flex flex-col items-center gap-1">
                <span className="text-xs font-bold text-moon-cream">
                  {nameOf(view.players, prompt.targetAId)}
                </span>
                <HouseCardFrame card={prompt.houseA} size="sm" />
              </div>
              <span className="text-lg font-black text-gold-bright">⇄</span>
              <div className="flex flex-col items-center gap-1">
                <span className="text-xs font-bold text-moon-cream">
                  {nameOf(view.players, prompt.targetBId)}
                </span>
                <HouseCardFrame card={prompt.houseB} size="sm" />
              </div>
            </div>
          )}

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
              Swap Houses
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

    // ACTOR: GRAVE DIGGER PICK — First tap selects + shows rules, second tap or button confirms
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
          className={`paper-panel paper-deckled flex h-full max-h-full min-h-0 flex-col gap-1.5 overflow-hidden rounded-2xl border-2 border-rose-400/70 p-2.5 text-center backdrop-blur-md md:h-auto md:gap-2 md:p-3.5 ${turnFrameClass}`}
        >
          <div className="relative shrink-0">
            <YourTurnPill label="Grave Digger · Recover 1" />
            <h2 className="font-brush text-base text-moon-cream sm:text-lg">
              Pick 1 discarded card to play or keep
            </h2>
          </div>

          {isPhone ? (
            <PhoneFitCardStage
              cardCount={prompt.offeredCards.length}
              gapPx={10}
              testId="grave-digger-card-row"
            >
              {(cardW) =>
                prompt.offeredCards.map((card) => (
                  <NinjaCardFrame
                    key={card.id}
                    card={card}
                    customWidthPx={cardW}
                    selected={gdSelectedCardId === card.id}
                    disabled={isLocked}
                    onClick={() => handleGdCardTap(card)}
                    onExplain={onExplainCard}
                    onPreviewStart={() => setHoveredCardId(card.id)}
                    onPreviewEnd={() =>
                      setHoveredCardId((cur) => (cur === card.id ? null : cur))
                    }
                  />
                ))
              }
            </PhoneFitCardStage>
          ) : (
            <div className="relative min-h-0 flex-1 md:overflow-y-auto">
              <div
                data-testid="grave-digger-card-row"
                className="flex flex-wrap justify-center gap-2.5 py-0.5"
              >
                {prompt.offeredCards.map((card) => (
                  <NinjaCardFrame
                    key={card.id}
                    card={card}
                    size={desktopCardSize}
                    selected={gdSelectedCardId === card.id}
                    disabled={isLocked}
                    onClick={() => handleGdCardTap(card)}
                    onExplain={onExplainCard}
                    onPreviewStart={() => setHoveredCardId(card.id)}
                    onPreviewEnd={() =>
                      setHoveredCardId((cur) => (cur === card.id ? null : cur))
                    }
                  />
                ))}
              </div>
            </div>
          )}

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
      return (
        <div
          className={`paper-panel paper-deckled flex h-full max-h-full min-h-0 flex-col gap-2 overflow-hidden rounded-2xl border-2 border-rose-400/70 p-2.5 text-center backdrop-blur-md md:h-auto md:p-3.5 ${turnFrameClass}`}
        >
          <div className="relative shrink-0">
            <YourTurnPill label="Troublemaker · Expose?" />
            <h2 className="font-brush text-lg text-moon-cream">
              {nameOf(view.players, prompt.targetId)}&apos;s House
            </h2>
          </div>

          {isPhone ? (
            <PhoneFitCardStage cardCount={1} maxCardWidthPx={210}>
              {(cardW) => (
                <HouseCardFrame card={prompt.houseCard} customWidthPx={cardW} />
              )}
            </PhoneFitCardStage>
          ) : (
            <div className="relative flex justify-center py-1">
              <HouseCardFrame card={prompt.houseCard} size="sm" />
            </div>
          )}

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
              Expose Publicly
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
      const activeTargetId = smTargetId ?? prompt.validTargetIds[0] ?? null;
      const activeTarget = view.players.find((p) => p.id === activeTargetId);

      return (
        <div
          className={`paper-panel paper-deckled flex h-full max-h-full min-h-0 flex-col gap-2 overflow-hidden rounded-2xl border-2 border-rose-400/70 p-2.5 text-center backdrop-blur-md md:h-auto md:p-3.5 ${turnFrameClass}`}
        >
          <div className="relative shrink-0">
            <YourTurnPill label="Spirit Merchant · Inspect" />
            <h2 className="font-brush text-lg text-moon-cream">
              Pick a player to inspect
            </h2>
          </div>

          <div className="relative flex min-h-0 flex-1 items-center justify-center md:overflow-y-auto">
            <CompactTargetGrid
              players={view.players}
              validTargetIds={prompt.validTargetIds}
              selectedIds={activeTargetId ? [activeTargetId] : []}
              selfId={playerId}
              showTokenCount
              onSelectTarget={(tid) => setSmTargetId(tid)}
            />
          </div>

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
                Peek {activeTarget.name}&apos;s House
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
                  Token #{idx + 1}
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
      return (
        <div
          className={`paper-panel paper-deckled flex h-full max-h-full min-h-0 flex-col gap-2 overflow-hidden rounded-2xl border-2 border-rose-400/70 p-2.5 text-center backdrop-blur-md md:h-auto md:p-3.5 ${turnFrameClass}`}
        >
          <div className="relative shrink-0">
            <YourTurnPill label="Spirit Merchant · Swap?" />
            <h2 className="font-brush text-base text-moon-cream sm:text-lg">
              {prompt.peekedHouse
                ? `${nameOf(view.players, prompt.targetId)} is ${formatHouse(prompt.peekedHouse)}`
                : `${nameOf(view.players, prompt.targetId)}'s Token #${(prompt.peekedTokenIndex ?? 0) + 1} = ${prompt.peekedTokenValue} Honor`}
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
      const chosenThiefTarget =
        view.players.find((p) => p.id === thiefTargetId) ?? null;

      return (
        <div
          className={`paper-panel paper-deckled flex h-full max-h-full min-h-0 flex-col gap-2 overflow-hidden rounded-2xl border-2 border-rose-400/70 p-2.5 text-center backdrop-blur-md md:h-auto md:p-3.5 ${turnFrameClass}`}
        >
          <div className="relative shrink-0">
            <YourTurnPill label="Thief · Steal Honor" />
            <h2 className="font-brush text-lg text-moon-cream">
              Choose a player to steal from
            </h2>
          </div>

          <div className="relative flex min-h-0 flex-1 items-center justify-center md:overflow-y-auto">
            <CompactTargetGrid
              players={view.players}
              validTargetIds={prompt.validTargetIds}
              selectedIds={thiefTargetId ? [thiefTargetId] : []}
              selfId={playerId}
              showTokenCount
              onSelectTarget={(tid) => setThiefTargetId(tid)}
            />
          </div>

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
      return (
        <div
          className={`paper-panel paper-deckled flex h-full max-h-full min-h-0 flex-col gap-2 overflow-hidden rounded-2xl border-2 border-indigo-400/80 p-2.5 text-center backdrop-blur-md md:h-auto md:p-3.5 ${turnFrameClass}`}
        >
          <div className="relative shrink-0">
            <YourTurnPill label="Shinobi · Kill or Spare?" />
            <h2 className="font-brush text-lg text-moon-cream">
              {nameOf(view.players, prompt.targetId)}&apos;s House
            </h2>
          </div>

          {isPhone ? (
            <PhoneFitCardStage cardCount={1} maxCardWidthPx={210}>
              {(cardW) => (
                <HouseCardFrame card={prompt.houseCard} customWidthPx={cardW} />
              )}
            </PhoneFitCardStage>
          ) : (
            <div className="relative flex justify-center py-1">
              <HouseCardFrame card={prompt.houseCard} size="sm" />
            </div>
          )}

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
              KILL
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
              Spare
            </button>
          </div>
        </div>
      );
    }

    return null;
  };

  return (
    <motion.div
      key={`${view.phase}-${view.nightStep ?? 'none'}-${view.stepId}`}
      initial={{ opacity: 0, scale: 0.97 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.24, ease: 'easeOut' }}
      className="flex min-h-0 flex-1 flex-col md:max-h-full md:flex-initial"
    >
      {renderContent()}
    </motion.div>
  );
}
