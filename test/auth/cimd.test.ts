import { afterEach, expect, test, vi } from 'vitest';
import { createCimdResolver } from '../../src/auth/cimd.js';

const URL_ID = 'https://claude.ai/oauth/mcp-client.json';

afterEach(() => vi.unstubAllGlobals());

function stubFetch(body: unknown) {
  const fn = vi.fn(
    async () =>
      new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } }),
  );
  vi.stubGlobal('fetch', fn);
  return fn;
}

test('CIMD getClient fetches the URL and returns redirect_uris', async () => {
  const fn = stubFetch({
    client_id: URL_ID,
    client_name: 'Claude',
    redirect_uris: ['https://claude.ai/api/mcp/auth_callback'],
  });
  const resolve = createCimdResolver();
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
  expect(await createCimdResolver()(URL_ID)).toBeUndefined();
});

test('CIMD document larger than 64 KiB is rejected', async () => {
  stubFetch({
    client_id: URL_ID,
    redirect_uris: ['https://claude.ai/cb'],
    pad: 'x'.repeat(70 * 1024),
  });
  expect(await createCimdResolver()(URL_ID)).toBeUndefined();
});
