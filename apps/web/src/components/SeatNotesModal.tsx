import { motion } from 'motion/react';
import type { PublicPlayerView } from '@notn/shared';
import {
  formatGuessLabel,
  guessBadgeClass,
  type SeatGuess,
  type SeatNotesSummary,
} from '../lib/seat-notes.js';
import { HouseIcon } from './PhaseIcon.js';
import { getStripRingClasses, StandeeFigure } from './SeatTable.js';

interface SeatNotesModalProps {
  player: PublicPlayerView | null;
  notes: SeatNotesSummary | null;
  /** 'sheet' = phone/tablet bottom sheet; 'modal' = laptop centered popup */
  variant?: 'sheet' | 'modal';
  /** True when the player being inspected is the viewer themselves */
  isSelf?: boolean;
  /** Optional client-only free-text note for this player (cleared each round) */
  noteText?: string;
  onSetNoteText?: (playerId: string, text: string) => void;
  onSetGuess: (playerId: string, guess: SeatGuess | null) => void;
  onClose: () => void;
}

const GUESS_OPTIONS: SeatGuess[] = ['LOTUS', 'CRANE', 'RONIN'];

export function SeatNotesModal({
  player,
  notes,
  variant = 'modal',
  isSelf = false,
  noteText = '',
  onSetNoteText,
  onSetGuess,
  onClose,
}: SeatNotesModalProps) {
  if (!player || !notes) return null;

  const ringProps = getStripRingClasses(notes.stripRing, isSelf, player.alive);
  const standeeIdx = player.avatarStandee ? player.avatarStandee - 1 : player.seat;

  if (variant === 'sheet') {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Player sheet for ${player.name}`}
        data-testid="player-bottom-sheet-backdrop"
        onClick={onClose}
        className="fixed inset-0 z-50 flex items-end justify-center bg-night-deep/75 backdrop-blur-xs"
      >
        <motion.div
          data-testid="seat-notes-modal"
          data-sheet-variant="bottom-sheet"
          initial={{ y: '100%' }}
          animate={{ y: 0 }}
          transition={{ duration: 0.22, ease: 'easeOut' }}
          onClick={(e) => e.stopPropagation()}
          className="paper-panel safe-bottom flex max-h-[70dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border-t-2 border-gold-seal/65 shadow-2xl"
        >
          {/* Sheet handle */}
          <div className="flex shrink-0 justify-center pt-2 pb-1">
            <span className="h-1 w-10 rounded-full bg-night-rim/75" />
          </div>

          {/* Header: washi standee disc with ring, name, Seat # · honor · alive/out, 40px close button */}
          <div className="relative flex shrink-0 items-center justify-between gap-3 border-b border-night-rim/50 px-4 pb-3 pt-1">
            <div className="flex min-w-0 items-center gap-3">
              <StandeeFigure
                standeeIndex={standeeIdx}
                alive={player.alive}
                sizeClass="h-12 w-12"
                shape="circle"
                ringClass={ringProps.ringClass}
                dashedRingClass={ringProps.dashedRingClass}
                showDeadCross
              />
              <div className="min-w-0">
                <h3 className="truncate font-sans text-base font-extrabold leading-tight text-moon-cream">
                  {player.name}
                </h3>
                <p className="mt-0.5 text-xs text-moon-muted">
                  Seat #{player.seat + 1} · ✦ {player.tokenCount} honor ·{' '}
                  <span className={player.alive ? 'text-emerald-300' : 'text-rose-300'}>
                    {player.alive ? 'alive' : 'out'}
                  </span>
                </p>
              </div>
            </div>
            <button
              type="button"
              aria-label="Close"
              data-testid="close-player-sheet-btn"
              onClick={onClose}
              className="btn-tab flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-lg font-bold"
            >
              ×
            </button>
          </div>

          <div className="relative min-h-0 flex-1 space-y-3.5 overflow-y-auto px-4 py-3.5">
            {/* ONLY YOU KNOW (omitted completely if no private facts) */}
            {notes.privateNotes.length > 0 && (
              <section
                data-testid="sheet-only-you-know"
                className="space-y-2 rounded-xl border border-dashed border-gold-seal/75 bg-gold-seal/8 p-3"
              >
                <h4 className="text-[0.65rem] font-extrabold uppercase tracking-[0.16em] text-gold-bright">
                  Only You Know
                </h4>
                <ul className="space-y-2">
                  {notes.privateNotes.map((item) => (
                    <li key={item.id} className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-moon-cream">
                        <span>{item.detailText}</span>
                        {item.staleAfterSwap && (
                          <span className="rounded border border-seal-crimson/70 bg-seal-crimson/30 px-1.5 py-0.5 text-[0.6rem] font-semibold text-moon-cream">
                            seen before a swap
                          </span>
                        )}
                      </div>
                      <p className="text-[0.7rem] text-moon-dim">
                        {item.sourceText}
                      </p>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {/* EVERYONE KNOWS */}
            <section data-testid="sheet-everyone-knows" className="space-y-1.5">
              <h4 className="text-[0.65rem] font-extrabold uppercase tracking-[0.16em] text-moon-dim">
                Everyone Knows
              </h4>
              {notes.publicNotes.length === 0 ? (
                <p className="rounded-lg border border-night-rim/40 bg-night-deep/55 px-3 py-2 text-xs text-moon-muted">
                  Nothing played yet this round
                </p>
              ) : (
                <ul className="space-y-1">
                  {notes.publicNotes.map((fact, idx) => (
                    <li
                      key={idx}
                      className="rounded-lg border border-night-rim/45 bg-night-deep/60 px-3 py-1.5 text-xs font-medium text-moon-cream"
                    >
                      {fact}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* YOUR NOTES */}
            <section
              data-testid="sheet-your-notes"
              className="space-y-2 border-t border-night-rim/45 pt-3"
            >
              <h4 className="text-[0.65rem] font-extrabold uppercase tracking-[0.16em] text-moon-cream">
                Your Notes
              </h4>
              <div className="flex flex-wrap gap-1.5">
                {GUESS_OPTIONS.map((opt) => {
                  const active = notes.guess === opt;
                  return (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => onSetGuess(player.id, active ? null : opt)}
                      className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-bold transition ${
                        active
                          ? `${guessBadgeClass(opt)} ring-1 ring-gold-seal`
                          : 'btn-tab'
                      }`}
                    >
                      <HouseIcon house={opt} className="h-3 w-3" />
                      {formatGuessLabel(opt)}
                    </button>
                  );
                })}
                {notes.guess !== null && (
                  <button
                    type="button"
                    onClick={() => onSetGuess(player.id, null)}
                    className="btn-tab min-h-[36px] px-2.5 py-1 text-xs text-moon-muted"
                  >
                    Clear
                  </button>
                )}
              </div>
              {onSetNoteText && (
                <input
                  type="text"
                  value={noteText}
                  maxLength={80}
                  onChange={(e) => onSetNoteText(player.id, e.target.value)}
                  placeholder="Your guess"
                  aria-label={`Your guess for ${player.name}`}
                  className="w-full rounded-lg border border-night-rim/65 bg-night-deep/75 px-3 py-2 text-xs text-moon-cream placeholder:text-moon-dim/80 focus:border-gold-seal focus:outline-none"
                />
              )}
            </section>
          </div>
        </motion.div>
      </div>
    );
  }

  // Laptop centered popup (triggered by seat notes icon)
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Notes for ${player.name}`}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end justify-center bg-night-deep/80 p-3 backdrop-blur-sm sm:items-center"
    >
      <motion.div
        data-testid="seat-notes-modal"
        data-sheet-variant="modal"
        initial={{ opacity: 0, y: 14, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.2 }}
        onClick={(e) => e.stopPropagation()}
        className="paper-panel paper-deckled w-full max-w-sm space-y-4 overflow-hidden rounded-2xl border p-4"
      >
        {/* Header with standee on warm washi backing */}
        <div className="relative flex items-center justify-between gap-2 border-b border-night-rim/50 pb-3">
          <div className="flex items-center gap-2.5">
            <StandeeFigure
              standeeIndex={standeeIdx}
              alive={player.alive}
              sizeClass="h-11 w-11"
              shape="square"
            />
            <div>
              <h3 className="font-brush text-lg leading-tight text-moon-cream">
                {player.name}
              </h3>
              <p className="text-[0.7rem] text-moon-dim">
                Seat #{player.seat + 1} · {player.alive ? 'Alive' : 'Out'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn-tab px-2.5 py-1 text-xs"
          >
            Close
          </button>
        </div>

        {/* Private Intel for this player */}
        <section className="relative space-y-1.5">
          <div className="flex items-center justify-between">
            <h4 className="text-[0.68rem] font-bold uppercase tracking-wider text-gold-bright">
              Only You Know
            </h4>
            <span className="rounded border border-gold-seal/60 bg-gold-seal/20 px-1.5 py-0.5 text-[0.58rem] font-extrabold uppercase tracking-wider text-gold-bright">
              Private
            </span>
          </div>

          {notes.privateNotes.length === 0 ? (
            <p className="text-xs text-moon-dim">
              No private peeks on {player.name} this round.
            </p>
          ) : (
            <ul className="space-y-1.5">
              {notes.privateNotes.map((item) => (
                <li
                  key={item.id}
                  className="paper-sheet flex flex-col gap-0.5 rounded-lg border border-gold-seal/45 px-2.5 py-1.5 text-xs text-moon-cream"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="font-semibold">{item.detailText}</span>
                    {item.staleAfterSwap && (
                      <span className="rounded border border-seal-crimson/70 bg-seal-crimson/30 px-1.5 py-0.5 text-[0.6rem] font-semibold text-moon-cream">
                        seen before a swap
                      </span>
                    )}
                  </div>
                  <span className="text-[0.65rem] text-moon-dim">
                    {item.sourceText}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Public Facts */}
        {notes.publicNotes.length > 0 && (
          <section className="relative space-y-1.5">
            <h4 className="text-[0.68rem] font-bold uppercase tracking-wider text-moon-dim">
              Everyone Knows
            </h4>
            <ul className="space-y-1">
              {notes.publicNotes.map((fact, idx) => (
                <li
                  key={idx}
                  className="rounded-lg border border-night-rim/45 bg-night-deep/60 px-2.5 py-1.5 text-xs text-moon-muted"
                >
                  {fact}
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Private Guess Tag (client-only, cleared each round) */}
        <section className="relative space-y-2 border-t border-night-rim/45 pt-3">
          <div className="flex items-center justify-between">
            <h4 className="text-[0.68rem] font-bold uppercase tracking-wider text-moon-cream">
              Your guess
            </h4>
            <span className="text-[0.62rem] text-moon-dim">
              Only you see this · clears next round
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {GUESS_OPTIONS.map((opt) => {
              const active = notes.guess === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => onSetGuess(player.id, active ? null : opt)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition ${
                    active
                      ? `${guessBadgeClass(opt)} ring-1 ring-gold-seal`
                      : 'btn-tab'
                  }`}
                >
                  <HouseIcon house={opt} className="h-3 w-3" />
                  {formatGuessLabel(opt)}
                </button>
              );
            })}
            {notes.guess !== null && (
              <button
                type="button"
                onClick={() => onSetGuess(player.id, null)}
                className="btn-tab px-2.5 py-1.5 text-xs text-moon-muted"
              >
                Clear
              </button>
            )}
          </div>
          {onSetNoteText && (
            <input
              type="text"
              value={noteText}
              maxLength={80}
              onChange={(e) => onSetNoteText(player.id, e.target.value)}
              placeholder="Your guess"
              aria-label={`Your guess for ${player.name}`}
              className="w-full rounded-lg border border-night-rim/65 bg-night-deep/75 px-2.5 py-1.5 text-xs text-moon-cream placeholder:text-moon-dim/80 focus:border-gold-seal focus:outline-none"
            />
          )}
        </section>
      </motion.div>
    </div>
  );
}
