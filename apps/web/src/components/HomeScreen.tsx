import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import type { AuthUser } from '@notn/shared';
import {
  ApiError,
  createRoomOnServer,
  fetchActiveRoom,
  fetchRoomStatus,
} from '../lib/api.js';
import {
  formatDailyLimitMessage,
  ROOMS_UNAVAILABLE_MESSAGE,
} from '../lib/limit-message.js';
import { getOrCreateSessionToken } from '../lib/session.js';
import { buildResponsiveSrcSet, getStandeeArtBase } from '../lib/theme.js';
import { ShurikenTokenIcon } from './PhaseIcon.js';
import { TableBackground } from './TableBackground.js';

interface HomeScreenProps {
  initialName: string;
  initialRoomCode?: string;
  currentUser: AuthUser | null;
  canCreateTestTable?: boolean;
  muted: boolean;
  onToggleMute: () => void;
  onEnterRoom: (
    roomCode: string,
    name: string,
    rejoinCode?: string,
    spectateOnly?: boolean,
  ) => void;
  onOpenGuidebook: () => void;
  onOpenTutorial: () => void;
  onOpenAuth: () => void;
  onOpenProfile: () => void;
  onOpenLeaderboard: () => void;
  onOpenSettings: () => void;
  onOpenAdmin: () => void;
}

