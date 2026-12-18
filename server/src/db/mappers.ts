import type { UserRow } from './types.js';

export function parseWords(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((word): word is string => typeof word === 'string');
  } catch {
    return [];
  }
}

export function nowIso(now = new Date()): string {
  return now.toISOString();
}

export function asNumber(value: unknown, fallback = 0): number {
  const parsed = typeof value === 'bigint' ? Number(value) : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

export function userRowFrom(value: unknown): UserRow | undefined {
  if (!value || typeof value !== 'object') return undefined;
  return value as UserRow;
}
