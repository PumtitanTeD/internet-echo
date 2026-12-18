import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { AppConfig } from '../config.js';
import { hashPassword } from '../security/passwords.js';
import { validatePassword, validateUsername } from '../security/validation.js';
import { MIGRATIONS } from './schema.js';

export const DEFAULT_BLOCKED_WORDS = [
  'FUCK',
  'SHIT',
  'BITCH',
  'CUNT',
  'ASSHOLE',
  'BASTARD',
] as const;

export function openDatabase(dbPath: string): DatabaseSync {
  if (dbPath !== ':memory:') {
    mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 5000');
  db.exec('PRAGMA synchronous = NORMAL');
  migrate(db);
  return db;
}

export function migrate(db: DatabaseSync): void {
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number } | undefined;
  const current = Number(row?.user_version ?? 0);
  for (let index = current; index < MIGRATIONS.length; index += 1) {
    const sql = MIGRATIONS[index];
    if (!sql) continue;
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(sql);
      db.exec(`PRAGMA user_version = ${index + 1}`);
      db.exec('COMMIT');
    } catch (error) {
      try {
        db.exec('ROLLBACK');
      } catch {
        /* already rolled back */
      }
      throw error;
    }
  }
}

export interface SeedResult {
  adminCreated: boolean;
  adminUsername: string | null;
}

export async function seedDatabase(
  db: DatabaseSync,
  config: AppConfig,
  log: (message: string) => void = console.log,
): Promise<SeedResult> {
  const now = new Date().toISOString();
  const insertSetting = db.prepare(
    `INSERT OR IGNORE INTO settings (key, value, updated_at, updated_by)
     VALUES (?, ?, ?, NULL)`,
  );
  insertSetting.run('cooldown_seconds', String(config.cooldownSeconds), now);
  insertSetting.run('blocked_words', JSON.stringify(DEFAULT_BLOCKED_WORDS), now);
  insertSetting.run('season_tick_seconds', String(config.seasonTickSeconds), now);
  insertSetting.run('server_initialized_at', now, now);

  const adminCount = db
    .prepare(`SELECT COUNT(*) AS count FROM users WHERE role = 'admin'`)
    .get() as { count: number };

  if (Number(adminCount.count) > 0) {
    return { adminCreated: false, adminUsername: null };
  }

  if (!config.adminUsername || !config.adminPassword) {
    throw new Error(
      'No admin account exists. Set ADMIN_USERNAME and ADMIN_PASSWORD in .env (see .env.example), then start again.',
    );
  }

  const username = validateUsername(config.adminUsername);
  const password = validatePassword(config.adminPassword, 'ADMIN_PASSWORD');
  const passwordHash = await hashPassword(password);
  db.prepare(
    `INSERT INTO users (username, password_hash, role, status, must_change_password, created_at)
     VALUES (?, ?, 'admin', 'active', ?, ?)`,
  ).run(username, passwordHash, config.adminForcePasswordChange ? 1 : 0, now);

  log(`[echo] Seeded admin account "${username}" (forced password change: ${config.adminForcePasswordChange})`);
  return { adminCreated: true, adminUsername: username };
}
