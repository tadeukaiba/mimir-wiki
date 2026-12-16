import { lookup as dnsLookup } from 'node:dns/promises';
import { request } from 'node:https';
import { BlockList, isIP } from 'node:net';
import type { OAuthClientInformationFull } from '@modelcontextprotocol/sdk/shared/auth.js';

export type Lookup = (host: string) => Promise<{ address: string; family: number }[]>;
/** Fetches `url` connecting only to `address`; resolves with the body, or undefined when over `maxBytes`/not 200. */
export type FetchPinned = (
  url: URL,
  address: { address: string; family: number },
  maxBytes: number,
) => Promise<string | undefined>;

const TIMEOUT_MS = 5_000;
const MAX_BYTES = 64 * 1024;
const CACHE_MS = 60 * 60 * 1000;
const NEGATIVE_CACHE_MS = 5 * 60 * 1000;
const MAX_CACHE_ENTRIES = 200;

const defaultLookup: Lookup = (host) => dnsLookup(host, { all: true, verbatim: true });

const blocked4 = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3],
] as const) {
  blocked4.addSubnet(net, prefix, 'ipv4');
}
const global6 = new BlockList();
global6.addSubnet('2000::', 3, 'ipv6');
const blocked6 = new BlockList();
for (const [net, prefix] of [
  ['2001::', 32], // Teredo
  ['2001:db8::', 32], // documentation
  ['2002::', 16], // 6to4
  ['64:ff9b::', 96],
  ['64:ff9b:1::', 48],
] as const) {
  blocked6.addSubnet(net, prefix, 'ipv6');
}

/** IPv4-mapped/compatible IPv6 addresses are judged as the IPv4 address they carry. */
function isPublicAddress(address: string): boolean {
  const mapped = /^::(ffff:)?(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (isIP(address) === 4 || mapped) return !blocked4.check(mapped ? mapped[2] : address, 'ipv4');
  if (isIP(address) !== 6) return false;
  return global6.check(address, 'ipv6') && !blocked6.check(address, 'ipv6');
}

/** Only https on the default port, by host name (no IP literals); returns a public address to pin. */
async function safeAddress(
  url: URL,
  lookup: Lookup,
): Promise<{ address: string; family: number } | undefined> {
  if (url.protocol !== 'https:' || url.port !== '' || url.username || url.password)
    return undefined;
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host) || !host.includes('.')) return undefined;
  const addrs = await lookup(host);
  if (addrs.length === 0 || !addrs.every((a) => isPublicAddress(a.address))) return undefined;
  return addrs[0];
}

/** HTTPS GET that connects to the already-validated address (no second DNS lookup: no rebinding). */
export const defaultFetchPinned: FetchPinned = (url, address, maxBytes) =>
  new Promise((resolve) => {
    const req = request(
      url,
      {
        method: 'GET',
        headers: { accept: 'application/json' },
        timeout: TIMEOUT_MS,
        // Node ≥ 20 asks for every address (`all: true`, happy eyeballs); answer in the shape asked.
        lookup: ((_host: string, opts: { all?: boolean }, cb: (...args: unknown[]) => void) =>
          opts?.all
            ? cb(null, [{ address: address.address, family: address.family }])
            : cb(null, address.address, address.family)) as never,
      },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          resolve(undefined);
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (c: Buffer) => {
          size += c.length;
          if (size > maxBytes) {
            req.destroy();
            resolve(undefined);
            return;
          }
          chunks.push(c);
        });
        res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
        res.on('error', () => resolve(undefined));
      },
    );
    // Total deadline (the socket `timeout` only covers idle time).
    const deadline = setTimeout(() => {
      req.destroy();
      resolve(undefined);
    }, TIMEOUT_MS);
    deadline.unref();
    req.on('close', () => clearTimeout(deadline));
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(undefined));
    req.end();
  });

export function isCimdClientId(id: string): boolean {
  return id.startsWith('https://');
}

/**
 * Resolves a Client ID Metadata Document: the client_id is an https URL whose JSON document
 * describes the client. Returns undefined when the document cannot be fetched or is invalid.
 * Only public hosts are fetched (SSRF guard); results are cached (1 h, failures 5 min).
 */
export function createCimdResolver(
  opts: { lookup?: Lookup; fetchPinned?: FetchPinned } = {},
): (url: string) => Promise<OAuthClientInformationFull | undefined> {
  const lookup = opts.lookup ?? defaultLookup;
  const fetchPinned = opts.fetchPinned ?? defaultFetchPinned;
  const cache = new Map<string, { at: number; client?: OAuthClientInformationFull }>();
  const remember = (url: string, client?: OAuthClientInformationFull) => {
    if (cache.size >= MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value!);
    cache.set(url, { at: Date.now(), client });
    return client;
  };

  async function resolve(url: string): Promise<OAuthClientInformationFull | undefined> {
    try {
      if (!URL.canParse(url)) return undefined;
      const target = new URL(url);
      const address = await safeAddress(target, lookup);
      if (!address) return undefined;
      const text = await fetchPinned(target, address, MAX_BYTES);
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

  const inflight = new Map<string, Promise<OAuthClientInformationFull | undefined>>();
  return async (url) => {
    const hit = cache.get(url);
    if (hit && Date.now() - hit.at < (hit.client ? CACHE_MS : NEGATIVE_CACHE_MS)) return hit.client;
    let pending = inflight.get(url);
    if (!pending) {
      pending = resolve(url)
        .then((client) => remember(url, client))
        .finally(() => inflight.delete(url));
      inflight.set(url, pending);
    }
    return pending;
  };
}
