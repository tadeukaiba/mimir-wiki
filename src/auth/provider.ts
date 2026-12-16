import { randomBytes } from 'node:crypto';
import type { Request, Response } from 'express';
import { SignJWT, jwtVerify, importJWK, type CryptoKey as JoseKey } from 'jose';
import type { OAuthRegisteredClientsStore } from '@modelcontextprotocol/sdk/server/auth/clients.js';
import {
  InvalidGrantError,
  InvalidTargetError,
  InvalidTokenError,
} from '@modelcontextprotocol/sdk/server/auth/errors.js';
import type {
  AuthorizationParams,
  OAuthServerProvider,
} from '@modelcontextprotocol/sdk/server/auth/provider.js';
import type { AuthInfo } from '@modelcontextprotocol/sdk/server/auth/types.js';
import type {
  OAuthClientInformationFull,
  OAuthTokens,
} from '@modelcontextprotocol/sdk/shared/auth.js';
import { redirectUriMatches } from '@modelcontextprotocol/sdk/server/auth/handlers/authorize.js';
import { createCimdResolver, isCimdClientId } from './cimd.js';
import { verifyPassword, verifyTotp } from './credentials.js';
import type { SigningKey } from './keys.js';
import { renderLoginPage, type LoginFields } from './login.js';
import type { AuthStore, StoredRefresh } from './store.js';

export type AuthConfig = {
  issuer: URL;
  passwordHash: string;
  totpSecret: string;
  resources: URL[];
  dataDir: string;
  accessTtlSec: number;
  refreshTtlDays: number;
};

export type MimirOAuthProvider = OAuthServerProvider & {
  handleLogin(req: Request, res: Response): Promise<void>;
};

export const OWNER_SUBJECT = 'owner';
const CODE_TTL_MS = 60_000;
const LOCKOUT_WINDOW_MS = 15 * 60_000;
const MAX_FAILURES = 5;

const token = () => randomBytes(32).toString('base64url');

