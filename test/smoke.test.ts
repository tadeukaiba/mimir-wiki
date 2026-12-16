import { expect, test } from 'vitest';

test('package entry loads', async () => {
  expect(await import('../src/index.js')).toBeDefined();
});
