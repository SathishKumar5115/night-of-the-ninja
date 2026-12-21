import { soundManager } from '../lib/audio.js';
import type { PlayerPreferences, TitleFontChoice } from '../lib/player-settings.js';

const TITLE_FONT_OPTIONS: ReadonlyArray<{
  id: TitleFontChoice;
  label: string;
  desc: string;
  previewFontFamily: string;
  previewFontWeight: number;
}> = [
  {
    id: 'brush',
    label: 'Brush',
    desc: 'Japanese brush calligraphy',
    previewFontFamily: "'Yuji Boku', Georgia, serif",
    previewFontWeight: 400,
  },
  {
    id: 'classic',
    label: 'Classic',
    desc: 'Crisp Japanese serif',
    previewFontFamily: "'Shippori Mincho B1', Georgia, serif",
    previewFontWeight: 800,
  },
  {
    id: 'plain',
    label: 'Plain',
    desc: 'Cleanest sans-serif',
    previewFontFamily: "'Plus Jakarta Sans', ui-sans-serif, system-ui, sans-serif",
    previewFontWeight: 700,
  },
];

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

          {/* Title Font */}
          <div className="paper-sheet space-y-2.5 rounded-xl border border-night-rim/55 p-3.5">
            <div>
              <p className="text-sm font-bold text-moon-cream">Title Font</p>
              <p className="text-[0.72rem] text-moon-dim">
                Font used for card names, headings, and phase banners
              </p>
            </div>
            <div
              role="radiogroup"
              aria-label="Title font"
              className="grid grid-cols-3 gap-2"
            >
              {TITLE_FONT_OPTIONS.map((opt) => {
                const active = prefs.titleFont === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    data-testid={`title-font-${opt.id}`}
                    onClick={() => onUpdate({ titleFont: opt.id })}
                    className={`flex flex-col items-center gap-1 rounded-xl border px-2 py-2 text-center transition ${
                      active
                        ? 'border-gold-bright bg-gold-seal/20 text-moon-cream ring-1 ring-gold-seal/70'
                        : 'border-night-rim/55 bg-night-deep/60 text-moon-muted hover:border-gold-seal/55 hover:bg-night-mist/50'
                    }`}
                  >
                    <span
                      style={{
                        fontFamily: opt.previewFontFamily,
                        fontWeight: opt.previewFontWeight,
                      }}
                      className="text-base leading-tight text-moon-cream"
                    >
                      Shinobi
                    </span>
                    <span className="text-[0.68rem] font-bold text-gold-bright">
                      {opt.label}
                    </span>
                  </button>
                );
              })}
            </div>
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
