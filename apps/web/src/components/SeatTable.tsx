import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { motion } from 'motion/react';
import type { GamePhase, PublicPlayerView } from '@notn/shared';
import { useMediaQuery } from '../hooks/useMediaQuery.js';
import {
  formatGuessLabel,
  guessBadgeClass,
  type PlayerStripRing,
  type SeatNotesSummary,
} from '../lib/seat-notes.js';
import {
  buildResponsiveSrcSet,
  CATEGORY_STYLES,
  formatCardLabel,
  formatHouse,
  getStandeeArtBase,
  houseBadgeClass,
} from '../lib/theme.js';
import { CategoryIcon, HouseIcon, ShurikenTokenIcon } from './PhaseIcon.js';

interface SeatTableProps {
  players: PublicPlayerView[];
  selfId: string | null;
  hostId: string | null;
  phase?: GamePhase;
  waitingOnPlayerIds?: readonly string[];
  /** True when the center prompt should fill the table area (hiding the phone seat grid or tablet/mid-width ring) */
  focusMode?: boolean;
  activeActorId?: string | null;
  highlightedTargetIds?: readonly string[];
  selectableTargetIds?: readonly string[];
  selectedTargetIds?: readonly string[];
  notesByPlayerId?: Readonly<Record<string, SeatNotesSummary>>;
  onSelectSeat?: (playerId: string) => void;
  onOpenSeatNotes?: (playerId: string) => void;
  centerContent: ReactNode;
}

type DesktopSeatTier = 'spacious' | 'balanced' | 'crowded';

function getDesktopSeatTier(playerCount: number): DesktopSeatTier {
  if (playerCount <= 5) return 'spacious';
  if (playerCount <= 8) return 'balanced';
  return 'crowded';
}

function NotesTagIcon({ className = 'h-3 w-3' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M3 2.5h7.5L13 5v8.5H3V2.5Z" />
      <path d="M5.5 7h5M5.5 10h3.5" />
    </svg>
  );
}

function HostCrownIcon({ className = 'h-3 w-3' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="currentColor"
      className={className}
      aria-label="Host"
    >
      <path d="M2 12.5h12v1.2H2v-1.2Zm0-1.3L1.4 5.2l3.4 2.4L8 3.2l3.2 4.4 3.4-2.4-.6 6H2Z" />
    </svg>
  );
}

export function getStripRingClasses(
  stripRing: PlayerStripRing | undefined,
  isSelf: boolean,
  alive: boolean,
): { ringClass: string; dashedRingClass: string } {
  if (isSelf) {
    return {
      ringClass: alive ? 'ring-2 ring-gold-bright' : 'ring-1 ring-gold-seal/60',
      dashedRingClass: '',
    };
  }
  if (!stripRing || stripRing.style === 'none') {
    return { ringClass: '', dashedRingClass: '' };
  }
  if (stripRing.style === 'solid') {
    const color =
      stripRing.house === 'LOTUS'
        ? 'ring-2 ring-sky-400'
        : stripRing.house === 'CRANE'
          ? 'ring-2 ring-rose-400'
          : stripRing.house === 'RONIN'
            ? 'ring-2 ring-purple-400'
            : 'ring-2 ring-gold-bright';
    return { ringClass: color, dashedRingClass: '' };
  }
  // dashed = only you know something about this player
  const dashedColor =
    stripRing.house === 'LOTUS'
      ? 'border-sky-400'
      : stripRing.house === 'CRANE'
        ? 'border-rose-400'
        : stripRing.house === 'RONIN'
          ? 'border-purple-400'
          : 'border-gold-bright';
  return { ringClass: '', dashedRingClass: dashedColor };
}

