import { lookup as dnsLookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import type { OAuthClientInformationFull } from '@modelcontextprotocol/sdk/shared/auth.js';

export type Lookup = (host: string) => Promise<{ address: string; family: number }[]>;

const defaultLookup: Lookup = (host) => dnsLookup(host, { all: true, verbatim: true });

const blocked = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 3],
] as const) {
  blocked.addSubnet(net, prefix, 'ipv4');
}
for (const [net, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['64:ff9b::', 96],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const) {
  blocked.addSubnet(net, prefix, 'ipv6');
}

/** Only public https hosts on the default port, by name (no IP literals), resolving to public IPs. */
async function isSafeTarget(url: URL, lookup: Lookup): Promise<boolean> {
  if (url.protocol !== 'https:' || url.port !== '' || url.username || url.password) return false;
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host) || !host.includes('.')) return false;
  const addrs = await lookup(host);
  if (addrs.length === 0) return false;
  return addrs.every((a) => !blocked.check(a.address, a.family === 6 ? 'ipv6' : 'ipv4'));
}

const TIMEOUT_MS = 5_000;
const MAX_BYTES = 64 * 1024;
const CACHE_MS = 60 * 60 * 1000;
const NEGATIVE_CACHE_MS = 5 * 60 * 1000;
const MAX_CACHE_ENTRIES = 200;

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
 * Only public hosts are fetched (SSRF guard); results are cached (1 h, failures 5 min).
 */
export function createCimdResolver(
  opts: { lookup?: Lookup } = {},
): (url: string) => Promise<OAuthClientInformationFull | undefined> {
  const lookup = opts.lookup ?? defaultLookup;
  const cache = new Map<string, { at: number; client?: OAuthClientInformationFull }>();
  const remember = (url: string, client?: OAuthClientInformationFull) => {
    if (cache.size >= MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value!);
    cache.set(url, { at: Date.now(), client });
    return client;
  };

  async function resolve(url: string): Promise<OAuthClientInformationFull | undefined> {
    try {
      if (!URL.canParse(url) || !(await isSafeTarget(new URL(url), lookup))) return undefined;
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
      return {
        client_id: url,
        redirect_uris: uris as string[],
        token_endpoint_auth_method: 'none',
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        ...(typeof doc.client_name === 'string' ? { client_name: doc.client_name } : {}),
      };
    } catch {
      return undefined;
    }
  }

  return async (url) => {
    const hit = cache.get(url);
    if (hit && Date.now() - hit.at < (hit.client ? CACHE_MS : NEGATIVE_CACHE_MS)) return hit.client;
    return remember(url, await resolve(url));
  };
}
