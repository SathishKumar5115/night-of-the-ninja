import {
  Server,
  type Connection,
  type ConnectionContext,
  type WSMessage,
} from 'partyserver';
import { AccountsService, type MatchPlayerStatCommit } from './accounts-service.js';
import { getSessionTokenFromRequest } from './cookies.js';
import type { Env } from './index.js';
import {
  RoomHost,
  type ConnectionMeta,
  type RoomConnection,
  type RoomStorageAdapter,
} from './room-host.js';
import { RoomRegistryService } from './room-registry.js';

function wrapConnection(conn: Connection<ConnectionMeta | null>): RoomConnection {
  return {
    id: conn.id,
    send: (payload) => conn.send(payload),
    close: (code, reason) => conn.close(code, reason),
    getMeta: () => conn.state ?? null,
    setMeta: (meta) => {
      conn.setState(meta);
    },
  };
}

export class GameRoom extends Server<Env> {
  static options = {
    hibernate: true,
  };

  private host: RoomHost | null = null;

  private getHost(): RoomHost {
    if (!this.host) {
      const storage: RoomStorageAdapter = {
        get: <T>(key: string) => this.ctx.storage.get<T>(key),
        put: <T>(key: string, value: T) => this.ctx.storage.put(key, value),
        setAlarm: (timestampMs: number) => this.ctx.storage.setAlarm(timestampMs),
        deleteAlarm: () => this.ctx.storage.deleteAlarm(),
      };
      this.host = new RoomHost({
        roomCode: this.name.toUpperCase(),
        storage,
        requireCreated: Boolean(this.env.DB),
        getConnections: () =>
          Array.from(this.getConnections<ConnectionMeta | null>()).map(wrapConnection),
        onCheckActiveRoom: async ({ accountId, sessionToken }) => {
          if (!this.env.DB) return null;
          const registry = new RoomRegistryService({ db: this.env.DB });
          return registry.findActiveRoomForMember({ accountId, sessionToken });
        },
        onRegistrySync: async (snapshot) => {
          if (!this.env.DB) return;
          const registry = new RoomRegistryService({ db: this.env.DB });
          await registry.syncRoomSnapshot(snapshot);
        },
        onGameOver: async (commits: MatchPlayerStatCommit[]) => {
          if (!this.env.DB || commits.length === 0) return;
          const accounts = new AccountsService({
            db: this.env.DB,
            adminUsername: this.env.ADMIN_USERNAME,
          });
          await accounts.recordMatchStats(commits);
        },
      });
    }
    return this.host;
  }

  async onStart(): Promise<void> {
    if (
      typeof WebSocketRequestResponsePair !== 'undefined' &&
      typeof this.ctx.setWebSocketAutoResponse === 'function'
    ) {
      this.ctx.setWebSocketAutoResponse(
        new WebSocketRequestResponsePair('ping', 'pong'),
      );
    }
    await this.getHost().ensureLoaded();
  }

  /**
   * Internal Worker-to-DO control endpoints (invoked via DO stub, never directly from public routes):
   * - POST /internal/init: marks room officially created via POST /api/rooms
   * - POST /internal/admin-close: closes a stuck room and disconnects all clients
   */
  async onRequest(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === 'POST' && url.pathname.endsWith('/internal/init')) {
      let initOpts:
        | {
            testTable?: boolean;
            ownerAccountId?: string | null;
            ownerSessionToken?: string | null;
          }
        | undefined;
      try {
        initOpts = (await request.json()) as typeof initOpts;
      } catch {
        // empty body is valid for normal rooms
      }
      await this.getHost().markCreated(initOpts);
      return new Response(JSON.stringify({ ok: true }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (request.method === 'POST' && url.pathname.endsWith('/internal/admin-close')) {
      let reason: string | undefined;
      try {
        const body = (await request.json()) as { reason?: string };
        reason = body.reason;
      } catch {
        // default reason
      }
      await this.getHost().closeByAdmin(reason);
      return new Response(JSON.stringify({ ok: true }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ error: 'Not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  async onConnect(
    connection: Connection<ConnectionMeta | null>,
    ctx: ConnectionContext,
  ): Promise<void> {
    // Authenticate HttpOnly session cookie (if any) directly from the WebSocket upgrade request
    if (this.env.DB) {
      const token = getSessionTokenFromRequest(ctx.request);
      if (token) {
        try {
          const accounts = new AccountsService({
            db: this.env.DB,
            adminUsername: this.env.ADMIN_USERNAME,
          });
          const user = await accounts.getSessionUser(token);
          if (user) {
            connection.setState({
              playerId: null,
              sessionToken: null,
              guestName: null,
              accountId: user.id,
              accountDisplayName: user.displayName,
              accountAvatarStandee: user.avatarStandee,
            });
          }
        } catch {
          // Proceed as guest if session lookup fails transiently
        }
      }
    }
    await this.getHost().onConnect(wrapConnection(connection));
  }

  async onMessage(
    connection: Connection<ConnectionMeta | null>,
    message: WSMessage,
  ): Promise<void> {
    const raw =
      typeof message === 'string'
        ? message
        : new TextDecoder().decode(message as ArrayBuffer);
    await this.getHost().onMessage(wrapConnection(connection), raw);
  }

  async onClose(connection: Connection<ConnectionMeta | null>): Promise<void> {
    await this.getHost().onClose(wrapConnection(connection));
  }

  async onAlarm(): Promise<void> {
    await this.getHost().onAlarm();
  }
}
