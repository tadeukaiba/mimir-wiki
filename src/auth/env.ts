import type { AuthConfig } from './provider.js';

const REQUIRED = [
  'AUTH_ISSUER',
  'AUTH_PASSWORD_HASH',
  'AUTH_TOTP_SECRET',
  'AUTH_RESOURCES',
  'AUTH_DATA_DIR',
] as const;

function positiveInt(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) throw new Error(`${name} must be a positive integer`);
  return n;
}

/** Reads the auth server configuration; throws one error naming every missing variable. */
export function authConfigFromEnv(env: NodeJS.ProcessEnv = process.env): AuthConfig {
  const missing = REQUIRED.filter((k) => !env[k]);
  if (missing.length) throw new Error(`Missing environment variables: ${missing.join(', ')}`);
  const resources = env
    .AUTH_RESOURCES!.split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => new URL(s));
  return {
    issuer: new URL(env.AUTH_ISSUER!),
    passwordHash: env.AUTH_PASSWORD_HASH!,
    totpSecret: env.AUTH_TOTP_SECRET!,
    resources,
    dataDir: env.AUTH_DATA_DIR!,
    accessTtlSec: positiveInt(env, 'AUTH_ACCESS_TTL_SEC', 3600),
    refreshTtlDays: positiveInt(env, 'AUTH_REFRESH_TTL_DAYS', 30),
  };
}

export function authPortFromEnv(env: NodeJS.ProcessEnv = process.env): number {
  return positiveInt(env, 'AUTH_PORT', 8090);
}
