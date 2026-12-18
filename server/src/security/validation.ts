import { validationError } from '../domain/errors.js';
import { validateWord } from '../domain/tokens.js';

export const USERNAME_PATTERN = /^[A-Za-z0-9_]{3,24}$/;

export function validateUsername(raw: unknown): string {
  if (typeof raw !== 'string') throw validationError('Username is required', 'username');
  const username = raw.trim();
  if (!USERNAME_PATTERN.test(username)) {
    throw validationError(
      'Username must be 3-24 characters: letters, digits, or underscore',
      'username',
    );
  }
  return username;
}

export function validatePassword(raw: unknown, field = 'password'): string {
  if (typeof raw !== 'string') throw validationError('Password is required', field);
  if (raw.length < 8 || raw.length > 128) {
    throw validationError('Password must be 8-128 characters', field);
  }
  return raw;
}

export function validateReason(raw: unknown, field = 'reason', min = 3, max = 500): string {
  if (typeof raw !== 'string') throw validationError('A reason is required', field);
  const reason = raw.trim();
  if (reason.length < min || reason.length > max) {
    throw validationError(`Reason must be ${min}-${max} characters`, field);
  }
  return reason;
}

export function validateId(raw: unknown, field = 'id'): number {
  const value = typeof raw === 'string' ? Number(raw) : raw;
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    throw validationError('A valid id is required', field);
  }
  return value;
}

export function validateCooldownSeconds(raw: unknown): number {
  const value = typeof raw === 'string' ? Number(raw) : raw;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 86400) {
    throw validationError('Cooldown must be a whole number between 0 and 86400 seconds', 'cooldownSeconds');
  }
  return value;
}

export function validateSeasonDuration(raw: unknown): number {
  const value = typeof raw === 'string' ? Number(raw) : raw;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 60 || value > 60 * 60 * 24 * 30) {
    throw validationError('Season duration must be between 1 minute and 30 days', 'durationSeconds');
  }
  return value;
}

export function validateEndsAt(raw: unknown, nowMs = Date.now()): Date {
  if (typeof raw !== 'string') throw validationError('Season end time is required', 'endsAt');
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    throw validationError('Season end time is not a valid date', 'endsAt');
  }
  const delta = parsed.getTime() - nowMs;
  if (delta < 60_000 || delta > 60 * 60 * 24 * 30 * 1000) {
    throw validationError('Season end time must be between 1 minute and 30 days from now', 'endsAt');
  }
  return parsed;
}

export function validateBlockedWords(raw: unknown): string[] {
  if (!Array.isArray(raw)) throw validationError('Blocked words must be a list', 'blockedWords');
  if (raw.length > 200) throw validationError('At most 200 blocked words are allowed', 'blockedWords');
  const seen = new Set<string>();
  const words: string[] = [];
  for (const entry of raw) {
    const word = validateWord(entry, 'blockedWords');
    if (!seen.has(word)) {
      seen.add(word);
      words.push(word);
    }
  }
  return words;
}

export function validateLimit(raw: unknown, fallback: number, max: number): number {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > max) {
    throw validationError(`Limit must be between 1 and ${max}`, 'limit');
  }
  return value;
}

export function requireObject(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw validationError('A JSON object body is required');
  }
  return body as Record<string, unknown>;
}
