import type {
  AdminRoomInfo,
  AuthUser,
  LeaderboardResponse,
  LeaderboardSort,
  PublicProfile,
  RoomStatusResponse,
} from '@notn/shared';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly retryAfterSeconds?: number,
    public readonly activeRoomCode?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    ...init,
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
  });

  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const errObj = (data && typeof data === 'object' ? data : {}) as {
      code?: string;
      error?: string;
      retryAfterSeconds?: number;
      activeRoomCode?: string;
    };
    throw new ApiError(
      res.status,
      errObj.code ?? 'REQUEST_FAILED',
      errObj.error ?? `Request failed (${res.status})`,
      errObj.retryAfterSeconds,
      errObj.activeRoomCode,
    );
  }

  return data as T;
}

export async function fetchAuthSession(): Promise<{
  user: AuthUser | null;
  testControlsEnabled: boolean;
}> {
  try {
    const data = await requestJson<{
      user: AuthUser | null;
      testControlsEnabled?: boolean;
    }>('/api/auth/me');
    return {
      user: data.user,
      testControlsEnabled: Boolean(data.testControlsEnabled),
    };
  } catch {
    return { user: null, testControlsEnabled: false };
  }
}

export async function fetchCurrentUser(): Promise<AuthUser | null> {
  const session = await fetchAuthSession();
  return session.user;
}

export async function signupAccount(
  username: string,
  password: string,
  displayName?: string,
): Promise<AuthUser> {
  const trimmedDisplay = displayName?.trim();
  const data = await requestJson<{ user: AuthUser }>('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({
      username,
      password,
      ...(trimmedDisplay ? { displayName: trimmedDisplay } : {}),
    }),
  });
  return data.user;
}

export async function loginAccount(
  username: string,
  password: string,
): Promise<AuthUser> {
  const data = await requestJson<{ user: AuthUser }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
  return data.user;
}

export async function logoutAccount(): Promise<void> {
  await requestJson<{ ok: boolean }>('/api/auth/logout', {
    method: 'POST',
  });
}

export async function updateMyProfile(patch: {
  displayName?: string;
  avatarStandee?: number;
}): Promise<AuthUser> {
  const data = await requestJson<{ user: AuthUser }>('/api/profile', {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  return data.user;
}

export async function fetchPublicProfile(profileId: string): Promise<PublicProfile> {
  const data = await requestJson<{ profile: PublicProfile }>(
    `/api/profiles/${encodeURIComponent(profileId)}`,
  );
  return data.profile;
}

export async function fetchLeaderboard(
  sort: LeaderboardSort,
): Promise<LeaderboardResponse> {
  return requestJson<LeaderboardResponse>(
    `/api/leaderboard?sort=${encodeURIComponent(sort)}`,
  );
}

export async function adminResetPassword(
  username: string,
  newPassword: string,
): Promise<void> {
  await requestJson<{ ok: boolean }>('/api/admin/reset-password', {
    method: 'POST',
    body: JSON.stringify({ username, newPassword }),
  });
}

export async function fetchActiveRoom(sessionToken: string): Promise<string | null> {
  try {
    const data = await requestJson<{ activeRoomCode: string | null }>(
      '/api/rooms/active',
      { headers: { 'X-Session-Token': sessionToken } },
    );
    return data.activeRoomCode;
  } catch {
    return null;
  }
}

export async function fetchRoomStatus(
  roomCode: string,
  sessionToken: string,
): Promise<RoomStatusResponse> {
  return requestJson<RoomStatusResponse>(
    `/api/rooms/${encodeURIComponent(roomCode)}`,
    { headers: { 'X-Session-Token': sessionToken } },
  );
}

export async function createRoomOnServer(
  sessionToken: string,
  options?: { testTable?: boolean },
): Promise<string> {
  const data = await requestJson<{ roomCode: string }>('/api/rooms', {
    method: 'POST',
    headers: { 'X-Session-Token': sessionToken },
    ...(options?.testTable
      ? { body: JSON.stringify({ testTable: true }) }
      : {}),
  });
  return data.roomCode;
}

export async function fetchAdminRooms(): Promise<AdminRoomInfo[]> {
  const data = await requestJson<{ rooms: AdminRoomInfo[] }>('/api/admin/rooms');
  return data.rooms;
}

export async function closeAdminRoom(
  roomCode: string,
): Promise<{ ok: boolean; roomCode: string; roomReached: boolean }> {
  const data = await requestJson<{
    ok: boolean;
    roomCode: string;
    roomReached?: boolean;
  }>(`/api/admin/rooms/${encodeURIComponent(roomCode)}/close`, {
    method: 'POST',
  });
  return {
    ok: data.ok,
    roomCode: data.roomCode,
    roomReached: data.roomReached !== false,
  };
}

export async function cleanupStaleAdminRooms(): Promise<{
  ok: boolean;
  closedCount: number;
  roomCodes: string[];
}> {
  return requestJson<{ ok: boolean; closedCount: number; roomCodes: string[] }>(
    '/api/admin/rooms/cleanup-stale',
    { method: 'POST' },
  );
}
