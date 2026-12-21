import type {
  AdminRoomInfo,
  AdminRoomPlayerInfo,
  GamePhase,
  RoomRegistryStatus,
  RoomStatusResponse,
} from '@notn/shared';
import type { D1LikeDatabase } from './accounts-service.js';
import { sha256Hex } from './password.js';

export interface RoomRegistryMember {
  playerId: string;
  accountId: string | null;
  sessionToken: string | null;
}

export interface RoomRegistrySnapshot {
  roomCode: string;
  status: RoomRegistryStatus;
  phase: GamePhase;
  roundNumber: number;
  players: AdminRoomPlayerInfo[];
  lastActivityAt: number;
  members: RoomRegistryMember[];
  /** True for admin-only test tables (tagged in admin list; never locks member active room) */
  isTestTable?: boolean;
}

interface ActiveRoomRow {
  room_code: string;
  status: string;
  phase: string;
  round_number: number;
  players_json: string;
  player_count: number;
  created_at: number;
  last_activity_at: number;
}

export const MAX_ROOM_PLAYERS = 11;

export class RoomRegistryService {
  private readonly db: D1LikeDatabase;
  private readonly now: () => number;

  constructor(options: { db: D1LikeDatabase; now?: () => number }) {
    this.db = options.db;
    this.now = options.now ?? (() => Date.now());
  }

  private async memberKeys(opts: {
    accountId?: string | null;
    sessionToken?: string | null;
  }): Promise<string[]> {
    const keys: string[] = [];
    if (opts.accountId) {
      keys.push(`acc:${opts.accountId}`);
    }
    if (opts.sessionToken && opts.sessionToken.trim().length > 0) {
      const hash = await sha256Hex(opts.sessionToken.trim());
      keys.push(`tok:${hash}`);
    }
    return keys;
  }

  async createRoom(roomCode: string, opts?: { isTestTable?: boolean }): Promise<void> {
    const code = roomCode.toUpperCase();
    const nowMs = this.now();
    const playersJson = opts?.isTestTable
      ? JSON.stringify({ isTestTable: true, players: [] })
      : '[]';
    await this.db
      .prepare(
        `INSERT INTO active_rooms (
           room_code, status, phase, round_number, players_json, player_count, created_at, last_activity_at
         )
         VALUES (?, 'LOBBY', 'LOBBY', 0, ?, 0, ?, ?)
         ON CONFLICT(room_code) DO UPDATE SET
           status = 'LOBBY',
           phase = 'LOBBY',
           round_number = 0,
           players_json = excluded.players_json,
           player_count = 0,
           last_activity_at = excluded.last_activity_at`,
      )
      .bind(code, playersJson, nowMs, nowMs)
      .run();
  }

  async deleteRoomRow(roomCode: string): Promise<void> {
    const code = roomCode.toUpperCase();
    await this.db
      .prepare('DELETE FROM active_room_members WHERE room_code = ?')
      .bind(code)
      .run();
    await this.db
      .prepare('DELETE FROM active_rooms WHERE room_code = ?')
      .bind(code)
      .run();
  }

  /**
   * Marks CLOSED every open registry row with 0 players and no activity for > maxAgeMs (default 1 hour).
   * Strictly D1-only — never calls any Durable Object.
   */
  async cleanupStaleRooms(maxAgeMs = 60 * 60 * 1000): Promise<{ closedCount: number; roomCodes: string[] }> {
    const cutoff = this.now() - maxAgeMs;
    const stale = await this.db
      .prepare(
        `SELECT room_code
         FROM active_rooms
         WHERE status IN ('LOBBY', 'IN_PROGRESS', 'GAME_OVER')
           AND player_count = 0
           AND last_activity_at < ?`,
      )
      .bind(cutoff)
      .all<{ room_code: string }>();

    const roomCodes = (stale.results ?? []).map((r) => r.room_code);
    if (roomCodes.length === 0) {
      return { closedCount: 0, roomCodes: [] };
    }

    const nowMs = this.now();
    for (const code of roomCodes) {
      await this.db
        .prepare(`UPDATE active_rooms SET status = 'CLOSED', last_activity_at = ? WHERE room_code = ?`)
        .bind(nowMs, code)
        .run();
      await this.db
        .prepare('DELETE FROM active_room_members WHERE room_code = ?')
        .bind(code)
        .run();
    }

    return { closedCount: roomCodes.length, roomCodes };
  }

  async getRoomStatus(roomCode: string): Promise<RoomStatusResponse> {
    const code = roomCode.toUpperCase();
    const row = await this.db
      .prepare(
        `SELECT room_code, status, phase, round_number, players_json, player_count, created_at, last_activity_at
         FROM active_rooms WHERE room_code = ?`,
      )
      .bind(code)
      .first<ActiveRoomRow>();

    if (!row) {
      return {
        exists: false,
        roomCode: code,
        status: 'NOT_FOUND',
        maxPlayers: MAX_ROOM_PLAYERS,
      };
    }

    return {
      exists: true,
      roomCode: row.room_code,
      status: row.status as RoomRegistryStatus,
      phase: row.phase as GamePhase,
      playerCount: row.player_count,
      maxPlayers: MAX_ROOM_PLAYERS,
    };
  }

