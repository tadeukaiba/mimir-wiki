# Self-hosting Mimir

## Environment variables

| Variable                    | Default                                  | Meaning                                                                      |
| --------------------------- | ---------------------------------------- | ---------------------------------------------------------------------------- |
| `MIMIR_VAULT_DIR`           | cwd (Docker: `/data/vault`)              | Vault folder                                                                 |
| `MIMIR_AUTH`                | `none`                                   | `none` (loopback only), `token`, `builtin`, `external`                       |
| `MIMIR_TOKEN`               | —                                        | Static bearer token (≥ 24 chars) for `token`                                 |
| `MIMIR_PUBLIC_URL`          | `http://localhost:<port>`                | Public origin; required for `builtin`/`external`                             |
| `MIMIR_BASE_PATH`           | `/vault`                                 | MCP endpoint path; resource URL = public URL + base path                     |
| `MIMIR_AUTH_ISSUER`         | —                                        | Authorization server origin for `external` (JWKS at `/jwks.json`)            |
| `MIMIR_HOST` / `MIMIR_PORT` | `127.0.0.1` / `8080` (Docker: `0.0.0.0`) | Listen address                                                               |
| `MIMIR_GIT_REMOTE`          | —                                        | Remote to push to (e.g. `git@github.com:you/vault.git`)                      |
| `MIMIR_PUSH_INTERVAL_SEC`   | `300`                                    | Batched push interval; a final push runs on SIGTERM                          |
| `MIMIR_RATE_LIMIT_PER_MIN`  | `120`                                    | Calls per minute per token (2× per IP before auth)                           |
| `MIMIR_TZ`                  | `UTC`                                    | Time zone of log lines and dates                                             |
| `MIMIR_TRUST_PROXY`         | off                                      | Express `trust proxy` value, e.g. `172.16.0.0/12` behind a Docker-host proxy |
| `MIMIR_LANG`                | `en`                                     | Template for a vault created on first boot without a remote                  |

`builtin` additionally needs `AUTH_PASSWORD_HASH`, `AUTH_TOTP_SECRET` and `AUTH_DATA_DIR`
(see [auth.md](auth.md)).

## Docker

The image runs `mimir-wiki serve` under `tini`. Its entrypoint:

1. With `MIMIR_GIT_REMOTE`: creates an ed25519 deploy key in `/data/ssh` on first boot and prints
   its public half in the log; clones the remote into the (empty) vault folder; all pushes use
   that key (`StrictHostKeyChecking=accept-new`).
2. Without a remote: creates a vault from the template if the folder has none.

Mount one volume at `/data`. Add the printed key to the vault repository as a deploy key **with
write access**.

## Behind a reverse proxy

- Terminate TLS at the proxy and forward the host unchanged.
- Route `/<base path>` **and** `/.well-known/oauth-protected-resource/<base path>` to Mimir.
- With `builtin`, also route `/authorize`, `/token`, `/register`, `/revoke`, `/login`,
  `/jwks.json` and `/.well-known/oauth-authorization-server` to Mimir.
- Publish the container port only where the proxy can reach it (e.g. `127.0.0.1:8080:8080` or a
  Docker gateway address), and set `MIMIR_TRUST_PROXY` to the proxy's address/subnet so login
  lockout and rate limits see real client IPs.

Traefik example (file provider), Mimir with an external auth server on the same host:

```yaml
http:
  routers:
    mimir:
      rule: 'Host(`mcp.example.com`) && (PathPrefix(`/vault`) || Path(`/.well-known/oauth-protected-resource/vault`))'
      priority: 100
      entryPoints: [websecure]
      tls: { certResolver: letsencrypt }
      service: mimir
    auth:
      rule: 'Host(`mcp.example.com`)'
      priority: 1
      entryPoints: [websecure]
      tls: { certResolver: letsencrypt }
      service: auth
  services:
    mimir:
      loadBalancer: { servers: [{ url: 'http://172.18.0.1:18080' }] }
    auth:
      loadBalancer: { servers: [{ url: 'http://172.18.0.1:18090' }] }
```

## Checks

```bash
curl -s https://mcp.example.com/health                     # {"ok":true}
curl -si -X POST https://mcp.example.com/vault | head -1   # 401, with WWW-Authenticate
curl -s https://mcp.example.com/.well-known/oauth-protected-resource/vault
```

## Backups

The vault is a git repository pushed to your remote; also back up the `/data` volume (it holds the
deploy key and, with `builtin`, the auth database and signing key).