export function StandeeFigure({
  standeeIndex,
  alive,
  sizeClass,
  shape = 'square',
  ringClass = '',
  dashedRingClass = '',
  showDeadCross = false,
}: {
  standeeIndex: number;
  alive: boolean;
  sizeClass: string;
  shape?: 'square' | 'circle';
  ringClass?: string;
  dashedRingClass?: string;
  showDeadCross?: boolean;
}) {
  const artBase = getStandeeArtBase(standeeIndex);
  const shapeClass = shape === 'circle' ? 'rounded-full' : 'rounded-lg';

  return (
    <div
      data-testid="standee-washi-backing"
      className={`relative flex shrink-0 items-center justify-center transition-colors ${sizeClass}`}
    >
      <div
        className={`relative flex h-full w-full items-center justify-center overflow-hidden border p-0.5 ${shapeClass} ${
          alive
            ? 'border-washi-edge bg-washi-base shadow-[inset_0_1px_2px_rgba(255,255,255,0.45),0_2px_6px_rgba(6,11,20,0.45)]'
            : 'border-washi-edge/50 bg-washi-base/45 opacity-45 grayscale'
        } ${ringClass}`}
      >
        <motion.img
          src={`${artBase}-320.webp`}
          srcSet={buildResponsiveSrcSet(artBase)}
          sizes="(max-width: 768px) 48px, 96px"
          alt=""
          data-testid={alive ? 'standee-alive' : 'standee-dead'}
          initial={false}
          animate={
            alive
              ? { rotate: 0, x: 0, y: 0, scale: 1, opacity: 1 }
              : { rotate: -82, x: 0, y: 2, scale: 0.86, opacity: 0.85 }
          }
          transition={{ duration: 0.42, ease: 'easeInOut' }}
          style={{ transformOrigin: '50% 50%' }}
          className="h-full w-full object-contain drop-shadow-[0_1px_2px_rgba(23,35,54,0.45)]"
        />
      </div>
      {dashedRingClass && (
        <span
          aria-hidden="true"
          data-testid="standee-dashed-ring"
          className={`pointer-events-none absolute -inset-[3px] border-2 border-dashed ${shapeClass} ${dashedRingClass}`}
        />
      )}
      {!alive && showDeadCross && (
        <span
          aria-label="Out"
          className="pointer-events-none absolute -right-0.5 -bottom-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full border border-night-deep bg-seal-crimson text-[9px] font-black leading-none text-moon-cream shadow"
        >
          ×
        </span>
      )}
    </div>
  );
}

/**
 * Compact 1-row player strip shown at the top of the table on phones (< 768px)
 * and tablets/small laptops (768–1279px) whenever focus mode hides the seat ring/grid.
 * Never wraps, never scrolls; tapping any player opens their seat notes modal.
 */