export function createProvider(
  cfg: AuthConfig,
  store: AuthStore,
  key: SigningKey,
): MimirOAuthProvider {
  const allowed = new Set(cfg.resources.map((r) => r.href));
  const resolveCimd = createCimdResolver();
  let publicKey: JoseKey | undefined;

  const clientsStore: OAuthRegisteredClientsStore = {
    async getClient(id) {
      if (isCimdClientId(id)) return resolveCimd(id);
      return store.getClient(id);
    },
    registerClient(client) {
      const full = client as OAuthClientInformationFull;
      store.saveClient(full);
      return full;
    },
  };

  /** Resource requested by the client, or the only configured one when the client sent none. */
  function pickResource(resource: URL | string | undefined): string | undefined {
    if (resource === undefined || resource === '') {
      return cfg.resources.length === 1 ? cfg.resources[0].href : undefined;
    }
    const href = new URL(resource.toString()).href;
    return allowed.has(href) ? href : undefined;
  }

  async function issueTokens(
    clientId: string,
    resource: string,
    scopes: string[],
  ): Promise<OAuthTokens> {
    const scope = scopes.join(' ');
    const access = await new SignJWT({ client_id: clientId, scope })
      .setProtectedHeader({ alg: 'ES256', kid: key.publicJwk.kid, typ: 'at+jwt' })
      .setIssuer(cfg.issuer.href)
      .setAudience(resource)
      .setSubject(OWNER_SUBJECT)
      .setIssuedAt()
      .setExpirationTime(`${cfg.accessTtlSec}s`)
      .setJti(randomBytes(12).toString('base64url'))
      .sign(key.privateKey);
    return { access_token: access, token_type: 'Bearer', expires_in: cfg.accessTtlSec, scope };
  }

  const refreshRecord = (clientId: string, resource: string, scopes: string[]): StoredRefresh => ({
    token: token(),
    clientId,
    resource,
    scopes,
    expiresAt: Date.now() + cfg.refreshTtlDays * 86_400_000,
  });

  function fieldsOf(body: Record<string, unknown>): LoginFields {
    const s = (k: string) => (typeof body[k] === 'string' ? (body[k] as string) : '');
    return {
      client_id: s('client_id'),
      redirect_uri: s('redirect_uri'),
      code_challenge: s('code_challenge'),
      state: s('state'),
      resource: s('resource'),
      scopes: s('scopes'),
    };
  }

  const sendPage = (
    res: Response,
    status: number,
    fields: LoginFields,
    error?: string,
    clientName?: string,
  ) => {
    res
      .status(status)
      .set('Cache-Control', 'no-store')
      .type('html')
      .send(renderLoginPage(fields, { error, clientName }));
  };

  return {
    clientsStore,

    async authorize(
      client: OAuthClientInformationFull,
      params: AuthorizationParams,
      res: Response,
    ) {
      const resource = pickResource(params.resource);
      if (!resource) {
        res.status(400).type('text').send('Unknown resource');
        return;
      }
      sendPage(
        res,
        200,
        {
          client_id: client.client_id,
          redirect_uri: params.redirectUri,
          code_challenge: params.codeChallenge,
          state: params.state ?? '',
          resource,
          scopes: (params.scopes ?? []).join(' '),
        },
        undefined,
        client.client_name,
      );
    },

    async handleLogin(req: Request, res: Response) {
      const ip = req.ip ?? 'unknown';
      const body = (req.body ?? {}) as Record<string, unknown>;
      const fields = fieldsOf(body);
      const client = fields.client_id ? await clientsStore.getClient(fields.client_id) : undefined;
      const resource = pickResource(fields.resource);
      if (
        !client ||
        !resource ||
        !fields.code_challenge ||
        !URL.canParse(fields.redirect_uri) ||
        !client.redirect_uris.some((r) => redirectUriMatches(fields.redirect_uri, r))
      ) {
        res.status(400).type('text').send('Invalid authorization request');
        return;
      }
      // Check and reserve the attempt synchronously, before any await, so parallel requests
      // cannot all slip under the limit. The reservation is cleared on success.
      if (store.failuresSince(ip, Date.now() - LOCKOUT_WINDOW_MS) >= MAX_FAILURES) {
        res.status(429).type('text').send('Too many failed attempts. Try again in 15 minutes.');
        return;
      }
      store.recordLoginFailure(ip);
      const password = typeof body.password === 'string' ? body.password : '';
      const totp = typeof body.totp === 'string' ? body.totp.trim() : '';
      const ok =
        (await verifyPassword(cfg.passwordHash, password)) &&
        (await verifyTotp(cfg.totpSecret, totp));
      if (!ok) {
        sendPage(res, 401, fields, 'Invalid credentials', client.client_name);
        return;
      }
      store.clearFailures(ip);
      const code = token();
      store.saveCode({
        code,
        clientId: client.client_id,
        codeChallenge: fields.code_challenge,
        redirectUri: fields.redirect_uri,
        resource,
        scopes: fields.scopes ? fields.scopes.split(' ').filter(Boolean) : [],
        expiresAt: Date.now() + CODE_TTL_MS,
      });
      const target = new URL(fields.redirect_uri);
      target.searchParams.set('code', code);
      if (fields.state) target.searchParams.set('state', fields.state);
      res.redirect(302, target.href);
    },

    async challengeForAuthorizationCode(client, authorizationCode) {
      const stored = store.peekCode(authorizationCode);
      if (!stored || stored.clientId !== client.client_id)
        throw new InvalidGrantError('Invalid authorization code');
      return stored.codeChallenge;
    },

    async exchangeAuthorizationCode(
      client,
      authorizationCode,
      _codeVerifier,
      redirectUri,
      resource,
    ) {
      const stored = store.takeCode(authorizationCode);
      if (!stored || stored.clientId !== client.client_id)
        throw new InvalidGrantError('Invalid authorization code');
      if (redirectUri !== undefined && redirectUri !== stored.redirectUri) {
        throw new InvalidGrantError('redirect_uri does not match');
      }
      if (resource !== undefined && resource.href !== stored.resource) {
        throw new InvalidTargetError('resource does not match the authorization request');
      }
      const refresh = refreshRecord(client.client_id, stored.resource, stored.scopes);
      store.saveRefresh(refresh);
      return {
        ...(await issueTokens(client.client_id, stored.resource, stored.scopes)),
        refresh_token: refresh.token,
      };
    },

    async exchangeRefreshToken(client, refreshToken, scopes, resource) {
      const next = store.rotateRefresh(refreshToken, client.client_id, (prev) => {
        if (resource !== undefined && resource.href !== prev.resource) return undefined;
        if (scopes && !scopes.every((s) => prev.scopes.includes(s))) return undefined;
        return refreshRecord(prev.clientId, prev.resource, scopes ?? prev.scopes);
      });
      if (!next) throw new InvalidGrantError('Invalid refresh token');
      return {
        ...(await issueTokens(next.clientId, next.resource, next.scopes)),
        refresh_token: next.token,
      };
    },

    async verifyAccessToken(accessToken: string): Promise<AuthInfo> {
      publicKey ??= (await importJWK(key.publicJwk, 'ES256')) as JoseKey;
      try {
        const { payload } = await jwtVerify(accessToken, publicKey, {
          issuer: cfg.issuer.href,
          audience: [...allowed],
          algorithms: ['ES256'],
        });
        return {
          token: accessToken,
          clientId: String(payload.client_id ?? ''),
          scopes:
            typeof payload.scope === 'string' && payload.scope ? payload.scope.split(' ') : [],
          expiresAt: payload.exp,
          resource: typeof payload.aud === 'string' ? new URL(payload.aud) : undefined,
        };
      } catch {
        throw new InvalidTokenError('Invalid or expired access token');
      }
    },
  };
}
