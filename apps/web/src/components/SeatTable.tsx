import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { motion } from 'motion/react';
import type { GamePhase, PublicPlayerView } from '@notn/shared';
import { useMediaQuery } from '../hooks/useMediaQuery.js';
import {
  formatGuessLabel,
  formatHouseShort,
  guessBadgeClass,
  houseDotColorClass,
  houseTextColorClass,
  type HouseIntelBadge,
  type SeatNotesSummary,
} from '../lib/seat-notes.js';
import {
  buildResponsiveSrcSet,
  CATEGORY_STYLES,
  formatCardLabel,
  getStandeeArtBase,
} from '../lib/theme.js';
import {
  CategoryIcon,
  CrossedEyeIcon,
  HouseIcon,
  OpenEyeIcon,
  ShurikenTokenIcon,
} from './PhaseIcon.js';

export interface CenterBoxBounds {
  maxW: number;
  maxH: number;
}

export const CenterBoxContext = createContext<CenterBoxBounds | null>(null);

export function useCenterBoxBounds(): CenterBoxBounds | null {
  return useContext(CenterBoxContext);
}

const ACTING_GLOW_SHADOW =
  '0 0 0 3px rgba(221,192,125,0.2), 0 0 14px 3px rgba(221,192,125,0.55)';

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

type PlayerStatusKind = 'out' | 'acting' | 'target' | 'deciding' | 'idle';

function resolvePlayerStatus(opts: {
  alive: boolean;
  isActor: boolean;
  isTargeted: boolean;
  isDeciding: boolean;
}): PlayerStatusKind {
  if (!opts.alive) return 'out';
  if (opts.isTargeted) return 'target';
  if (opts.isActor) return 'acting';
  if (opts.isDeciding) return 'deciding';
  return 'idle';
}

function buildSeatAriaLabel(opts: {
  player: PublicPlayerView;
  isSelf: boolean;
  status: PlayerStatusKind;
  houseIntel: HouseIntelBadge | null;
}): string {
  const parts: string[] = [opts.player.name];
  if (opts.isSelf) parts.push('you');
  if (opts.status === 'out') parts.push('out');
  else if (opts.status === 'acting') parts.push('playing');
  else if (opts.status === 'target') parts.push('target');
  else if (opts.status === 'deciding') parts.push('still choosing');

  if (opts.houseIntel) {
    parts.push(formatHouseShort(opts.houseIntel.houseCard));
    parts.push(
      opts.houseIntel.visibility === 'public'
        ? 'everyone knows'
        : 'only you know',
    );
  }
  if (opts.player.playedCards.length > 0) {
    parts.push(
      `played ${opts.player.playedCards.map((c) => formatCardLabel(c)).join(', ')}`,
    );
  }
  return parts.join(', ');
}

function HouseEyeBadge({
  seat,
  intel,
  compact = false,
  size = 'strip',
}: {
  seat: number;
  intel: HouseIntelBadge;
  compact?: boolean;
  size?: 'strip' | 'desktop';
}) {
  const colorClass = houseTextColorClass(intel.houseCard.house);
  const EyeIcon =
    intel.visibility === 'public' ? OpenEyeIcon : CrossedEyeIcon;

  if (compact) {
    return (
      <span
        data-testid={`seat-eye-badge-${seat}`}
        data-eye-visibility={intel.visibility}
        data-house={intel.houseCard.house}
        className={`inline-flex max-w-full items-center justify-center gap-0.5 leading-none ${colorClass}`}
      >
        <EyeIcon className="h-[9px] w-[9px] shrink-0" />
        <span
          aria-hidden="true"
          className={`h-[7px] w-[7px] shrink-0 rounded-full ${houseDotColorClass(
            intel.houseCard.house,
          )}`}
        />
        {intel.houseCard.rank !== null && (
          <span className="text-[9px] font-bold leading-none">
            {intel.houseCard.rank}
          </span>
        )}
      </span>
    );
  }

  return (
    <span
      data-testid={`seat-eye-badge-${seat}`}
      data-eye-visibility={intel.visibility}
      data-house={intel.houseCard.house}
      className={`inline-flex max-w-full items-center gap-1 whitespace-nowrap font-bold leading-none ${
        size === 'desktop' ? 'text-[11px]' : 'text-[10px]'
      } ${colorClass}`}
    >
      <EyeIcon
        className={
          size === 'desktop' ? 'h-3 w-3 shrink-0' : 'h-[10px] w-[10px] shrink-0'
        }
      />
      <span>{formatHouseShort(intel.houseCard)}</span>
    </span>
  );
}

