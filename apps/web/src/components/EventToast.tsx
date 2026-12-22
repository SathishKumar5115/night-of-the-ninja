import { AnimatePresence, motion } from 'motion/react';
import type { ToastNotice } from '../lib/log-format.js';
import { HonorSeal } from './LogMark.js';

interface EventToastProps {
  toast: ToastNotice | null;
}

/**
 * Displays queued 4-second Honor notices directly beneath the header/status bar:
 * gold star seal + gold text, with no pill box and no border frame.
 */
export function EventToast({ toast }: EventToastProps) {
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
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.2 }}
            className="my-1 flex max-w-md items-center gap-2 px-2 py-0.5 text-xs font-semibold text-gold-bright drop-shadow-[0_1px_6px_rgba(6,11,20,0.95)]"
          >
            <HonorSeal size="sm" />
            <span>{toast.text}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
