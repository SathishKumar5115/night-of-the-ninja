import { useRef } from 'react';
import { motion } from 'motion/react';
import type { HouseCard, NinjaCard } from '@notn/shared';
import {
  buildResponsiveSrcSet,
  CATEGORY_STYLES,
  formatHouse,
  getCardArtBase,
  getHouseArtBase,
  houseBadgeClass,
} from '../lib/theme.js';
import { CategoryIcon, HouseIcon } from './PhaseIcon.js';

export type CardSize = 'sm' | 'md' | 'lg';

const SIZE_CLASSES: Record<CardSize, string> = {
  sm: 'w-[5.5rem] sm:w-[6rem]',
  md: 'w-[clamp(6.75rem,10vw,8.25rem)]',
  lg: 'w-[clamp(8.5rem,38vw,10.5rem)] sm:w-[10.25rem]',
};

const SIZE_ATTRS: Record<CardSize, string> = {
  sm: '(max-width: 768px) 92px, 100px',
  md: '(max-width: 768px) 128px, 144px',
  lg: '(max-width: 768px) 176px, 184px',
};

const LONG_PRESS_MS = 500;
const MOVE_CANCEL_PX = 8;

interface NinjaCardFrameProps {
  card: NinjaCard;
  size?: CardSize;
  /** Optional explicit width in px (used in phone focus mode to fit cards side-by-side without scrolling) */
  customWidthPx?: number;
  selected?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  onExplain?: (card: NinjaCard) => void;
}

