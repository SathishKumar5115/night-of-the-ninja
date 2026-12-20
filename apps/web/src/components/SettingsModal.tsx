import { soundManager } from '../lib/audio.js';
import type { PlayerPreferences } from '../lib/player-settings.js';

interface SettingsModalProps {
  open: boolean;
  prefs: PlayerPreferences;
  onUpdate: (patch: Partial<PlayerPreferences>) => void;
  onClose: () => void;
}

export function SettingsModal({
  open,
  prefs,
  onUpdate,
  onClose,
}: SettingsModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-night-deep/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Player Settings"
      data-testid="settings-modal"
    >
      <div className="paper-panel paper-deckled relative w-full max-w-md space-y-5 overflow-hidden rounded-2xl border p-5 sm:p-6">
        <div className="relative flex items-start justify-between gap-3 border-b border-night-rim/45 pb-3">
          <div>
            <p className="text-[0.65rem] font-semibold uppercase tracking-[0.2em] text-gold-bright">
              Personal Preferences
            </p>
            <h2 className="font-brush mt-0.5 text-2xl text-moon-cream">
              Settings
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn-tab px-3 py-1.5 text-xs"
          >
            Close
          </button>
        </div>

        <div className="relative space-y-4">
          {/* Sound Volume + Mute */}
          <div className="paper-sheet space-y-2.5 rounded-xl border border-night-rim/55 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-sm font-bold text-moon-cream">Sound Effects</p>
                <p className="text-[0.72rem] text-moon-dim">
                  Turn alerts, card plays, and phase drums
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={!prefs.muted}
                onClick={() => onUpdate({ muted: !prefs.muted })}
                className={
                  !prefs.muted
                    ? 'btn-seal px-3 py-1.5 text-xs'
                    : 'btn-tab px-3 py-1.5 text-xs'
                }
              >
                {prefs.muted ? 'Muted' : 'On'}
              </button>
            </div>

            <div className="flex items-center gap-3 pt-1">
              <label
                htmlFor="pref-volume-slider"
                className="text-xs font-semibold text-moon-muted"
              >
                Volume
              </label>
              <input
                id="pref-volume-slider"
                type="range"
                min={0}
                max={100}
                step={5}
                value={prefs.muted ? 0 : prefs.volumePercent}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  onUpdate({ volumePercent: next, muted: next === 0 });
                }}
                onMouseUp={() => soundManager.play('card-play')}
                onTouchEnd={() => soundManager.play('card-play')}
                className="h-2 flex-1 cursor-pointer accent-gold-seal"
              />
              <span className="w-10 text-right font-mono text-xs font-bold text-gold-bright">
                {prefs.muted ? '0%' : `${prefs.volumePercent}%`}
              </span>
            </div>
          </div>

          {/* Reduce Motion */}
          <div className="paper-sheet flex items-center justify-between gap-3 rounded-xl border border-night-rim/55 p-3.5">
            <div>
              <p className="text-sm font-bold text-moon-cream">Reduce Motion</p>
              <p className="text-[0.72rem] text-moon-dim">
                Disables card &amp; banner animations (follows system default)
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={prefs.reduceMotion}
              data-testid="toggle-reduce-motion"
              onClick={() => onUpdate({ reduceMotion: !prefs.reduceMotion })}
              className={
                prefs.reduceMotion
                  ? 'btn-seal shrink-0 px-3 py-1.5 text-xs'
                  : 'btn-tab shrink-0 px-3 py-1.5 text-xs'
              }
            >
              {prefs.reduceMotion ? 'On' : 'Off'}
            </button>
          </div>

          {/* Larger Text */}
          <div className="paper-sheet flex items-center justify-between gap-3 rounded-xl border border-night-rim/55 p-3.5">
            <div>
              <p className="text-sm font-bold text-moon-cream">Larger Text</p>
              <p className="text-[0.72rem] text-moon-dim">
                Scales interface text up for easier reading on phones
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={prefs.largeText}
              data-testid="toggle-large-text"
              onClick={() => onUpdate({ largeText: !prefs.largeText })}
              className={
                prefs.largeText
                  ? 'btn-seal shrink-0 px-3 py-1.5 text-xs'
                  : 'btn-tab shrink-0 px-3 py-1.5 text-xs'
              }
            >
              {prefs.largeText ? 'On' : 'Off'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
