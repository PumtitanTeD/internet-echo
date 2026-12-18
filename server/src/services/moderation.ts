import type { DatabaseSync } from 'node:sqlite';
import type { PublicUser, UserRow } from '../db/types.js';
import { ApiError } from '../domain/errors.js';
import { validateReason } from '../security/validation.js';
import { logAudit } from './audit.js';
import { toPublicUser } from './auth.js';

const MIN_SUSPENSION_SECONDS = 60;
const MAX_SUSPENSION_SECONDS = 60 * 60 * 24 * 30;

export interface AdminOverview {
  members: number;
  admins: number;
  suspended: number;
  banned: number;
  revisions: number;
  openReports: number;
  activeSeasonId: number | null;
  activeSeasonVersion: number | null;
}

export class ModerationService {
  constructor(private readonly db: DatabaseSync) {}

  listUsers(query: string, limit = 200): PublicUser[] {
    const trimmed = query.trim();
    const rows = (
      trimmed
        ? this.db
            .prepare(
              `SELECT * FROM users WHERE username LIKE ? ESCAPE '\\'
               ORDER BY created_at DESC LIMIT ?`,
            )
            .all(`%${trimmed.replace(/[%_\\]/g, '\\$&')}%`, limit)
        : this.db.prepare(`SELECT * FROM users ORDER BY created_at DESC LIMIT ?`).all(limit)
    ) as unknown as UserRow[];
    return rows.map(toPublicUser);
  }

  getUser(userId: number): UserRow {
    const row = this.db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as unknown as
      | UserRow
      | undefined;
    if (!row) throw new ApiError(404, 'NOT_FOUND', 'User not found');
    return row;
  }