  async findActiveRoomForMember(opts: {
    accountId?: string | null;
    sessionToken?: string | null;
  }): Promise<string | null> {
    const keys = await this.memberKeys(opts);
    for (const key of keys) {
      const row = await this.db
        .prepare(
          `SELECT m.room_code, r.status
           FROM active_room_members m
           INNER JOIN active_rooms r ON r.room_code = m.room_code
           WHERE m.member_key = ?`,
        )
        .bind(key)
        .first<{ room_code: string; status: string }>();

      if (!row) continue;
      if (row.status === 'LOBBY' || row.status === 'IN_PROGRESS') {
        return row.room_code;
      }
      // Clean up stale membership pointing to a finished/closed/expired room
      await this.db
        .prepare('DELETE FROM active_room_members WHERE member_key = ?')
        .bind(key)
        .run();
    }
    return null;
  }

  async syncRoomSnapshot(snapshot: RoomRegistrySnapshot): Promise<void> {
    const code = snapshot.roomCode.toUpperCase();
    const nowMs = snapshot.lastActivityAt || this.now();
    // Strictly serialize ONLY public player metadata (name, connected, isHost)
    const publicPlayers: AdminRoomPlayerInfo[] = snapshot.players.map((p) => ({
      name: p.name,
      connected: Boolean(p.connected),
      isHost: Boolean(p.isHost),
    }));

    const playersJson = snapshot.isTestTable
      ? JSON.stringify({ isTestTable: true, players: publicPlayers })
      : JSON.stringify(publicPlayers);

    await this.db
      .prepare(
        `INSERT INTO active_rooms (
           room_code, status, phase, round_number, players_json, player_count, created_at, last_activity_at
         )
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(room_code) DO UPDATE SET
           status = excluded.status,
           phase = excluded.phase,
           round_number = excluded.round_number,
           players_json = excluded.players_json,
           player_count = excluded.player_count,
           last_activity_at = excluded.last_activity_at`,
      )
      .bind(
        code,
        snapshot.status,
        snapshot.phase,
        snapshot.roundNumber,
        playersJson,
        publicPlayers.length,
        nowMs,
        nowMs,
      )
      .run();

    // Refresh member locks for this room; release immediately on GAME_OVER, CLOSED, or EXPIRED.
    // Test tables never count toward "one active room per account/browser".
    await this.db
      .prepare('DELETE FROM active_room_members WHERE room_code = ?')
      .bind(code)
      .run();

    if (
      !snapshot.isTestTable &&
      (snapshot.status === 'LOBBY' || snapshot.status === 'IN_PROGRESS')
    ) {
      for (const m of snapshot.members) {
        const keys = await this.memberKeys({
          accountId: m.accountId,
          sessionToken: m.sessionToken,
        });
        for (const key of keys) {
          await this.db
            .prepare(
              `INSERT INTO active_room_members (member_key, room_code, player_id, updated_at)
               VALUES (?, ?, ?, ?)
               ON CONFLICT(member_key) DO UPDATE SET
                 room_code = excluded.room_code,
                 player_id = excluded.player_id,
                 updated_at = excluded.updated_at`,
            )
            .bind(key, code, m.playerId, nowMs)
            .run();
        }
      }
    }
  }

  async markRoomClosed(roomCode: string): Promise<void> {
    const code = roomCode.toUpperCase();
    const nowMs = this.now();
    await this.db
      .prepare(
        `UPDATE active_rooms SET status = 'CLOSED', last_activity_at = ? WHERE room_code = ?`,
      )
      .bind(nowMs, code)
      .run();
    await this.db
      .prepare('DELETE FROM active_room_members WHERE room_code = ?')
      .bind(code)
      .run();
  }

  /**
   * Lists open rooms for the Admin page.
   * Strictly returns ONLY room code, stage, player names, connected status, and timestamps.
   * NEVER exposes Houses, hands, tokens, or private logs.
   */
  async listOpenRooms(limit = 50): Promise<AdminRoomInfo[]> {
    const clamped = Math.max(1, Math.min(100, Math.floor(limit)));
    const result = await this.db
      .prepare(
        `SELECT room_code, status, phase, round_number, players_json, player_count, created_at, last_activity_at
         FROM active_rooms
         WHERE status IN ('LOBBY', 'IN_PROGRESS', 'GAME_OVER')
         ORDER BY last_activity_at DESC
         LIMIT ?`,
      )
      .bind(clamped)
      .all<ActiveRoomRow>();

    return (result.results ?? []).map((row) => {
      let players: AdminRoomPlayerInfo[] = [];
      let isTestTable = false;
      try {
        const parsed = JSON.parse(row.players_json) as unknown;
        const rawList = Array.isArray(parsed)
          ? parsed
          : parsed && typeof parsed === 'object' && Array.isArray((parsed as { players?: unknown }).players)
            ? ((isTestTable = Boolean((parsed as { isTestTable?: unknown }).isTestTable)),
              (parsed as { players: unknown[] }).players)
            : [];
        players = rawList
          .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object'))
          .map((p) => ({
            name: String(p.name ?? ''),
            connected: Boolean(p.connected),
            isHost: Boolean(p.isHost),
          }));
      } catch {
        players = [];
      }

      return {
        roomCode: row.room_code,
        status: row.status as 'LOBBY' | 'IN_PROGRESS' | 'GAME_OVER',
        phase: row.phase as GamePhase,
        roundNumber: row.round_number,
        playerCount: row.player_count,
        players,
        createdAt: row.created_at,
        lastActivityAt: row.last_activity_at,
        ...(isTestTable ? { isTestTable: true } : {}),
      };
    });
  }
}
