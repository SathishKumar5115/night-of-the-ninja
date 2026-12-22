import type { PublicLogEntry } from '@notn/shared';
import {
  classifyLogTone,
  inferLogCategory,
  type LogEventTone,
} from '../lib/log-format.js';
import {
  BladeSealIcon,
  CategoryIcon,
  CrossedEyeIcon,
  StarSealIcon,
} from './PhaseIcon.js';

/** Faint ink rule fading at both ends, inset slightly from the sides. */
export function InkRule({ className = '' }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      data-ink-rule="true"
      className={`mx-1.5 h-px shrink-0 ${className}`}
      style={{
        backgroundImage:
          'linear-gradient(90deg, transparent, rgba(198,207,219,0.28) 20%, rgba(198,207,219,0.28) 80%, transparent)',
      }}
    />
  );
}

/** Crimson hanko seal (~22px rounded square, tilted -4deg, faint inner white line, white blade). */
export function DeathSeal({ compact = false }: { compact?: boolean }) {
  return (
    <span
      data-seal="death"
      aria-hidden="true"
      style={{
        transform: 'rotate(-4deg)',
        boxShadow:
          'inset 0 0 0 1px rgba(242,234,216,0.34), 0 1px 3px rgba(6,11,20,0.45)',
      }}
      className={`inline-flex shrink-0 items-center justify-center rounded-[5px] bg-seal-crimson text-moon-cream ${
        compact ? 'h-[18px] w-[18px]' : 'h-[22px] w-[22px]'
      }`}
    >
      <BladeSealIcon className={compact ? 'h-2.5 w-2.5' : 'h-3 w-3'} />
    </span>
  );
}

/** Gold hanko seal (~22px rounded square, tilted -4deg, faint inner white line, star glyph). */
export function HonorSeal({
  size = 'md',
}: {
  size?: 'xs' | 'sm' | 'md';
}) {
  const dims =
    size === 'xs'
      ? 'h-[15px] w-[15px] rounded-[4px]'
      : size === 'sm'
        ? 'h-[18px] w-[18px] rounded-[4px]'
        : 'h-[22px] w-[22px] rounded-[5px]';
  const iconDims =
    size === 'xs'
      ? 'h-2.5 w-2.5'
      : size === 'sm'
        ? 'h-2.5 w-2.5'
        : 'h-3 w-3';
  return (
    <span
      data-seal="honor"
      aria-hidden="true"
      style={{
        transform: 'rotate(-4deg)',
        boxShadow:
          'inset 0 0 0 1px rgba(242,234,216,0.45), 0 1px 3px rgba(6,11,20,0.45)',
      }}
      className={`inline-flex shrink-0 items-center justify-center bg-gold-seal text-night-deep ${dims}`}
    >
      <StarSealIcon className={iconDims} />
    </span>
  );
}

/** Fixed-column mark for Dawn recap, Recent Events, Full Log, Intel drawer & phone log bar. */
export function LogEventMark({
  entry,
  tone: toneOverride,
  compact = false,
}: {
  entry: PublicLogEntry;
  tone?: LogEventTone;
  compact?: boolean;
}) {
  const tone = toneOverride ?? classifyLogTone(entry);
  const colClass = compact
    ? 'flex h-[18px] w-[18px] shrink-0 items-center justify-center'
    : 'flex h-[22px] w-[22px] shrink-0 items-center justify-center';

  if (tone === 'KILL') {
    return (
      <span className={colClass}>
        <DeathSeal compact={compact} />
      </span>
    );
  }

  if (tone === 'PRIVATE') {
    return (
      <span className={colClass} data-seal="private">
        <CrossedEyeIcon
          className={
            compact
              ? 'h-3.5 w-3.5 text-gold-bright'
              : 'h-4 w-4 text-gold-bright'
          }
        />
      </span>
    );
  }

  if (tone === 'HONOR') {
    return (
      <span className={colClass}>
        <HonorSeal size={compact ? 'sm' : 'md'} />
      </span>
    );
  }

  const cat = inferLogCategory(entry);
  return (
    <span className={colClass} data-seal="public">
      {cat ? (
        <CategoryIcon
          category={cat}
          className={
            compact ? 'h-3.5 w-3.5 text-moon-dim' : 'h-4 w-4 text-moon-dim'
          }
        />
      ) : (
        <span
          aria-hidden="true"
          className="h-1.5 w-1.5 rounded-full bg-moon-dim/65"
        />
      )}
    </span>
  );
}
