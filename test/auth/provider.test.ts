import { createHash, randomBytes } from 'node:crypto';
import { decodeJwt } from 'jose';
import request from 'supertest';
import { beforeEach, describe, expect, test } from 'vitest';
import type { OAuthClientInformationFull } from '@modelcontextprotocol/sdk/shared/auth.js';
import { loadOrCreateSigningKey } from '../../src/auth/keys.js';
import {
  createProvider,
  type AuthConfig,
  type MimirOAuthProvider,
} from '../../src/auth/provider.js';
import { openAuthStore } from '../../src/auth/store.js';
import { CALLBACK, PASSWORD, RESOURCE, formApp, testConfig, totpNow } from './fixtures.js';

const client: OAuthClientInformationFull = { client_id: 'c1', redirect_uris: [CALLBACK] };
const verifier = randomBytes(32).toString('base64url');
const challenge = createHash('sha256').update(verifier).digest('base64url');

let cfg: AuthConfig;
let provider: MimirOAuthProvider;

beforeEach(async () => {
  cfg = await testConfig();
  const store = openAuthStore(cfg.dataDir);
  store.saveClient(client);
  provider = createProvider(cfg, store, await loadOrCreateSigningKey(cfg.dataDir));
});

function loginForm(extra: Record<string, string> = {}) {
  return {
    client_id: 'c1',
    redirect_uri: CALLBACK,
    code_challenge: challenge,
    state: 'st<1>',
    resource: RESOURCE,
    scopes: '',
    password: PASSWORD,
    ...extra,
  };
}

const loginApp = () => formApp((req, res) => provider.handleLogin(req, res));

async function loginCode(): Promise<string> {
  const res = await request(loginApp())
    .post('/')
    .type('form')
    .send(loginForm({ totp: await totpNow(cfg.totpSecret) }));
  expect(res.status).toBe(302);
  return new URL(res.headers.location).searchParams.get('code')!;
}

describe('login', () => {
  test('login with right password and TOTP redirects with code and state', async () => {
    const res = await request(loginApp())
      .post('/')
      .type('form')
      .send(loginForm({ totp: await totpNow(cfg.totpSecret) }));
    expect(res.status).toBe(302);
    const loc = new URL(res.headers.location);
    expect(loc.origin + loc.pathname).toBe(CALLBACK);
    expect(loc.searchParams.get('code')).toBeTruthy();
    expect(loc.searchParams.get('state')).toBe('st<1>');
  });

  test('wrong TOTP re-renders form with 401 and no code', async () => {
    const res = await request(loginApp())
      .post('/')
      .type('form')
      .send(loginForm({ totp: '000000' }));
    expect(res.status).toBe(401);
    expect(res.text).toContain('Invalid credentials');
    expect(res.text).toContain('st&lt;1&gt;');
    expect(res.text).not.toContain('st<1>');
    expect(res.headers.location).toBeUndefined();
  });

  test('sixth failure within 15 min returns 429', async () => {
    const app = loginApp();
    for (let i = 0; i < 5; i++) {
      const r = await request(app)
        .post('/')
        .type('form')
        .send(loginForm({ totp: '000000' }));
      expect(r.status).toBe(401);
    }
    const sixth = await request(app)
      .post('/')
      .type('form')
      .send(loginForm({ totp: await totpNow(cfg.totpSecret) }));
    expect(sixth.status).toBe(429);
  });

  test('parallel wrong attempts cannot exceed the limit', async () => {
    const app = loginApp();
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        request(app)
          .post('/')
          .type('form')
          .send(loginForm({ totp: '000000' })),
      ),
    );
    expect(results.filter((r) => r.status === 401)).toHaveLength(5);
    expect(results.filter((r) => r.status === 429)).toHaveLength(5);
  });

  test('login with an unregistered redirect_uri is refused', async () => {
    const res = await request(loginApp())
      .post('/')
      .type('form')
      .send(
        loginForm({ redirect_uri: 'https://evil.example/cb', totp: await totpNow(cfg.totpSecret) }),
      );
    expect(res.status).toBe(400);
  });
});

describe('authorize', () => {
  test('authorize with resource not in cfg.resources returns 400', async () => {
    const app = formApp((_req, res) =>
      provider.authorize(
        client,
        {
          codeChallenge: challenge,
          redirectUri: CALLBACK,
          resource: new URL('https://other.example/x'),
          scopes: [],
        },
        res,
      ),
    );
    const res = await request(app).get('/');
    expect(res.status).toBe(400);
  });

  test('authorize renders the login form with hidden fields', async () => {
    const app = formApp((_req, res) =>
      provider.authorize(
        client,
        {
          codeChallenge: challenge,
          redirectUri: CALLBACK,
          resource: new URL(RESOURCE),
          state: 'a"b',
          scopes: [],
        },
        res,
      ),
    );
    const res = await request(app).get('/');
    expect(res.status).toBe(200);
    expect(res.text).toContain('action="/login"');
    expect(res.text).toContain('name="code_challenge"');
    expect(res.text).toContain('a&quot;b');
  });
});

describe('tokens', () => {
  test('exchanged code yields JWT whose aud equals the requested resource and exp-iat equals 3600', async () => {
    const code = await loginCode();
    expect(await provider.challengeForAuthorizationCode(client, code)).toBe(challenge);
    const tokens = await provider.exchangeAuthorizationCode(
      client,
      code,
      undefined,
      CALLBACK,
      new URL(RESOURCE),
    );
    const claims = decodeJwt(tokens.access_token);
    expect(claims.aud).toBe(RESOURCE);
    expect(claims.iss).toBe('https://mcp.example.com/');
    expect(claims.sub).toBe('owner');
    expect(claims.exp! - claims.iat!).toBe(3600);
    expect(tokens.expires_in).toBe(3600);
    expect(tokens.token_type).toBe('Bearer');
    const info = await provider.verifyAccessToken(tokens.access_token);
    expect(info.clientId).toBe('c1');
  });

  test('code cannot be exchanged twice', async () => {
    const code = await loginCode();
    await provider.exchangeAuthorizationCode(client, code);
    await expect(provider.exchangeAuthorizationCode(client, code)).rejects.toThrow();
  });

  test('refresh token rotates and the old one is rejected', async () => {
    const code = await loginCode();
    const first = await provider.exchangeAuthorizationCode(client, code);
    const second = await provider.exchangeRefreshToken(client, first.refresh_token!);
    expect(second.refresh_token).toBeTruthy();
    expect(second.refresh_token).not.toBe(first.refresh_token);
    expect(decodeJwt(second.access_token).aud).toBe(RESOURCE);
    await expect(provider.exchangeRefreshToken(client, first.refresh_token!)).rejects.toThrow();
  });
});
