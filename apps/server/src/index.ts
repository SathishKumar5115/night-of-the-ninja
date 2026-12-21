import { getServerByName, routePartykitRequest } from 'partyserver';
import {
  handleApiRequest,
  isDailyLimitError,
  type InitRoomOptions,
} from './api.js';
import { GameRoom } from './game-room.js';

export { GameRoom };

export interface Env {
  GAME_ROOM: DurableObjectNamespace<GameRoom>;
  DB?: D1Database;
  /** Configured via Cloudflare secret (`wrangler secret put ADMIN_USERNAME`); never hardcoded */
  ADMIN_USERNAME?: string;
  /** Local dev only: enables test table controls without ADMIN_USERNAME sign-in */
  ENABLE_TEST_CONTROLS?: string;
  /** Local dev only: simulates Cloudflare's daily Durable Object free-tier limit */
  SIMULATE_DO_LIMIT?: string;
  /** Static SPA bundle served from apps/web/dist in production */
  ASSETS?: Fetcher;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const apiResponse = await handleApiRequest(request, {
      DB: env.DB,
      ADMIN_USERNAME: env.ADMIN_USERNAME,
      ENABLE_TEST_CONTROLS: env.ENABLE_TEST_CONTROLS,
      SIMULATE_DO_LIMIT: env.SIMULATE_DO_LIMIT,
      onInitRoom: async (roomCode: string, options?: InitRoomOptions) => {
        const stub = await getServerByName(env.GAME_ROOM, roomCode);
        const res = await stub.fetch('https://internal/internal/init', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(options ?? {}),
        });
        if (!res.ok) {
          throw new Error(`Room init failed (${res.status})`);
        }
      },
      onCloseRoom: async (roomCode: string, reason?: string) => {
        const stub = await getServerByName(env.GAME_ROOM, roomCode);
        await stub.fetch('https://internal/internal/admin-close', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reason }),
        });
      },
    });
    if (apiResponse) {
      return apiResponse;
    }

    const url = new URL(request.url);
    if (url.pathname.includes('/internal/')) {
      return new Response(JSON.stringify({ error: 'Not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname.startsWith('/parties/')) {
      if (env.SIMULATE_DO_LIMIT === '1') {
        return new Response(
          JSON.stringify({
            code: 'DAILY_LIMIT',
            error: "Today's free game-room limit is used up.",
          }),
          {
            status: 503,
            headers: {
              'Content-Type': 'application/json',
              'Cache-Control': 'no-store',
            },
          },
        );
      }
      try {
        const partyResponse = await routePartykitRequest(request, env);
        if (partyResponse) {
          return partyResponse;
        }
      } catch (err) {
        const daily = isDailyLimitError(err);
        return new Response(
          JSON.stringify({
            code: daily ? 'DAILY_LIMIT' : 'ROOMS_UNAVAILABLE',
            error: daily
              ? "Today's free game-room limit is used up."
              : "Couldn't open a room right now. Try again in a minute.",
          }),
          {
            status: 503,
            headers: {
              'Content-Type': 'application/json',
              'Cache-Control': 'no-store',
            },
          },
        );
      }
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response(JSON.stringify({ error: 'Not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });
  },
} satisfies ExportedHandler<Env>;
