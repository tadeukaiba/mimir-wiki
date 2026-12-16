import { mkdirSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, test } from 'vitest';
import { loadVaultConfig } from '../../src/vault/config.js';
import { RuleViolation } from '../../src/vault/errors.js';
import { createVault } from '../../src/vault/init.js';
import { isDated, resolveInVault, roleOf, slugify, validateName } from '../../src/vault/paths.js';
import type { VaultConfig } from '../../src/vault/types.js';
import { tempDir } from '../helpers.js';

let root: string;
let cfg: VaultConfig;

beforeAll(async () => {
  root = tempDir();
  await createVault(root, 'pt-BR');
  cfg = await loadVaultConfig(root);
  mkdirSync(join(root, 'wiki', 'links'));
  symlinkSync('/tmp', join(root, 'wiki', 'links', 'fora'));
  symlinkSync('/tmp/mimir-nao-existe.md', join(root, 'wiki', 'links', 'pendente.md'));
  symlinkSync(join(root, 'index.md'), join(root, 'wiki', 'links', 'dentro.md'));
  writeFileSync(join(realpathSync(root), 'wiki', 'projetos', 'conexo.md'), 'x');
});

function violation(fn: () => unknown): RuleViolation {
  try {
    fn();
  } catch (e) {
    if (e instanceof RuleViolation) return e;
    throw e;
  }
  throw new Error('expected a RuleViolation');
}

describe('resolveInVault (Review Focus 1)', () => {
  test.each([
    '../x.md',
    '/etc/passwd',
    'wiki/../../x.md',
    'wiki/links/fora/x.md',
    'wiki/links/pendente.md',
    'wiki/links/dentro.md',
    '.GIT/config',
    '.git./config',
    'wiki/links/fora',
    '.git/config',
    'wiki/../.git/HEAD',
    '',
  ])('%s throws PATH_OUTSIDE_VAULT', (p) => {
    expect(violation(() => resolveInVault(root, p)).code).toBe('PATH_OUTSIDE_VAULT');
  });

  test('a normal path resolves inside the vault', () => {
    expect(resolveInVault(root, 'wiki/projetos/conexo.md')).toBe(
      join(realpathSync(root), 'wiki', 'projetos', 'conexo.md'),
    );
    expect(resolveInVault(root, 'wiki/projetos/novo.md')).toBe(
      join(realpathSync(root), 'wiki', 'projetos', 'novo.md'),
    );
  });
});

describe('validateName (Review Focus 2)', () => {
  test('wiki/pessoas/João Ávila.md throws BAD_NAME with hint wiki/pessoas/joao-avila.md', () => {
    const v = violation(() => validateName('wiki/pessoas/João Ávila.md', cfg));
    expect(v.code).toBe('BAD_NAME');
    expect(v.hint).toBe('wiki/pessoas/joao-avila.md');
    expect(v.message).toContain('wiki/pessoas/joao-avila.md');
  });

  test('wiki/x.txt throws BAD_NAME', () => {
    const v = violation(() => validateName('wiki/x.txt', cfg));
    expect(v.code).toBe('BAD_NAME');
    expect(v.hint).toBe('wiki/x.md');
  });

  test.each([
    'wiki/projetos/conexo.md',
    'notas/2026-12-16-reuniao.md',
    'raw/2026-12-16-gbrain.md',
    'tarefas.md',
    'inbox.md',
    'ai/rascunhos/ideia.md',
    '_lixeira/velho.md',
  ])('%s is valid', (p) => {
    expect(() => validateName(p, cfg)).not.toThrow();
  });

  test.each(['solto.md', 'outra-pasta/x.md', 'wiki/Projetos/x.md', 'wiki/projetos/x_y.md'])(
    '%s is refused',
    (p) => {
      expect(violation(() => validateName(p, cfg)).code).toBe('BAD_NAME');
    },
  );
});

test('isDated', () => {
  expect(isDated('notas/2026-12-16-reuniao.md')).toBe(true);
  expect(isDated('wiki/projetos/conexo.md')).toBe(false);
  expect(isDated('notas/2026-12-16.md')).toBe(false);
});

test('roleOf', () => {
  expect(roleOf('tarefas.md', cfg)).toBe('tasks');
  expect(roleOf('raw/2026-12-16-x.md', cfg)).toBe('raw');
  expect(roleOf('ai/rascunhos/x.md', cfg)).toBe('drafts');
  expect(roleOf('wiki/pessoas/x.md', cfg)).toBe('wiki');
  expect(roleOf('_lixeira/x.md', cfg)).toBe('trash');
  expect(roleOf('contexto-aprovado.md', cfg)).toBe('approvedContext');
  expect(roleOf('rawx/y.md', cfg)).toBe('other');
});

test('slugify', () => {
  expect(slugify('  João  Ávila -- Ç! ')).toBe('joao-avila-c');
});

test('loadVaultConfig fails clearly without a config', async () => {
  await expect(loadVaultConfig(tempDir())).rejects.toThrow(/mimir.config.json/);
});
