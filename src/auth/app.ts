import express from 'express';
import {
  createOAuthMetadata,
  mcpAuthRouter,
} from '@modelcontextprotocol/sdk/server/auth/router.js';
import { loadOrCreateSigningKey } from './keys.js';
import { createProvider, type AuthConfig } from './provider.js';
import { openAuthStore } from './store.js';

/**
 * Authorization server router, to be mounted at the application root: OAuth metadata (with
 * CIMD support advertised), the SDK's /authorize, /token, /register and /revoke, plus /login,
 * /jwks.json and /health.
 */
export async function createAuthRouter(cfg: AuthConfig): Promise<express.Router> {
  const store = openAuthStore(cfg.dataDir);
  const key = await loadOrCreateSigningKey(cfg.dataDir);
  const provider = createProvider(cfg, store, key);
  const metadata = {
    ...createOAuthMetadata({ provider, issuerUrl: cfg.issuer }),
    client_id_metadata_document_supported: true,
  };

  const router = express.Router();
  router.get('/.well-known/oauth-authorization-server', (_req, res) => {
    res.set('Access-Control-Allow-Origin', '*').json(metadata);
  });
  router.get('/health', (_req, res) => {
    res.json({ ok: true });
  });
  router.get('/jwks.json', (_req, res) => {
    res
      .set('Access-Control-Allow-Origin', '*')
      .set('Cache-Control', 'public, max-age=300')
      .json({ keys: [key.publicJwk] });
  });
  router.post(
    '/login',
    express.urlencoded({ extended: false, limit: '16kb' }),
    (req, res, next) => {
      provider.handleLogin(req, res).catch(next);
    },
  );
  router.use(mcpAuthRouter({ provider, issuerUrl: cfg.issuer }));
  return router;
}

/**
 * Which peers may set X-Forwarded-For (Express `trust proxy` syntax). Off by default: behind a
 * reverse proxy, set AUTH_TRUST_PROXY / MIMIR_TRUST_PROXY to the proxy's address or subnet
 * (e.g. `172.16.0.0/12` for a proxy reaching the container through the Docker host gateway),
 * otherwise every client shares the proxy's IP for login lockout and rate limiting.
 */
export const DEFAULT_TRUST_PROXY = false;

/** Standalone authorization server app (used by `mimir-wiki auth-serve` and kaiba-auth). */
export async function createAuthApp(
  cfg: AuthConfig,
  opts: { trustProxy?: string | boolean } = {},
): Promise<express.Express> {
  const app = express();
  app.set('trust proxy', opts.trustProxy ?? DEFAULT_TRUST_PROXY);
  app.disable('x-powered-by');
  app.use(await createAuthRouter(cfg));
  return app;
}