  setRole(actor: UserRow, targetId: number, role: unknown): PublicUser {
    if (role !== 'member' && role !== 'admin') {
      throw new ApiError(422, 'VALIDATION_ERROR', 'Role must be member or admin', { field: 'role' });
    }
    const target = this.getUser(targetId);
    if (target.id === actor.id) {
      throw new ApiError(403, 'SELF_TARGET', 'You cannot change your own role');
    }
    if (target.role === 'admin' && role === 'member') {
      const count = this.db
        .prepare(`SELECT COUNT(*) AS count FROM users WHERE role = 'admin'`)
        .get() as { count: number };
      if (Number(count.count) <= 1) {
        throw new ApiError(403, 'LAST_ADMIN', 'The last admin cannot be demoted');
      }
    }
    this.db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, target.id);
    logAudit(this.db, {
      actorId: actor.id,
      action: 'user.role_change',
      targetType: 'user',
      targetId: target.id,
      details: { username: target.username, from: target.role, to: role },
    });
    return toPublicUser({ ...target, role });
  }

  suspend(
    actor: UserRow,
    targetId: number,
    rawReason: unknown,
    rawDuration: unknown,
  ): PublicUser {
    const reason = validateReason(rawReason, 'reason', 3, 500);
    const durationSeconds =
      typeof rawDuration === 'string' ? Number(rawDuration) : rawDuration;
    if (
      typeof durationSeconds !== 'number' ||
      !Number.isInteger(durationSeconds) ||
      durationSeconds < MIN_SUSPENSION_SECONDS ||
      durationSeconds > MAX_SUSPENSION_SECONDS
    ) {
      throw new ApiError(
        422,
        'VALIDATION_ERROR',
        'Suspension must be between 1 minute and 30 days',
        { field: 'durationSeconds' },
      );
    }
    const target = this.getUser(targetId);
    if (target.id === actor.id) {
      throw new ApiError(403, 'SELF_TARGET', 'You cannot suspend yourself');
    }
    if (target.role === 'admin') {
      throw new ApiError(403, 'FORBIDDEN', 'Admin accounts cannot be suspended');
    }
    const now = new Date();
    const expiresAt = new Date(now.getTime() + durationSeconds * 1000).toISOString();
    this.db
      .prepare(`UPDATE users SET status = 'suspended', suspended_until = ? WHERE id = ?`)
      .run(expiresAt, target.id);
    this.db
      .prepare(
        `INSERT INTO moderation_actions (target_user_id, actor_id, action, reason, expires_at, created_at)
         VALUES (?, ?, 'suspend', ?, ?, ?)`,
      )
      .run(target.id, actor.id, reason, expiresAt, now.toISOString());
    logAudit(this.db, {
      actorId: actor.id,
      action: 'user.suspend',
      targetType: 'user',
      targetId: target.id,
      details: { username: target.username, reason, expiresAt },
      now,
    });
    return toPublicUser({
      ...target,
      status: 'suspended',
      suspended_until: expiresAt,
    });
  }

  ban(actor: UserRow, targetId: number, rawReason: unknown): PublicUser {
    const reason = validateReason(rawReason, 'reason', 3, 500);
    const target = this.getUser(targetId);
    if (target.id === actor.id) {
      throw new ApiError(403, 'SELF_TARGET', 'You cannot ban yourself');
    }
    if (target.role === 'admin') {
      throw new ApiError(403, 'FORBIDDEN', 'Admin accounts cannot be banned');
    }
    const now = new Date().toISOString();
    this.db
      .prepare(`UPDATE users SET status = 'banned', suspended_until = NULL WHERE id = ?`)
      .run(target.id);
    this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(target.id);
    this.db.prepare(
      `INSERT INTO moderation_actions (target_user_id, actor_id, action, reason, expires_at, created_at)
       VALUES (?, ?, 'ban', ?, NULL, ?)`,
    ).run(target.id, actor.id, reason, now);
    logAudit(this.db, {
      actorId: actor.id,
      action: 'user.ban',
      targetType: 'user',
      targetId: target.id,
      details: { username: target.username, reason },
    });
    return toPublicUser({ ...target, status: 'banned', suspended_until: null });
  }

  lift(actor: UserRow, targetId: number, rawReason: unknown): PublicUser {
    const reason = validateReason(rawReason, 'reason', 3, 500);
    const target = this.getUser(targetId);
    if (target.role === 'admin') {
      throw new ApiError(403, 'FORBIDDEN', 'Admin accounts cannot be moderated');
    }
    if (target.status === 'active') {
      throw new ApiError(422, 'NO_OP', 'This account is already active');
    }
    const now = new Date().toISOString();
    this.db
      .prepare(`UPDATE users SET status = 'active', suspended_until = NULL WHERE id = ?`)
      .run(target.id);
    this.db
      .prepare(
        `INSERT INTO moderation_actions (target_user_id, actor_id, action, reason, expires_at, created_at)
         VALUES (?, ?, 'lift', ?, NULL, ?)`,
      )
      .run(target.id, actor.id, reason, now);
    logAudit(this.db, {
      actorId: actor.id,
      action: 'user.lift',
      targetType: 'user',
      targetId: target.id,
      details: { username: target.username, previousStatus: target.status, reason },
    });
    return toPublicUser({ ...target, status: 'active', suspended_until: null });
  }

  overview(): AdminOverview {
    const count = (sql: string, ...params: Array<string | number>): number => {
      const row = this.db.prepare(sql).get(...params) as { count: number };
      return Number(row.count);
    };
    const active = this.db
      .prepare(
        `SELECT s.id, es.version FROM seasons s
         LEFT JOIN echo_state es ON es.season_id = s.id
         WHERE s.status = 'active' LIMIT 1`,
      )
      .get() as { id: number; version: number | null } | undefined;
    return {
      members: count(`SELECT COUNT(*) AS count FROM users WHERE role = 'member'`),
      admins: count(`SELECT COUNT(*) AS count FROM users WHERE role = 'admin'`),
      suspended: count(`SELECT COUNT(*) AS count FROM users WHERE status = 'suspended'`),
      banned: count(`SELECT COUNT(*) AS count FROM users WHERE status = 'banned'`),
      revisions: count(`SELECT COUNT(*) AS count FROM revisions`),
      openReports: count(`SELECT COUNT(*) AS count FROM reports WHERE status = 'open'`),
      activeSeasonId: active ? Number(active.id) : null,
      activeSeasonVersion: active && active.version !== null ? Number(active.version) : null,
    };
  }
}
