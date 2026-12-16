import { expect, test, vi } from 'vitest';
import { createCimdResolver, type FetchPinned, type Lookup } from '../../src/auth/cimd.js';

const URL_ID = 'https://claude.ai/oauth/mcp-client.json';
const publicDns: Lookup = async () => [{ address: '160.79.104.10', family: 4 }];

let fetchPinned: ReturnType<typeof vi.fn<FetchPinned>>;

function stubFetch(body: unknown) {
  fetchPinned = vi.fn<FetchPinned>(async (_url, _addr, max) => {
    const text = JSON.stringify(body);
    return text.length > max ? undefined : text;
  });
  return fetchPinned;
}

const resolver = (lookup: Lookup) => createCimdResolver({ lookup, fetchPinned });

test('CIMD getClient fetches the URL and returns redirect_uris', async () => {
  const fn = stubFetch({
    client_id: URL_ID,
    client_name: 'Claude',
    redirect_uris: ['https://claude.ai/api/mcp/auth_callback'],
  });
  const resolve = resolver(publicDns);
  const client = await resolve(URL_ID);
  expect(client?.redirect_uris).toEqual(['https://claude.ai/api/mcp/auth_callback']);
  expect(client?.client_id).toBe(URL_ID);
  await resolve(URL_ID);
  expect(fn).toHaveBeenCalledTimes(1); // cached
});

test('CIMD document whose client_id differs from URL is rejected', async () => {
  stubFetch({
    client_id: 'https://evil.example/x.json',
    redirect_uris: ['https://evil.example/cb'],
  });
  expect(await resolver(publicDns)(URL_ID)).toBeUndefined();
});

test('CIMD document larger than 64 KiB is rejected', async () => {
  stubFetch({
    client_id: URL_ID,
    redirect_uris: ['https://claude.ai/cb'],
    pad: 'x'.repeat(70 * 1024),
  });
  expect(await resolver(publicDns)(URL_ID)).toBeUndefined();
});

const dns =
  (address: string, family = 4): Lookup =>
  async () => [{ address, family }];

test.each([
  ['https://127.0.0.1/c.json', publicDns],
  ['https://localhost/c.json', publicDns],
  ['https://example.com:8443/c.json', publicDns],
  ['https://internal.example/c.json', dns('10.0.0.5')],
  ['https://v6.example/c.json', dns('::1', 6)],
  ['https://meta.example/c.json', dns('169.254.169.254')],
  ['https://mapped.example/c.json', dns('::ffff:10.0.0.1', 6)],
  ['https://ula.example/c.json', dns('fd00::1', 6)],
  ['https://sixtofour.example/c.json', dns('2002:a00:1::1', 6)],
])('CIMD refuses non-public target %s without fetching', async (url, lookup) => {
  const fn = stubFetch({ client_id: url, redirect_uris: ['https://x.example/cb'] });
  expect(await resolver(lookup)(url)).toBeUndefined();
  expect(fn).not.toHaveBeenCalled();
});

test('CIMD pins the validated address for the fetch', async () => {
  stubFetch({ client_id: URL_ID, redirect_uris: ['https://claude.ai/cb'] });
  await resolver(publicDns)(URL_ID);
  expect(fetchPinned.mock.calls[0][1]).toEqual({ address: '160.79.104.10', family: 4 });
});

test('CIMD accepts a global IPv6 address', async () => {
  stubFetch({ client_id: URL_ID, redirect_uris: ['https://claude.ai/cb'] });
  expect(await resolver(dns('2607:6bc0::10', 6))(URL_ID)).toBeDefined();
});

test('concurrent lookups of one URL share a single fetch', async () => {
  const fn = stubFetch({ client_id: URL_ID, redirect_uris: ['https://claude.ai/cb'] });
  const r = resolver(publicDns);
  await Promise.all([r(URL_ID), r(URL_ID), r(URL_ID)]);
  expect(fn).toHaveBeenCalledTimes(1);
});
