import type { Express, Request, Response } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import type { AppConfig } from '../config.js';
import { listAudit } from '../services/audit.js';
import type { AuthService } from '../services/auth.js';
import { toPublicUser } from '../services/auth.js';
import type { EchoService } from '../services/echo.js';
import type { ModerationService } from '../services/moderation.js';
import type { ReportService } from '../services/reports.js';
import type { SeasonService } from '../services/season.js';
import {
  getBlockedWords,
  getCooldownSeconds,
  getSettings,
  setBlockedWords,
  setCooldownSeconds,
} from '../services/settings.js';
import {
  createSession,
  deleteSessionByToken,
  deleteUserSessions,
} from '../security/sessions.js';
import type { RateLimiters } from '../security/rate-limit.js';
import {
  validateBlockedWords,
  validateCooldownSeconds,
  validateId,
  validateLimit,
  requireObject,
} from '../security/validation.js';
import { ApiError, rateLimited } from '../domain/errors.js';
import {
  asyncHandler,
  clientIp,
  requireAdmin,
  requireEditor,
  requireUser,
} from './middleware.js';
import { clearSessionCookie, setSessionCookie } from './cookies.js';
import type { RealtimeHub } from '../realtime.js';

export interface RouteDeps {
  config: AppConfig;
  db: DatabaseSync;
  auth: AuthService;
  seasons: SeasonService;
  echo: EchoService;
  reports: ReportService;
  moderation: ModerationService;
  limiters: RateLimiters;
  hub: RealtimeHub;
  runExpirySweep: () => void;
}

function queryString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function parseBeforeVersion(value: unknown): number | null {
  if (value === undefined || value === null || value === '') return null;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new ApiError(422, 'VALIDATION_ERROR', 'beforeVersion must be a non-negative integer', {
      field: 'beforeVersion',
    });
  }
  return parsed;
}

