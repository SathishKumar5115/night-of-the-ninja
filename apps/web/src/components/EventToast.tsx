import { AnimatePresence, motion } from 'motion/react';
import type { ToastNotice } from '../lib/log-format.js';

interface EventToastProps {
  toast: ToastNotice | null;
}

/**
 * Displays queued 4-second kill and honor banners directly beneath the header/status bar
 * so they never cover the center prompt.
 */
export function EventToast({ toast }: EventToastProps) {
  const accent =
    toast?.kind === 'KILL'
      ? 'border-seal-crimson bg-night-indigo/95'
      : 'border-gold-seal bg-night-indigo/95';

  return (
    <div
      aria-live="polite"
      className="pointer-events-none relative z-30 flex justify-center px-3"
    >
      <AnimatePresence mode="wait">
        {toast && (
          <motion.div
            key={toast.id}
            data-testid="event-toast"
            initial={{ opacity: 0, y: -8, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.97 }}
            transition={{ duration: 0.2 }}
            className={`paper-panel my-1 flex max-w-md items-center gap-2 rounded-xl border-2 px-3.5 py-1.5 text-xs shadow-xl backdrop-blur-md ${accent}`}
          >
            {toast.isPrivate && (
              <span className="rounded border border-gold-seal/65 bg-gold-seal/20 px-1.5 py-0.5 text-[0.56rem] font-extrabold uppercase tracking-wider text-gold-bright">
                Private
              </span>
            )}
            <span className="font-bold uppercase tracking-wider text-gold-bright">
              {toast.label}:
            </span>
            <span className="font-semibold text-moon-cream">{toast.text}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
