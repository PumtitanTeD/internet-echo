import type { DatabaseSync } from 'node:sqlite';
import { logAudit } from './audit.js';

export function getSetting(db: DatabaseSync, key: string): string | null {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  return row?.value ?? null;
}

export function getCooldownSeconds(db: DatabaseSync): number {
  const raw = getSetting(db, 'cooldown_seconds');
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : 300;
}

export function getBlockedWords(db: DatabaseSync): string[] {
  const raw = getSetting(db, 'blocked_words');
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((word): word is string => typeof word === 'string').map((w) => w.toUpperCase());
  } catch {
    return [];
  }
}

export function setCooldownSeconds(
  db: DatabaseSync,
  seconds: number,
  actorId: number,
): void {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO settings (key, value, updated_at, updated_by) VALUES ('cooldown_seconds', ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at,
       updated_by = excluded.updated_by`,
  ).run(String(seconds), now, actorId);
  logAudit(db, {
    actorId,
    action: 'settings.cooldown',
    targetType: 'setting',
    targetId: 'cooldown_seconds',
    details: { cooldownSeconds: seconds },
  });
}

export function setBlockedWords(
  db: DatabaseSync,
  words: string[],
  actorId: number,
): void {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO settings (key, value, updated_at, updated_by) VALUES ('blocked_words', ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at,
       updated_by = excluded.updated_by`,
  ).run(JSON.stringify(words), now, actorId);
  logAudit(db, {
    actorId,
    action: 'settings.blocked_words',
    targetType: 'setting',
    targetId: 'blocked_words',
    details: { count: words.length, words },
  });
}

export interface SettingsSnapshot {
  cooldownSeconds: number;
  blockedWords: string[];
}

export function getSettings(db: DatabaseSync): SettingsSnapshot {
  return {
    cooldownSeconds: getCooldownSeconds(db),
    blockedWords: getBlockedWords(db),
  };
}
