import { useEffect, useState } from 'react';
import type { ClientMessage, TestTableMeta } from '@notn/shared';

type TestMsg = Extract<
  ClientMessage,
  {
    type:
      | 'TEST_ADD_BOT'
      | 'TEST_REMOVE_BOT'
      | 'TEST_SET_SEAT'
      | 'TEST_SET_BOT_MODE'
      | 'TEST_STEP_BOTS'
      | 'TEST_RUN_TO_NEXT_ROUND';
  }
>;

const DEVICE_PREVIEW_PRESETS = [
  { id: '360x740', label: '360×740', width: 360, height: 740 },
  { id: '390x844', label: '390×844', width: 390, height: 844 },
  { id: '768x1024', label: '768×1024', width: 768, height: 1024 },
  { id: '1366x768', label: '1366×768', width: 1366, height: 768 },
] as const;

interface TestTableBarProps {
  roomCode: string;
  testMeta: TestTableMeta;
  isPreviewFrame?: boolean;
  /** Controlled by GameTable so the "Show admin bar" pill lives cleanly in the top header with zero overlap */
  barHidden?: boolean;
  onSetBarHidden?: (hidden: boolean) => void;
  onSendTestMessage: (msg: TestMsg) => void;
}

export function TestTableBar({
  roomCode,
  testMeta,
  isPreviewFrame = false,
  barHidden: controlledHidden,
  onSetBarHidden,
  onSendTestMessage,
}: TestTableBarProps) {
  const [followAction, setFollowAction] = useState(true);
  const [internalHidden, setInternalHidden] = useState(isPreviewFrame);
  const barHidden = controlledHidden ?? internalHidden;
  const setBarHidden = (next: boolean) => {
    if (onSetBarHidden) {
      onSetBarHidden(next);
    } else {
      setInternalHidden(next);
    }
  };
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [previewPreset, setPreviewPreset] = useState<
    (typeof DEVICE_PREVIEW_PRESETS)[number] | null
  >(null);
  const [viewportSize, setViewportSize] = useState<{ w: number; h: number }>(() =>
    typeof window !== 'undefined'
      ? { w: window.innerWidth, h: window.innerHeight }
      : { w: 1366, h: 768 },
  );

  useEffect(() => {
    if (!previewPreset || typeof window === 'undefined') return undefined;
    const onResize = () =>
      setViewportSize({ w: window.innerWidth, h: window.innerHeight });
    onResize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [previewPreset]);

  // Follow the action: automatically switch to the next seat the game is waiting on
  useEffect(() => {
    if (!followAction) return;
    const currentSeat = testMeta.seats.find(
      (s) => s.playerId === testMeta.actingAsPlayerId,
    );
    if (currentSeat?.waitingForAction) return;
    const nextWaiting = testMeta.seats.find((s) => s.waitingForAction);
    if (nextWaiting && nextWaiting.playerId !== testMeta.actingAsPlayerId) {
      onSendTestMessage({ type: 'TEST_SET_SEAT', playerId: nextWaiting.playerId });
    }
  }, [followAction, testMeta.seats, testMeta.actingAsPlayerId, onSendTestMessage]);

  const previewUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?room=${encodeURIComponent(roomCode)}&preview=1`
      : `/?room=${encodeURIComponent(roomCode)}&preview=1`;

  // When hidden, GameTable renders the non-overlapping "Show admin bar" pill inside the top header row
  if (barHidden) {
    return null;
  }

  return (
    <>
      <div
        data-testid="test-table-bar"
        className="relative z-40 flex h-[34px] shrink-0 flex-nowrap items-center justify-between gap-1 border-b border-gold-seal/65 bg-night-deep/95 px-2 text-[0.68rem] text-moon-cream shadow-md md:h-auto md:flex-wrap md:gap-1.5 md:px-2.5 md:py-1.5"
      >
        {/* Seat switcher: single 32px horizontal scrolling row on phones, wrapped on md+ */}
        <div className="flex min-w-0 flex-1 flex-nowrap items-center gap-1 overflow-x-auto md:flex-wrap md:overflow-visible">
          <span className="hidden shrink-0 rounded border border-amber-400/70 bg-amber-500/20 px-1.5 py-0.5 text-[0.6rem] font-extrabold uppercase tracking-wider text-amber-200 md:inline">
            Test Table
          </span>

          {testMeta.seats.map((seat) => {
            const isActive = seat.playerId === testMeta.actingAsPlayerId;
            return (
              <div
                key={seat.playerId}
                className={`inline-flex h-[26px] shrink-0 items-center overflow-hidden rounded-lg border md:h-auto ${
                  isActive
                    ? 'border-gold-bright bg-gold-seal/25 ring-1 ring-gold-seal'
                    : 'border-night-rim/65 bg-night-indigo/90'
                }`}
              >
                <button
                  type="button"
                  data-testid={`test-seat-btn-${seat.playerId}`}
                  onClick={() =>
                    onSendTestMessage({
                      type: 'TEST_SET_SEAT',
                      playerId: seat.playerId,
                    })
                  }
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 font-semibold text-moon-cream transition hover:bg-night-mist/60 md:px-2 md:py-1"
                >
                  {seat.waitingForAction && (
                    <span
                      data-testid={`test-seat-waiting-${seat.playerId}`}
                      title="Waiting for action"
                      className="h-1.5 w-1.5 rounded-full bg-gold-bright shadow-[0_0_6px_var(--color-gold-bright)] md:h-2 md:w-2"
                    />
                  )}
                  <span className="hidden font-mono text-[0.6rem] text-moon-dim md:inline">
                    #{seat.seat + 1}
                  </span>
                  <span className="max-w-[4.5rem] truncate text-[11px] md:max-w-[5.5rem] md:text-[0.68rem]">
                    {seat.name}
                  </span>
                </button>

                {seat.isBot && (
                  <button
                    type="button"
                    data-testid={`test-bot-mode-${seat.playerId}`}
                    title={`Bot mode: ${seat.botMode}. Click to switch to ${
                      seat.botMode === 'AUTO' ? 'MANUAL' : 'AUTO'
                    }.`}
                    onClick={() =>
                      onSendTestMessage({
                        type: 'TEST_SET_BOT_MODE',
                        playerId: seat.playerId,
                        mode: seat.botMode === 'AUTO' ? 'MANUAL' : 'AUTO',
                      })
                    }
                    className={`hidden border-l border-night-rim/55 px-1.5 py-1 text-[0.58rem] font-extrabold uppercase tracking-wider transition md:inline-block ${
                      seat.botMode === 'MANUAL'
                        ? 'bg-seal-crimson/45 text-rose-100 hover:bg-seal-crimson/65'
                        : 'bg-night-slate/85 text-emerald-200 hover:bg-night-mist'
                    }`}
                  >
                    {seat.botMode === 'AUTO' ? 'Auto' : 'Manual'}
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {/* Phone compact "⋯" menu for Follow / Step / Next Round / Bot modes / Hide */}
        <div className="relative shrink-0 md:hidden">
          <button
            type="button"
            data-testid="test-mobile-menu-btn"
            aria-label="Test controls"
            onClick={() => setMobileMenuOpen((o) => !o)}
            className="btn-tab flex h-[26px] w-8 items-center justify-center text-sm font-bold"
          >
            ⋯
          </button>

          {mobileMenuOpen && (
            <>
              <div
                className="fixed inset-0 z-40"
                onClick={() => setMobileMenuOpen(false)}
              />
              <div
                data-testid="test-mobile-menu"
                className="paper-panel absolute top-full right-0 z-50 mt-1 flex w-48 flex-col gap-1 rounded-xl border border-gold-seal/65 p-2 shadow-2xl"
              >
                <button
                  type="button"
                  onClick={() => setFollowAction((v) => !v)}
                  className={`min-h-[34px] justify-start px-2.5 py-1 text-xs ${
                    followAction ? 'btn-seal' : 'btn-tab'
                  }`}
                >
                  Follow: {followAction ? 'On' : 'Off'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onSendTestMessage({ type: 'TEST_STEP_BOTS' });
                  }}
                  className="btn-tab btn-tab-gold min-h-[34px] justify-start px-2.5 py-1 text-xs"
                >
                  Step bots
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onSendTestMessage({ type: 'TEST_RUN_TO_NEXT_ROUND' });
                  }}
                  className="btn-tab min-h-[34px] justify-start px-2.5 py-1 text-xs"
                >
                  Run to next round
                </button>
                <button
                  type="button"
                  data-testid="hide-admin-bar-mobile-btn"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setBarHidden(true);
                  }}
                  className="btn-tab min-h-[34px] justify-start px-2.5 py-1 text-xs text-gold-bright"
                >
                  Hide admin bar
                </button>
              </div>
            </>
          )}
        </div>

        {/* Desktop Follow, Step, Run to next round, Hide bar, and Device preview buttons */}
        <div className="hidden flex-wrap items-center gap-1 md:flex">
          <button
            type="button"
            data-testid="test-follow-toggle"
            aria-pressed={followAction}
            onClick={() => setFollowAction((v) => !v)}
            className={`px-2 py-1 text-[0.64rem] ${
              followAction ? 'btn-seal' : 'btn-tab'
            }`}
          >
            Follow: {followAction ? 'On' : 'Off'}
          </button>

          <button
            type="button"
            data-testid="test-step-btn"
            onClick={() => onSendTestMessage({ type: 'TEST_STEP_BOTS' })}
            className="btn-tab btn-tab-gold px-2 py-1 text-[0.64rem]"
          >
            Step
          </button>

          <button
            type="button"
            data-testid="test-next-round-btn"
            onClick={() => onSendTestMessage({ type: 'TEST_RUN_TO_NEXT_ROUND' })}
            className="btn-tab px-2 py-1 text-[0.64rem]"
          >
            Next Round
          </button>

          <button
            type="button"
            data-testid="hide-admin-bar-btn"
            onClick={() => setBarHidden(true)}
            className="btn-tab px-2 py-1 text-[0.64rem] text-moon-muted"
          >
            Hide bar
          </button>

          {!isPreviewFrame && (
            <div className="ml-1 flex items-center gap-1 border-l border-night-rim/50 pl-1.5">
              {DEVICE_PREVIEW_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  data-testid={`test-preview-${preset.id}`}
                  onClick={() => setPreviewPreset(preset)}
                  className="btn-tab px-1.5 py-1 font-mono text-[0.6rem]"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Centered Device Preview iframe overlay — scales down cleanly to fit any laptop window with zero scrollbars */}
      {previewPreset && (() => {
        const availW = Math.max(240, viewportSize.w - 32);
        const availH = Math.max(240, viewportSize.h - 76);
        const scale = Math.min(
          1,
          availW / previewPreset.width,
          availH / previewPreset.height,
        );
        const pct = Math.round(scale * 100);
        const scaledW = Math.round(previewPreset.width * scale);
        const scaledH = Math.round(previewPreset.height * scale);

        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Device preview ${previewPreset.label}`}
            data-testid="device-preview-modal"
            onClick={() => setPreviewPreset(null)}
            className="fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden bg-night-deep/90 p-3 backdrop-blur-sm"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex max-h-full max-w-full flex-col items-center gap-2 overflow-hidden"
            >
              <div className="flex w-full items-center justify-between gap-3 rounded-xl border border-gold-seal/65 bg-night-indigo px-3 py-1.5 text-xs">
                <span
                  data-testid="device-preview-label"
                  className="font-mono font-bold text-gold-bright"
                >
                  {previewPreset.label} · {pct}% ({roomCode})
                </span>
                <div className="flex items-center gap-1.5">
                  {DEVICE_PREVIEW_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setPreviewPreset(p)}
                      className={`px-2 py-0.5 font-mono text-[0.65rem] ${
                        p.id === previewPreset.id ? 'btn-seal' : 'btn-tab'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    data-testid="close-device-preview-btn"
                    onClick={() => setPreviewPreset(null)}
                    className="btn-seal-crimson px-2.5 py-0.5 text-xs"
                  >
                    Close
                  </button>
                </div>
              </div>

              <div
                data-testid="device-preview-frame-wrap"
                style={{ width: `${scaledW}px`, height: `${scaledH}px` }}
                className="relative shrink-0 overflow-hidden rounded-2xl border-2 border-gold-seal/70 bg-night-deep shadow-2xl"
              >
                <iframe
                  title={`Night of the Ninja ${previewPreset.label} preview`}
                  src={previewUrl}
                  style={{
                    width: `${previewPreset.width}px`,
                    height: `${previewPreset.height}px`,
                    transform: `scale(${scale})`,
                    transformOrigin: 'top left',
                  }}
                  className="block border-0"
                />
              </div>
            </div>
          </div>
        );
      })()}
    </>
  );
}