export function NinjaCardFrame({
  card,
  size = 'md',
  customWidthPx,
  selected = false,
  disabled = false,
  onClick,
  onExplain,
}: NinjaCardFrameProps) {
  const style = CATEGORY_STYLES[card.category];
  const artBase = getCardArtBase(card.kind);
  const isLongName = card.name.length >= 12;

  const longPressTimerRef = useRef<number | null>(null);
  const pointerStartRef = useRef<{ x: number; y: number } | null>(null);
  const longPressTriggeredRef = useRef(false);

  const cancelLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    pointerStartRef.current = null;
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (!onExplain) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    longPressTriggeredRef.current = false;
    cancelLongPress();
    pointerStartRef.current = { x: e.clientX, y: e.clientY };
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      longPressTriggeredRef.current = true;
      onExplain(card);
    }, LONG_PRESS_MS);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const start = pointerStartRef.current;
    if (!start) return;
    if (
      Math.abs(e.clientX - start.x) > MOVE_CANCEL_PX ||
      Math.abs(e.clientY - start.y) > MOVE_CANCEL_PX
    ) {
      cancelLongPress();
    }
  };

  const handleCardClick = () => {
    if (longPressTriggeredRef.current) {
      longPressTriggeredRef.current = false;
      return;
    }
    onClick?.();
  };

  // When a card is narrower than 120px (or size === 'sm'), hide rules text on the card itself
  const effectiveNarrow =
    customWidthPx !== undefined ? customWidthPx < 120 : size === 'sm';
  const showCategoryLabel =
    customWidthPx !== undefined ? customWidthPx >= 150 : size === 'lg';

  const nameSizeClass =
    customWidthPx !== undefined
      ? customWidthPx < 115
        ? isLongName
          ? 'text-[0.62rem] leading-[1.12]'
          : 'text-[0.74rem] leading-[1.15]'
        : customWidthPx < 145
          ? isLongName
            ? 'text-[0.74rem] leading-[1.15]'
            : 'text-[0.84rem] leading-[1.15]'
          : isLongName
            ? 'text-[0.88rem] leading-[1.18]'
            : 'text-[0.98rem] leading-[1.18]'
      : size === 'sm'
        ? isLongName
          ? 'text-[0.6rem] leading-[1.12]'
          : 'text-[0.72rem] leading-[1.15]'
        : size === 'md'
          ? isLongName
            ? 'text-[0.74rem] leading-[1.15]'
            : 'text-[0.84rem] leading-[1.15]'
          : isLongName
            ? 'text-[0.9rem] leading-[1.18]'
            : 'text-[1rem] leading-[1.18]';

  const descSizeClass =
    (customWidthPx !== undefined ? customWidthPx >= 150 : size === 'lg')
      ? 'mt-1 line-clamp-3 text-[0.68rem] leading-snug text-moon-muted'
      : 'mt-0.5 line-clamp-3 text-[0.58rem] leading-snug text-moon-muted';

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 12, scale: 0.96 }}
      animate={{ opacity: 1, y: selected ? -4 : 0, scale: selected ? 1.02 : 1 }}
      exit={{ opacity: 0, y: -12, scale: 0.94 }}
      transition={{ duration: 0.24, ease: 'easeOut' }}
      data-card-kind={card.kind}
      data-card-size={size}
      data-selected={selected ? 'true' : 'false'}
      style={customWidthPx !== undefined ? { width: `${customWidthPx}px` } : undefined}
      className={`relative aspect-[5/7] shrink-0 select-none overflow-hidden rounded-xl border-2 bg-night-deep shadow-[0_10px_22px_-4px_rgba(6,11,20,0.7)] ${
        customWidthPx === undefined ? SIZE_CLASSES[size] : ''
      } ${
        selected
          ? 'border-gold-bright ring-2 ring-gold-seal shadow-[0_0_20px_rgba(200,162,86,0.45)]'
          : style.border
      } ${disabled ? 'opacity-50' : ''}`}
    >
      {/* Responsive cut-paper WebP art (never contains baked text) */}
      <img
        src={`${artBase}-640.webp`}
        srcSet={buildResponsiveSrcSet(artBase)}
        sizes={
          customWidthPx !== undefined ? `${customWidthPx}px` : SIZE_ATTRS[size]
        }
        alt=""
        className="pointer-events-none absolute inset-0 h-full w-full object-cover"
      />

      {/* Clickable HTML overlay; bottom opaque strip covers bottom ~34% (and corner sparkle) */}
      <button
        type="button"
        disabled={disabled}
        onClick={handleCardClick}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={cancelLongPress}
        onPointerCancel={cancelLongPress}
        onPointerLeave={cancelLongPress}
        onContextMenu={(e) => {
          if (onExplain) {
            e.preventDefault();
          }
        }}
        className="relative flex h-full w-full flex-col justify-between text-left disabled:cursor-not-allowed"
      >
        {/* Top-left phase badge (icon + initiative on narrow/sm/md; full category on lg), leaving top-right free for "?" */}
        <div className="flex w-full items-start justify-start bg-gradient-to-b from-night-deep/80 via-night-deep/35 to-transparent p-1.5 pb-3 pr-10">
          <span
            title={`${style.label}${card.initiative !== null ? ` #${card.initiative}` : ''}`}
            className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[0.6rem] font-bold uppercase tracking-wide backdrop-blur-[2px] ${style.badge}`}
          >
            <CategoryIcon category={card.category} className="h-3 w-3 shrink-0" />
            {showCategoryLabel && <span>{style.label}</span>}
            {card.initiative !== null && (
              <span className="font-extrabold text-moon-cream">
                #{card.initiative}
              </span>
            )}
          </span>
        </div>

        {/* Bottom opaque cut-paper indigo ink strip covering bottom ~34% (fully covers corner sparkle) */}
        <div
          className={`mt-auto w-full border-t border-moon-cream/15 bg-night-indigo/95 px-1.5 pb-1.5 pt-1 ${
            effectiveNarrow ? 'min-h-[34%]' : 'min-h-[36%]'
          }`}
        >
          <div
            data-testid="card-name"
            style={{ textWrap: 'balance' }}
            className={`font-brush text-balance text-moon-cream ${nameSizeClass}`}
          >
            {card.name}
          </div>
          {!effectiveNarrow && <p className={descSizeClass}>{card.description}</p>}
        </div>
      </button>

      {/* Tap-to-explain button: 44x44px hit target in top-right of art, 28px visible circle */}
      {onExplain && (
        <button
          type="button"
          data-testid="card-explain-btn"
          aria-label={`Explain ${card.name}`}
          onClick={(e) => {
            e.stopPropagation();
            onExplain(card);
          }}
          className="group absolute top-0 right-0 z-10 flex h-11 w-11 items-start justify-end p-1.5"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-night-deep/90 text-sm font-extrabold text-gold-bright shadow-[0_2px_8px_rgba(6,11,20,0.8)] ring-1 ring-gold-seal/85 transition group-hover:bg-gold-seal group-hover:text-night-deep group-active:scale-95">
            ?
          </span>
        </button>
      )}
    </motion.div>
  );
}

interface HouseCardFrameProps {
  card: HouseCard | null;
  covered?: boolean;
  coveredLabel?: string;
  size?: CardSize;
  /** Optional explicit width in px for phone focus mode sizing */
  customWidthPx?: number;
  onClick?: () => void;
}

export function HouseCardFrame({
  card,
  covered = false,
  coveredLabel = 'Covered',
  size = 'md',
  customWidthPx,
  onClick,
}: HouseCardFrameProps) {
  const showBack = covered || card === null;
  const artBase = showBack ? '/art/house-back' : getHouseArtBase(card);

  return (
    <motion.button
      key={showBack ? 'back' : card.id}
      type="button"
      onClick={onClick}
      initial={{ rotateY: 90, opacity: 0.7 }}
      animate={{ rotateY: 0, opacity: 1 }}
      transition={{ duration: 0.34, ease: 'easeOut' }}
      style={customWidthPx !== undefined ? { width: `${customWidthPx}px` } : undefined}
      className={`relative aspect-[5/7] shrink-0 overflow-hidden rounded-xl border-2 border-gold-seal/60 bg-night-deep shadow-[0_14px_26px_-6px_rgba(6,11,20,0.75)] ${
        customWidthPx === undefined ? SIZE_CLASSES[size] : ''
      }`}
    >
      <img
        src={`${artBase}-640.webp`}
        srcSet={buildResponsiveSrcSet(artBase)}
        sizes={
          customWidthPx !== undefined ? `${customWidthPx}px` : SIZE_ATTRS[size]
        }
        alt=""
        className="pointer-events-none absolute inset-0 h-full w-full object-cover"
      />
      <div className="relative flex h-full w-full flex-col justify-between text-center">
        {showBack ? (
          <>
            <div className="flex justify-center p-1.5">
              <span className="rounded border border-night-rim bg-night-indigo/88 px-2 py-0.5 text-[0.58rem] font-bold uppercase tracking-widest text-moon-cream">
                Secret House
              </span>
            </div>
            <div className="mt-auto min-h-[28%] w-full border-t border-moon-cream/15 bg-night-indigo/95 px-2 py-2">
              <div className="font-brush text-sm text-moon-cream">
                {coveredLabel}
              </div>
              <span className="text-[0.58rem] text-moon-dim">
                {onClick ? 'Tap to reveal' : 'Hidden'}
              </span>
            </div>
          </>
        ) : (
          <>
            <div className="flex justify-center p-1.5">
              <span
                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[0.58rem] font-bold uppercase tracking-wide backdrop-blur-xs ${houseBadgeClass(card)}`}
              >
                <HouseIcon house={card.house} className="h-3 w-3" />
                {card.house === 'RONIN' ? 'Neutral' : `House ${card.house}`}
              </span>
            </div>
            {/* Opaque bottom strip covers bottom ~30% (and corner sparkle) */}
            <div className="mt-auto min-h-[30%] w-full border-t border-moon-cream/15 bg-night-indigo/95 px-2 py-1.5">
              <div className="font-brush text-base leading-tight text-moon-cream">
                {formatHouse(card)}
              </div>
              <span className="text-[0.58rem] text-moon-muted">
                {card.house === 'RONIN'
                  ? 'Survive to score'
                  : card.rank === 1
                    ? 'House Leader'
                    : `Rank ${card.rank}`}
              </span>
            </div>
          </>
        )}
      </div>
    </motion.button>
  );
}
