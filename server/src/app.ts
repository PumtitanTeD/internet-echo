import { existsSync } from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import type { DatabaseSync } from 'node:sqlite';
import type { AppConfig } from './config.js';
import { openDatabase, seedDatabase } from './db/index.js';
import { registerRoutes } from './http/routes.js';
import {
  createAttachUser,
  createCsrfGuard,
  errorHandler,
  notFoundHandler,
  requestLogger,
  securityHeaders,
} from './http/middleware.js';
import { RealtimeHub } from './realtime.js';
import { createRateLimiters, type RateLimiters } from './security/rate-limit.js';
import { AuthService } from './services/auth.js';
import { EchoService } from './services/echo.js';
import { ModerationService } from './services/moderation.js';
import { ReportService } from './services/reports.js';
import { SeasonService } from './services/season.js';
import { rateLimited } from './domain/errors.js';
import { clientIp } from './http/middleware.js';

export interface EchoServices {
  auth: AuthService;
  seasons: SeasonService;
  echo: EchoService;
  reports: ReportService;
  moderation: ModerationService;
  limiters: RateLimiters;
}

export interface EchoServer {
  app: express.Express;
  server: http.Server;
  db: DatabaseSync;
  config: AppConfig;
  services: EchoServices;
  hub: RealtimeHub;
  port: number;
  start: () => Promise<void>;
  close: () => Promise<void>;
  runExpirySweep: () => void;
  baseUrl: () => string;
}

export async function createEchoServer(
  config: AppConfig,
  log: (message: string) => void = console.log,
): Promise<EchoServer> {
  const db = openDatabase(config.dbPath);
  try {
    await seedDatabase(db, config, log);
  } catch (error) {
    db.close();
    throw error;
  }

  const auth = new AuthService(db);
  const seasons = new SeasonService(db, config);
  const echo = new EchoService(db, seasons);
  const reports = new ReportService(db);
  const moderation = new ModerationService(db);
  const limiters = createRateLimiters();

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', false);
  app.use(securityHeaders());
  app.use(requestLogger(config.logRequests));
  app.use(express.json({ limit: '64kb' }));
  app.use(createAttachUser(db, auth));
  app.use(createCsrfGuard(config));

  app.use('/api', (req, res, next) => {
    const hit = limiters.api.hit(`api:${clientIp(req)}`, 1200, 60_000);
    if (!hit.allowed) {
      next(rateLimited(hit.retryAfterSeconds));
      return;
    }
    next();
  });

  const server = http.createServer(app);
  const hub = new RealtimeHub(server, { config, db, auth, seasons, echo });

  const runExpirySweep = (): void => {
    try {
      const closed = seasons.closeExpired();
      for (const season of closed) {
        log(`[echo] Season ${season.id} closed automatically`);
        hub.broadcastAll('season.closed', { seasonId: season.id, season });
      }
    } catch (error) {
      console.error('[echo] Season expiry sweep failed:', error);
    }
  };

  registerRoutes(app, {
    config,
    db,
    auth,
    seasons,
    echo,
    reports,
    moderation,
    limiters,
    hub,
    runExpirySweep,
  });

  app.use('/api', notFoundHandler);

  const indexHtml = path.join(config.clientDist, 'index.html');
  if (existsSync(indexHtml)) {
    app.use(
      express.static(config.clientDist, {
        index: false,
        maxAge: config.env === 'production' ? '1h' : 0,
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      }),
    );
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(indexHtml);
    });
  } else {
    app.get('/', (_req, res) => {
      res
        .status(200)
        .type('text/plain')
        .send('Internet Echo API is running. Build the client with `npm run build` to serve the UI.');
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  let ticker: NodeJS.Timeout | null = null;
  let actualPort = config.port;
  let started = false;

  const start = async (): Promise<void> => {
    if (started) return;
    await new Promise<void>((resolve, reject) => {
      const onError = (error: Error): void => {
        server.off('listening', onListening);
        reject(error);
      };
      const onListening = (): void => {
        server.off('error', onError);
        resolve();
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(config.port, config.host);
    });
    started = true;
    const address = server.address();
    if (address && typeof address === 'object') actualPort = address.port;
    runExpirySweep();
    ticker = setInterval(runExpirySweep, config.seasonTickSeconds * 1000);
    ticker.unref?.();
  };

  const close = async (): Promise<void> => {
    if (ticker) {
      clearInterval(ticker);
      ticker = null;
    }
    hub.close();
    await new Promise<void>((resolve) => {
      if (!server.listening) {
        resolve();
        return;
      }
      server.close(() => resolve());
      server.closeAllConnections?.();
    });
    db.close();
    started = false;
  };

  return {
    app,
    server,
    db,
    config,
    services: { auth, seasons, echo, reports, moderation, limiters },
    hub,
    get port() {
      return actualPort;
    },
    start,
    close,
    runExpirySweep,
    baseUrl: () => `http://${config.host}:${actualPort}`,
  };
}
