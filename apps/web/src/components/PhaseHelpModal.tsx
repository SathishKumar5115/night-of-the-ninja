import { motion } from 'motion/react';
import type { PlayerGameView } from '@notn/shared';
import { buildPhaseHelp } from '../lib/phase-help.js';

interface PhaseHelpModalProps {
  open: boolean;
  view: PlayerGameView;
  onClose: () => void;
}

export function PhaseHelpModal({ open, view, onClose }: PhaseHelpModalProps) {
  if (!open) return null;
  const help = buildPhaseHelp(view);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`What do I do: ${help.title}`}
      data-testid="phase-help-modal"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end justify-center bg-night-deep/80 p-2 backdrop-blur-sm sm:items-center sm:p-4"
    >
      <motion.div
        initial={{ opacity: 0, y: 18, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.2 }}
        onClick={(e) => e.stopPropagation()}
        className="paper-panel paper-deckled max-h-[82dvh] w-full max-w-md overflow-y-auto rounded-t-2xl border-2 border-gold-seal/70 p-4 text-left sm:rounded-2xl"
      >
        <div className="mx-auto mb-2.5 h-1 w-10 rounded-full bg-night-rim/70 sm:hidden" />

        <div className="relative flex items-start justify-between gap-2 border-b border-night-rim/50 pb-2.5">
          <div>
            <p className="text-[0.65rem] font-bold uppercase tracking-[0.2em] text-gold-bright">
              What do I do now?
            </p>
            <h3 className="font-brush mt-0.5 text-xl text-moon-cream">
              {help.title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn-tab min-h-[36px] px-3 py-1 text-xs"
          >
            Got it
          </button>
        </div>

        <p className="relative mt-3 text-sm leading-relaxed text-moon-cream">
          {help.summary}
        </p>

        {help.buttonHints.length > 0 && (
          <div className="paper-sheet relative mt-3 space-y-2 rounded-xl border border-gold-seal/40 p-3">
            <h4 className="text-[0.66rem] font-bold uppercase tracking-wider text-gold-bright">
              Buttons on this screen
            </h4>
            <ul className="space-y-1.5 text-xs text-moon-cream">
              {help.buttonHints.map((hint, idx) => (
                <li key={idx}>
                  <span className="font-bold text-gold-bright">{hint.label}: </span>
                  <span className="text-moon-muted">{hint.detail}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {help.bullets.length > 0 && (
          <ul className="relative mt-3 list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-moon-muted">
            {help.bullets.map((b, idx) => (
              <li key={idx}>{b}</li>
            ))}
          </ul>
        )}
      </motion.div>
    </div>
  );
}
