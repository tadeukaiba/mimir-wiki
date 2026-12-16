import { statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { loadOrCreateSigningKey } from '../../src/auth/keys.js';
import { tempDir } from '../helpers.js';

test('loadOrCreateSigningKey returns the same kid across two calls on one dataDir', async () => {
  const dir = tempDir();
  const a = await loadOrCreateSigningKey(dir);
  const b = await loadOrCreateSigningKey(dir);
  expect(a.publicJwk.kid).toBeTruthy();
  expect(b.publicJwk.kid).toBe(a.publicJwk.kid);
  expect(a.publicJwk.alg).toBe('ES256');
  expect(a.publicJwk).not.toHaveProperty('d');
});

test('key file mode is 0600', async () => {
  const dir = tempDir();
  await loadOrCreateSigningKey(dir);
  expect(statSync(join(dir, 'signing-key.json')).mode & 0o777).toBe(0o600);
});
