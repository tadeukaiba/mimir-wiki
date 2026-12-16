# Authentication

## Modes

| `MIMIR_AUTH` | For                                   | Behaviour                                                                                   |
| ------------ | ------------------------------------- | ------------------------------------------------------------------------------------------- |
| `none`       | stdio / local HTTP                    | No auth. HTTP refuses to start unless bound to loopback, and refuses foreign `Host` headers |
| `token`      | Claude Code remote, scripts           | Static bearer, compared in constant time                                                    |
| `builtin`    | One container for claude.ai           | Mounts the OAuth server below inside Mimir                                                  |
| `external`   | Several MCP servers sharing one login | Verifies ES256 JWTs from `MIMIR_AUTH_ISSUER` via its JWKS                                   |

## The `mimir-wiki/auth` module

A single-user OAuth 2.1 authorization server for MCP, built on the official MCP TypeScript SDK
(`mcpAuthRouter` + `OAuthServerProvider`):

- **Login:** password (argon2) + TOTP code (±30 s), server-rendered page without JavaScript.
  5 failures per IP in 15 minutes → 429 for 15 minutes (attempts are reserved before verification,
  so parallel requests can't exceed it).
- **Clients:** Dynamic Client Registration and Client ID Metadata Documents (`client_id` is an
  https URL; fetched with a 5 s deadline, 64 KiB cap, public IPs only, pinned address, 1 h cache).
- **Codes:** PKCE S256, single use, 60 s.
- **Access tokens:** ES256 JWT, `aud` = the MCP resource URL (must be in `AUTH_RESOURCES`),
  `sub = owner`, 1 h by default. Signing key generated on first boot in `AUTH_DATA_DIR`
  (mode 0600), published at `/jwks.json`.
- **Refresh tokens:** rotating, bound to client and resource, stored in SQLite.

### Setup

```bash
npx mimir-wiki auth-setup
```

Type a password (≥ 12 chars), scan the QR code with an authenticator app, and store the printed
`AUTH_PASSWORD_HASH` and `AUTH_TOTP_SECRET` only as secrets of the deployment.

| Variable                                  | Default |                                                       |
| ----------------------------------------- | ------- | ----------------------------------------------------- |
| `AUTH_ISSUER`                             | —       | Public origin of the auth server                      |
| `AUTH_PASSWORD_HASH` / `AUTH_TOTP_SECRET` | —       | From `auth-setup`                                     |
| `AUTH_RESOURCES`                          | —       | Comma-separated MCP resource URLs allowed as audience |
| `AUTH_DATA_DIR`                           | —       | SQLite + signing key (persistent volume)              |
| `AUTH_PORT`                               | `8090`  | `mimir-wiki auth-serve` port                          |
| `AUTH_ACCESS_TTL_SEC`                     | `3600`  | Access token lifetime                                 |
| `AUTH_REFRESH_TTL_DAYS`                   | `30`    | Refresh token lifetime                                |
| `AUTH_TRUST_PROXY`                        | off     | Express `trust proxy` value                           |

### Reusing it for your own MCP server

```ts
import express from 'express';
import { authConfigFromEnv, createAuthApp, createJwtVerifier } from 'mimir-wiki/auth';

// Authorization server (own container, or mounted at the root of your app):
const authApp = await createAuthApp(authConfigFromEnv(), { trustProxy: '172.16.0.0/12' });
authApp.listen(8090);

// In each resource server:
const verifier = createJwtVerifier({
  issuer: 'https://mcp.example.com',
  audience: 'https://mcp.example.com/my-mcp',
  jwksUrl: new URL('https://mcp.example.com/jwks.json'),
});
// use with requireBearerAuth({ verifier, resourceMetadataUrl, expectedResource }) from the SDK
```

The resource server must serve its protected-resource metadata
(`/.well-known/oauth-protected-resource/<path>`) listing the issuer, and answer 401 with
`WWW-Authenticate: Bearer resource_metadata="…"`; Mimir's `src/http/app.ts` is a working example.
