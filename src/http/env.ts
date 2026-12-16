import { authConfigFromEnv } from '../auth/env.js';
import type { AuthConfig } from '../auth/provider.js';

export type AuthMode = 'none' | 'token' | 'builtin' | 'external';

export type ServerConfig = {
  auth: AuthMode;
  token?: string;
  publicUrl: URL;
  basePath: string;
  authIssuer?: URL;
  host: string;
  port: number;
  rateLimitPerMin: number;
  /** Express `trust proxy` value; defaults to private/loopback peers only. */
  trustProxy?: string;
  /** Built-in authorization server config (auth = 'builtin'). */
  builtinAuth?: AuthConfig;
};

const MODES: AuthMode[] = ['none', 'token', 'builtin', 'external'];
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1']);

function int(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0) throw new Error(`${name} must be a non-negative integer`);
  return n;
}

export function resourceUrl(cfg: Pick<ServerConfig, 'publicUrl' | 'basePath'>): URL {
  return new URL(cfg.basePath, cfg.publicUrl);
}

export function serverConfigFromEnv(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const auth = (env.MIMIR_AUTH || 'none') as AuthMode;
  if (!MODES.includes(auth)) throw new Error(`MIMIR_AUTH must be one of ${MODES.join(', ')}`);
  const host = env.MIMIR_HOST || '127.0.0.1';
  const port = int(env, 'MIMIR_PORT', 8080);
  let basePath = env.MIMIR_BASE_PATH || '/vault';
  if (!basePath.startsWith('/')) basePath = `/${basePath}`;
  basePath = basePath.replace(/\/+$/, '') || '/vault';

  if (auth === 'none' && !LOOPBACK.has(host)) {
    throw new Error(
      'MIMIR_AUTH=none only listens on 127.0.0.1/localhost; set MIMIR_AUTH=token, builtin or external',
    );
  }
  if ((auth === 'external' || auth === 'builtin') && !env.MIMIR_PUBLIC_URL) {
    throw new Error(`MIMIR_PUBLIC_URL is required with MIMIR_AUTH=${auth}`);
  }
  const publicUrl = new URL(env.MIMIR_PUBLIC_URL || `http://localhost:${port}`);
  const cfg: ServerConfig = {
    auth,
    publicUrl,
    basePath,
    host,
    port,
    rateLimitPerMin: int(env, 'MIMIR_RATE_LIMIT_PER_MIN', 120),
    ...(env.MIMIR_TRUST_PROXY ? { trustProxy: env.MIMIR_TRUST_PROXY } : {}),
  };
  if (auth === 'token') {
    if (!env.MIMIR_TOKEN || env.MIMIR_TOKEN.length < 24) {
      throw new Error('MIMIR_TOKEN (at least 24 characters) is required with MIMIR_AUTH=token');
    }
    cfg.token = env.MIMIR_TOKEN;
  }
  if (auth === 'external') {
    if (!env.MIMIR_AUTH_ISSUER)
      throw new Error('MIMIR_AUTH_ISSUER is required with MIMIR_AUTH=external');
    cfg.authIssuer = new URL(env.MIMIR_AUTH_ISSUER);
  }
  if (auth === 'builtin') {
    cfg.authIssuer = publicUrl;
    cfg.builtinAuth = authConfigFromEnv({
      ...env,
      AUTH_ISSUER: publicUrl.href,
      AUTH_RESOURCES: resourceUrl(cfg).href,
    });
  }
  return cfg;
}
