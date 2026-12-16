import type { OAuthClientInformationFull } from '@modelcontextprotocol/sdk/shared/auth.js';

const TIMEOUT_MS = 5_000;
const MAX_BYTES = 64 * 1024;
const CACHE_MS = 60 * 60 * 1000;

export function isCimdClientId(id: string): boolean {
  return id.startsWith('https://');
}

async function readLimited(res: Response): Promise<string | undefined> {
  if (!res.body) return undefined;
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel();
      return undefined;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/**
 * Resolves a Client ID Metadata Document: the client_id is an https URL whose JSON document
 * describes the client. Returns undefined when the document cannot be fetched or is invalid.
 */
export function createCimdResolver(): (
  url: string,
) => Promise<OAuthClientInformationFull | undefined> {
  const cache = new Map<string, { at: number; client: OAuthClientInformationFull }>();
  return async (url) => {
    const hit = cache.get(url);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.client;
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { accept: 'application/json' },
        redirect: 'error',
      });
      if (!res.ok) return undefined;
      const text = await readLimited(res);
      if (text === undefined) return undefined;
      const doc = JSON.parse(text) as Record<string, unknown>;
      if (doc.client_id !== url) return undefined;
      const uris = doc.redirect_uris;
      if (
        !Array.isArray(uris) ||
        uris.length === 0 ||
        !uris.every((u) => typeof u === 'string' && URL.canParse(u))
      ) {
        return undefined;
      }
      const client: OAuthClientInformationFull = {
        client_id: url,
        redirect_uris: uris as string[],
        token_endpoint_auth_method: 'none',
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        ...(typeof doc.client_name === 'string' ? { client_name: doc.client_name } : {}),
      };
      cache.set(url, { at: Date.now(), client });
      return client;
    } catch {
      return undefined;
    }
  };
}
