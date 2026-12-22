import { Fragment, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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
  md: 'w-[clamp(6.75rem,10vw,8.5rem)]',
  lg: 'w-[clamp(8.5rem,38vw,11rem)] sm:w-[10.5rem]',
};

const SIZE_ATTRS: Record<CardSize, string> = {
  sm: '(max-width: 768px) 88px, 96px',
  md: '(max-width: 768px) 128px, 148px',
  lg: '(max-width: 768px) 176px, 192px',
};

const LONG_PRESS_MS = 500;
const MOVE_CANCEL_PX = 8;
const HOVER_ZOOM_DELAY_MS = 300;

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Renders text inside a `.font-brush` heading while wrapping numeric digits
 * AND any supplied player names (`plainWords`) in crisp plain bold sans font so
 * Yuji Boku never turns "1" into "7" or "Bot 6" into "Aot 6".
 */
export function BrushSafeText({
  text,
  plainWords,
}: {
  text: string;
  plainWords?: readonly string[];
}) {
  const uniqueNames = Array.from(
    new Set(
      (plainWords ?? [])
        .map((w) => w.trim())
        .filter((w) => w.length > 0),
    ),
  ).sort((a, b) => b.length - a.length);

  const pattern =
    uniqueNames.length > 0
      ? new RegExp(`(${uniqueNames.map(escapeRegExp).join('|')}|[0-9]+)`, 'g')
      : /([0-9]+)/g;

  const plainSet = new Set(uniqueNames);
  const parts = text.split(pattern);

  return (
    <>
      {parts.map((part, idx) =>
        part.length === 0 ? null : /^[0-9]+$/.test(part) || plainSet.has(part) ? (
          <span
            key={idx}
            data-brush-plain="true"
            className="font-sans font-extrabold"
          >
            {part}
          </span>
        ) : (
          <Fragment key={idx}>{part}</Fragment>
        ),
      )}
    </>
  );
}

interface HoverZoomState {
  card: NinjaCard;
  anchorRect: DOMRect;
}

/**
 * 260px-wide floating desktop hover preview (appears after 300ms hover on >=1024px,
 * positioned beside/above the card without covering neighboring cards or buttons).
 */
