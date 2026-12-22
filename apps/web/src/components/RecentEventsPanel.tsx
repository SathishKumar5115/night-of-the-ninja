import { useEffect, useRef, useState, type ReactNode } from 'react';
import { motion } from 'motion/react';
import type { PublicLogEntry } from '@notn/shared';
import {
  classifyLogTone,
  formatCompactLog,
  getLogGroupLabel,
  isSystemNoiseLog,
} from '../lib/log-format.js';
import { InkRule, LogEventMark } from './LogMark.js';

interface DesktopRecentEventsProps {
  log: PublicLogEntry[];
  onOpenFullLog: () => void;
  /** True on tablet landscape (240px); false on laptop >=1024px (288px) */
  compactTablet?: boolean;
  /** Fixed-height hand section anchored at the bottom of the laptop side panel */
  handSlot?: ReactNode;
}

interface MobileRecentEventsProps {
  log: PublicLogEntry[];
  onOpenFullLog: () => void;
  /** 3 on phones, 2 on tablet portrait */
  maxItems?: number;
  /** Single 28px bar shown during phone focus mode */
  compactSingleLine?: boolean;
}

/**
 * Always-visible recent events side panel on laptop (>= 1024px, 288px wide)
 * and tablet landscape (240px wide).
 * Uses ink rules, crimson/gold hanko seals, and gold crossed eye for private lines
 * (zero tinted fills, zero left stripes, zero PRIVATE pill boxes).
 */
