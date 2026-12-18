import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';
import { createEchoServer, type EchoServer } from '../../src/app.js';
import { loadConfig, type AppConfig } from '../../src/config.js';

export interface TestHarness {
  server: EchoServer;
  baseUrl: string;
  dir: string;
  config: AppConfig;
  close: () => Promise<void>;
}

export async function startTestServer(
  overrides: Partial<AppConfig> = {},
): Promise<TestHarness> {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'internet-echo-test-'));
  const config = loadConfig(
    {
      NODE_ENV: 'test',
      HOST: '127.0.0.1',
      PORT: '0',
      DATABASE_PATH: path.join(dir, 'echo.db'),
      ADMIN_USERNAME: 'root_admin',
      ADMIN_PASSWORD: 'root-password-123',
      ADMIN_FORCE_PASSWORD_CHANGE: 'false',
      COOLDOWN_SECONDS: '300',
      SEASON_TICK_SECONDS: '3600',
      SESSION_TTL_SECONDS: '604800',
      COOKIE_SECURE: 'false',
    },
    overrides,
  );
  const server = await createEchoServer(config, () => {});
  await server.start();
  const baseUrl = server.baseUrl();
  return {
    server,
    baseUrl,
    dir,
    config,
    close: async () => {
      await server.close();
      try {
        rmSync(dir, { recursive: true, force: true });
      } catch {
        /* windows file locks are harmless for a temp dir */
      }
    },
  };
}

export interface ApiResponse<T = any> {
  status: number;
  body: T;
  headers: Headers;
}

export class TestClient {
  cookie: string | null = null;

  constructor(readonly baseUrl: string) {}

  async request<T = any>(
    method: string,
    route: string,
    body?: unknown,
    extraHeaders: Record<string, string> = {},
  ): Promise<ApiResponse<T>> {
    const headers: Record<string, string> = { ...extraHeaders };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (this.cookie) headers.Cookie = this.cookie;
    const response = await fetch(`${this.baseUrl}${route}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'manual',
    });
    const setCookies = response.headers.getSetCookie?.() ?? [];
    const sessionCookie = setCookies.find((entry) => entry.startsWith('echo_session='));
    if (sessionCookie) {
      this.cookie = sessionCookie.split(';')[0] ?? null;
    }
    const text = await response.text();
    let parsed: unknown = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text;
      }
    }
    return { status: response.status, body: parsed as T, headers: response.headers };
  }

  get<T = any>(route: string): Promise<ApiResponse<T>> {
    return this.request<T>('GET', route);
  }

  post<T = any>(route: string, body?: unknown): Promise<ApiResponse<T>> {
    return this.request<T>('POST', route, body);
  }

  patch<T = any>(route: string, body?: unknown): Promise<ApiResponse<T>> {
    return this.request<T>('PATCH', route, body);
  }

  async login(username = 'root_admin', password = 'root-password-123'): Promise<ApiResponse> {
    return this.post('/api/auth/login', { username, password });
  }

  async register(username: string, password: string): Promise<ApiResponse> {
    return this.post('/api/auth/register', { username, password });
  }
}

export interface WsHarness {
  ws: WebSocket;
  messages: Array<{ type: string; payload: any; serverTime: string }>;
  waitFor: (type: string, timeoutMs?: number) => Promise<{ type: string; payload: any }>;
  close: () => void;
}

export async function openWs(baseUrl: string, cookie?: string | null): Promise<WsHarness> {
  const url = `${baseUrl.replace(/^http/, 'ws')}/ws`;
  const ws = new WebSocket(url, cookie ? { headers: { Cookie: cookie } } : undefined);
  const messages: Array<{ type: string; payload: any; serverTime: string }> = [];

  // Register before the socket opens: the server sends `hello` immediately.
  ws.on('message', (data) => {
    try {
      messages.push(JSON.parse(data.toString()) as { type: string; payload: any; serverTime: string });
    } catch {
      /* ignore malformed frames */
    }
  });

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('WebSocket open timeout')), 5000);
    ws.once('open', () => {
      clearTimeout(timer);
      resolve();
    });
    ws.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });

  const waitFor = async (
    type: string,
    timeoutMs = 5000,
  ): Promise<{ type: string; payload: any }> => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const found = messages.find((message) => message.type === type);
      if (found) return found;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error(`Timed out waiting for WS message "${type}"`);
  };

  return {
    ws,
    messages,
    waitFor,
    close: () => {
      try {
        ws.close();
      } catch {
        /* ignore */
      }
    },
  };
}

export async function createSeason(
  admin: TestClient,
  sentence = 'THE QUICK BROWN FOX JUMPS OVER THE LAZY DOG',
  durationSeconds = 3600,
): Promise<any> {
  const response = await admin.post('/api/admin/seasons', { startingSentence: sentence, durationSeconds });
  if (response.status !== 201) {
    throw new Error(`Season creation failed: ${response.status} ${JSON.stringify(response.body)}`);
  }
  return response.body;
}

export const ADMIN_CREDENTIALS = {
  username: 'root_admin',
  password: 'root-password-123',
};