function DesktopCardHoverPreview({ zoom }: { zoom: HoverZoomState }) {
  if (typeof document === 'undefined') return null;
  const { card, anchorRect } = zoom;
  const style = CATEGORY_STYLES[card.category];
  const artBase = getCardArtBase(card.kind);
  const previewW = 260;
  const previewEstH = 310;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const margin = 12;

  // Prefer positioning to the right of the card; if near right edge, place to the left;
  // if in bottom hand tray, place clearly above the card so it never covers the hand or buttons.
  let left = anchorRect.right + margin;
  let top = anchorRect.top - 12;

  const isInBottomTray = anchorRect.bottom > vh - 160;
  if (isInBottomTray) {
    left = Math.min(
      vw - previewW - margin,
      Math.max(margin, anchorRect.left + anchorRect.width / 2 - previewW / 2),
    );
    top = Math.max(margin, anchorRect.top - previewEstH - margin);
  } else {
    if (left + previewW + margin > vw) {
      left = Math.max(margin, anchorRect.left - previewW - margin);
    }
    top = Math.min(vh - previewEstH - margin, Math.max(margin, top));
  }

  return createPortal(
    <motion.div
      data-testid="desktop-card-hover-preview"
      initial={{ opacity: 0, scale: 0.96, y: 6 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ duration: 0.16, ease: 'easeOut' }}
      style={{
        position: 'fixed',
        left: `${Math.round(left)}px`,
        top: `${Math.round(top)}px`,
        width: `${previewW}px`,
      }}
      className={`pointer-events-none z-50 overflow-hidden rounded-2xl border-2 bg-night-indigo/98 shadow-[0_18px_42px_rgba(4,8,18,0.85)] backdrop-blur-md ${style.border}`}
    >
      <div className="relative aspect-[5/4] w-full overflow-hidden bg-night-deep">
        <img
          src={`${artBase}-640.webp`}
          srcSet={buildResponsiveSrcSet(artBase)}
          sizes="260px"
          alt=""
          className="h-full w-full scale-[1.15] origin-top-left object-cover object-top"
        />
        <div className="absolute top-2 left-2">
          <span
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[0.65rem] font-bold uppercase tracking-wide backdrop-blur-xs ${style.badge}`}
          >
            <CategoryIcon category={card.category} className="h-3.5 w-3.5 shrink-0" />
            <span>{style.label}</span>
            {card.initiative !== null && (
              <span className="font-sans font-extrabold text-moon-cream">
                #{card.initiative}
              </span>
            )}
          </span>
        </div>
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-night-deep/96 via-night-deep/75 to-transparent px-3 pb-2 pt-5">
          <div className="font-brush text-lg leading-tight text-moon-cream drop-shadow">
            <BrushSafeText text={card.name} />
          </div>
        </div>
      </div>
      <div className="border-t border-night-rim/55 px-3 py-2.5 text-left">
        <p className="text-xs leading-snug text-moon-cream">{card.description}</p>
      </div>
    </motion.div>,
    document.body,
  );
}

interface NinjaCardFrameProps {
  card: NinjaCard;
  size?: CardSize;
  /** Optional explicit width in px (used to fit cards cleanly without scrolling) */
  customWidthPx?: number;
  selected?: boolean;
  disabled?: boolean;
  /** Enable 300ms 260px floating hover preview on laptop (>=1024px) */
  enableHoverZoom?: boolean;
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
  enableHoverZoom = false,
  onClick,
  onExplain,
  onPreviewStart,
  onPreviewEnd,
}: NinjaCardFrameProps) {
  const style = CATEGORY_STYLES[card.category];
  const artBase = getCardArtBase(card.kind);
  const isLongName = card.name.length >= 12;
  const isSingleLongWord = card.name.length >= 10 && !card.name.includes(' ');

  const cardElRef = useRef<HTMLDivElement | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const hoverZoomTimerRef = useRef<number | null>(null);
  const pointerStartRef = useRef<{ x: number; y: number } | null>(null);
  const longPressTriggeredRef = useRef(false);
  const [hoverZoom, setHoverZoom] = useState<HoverZoomState | null>(null);

  const cancelLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    pointerStartRef.current = null;
  };

  const cancelHoverZoom = () => {
    if (hoverZoomTimerRef.current !== null) {
      window.clearTimeout(hoverZoomTimerRef.current);
      hoverZoomTimerRef.current = null;
    }
    setHoverZoom(null);
  };

  useEffect(() => {
    return () => {
      cancelLongPress();
      cancelHoverZoom();
    };
  }, []);

  const handlePointerDown = (e: React.PointerEvent) => {
    cancelHoverZoom();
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
    cancelHoverZoom();
    if (longPressTriggeredRef.current) {
      longPressTriggeredRef.current = false;
      return;
    }
    onClick?.();
  };

  const showCategoryLabel =
    customWidthPx !== undefined ? customWidthPx >= 150 : size === 'lg';

  // At least 14px on prompt cards (>= 125px wide); steps down cleanly for narrow cards (e.g. 74px waiting card) so scrollWidth never exceeds clientWidth
  const nameSizeClass =
    customWidthPx !== undefined
      ? customWidthPx < 86
        ? isSingleLongWord
          ? 'text-[8px] leading-[1.06]'
          : isLongName
            ? 'text-[8.5px] leading-[1.06]'
            : 'text-[10px] leading-[1.1]'
        : customWidthPx < 106
          ? isSingleLongWord
            ? 'text-[10px] leading-[1.08]'
            : isLongName
              ? 'text-[10.5px] leading-[1.1]'
              : 'text-[12.5px] leading-[1.12]'
          : customWidthPx < 130
            ? isSingleLongWord
              ? 'text-[12px] leading-[1.1]'
              : isLongName
                ? 'text-[13px] leading-[1.1]'
                : 'text-[14px] leading-[1.12]'
            : isLongName
              ? 'text-[14px] leading-[1.14]'
              : 'text-[15px] leading-[1.15]'
      : size === 'sm'
        ? isSingleLongWord
          ? 'text-[9px] leading-[1.08]'
          : isLongName
            ? 'text-[10.5px] leading-[1.1]'
            : 'text-[12px] leading-[1.12]'
        : size === 'md'
          ? isSingleLongWord
            ? 'text-[12px] leading-[1.12]'
            : isLongName
              ? 'text-[13px] leading-[1.12]'
              : 'text-[14px] leading-[1.14]'
          : isLongName
            ? 'text-[14px] leading-[1.15]'
            : 'text-[16px] leading-[1.16]';

  return (
    <>
      <motion.div
        ref={cardElRef}
        layout
        initial={{ opacity: 0, y: 12, scale: 0.96 }}
        animate={{ opacity: 1, y: selected ? -4 : 0, scale: selected ? 1.02 : 1 }}
        exit={{ opacity: 0, y: -12, scale: 0.94 }}
        transition={{ duration: 0.24, ease: 'easeOut' }}
        data-card-kind={card.kind}
        data-card-size={size}
        data-selected={selected ? 'true' : 'false'}
        style={customWidthPx !== undefined ? { width: `${customWidthPx}px` } : undefined}
        className={`group relative aspect-[5/7] shrink-0 select-none overflow-hidden rounded-xl border-2 bg-night-deep shadow-[0_10px_22px_-4px_rgba(6,11,20,0.7)] transition-[transform,box-shadow] duration-150 lg:hover:-translate-y-2 lg:hover:shadow-[0_14px_28px_rgba(200,162,86,0.38)] ${
          customWidthPx === undefined ? SIZE_CLASSES[size] : ''
        } ${
          selected
            ? 'border-gold-bright ring-2 ring-gold-seal shadow-[0_0_20px_rgba(200,162,86,0.45)]'
            : style.border
        } ${disabled ? 'opacity-50' : ''}`}
      >
        {/* Full-bleed cut-paper WebP art (top-left crop removes corner sparkle cleanly) */}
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
            cancelHoverZoom();
            if (e.pointerType === 'mouse') {
              onPreviewEnd?.();
            }
          }}
          onPointerEnter={(e) => {
            if (e.pointerType === 'mouse') {
              onPreviewStart?.();
              if (
                enableHoverZoom &&
                typeof window !== 'undefined' &&
                window.innerWidth >= 1024
              ) {
                cancelHoverZoom();
                hoverZoomTimerRef.current = window.setTimeout(() => {
                  const rect = cardElRef.current?.getBoundingClientRect();
                  if (rect && rect.width > 0) {
                    setHoverZoom({ card, anchorRect: rect });
                  }
                }, HOVER_ZOOM_DELAY_MS);
              }
            }
          }}
          onFocus={() => onPreviewStart?.()}
          onBlur={() => {
            cancelHoverZoom();
            onPreviewEnd?.();
          }}
          onContextMenu={(e) => {
            if (onExplain) {
              e.preventDefault();
            }
          }}
          className="relative flex h-full w-full flex-col justify-between text-left disabled:cursor-not-allowed"
        >
          {/* Minimal top-left phase icon + initiative pill (translucent, never blocks center art) */}
          <div className="flex w-full items-start justify-start p-1.5">
            <span
              title={`${style.label}${card.initiative !== null ? ` #${card.initiative}` : ''}`}
              className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[0.58rem] font-bold uppercase tracking-wide backdrop-blur-[3px] ${style.badge}`}
            >
              <CategoryIcon category={card.category} className="h-3 w-3 shrink-0" />
              {showCategoryLabel && <span>{style.label}</span>}
              {card.initiative !== null && (
                <span className="font-sans font-extrabold text-moon-cream">
                  #{card.initiative}
                </span>
              )}
            </span>
          </div>

          {/* Slim bottom name band (<= 22% height) with high-contrast dark gradient — art stays visible, no rules text */}
          <div
            data-testid="card-name-band"
            className={`mt-auto flex max-h-[22%] w-full items-end bg-gradient-to-t from-night-deep/96 via-night-deep/80 to-transparent pb-1 pt-2.5 ${
              (size === 'sm' && customWidthPx === undefined) ||
              (customWidthPx !== undefined && customWidthPx < 90)
                ? 'px-1'
                : 'px-1.5'
            }`}
          >
            <div
              data-testid="card-name"
              style={{ textWrap: 'balance' }}
              className={`font-brush w-full text-balance text-moon-cream drop-shadow-[0_1px_4px_rgba(0,0,0,1)] ${nameSizeClass}`}
            >
              <BrushSafeText text={card.name} />
            </div>
          </div>
        </button>
      </motion.div>

      {hoverZoom && <DesktopCardHoverPreview zoom={hoverZoom} />}
    </>
  );
}

