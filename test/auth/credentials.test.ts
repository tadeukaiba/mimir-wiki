import { verify } from '@node-rs/argon2';
import { expect, test } from 'vitest';
import { hashPassword, newTotpSecret, totpUri } from '../../src/auth/credentials.js';

test('hashPassword output verifies with argon2', async () => {
  const h = await hashPassword('s3cret-pass');
  expect(h.startsWith('$argon2')).toBe(true);
  expect(await verify(h, 's3cret-pass')).toBe(true);
  expect(await verify(h, 'other')).toBe(false);
});

test('totp secret and uri', () => {
  const s = newTotpSecret();
  expect(s).toMatch(/^[A-Z2-7]{16,}$/);
  expect(totpUri(s, 'owner')).toContain(`secret=${s}`);
});