export function registerRoutes(app: Express, deps: RouteDeps): void {
  const { config, db, auth, seasons, echo, reports, moderation, limiters, hub } = deps;

  const issueSession = (res: Response, userId: number): void => {
    const session = createSession(db, userId, config.sessionTtlSeconds);
    setSessionCookie(res, session.token, config.sessionTtlSeconds, config.cookieSecure);
  };

  app.get('/api/health', (_req: Request, res: Response) => {
    const row = db.prepare('SELECT 1 AS ok').get() as { ok: number };
    res.json({
      ok: row.ok === 1,
      db: 'ok',
      time: new Date().toISOString(),
      uptimeSeconds: Math.round(process.uptime()),
    });
  });

  // ---------------------------------------------------------------- auth
  app.post(
    '/api/auth/register',
    asyncHandler(async (req: Request, res: Response) => {
      const ip = clientIp(req);
      const limit = limiters.register.hit(`register:${ip}`, 10, 60 * 60 * 1000);
      if (!limit.allowed) {
        throw rateLimited(limit.retryAfterSeconds, 'Too many accounts created from this address');
      }
      const body = requireObject(req.body);
      const user = await auth.register(body.username, body.password);
      issueSession(res, user.id);
      res.status(201).json({ user: toPublicUser(user) });
    }),
  );

  app.post(
    '/api/auth/login',
    asyncHandler(async (req: Request, res: Response) => {
      const body = requireObject(req.body);
      const username = typeof body.username === 'string' ? body.username.trim() : '';
      const key = `login:${username.toLowerCase() || 'unknown'}`;
      const peek = limiters.login.peek(key, 5);
      if (peek.blocked) {
        throw rateLimited(peek.retryAfterSeconds, 'Too many failed attempts. Try again later.');
      }
      try {
        const user = await auth.authenticate(body.username, body.password);
        limiters.login.reset(key);
        issueSession(res, user.id);
        res.json({ user: toPublicUser(user) });
      } catch (error) {
        if (error instanceof ApiError && error.code === 'INVALID_CREDENTIALS') {
          limiters.login.hit(key, 5, 15 * 60 * 1000);
        }
        throw error;
      }
    }),
  );

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    if (req.auth) {
      deleteSessionByToken(db, req.auth.token);
    }
    clearSessionCookie(res, config.cookieSecure);
    res.status(204).end();
  });

  app.get('/api/auth/me', (req: Request, res: Response) => {
    res.json({ user: req.auth ? toPublicUser(req.auth.user) : null });
  });

  app.post(
    '/api/auth/password',
    requireUser,
    asyncHandler(async (req: Request, res: Response) => {
      const user = req.auth?.user;
      if (!user) throw new ApiError(401, 'UNAUTHENTICATED', 'Authentication required');
      const body = requireObject(req.body);
      await auth.changePassword(user.id, body.currentPassword, body.newPassword);
      deleteUserSessions(db, user.id);
      issueSession(res, user.id);
      const fresh = auth.findById(user.id);
      if (!fresh) throw new ApiError(500, 'INTERNAL', 'Password change failed');
      res.json({ user: toPublicUser(fresh) });
    }),
  );

  // --------------------------------------------------------------- state
  app.get('/api/state', (req: Request, res: Response) => {
    deps.runExpirySweep();
    const season = seasons.getActiveSummary();
    const state = season ? seasons.getEcho(season.id) : null;
    res.json({
      serverTime: new Date().toISOString(),
      season,
      echo: state,
      cooldown: season ? echo.getCooldownInfo(req.auth?.user ?? null) : null,
      user: req.auth ? toPublicUser(req.auth.user) : null,
    });
  });

  app.get('/api/history', (req: Request, res: Response) => {
    const requestedSeasonId = queryString(req.query.seasonId);
    const limit = validateLimit(req.query.limit, 30, 100);
    const season = requestedSeasonId
      ? seasons.getSummary(validateId(requestedSeasonId, 'seasonId'))
      : seasons.getActiveSummary() ?? seasons.listSummaries(1)[0] ?? null;
    if (!season) {
      res.json({ season: null, revisions: [], nextBeforeVersion: null });
      return;
    }
    const beforeVersion = parseBeforeVersion(req.query.beforeVersion);
    const page = echo.getHistory(season.id, beforeVersion, limit);
    res.json({ season, ...page });
  });

  app.get('/api/seasons', (_req: Request, res: Response) => {
    res.json({ seasons: seasons.listSummaries() });
  });

  app.get('/api/seasons/:id', (req: Request, res: Response) => {
    const seasonId = validateId(req.params.id);
    const season = seasons.getSummary(seasonId);
    if (!season) throw new ApiError(404, 'NOT_FOUND', 'Season not found');
    res.json({
      season,
      echo: seasons.getEcho(seasonId),
      revisionCount: seasons.revisionCount(seasonId),
    });
  });

  // ---------------------------------------------------------------- edits
  app.post(
    '/api/echo/edit',
    requireEditor,
    (req: Request, res: Response) => {
      const user = req.auth?.user;
      if (!user) throw new ApiError(401, 'UNAUTHENTICATED', 'Authentication required');
      const body = requireObject(req.body);
      const result = echo.edit({
        actor: user,
        baseVersion: body.baseVersion,
        op: body.op,
        index: body.index,
        word: body.word,
      });
      hub.broadcastAll('echo.updated', {
        seasonId: result.echo.seasonId,
        echo: result.echo,
        revision: result.revision,
      });
      res.json(result);
    },
  );

  // -------------------------------------------------------------- reports
  app.post(
    '/api/reports',
    requireEditor,
    (req: Request, res: Response) => {
      const user = req.auth?.user;
      if (!user) throw new ApiError(401, 'UNAUTHENTICATED', 'Authentication required');
      const limit = limiters.report.hit(`report:${user.id}`, 10, 60 * 60 * 1000);
      if (!limit.allowed) {
        throw rateLimited(limit.retryAfterSeconds, 'Too many reports. Try again later.');
      }
      const body = requireObject(req.body);
      const report = reports.create(user, body.revisionId, body.reason);
      hub.broadcastAdmins('report.created', { report });
      res.status(201).json({ report });
    },
  );

  app.get('/api/reports/mine', requireUser, (req: Request, res: Response) => {
    const user = req.auth?.user;
    if (!user) throw new ApiError(401, 'UNAUTHENTICATED', 'Authentication required');
    res.json({ reports: reports.listMine(user.id) });
  });

  // ---------------------------------------------------------------- admin
  const admin = [requireAdmin];

  app.get('/api/admin/overview', admin, (_req: Request, res: Response) => {
    res.json({ overview: moderation.overview(), settings: getSettings(db) });
  });

  app.get('/api/admin/users', admin, (req: Request, res: Response) => {
    const query = queryString(req.query.query) ?? '';
    res.json({ users: moderation.listUsers(query) });
  });

  app.patch('/api/admin/users/:id/role', admin, (req: Request, res: Response) => {
    const actor = req.auth?.user;
    if (!actor) throw new ApiError(401, 'UNAUTHENTICATED', 'Authentication required');
    const body = requireObject(req.body);
    const targetId = validateId(req.params.id);
    const user = moderation.setRole(actor, targetId, body.role);
    hub.notifyUser(targetId, 'user.updated', { user });
    res.json({ user });
  });

  app.post('/api/admin/users/:id/suspend', admin, (req: Request, res: Response) => {
    const actor = req.auth?.user;
    if (!actor) throw new ApiError(401, 'UNAUTHENTICATED', 'Authentication required');
    const body = requireObject(req.body);
    const targetId = validateId(req.params.id);
    const user = moderation.suspend(actor, targetId, body.reason, body.durationSeconds);
    hub.notifyUser(targetId, 'user.updated', { user });
    res.json({ user });
  });

  app.post('/api/admin/users/:id/ban', admin, (req: Request, res: Response) => {
    const actor = req.auth?.user;
    if (!actor) throw new ApiError(401, 'UNAUTHENTICATED', 'Authentication required');
    const body = requireObject(req.body);
    const targetId = validateId(req.params.id);
    const user = moderation.ban(actor, targetId, body.reason);
    hub.closeUser(targetId, 'Your account has been permanently banned');
    res.json({ user });
  });

  app.post('/api/admin/users/:id/lift', admin, (req: Request, res: Response) => {
    const actor = req.auth?.user;
    if (!actor) throw new ApiError(401, 'UNAUTHENTICATED', 'Authentication required');
    const body = requireObject(req.body);
    const targetId = validateId(req.params.id);
    const user = moderation.lift(actor, targetId, body.reason);
    hub.notifyUser(targetId, 'user.updated', { user });
    res.json({ user });
  });

  app.get('/api/admin/reports', admin, (req: Request, res: Response) => {
    const rawStatus = queryString(req.query.status) ?? 'open';
    if (!['open', 'resolved', 'dismissed', 'all'].includes(rawStatus)) {
      throw new ApiError(422, 'VALIDATION_ERROR', 'Invalid report status filter', {
        field: 'status',
      });
    }
    res.json({
      reports: reports.listForAdmin(rawStatus as 'open' | 'resolved' | 'dismissed' | 'all'),
    });
  });

  app.post('/api/admin/reports/:id/resolve', admin, (req: Request, res: Response) => {
    const actor = req.auth?.user;
    if (!actor) throw new ApiError(401, 'UNAUTHENTICATED', 'Authentication required');
    const body = requireObject(req.body);
    const reportId = validateId(req.params.id);
    const report = reports.resolve(reportId, actor, 'resolved', body.note);
    res.json({ report });
  });

  app.post('/api/admin/reports/:id/dismiss', admin, (req: Request, res: Response) => {
    const actor = req.auth?.user;
    if (!actor) throw new ApiError(401, 'UNAUTHENTICATED', 'Authentication required');
    const body = requireObject(req.body);
    const reportId = validateId(req.params.id);
    const report = reports.resolve(reportId, actor, 'dismissed', body.note);
    res.json({ report });
  });

  app.post('/api/admin/echo/edit', admin, (req: Request, res: Response) => {
    const actor = req.auth?.user;
    if (!actor) throw new ApiError(401, 'UNAUTHENTICATED', 'Authentication required');
    const body = requireObject(req.body);
    const result = echo.edit({
      actor,
      baseVersion: body.baseVersion,
      op: body.op,
      index: body.index,
      word: body.word,
      adminBypass: true,
      reason: body.reason,
    });
    hub.broadcastAll('echo.updated', {
      seasonId: result.echo.seasonId,
      echo: result.echo,
      revision: result.revision,
    });
    res.json(result);
  });

  app.post('/api/admin/echo/revert', admin, (req: Request, res: Response) => {
    const actor = req.auth?.user;
    if (!actor) throw new ApiError(401, 'UNAUTHENTICATED', 'Authentication required');
    const body = requireObject(req.body);
    const result = echo.revert({
      actor,
      targetVersion: body.targetVersion,
      baseVersion: body.baseVersion,
      reason: body.reason,
    });
    hub.broadcastAll('echo.updated', {
      seasonId: result.echo.seasonId,
      echo: result.echo,
      revision: result.revision,
    });
    res.json(result);
  });

  app.post('/api/admin/seasons', admin, (req: Request, res: Response) => {
    const actor = req.auth?.user;
    if (!actor) throw new ApiError(401, 'UNAUTHENTICATED', 'Authentication required');
    const body = requireObject(req.body);
    const result = seasons.create(actor, {
      startingSentence: body.startingSentence,
      durationSeconds: body.durationSeconds,
      endsAt: body.endsAt,
    });
    hub.broadcastAll('season.changed', {
      season: result.season,
      echo: result.echo,
    });
    res.status(201).json(result);
  });

  app.get('/api/admin/settings', admin, (_req: Request, res: Response) => {
    res.json({ settings: getSettings(db) });
  });

  app.patch('/api/admin/settings', admin, (req: Request, res: Response) => {
    const actor = req.auth?.user;
    if (!actor) throw new ApiError(401, 'UNAUTHENTICATED', 'Authentication required');
    const body = requireObject(req.body);
    const hasCooldown = body.cooldownSeconds !== undefined;
    const hasWords = body.blockedWords !== undefined;
    if (!hasCooldown && !hasWords) {
      throw new ApiError(422, 'VALIDATION_ERROR', 'Provide cooldownSeconds or blockedWords');
    }
    if (hasCooldown) {
      const seconds = validateCooldownSeconds(body.cooldownSeconds);
      setCooldownSeconds(db, seconds, actor.id);
    }
    if (hasWords) {
      const words = validateBlockedWords(body.blockedWords);
      setBlockedWords(db, words, actor.id);
    }
    const settings = {
      cooldownSeconds: getCooldownSeconds(db),
      blockedWords: getBlockedWords(db),
    };
    hub.broadcastAll('settings.updated', { cooldownSeconds: settings.cooldownSeconds });
    res.json({ settings });
  });

  app.get('/api/admin/audit', admin, (req: Request, res: Response) => {
    const limit = validateLimit(req.query.limit, 50, 200);
    const beforeId = req.query.beforeId ? validateId(req.query.beforeId, 'beforeId') : null;
    const page = listAudit(db, beforeId, limit);
    res.json(page);
  });
}