function PlayedCardsChips({
  seat,
  cards,
  variant,
}: {
  seat: number;
  cards: PublicPlayerView['playedCards'];
  variant: 'compact-dot' | 'strip' | 'desktop';
}) {
  if (cards.length === 0) return null;
  const shown = cards.slice(0, 3);

  if (variant === 'compact-dot') {
    return (
      <div
        data-testid={`seat-played-cards-${seat}`}
        className="flex items-center justify-center gap-0.5"
      >
        {shown.map((c, idx) => (
          <span
            key={c.id}
            data-testid={`seat-played-card-${seat}-${idx}`}
            data-card-kind={c.kind}
            title={formatCardLabel(c)}
            style={{ backgroundColor: CATEGORY_STYLES[c.category].accentHex }}
            className="h-[6px] w-[6px] shrink-0 rounded-[1.5px]"
          />
        ))}
      </div>
    );
  }

  const chipSize =
    variant === 'desktop' ? 'h-[18px] w-[18px]' : 'h-4 w-4';
  const iconSize = variant === 'desktop' ? 'h-3 w-3' : 'h-2.5 w-2.5';

  return (
    <div
      data-testid={`seat-played-cards-${seat}`}
      className={`flex flex-nowrap items-center gap-1 ${
        variant === 'strip' ? 'justify-center' : 'justify-start'
      }`}
    >
      {shown.map((c, idx) => {
        const style = CATEGORY_STYLES[c.category];
        return (
          <span
            key={c.id}
            data-testid={`seat-played-card-${seat}-${idx}`}
            data-card-kind={c.kind}
            title={formatCardLabel(c)}
            className={`inline-flex shrink-0 items-center justify-center rounded border ${chipSize} ${style.badge}`}
          >
            <CategoryIcon category={c.category} className={iconSize} />
          </span>
        );
      })}
    </div>
  );
}

