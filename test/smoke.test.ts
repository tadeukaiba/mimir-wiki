import { expect, test } from 'vitest';

test('package entry loads', async () => {
  expect(await import('../src/index.js')).toBeDefined();
});

test('VERSION matches package.json', async () => {
  const { VERSION } = await import('../src/version.js');
  const { readFile } = await import('node:fs/promises');
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  expect(VERSION).toBe(pkg.version);
});
