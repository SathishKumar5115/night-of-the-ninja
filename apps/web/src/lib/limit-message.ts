/**
 * Computes the next 00:00 UTC in the player's own browser time zone (e.g. "5:30 AM" in IST).
 */
export function formatNextUtcMidnightLocal(now = new Date()): string {
  const nextMidnightUtc = new Date(
    Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate() + 1,
      0,
      0,
      0,
    ),
  );
  return nextMidnightUtc.toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatDailyLimitMessage(now = new Date()): string {
  return `Today's free game-room limit is used up. Rooms open again at ${formatNextUtcMidnightLocal(now)}.`;
}

export const ROOMS_UNAVAILABLE_MESSAGE =
  "Couldn't open a room right now. Try again in a minute.";
