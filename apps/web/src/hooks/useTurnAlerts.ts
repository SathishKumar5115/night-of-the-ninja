import { useEffect, useRef } from 'react';
import { soundManager } from '../lib/audio.js';

const BASE_TITLE = 'Night of the Ninja';
const ALERT_TITLE = '🔔 Your Turn! · Night of the Ninja';

/**
 * Alerts the player when it becomes their turn:
 * - Plays a turn chime sound
 * - Vibrates briefly on phones where supported
 * - Flashes the browser tab title while the tab is in the background,
 *   restoring immediately when the player returns or their turn ends.
 */
export function useTurnAlerts(isMyTurn: boolean, stepId: string): void {
  const lastAlertedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isMyTurn) {
      lastAlertedKeyRef.current = null;
      if (typeof document !== 'undefined') {
        document.title = BASE_TITLE;
      }
      return;
    }

    const key = `${stepId}`;
    if (lastAlertedKeyRef.current !== key) {
      lastAlertedKeyRef.current = key;
      soundManager.play('honor-chime');
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate(120);
        }
      } catch {
        // Vibration blocked or unsupported
      }
    }

    if (typeof document === 'undefined') return;

    let flashTimer: number | null = null;
    let showingAlert = false;

    const stopFlash = () => {
      if (flashTimer !== null) {
        window.clearInterval(flashTimer);
        flashTimer = null;
      }
      document.title = BASE_TITLE;
    };

    const startFlashIfHidden = () => {
      if (!document.hidden) {
        stopFlash();
        return;
      }
      if (flashTimer !== null) return;
      showingAlert = true;
      document.title = ALERT_TITLE;
      flashTimer = window.setInterval(() => {
        if (!document.hidden) {
          stopFlash();
          return;
        }
        showingAlert = !showingAlert;
        document.title = showingAlert ? ALERT_TITLE : BASE_TITLE;
      }, 1_100);
    };

    startFlashIfHidden();
    document.addEventListener('visibilitychange', startFlashIfHidden);

    return () => {
      document.removeEventListener('visibilitychange', startFlashIfHidden);
      stopFlash();
    };
  }, [isMyTurn, stepId]);
}
