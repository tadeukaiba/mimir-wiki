import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { SignJWT } from 'jose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { createAuthApp } from '../../src/auth/app.js';
import { loadOrCreateSigningKey } from '../../src/auth/keys.js';
import { createHttpApp } from '../../src/http/app.js';
import { serverConfigFromEnv, type ServerConfig } from '../../src/http/env.js';
import { testConfig } from '../auth/fixtures.js';

const PUBLIC = 'https://mcp.example.com';
const RESOURCE = `${PUBLIC}/vault`;
const ACCEPT = 'application/json, text/event-stream';
const pingCall = {
  jsonrpc: '2.0',
  id: 1,
  method: 'tools/call',
  params: { name: 'ping', arguments: {} },
};

function baseConfig(overrides: Partial<ServerConfig>): ServerConfig {
  return {
    auth: 'none',
    publicUrl: new URL(PUBLIC),
    basePath: '/vault',
    host: '127.0.0.1',
    port: 0,
    rateLimitPerMin: 120,
    ...overrides,
  };
}

const quiet = { log: () => {} };

describe('external mode', () => {
  let authServer: Server;
  let issuer: string;
  let dataDir: string;

  beforeAll(async () => {
    const cfg = await testConfig();
    dataDir = cfg.dataDir;
    authServer = (await createAuthApp(cfg)).listen(0, '127.0.0.1');
    await new Promise((r) => authServer.once('listening', r));
    issuer = `http://127.0.0.1:${(authServer.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((r) => authServer.close(() => r())));

  async function token(aud = RESOURCE) {
    const key = await loadOrCreateSigningKey(dataDir);
    return new SignJWT({ client_id: 'c', scope: '' })
      .setProtectedHeader({ alg: 'ES256', kid: key.publicJwk.kid })
      .setIssuer(issuer)
      .setAudience(aud)
      .setSubject('owner')
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(key.privateKey);
  }

  const app = () =>
    createHttpApp(baseConfig({ auth: 'external', authIssuer: new URL(issuer) }), {}, quiet);

  test('POST /vault without token returns 401 with WWW-Authenticate containing resource_metadata', async () => {
    const res = await request(await app())
      .post('/vault')
      .set('Accept', ACCEPT)
      .send(pingCall);
    expect(res.status).toBe(401);
    expect(res.headers['www-authenticate']).toContain(
      `resource_metadata="${PUBLIC}/.well-known/oauth-protected-resource/vault"`,
    );
  });

  test('token with aud of another resource returns 401', async () => {
    const res = await request(await app())
      .post('/vault')
      .set('Accept', ACCEPT)
      .set('Authorization', `Bearer ${await token(`${PUBLIC}/other`)}`)
      .send(pingCall);
    expect(res.status).toBe(401);
  });

  test('valid token calls ping and gets pong', async () => {
    const res = await request(await app())
      .post('/vault')
      .set('Accept', ACCEPT)
      .set('Authorization', `Bearer ${await token()}`)
      .send(pingCall);
    expect(res.status).toBe(200);
    expect(res.body.result.content[0].text).toBe('pong');
  });

  test('GET /.well-known/oauth-protected-resource/vault lists the issuer', async () => {
    const res = await request(await app()).get('/.well-known/oauth-protected-resource/vault');
    expect(res.status).toBe(200);
    expect(res.body.resource).toBe(RESOURCE);
    expect(res.body.authorization_servers).toEqual([new URL(issuer).href]);
  });
});

describe('token mode', () => {
  const app = () => createHttpApp(baseConfig({ auth: 'token', token: 'a'.repeat(32) }), {}, quiet);

  test('wrong token 401, right token pong', async () => {
    const a = await app();
    const bad = await request(a)
      .post('/vault')
      .set('Accept', ACCEPT)
      .set('Authorization', 'Bearer nope')
      .send(pingCall);
    expect(bad.status).toBe(401);
    const good = await request(a)
      .post('/vault')
      .set('Accept', ACCEPT)
      .set('Authorization', `Bearer ${'a'.repeat(32)}`)
      .send(pingCall);
    expect(good.status).toBe(200);
    expect(good.body.result.content[0].text).toBe('pong');
  });

  test('121st call within a minute returns 429', async () => {
    const a = await app();
    for (let i = 0; i < 120; i++) {
      const r = await request(a)
        .post('/vault')
        .set('Accept', ACCEPT)
        .set('Authorization', `Bearer ${'a'.repeat(32)}`)
        .send(pingCall);
      expect(r.status).toBe(200);
    }
    const last = await request(a)
      .post('/vault')
      .set('Accept', ACCEPT)
      .set('Authorization', `Bearer ${'a'.repeat(32)}`)
      .send(pingCall);
    expect(last.status).toBe(429);
  });
});

describe('none mode and env', () => {
  test('serverConfigFromEnv with MIMIR_AUTH=none and MIMIR_HOST=0.0.0.0 throws', () => {
    expect(() => serverConfigFromEnv({ MIMIR_AUTH: 'none', MIMIR_HOST: '0.0.0.0' })).toThrow(
      /127\.0\.0\.1/,
    );
  });

  test('serverConfigFromEnv defaults', () => {
    const cfg = serverConfigFromEnv({
      MIMIR_AUTH: 'external',
      MIMIR_PUBLIC_URL: PUBLIC,
      MIMIR_AUTH_ISSUER: PUBLIC,
    });
    expect(cfg).toMatchObject({
      basePath: '/vault',
      port: 8080,
      host: '127.0.0.1',
      rateLimitPerMin: 120,
    });
  });

  test('external without issuer throws', () => {
    expect(() => serverConfigFromEnv({ MIMIR_AUTH: 'external', MIMIR_PUBLIC_URL: PUBLIC })).toThrow(
      /MIMIR_AUTH_ISSUER/,
    );
  });

  test('none mode serves ping without a token', async () => {
    const res = await request(await createHttpApp(baseConfig({}), {}, quiet))
      .post('/vault')
      .set('Accept', ACCEPT)
      .send(pingCall);
    expect(res.body.result.content[0].text).toBe('pong');
  });

  test('GET /health returns ok without auth', async () => {
    const res = await request(
      await createHttpApp(baseConfig({ auth: 'token', token: 'a'.repeat(32) }), {}, quiet),
    ).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });

  test('access log writes one JSON line per request with the tool name and no body', async () => {
    const lines: string[] = [];
    const a = await createHttpApp(baseConfig({}), {}, { log: (l) => lines.push(l) });
    await request(a).post('/vault').set('Accept', ACCEPT).send(pingCall);
    const entry = JSON.parse(lines.at(-1)!);
    expect(entry).toMatchObject({ method: 'POST', path: '/vault', status: 200, tool: 'ping' });
    expect(typeof entry.ms).toBe('number');
    expect(lines.at(-1)).not.toContain('jsonrpc');
  });
});

test('none mode refuses a foreign Host header (DNS rebinding)', async () => {
  const a = await createHttpApp(baseConfig({ port: 8080 }), {}, quiet);
  const res = await request(a)
    .post('/vault')
    .set('Host', 'evil.example')
    .set('Accept', ACCEPT)
    .send(pingCall);
  expect(res.status).toBe(403);
  const ok = await request(a)
    .post('/vault')
    .set('Host', 'localhost:8080')
    .set('Accept', ACCEPT)
    .send(pingCall);
  expect(ok.status).toBe(200);
});

test('unauthenticated floods are limited per IP before reaching the verifier', async () => {
  const a = await createHttpApp(
    baseConfig({ auth: 'token', token: 'a'.repeat(32), rateLimitPerMin: 2 }),
    {},
    quiet,
  );
  const codes: number[] = [];
  for (let i = 0; i < 6; i++) {
    codes.push(
      (await request(a).post('/vault').set('Authorization', `Bearer x${i}`).send(pingCall)).status,
    );
  }
  expect(codes.slice(0, 4)).toEqual([401, 401, 401, 401]);
  expect(codes.slice(4)).toEqual([429, 429]);
});

test('header spelling variants of one valid token share a bucket', async () => {
  const t = 'a'.repeat(32);
  const a = await createHttpApp(
    baseConfig({ auth: 'token', token: t, rateLimitPerMin: 2 }),
    {},
    quiet,
  );
  const codes: number[] = [];
  for (const h of [`Bearer ${t}`, `bearer ${t}`, `BEARER ${t}`]) {
    codes.push(
      (await request(a).post('/vault').set('Accept', ACCEPT).set('Authorization', h).send(pingCall))
        .status,
    );
  }
  expect(codes).toEqual([200, 200, 429]);
});
