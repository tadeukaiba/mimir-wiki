import { lookup } from 'node:dns/promises';
import { expect, test } from 'vitest';
import { defaultFetchPinned } from '../../src/auth/cimd.js';

// Network test: run with MIMIR_LIVE_TESTS=1. The unit tests stub the fetch, so only this one
// proves the pinned HTTPS request really connects.
test.runIf(process.env.MIMIR_LIVE_TESTS)(
  'pinned fetch retrieves a real https document',
  async () => {
    const url = new URL('https://registry.npmjs.org/express/latest');
    const [addr] = await lookup(url.hostname, { all: true });
    const text = await defaultFetchPinned(url, addr, 1024 * 1024);
    expect(text).toBeDefined();
    expect(JSON.parse(text!).name).toBe('express');
  },
);

test.runIf(process.env.MIMIR_LIVE_TESTS)(
  'resolves the real claude.ai client metadata document',
  async () => {
    const { createCimdResolver } = await import('../../src/auth/cimd.js');
    const id = 'https://claude.ai/oauth/mcp-oauth-client-metadata';
    const client = await createCimdResolver()(id);
    expect(client?.client_id).toBe(id);
    expect(client?.redirect_uris).toContain('https://claude.ai/api/mcp/auth_callback');
  },
);
