import { createHash, randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

export interface SessionUserRow {
  id: number;
  username: string;
  password_hash: string;
  role: 'member' | 'admin';
  status: 'active' | 'suspended' | 'banned';
  suspended_until: string | null;
  last_edit_at: string | null;
  last_login_at: string | null;
  must_change_password: number;
  created_at: string;
}

export interface SessionRecord {
  id: number;
  token_hash: string;
  user_id: number;
  created_at: string;
  expires_at: string;
  last_seen_at: string;
}

export function generateSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function createSession(
  db: DatabaseSync,
  userId: number,
  ttlSeconds: number,
  now = new Date(),
): { token: string; expiresAt: string; sessionId: number } {
  const token = generateSessionToken();
  const tokenHash = hashSessionToken(token);
  const createdAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + ttlSeconds * 1000).toISOString();
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(createdAt);
  const result = db
    .prepare(
      `INSERT INTO sessions (token_hash, user_id, created_at, expires_at, last_seen_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .run(tokenHash, userId, createdAt, expiresAt, createdAt);
  return { token, expiresAt, sessionId: Number(result.lastInsertRowid) };
}

export function deleteSessionByToken(db: DatabaseSync, token: string): void {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashSessionToken(token));
}

export function deleteUserSessions(db: DatabaseSync, userId: number, exceptHash?: string): void {
  if (exceptHash) {
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?').run(userId, exceptHash);
  } else {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  }
}

export interface ResolvedSession {
  session: SessionRecord;
  user: SessionUserRow;
}

export function resolveSession(
  db: DatabaseSync,
  token: string,
  now = new Date(),
): ResolvedSession | null {
  const tokenHash = hashSessionToken(token);
  const row = db
    .prepare(
      `SELECT s.id AS session_id, s.token_hash, s.user_id, s.created_at AS session_created_at,
              s.expires_at, s.last_seen_at,
              u.id, u.username, u.password_hash, u.role, u.status, u.suspended_until,
              u.last_edit_at, u.last_login_at, u.must_change_password, u.created_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`,
    )
    .get(tokenHash) as (Record<string, unknown> & {
    session_id: number;
    token_hash: string;
    user_id: number;
    session_created_at: string;
    expires_at: string;
    last_seen_at: string;
    id: number;
    username: string;
    password_hash: string;
    role: 'member' | 'admin';
    status: 'active' | 'suspended' | 'banned';
    suspended_until: string | null;
    last_edit_at: string | null;
    last_login_at: string | null;
    must_change_password: number;
    created_at: string;
  }) | undefined;

  if (!row) return null;
  if (Date.parse(row.expires_at) <= now.getTime()) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(row.session_id);
    return null;
  }

  db.prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ?').run(
    now.toISOString(),
    row.session_id,
  );

  return {
    session: {
      id: row.session_id,
      token_hash: row.token_hash,
      user_id: row.user_id,
      created_at: row.session_created_at,
      expires_at: row.expires_at,
      last_seen_at: row.last_seen_at,
    },
    user: {
      id: row.id,
      username: row.username,
      password_hash: row.password_hash,
      role: row.role,
      status: row.status,
      suspended_until: row.suspended_until,
      last_edit_at: row.last_edit_at,
      last_login_at: row.last_login_at,
      must_change_password: row.must_change_password,
      created_at: row.created_at,
    },
  };
}
