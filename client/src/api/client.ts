import type {
  AdminOverviewResponse,
  AuditResponse,
  AuthResponse,
  EditResponse,
  HistoryResponse,
  PublicUser,
  ReportsResponse,
  SeasonDetailResponse,
  SeasonsResponse,
  Settings,
  SettingsResponse,
  StateResponse,
  UsersResponse,
} from '../types';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, any>;

  constructor(status: number, code: string, message: string, details?: Record<string, any>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function request<T>(
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(path, {
    method,
    headers,
    credentials: 'same-origin',
    cache: 'no-store',
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  if (response.status === 204) return undefined as T;

  const text = await response.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    const payload = parsed as { error?: { code?: string; message?: string; details?: any } } | null;
    throw new ApiError(
      response.status,
      payload?.error?.code ?? 'INTERNAL',
      payload?.error?.message ?? `Request failed with status ${response.status}`,
      payload?.error?.details,
    );
  }

  return parsed as T;
}

function query(params: Record<string, string | number | null | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined && value !== '') {
      search.set(key, String(value));
    }
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

export const api = {
  auth: {
    me: () => request<{ user: PublicUser | null }>('GET', '/api/auth/me'),
    register: (username: string, password: string) =>
      request<AuthResponse>('POST', '/api/auth/register', { username, password }),
    login: (username: string, password: string) =>
      request<AuthResponse>('POST', '/api/auth/login', { username, password }),
    logout: () => request<void>('POST', '/api/auth/logout'),
    changePassword: (currentPassword: string, newPassword: string) =>
      request<AuthResponse>('POST', '/api/auth/password', { currentPassword, newPassword }),
  },
  state: () => request<StateResponse>('GET', '/api/state'),
  history: (params: { seasonId?: number; beforeVersion?: number | null; limit?: number } = {}) =>
    request<HistoryResponse>(
      'GET',
      `/api/history${query({
        seasonId: params.seasonId,
        beforeVersion: params.beforeVersion,
        limit: params.limit,
      })}`,
    ),
  seasons: () => request<SeasonsResponse>('GET', '/api/seasons'),
  season: (id: number) => request<SeasonDetailResponse>('GET', `/api/seasons/${id}`),
  edit: (payload: {
    baseVersion: number;
    op: string;
    index: number;
    word?: string;
  }) => request<EditResponse>('POST', '/api/echo/edit', payload),
  reports: {
    create: (revisionId: number, reason: string) =>
      request<{ report: any }>('POST', '/api/reports', { revisionId, reason }),
    mine: () => request<ReportsResponse>('GET', '/api/reports/mine'),
  },
  admin: {
    overview: () => request<AdminOverviewResponse>('GET', '/api/admin/overview'),
    users: (search = '') =>
      request<UsersResponse>('GET', `/api/admin/users${query({ query: search })}`),
    setRole: (id: number, role: 'member' | 'admin') =>
      request<{ user: PublicUser }>('PATCH', `/api/admin/users/${id}/role`, { role }),
    suspend: (id: number, reason: string, durationSeconds: number) =>
      request<{ user: PublicUser }>('POST', `/api/admin/users/${id}/suspend`, {
        reason,
        durationSeconds,
      }),
    ban: (id: number, reason: string) =>
      request<{ user: PublicUser }>('POST', `/api/admin/users/${id}/ban`, { reason }),
    lift: (id: number, reason: string) =>
      request<{ user: PublicUser }>('POST', `/api/admin/users/${id}/lift`, { reason }),
    reports: (status: 'open' | 'resolved' | 'dismissed' | 'all' = 'open') =>
      request<ReportsResponse>('GET', `/api/admin/reports${query({ status })}`),
    resolveReport: (id: number, note: string) =>
      request<{ report: any }>('POST', `/api/admin/reports/${id}/resolve`, { note }),
    dismissReport: (id: number, note: string) =>
      request<{ report: any }>('POST', `/api/admin/reports/${id}/dismiss`, { note }),
    edit: (payload: {
      baseVersion: number;
      op: string;
      index: number;
      word?: string;
      reason: string;
    }) => request<EditResponse>('POST', '/api/admin/echo/edit', payload),
    revert: (payload: { targetVersion: number; baseVersion: number; reason: string }) =>
      request<EditResponse>('POST', '/api/admin/echo/revert', payload),
    createSeason: (startingSentence: string, durationSeconds: number) =>
      request<{ season: any; echo: any }>('POST', '/api/admin/seasons', {
        startingSentence,
        durationSeconds,
      }),
    settings: () => request<SettingsResponse>('GET', '/api/admin/settings'),
    updateSettings: (payload: Partial<Settings>) =>
      request<SettingsResponse>('PATCH', '/api/admin/settings', payload),
    audit: (beforeId?: number | null, limit = 50) =>
      request<AuditResponse>(
        'GET',
        `/api/admin/audit${query({ beforeId, limit })}`,
      ),
  },
};
