import { createHash, randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { SignJWT } from 'jose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { authConfigFromEnv, createAuthApp, createJwtVerifier } from '../../src/auth/index.js';
import { loadOrCreateSigningKey } from '../../src/auth/keys.js';
import type { AuthConfig } from '../../src/auth/provider.js';
import { CALLBACK, PASSWORD, RESOURCE, testConfig, totpNow } from './fixtures.js';

let cfg: AuthConfig;
let server: Server;
let jwksUrl: URL;

beforeAll(async () => {
  cfg = await testConfig();
  const app = await createAuthApp(cfg);
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  jwksUrl = new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/jwks.json`);
});

afterAll(() => new Promise<void>((r) => server.close(() => r())));

const verifier = () =>
  createJwtVerifier({ issuer: 'https://mcp.example.com', audience: RESOURCE, jwksUrl });

describe('full OAuth flow', () => {
  test('DCR → authorize (PKCE S256) → login → token → verify → refresh', async () => {
    const reg = await request(server)
      .post('/register')
      .send({
        redirect_uris: [CALLBACK],
        client_name: 'Claude',
        token_endpoint_auth_method: 'none',
      });
    expect(reg.status).toBe(201);
    const clientId = reg.body.client_id as string;

    const codeVerifier = randomBytes(32).toString('base64url');
    const challenge = createHash('sha256').update(codeVerifier).digest('base64url');
    const auth = await request(server).get('/authorize').query({
      client_id: clientId,
      redirect_uri: CALLBACK,
      response_type: 'code',
      code_challenge: challenge,
      code_challenge_method: 'S256',
      state: 'xyz',
      resource: RESOURCE,
    });
    expect(auth.status).toBe(200);
    expect(auth.text).toContain('action="/login"');

    const login = await request(server)
      .post('/login')
      .type('form')
      .send({
        client_id: clientId,
        redirect_uri: CALLBACK,
        code_challenge: challenge,
        state: 'xyz',
        resource: RESOURCE,
        scopes: '',
        password: PASSWORD,
        totp: await totpNow(cfg.totpSecret),
      });
    expect(login.status).toBe(302);
    const code = new URL(login.headers.location).searchParams.get('code')!;

    const tok = await request(server).post('/token').type('form').send({
      grant_type: 'authorization_code',
      client_id: clientId,
      code,
      code_verifier: codeVerifier,
      redirect_uri: CALLBACK,
      resource: RESOURCE,
    });
    expect(tok.status).toBe(200);
    const info = await verifier().verifyAccessToken(tok.body.access_token);
    expect(info.clientId).toBe(clientId);

    const ref = await request(server).post('/token').type('form').send({
      grant_type: 'refresh_token',
      client_id: clientId,
      refresh_token: tok.body.refresh_token,
    });
    expect(ref.status).toBe(200);
    expect(ref.body.refresh_token).not.toBe(tok.body.refresh_token);
    await expect(verifier().verifyAccessToken(ref.body.access_token)).resolves.toBeTruthy();
  });

  test('metadata advertises client_id_metadata_document_supported true and code_challenge_methods_supported S256', async () => {
    const res = await request(server).get('/.well-known/oauth-authorization-server');
    expect(res.status).toBe(200);
    expect(res.body.client_id_metadata_document_supported).toBe(true);
    expect(res.body.code_challenge_methods_supported).toEqual(['S256']);
    expect(res.body.authorization_endpoint).toBe('https://mcp.example.com/authorize');
    expect(res.body.registration_endpoint).toBe('https://mcp.example.com/register');
  });

  test('health and jwks', async () => {
    expect((await request(server).get('/health')).body).toEqual({ ok: true });
    const jwks = await request(server).get('/jwks.json');
    expect(jwks.body.keys).toHaveLength(1);
    expect(jwks.body.keys[0]).not.toHaveProperty('d');
  });
});

describe('createJwtVerifier', () => {
  async function sign(aud: string, expSec: number) {
    const key = await loadOrCreateSigningKey(cfg.dataDir);
    const now = Math.floor(Date.now() / 1000);
    return new SignJWT({ client_id: 'c', scope: '' })
      .setProtectedHeader({ alg: 'ES256', kid: key.publicJwk.kid })
      .setIssuer('https://mcp.example.com/')
      .setAudience(aud)
      .setSubject('owner')
      .setIssuedAt(now - 7200)
      .setExpirationTime(now + expSec)
      .sign(key.privateKey);
  }

  test('verify rejects a token whose aud is another resource', async () => {
    await expect(
      verifier().verifyAccessToken(await sign('https://mcp.example.com/other', 600)),
    ).rejects.toThrow();
  });

  test('verify rejects an expired token', async () => {
    await expect(verifier().verifyAccessToken(await sign(RESOURCE, -60))).rejects.toThrow();
  });

  test('verify accepts a valid token', async () => {
    await expect(verifier().verifyAccessToken(await sign(RESOURCE, 600))).resolves.toMatchObject({
      clientId: 'c',
    });
  });
});

test('authConfigFromEnv names all missing vars', () => {
  expect(() => authConfigFromEnv({ AUTH_ISSUER: 'https://x.test' })).toThrow(
    /AUTH_PASSWORD_HASH.*AUTH_TOTP_SECRET.*AUTH_RESOURCES.*AUTH_DATA_DIR/s,
  );
  const cfg = authConfigFromEnv({
    AUTH_ISSUER: 'https://x.test',
    AUTH_PASSWORD_HASH: '$argon2id$x',
    AUTH_TOTP_SECRET: 'ABC',
    AUTH_RESOURCES: 'https://x.test/vault, https://x.test/other',
    AUTH_DATA_DIR: '/tmp/a',
  });
  expect(cfg.resources.map((r) => r.href)).toEqual([
    'https://x.test/vault',
    'https://x.test/other',
  ]);
  expect(cfg.accessTtlSec).toBe(3600);
  expect(cfg.refreshTtlDays).toBe(30);
});

test('X-Forwarded-For is ignored by default and honoured from a configured proxy subnet', async () => {
  const cfg2 = await testConfig();
  const plain = await createAuthApp(cfg2);
  expect(plain.get('trust proxy fn')('172.18.0.1', 0)).toBe(false);
  const proxied = await createAuthApp(cfg2, { trustProxy: '172.16.0.0/12' });
  expect(proxied.get('trust proxy fn')('172.18.0.1', 0)).toBe(true);
  expect(proxied.get('trust proxy fn')('203.0.113.9', 0)).toBe(false);
});
