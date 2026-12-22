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
  /** Shows a subtle desktop hover hint ("Click to read") on cards outside prompts (e.g., hand tray) */
  showReadHint?: boolean;
  onClick?: () => void;
  onExplain?: (card: NinjaCard) => void;
  /** Desktop mouse hover / keyboard focus preview callbacks for prompt selection panels */
  onPreviewStart?: () => void;
  onPreviewEnd?: () => void;
}

export function NinjaCardFrame({
  card,
  size = 'md',
  customWidthPx,
  selected = false,
  disabled = false,
  showReadHint = false,
  onClick,
  onExplain,
  onPreviewStart,
  onPreviewEnd,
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

  const showCategoryLabel =
    customWidthPx !== undefined ? customWidthPx >= 150 : size === 'lg';

  const nameSizeClass =
    customWidthPx !== undefined
      ? customWidthPx < 115
        ? isLongName
          ? 'text-[0.62rem] leading-[1.1]'
          : 'text-[0.74rem] leading-[1.12]'
        : customWidthPx < 145
          ? isLongName
            ? 'text-[0.74rem] leading-[1.12]'
            : 'text-[0.84rem] leading-[1.12]'
          : isLongName
            ? 'text-[0.86rem] leading-[1.15]'
            : 'text-[0.96rem] leading-[1.15]'
      : size === 'sm'
        ? isLongName
          ? 'text-[0.6rem] leading-[1.1]'
          : 'text-[0.72rem] leading-[1.12]'
        : size === 'md'
          ? isLongName
            ? 'text-[0.74rem] leading-[1.12]'
            : 'text-[0.84rem] leading-[1.12]'
          : isLongName
            ? 'text-[0.88rem] leading-[1.15]'
            : 'text-[0.98rem] leading-[1.15]';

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
      className={`group relative aspect-[5/7] shrink-0 select-none overflow-hidden rounded-xl border-2 bg-night-deep shadow-[0_10px_22px_-4px_rgba(6,11,20,0.7)] ${
        customWidthPx === undefined ? SIZE_CLASSES[size] : ''
      } ${
        selected
          ? 'border-gold-bright ring-2 ring-gold-seal shadow-[0_0_20px_rgba(200,162,86,0.45)]'
          : style.border
      } ${disabled ? 'opacity-50' : ''}`}
    >
      {/* Full-bleed cut-paper WebP art (scaled slightly from top to keep corner marks cleanly out of frame) */}
      <img
        src={`${artBase}-640.webp`}
        srcSet={buildResponsiveSrcSet(artBase)}
        sizes={
          customWidthPx !== undefined ? `${customWidthPx}px` : SIZE_ATTRS[size]
        }
        alt=""
        className="pointer-events-none absolute inset-0 h-full w-full scale-[1.16] origin-top-left object-cover object-top"
      />

      {/* Full-card clickable layer; art fills the center unobstructed */}
      <button
        type="button"
        disabled={disabled}
        onClick={handleCardClick}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={cancelLongPress}
        onPointerCancel={cancelLongPress}
        onPointerLeave={(e) => {
          cancelLongPress();
          if (e.pointerType === 'mouse') {
            onPreviewEnd?.();
          }
        }}
        onPointerEnter={(e) => {
          if (e.pointerType === 'mouse') {
            onPreviewStart?.();
          }
        }}
        onFocus={() => onPreviewStart?.()}
        onBlur={() => onPreviewEnd?.()}
        onContextMenu={(e) => {
          if (onExplain) {
            e.preventDefault();
          }
        }}
        className="relative flex h-full w-full flex-col justify-between text-left disabled:cursor-not-allowed"
      >
        {/* Minimal top-left phase icon + initiative pill (translucent, never blocks center art) */}
        <div className="flex w-full items-start justify-between gap-1 p-1.5">
          <span
            title={`${style.label}${card.initiative !== null ? ` #${card.initiative}` : ''}`}
            className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[0.58rem] font-bold uppercase tracking-wide backdrop-blur-[3px] ${style.badge}`}
          >
            <CategoryIcon category={card.category} className="h-3 w-3 shrink-0" />
            {showCategoryLabel && <span>{style.label}</span>}
            {card.initiative !== null && (
              <span className="font-extrabold text-moon-cream">
                #{card.initiative}
              </span>
            )}
          </span>

          {showReadHint && (
            <span
              data-testid="card-hover-read-hint"
              className="pointer-events-none hidden rounded-full border border-moon-cream/20 bg-night-deep/70 px-1.5 py-0.5 text-[0.54rem] font-semibold text-moon-cream opacity-0 backdrop-blur-xs transition-opacity duration-150 group-hover:opacity-100 md:inline-flex"
            >
              Click to read
            </span>
          )}
        </div>

        {/* Slim bottom name band (<= 22% of card height) with soft dark gradient — art stays visible, no rules text */}
        <div
          data-testid="card-name-band"
          className="mt-auto flex max-h-[22%] w-full items-end bg-gradient-to-t from-night-deep/90 via-night-deep/55 to-transparent px-1.5 pb-1 pt-2"
        >
          <div
            data-testid="card-name"
            style={{ textWrap: 'balance' }}
            className={`font-brush w-full text-balance text-moon-cream drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)] ${nameSizeClass}`}
          >
            {card.name}
          </div>
        </div>
      </button>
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
  coveredLabel,
  size = 'md',
  customWidthPx,
  onClick,
}: HouseCardFrameProps) {
  const showBack = covered || card === null;
  const artBase = showBack ? '/art/house-back' : getHouseArtBase(card);
  const pillLabel = coveredLabel ?? (onClick ? 'Tap to reveal' : 'Hidden');

  return (
    <motion.button
      key={showBack ? 'back' : card.id}
      type="button"
      onClick={onClick}
      data-house-card={showBack ? 'back' : card.id}
      data-card-face={showBack ? 'down' : 'up'}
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
        className="pointer-events-none absolute inset-0 h-full w-full scale-[1.06] object-cover object-center"
      />
      <div className="relative flex h-full w-full flex-col justify-between text-center">
        {showBack ? (
          /* Face-down House card: full art visible, single small translucent pill near the bottom */
          <div className="mt-auto flex w-full justify-center pb-2.5">
            <span
              data-testid="house-back-pill"
              className="rounded-full border border-moon-cream/20 bg-night-deep/65 px-3 py-1 text-[12px] font-semibold leading-none text-moon-cream shadow-sm backdrop-blur-xs"
            >
              {pillLabel}
            </span>
          </div>
        ) : (
          <>
            <div className="flex justify-start p-1.5">
              <span
                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[0.58rem] font-bold uppercase tracking-wide backdrop-blur-[3px] ${houseBadgeClass(card)}`}
              >
                <HouseIcon house={card.house} className="h-3 w-3" />
                {card.house === 'RONIN' ? 'Neutral' : `House ${card.house}`}
              </span>
            </div>
            {/* Slim bottom name band (<= 22% height) with soft gradient — never an opaque slab */}
            <div
              data-testid="card-name-band"
              className="mt-auto flex max-h-[22%] w-full flex-col justify-end bg-gradient-to-t from-night-deep/90 via-night-deep/55 to-transparent px-2 pb-1.5 pt-2"
            >
              <div
                data-testid="card-name"
                className="font-brush text-sm leading-tight text-moon-cream drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)] sm:text-base"
              >
                {formatHouse(card)}
              </div>
              <span className="text-[0.56rem] leading-tight text-moon-cream/85 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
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
