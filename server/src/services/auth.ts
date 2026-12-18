import type { DatabaseSync } from 'node:sqlite';
import { ApiError } from '../domain/errors.js';
import { logAudit } from './audit.js';
import type { PublicUser, UserRow } from '../db/types.js';
import { userRowFrom } from '../db/mappers.js';
import { hashPassword, verifyPassword } from '../security/passwords.js';
import { validatePassword, validateUsername } from '../security/validation.js';

export function toPublicUser(user: UserRow): PublicUser {
  return {
    id: user.id,
    username: user.username,
    role: user.role,
    status: user.status,
    suspendedUntil: user.suspended_until,
    mustChangePassword: Boolean(user.must_change_password),
    createdAt: user.created_at,
    lastEditAt: user.last_edit_at,
    lastLoginAt: user.last_login_at,
  };
}

export function isSuspensionActive(user: UserRow, nowMs = Date.now()): boolean {
  if (user.status !== 'suspended') return false;
  if (!user.suspended_until) return true;
  const until = Date.parse(user.suspended_until);
  return Number.isFinite(until) ? until > nowMs : true;
}

export class AuthService {
  private dummyHash: Promise<string> | null = null;

  constructor(private readonly db: DatabaseSync) {}

  findById(id: number): UserRow | null {
    const row = this.db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    return userRowFrom(row) ?? null;
  }

  findByUsername(username: string): UserRow | null {
    const row = this.db
      .prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE')
      .get(username);
    return userRowFrom(row) ?? null;
  }

  /** Lazily create a throwaway hash for timing-equalized failed logins. */
  private getDummyHash(): Promise<string> {
    this.dummyHash ??= hashPassword('dummy-password-for-timing-equalization');
    return this.dummyHash;
  }

  async register(rawUsername: unknown, rawPassword: unknown): Promise<UserRow> {
    const username = validateUsername(rawUsername);
    const password = validatePassword(rawPassword);
    const existing = this.findByUsername(username);
    if (existing) {
      throw new ApiError(409, 'USERNAME_TAKEN', 'That username is already taken');
    }
    const passwordHash = await hashPassword(password);
    const now = new Date().toISOString();
    try {
      const result = this.db
        .prepare(
          `INSERT INTO users (username, password_hash, role, status, must_change_password, created_at)
           VALUES (?, ?, 'member', 'active', 0, ?)`,
        )
        .run(username, passwordHash, now);
      const user = this.findById(Number(result.lastInsertRowid));
      if (!user) throw new ApiError(500, 'INTERNAL', 'Account creation failed');
      return user;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (String(error).includes('UNIQUE')) {
        throw new ApiError(409, 'USERNAME_TAKEN', 'That username is already taken');
      }
      throw error;
    }
  }

  async authenticate(rawUsername: unknown, rawPassword: unknown): Promise<UserRow> {
    const username = typeof rawUsername === 'string' ? rawUsername.trim() : '';
    const password = typeof rawPassword === 'string' ? rawPassword : '';
    const user = username ? this.findByUsername(username) : null;
    if (!user) {
      // Spend comparable time hashing, then fail generically.
      await verifyPassword(password || 'x', await this.getDummyHash());
      throw new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid username or password');
    }
    const valid = await verifyPassword(password, user.password_hash);
    if (!valid) {
      throw new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid username or password');
    }
    if (user.status === 'banned') {
      throw new ApiError(403, 'ACCOUNT_BANNED', 'This account is permanently banned');
    }
    const now = new Date();
    this.db
      .prepare('UPDATE users SET last_login_at = ? WHERE id = ?')
      .run(now.toISOString(), user.id);
    return { ...user, last_login_at: now.toISOString() };
  }

  async changePassword(
    userId: number,
    rawCurrent: unknown,
    rawNew: unknown,
  ): Promise<UserRow> {
    const current = typeof rawCurrent === 'string' ? rawCurrent : '';
    const next = validatePassword(rawNew, 'newPassword');
    const user = this.findById(userId);
    if (!user) throw new ApiError(401, 'UNAUTHENTICATED', 'Session no longer valid');
    const valid = await verifyPassword(current, user.password_hash);
    if (!valid) {
      throw new ApiError(401, 'INVALID_CREDENTIALS', 'Current password is incorrect');
    }
    if (current === next) {
      throw new ApiError(422, 'NO_OP', 'The new password must be different', {
        field: 'newPassword',
      });
    }
    const passwordHash = await hashPassword(next);
    this.db
      .prepare(
        'UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?',
      )
      .run(passwordHash, userId);
    logAudit(this.db, {
      actorId: userId,
      action: 'auth.password_changed',
      targetType: 'user',
      targetId: userId,
      details: {},
    });
    return { ...user, password_hash: passwordHash, must_change_password: 0 };
  }

  /**
   * Lift an expired temporary suspension lazily so status is always accurate.
   * Returns a possibly-updated user row.
   */
  normalizeSuspension(user: UserRow, now = new Date()): UserRow {
    if (user.status !== 'suspended' || !user.suspended_until) return user;
    const until = Date.parse(user.suspended_until);
    if (!Number.isFinite(until) || until > now.getTime()) return user;
    this.db
      .prepare(
        `UPDATE users SET status = 'active', suspended_until = NULL WHERE id = ? AND status = 'suspended'`,
      )
      .run(user.id);
    logAudit(this.db, {
      actorId: null,
      action: 'user.suspension_expired',
      targetType: 'user',
      targetId: user.id,
      details: { username: user.username, suspendedUntil: user.suspended_until },
      now,
    });
    return { ...user, status: 'active', suspended_until: null };
  }
}
