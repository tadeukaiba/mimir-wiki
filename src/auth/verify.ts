import { createLocalJWKSet, createRemoteJWKSet, jwtVerify, type JWK } from 'jose';
import { InvalidTokenError } from '@modelcontextprotocol/sdk/server/auth/errors.js';
import type { OAuthTokenVerifier } from '@modelcontextprotocol/sdk/server/auth/provider.js';

/**
 * Token verifier for resource servers: checks an ES256 JWT against the authorization server's
 * JWKS (keys cached by jose), its issuer, audience and expiry. Pass `keys` instead of `jwksUrl`
 * when the public keys are local (built-in auth).
 */
export function createJwtVerifier(
  opts: { issuer: string; audience: string } & ({ jwksUrl: URL } | { keys: JWK[] }),
): OAuthTokenVerifier {
  const jwks =
    'keys' in opts ? createLocalJWKSet({ keys: opts.keys }) : createRemoteJWKSet(opts.jwksUrl);
  // `https://x` and `https://x/` name the same issuer; accept both spellings.
  const href = new URL(opts.issuer).href;
  const issuers = [...new Set([opts.issuer, href, href.replace(/\/$/, '')])];
  return {
    async verifyAccessToken(token) {
      try {
        const { payload } = await jwtVerify(token, jwks, {
          issuer: issuers,
          audience: opts.audience,
          algorithms: ['ES256'],
        });
        return {
          token,
          clientId: String(payload.client_id ?? ''),
          scopes:
            typeof payload.scope === 'string' && payload.scope ? payload.scope.split(' ') : [],
          expiresAt: payload.exp,
          resource: new URL(opts.audience),
        };
      } catch {
        throw new InvalidTokenError('Invalid or expired access token');
      }
    },
  };
}