export function StandeeFigure({
  standeeIndex,
  alive,
  sizeClass,
  shape = 'square',
  ringClass = '',
  glowShadow,
  showDeadCross = false,
  topRightBadge,
}: {
  standeeIndex: number;
  alive: boolean;
  sizeClass: string;
  shape?: 'square' | 'circle';
  ringClass?: string;
  glowShadow?: string;
  showDeadCross?: boolean;
  topRightBadge?: ReactNode;
}) {
  const artBase = getStandeeArtBase(standeeIndex);
  const shapeClass = shape === 'circle' ? 'rounded-full' : 'rounded-lg';

  return (
    <div
      data-testid="standee-washi-backing"
      className={`relative flex shrink-0 items-center justify-center transition-colors ${sizeClass}`}
    >
      <div
        style={glowShadow ? { boxShadow: glowShadow } : undefined}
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
      {topRightBadge && (
        <div className="pointer-events-none absolute -top-1 -right-1 z-10">
          {topRightBadge}
        </div>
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
 * - Status ONLY on rings & dimming (gold+glow = acting, crimson = target, dimmed = deciding, grey+x = out).
 * - Intel ONLY via eye badges (open eye = everyone knows, crossed eye = only you know) + played card chips.
 * - Never wraps columns, never scrolls; tapping any player opens their player bottom sheet.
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
  // Prompt 10 crowded threshold: 7+ players on phones narrower than 400px
  const crowdedPhone = isPhone && players.length >= 7 && isNarrowPhone;

  const discSizeClass = !isPhone
    ? 'h-12 w-12'
    : crowdedPhone
      ? 'h-[28px] w-[28px]'
      : 'h-[38px] w-[38px]';

  const nameClass = !isPhone
    ? 'text-[14px] leading-[1.14] line-clamp-2 [overflow-wrap:anywhere]'
    : crowdedPhone
      ? 'text-[10px] leading-[1.1] truncate'
      : 'text-[12px] leading-[1.12] line-clamp-2 [overflow-wrap:anywhere]';

  return (
    <div
      data-testid="focus-player-strip"
      data-crowded={crowdedPhone ? 'true' : 'false'}
      style={{
        gridTemplateColumns: `repeat(${Math.max(1, players.length)}, minmax(0, 1fr))`,
      }}
      className="mb-1.5 grid w-full shrink-0 items-start gap-1 overflow-hidden px-0.5 md:mb-2 md:max-w-3xl md:gap-2"
    >
      {players.map((p) => {
        const isSelf = p.id === selfId;
        const isTargeted = highlightedTargetIds.has(p.id);
        const isActor = p.id === activeActorId && !isDraftPhase && !isHouseView;
        const isDeciding =
          waitingOnPlayerIds !== undefined && waitingSet.has(p.id);
        const status = resolvePlayerStatus({
          alive: p.alive,
          isActor,
          isTargeted,
          isDeciding,
        });

        const houseIntel = notesByPlayerId?.[p.id]?.houseIntel ?? null;

        const ringClass =
          status === 'acting'
            ? 'ring-2 ring-gold-bright border-gold-bright'
            : status === 'target'
              ? 'ring-2 ring-[#d0505c] border-[#d0505c]'
              : '';
        const glowShadow =
          status === 'acting' ? ACTING_GLOW_SHADOW : undefined;

        const nameColorClass =
          status === 'out'
            ? 'text-moon-muted/75 line-through'
            : status === 'acting'
              ? 'text-gold-bright'
              : status === 'deciding'
                ? 'text-moon-dim'
                : 'text-moon-cream';

        const ariaLabel = buildSeatAriaLabel({
          player: p,
          isSelf,
          status,
          houseIntel,
        });

        return (
          <button
            key={p.id}
            type="button"
            aria-label={ariaLabel}
            data-testid={`strip-player-${p.seat}`}
            data-status={status}
            onClick={() => onOpenNotes?.(p.id)}
            className={`flex min-w-0 flex-col items-center gap-0.5 rounded-lg px-0.5 py-0.5 text-center transition-[opacity,filter,background-color] duration-300 hover:bg-night-slate/45 active:scale-95 ${
              status === 'deciding' ? 'opacity-[0.42] grayscale-[0.85]' : ''
            }`}
          >
            <StandeeFigure
              standeeIndex={p.avatarStandee ? p.avatarStandee - 1 : p.seat}
              alive={p.alive}
              sizeClass={discSizeClass}
              shape="circle"
              ringClass={ringClass}
              glowShadow={glowShadow}
              showDeadCross
            />
            <span
              data-testid={`strip-player-name-${p.seat}`}
              className={`w-full font-sans font-bold ${nameClass} ${nameColorClass}`}
            >
              {p.name}
            </span>
            {isSelf && (
              <span
                data-testid={`strip-player-you-${p.seat}`}
                className={`leading-none font-semibold text-gold-bright ${
                  crowdedPhone ? 'text-[9px]' : 'text-[10px]'
                }`}
              >
                you
              </span>
            )}
            {houseIntel && (
              <HouseEyeBadge
                seat={p.seat}
                intel={houseIntel}
                compact={crowdedPhone}
                size="strip"
              />
            )}
            {p.playedCards.length > 0 && (
              <PlayedCardsChips
                seat={p.seat}
                cards={p.playedCards}
                variant={crowdedPhone ? 'compact-dot' : 'strip'}
              />
            )}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Phone waiting seat chip (< md, when not in focus mode):
 * - Status ring/glow/dimming only (no intel rings).
 * - Eye badge for known House + played card chips.
 */
function PhoneSeatChip({
  player,
  isSelf,
  isHost,
  status,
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
  status: PlayerStatusKind;
  isSelectable: boolean;
  isSelected: boolean;
  notes?: SeatNotesSummary;
  ultraCompact?: boolean;
  onSelect?: () => void;
  onOpenNotes?: () => void;
}) {
  const houseIntel = notes?.houseIntel ?? null;

  const borderClass = isSelected
    ? isSelf
      ? 'border-seal-crimson ring-2 ring-seal-crimson bg-seal-crimson/25'
      : 'border-gold-bright ring-2 ring-gold-seal bg-night-mist/95'
    : isSelectable
      ? 'border-gold-seal/80 bg-night-slate/92 hover:bg-night-mist/95 cursor-pointer'
      : status === 'target'
        ? 'border-[#d0505c] ring-2 ring-[#d0505c] bg-night-indigo/95'
        : status === 'acting'
          ? 'border-gold-bright ring-2 ring-gold-bright bg-night-slate/95'
          : !player.alive
            ? 'border-night-rim/40 bg-night-deep/85 opacity-75'
            : 'border-night-rim/65 bg-night-slate/88';

  const handleClick = () => {
    if (isSelectable) {
      onSelect?.();
    } else {
      onOpenNotes?.();
    }
  };

  const ariaLabel = buildSeatAriaLabel({
    player,
    isSelf,
    status,
    houseIntel,
  });

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={ariaLabel}
      onClick={handleClick}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleClick();
        }
      }}
      style={
        status === 'acting' && !isSelected
          ? { boxShadow: ACTING_GLOW_SHADOW }
          : undefined
      }
      data-testid={`mobile-seat-${player.seat}`}
      data-status={status}
      className={`paper-sheet relative flex w-full cursor-pointer items-center rounded-xl border text-left backdrop-blur-md transition-[opacity,filter,border-color] duration-300 ${
        ultraCompact ? 'gap-1.5 px-1.5 py-1' : 'gap-2 px-2 py-1.5'
      } ${borderClass} ${
        status === 'deciding' ? 'opacity-[0.42] grayscale-[0.85]' : ''
      }`}
    >
      <StandeeFigure
        standeeIndex={
          player.avatarStandee ? player.avatarStandee - 1 : player.seat
        }
        alive={player.alive}
        sizeClass={ultraCompact ? 'h-6 w-6' : 'h-[38px] w-[38px]'}
        shape="circle"
        showDeadCross
      />

      <div className="flex min-w-0 flex-1 flex-col justify-between gap-0.5">
        <div className="flex items-center gap-1">
          <div
            data-testid={`phone-seat-name-${player.seat}`}
            className={`min-w-0 flex-1 break-words text-[13px] font-bold leading-[1.15] ${
              status === 'out'
                ? 'text-moon-muted line-through'
                : status === 'acting'
                  ? 'text-gold-bright'
                  : status === 'deciding'
                    ? 'text-moon-dim'
                    : 'text-moon-cream'
            }`}
          >
            {player.name}
          </div>
          {isSelf && (
            <span className="shrink-0 text-[10px] font-semibold text-gold-bright">
              you
            </span>
          )}
        </div>

        <div className="flex w-full items-center justify-between gap-1 text-[10px]">
          <div className="flex min-w-0 items-center gap-1.5">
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
            {houseIntel && (
              <HouseEyeBadge
                seat={player.seat}
                intel={houseIntel}
                compact={ultraCompact}
                size="strip"
              />
            )}
          </div>

          {onOpenNotes && (
            <button
              type="button"
              aria-label={`Notes and guess for ${player.name}`}
              data-testid={`mobile-seat-notes-btn-${player.seat}`}
              onClick={(e) => {
                e.stopPropagation();
                onOpenNotes();
              }}
              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition ${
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

        {!ultraCompact && (player.playedCards.length > 0 || notes?.guess) && (
          <div className="flex flex-nowrap items-center gap-1 overflow-hidden">
            <PlayedCardsChips
              seat={player.seat}
              cards={player.playedCards}
              variant="strip"
            />
            {notes?.guess && (
              <span
                className={`inline-flex shrink-0 items-center rounded border px-1 py-px text-[9px] font-bold ${guessBadgeClass(
                  notes.guess,
                )}`}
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

/**
 * Laptop / desktop seat chip around the oval table ring:
 * - Status ring/glow/dimming around the chip (gold+glow = acting, crimson = target, dimmed = deciding).
 * - Single-line truncated name before #seat and notes icon; full detail in hover tooltip.
 * - Eye badge on the honor row next to "✦ 0".
 * - Played card chips (18px) on their own row under the honor row (replaces old PRIVATE badges).
 */
function DesktopSeatBadge({
  player,
  isSelf,
  isHost,
  status,
  isSelectable,
  isSelected,
  notes,
  onSelect,
  onOpenNotes,
  widthPx,
  compactHeight = false,
}: {
  player: PublicPlayerView;
  isSelf: boolean;
  isHost: boolean;
  status: PlayerStatusKind;
  isSelectable: boolean;
  isSelected: boolean;
  notes?: SeatNotesSummary;
  onSelect?: () => void;
  onOpenNotes?: () => void;
  widthPx: number;
  compactHeight?: boolean;
}) {
  const houseIntel = notes?.houseIntel ?? null;

  const borderClass = isSelected
    ? isSelf
      ? 'border-seal-crimson ring-2 ring-seal-crimson bg-seal-crimson/25'
      : 'border-gold-bright ring-2 ring-gold-seal bg-night-mist/95'
    : isSelectable
      ? 'border-gold-bright/90 ring-2 ring-gold-seal/70 bg-night-slate/95 hover:bg-night-mist/95 cursor-pointer shadow-[0_0_16px_rgba(200,162,86,0.35)]'
      : status === 'target'
        ? 'border-[#d0505c] ring-2 ring-[#d0505c] bg-night-indigo/95'
        : status === 'acting'
          ? 'border-gold-bright ring-2 ring-gold-bright bg-night-slate/95'
          : !player.alive
            ? 'border-night-rim/40 bg-night-deep/85 opacity-75'
            : 'border-night-rim/65 bg-night-slate/88';

  const standeeClass = compactHeight
    ? 'h-7 w-7 lg:h-8 lg:w-8'
    : widthPx >= 190
      ? 'h-12 w-12 2xl:h-15 2xl:w-15'
      : widthPx >= 150
        ? 'h-10 w-10'
        : 'h-8 w-8';

  const ariaLabel = buildSeatAriaLabel({
    player,
    isSelf,
    status,
    houseIntel,
  });

  const nameColorClass =
    status === 'out'
      ? 'text-moon-muted line-through'
      : status === 'acting'
        ? 'text-gold-bright'
        : status === 'deciding'
          ? 'text-moon-dim'
          : 'text-moon-cream';

  return (
    <div
      role={isSelectable ? 'button' : undefined}
      tabIndex={isSelectable ? 0 : undefined}
      aria-label={ariaLabel}
      title={notes?.tooltipText ?? player.name}
      onClick={() => {
        if (isSelectable) onSelect?.();
      }}
      onKeyDown={(e) => {
        if (isSelectable && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onSelect?.();
        }
      }}
      style={{
        width: `${widthPx}px`,
        ...(status === 'acting' && !isSelected
          ? { boxShadow: ACTING_GLOW_SHADOW }
          : {}),
      }}
      data-testid={`desktop-seat-${player.seat}`}
      data-status={status}
      className={`paper-sheet relative flex items-center rounded-xl border text-left backdrop-blur-md transition-[opacity,filter,border-color,box-shadow] duration-300 ${
        compactHeight ? 'gap-1.5 px-1.5 py-1' : 'gap-2 p-1.5 lg:p-2'
      } ${borderClass} ${
        status === 'deciding' ? 'opacity-[0.42] grayscale-[0.85]' : ''
      }`}
    >
      <StandeeFigure
        standeeIndex={
          player.avatarStandee ? player.avatarStandee - 1 : player.seat
        }
        alive={player.alive}
        sizeClass={standeeClass}
        showDeadCross
      />

      <div className="min-w-0 flex-1">
        {/* Row 1: Single-line truncated name before #seat and notes icon */}
        <div className="flex items-center justify-between gap-1">
          <div className="flex min-w-0 flex-1 items-center gap-1">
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
              data-testid={`desktop-seat-name-${player.seat}`}
              className={`min-w-0 flex-1 truncate font-bold ${nameColorClass} ${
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

        {/* Row 2: Honor count + eye badge next to "✦ 0" (+ optional you/finalScore) */}
        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[0.65rem]">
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

          {houseIntel && (
            <HouseEyeBadge
              seat={player.seat}
              intel={houseIntel}
              size="desktop"
            />
          )}

          {isSelf && (
            <span className="text-[10px] font-semibold text-gold-bright">
              you
            </span>
          )}

          {player.finalScore !== null && (
            <span className="rounded bg-emerald-500/25 px-1.5 py-px font-bold text-emerald-100">
              {player.finalScore} pts
            </span>
          )}
        </div>

        {/* Row 3: Played Ninja card chips (18px) on their own row (+ optional manual guess) */}
        {(player.playedCards.length > 0 || notes?.guess) && (
          <div className="mt-1 flex flex-wrap items-center gap-1">
            <PlayedCardsChips
              seat={player.seat}
              cards={player.playedCards}
              variant="desktop"
            />
            {notes?.guess && (
              <span
                className={`inline-flex items-center gap-0.5 rounded border px-1 py-px text-[0.55rem] font-bold ${guessBadgeClass(
                  notes.guess,
                )}`}
              >
                <HouseIcon house={notes.guess} className="h-2.5 w-2.5" />
                {formatGuessLabel(notes.guess)}
              </span>
            )}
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

  const gap = 10;
  let maxHalfW = Math.min(310, Math.max(165, rx - seatW / 2 - gap));
  let maxHalfH = Math.min(285, Math.max(140, ry - seatH / 2 - gap));

  for (const s of seats) {
    const dx = Math.abs(s.leftPx - cx);
    const dy = Math.abs(s.topPx - cy);
    const neededX = dx - seatW / 2 - gap;
    const neededY = dy - seatH / 2 - gap;
    if (neededX < maxHalfW && neededY < maxHalfH) {
      if (
        neededX >= 155 &&
        (containerW / Math.max(1, containerH) > 1.5 || neededX >= neededY)
      ) {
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
      w: Math.max(
        320,
        window.innerWidth >= 1024 ? window.innerWidth - 288 : window.innerWidth,
      ),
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

  const phoneUseTwoCols = isNarrowPhone && players.length <= 8;
  const phoneUltraCompact =
    players.length >= 9 || (isTightPhoneHeight && players.length >= 7);

  const isDraftPhase = phase === 'DRAFT_PICK_1' || phase === 'DRAFT_PICK_2';
  const isHouseView = phase === 'HOUSE_VIEW';
  const isDawnOrOver =
    phase === 'HOUSE_REVEAL' || phase === 'SCORING' || phase === 'GAME_OVER';
  const waitingSet = new Set(waitingOnPlayerIds ?? []);

  // Focus mode hides seat grid on phones AND hides seat ring on tablet / mid-width laptops (768-1279px)
  if (focusMode) {
    const tabletFocusBounds: CenterBoxBounds | null = isPhone
      ? null
      : {
          maxW: Math.min(768, Math.max(320, size.w - 32)),
          maxH: Math.max(280, size.h - (isDawnOrOver ? 16 : 112)),
        };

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
        <CenterBoxContext.Provider value={tabletFocusBounds}>
          <div
            data-testid="table-center-panel"
            className={`mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col overflow-hidden ${
              isPhone ? '' : 'items-center justify-center'
            }`}
          >
            {centerContent}
          </div>
        </CenterBoxContext.Provider>
      </div>
    );
  }

  const desktopRingBounds: CenterBoxBounds | null = isPhone
    ? null
    : { maxW: ringLayout.centerMaxW, maxH: ringLayout.centerMaxH };

  return (
    <div
      ref={containerRef}
      data-testid="seat-table-container"
      data-focus-mode="false"
      className="relative z-10 flex min-h-0 flex-1 flex-col overflow-hidden px-2 py-1.5 md:block md:p-0"
    >
      {/* Phone waiting layout (< md): readable names, zero inner scrollbar, fits 100dvh */}
      {isPhone && (
        <div
          data-testid="phone-seat-grid"
          data-compact={phoneUltraCompact ? 'ultra' : 'standard'}
          className={`mb-1.5 grid shrink-0 gap-1.5 md:hidden ${
            phoneUseTwoCols ? 'grid-cols-2' : 'grid-cols-3'
          }`}
        >
          {players.map((p) => {
            const status = resolvePlayerStatus({
              alive: p.alive,
              isActor: p.id === activeActorId && !isDraftPhase && !isHouseView,
              isTargeted: highlightedSet.has(p.id),
              isDeciding:
                waitingOnPlayerIds !== undefined && waitingSet.has(p.id),
            });
            return (
              <PhoneSeatChip
                key={p.id}
                player={p}
                isSelf={p.id === selfId}
                isHost={p.id === hostId}
                status={status}
                isSelectable={selectableSet.has(p.id)}
                isSelected={selectedSet.has(p.id)}
                notes={notesByPlayerId[p.id]}
                ultraCompact={phoneUltraCompact}
                onSelect={() => onSelectSeat?.(p.id)}
                onOpenNotes={() => onOpenSeatNotes?.(p.id)}
              />
            );
          })}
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

          {ringLayout.seats.map(({ player, leftPx, topPx }) => {
            const status = resolvePlayerStatus({
              alive: player.alive,
              isActor:
                player.id === activeActorId && !isDraftPhase && !isHouseView,
              isTargeted: highlightedSet.has(player.id),
              isDeciding:
                waitingOnPlayerIds !== undefined && waitingSet.has(player.id),
            });
            return (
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
                  status={status}
                  isSelectable={selectableSet.has(player.id)}
                  isSelected={selectedSet.has(player.id)}
                  notes={notesByPlayerId[player.id]}
                  widthPx={ringLayout.seatW}
                  compactHeight={ringLayout.compactHeight}
                  onSelect={() => onSelectSeat?.(player.id)}
                  onOpenNotes={() => onOpenSeatNotes?.(player.id)}
                />
              </div>
            );
          })}
        </div>
      )}

      {/* Center Action Panel (max bounding box; inner scroll-panel sizes to content & centers on md+) */}
      <CenterBoxContext.Provider value={desktopRingBounds}>
        <div
          data-testid="table-center-panel"
          data-max-w={!isPhone ? ringLayout.centerMaxW : undefined}
          data-max-h={!isPhone ? ringLayout.centerMaxH : undefined}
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
              : 'pointer-events-none absolute left-1/2 top-1/2 z-20 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center overflow-hidden'
          }
        >
          {centerContent}
        </div>
      </CenterBoxContext.Provider>
    </div>
  );
}
