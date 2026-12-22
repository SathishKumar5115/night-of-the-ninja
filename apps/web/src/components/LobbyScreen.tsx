import { useState } from 'react';
import {
  ROOM_SETTINGS_PRESETS,
  type AuthUser,
  type ClientMessage,
  type GameAction,
  type PlayerGameView,
  type RoomSettings,
  type RoomSettingsPresetKey,
  type TestTableMeta,
} from '@notn/shared';
import { buildResponsiveSrcSet, getStandeeArtBase } from '../lib/theme.js';
import { NumberStepper } from './NumberStepper.js';
import { ShurikenTokenIcon } from './PhaseIcon.js';
import { TableBackground } from './TableBackground.js';

interface LobbyScreenProps {
  view: PlayerGameView;
  playerId: string | null;
  currentUser: AuthUser | null;
  testMeta?: TestTableMeta | null;
  error: string | null;
  muted: boolean;
  onToggleMute: () => void;
  onAction: (action: GameAction) => void;
  onSendTestMessage?: (
    msg: Extract<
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
    >,
  ) => void;
  onOpenGuidebook: () => void;
  onOpenSeatMenu: () => void;
  onOpenLeaderboard: () => void;
  onOpenProfile: (profileId: string) => void;
  onOpenSettings: () => void;
  onLeaveHome: () => void;
}

const PRESET_LABELS: Record<RoomSettingsPresetKey, string> = {
  RELAXED: 'Relaxed',
  NORMAL: 'Normal',
  FAST: 'Fast',
};

const TIMER_FIELDS: {
  key: keyof Pick<
    RoomSettings,
    | 'houseViewMs'
    | 'draftPickMs'
    | 'declareMs'
    | 'resolveActionMs'
    | 'reactionMs'
    | 'revealBeatMs'
  >;
  label: string;
  minSec: number;
  maxSec: number;
  decisionStep: boolean;
}[] = [
  { key: 'houseViewMs', label: 'House View', minSec: 3, maxSec: 120, decisionStep: true },
  { key: 'draftPickMs', label: 'Draft Picks', minSec: 5, maxSec: 180, decisionStep: true },
  { key: 'declareMs', label: 'Night Play / Pass', minSec: 5, maxSec: 120, decisionStep: true },
  { key: 'resolveActionMs', label: 'Target Choices', minSec: 5, maxSec: 180, decisionStep: true },
  { key: 'reactionMs', label: 'Reaction Window', minSec: 3, maxSec: 60, decisionStep: true },
  { key: 'revealBeatMs', label: 'Reveal', minSec: 2, maxSec: 60, decisionStep: false },
];

function detectActivePreset(settings: RoomSettings): RoomSettingsPresetKey | 'CUSTOM' {
  if (!settings.timersEnabled) return 'CUSTOM';
  for (const key of ['RELAXED', 'NORMAL', 'FAST'] as const) {
    const p = ROOM_SETTINGS_PRESETS[key];
    if (
      settings.houseViewMs === p.houseViewMs &&
      settings.draftPickMs === p.draftPickMs &&
      settings.declareMs === p.declareMs &&
      settings.resolveActionMs === p.resolveActionMs &&
      settings.reactionMs === p.reactionMs &&
      settings.revealBeatMs === p.revealBeatMs
    ) {
      return key;
    }
  }
  return 'CUSTOM';
}

