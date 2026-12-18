import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

export type EnvName = 'development' | 'test' | 'production';

export interface AppConfig {
  host: string;
  port: number;
  dbPath: string;
  clientDist: string;
  sessionTtlSeconds: number;
  cookieSecure: boolean;
  adminUsername: string | null;
  adminPassword: string | null;
  adminForcePasswordChange: boolean;
  cooldownSeconds: number;
  seasonTickSeconds: number;
  env: EnvName;
  allowedOrigins: string[];
  logRequests: boolean;
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);

function parseIntEnv(
  env: NodeJS.ProcessEnv,
  key: string,
  fallback: number,
  min: number,
  max: number,
): number {
  const raw = env[key];
  if (raw === undefined || raw === '') return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    throw new Error(`Invalid ${key}: expected an integer between ${min} and ${max}`);
  }
  return parsed;
}

function parseBoolEnv(env: NodeJS.ProcessEnv, key: string, fallback: boolean): boolean {
  const raw = env[key];
  if (raw === undefined || raw === '') return fallback;
  const normalized = raw.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
  throw new Error(`Invalid ${key}: expected true or false`);
}

/** Minimal .env loader (no dependency). Existing process env values win. */
export function loadDotEnv(file = '.env'): void {
  if (!existsSync(file)) return;
  const text = readFileSync(file, 'utf8');
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    let key = line.slice(0, eq).trim();
    if (key.startsWith('export ')) key = key.slice(7).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    if (process.env[key] !== undefined) continue;
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    } else {
      const hash = value.indexOf(' #');
      if (hash >= 0) value = value.slice(0, hash).trim();
    }
    process.env[key] = value;
  }
}

/** Environment settings plus explicit overrides (used by tests). */
export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
  overrides: Partial<AppConfig> = {},
): AppConfig {
  const rawHost = (env.HOST ?? '127.0.0.1').trim();
  if (!LOOPBACK_HOSTS.has(rawHost)) {
    throw new Error(
      `Refusing to bind ${rawHost}: this MVP is loopback-only. Use 127.0.0.1, localhost, or ::1.`,
    );
  }

  const port = parseIntEnv(env, 'PORT', 8787, 0, 65535);
  const envName = (env.NODE_ENV ?? 'development') as EnvName;
  if (!['development', 'test', 'production'].includes(envName)) {
    throw new Error('NODE_ENV must be development, test, or production');
  }

  const adminUsername = env.ADMIN_USERNAME?.trim() || null;
  const adminPassword = env.ADMIN_PASSWORD || null;

  const config: AppConfig = {
    host: rawHost,
    port,
    dbPath: path.resolve(env.DATABASE_PATH ?? './data/internet-echo.db'),
    clientDist: path.resolve(env.CLIENT_DIST ?? './client/dist'),
    sessionTtlSeconds: parseIntEnv(env, 'SESSION_TTL_SECONDS', 604800, 300, 60 * 60 * 24 * 365),
    cookieSecure: parseBoolEnv(env, 'COOKIE_SECURE', false),
    adminUsername,
    adminPassword,
    adminForcePasswordChange: parseBoolEnv(env, 'ADMIN_FORCE_PASSWORD_CHANGE', true),
    cooldownSeconds: parseIntEnv(env, 'COOLDOWN_SECONDS', 300, 0, 86400),
    seasonTickSeconds: parseIntEnv(env, 'SEASON_TICK_SECONDS', 10, 1, 3600),
    env: envName,
    allowedOrigins: [],
    logRequests: envName !== 'test',
  };

  const origins = new Set<string>();
  for (const host of [rawHost, 'localhost', '127.0.0.1']) {
    if (port > 0) {
      origins.add(`http://${host}:${port}`);
      origins.add(`https://${host}:${port}`);
    }
    origins.add(`http://${host}:5173`);
    origins.add(`https://${host}:5173`);
  }
  if (env.ALLOWED_ORIGINS) {
    for (const origin of env.ALLOWED_ORIGINS.split(',')) {
      const trimmed = origin.trim();
      if (trimmed) origins.add(trimmed);
    }
  }
  config.allowedOrigins = [...origins];

  for (const [key, value] of Object.entries(overrides)) {
    if (value !== undefined) {
      (config as unknown as Record<string, unknown>)[key] = value;
    }
  }

  if (config.adminPassword !== null && config.adminPassword.length < 8) {
    throw new Error('ADMIN_PASSWORD must be at least 8 characters');
  }

  return config;
}
