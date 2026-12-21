import { motion } from 'motion/react';
import type { NinjaCard } from '@notn/shared';
import { CATEGORY_STYLES, getCardGuide } from '../lib/theme.js';
import { NinjaCardFrame } from './CardFrame.js';
import { CategoryIcon } from './PhaseIcon.js';

interface CardExplainModalProps {
  card: NinjaCard | null;
  onClose: () => void;
}

export function CardExplainModal({ card, onClose }: CardExplainModalProps) {
  if (!card) return null;
  const entry = getCardGuide(card.kind);
  const style = CATEGORY_STYLES[card.category];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Card guide: ${entry.name}`}
      data-testid="card-explain-modal"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end justify-center bg-night-deep/80 p-2 backdrop-blur-sm sm:items-center sm:p-4"
    >
      <motion.div
        initial={{ opacity: 0, y: 20, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.22 }}
        onClick={(e) => e.stopPropagation()}
        className={`paper-panel paper-deckled max-h-[88dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl border-2 p-4 sm:rounded-2xl ${style.border}`}
      >
        <div className="mx-auto mb-2.5 h-1 w-10 rounded-full bg-night-rim/70 sm:hidden" />

        <div className="relative flex flex-col items-center gap-3 sm:flex-row sm:items-start">
          <div className="shrink-0">
            <NinjaCardFrame card={card} size="lg" />
          </div>

          <div className="w-full min-w-0 flex-1 text-left">
            <div className="flex items-start justify-between gap-2">
              <span
                className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[0.68rem] font-semibold uppercase ${style.badge}`}
              >
                <CategoryIcon category={card.category} className="h-3.5 w-3.5" />
                {style.label}
                {card.initiative !== null ? ` #${card.initiative}` : ''}
              </span>
              <button
                type="button"
                onClick={onClose}
                className="btn-tab min-h-[36px] px-3 py-1 text-xs"
              >
                Close
              </button>
            </div>
            <h3 className="font-brush mt-1.5 text-2xl leading-tight text-moon-cream">
              {entry.name}
            </h3>
            <p className="mt-0.5 text-xs text-moon-muted">{entry.whenItActs}</p>

            <p className="mt-2.5 text-sm font-medium text-moon-cream">
              {entry.summary}
            </p>
          </div>
        </div>

        <div className="relative mt-3 rounded-lg border border-night-rim/45 bg-night-deep/65 p-2.5 text-xs italic text-moon-muted">
          “{entry.printedText}”
        </div>

        <div className="paper-sheet relative mt-2.5 rounded-lg border border-night-rim/55 p-2.5 text-xs text-moon-cream">
          <span className="font-semibold text-gold-bright">Target: </span>
          {entry.targetRule}
        </div>

        <div className="relative mt-3">
          <h4 className="text-[0.7rem] font-bold uppercase tracking-wider text-moon-dim">
            Rulings &amp; Tips
          </h4>
          <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-moon-muted">
            {entry.clarifications.map((c, idx) => (
              <li key={idx}>{c}</li>
            ))}
          </ul>
        </div>
      </motion.div>
    </div>
  );
}