export function LobbyScreen({
  view,
  playerId,
  currentUser,
  testMeta = null,
  error,
  muted,
  onToggleMute,
  onAction,
  onSendTestMessage,
  onOpenGuidebook,
  onOpenSeatMenu,
  onOpenLeaderboard,
  onOpenProfile,
  onOpenSettings,
  onLeaveHome,
}: LobbyScreenProps) {
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const [settingsExpanded, setSettingsExpanded] = useState(false);
  const isHost = playerId !== null && view.hostId === playerId;
  const selfPlayer = playerId ? view.players.find((p) => p.id === playerId) : undefined;
  const isSelfReady = Boolean(selfPlayer?.lobbyReady);
  const readyCount = view.players.filter((p) => p.lobbyReady).length;
  const allReady = view.players.length > 0 && readyCount === view.players.length;
  const canStart =
    view.players.length >= 4 && view.players.length <= 11 && allReady;
  const settings = view.settings;
  const activePreset = detectActivePreset(settings);

  const joinLink =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?room=${view.roomCode}`
      : `/?room=${view.roomCode}`;

  const canWebShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const handleShareOrCopy = async () => {
    if (canWebShare) {
      try {
        await navigator.share({
          title: 'Night of the Ninja',
          text: `Join my Night of the Ninja room (${view.roomCode})!`,
          url: joinLink,
        });
        setShareFeedback('Shared!');
        window.setTimeout(() => setShareFeedback(null), 2000);
        return;
      } catch (err) {
        // User cancelled share sheet -> do not overwrite clipboard silently
        if (err instanceof Error && err.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(joinLink);
      setShareFeedback('Link Copied!');
      window.setTimeout(() => setShareFeedback(null), 2000);
    } catch {
      // Clipboard may be blocked on plain HTTP LAN
    }
  };

  const updateSettings = (patch: Partial<RoomSettings>) => {
    if (!isHost || !playerId) return;
    onAction({
      type: 'UPDATE_SETTINGS',
      playerId,
      settings: patch,
    });
  };

  const applyPreset = (presetKey: RoomSettingsPresetKey) => {
    updateSettings({ ...ROOM_SETTINGS_PRESETS[presetKey] });
  };

  const handleTimerSecondsChange = (
    key: (typeof TIMER_FIELDS)[number]['key'],
    minSec: number,
    maxSec: number,
    nextSec: number,
  ) => {
    const clamped = Math.max(minSec, Math.min(maxSec, nextSec));
    updateSettings({ [key]: clamped * 1_000 });
  };

  const handleHonorChange = (next: number) => {
    const clamped = Math.max(4, Math.min(30, next));
    updateSettings({ winningHonorScore: clamped });
  };

  return (
    <div className="safe-shell relative flex min-h-[100dvh] flex-col items-center justify-center px-4 py-3 sm:py-4">
      <TableBackground mood="night" />

      <div className="paper-panel paper-deckled relative z-10 w-full max-w-3xl space-y-3.5 overflow-hidden rounded-2xl border p-4 backdrop-blur-md sm:p-5">
        {testMeta?.enabled && (
          <div
            data-testid="test-table-ribbon"
            className="relative flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/70 bg-amber-500/15 px-3.5 py-2 text-xs text-amber-100"
          >
            <div className="flex items-center gap-2">
              <span className="rounded bg-amber-400 px-1.5 py-0.5 text-[0.62rem] font-extrabold uppercase tracking-wider text-night-deep">
                Test Table
              </span>
              <span className="font-semibold">
                Private admin sandbox · No stats recorded · Bots are always ready
              </span>
            </div>
            <button
              type="button"
              data-testid="test-add-bot-btn"
              disabled={view.players.length >= 11}
              onClick={() => onSendTestMessage?.({ type: 'TEST_ADD_BOT' })}
              className="btn-seal px-3 py-1.5 text-xs"
            >
              + Add Bot ({view.players.length}/11)
            </button>
          </div>
        )}

        {/* Room code & link (always plain monospace so letters like U/V or 1/7 are unmistakable) */}
        <div className="relative flex flex-wrap items-center justify-between gap-2.5 border-b border-night-rim/45 pb-3">
          <div>
            <p className="text-[0.68rem] font-semibold uppercase tracking-widest text-moon-dim">
              Room Code
            </p>
            <div
              data-testid="lobby-room-code"
              className="font-mono text-3xl font-extrabold tracking-[0.22em] text-gold-bright sm:text-4xl"
            >
              {view.roomCode}
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={handleShareOrCopy}
              className="btn-tab btn-tab-gold px-3 py-2 text-xs"
            >
              {shareFeedback ?? (canWebShare ? 'Share Invite' : 'Copy Link')}
            </button>
            <button
              type="button"
              onClick={onOpenSeatMenu}
              className="btn-tab px-2.5 py-2 text-xs"
            >
              Seat Code
            </button>
            <button
              type="button"
              onClick={onOpenLeaderboard}
              className="btn-tab px-2.5 py-2 text-xs"
            >
              Leaderboard
            </button>
            <button
              type="button"
              onClick={onOpenGuidebook}
              className="btn-tab px-2.5 py-2 text-xs"
            >
              Rulebook
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              className="btn-tab px-2.5 py-2 text-xs"
            >
              Settings
            </button>
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={muted ? 'Unmute sound' : 'Mute sound'}
              className="btn-tab px-2.5 py-2 text-xs"
            >
              {muted ? 'Muted' : 'Sound'}
            </button>
          </div>
        </div>

        <div className="relative rounded-lg border border-night-rim/45 bg-night-deep/65 px-3 py-2 text-[0.7rem] text-moon-dim break-all">
          Share link: <span className="text-moon-cream">{joinLink}</span>
        </div>

        {error && (
          <div className="relative rounded-lg border border-seal-crimson/70 bg-seal-crimson/25 px-3 py-2 text-xs text-moon-cream">
            {error}
          </div>
        )}

        {/* Seated players with their standees */}
        <div className="relative">
          <div className="mb-2 flex items-center justify-between text-xs">
            <span className="font-bold uppercase tracking-wider text-moon-cream">
              Shinobi Seated ({view.players.length}/11)
            </span>
            <span className="text-moon-muted">
              {view.players.length < 4
                ? `Need ${4 - view.players.length} more to start`
                : view.players.length % 2 === 1
                  ? 'Odd count · Ronin active'
                  : 'Even count · Lotus vs. Crane'}
            </span>
          </div>

          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {view.players.map((p) => {
              const standeeBase = getStandeeArtBase(
                p.avatarStandee ? p.avatarStandee - 1 : p.seat,
              );
              const canViewProfile = Boolean(currentUser && p.profileId);
              return (
                <li
                  key={p.id}
                  className="paper-sheet flex items-center justify-between rounded-xl border border-night-rim/60 px-2.5 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <div className="flex h-10 w-10 shrink-0 items-end justify-center overflow-hidden rounded-lg border border-gold-seal/35 bg-gradient-to-b from-moon-cream/30 via-night-mist/30 to-night-deep/55 p-0.5">
                      <img
                        src={`${standeeBase}-320.webp`}
                        srcSet={buildResponsiveSrcSet(standeeBase)}
                        sizes="48px"
                        alt=""
                        className="h-full w-full object-contain drop-shadow"
                      />
                    </div>
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        p.connected ? 'bg-emerald-400' : 'bg-moon-dim/60'
                      }`}
                    />
                    {canViewProfile ? (
                      <button
                        type="button"
                        onClick={() => onOpenProfile(p.profileId!)}
                        className="truncate text-sm font-semibold text-moon-cream underline decoration-gold-seal/60 underline-offset-4 transition hover:text-gold-bright"
                      >
                        {p.name}
                      </button>
                    ) : (
                      <span className="truncate text-sm font-semibold text-moon-cream">
                        {p.name}
                      </span>
                    )}
                    {p.id === view.hostId && (
                      <span className="rounded border border-gold-seal/50 bg-gold-seal/20 px-1.5 py-0.5 text-[0.62rem] font-bold text-gold-bright">
                        Host
                      </span>
                    )}
                    {p.id === playerId && (
                      <span className="rounded border border-night-rim bg-night-mist/70 px-1.5 py-0.5 text-[0.62rem] font-semibold text-moon-cream">
                        You
                      </span>
                    )}
                    <span
                      data-testid={`lobby-ready-${p.id}`}
                      className={`rounded border px-1.5 py-0.5 text-[0.62rem] font-bold ${
                        p.lobbyReady
                          ? 'border-emerald-400/55 bg-emerald-500/20 text-emerald-200'
                          : 'border-night-rim/55 bg-night-deep/60 text-moon-dim'
                      }`}
                    >
                      {p.lobbyReady ? 'Ready' : 'Not Ready'}
                    </span>
                  </div>

                  {isHost && p.id !== playerId && (
                    testMeta?.enabled &&
                    testMeta.seats.some((s) => s.playerId === p.id && s.isBot) ? (
                      <button
                        type="button"
                        data-testid={`test-remove-bot-${p.id}`}
                        onClick={() =>
                          onSendTestMessage?.({
                            type: 'TEST_REMOVE_BOT',
                            playerId: p.id,
                          })
                        }
                        className="btn-seal-crimson px-2 py-1 text-[0.65rem]"
                      >
                        Remove
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          onAction({
                            type: 'KICK_PLAYER',
                            playerId: playerId!,
                            targetPlayerId: p.id,
                          })
                        }
                        className="btn-seal-crimson px-2 py-1 text-[0.65rem]"
                      >
                        Kick
                      </button>
                    )
                  )}
                </li>
              );
            })}
          </ul>
        </div>

        {/* Room Settings (collapsible so Lobby fits 720px tall without scrolling; Host editable, read-only for others) */}
        <section
          data-testid="room-settings-panel"
          className="paper-sheet relative rounded-xl border border-night-rim/60 p-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              data-testid="toggle-room-settings-btn"
              aria-expanded={settingsExpanded}
              onClick={() => setSettingsExpanded((o) => !o)}
              className="flex items-center gap-2 text-left"
            >
              <span className="text-xs font-bold uppercase tracking-wider text-gold-bright">
                Room Settings {settingsExpanded ? '▴' : '▾'}
              </span>
              <span className="rounded border border-night-rim/55 bg-night-deep/65 px-2 py-0.5 text-[0.66rem] font-semibold text-moon-muted">
                {settings.timersEnabled
                  ? activePreset === 'CUSTOM'
                    ? 'Custom'
                    : PRESET_LABELS[activePreset]
                  : 'Timers Off'}
              </span>
            </button>

            {/* Honor to Win always visible in header */}
            <div className="flex items-center gap-2 rounded-lg border border-gold-seal/45 bg-night-deep/65 px-2.5 py-1">
              <ShurikenTokenIcon className="h-3.5 w-3.5" />
              <span className="text-[0.68rem] font-semibold text-moon-muted">
                Honor to Win
              </span>
              {isHost ? (
                <NumberStepper
                  value={settings.winningHonorScore}
                  min={4}
                  max={30}
                  label="Honor to Win"
                  valueTestId="setting-winning-honor"
                  onChange={handleHonorChange}
                />
              ) : (
                <span
                  data-testid="setting-winning-honor"
                  className="ml-1 font-mono text-xs font-extrabold text-gold-bright"
                >
                  {settings.winningHonorScore}
                </span>
              )}
            </div>
          </div>

          {testMeta?.enabled && !settingsExpanded && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-night-rim/35 pt-2">
              <button
                type="button"
                data-testid="toggle-keep-lobby-order"
                disabled={!isHost}
                aria-pressed={Boolean(settings.keepLobbyOrder)}
                onClick={() =>
                  updateSettings({ keepLobbyOrder: !settings.keepLobbyOrder })
                }
                className={`px-2.5 py-1 text-[0.7rem] ${
                  settings.keepLobbyOrder ? 'btn-seal' : 'btn-tab'
                }`}
              >
                Keep lobby order: {settings.keepLobbyOrder ? 'On' : 'Off'}
              </button>
              <button
                type="button"
                disabled={!isHost}
                onClick={() => updateSettings({ timersEnabled: !settings.timersEnabled })}
                aria-pressed={!settings.timersEnabled}
                className={`px-2.5 py-1 text-[0.7rem] ${
                  settings.timersEnabled ? 'btn-tab btn-tab-gold' : 'btn-seal'
                }`}
              >
                {settings.timersEnabled ? 'Timers: On' : 'Timers: Off'}
              </button>
            </div>
          )}

          {settingsExpanded && (
            <div className="mt-2.5 space-y-2.5 border-t border-night-rim/40 pt-2.5">
              <p className="text-[0.68rem] text-moon-dim">
                {isHost
                  ? 'Shared by all players (no-tell timing). Locks when match starts.'
                  : 'Read-only · Configured by host before match starts.'}
              </p>

              {/* Presets & Timers On/Off */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(['RELAXED', 'NORMAL', 'FAST'] as const).map((presetKey) => {
                    const isActive = activePreset === presetKey;
                    return (
                      <button
                        key={presetKey}
                        type="button"
                        disabled={!isHost}
                        onClick={() => applyPreset(presetKey)}
                        className={`px-2.5 py-1 text-[0.7rem] ${
                          isActive ? 'btn-seal' : 'btn-tab'
                        }`}
                      >
                        {PRESET_LABELS[presetKey]}
                      </button>
                    );
                  })}
                  {activePreset === 'CUSTOM' && settings.timersEnabled && (
                    <span className="rounded border border-night-rim/60 bg-night-deep/65 px-2 py-1 text-[0.66rem] font-semibold text-moon-muted">
                      Custom
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {testMeta?.enabled && (
                    <button
                      type="button"
                      data-testid="toggle-keep-lobby-order"
                      disabled={!isHost}
                      aria-pressed={Boolean(settings.keepLobbyOrder)}
                      onClick={() =>
                        updateSettings({ keepLobbyOrder: !settings.keepLobbyOrder })
                      }
                      className={`px-2.5 py-1 text-[0.7rem] ${
                        settings.keepLobbyOrder ? 'btn-seal' : 'btn-tab'
                      }`}
                    >
                      Keep lobby order: {settings.keepLobbyOrder ? 'On' : 'Off'}
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={!isHost}
                    onClick={() => updateSettings({ timersEnabled: !settings.timersEnabled })}
                    aria-pressed={!settings.timersEnabled}
                    className={`px-2.5 py-1 text-[0.7rem] ${
                      settings.timersEnabled ? 'btn-tab btn-tab-gold' : 'btn-seal'
                    }`}
                  >
                    {settings.timersEnabled ? 'Timers: On' : 'Timers: Off'}
                  </button>
                </div>
              </div>

              {/* Per-step timer lengths (custom paper steppers, zero browser number spinners) */}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {TIMER_FIELDS.map((field) => {
                  const sec = Math.round(settings[field.key] / 1_000);
                  const disabledByOff = !settings.timersEnabled && field.decisionStep;
                  return (
                    <div
                      key={field.key}
                      className={`flex items-center justify-between gap-2 rounded-lg border border-night-rim/45 bg-night-deep/55 px-2.5 py-1.5 text-[0.7rem] ${
                        disabledByOff ? 'opacity-50' : ''
                      }`}
                    >
                      <span className="truncate font-medium text-moon-muted">
                        {field.label}
                      </span>
                      {isHost ? (
                        <NumberStepper
                          value={sec}
                          min={field.minSec}
                          max={field.maxSec}
                          unit="s"
                          disabled={disabledByOff}
                          label={`${field.label} seconds`}
                          onChange={(nextSec) =>
                            handleTimerSecondsChange(
                              field.key,
                              field.minSec,
                              field.maxSec,
                              nextSec,
                            )
                          }
                        />
                      ) : (
                        <span className="shrink-0 font-mono text-xs font-bold text-moon-cream">
                          {disabledByOff ? 'Off' : `${sec}s`}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>

              {!settings.timersEnabled && (
                <p className="text-[0.68rem] text-gold-bright">
                  Decision timers are off — every step waits for players to lock in (short Reveal &amp; phase beats still auto-advance).
                </p>
              )}
            </div>
          )}
        </section>

        {/* Footer controls */}
        <div className="relative flex flex-wrap items-center justify-between gap-2 border-t border-night-rim/45 pt-4">
          <button
            type="button"
            onClick={() => {
              if (playerId) {
                onAction({ type: 'LEAVE_PLAYER', playerId });
              }
              onLeaveHome();
            }}
            className="btn-tab px-3 py-2 text-xs"
          >
            Leave Lobby
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {selfPlayer && (
              <button
                type="button"
                data-testid="lobby-ready-toggle"
                onClick={() =>
                  onAction({ type: 'TOGGLE_LOBBY_READY', playerId: selfPlayer.id })
                }
                className={
                  isSelfReady
                    ? 'btn-tab border-emerald-400/65 px-4 py-2 text-xs text-emerald-200'
                    : 'btn-seal px-4 py-2 text-xs'
                }
              >
                {isSelfReady ? 'Ready ✓ (Tap to Cancel)' : 'Mark Ready'}
              </button>
            )}

            {isHost ? (
              <button
                type="button"
                disabled={!canStart}
                onClick={() =>
                  onAction({
                    type: 'START_GAME',
                    playerId: playerId!,
                    stepId: view.stepId,
                  })
                }
                className="btn-seal px-5 py-2.5 text-sm"
              >
                {view.players.length < 4
                  ? `Start Game (${view.players.length}/4)`
                  : !allReady
                    ? `Waiting on Ready (${readyCount}/${view.players.length})`
                    : 'Start Game'}
              </button>
            ) : (
              <span className="text-xs text-moon-muted">
                {allReady && view.players.length >= 4
                  ? 'Everyone ready · Waiting for host…'
                  : `Ready: ${readyCount}/${view.players.length}`}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