function FocusPlayerStrip({
  players,
  selfId,
  phase,
  waitingOnPlayerIds,
  activeActorId,
  highlightedTargetIds,
  notesByPlayerId,
  isPhone,
  isNarrowPhone,
  onOpenNotes,
}: {
  players: PublicPlayerView[];
  selfId: string | null;
  phase?: GamePhase;
  waitingOnPlayerIds?: readonly string[];
  activeActorId?: string | null;
  highlightedTargetIds: ReadonlySet<string>;
  notesByPlayerId?: Readonly<Record<string, SeatNotesSummary>>;
  isPhone: boolean;
  isNarrowPhone: boolean;
  onOpenNotes?: (playerId: string) => void;
}) {
  const waitingSet = new Set(waitingOnPlayerIds ?? []);
  const isDraftPhase = phase === 'DRAFT_PICK_1' || phase === 'DRAFT_PICK_2';
  const isHouseView = phase === 'HOUSE_VIEW';
  const crowdedPhone = isPhone && players.length >= 9 && isNarrowPhone;

  const discSizeClass = !isPhone
    ? 'h-12 w-12'
    : crowdedPhone
      ? 'h-[30px] w-[30px]'
      : 'h-[38px] w-[38px]';

  const nameClass = !isPhone
    ? 'text-[14px] leading-[1.12]'
    : crowdedPhone
      ? 'text-[11px] leading-[1.08]'
      : 'text-[12px] leading-[1.1]';

  const statusClass = !isPhone
    ? 'text-[10.5px]'
    : crowdedPhone
      ? 'text-[9px]'
      : 'text-[10px]';

  return (
    <div
      data-testid="focus-player-strip"
      style={{
        gridTemplateColumns: `repeat(${Math.max(1, players.length)}, minmax(0, 1fr))`,
      }}
      className="mb-1.5 grid w-full shrink-0 items-start gap-1 overflow-hidden px-0.5 md:mb-2 md:max-w-3xl md:gap-2"
    >
      {players.map((p) => {
        const isSelf = p.id === selfId;
        const isTargeted = highlightedTargetIds.has(p.id);
        const isActor = p.id === activeActorId && !isDraftPhase && !isHouseView;
        const isWaiting = waitingSet.has(p.id);

        let statusText = '';
        let statusTone = 'text-moon-dim';
        if (!p.alive) {
          statusText = 'out';
          statusTone = 'text-rose-300';
        } else if (isTargeted) {
          statusText = 'target';
          statusTone = 'text-rose-300 font-bold';
        } else if (isDraftPhase && waitingOnPlayerIds !== undefined) {
          if (isWaiting) {
            statusText = 'picking…';
            statusTone = 'text-gold-bright font-semibold';
          } else {
            statusText = 'picked ✓';
            statusTone = 'text-emerald-300 font-semibold';
          }
        } else if (isHouseView && waitingOnPlayerIds !== undefined) {
          if (!isWaiting) {
            statusText = 'ready ✓';
            statusTone = 'text-emerald-300 font-semibold';
          } else if (isSelf) {
            statusText = 'you';
            statusTone = 'text-gold-bright font-semibold';
          }
        } else if (isActor) {
          statusText = 'playing';
          statusTone = 'text-sky-300 font-semibold';
        } else if (isSelf) {
          statusText = 'you';
          statusTone = 'text-gold-bright font-semibold';
        }

        const intelRing = notesByPlayerId?.[p.id]?.stripRing;
        const intelClasses = getStripRingClasses(intelRing, isSelf, p.alive);
        const hasIntelRing =
          isSelf || (intelRing !== undefined && intelRing.style !== 'none');

        const ringClass = hasIntelRing
          ? intelClasses.ringClass
          : !p.alive
            ? ''
            : isTargeted
              ? 'ring-2 ring-seal-crimson'
              : isActor
                ? 'ring-2 ring-sky-400'
                : isDraftPhase && isWaiting
                  ? 'ring-2 ring-gold-seal/85'
                  : '';
        const dashedRingClass = hasIntelRing ? intelClasses.dashedRingClass : '';
        const ringStyleAttr = isSelf
          ? 'solid'
          : (intelRing?.style ?? 'none');
        const ringColorAttr = isSelf
          ? 'GOLD'
          : intelRing?.style && intelRing.style !== 'none'
            ? (intelRing.house ?? 'GOLD')
            : 'NONE';

        return (
          <button
            key={p.id}
            type="button"
            data-testid={`strip-player-${p.seat}`}
            data-ring-style={ringStyleAttr}
            data-ring-color={ringColorAttr}
            onClick={() => onOpenNotes?.(p.id)}
            className="flex min-w-0 flex-col items-center gap-0.5 rounded-lg px-0.5 py-0.5 text-center transition hover:bg-night-slate/45 active:scale-95"
          >
            <StandeeFigure
              standeeIndex={p.avatarStandee ? p.avatarStandee - 1 : p.seat}
              alive={p.alive}
              sizeClass={discSizeClass}
              shape="circle"
              ringClass={ringClass}
              dashedRingClass={dashedRingClass}
              showDeadCross
            />
            <span
              data-testid={`strip-player-name-${p.seat}`}
              className={`w-full break-words font-sans font-bold ${nameClass} ${
                !p.alive ? 'text-moon-muted/75 line-through' : 'text-moon-cream'
              }`}
            >
              {p.name}
            </span>
            {statusText && (
              <span
                data-testid={`strip-player-status-${p.seat}`}
                className={`leading-none whitespace-nowrap ${statusClass} ${statusTone}`}
              >
                {statusText}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Wolvesville / ONUW style phone seat chip:
 * - Full-width readable name on its own line (>= 13px bold, up to 2 lines, never truncated to "…")
 * - Compact metadata row underneath (alive/connected dot, #seat, honor, host crown icon, notes icon)
 * - "You" = gold outline, "Host" = crown icon (zero text tags)
 * - Revealed House / played cards shown as one compact row of icon badges (never stacked text blocks)
 */
function PhoneSeatChip({
  player,
  isSelf,
  isHost,
  isActor,
  isTargeted,
  isSelectable,
  isSelected,
  notes,
  ultraCompact = false,
  onSelect,
  onOpenNotes,
}: {
  player: PublicPlayerView;
  isSelf: boolean;
  isHost: boolean;
  isActor: boolean;
  isTargeted: boolean;
  isSelectable: boolean;
  isSelected: boolean;
  notes?: SeatNotesSummary;
  ultraCompact?: boolean;
  onSelect?: () => void;
  onOpenNotes?: () => void;
}) {
  const borderClass = isSelected
    ? isSelf
      ? 'border-seal-crimson ring-2 ring-seal-crimson bg-seal-crimson/25'
      : 'border-gold-bright ring-2 ring-gold-seal bg-night-mist/95'
    : isSelectable
      ? 'border-gold-seal/80 bg-night-slate/92 hover:bg-night-mist/95 cursor-pointer'
      : isTargeted
        ? 'border-seal-crimson ring-2 ring-seal-crimson/70 bg-night-indigo/95'
        : isActor
          ? 'border-sky-400/80 ring-2 ring-sky-400/50 bg-night-slate/95'
          : !player.alive
            ? 'border-night-rim/40 bg-night-deep/85 opacity-75'
            : isSelf
              ? 'border-gold-bright ring-1 ring-gold-seal/80 bg-night-slate/92'
              : 'border-night-rim/65 bg-night-slate/88';

  const hasIconBadges =
    Boolean(player.revealedHouse) ||
    player.playedCards.length > 0 ||
    Boolean(notes?.guess);

  const handleClick = () => {
    if (isSelectable) {
      onSelect?.();
    } else {
      onOpenNotes?.();
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={handleClick}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleClick();
        }
      }}
      data-testid={`mobile-seat-${player.seat}`}
      className={`paper-sheet relative flex w-full cursor-pointer items-center rounded-xl border text-left backdrop-blur-md transition ${
        ultraCompact ? 'gap-1.5 px-1.5 py-1' : 'gap-2 px-2 py-1.5'
      } ${borderClass}`}
    >
      <StandeeFigure
        standeeIndex={
          player.avatarStandee ? player.avatarStandee - 1 : player.seat
        }
        alive={player.alive}
        sizeClass={ultraCompact ? 'h-6 w-6' : 'h-[38px] w-[38px]'}
        shape="circle"
        ringClass={
          getStripRingClasses(notes?.stripRing, isSelf, player.alive).ringClass
        }
        dashedRingClass={
          getStripRingClasses(notes?.stripRing, isSelf, player.alive)
            .dashedRingClass
        }
      />

      <div className="flex min-w-0 flex-1 flex-col justify-between gap-0.5">
        {/* Line 1: Full-width player name (>= 13px bold, up to 2 lines, never "…" for <= 14 chars) */}
        <div
          data-testid={`phone-seat-name-${player.seat}`}
          className={`w-full break-words text-[13px] font-bold leading-[1.15] ${
            !player.alive ? 'text-moon-muted line-through' : 'text-moon-cream'
          }`}
        >
          {player.name}
        </div>

        {/* Line 2: Compact metadata row — dot, #seat, honor, host crown, notes icon */}
        <div className="flex w-full items-center justify-between gap-1 text-[10px]">
          <div className="flex items-center gap-1">
            <span
              aria-hidden="true"
              className={`h-2 w-2 shrink-0 rounded-full ${
                !player.alive
                  ? 'bg-seal-crimson'
                  : player.connected
                    ? 'bg-emerald-400'
                    : 'bg-moon-dim/60'
              }`}
            />
            {!ultraCompact && (
              <span className="font-mono text-moon-dim">#{player.seat + 1}</span>
            )}
            <span className="inline-flex items-center gap-0.5 font-bold text-gold-bright">
              <ShurikenTokenIcon className="h-2.5 w-2.5" />
              {player.tokenCount}
            </span>
            {isHost && (
              <HostCrownIcon className="h-3 w-3 shrink-0 text-gold-bright" />
            )}
            {player.finalScore !== null && (
              <span className="font-bold text-emerald-200">{player.finalScore}p</span>
            )}
          </div>

          {/* Compact icon badges inline when ultraCompact, or notes button */}
          <div className="flex items-center gap-1">
            {ultraCompact && player.revealedHouse && (
              <span
                title={formatHouse(player.revealedHouse)}
                className={`inline-flex items-center gap-0.5 rounded border px-1 py-px text-[9px] font-bold ${houseBadgeClass(player.revealedHouse)}`}
              >
                <HouseIcon house={player.revealedHouse.house} className="h-2.5 w-2.5" />
                {player.revealedHouse.rank ?? 'R'}
              </span>
            )}
            {onOpenNotes && (
              <button
                type="button"
                aria-label={`Notes and guess for ${player.name}`}
                data-testid={`mobile-seat-notes-btn-${player.seat}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenNotes();
                }}
                className={`flex h-4 w-4 items-center justify-center rounded border transition ${
                  notes?.hasPrivateIntel
                    ? 'border-gold-seal/70 bg-gold-seal/20 text-gold-bright'
                    : notes?.hasAnyNote
                      ? 'border-night-rim bg-night-mist/80 text-moon-cream'
                      : 'border-night-rim/50 bg-night-deep/55 text-moon-dim'
                }`}
              >
                <NotesTagIcon className="h-2.5 w-2.5" />
              </button>
            )}
          </div>
        </div>

        {/* Optional Row 3 (non-ultraCompact): single horizontal row of small icon badges only (never stacked text!) */}
        {!ultraCompact && hasIconBadges && (
          <div className="flex flex-nowrap items-center gap-1 overflow-hidden">
            {player.revealedHouse && (
              <span
                title={formatHouse(player.revealedHouse)}
                className={`inline-flex shrink-0 items-center gap-0.5 rounded border px-1 py-px text-[9px] font-bold ${houseBadgeClass(player.revealedHouse)}`}
              >
                <HouseIcon house={player.revealedHouse.house} className="h-2.5 w-2.5" />
                {player.revealedHouse.rank ?? 'R'}
              </span>
            )}
            {player.playedCards.map((c) => {
              const style = CATEGORY_STYLES[c.category];
              return (
                <span
                  key={c.id}
                  title={formatCardLabel(c)}
                  className={`inline-flex shrink-0 items-center gap-0.5 rounded border px-1 py-px text-[9px] font-bold ${style.badge}`}
                >
                  <CategoryIcon category={c.category} className="h-2.5 w-2.5" />
                  {c.initiative !== null ? `#${c.initiative}` : ''}
                </span>
              );
            })}
            {notes?.guess && (
              <span
                className={`inline-flex shrink-0 items-center rounded border px-1 py-px text-[9px] font-bold ${guessBadgeClass(notes.guess)}`}
              >
                {formatGuessLabel(notes.guess)}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function DesktopSeatBadge({
  player,
  isSelf,
  isHost,
  isActor,
  isTargeted,
  isSelectable,
  isSelected,
  draftStatus,
  notes,
  onSelect,
  onOpenNotes,
  widthPx,
  compactHeight = false,
}: {
  player: PublicPlayerView;
  isSelf: boolean;
  isHost: boolean;
  isActor: boolean;
  isTargeted: boolean;
  isSelectable: boolean;
  isSelected: boolean;
  draftStatus?: 'picking' | 'done' | null;
  notes?: SeatNotesSummary;
  onSelect?: () => void;
  onOpenNotes?: () => void;
  widthPx: number;
  compactHeight?: boolean;
}) {
  const borderClass = isSelected
    ? isSelf
      ? 'border-seal-crimson ring-2 ring-seal-crimson bg-seal-crimson/25'
      : 'border-gold-bright ring-2 ring-gold-seal bg-night-mist/95'
    : isSelectable
      ? 'border-gold-bright/90 ring-2 ring-gold-seal/70 bg-night-slate/95 hover:bg-night-mist/95 cursor-pointer shadow-[0_0_16px_rgba(200,162,86,0.35)]'
      : isTargeted
        ? 'border-seal-crimson ring-2 ring-seal-crimson/70 bg-night-indigo/95'
        : isActor
          ? 'border-sky-400/80 ring-2 ring-sky-400/50 bg-night-slate/95'
          : draftStatus === 'picking'
            ? 'border-gold-bright ring-2 ring-gold-seal/80 bg-night-slate/94'
            : !player.alive
              ? 'border-night-rim/40 bg-night-deep/85 opacity-75'
              : isSelf
                ? 'border-gold-bright/80 ring-1 ring-gold-seal/70 bg-night-slate/92'
                : 'border-night-rim/65 bg-night-slate/88';

  const showInlineDesktopNotes = Boolean(
    notes && (notes.privateNotes.length > 0 || notes.guess !== null),
  );

  const standeeClass = compactHeight
    ? 'h-7 w-7 lg:h-8 lg:w-8'
    : widthPx >= 190
      ? 'h-12 w-12 2xl:h-15 2xl:w-15'
      : widthPx >= 150
        ? 'h-10 w-10'
        : 'h-8 w-8';

  return (
    <div
      role={isSelectable ? 'button' : undefined}
      tabIndex={isSelectable ? 0 : undefined}
      onClick={() => {
        if (isSelectable) onSelect?.();
      }}
      onKeyDown={(e) => {
        if (isSelectable && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onSelect?.();
        }
      }}
      style={{ width: `${widthPx}px` }}
      data-testid={`desktop-seat-${player.seat}`}
      className={`paper-sheet relative flex items-center rounded-xl border text-left backdrop-blur-md transition ${
        compactHeight ? 'gap-1.5 px-1.5 py-1' : 'gap-2 p-1.5 lg:p-2'
      } ${borderClass}`}
    >
      <StandeeFigure
        standeeIndex={
          player.avatarStandee ? player.avatarStandee - 1 : player.seat
        }
        alive={player.alive}
        sizeClass={standeeClass}
      />

      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-1">
          <div className="flex min-w-0 items-center gap-1">
            <span
              title={player.connected ? 'Connected' : 'Disconnected'}
              className={`h-2 w-2 shrink-0 rounded-full ${
                !player.alive
                  ? 'bg-seal-crimson'
                  : player.connected
                    ? 'bg-emerald-400'
                    : 'bg-moon-dim/60'
              }`}
            />
            <span
              className={`truncate font-bold text-moon-cream ${
                compactHeight ? 'text-[11px]' : 'text-xs lg:text-[13px]'
              }`}
            >
              {player.name}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {isHost && (
              <HostCrownIcon className="h-3 w-3 shrink-0 text-gold-bright" />
            )}
            <span className="hidden font-mono text-[0.58rem] text-moon-dim lg:inline">
              #{player.seat + 1}
            </span>
            {onOpenNotes && (
              <button
                type="button"
                aria-label={`Notes and guess for ${player.name}`}
                data-testid={`desktop-seat-notes-btn-${player.seat}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenNotes();
                }}
                className={`flex h-5 w-5 items-center justify-center rounded border transition ${
                  notes?.hasPrivateIntel
                    ? 'border-gold-seal/70 bg-gold-seal/20 text-gold-bright hover:bg-gold-seal/35'
                    : notes?.hasAnyNote
                      ? 'border-night-rim bg-night-mist/80 text-moon-cream hover:border-gold-seal/60'
                      : 'border-night-rim/50 bg-night-deep/55 text-moon-dim hover:border-gold-seal/60 hover:text-moon-cream'
                }`}
              >
                <NotesTagIcon className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[0.6rem]">
          {!player.alive && (
            <span className="rounded bg-seal-crimson/40 px-1 py-px font-semibold text-moon-cream ring-1 ring-seal-crimson/70">
              Fallen
            </span>
          )}
          <motion.span
            key={player.tokenCount}
            initial={{ scale: 1.35 }}
            animate={{ scale: 1 }}
            transition={{ duration: 0.25 }}
            title="Honor tokens"
            className="inline-flex items-center gap-0.5 rounded border border-gold-seal/40 bg-night-deep/65 px-1 py-px font-bold text-gold-bright"
          >
            <ShurikenTokenIcon className="h-2.5 w-2.5" />
            {player.tokenCount}
          </motion.span>

          {draftStatus === 'picking' && (
            <span
              data-testid={`desktop-seat-draft-status-${player.seat}`}
              className="rounded border border-gold-seal/65 bg-gold-seal/20 px-1 py-px text-[0.55rem] font-bold text-gold-bright"
            >
              picking…
            </span>
          )}
          {draftStatus === 'done' && (
            <span
              data-testid={`desktop-seat-draft-status-${player.seat}`}
              className="rounded border border-emerald-400/45 bg-emerald-500/15 px-1 py-px text-[0.55rem] font-bold text-emerald-200"
            >
              done ✓
            </span>
          )}

          {player.revealedHouse && (
            <span
              className={`inline-flex items-center gap-0.5 rounded border px-1 py-px font-semibold ${houseBadgeClass(player.revealedHouse)}`}
            >
              <HouseIcon house={player.revealedHouse.house} className="h-2.5 w-2.5" />
              {formatHouse(player.revealedHouse)}
            </span>
          )}

          {player.playedCards.map((c) => {
            const style = CATEGORY_STYLES[c.category];
            return (
              <span
                key={c.id}
                title={formatCardLabel(c)}
                className={`inline-flex items-center gap-0.5 rounded border px-1 py-px text-[0.55rem] font-semibold ${style.badge}`}
              >
                <CategoryIcon category={c.category} className="h-2.5 w-2.5" />
                {c.initiative !== null ? `#${c.initiative}` : c.name}
              </span>
            );
          })}

          {player.finalScore !== null && (
            <span className="rounded bg-emerald-500/25 px-1.5 py-px font-bold text-emerald-100">
              {player.finalScore} pts
            </span>
          )}
        </div>

        {/* Inline seat notes ONLY when there is private intel or a guess tag */}
        {showInlineDesktopNotes && notes && (
          <div
            data-testid={`desktop-seat-notes-${player.seat}`}
            className="mt-0.5 space-y-0.5 border-t border-night-rim/45 pt-0.5 text-[0.56rem] leading-tight"
          >
            {notes.guess && (
              <div className="flex items-center gap-1">
                <span
                  className={`inline-flex items-center gap-0.5 rounded border px-1 py-px font-bold ${guessBadgeClass(notes.guess)}`}
                >
                  <HouseIcon house={notes.guess} className="h-2.5 w-2.5" />
                  {formatGuessLabel(notes.guess)}
                </span>
              </div>
            )}
            {notes.privateNotes.slice(0, compactHeight ? 1 : 2).map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center gap-1 text-moon-cream"
              >
                <span className="rounded border border-gold-seal/65 bg-gold-seal/20 px-1 py-px text-[0.46rem] font-extrabold uppercase tracking-wider text-gold-bright">
                  Private
                </span>
                <span className="truncate font-semibold">{item.text}</span>
                {item.staleAfterSwap && (
                  <span className="rounded bg-seal-crimson/40 px-1 py-px text-[0.46rem] font-semibold text-moon-cream">
                    before swap
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

interface ComputedRingLayout {
  seatW: number;
  compactHeight: boolean;
  seats: Array<{ player: PublicPlayerView; leftPx: number; topPx: number }>;
  centerMaxW: number;
  centerMaxH: number;
}

/**
 * Computes exact pixel positions for 4..11 seats around an elliptical ring inside (W x H),
 * plus the largest centered prompt box (centerMaxW x centerMaxH) guaranteed NOT to overlap
 * any seat card on any laptop/desktop aspect ratio (1024x768, 1280x720, 1366x768, 1536x720, 1920x1080).
 */
function computePixelRingLayout(
  players: PublicPlayerView[],
  selfId: string | null,
  containerW: number,
  containerH: number,
): ComputedRingLayout {
  const n = players.length;
  const tier = getDesktopSeatTier(n);
  const compactHeight = containerH < 560 || (n >= 9 && containerH < 640);

  const seatW =
    tier === 'spacious'
      ? Math.min(220, Math.max(145, Math.floor(containerW * 0.19)))
      : tier === 'balanced'
        ? Math.min(195, Math.max(132, Math.floor(containerW * 0.165)))
        : Math.min(168, Math.max(122, Math.floor(containerW * 0.14)));

  // Upper bound on rendered seat height (accounting for compact notes/badges)
  const seatH = compactHeight ? 56 : tier === 'crowded' ? 72 : 80;
  const padX = 10;
  const padY = 6;

  const rx = Math.max(90, containerW / 2 - seatW / 2 - padX);
  const ry = Math.max(90, containerH / 2 - seatH / 2 - padY);
  const cx = containerW / 2;
  const cy = containerH / 2;

  const selfIdx = selfId ? players.findIndex((p) => p.id === selfId) : -1;
  const offset = selfIdx >= 0 ? selfIdx : 0;

  const seats = players.map((player, i) => {
    const rel = (i - offset + n) % n;
    const angle = Math.PI / 2 + (rel / Math.max(1, n)) * Math.PI * 2;
    return {
      player,
      leftPx: cx + rx * Math.cos(angle),
      topPx: cy + ry * Math.sin(angle),
    };
  });

  // Start with the clear inner box between top/bottom and left/right seats, then trim against diagonal seats
  const gap = 10;
  let maxHalfW = Math.min(310, Math.max(165, rx - seatW / 2 - gap));
  let maxHalfH = Math.min(285, Math.max(140, ry - seatH / 2 - gap));

  // Trim horizontally or vertically against every seat so zero corners ever touch
  for (const s of seats) {
    const dx = Math.abs(s.leftPx - cx);
    const dy = Math.abs(s.topPx - cy);
    const neededX = dx - seatW / 2 - gap;
    const neededY = dy - seatH / 2 - gap;
    // If this seat intrudes into BOTH horizontal and vertical bands of the current box, trim the tighter axis
    if (neededX < maxHalfW && neededY < maxHalfH) {
      // Favor keeping vertical space when horizontal space is plentiful (wide screens like 1536x720)
      if (neededX >= 155 && (containerW / Math.max(1, containerH) > 1.5 || neededX >= neededY)) {
        maxHalfW = Math.max(150, neededX);
      } else if (neededY >= 120) {
        maxHalfH = Math.max(120, neededY);
      } else if (neededX >= 140) {
        maxHalfW = Math.max(140, neededX);
      }
    }
  }

  return {
    seatW,
    compactHeight,
    seats,
    centerMaxW: Math.round(maxHalfW * 2),
    centerMaxH: Math.round(maxHalfH * 2),
  };
}

export function SeatTable({
  players,
  selfId,
  hostId,
  phase,
  waitingOnPlayerIds,
  focusMode = false,
  activeActorId = null,
  highlightedTargetIds = [],
  selectableTargetIds = [],
  selectedTargetIds = [],
  notesByPlayerId = {},
  onSelectSeat,
  onOpenSeatNotes,
  centerContent,
}: SeatTableProps) {
  const isPhone = useMediaQuery('(max-width: 767px)');
  const isNarrowPhone = useMediaQuery('(max-width: 399px)');
  const isTightPhoneHeight = useMediaQuery('(max-height: 660px)');

  const containerRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState<{ w: number; h: number }>(() => {
    if (typeof window === 'undefined') return { w: 1000, h: 560 };
    return {
      w: Math.max(320, window.innerWidth >= 1024 ? window.innerWidth - 270 : window.innerWidth),
      h: Math.max(360, window.innerHeight - 170),
    };
  });

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w > 0 && h > 0) {
        setSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
      }
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const highlightedSet = new Set(highlightedTargetIds);
  const selectableSet = new Set(selectableTargetIds);
  const selectedSet = new Set(selectedTargetIds);

  const ringLayout = computePixelRingLayout(players, selfId, size.w, size.h);

  // Phone seat columns: 2 cols below 400px for <=8 players; 3 cols for 9-11 players or >=400px
  const phoneUseTwoCols = isNarrowPhone && players.length <= 8;
  const phoneUltraCompact = players.length >= 9 || (isTightPhoneHeight && players.length >= 7);

  const isDraftPhase = phase === 'DRAFT_PICK_1' || phase === 'DRAFT_PICK_2';
  const isDawnOrOver =
    phase === 'HOUSE_REVEAL' || phase === 'SCORING' || phase === 'GAME_OVER';
  const waitingSet = new Set(waitingOnPlayerIds ?? []);

  // Focus mode hides seat grid on phones AND hides seat ring on tablet / mid-width laptops (768-1279px),
  // showing the compact 1-row player strip across the top so players ALWAYS stay visible!
  // (Dawn and Game Over already render all players in their own grid/standings.)
  if (focusMode) {
    return (
      <div
        ref={containerRef}
        data-testid="seat-table-container"
        data-focus-mode="true"
        className="relative z-10 flex min-h-0 flex-1 flex-col overflow-hidden px-2 py-1 md:items-center md:px-4 md:py-2"
      >
        {!isDawnOrOver && (
          <FocusPlayerStrip
            players={players}
            selfId={selfId}
            phase={phase}
            waitingOnPlayerIds={waitingOnPlayerIds}
            activeActorId={activeActorId}
            highlightedTargetIds={highlightedSet}
            notesByPlayerId={notesByPlayerId}
            isPhone={isPhone}
            isNarrowPhone={isNarrowPhone}
            onOpenNotes={onOpenSeatNotes}
          />
        )}
        <div
          data-testid="table-center-panel"
          className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col overflow-hidden"
        >
          {centerContent}
        </div>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      data-testid="seat-table-container"
      data-focus-mode="false"
      className="relative z-10 flex min-h-0 flex-1 flex-col overflow-hidden px-2 py-1.5 md:block md:p-0"
    >
      {/* Phone waiting layout (< md): readable full-width names, zero inner scrollbar, fits 100dvh */}
      {isPhone && (
        <div
          data-testid="phone-seat-grid"
          data-compact={phoneUltraCompact ? 'ultra' : 'standard'}
          className={`mb-1.5 grid shrink-0 gap-1.5 md:hidden ${
            phoneUseTwoCols ? 'grid-cols-2' : 'grid-cols-3'
          }`}
        >
          {players.map((p) => (
            <PhoneSeatChip
              key={p.id}
              player={p}
              isSelf={p.id === selfId}
              isHost={p.id === hostId}
              isActor={p.id === activeActorId}
              isTargeted={highlightedSet.has(p.id)}
              isSelectable={selectableSet.has(p.id)}
              isSelected={selectedSet.has(p.id)}
              notes={notesByPlayerId[p.id]}
              ultraCompact={phoneUltraCompact}
              onSelect={() => onSelectSeat?.(p.id)}
              onOpenNotes={() => onOpenSeatNotes?.(p.id)}
            />
          ))}
        </div>
      )}

      {/* Tablet / Laptop / Desktop layout (md+): pixel-exact non-overlapping elliptical seat ring */}
      {!isPhone && (
        <div
          data-testid="desktop-seat-ring"
          className="pointer-events-none absolute inset-0"
        >
          <div
            aria-hidden="true"
            className="absolute left-1/2 top-1/2 h-[74%] w-[78%] -translate-x-1/2 -translate-y-1/2 rounded-full border border-gold-seal/25 bg-night-deep/25 shadow-inner"
          />

          {ringLayout.seats.map(({ player, leftPx, topPx }) => (
            <div
              key={player.id}
              style={{
                left: `${Math.round(leftPx)}px`,
                top: `${Math.round(topPx)}px`,
              }}
              className="pointer-events-auto absolute z-10 -translate-x-1/2 -translate-y-1/2"
            >
              <DesktopSeatBadge
                player={player}
                isSelf={player.id === selfId}
                isHost={player.id === hostId}
                isActor={player.id === activeActorId}
                isTargeted={highlightedSet.has(player.id)}
                isSelectable={selectableSet.has(player.id)}
                isSelected={selectedSet.has(player.id)}
                draftStatus={
                  isDraftPhase && waitingOnPlayerIds !== undefined
                    ? waitingSet.has(player.id)
                      ? 'picking'
                      : 'done'
                    : null
                }
                notes={notesByPlayerId[player.id]}
                widthPx={ringLayout.seatW}
                compactHeight={ringLayout.compactHeight}
                onSelect={() => onSelectSeat?.(player.id)}
                onOpenNotes={() => onOpenSeatNotes?.(player.id)}
              />
            </div>
          ))}
        </div>
      )}

      {/* Center Action Panel */}
      <div
        data-testid="table-center-panel"
        style={
          !isPhone
            ? {
                width: `${ringLayout.centerMaxW}px`,
                height: `${ringLayout.centerMaxH}px`,
                maxHeight: `${ringLayout.centerMaxH}px`,
              }
            : undefined
        }
        className={
          isPhone
            ? 'mx-auto flex min-h-0 w-full flex-1 flex-col justify-start overflow-hidden'
            : 'absolute left-1/2 top-1/2 z-20 flex -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden'
        }
      >
        {centerContent}
      </div>
    </div>
  );
}
