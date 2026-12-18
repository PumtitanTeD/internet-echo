import type { NextFunction, Request, Response } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import type { AppConfig } from '../config.js';
import type { UserRow } from '../db/types.js';
import { ApiError, forbidden, unauthorized } from '../domain/errors.js';
import { resolveSession } from '../security/sessions.js';
import type { AuthService } from '../services/auth.js';
import { getSessionToken } from './cookies.js';

export interface AuthContext {
  user: UserRow;
  sessionId: number;
  token: string;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

export function createAttachUser(db: DatabaseSync, authService: AuthService) {
  return function attachUser(req: Request, _res: Response, next: NextFunction): void {
    try {
      const token = getSessionToken(req);
      if (!token) {
        next();
        return;
      }
      const resolved = resolveSession(db, token);
      if (!resolved) {
        next();
        return;
      }
      const user = authService.normalizeSuspension(resolved.user);
      if (user.status === 'banned') {
        db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
        next();
        return;
      }
      req.auth = { user, sessionId: resolved.session.id, token };
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function requireUser(req: Request, _res: Response, next: NextFunction): void {
  if (!req.auth) {
    next(unauthorized());
    return;
  }
  next();
}

export function requireEditor(req: Request, _res: Response, next: NextFunction): void {
  if (!req.auth) {
    next(unauthorized());
    return;
  }
  const { user } = req.auth;
  if (user.status === 'banned') {
    next(new ApiError(403, 'ACCOUNT_BANNED', 'This account is permanently banned'));
    return;
  }
  if (user.status === 'suspended') {
    next(
      new ApiError(403, 'ACCOUNT_SUSPENDED', 'Your editing privileges are temporarily suspended', {
        suspendedUntil: user.suspended_until,
      }),
    );
    return;
  }
  next();
}

export function requireAdmin(req: Request, _res: Response, next: NextFunction): void {
  if (!req.auth) {
    next(unauthorized());
    return;
  }
  if (req.auth.user.role !== 'admin') {
    next(forbidden('Admin access required'));
    return;
  }
  if (req.auth.user.status === 'banned') {
    next(new ApiError(403, 'ACCOUNT_BANNED', 'This account is permanently banned'));
    return;
  }
  if (req.auth.user.status === 'suspended') {
    next(
      new ApiError(403, 'ACCOUNT_SUSPENDED', 'Admin privileges are suspended for this account', {
        suspendedUntil: req.auth.user.suspended_until,
      }),
    );
    return;
  }
  if (req.auth.user.must_change_password) {
    next(
      new ApiError(
        403,
        'PASSWORD_CHANGE_REQUIRED',
        'Change the seeded admin password before using admin tools',
      ),
    );
    return;
  }
  next();
}

export function createCsrfGuard(config: AppConfig) {
  return function csrfGuard(req: Request, _res: Response, next: NextFunction): void {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
      next();
      return;
    }
    const origin = req.get('origin');
    // Same-origin requests always send Origin in modern browsers; non-browser
    // clients (curl, tests) may omit it, which SameSite=Lax still protects.
    if (!origin || config.allowedOrigins.includes(origin)) {
      next();
      return;
    }
    next(forbidden('Cross-origin request rejected'));
  };
}

export function securityHeaders() {
  return function headers(_req: Request, res: Response, next: NextFunction): void {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data:",
        "font-src 'self'",
        "connect-src 'self' ws: wss:",
        "frame-ancestors 'none'",
        "base-uri 'none'",
        "form-action 'self'",
        "object-src 'none'",
      ].join('; '),
    );
    next();
  };
}

export function requestLogger(enabled: boolean) {
  return function log(req: Request, res: Response, next: NextFunction): void {
    if (!enabled) {
      next();
      return;
    }
    const start = Date.now();
    res.on('finish', () => {
      const duration = Date.now() - start;
      // Never log cookies, bodies, or query values that could contain secrets.
      console.log(`[http] ${req.method} ${req.path} ${res.statusCode} ${duration}ms`);
    });
    next();
  };
}

export function notFoundHandler(_req: Request, res: Response): void {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Endpoint not found' } });
}

export function errorHandler(
  error: unknown,
  _req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (res.headersSent) {
    next(error);
    return;
  }
  if (error instanceof ApiError) {
    res.status(error.status).json({
      error: {
        code: error.code,
        message: error.message,
        ...(error.details ? { details: error.details } : {}),
      },
    });
    return;
  }
  const maybeBodyError = error as { type?: string; status?: number };
  if (maybeBodyError?.type === 'entity.parse.failed') {
    res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'Malformed JSON body' } });
    return;
  }
  if (maybeBodyError?.type === 'entity.too.large') {
    res.status(413).json({ error: { code: 'BAD_REQUEST', message: 'Request body too large' } });
    return;
  }
  console.error('[echo] Unhandled error:', error);
  res.status(500).json({ error: { code: 'INTERNAL', message: 'Internal server error' } });
}

export function asyncHandler<T extends Request>(
  handler: (req: T, res: Response, next: NextFunction) => Promise<unknown>,
) {
  return (req: T, res: Response, next: NextFunction): void => {
    handler(req, res, next).catch(next);
  };
}

export function clientIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}
