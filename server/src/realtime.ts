import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import type { DatabaseSync } from 'node:sqlite';
import { WebSocket, WebSocketServer, type RawData } from 'ws';
import type { AppConfig } from './config.js';
import type { PublicUser, UserRow } from './db/types.js';
import { parseCookies, SESSION_COOKIE } from './http/cookies.js';
import { resolveSession } from './security/sessions.js';
import { toPublicUser, type AuthService } from './services/auth.js';
import type { EchoService } from './services/echo.js';
import type { SeasonService } from './services/season.js';

interface ClientMeta {
  userId: number | null;
  username: string | null;
  role: 'member' | 'admin' | null;
}

interface ServerMessage {
  type: string;
  payload?: unknown;
  serverTime: string;
}

export interface HubDeps {
  config: AppConfig;
  db: DatabaseSync;
  auth: AuthService;
  seasons: SeasonService;
  echo: EchoService;
}

export class RealtimeHub {
  private readonly wss: WebSocketServer;
  private readonly clients = new Map<WebSocket, ClientMeta>();
  private readonly alive = new Map<WebSocket, boolean>();
  private readonly heartbeat: NodeJS.Timeout;

  constructor(
    server: Server,
    private readonly deps: HubDeps,
  ) {
    this.wss = new WebSocketServer({ noServer: true });
    server.on('upgrade', (req, socket, head) => this.handleUpgrade(req, socket, head));

    this.wss.on('connection', (ws, req) => this.onConnection(ws, req));
    this.heartbeat = setInterval(() => this.pingAll(), 30_000);
    this.heartbeat.unref?.();
  }

  private handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
    let pathname = '/';
    try {
      pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
    } catch {
      pathname = '/';
    }
    if (pathname !== '/ws') {
      socket.destroy();
      return;
    }
    const origin = req.headers.origin;
    if (origin && !this.deps.config.allowedOrigins.includes(origin)) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    this.wss.handleUpgrade(req, socket, head, (ws) => {
      this.wss.emit('connection', ws, req);
    });
  }

  private onConnection(ws: WebSocket, req: IncomingMessage): void {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[SESSION_COOKIE];
    let user: UserRow | null = null;
    if (token) {
      const resolved = resolveSession(this.deps.db, token);
      if (resolved) {
        const normalized = this.deps.auth.normalizeSuspension(resolved.user);
        if (normalized.status !== 'banned') user = normalized;
      }
    }
    this.clients.set(ws, {
      userId: user?.id ?? null,
      username: user?.username ?? null,
      role: user?.role ?? null,
    });
    this.alive.set(ws, true);

    this.send(ws, 'hello', this.buildSnapshot(user));

    ws.on('pong', () => this.alive.set(ws, true));
    ws.on('message', (data: RawData) => {
      let parsed: { type?: unknown; sinceVersion?: unknown } | null = null;
      try {
        parsed = JSON.parse(data.toString()) as { type?: unknown };
      } catch {
        return;
      }
      if (!parsed || typeof parsed !== 'object') return;
      if (parsed.type === 'ping') {
        this.send(ws, 'pong', { t: new Date().toISOString() });
      } else if (parsed.type === 'resync') {
        const fresh = this.deps.auth.findById(this.clients.get(ws)?.userId ?? 0);
        const normalized = fresh ? this.deps.auth.normalizeSuspension(fresh) : null;
        this.send(
          ws,
          'hello',
          this.buildSnapshot(normalized && normalized.status !== 'banned' ? normalized : null),
        );
      }
    });
    ws.on('close', () => {
      this.clients.delete(ws);
      this.alive.delete(ws);
    });
    ws.on('error', () => {
      this.clients.delete(ws);
      this.alive.delete(ws);
    });
  }

  private buildSnapshot(user: UserRow | null): Record<string, unknown> {
    const active = this.deps.seasons.getActiveSummary();
    const echo = active ? this.deps.seasons.getEcho(active.id) : null;
    return {
      user: user ? toPublicUser(user) : null,
      season: active,
      echo,
      cooldown: this.deps.echo.getCooldownInfo(user),
      serverTime: new Date().toISOString(),
    };
  }

  private pingAll(): void {
    for (const ws of this.clients.keys()) {
      if (!this.alive.get(ws)) {
        ws.terminate();
        this.clients.delete(ws);
        this.alive.delete(ws);
        continue;
      }
      this.alive.set(ws, false);
      try {
        ws.ping();
      } catch {
        ws.terminate();
      }
    }
  }

  private send(ws: WebSocket, type: string, payload: unknown): void {
    if (ws.readyState !== WebSocket.OPEN) return;
    const message: ServerMessage = {
      type,
      payload,
      serverTime: new Date().toISOString(),
    };
    try {
      ws.send(JSON.stringify(message));
    } catch {
      /* socket may be closing */
    }
  }

  broadcastAll(type: string, payload: unknown): void {
    for (const ws of this.clients.keys()) {
      this.send(ws, type, payload);
    }
  }

  broadcastAdmins(type: string, payload: unknown): void {
    for (const [ws, meta] of this.clients) {
      if (!meta.userId) continue;
      const user = this.deps.auth.findById(meta.userId);
      if (user && user.role === 'admin' && user.status !== 'banned') {
        this.send(ws, type, payload);
      }
    }
  }

  notifyUser(userId: number, type: string, payload: unknown): void {
    for (const [ws, meta] of this.clients) {
      if (meta.userId === userId) this.send(ws, type, payload);
    }
  }

  closeUser(userId: number, reason = 'Your session has been revoked'): void {
    for (const [ws, meta] of this.clients) {
      if (meta.userId !== userId) continue;
      this.send(ws, 'notice', { level: 'error', message: reason });
      try {
        ws.close(4001, 'session revoked');
      } catch {
        ws.terminate();
      }
      this.clients.delete(ws);
      this.alive.delete(ws);
    }
  }

  close(): void {
    clearInterval(this.heartbeat);
    for (const ws of this.clients.keys()) {
      try {
        ws.terminate();
      } catch {
        /* already closed */
      }
    }
    this.clients.clear();
    this.alive.clear();
    this.wss.close();
  }
}

export function hubPublicUser(user: UserRow): PublicUser {
  return toPublicUser(user);
}
