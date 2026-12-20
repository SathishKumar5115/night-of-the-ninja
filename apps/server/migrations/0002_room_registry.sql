-- Night of the Ninja: D1 Room Registry & Active-Seat Lock
-- Tracks ONLY public room metadata (code, stage, player names, connected status, timestamps).
-- NEVER stores hidden Houses, hands, token values, or private intel.

CREATE TABLE IF NOT EXISTS active_rooms (
  room_code TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'LOBBY',
  phase TEXT NOT NULL DEFAULT 'LOBBY',
  round_number INTEGER NOT NULL DEFAULT 0,
  players_json TEXT NOT NULL DEFAULT '[]',
  player_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  last_activity_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_active_rooms_status_activity
  ON active_rooms(status, last_activity_at DESC);

CREATE TABLE IF NOT EXISTS active_room_members (
  member_key TEXT PRIMARY KEY,
  room_code TEXT NOT NULL REFERENCES active_rooms(room_code) ON DELETE CASCADE,
  player_id TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_active_room_members_room
  ON active_room_members(room_code);
