import { useCallback, useEffect, useState } from 'react';
import type { AdminRoomInfo, AuthUser } from '@notn/shared';
import {
  adminResetPassword,
  ApiError,
  cleanupStaleAdminRooms,
  closeAdminRoom,
  fetchAdminRooms,
} from '../lib/api.js';
import { phaseTitle } from '../lib/theme.js';

interface AdminModalProps {
  open: boolean;
  currentUser: AuthUser | null;
  /** Optional static rooms list for Playwright screenshot demo mode */
  demoRooms?: AdminRoomInfo[] | null;
  onClose: () => void;
}

function formatAge(timestampMs: number, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((nowMs - timestampMs) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  return `${diffHr}h ${diffMin % 60}m ago`;
}

export function AdminModal({
  open,
  currentUser,
  demoRooms = null,
  onClose,
}: AdminModalProps) {
  const [rooms, setRooms] = useState<AdminRoomInfo[]>(demoRooms ?? []);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [cleaningStale, setCleaningStale] = useState(false);
  const [roomsNotice, setRoomsNotice] = useState<string | null>(null);
  const [roomsError, setRoomsError] = useState<string | null>(null);
  const [confirmCloseCode, setConfirmCloseCode] = useState<string | null>(null);
  const [closingCode, setClosingCode] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Admin password reset state
  const [resetTarget, setResetTarget] = useState('');
  const [resetPassword, setResetPassword] = useState('');
  const [resetting, setResetting] = useState(false);
  const [resetFeedback, setResetFeedback] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const loadRooms = useCallback(async () => {
    if (demoRooms) {
      setRooms(demoRooms);
      return;
    }
    setLoadingRooms(true);
    setRoomsError(null);
    try {
      const list = await fetchAdminRooms();
      setRooms(list);
      setNowMs(Date.now());
    } catch (err) {
      setRoomsError(
        err instanceof ApiError ? err.message : 'Could not load open rooms.',
      );
    } finally {
      setLoadingRooms(false);
    }
  }, [demoRooms]);

  useEffect(() => {
    if (!open || !currentUser?.isAdmin) return;
    void loadRooms();
  }, [open, currentUser?.isAdmin, loadRooms]);

  if (!open || !currentUser?.isAdmin) return null;

  const handleConfirmCloseRoom = async (roomCode: string) => {
    if (demoRooms) {
      setRooms((prev) => prev.filter((r) => r.roomCode !== roomCode));
      setConfirmCloseCode(null);
      return;
    }
    setClosingCode(roomCode);
    setRoomsError(null);
    setRoomsNotice(null);
    try {
      const res = await closeAdminRoom(roomCode);
      setConfirmCloseCode(null);
      if (!res.roomReached) {
        setRoomsNotice(
          'Removed from the list. The room itself will expire on its own.',
        );
      }
      await loadRooms();
    } catch (err) {
      setRoomsError(
        err instanceof ApiError ? err.message : `Could not close room ${roomCode}.`,
      );
    } finally {
      setClosingCode(null);
    }
  };

  const handleCleanupStale = async () => {
    if (demoRooms) {
      setRoomsNotice('No stale rooms older than 1 hour.');
      return;
    }
    setCleaningStale(true);
    setRoomsError(null);
    setRoomsNotice(null);
    try {
      const res = await cleanupStaleAdminRooms();
      setRoomsNotice(
        res.closedCount === 0
          ? 'No stale empty rooms older than 1 hour.'
          : `Removed ${res.closedCount} stale room${res.closedCount === 1 ? '' : 's'} from the list.`,
      );
      await loadRooms();
    } catch (err) {
      setRoomsError(
        err instanceof ApiError ? err.message : 'Could not clean up stale rooms.',
      );
    } finally {
      setCleaningStale(false);
    }
  };

  const handleAdminReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (demoRooms) return;
    setResetting(true);
    setResetFeedback(null);
    try {
      await adminResetPassword(resetTarget.trim(), resetPassword);
      setResetTarget('');
      setResetPassword('');
      setResetFeedback({
        ok: true,
        text: 'Password reset and all active sessions revoked.',
      });
    } catch (err) {
      setResetFeedback({
        ok: false,
        text: err instanceof ApiError ? err.message : 'Password reset failed.',
      });
    } finally {
      setResetting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-night-deep/80 p-3 backdrop-blur-sm sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Admin Console"
      data-testid="admin-modal"
    >
      <div className="paper-panel paper-deckled relative flex max-h-[90dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border">
        {/* Header */}
        <div className="relative flex items-center justify-between gap-3 border-b border-night-rim/55 px-5 py-4">
          <div>
            <p className="text-[0.65rem] font-semibold uppercase tracking-[0.2em] text-gold-bright">
              Administrator Console
            </p>
            <h2 className="font-brush text-2xl text-moon-cream">
              Open Rooms &amp; Account Tools
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadRooms()}
              disabled={loadingRooms}
              className="btn-tab btn-tab-gold px-3 py-1.5 text-xs"
            >
              {loadingRooms ? 'Refreshing…' : 'Refresh'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="btn-tab px-3 py-1.5 text-xs"
            >
              Close
            </button>
          </div>
        </div>

        {/* Scrollable body */}
        <div className="relative flex-1 space-y-5 overflow-y-auto px-5 py-4">
          <p className="rounded-lg border border-night-rim/45 bg-night-deep/65 px-3 py-2 text-[0.72rem] text-moon-muted">
            Public room metadata only. Secret Houses, Ninja hands, and Honor token values are never exposed on the admin page.
          </p>

          {/* Open Rooms Section */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-widest text-gold-bright">
                Open Rooms ({rooms.length})
              </h3>
              <button
                type="button"
                data-testid="cleanup-stale-rooms-btn"
                disabled={cleaningStale}
                onClick={() => void handleCleanupStale()}
                className="btn-tab px-2.5 py-1 text-xs"
              >
                {cleaningStale ? 'Removing…' : 'Remove stale rooms'}
              </button>
            </div>

            {roomsNotice && (
              <div
                data-testid="admin-rooms-notice"
                className="rounded-xl border border-gold-seal/65 bg-gold-seal/15 px-3.5 py-2.5 text-xs text-moon-cream"
              >
                {roomsNotice}
              </div>
            )}

            {roomsError && (
              <div className="rounded-xl border border-seal-crimson/70 bg-seal-crimson/25 px-3.5 py-2.5 text-xs text-moon-cream">
                {roomsError}
              </div>
            )}

            {rooms.length === 0 ? (
              <div className="paper-sheet rounded-xl border border-night-rim/45 px-4 py-6 text-center text-xs text-moon-dim">
                No open rooms right now.
              </div>
            ) : (
              <ul className="space-y-2.5">
                {rooms.map((room) => {
                  const stageLabel =
                    room.phase === 'LOBBY'
                      ? 'Lobby'
                      : room.phase === 'GAME_OVER'
                        ? `R${room.roundNumber} · Game Over`
                        : `R${room.roundNumber} · ${phaseTitle(room.phase)}`;
                  const isConfirming = confirmCloseCode === room.roomCode;
                  const isClosing = closingCode === room.roomCode;

                  return (
                    <li
                      key={room.roomCode}
                      data-testid={`admin-room-${room.roomCode}`}
                      className="paper-sheet space-y-2.5 rounded-xl border border-night-rim/55 p-3.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded border border-gold-seal/60 bg-night-deep/80 px-2.5 py-0.5 font-mono text-sm font-extrabold tracking-[0.2em] text-gold-bright">
                            {room.roomCode}
                          </span>
                          {room.isTestTable && (
                            <span
                              data-testid={`admin-room-test-tag-${room.roomCode}`}
                              className="rounded border border-amber-400/70 bg-amber-500/20 px-1.5 py-0.5 text-[0.65rem] font-extrabold uppercase tracking-wider text-amber-200"
                            >
                              Test
                            </span>
                          )}
                          <span className="rounded-lg border border-night-rim/60 bg-night-deep/65 px-2 py-0.5 text-xs font-semibold text-moon-cream">
                            {stageLabel}
                          </span>
                          <span className="text-[0.72rem] text-moon-dim">
                            Last action: {formatAge(room.lastActivityAt, nowMs)}
                          </span>
                        </div>

                        {!isConfirming ? (
                          <button
                            type="button"
                            onClick={() => setConfirmCloseCode(room.roomCode)}
                            className="btn-tab px-3 py-1.5 text-xs text-rose-200"
                          >
                            Close Room
                          </button>
                        ) : (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isClosing}
                              onClick={() => void handleConfirmCloseRoom(room.roomCode)}
                              className="btn-seal-crimson px-3 py-1.5 text-xs"
                            >
                              {isClosing ? 'Closing…' : `Confirm Close ${room.roomCode}`}
                            </button>
                            <button
                              type="button"
                              disabled={isClosing}
                              onClick={() => setConfirmCloseCode(null)}
                              className="btn-tab px-2.5 py-1.5 text-xs"
                            >
                              Cancel
                            </button>
                          </div>
                        )}
                      </div>

                      {room.players.length === 0 ? (
                        <p className="text-[0.72rem] text-moon-dim">No players seated yet.</p>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {room.players.map((p, idx) => (
                            <span
                              key={`${room.roomCode}-${idx}`}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-night-rim/45 bg-night-deep/65 px-2 py-1 text-xs text-moon-cream"
                            >
                              <span
                                title={p.connected ? 'Connected' : 'Disconnected'}
                                className={`h-2 w-2 rounded-full ${
                                  p.connected ? 'bg-emerald-400' : 'bg-moon-dim/60'
                                }`}
                              />
                              <span className="font-semibold">{p.name}</span>
                              {p.isHost && (
                                <span className="text-[0.62rem] font-bold text-gold-bright">
                                  Host
                                </span>
                              )}
                            </span>
                          ))}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Password Reset Section */}
          <section className="space-y-3 rounded-xl border border-gold-seal/55 bg-night-deep/70 p-4">
            <div>
              <p className="text-[0.65rem] font-bold uppercase tracking-[0.2em] text-gold-bright">
                Account Recovery
              </p>
              <h3 className="mt-0.5 text-sm font-bold text-moon-cream">
                Reset a Player&apos;s Password
              </h3>
              <p className="text-[0.72rem] text-moon-dim">
                Sets a new password for the target login username and signs out all of their existing sessions.
              </p>
            </div>
            <form
              onSubmit={handleAdminReset}
              className="grid grid-cols-1 gap-2 sm:grid-cols-3"
            >
              <input
                type="text"
                value={resetTarget}
                onChange={(e) => setResetTarget(e.target.value)}
                placeholder="Target username"
                required
                className="paper-input px-3 py-2 text-xs"
              />
              <input
                type="password"
                value={resetPassword}
                onChange={(e) => setResetPassword(e.target.value)}
                placeholder="New password (8+ chars)"
                required
                className="paper-input px-3 py-2 text-xs"
              />
              <button
                type="submit"
                disabled={resetting}
                className="btn-seal px-3 py-2 text-xs"
              >
                {resetting ? 'Resetting…' : 'Reset Password'}
              </button>
            </form>
            {resetFeedback && (
              <p
                className={`text-xs font-semibold ${
                  resetFeedback.ok ? 'text-emerald-300' : 'text-rose-200'
                }`}
              >
                {resetFeedback.text}
              </p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
