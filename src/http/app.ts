import { createHash, timingSafeEqual } from 'node:crypto';
import express, { type RequestHandler } from 'express';
import { requireBearerAuth } from '@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js';
import { getOAuthProtectedResourceMetadataUrl } from '@modelcontextprotocol/sdk/server/auth/router.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createAuthRouter, DEFAULT_TRUST_PROXY } from '../auth/app.js';
import { loadOrCreateSigningKey } from '../auth/keys.js';
import { createJwtVerifier } from '../auth/verify.js';
import { createMcpServer, type McpDeps } from '../mcp/server.js';
import { accessLog } from './access-log.js';
import { resourceUrl, type ServerConfig } from './env.js';
import { byIp, byVerifiedToken, rateLimit } from './rate-limit.js';

export type HttpOptions = { log?: (line: string) => void };

const digest = (s: string) => createHash('sha256').update(s).digest();

function staticTokenAuth(expected: string): RequestHandler {
  const want = digest(expected);
  return (req, res, next) => {
    const header = req.headers.authorization ?? '';
    const [type, token] = header.split(' ');
    if (type?.toLowerCase() === 'bearer' && token && timingSafeEqual(digest(token), want))
      return next();
    res.set('WWW-Authenticate', 'Bearer error="invalid_token"');
    res
      .status(401)
      .json({ error: 'invalid_token', error_description: 'Invalid or missing bearer token' });
  };
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

const loopbackHostOnly: RequestHandler = (req, res, next) => {
  const host = (req.headers.host ?? '').replace(/:\d+$/, '');
  if (LOOPBACK_HOSTS.has(host)) return next();
  res
    .status(403)
    .json({ jsonrpc: '2.0', error: { code: -32000, message: 'Forbidden host' }, id: null });
};

/**
 * Streamable HTTP MCP endpoint at `cfg.basePath`, stateless (one server + transport per request),
 * guarded by the configured auth mode. `/health` is always public.
 */
export async function createHttpApp(
  cfg: ServerConfig,
  deps: McpDeps,
  opts: HttpOptions = {},
): Promise<express.Express> {
  const log = opts.log ?? ((line: string) => process.stdout.write(`${line}\n`));
  const resource = resourceUrl(cfg);
  const app = express();
  app.set('trust proxy', cfg.trustProxy ?? DEFAULT_TRUST_PROXY);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '2mb' }));
  app.use(accessLog(log));

  app.get('/health', (_req, res) => {
    res.json({ ok: true });
  });

  let guard: RequestHandler | undefined;
  if (cfg.auth === 'token') {
    guard = staticTokenAuth(cfg.token!);
  } else if (cfg.auth === 'external' || cfg.auth === 'builtin') {
    const issuer = cfg.authIssuer!;
    let verifier;
    if (cfg.auth === 'builtin') {
      app.use(await createAuthRouter(cfg.builtinAuth!));
      const key = await loadOrCreateSigningKey(cfg.builtinAuth!.dataDir);
      verifier = createJwtVerifier({
        issuer: issuer.href,
        audience: resource.href,
        keys: [key.publicJwk],
      });
    } else {
      verifier = createJwtVerifier({
        issuer: issuer.href,
        audience: resource.href,
        jwksUrl: new URL('/jwks.json', issuer),
      });
    }
    const metadataUrl = getOAuthProtectedResourceMetadataUrl(resource);
    app.get(new URL(metadataUrl).pathname, (_req, res) => {
      res.set('Access-Control-Allow-Origin', '*').json({
        resource: resource.href,
        authorization_servers: [issuer.href],
        bearer_methods_supported: ['header'],
        resource_name: 'Mimir memory vault',
      });
    });
    guard = requireBearerAuth({
      verifier,
      resourceMetadataUrl: metadataUrl,
      expectedResource: resource,
    });
  }

  // Per-IP limit before auth (protects the verifier), per-token limit after it.
  const handlers: RequestHandler[] = [rateLimit(cfg.rateLimitPerMin * 2, byIp)];
  if (guard) handlers.push(guard, rateLimit(cfg.rateLimitPerMin, byVerifiedToken));
  else handlers.push(rateLimit(cfg.rateLimitPerMin, byIp));
  // Without auth the endpoint is only on loopback; refuse foreign Host headers (DNS rebinding).
  if (cfg.auth === 'none') handlers.unshift(loopbackHostOnly);

  app.post(cfg.basePath, ...handlers, async (req, res) => {
    const server = createMcpServer(deps);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      log(
        JSON.stringify({
          ts: new Date().toISOString(),
          level: 'error',
          msg: 'mcp request failed',
          error: String(err),
        }),
      );
      if (!res.headersSent) {
        res
          .status(500)
          .json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal error' }, id: null });
      }
    }
  });
  app.all(cfg.basePath, ...handlers, (_req, res) => {
    res
      .set('Allow', 'POST')
      .status(405)
      .json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed' }, id: null });
  });
  return app;
}