function cleanDisplayName(raw: string): string {
  return raw
    .replace(/[\u0000-\u001F\u007F-\u009F\u200B\u200C\u200E\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function HomeScreen({
  initialName,
  initialRoomCode = '',
  currentUser,
  canCreateTestTable = false,
  muted,
  onToggleMute,
  onEnterRoom,
  onOpenGuidebook,
  onOpenTutorial,
  onOpenAuth,
  onOpenProfile,
  onOpenLeaderboard,
  onOpenSettings,
  onOpenAdmin,
}: HomeScreenProps) {
  const [name, setName] = useState(initialName);
  const [roomCode, setRoomCode] = useState(initialRoomCode);
  const [showRejoin, setShowRejoin] = useState(false);
  const [rejoinCode, setRejoinCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeRoomCode, setActiveRoomCode] = useState<string | null>(null);
  const [fullRoomCode, setFullRoomCode] = useState<string | null>(null);

  const effectiveName = currentUser
    ? currentUser.displayName
    : cleanDisplayName(name);

  // Check if this account or browser is already seated in an active game
  useEffect(() => {
    let cancelled = false;
    const token = getOrCreateSessionToken();
    fetchActiveRoom(token).then((code) => {
      if (!cancelled) setActiveRoomCode(code);
    });
    return () => {
      cancelled = true;
    };
  }, [currentUser?.id]);

  const handleCreate = async (testTable = false) => {
    if (!effectiveName) {
      setError('Enter a valid display name first.');
      return;
    }
    setError(null);
    setFullRoomCode(null);
    setBusy(true);
    try {
      const code = await createRoomOnServer(
        getOrCreateSessionToken(),
        testTable ? { testTable: true } : undefined,
      );
      onEnterRoom(code, effectiveName);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'ALREADY_IN_ROOM' && err.activeRoomCode) {
        setActiveRoomCode(err.activeRoomCode);
        setError(err.message);
      } else if (err instanceof ApiError && err.code === 'DAILY_LIMIT') {
        setError(formatDailyLimitMessage());
      } else if (
        err instanceof ApiError &&
        (err.code === 'ROOMS_UNAVAILABLE' || err.status >= 500)
      ) {
        setError(ROOMS_UNAVAILABLE_MESSAGE);
      } else if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError(ROOMS_UNAVAILABLE_MESSAGE);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = roomCode.trim().toUpperCase().replace(/[^A-Z]/g, '');
    if (!effectiveName) {
      setError('Enter a valid display name first.');
      return;
    }
    if (cleanCode.length !== 4) {
      setError('Enter a valid 4-letter room code.');
      return;
    }
    setError(null);
    setFullRoomCode(null);
    setBusy(true);
    try {
      const status = await fetchRoomStatus(cleanCode, getOrCreateSessionToken());
      if (!status.exists || status.status === 'NOT_FOUND') {
        setError(`Room ${cleanCode} does not exist. Check the 4-letter code and try again.`);
        return;
      }
      if (status.status === 'EXPIRED') {
        setError(`Room ${cleanCode} has expired due to inactivity.`);
        return;
      }
      if (status.status === 'CLOSED') {
        setError(`Room ${cleanCode} was closed.`);
        return;
      }
      if (
        status.activeRoomCode &&
        status.activeRoomCode !== cleanCode &&
        status.status === 'LOBBY'
      ) {
        setActiveRoomCode(status.activeRoomCode);
        setError(
          `You are already seated in room ${status.activeRoomCode}. Return there or leave its lobby first.`,
        );
        return;
      }
      if (
        status.status === 'LOBBY' &&
        (status.playerCount ?? 0) >= status.maxPlayers
      ) {
        setFullRoomCode(cleanCode);
        setError(`Room ${cleanCode} is full (${status.maxPlayers}/${status.maxPlayers} players).`);
        return;
      }
      onEnterRoom(cleanCode, effectiveName);
    } catch {
      // Fallback if /api/rooms/:code isn't reachable (e.g., stripped mock server)
      onEnterRoom(cleanCode, effectiveName);
    } finally {
      setBusy(false);
    }
  };

  const handleRejoin = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanRoom = roomCode.trim().toUpperCase().replace(/[^A-Z]/g, '');
    const cleanRejoin = rejoinCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cleanRoom.length !== 4) {
      setError('Enter the 4-letter room code above first.');
      return;
    }
    if (cleanRejoin.length < 4) {
      setError('Enter your 6-character private rejoin code.');
      return;
    }
    setError(null);
    onEnterRoom(cleanRoom, effectiveName || 'Player', cleanRejoin);
  };

  return (
    <div className="safe-shell relative flex flex-col items-center justify-center px-4 py-8">
      <TableBackground mood="night" />

      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
        className="paper-panel paper-deckled relative z-10 w-full max-w-md space-y-5 overflow-hidden rounded-2xl border p-6 backdrop-blur-md"
      >
        <div className="relative text-center">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.22em] text-gold-bright">
            <ShurikenTokenIcon className="h-4 w-4" />
            <span>4–11 Players · Social Deduction</span>
          </div>
          <h1 className="font-brush mt-1.5 text-4xl text-moon-cream drop-shadow-[0_2px_10px_rgba(12,21,36,0.85)]">
            Night of the Ninja
          </h1>
          <p className="mt-1 text-xs text-moon-muted">
            House Lotus vs. House Crane · First to 10 Honor wins
          </p>
        </div>

        {/* Active game return banner (enforces one active room per account/browser) */}
        {activeRoomCode && (
          <div
            data-testid="active-room-banner"
            className="paper-sheet relative flex items-center justify-between gap-2.5 rounded-xl border border-gold-seal/70 px-3 py-2.5"
          >
            <div className="min-w-0">
              <p className="text-[0.65rem] font-bold uppercase tracking-widest text-gold-bright">
                Active Game in Progress
              </p>
              <p className="text-xs text-moon-cream">
                You are seated in room{' '}
                <span className="font-mono font-bold text-gold-bright">
                  {activeRoomCode}
                </span>
                .
              </p>
            </div>
            <button
              type="button"
              onClick={() => onEnterRoom(activeRoomCode, effectiveName || 'Player')}
              className="btn-seal shrink-0 px-3 py-1.5 text-xs"
            >
              Return
            </button>
          </div>
        )}

        {/* Account strip */}
        {currentUser ? (
          <div className="paper-panel-subtle relative flex items-center justify-between gap-2.5 rounded-xl border border-gold-seal/55 px-3 py-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg border border-gold-seal/55 bg-gradient-to-b from-moon-cream/35 via-night-mist/35 to-night-deep/60 p-0.5">
                <img
                  src={`${getStandeeArtBase(currentUser.avatarStandee - 1)}-320.webp`}
                  srcSet={buildResponsiveSrcSet(
                    getStandeeArtBase(currentUser.avatarStandee - 1),
                  )}
                  sizes="40px"
                  alt=""
                  className="h-full w-full rounded object-contain"
                />
              </div>
              <div className="min-w-0">
                <p className="text-[0.62rem] font-semibold uppercase tracking-widest text-gold-bright">
                  {currentUser.isAdmin ? 'Admin · Signed In' : 'Signed In'}
                </p>
                <p className="truncate text-sm font-bold text-moon-cream">
                  {currentUser.displayName}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {currentUser.isAdmin && (
                <button
                  type="button"
                  onClick={onOpenAdmin}
                  className="btn-tab px-2.5 py-1.5 text-xs text-gold-bright"
                >
                  Admin
                </button>
              )}
              <button
                type="button"
                onClick={onOpenProfile}
                className="btn-tab btn-tab-gold px-3 py-1.5 text-xs"
              >
                Profile
              </button>
            </div>
          </div>
        ) : (
          <div className="paper-panel-subtle relative flex items-center justify-between gap-2 rounded-xl border border-night-rim/55 px-3 py-2">
            <p className="text-xs text-moon-muted">
              Track stats &amp; auto-rejoin seats
            </p>
            <button
              type="button"
              onClick={onOpenAuth}
              className="btn-tab btn-tab-gold shrink-0 px-3 py-1.5 text-xs"
            >
              Sign In / Sign Up
            </button>
          </div>
        )}

        <div className="relative space-y-3">
          {!currentUser && (
            <label className="block">
              <span className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-moon-muted">
                <span>Guest Name</span>
                <span className="font-mono text-[0.68rem] text-moon-dim">
                  {name.length}/20
                </span>
              </span>
              <input
                type="text"
                value={name}
                maxLength={20}
                onChange={(e) => setName(e.target.value.slice(0, 20))}
                placeholder="e.g. Kenji"
                className="paper-input mt-1 w-full px-3.5 py-2.5 text-sm"
              />
            </label>
          )}

          {error && (
            <div className="space-y-2 rounded-lg border border-seal-crimson/70 bg-seal-crimson/25 px-3 py-2 text-xs text-moon-cream">
              <p>{error}</p>
              {fullRoomCode && (
                <button
                  type="button"
                  onClick={() =>
                    onEnterRoom(fullRoomCode, effectiveName || 'Spectator', undefined, true)
                  }
                  className="btn-tab btn-tab-gold px-3 py-1 text-xs"
                >
                  Watch Room {fullRoomCode} as Spectator
                </button>
              )}
            </div>
          )}

          <div className="flex flex-col gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCreate(false)}
              className="btn-seal w-full px-4 py-3 text-sm"
            >
              {busy ? 'Please wait…' : 'Create New Room'}
            </button>

            {(currentUser?.isAdmin || canCreateTestTable) && (
              <button
                type="button"
                data-testid="create-test-table-btn"
                disabled={busy}
                onClick={() => void handleCreate(true)}
                className="btn-tab btn-tab-gold w-full px-4 py-2.5 text-xs"
              >
                {busy ? 'Please wait…' : 'Test table'}
              </button>
            )}
          </div>
        </div>

        <div className="relative flex items-center py-0.5">
          <div className="flex-1 border-t border-night-rim/55" />
          <span className="px-3 text-[0.68rem] uppercase tracking-widest text-moon-dim">
            or join with code
          </span>
          <div className="flex-1 border-t border-night-rim/55" />
        </div>

        <form onSubmit={handleJoin} className="relative flex gap-2">
          <input
            type="text"
            value={roomCode}
            maxLength={4}
            onChange={(e) =>
              setRoomCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))
            }
            placeholder="ABCD"
            aria-label="4-letter room code"
            className="paper-input w-28 px-3 py-2.5 text-center font-mono text-base font-bold uppercase tracking-[0.25em] text-gold-bright"
          />
          <button
            type="submit"
            disabled={busy}
            className="btn-tab flex-1 px-4 py-2.5 text-sm"
          >
            Join Room
          </button>
        </form>

        <div className="relative space-y-2 text-center">
          <button
            type="button"
            onClick={() => setShowRejoin((v) => !v)}
            className="text-xs font-semibold text-moon-muted underline decoration-night-rim underline-offset-4 transition hover:text-gold-bright"
          >
            {showRejoin ? 'Hide rejoin code form' : 'Switching devices? Rejoin with seat code'}
          </button>

          {showRejoin && (
            <form onSubmit={handleRejoin} className="flex gap-2 pt-1">
              <input
                type="text"
                value={rejoinCode}
                maxLength={7}
                onChange={(e) =>
                  setRejoinCode(
                    e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''),
                  )
                }
                placeholder="Rejoin: ABC-234"
                aria-label="Private rejoin code"
                className="paper-input flex-1 px-3 py-2 font-mono text-xs font-bold uppercase tracking-widest text-gold-bright"
              />
              <button
                type="submit"
                className="btn-seal px-3.5 py-2 text-xs"
              >
                Take Seat
              </button>
            </form>
          )}
        </div>

        <div className="relative flex flex-wrap justify-center gap-2 border-t border-night-rim/45 pt-3.5">
          <button
            type="button"
            onClick={onOpenLeaderboard}
            className="btn-tab btn-tab-gold px-3 py-1.5 text-xs"
          >
            Leaderboard
          </button>
          <button
            type="button"
            onClick={onOpenGuidebook}
            className="btn-tab px-3 py-1.5 text-xs"
          >
            Rulebook
          </button>
          <button
            type="button"
            onClick={onOpenTutorial}
            className="btn-tab px-3 py-1.5 text-xs"
          >
            Quick Guide
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            className="btn-tab px-3 py-1.5 text-xs"
          >
            Settings
          </button>
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute sound' : 'Mute sound'}
            className="btn-tab px-3 py-1.5 text-xs"
          >
            {muted ? 'Sound: Off' : 'Sound: On'}
          </button>
        </div>
      </motion.div>
    </div>
  );
}