interface HouseCardFrameProps {
  card: HouseCard | null;
  covered?: boolean;
  coveredLabel?: string;
  size?: CardSize;
  /** Optional explicit width in px for exact sizing */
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
              className="rounded-full border border-moon-cream/20 bg-night-deep/70 px-3 py-1 text-[12px] font-semibold leading-none text-moon-cream shadow-sm backdrop-blur-xs"
            >
              {pillLabel}
            </span>
          </div>
        ) : (
          <>
            <div className="flex justify-start p-1.5">
              <span
                className={`inline-flex items-center gap-1 whitespace-nowrap rounded border px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wide backdrop-blur-[3px] sm:text-[10px] ${houseBadgeClass(card)}`}
              >
                <HouseIcon house={card.house} className="h-3 w-3 shrink-0" />
                {card.house === 'RONIN' ? 'Neutral' : `House ${card.house}`}
              </span>
            </div>
            {/* Slim bottom name band (<= 22% height) with strong gradient — nothing covers the center art */}
            <div
              data-testid="card-name-band"
              className="mt-auto flex max-h-[22%] w-full flex-col justify-end overflow-hidden bg-gradient-to-t from-night-deep/96 via-night-deep/82 to-transparent px-2 pb-1.5 pt-2"
            >
              <div
                data-testid="card-name"
                className="font-brush text-[15px] leading-none text-moon-cream drop-shadow-[0_1px_4px_rgba(0,0,0,1)] sm:text-[17px]"
              >
                <BrushSafeText text={formatHouse(card)} />
              </div>
              <span className="mt-0.5 text-[10px] font-medium leading-none text-moon-cream/90 drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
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