export function DesktopRecentEventsColumn({
  log,
  onOpenFullLog,
  compactTablet = false,
  handSlot,
}: DesktopRecentEventsProps) {
  const filtered = log.filter((e) => !isSystemNoiseLog(e));
  const recent = [...filtered].reverse().slice(0, 10);
  const newestId = recent[0]?.id ?? null;

  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const prevNewestIdRef = useRef<string | null>(newestId);

  useEffect(() => {
    if (newestId && newestId !== prevNewestIdRef.current) {
      prevNewestIdRef.current = newestId;
      setHighlightedId(newestId);
      const tid = window.setTimeout(() => {
        setHighlightedId((cur) => (cur === newestId ? null : cur));
      }, 3_000);
      return () => window.clearTimeout(tid);
    }
    return undefined;
  }, [newestId]);

  const groups: Array<{ label: string; entries: PublicLogEntry[] }> = [];
  for (const entry of recent) {
    const label = getLogGroupLabel(entry.round, entry.phase);
    const lastGroup = groups[groups.length - 1];
    if (lastGroup && lastGroup.label === label) {
      lastGroup.entries.push(entry);
    } else {
      groups.push({ label, entries: [entry] });
    }
  }

  return (
    <aside
      data-testid="desktop-recent-events"
      aria-label="Recent Events"
      className={`relative z-20 flex h-full min-h-0 shrink-0 flex-col border-l border-night-rim/55 bg-night-indigo/90 backdrop-blur-md ${
        compactTablet ? 'w-[240px]' : 'w-[288px]'
      }`}
    >
      <div className="flex shrink-0 items-center justify-between gap-1.5 border-b border-night-rim/45 px-3 py-2">
        <span className="text-[0.68rem] font-bold uppercase tracking-wider text-gold-bright">
          Recent Events
        </span>
        <button
          type="button"
          onClick={onOpenFullLog}
          className="btn-tab px-2.5 py-1 text-[0.64rem]"
        >
          Full Log
        </button>
      </div>

      {/* Latest events that fit cleanly without a visible scrollbar; Full Log shows everything */}
      <div className="min-h-0 flex-1 overflow-hidden px-2.5 py-2">
        {groups.length === 0 ? (
          <p className="px-1 py-2 text-xs text-moon-dim">No events yet.</p>
        ) : (
          <div className="space-y-2.5">
            {groups.map((group) => (
              <section key={group.label} data-testid="log-group">
                <h3 className="mb-1 px-1 text-[0.62rem] font-extrabold uppercase tracking-[0.14em] text-gold-bright/90">
                  {group.label}
                </h3>
                <ul>
                  {group.entries.map((entry, idx) => {
                    const tone = classifyLogTone(entry);
                    const isFresh = highlightedId === entry.id;
                    return (
                      <li key={entry.id}>
                        {idx > 0 && <InkRule />}
                        <div
                          data-testid="recent-event-row"
                          data-event-tone={tone}
                          data-private={entry.isPrivate ? 'true' : 'false'}
                          className={`flex items-center gap-2 px-1 py-1.5 text-[0.76rem] leading-snug transition-colors duration-700 ${
                            tone === 'PRIVATE'
                              ? 'font-medium text-gold-bright'
                              : tone === 'KILL'
                                ? 'font-medium text-moon-cream'
                                : tone === 'HONOR'
                                  ? 'font-medium text-gold-bright'
                                  : isFresh
                                    ? 'font-medium text-moon-cream'
                                    : 'text-moon-cream/90'
                          }`}
                        >
                          <LogEventMark entry={entry} tone={tone} compact />
                          <span className="min-w-0 flex-1">
                            {formatCompactLog(entry)}
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>

      {handSlot}
    </aside>
  );
}

/**
 * Recent-events bar on phones (1 line) and tablet portrait (up to 2 lines).
 * Uses seals & gold crossed eye for private lines, no PRIVATE pill boxes.
 */
export function MobileRecentEventsStrip({
  log,
  onOpenFullLog,
  maxItems = 3,
  compactSingleLine = false,
}: MobileRecentEventsProps) {
  const filtered = log.filter((e) => !isSystemNoiseLog(e));
  const recent = [...filtered].reverse().slice(0, compactSingleLine ? 1 : maxItems);
  const touchStartYRef = useRef<number | null>(null);

  if (compactSingleLine) {
    const latest = recent[0] ?? null;
    const latestTone = latest ? classifyLogTone(latest) : null;
    return (
      <button
        type="button"
        data-testid="mobile-latest-event"
        data-compact-focus="true"
        aria-label="Latest event. Tap to open full log."
        onClick={onOpenFullLog}
        className="relative z-20 flex h-[calc(28px+env(safe-area-inset-bottom,0px))] w-full shrink-0 items-center justify-between gap-2 border-t border-night-rim/55 bg-night-indigo/94 px-3 pb-[env(safe-area-inset-bottom,0px)] text-left text-[0.7rem] text-moon-cream backdrop-blur-md transition hover:bg-night-slate/92"
      >
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          {latest && (
            <LogEventMark entry={latest} tone={latestTone ?? undefined} compact />
          )}
          <span
            className={`truncate font-medium ${
              latestTone === 'PRIVATE' || latestTone === 'HONOR'
                ? 'text-gold-bright'
                : 'text-moon-cream'
            }`}
          >
            {latest ? formatCompactLog(latest) : ''}
          </span>
        </div>
        <span className="shrink-0 text-[0.6rem] font-bold uppercase tracking-wider text-gold-bright/90">
          Log ▴
        </span>
      </button>
    );
  }

  return (
    <div
      role="button"
      tabIndex={0}
      data-testid="mobile-latest-event"
      aria-label="Recent events. Open full log."
      onClick={onOpenFullLog}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpenFullLog();
        }
      }}
      onTouchStart={(e) => {
        touchStartYRef.current = e.touches[0]?.clientY ?? null;
      }}
      onTouchEnd={(e) => {
        const startY = touchStartYRef.current;
        const endY = e.changedTouches[0]?.clientY ?? null;
        touchStartYRef.current = null;
        if (startY !== null && endY !== null && startY - endY > 28) {
          onOpenFullLog();
        }
      }}
      className="relative z-20 w-full shrink-0 cursor-pointer border-t border-night-rim/55 bg-night-indigo/92 px-3 py-1.5 text-left backdrop-blur-md transition hover:bg-night-slate/92"
    >
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="text-[0.6rem] font-extrabold uppercase tracking-[0.16em] text-gold-bright">
          Recent Events
        </span>
        <span className="text-[0.6rem] font-bold uppercase tracking-wider text-gold-bright/90">
          Log ▴
        </span>
      </div>

      {recent.length === 0 ? (
        <p className="text-[0.7rem] text-moon-dim">No events yet</p>
      ) : (
        <ul>
          {recent.map((entry, idx) => {
            const tone = classifyLogTone(entry);
            return (
              <motion.li
                key={entry.id}
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2 }}
              >
                {idx > 0 && <InkRule />}
                <div
                  className={`flex items-center gap-2 py-1 text-[0.72rem] leading-snug ${
                    tone === 'PRIVATE' || tone === 'HONOR'
                      ? 'font-semibold text-gold-bright'
                      : idx === 0
                        ? 'font-semibold text-moon-cream'
                        : 'text-moon-cream/85'
                  }`}
                >
                  <LogEventMark entry={entry} tone={tone} compact />
                  <span className="line-clamp-2 min-w-0 flex-1">
                    {formatCompactLog(entry)}
                  </span>
                </div>
              </motion.li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
