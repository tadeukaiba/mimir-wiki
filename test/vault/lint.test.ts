import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';
import { createVault } from '../../src/vault/init.js';
import type { LintReport } from '../../src/vault/lint.js';
import { Vault } from '../../src/vault/vault.js';
import { tempDir } from '../helpers.js';
import { WIKI_PAGE } from './fixtures.js';

let report: LintReport;

const page = (title: string, body: string, aliases = '[]') =>
  WIKI_PAGE.replace('title: Conexo', `title: ${title}`)
    .replace('aliases: [conexo-alpha]', `aliases: ${aliases}`)
    .replace('Em produção.', body);

beforeAll(async () => {
  const dir = tempDir('mimir-lint-');
  await createVault(dir, 'pt-BR');
  const vault = await Vault.open(dir, { now: () => new Date('2026-12-16T12:00:00Z') });
  await vault.write(
    'wiki/projetos/conexo.md',
    page('Conexo', 'Ver [[nao-existe]] e [[ana]].', '[conexo-alpha]'),
    's',
  );
  await vault.write(
    'wiki/pessoas/ana.md',
    page(
      'Ana',
      'Trabalha no [[conexo-alpha]]. R$ 1.500 de saldo.\nR$ 2.000 em 2026-12-16.\nNasceu em 1990.\nCNPJ 33.595.906/0001-55, CPF 123.456.789-09.',
    ),
    's',
  );
  await vault.write('wiki/conceitos/solta.md', page('Solta', 'Ninguém me liga.'), 's');
  await vault.edit('index.md', '## Projetos\n', '## Projetos\n\n- [[conexo]] — projeto\n', 's');
  await vault.updateTask({ action: 'create', text: 'vencida', due: '2026-12-01' });
  await vault.updateTask({ action: 'create', text: 'abandonada', due: '2026-12-01' });
  await vault.updateTask({ action: 'cancel', match: 'abandonada', reason: 'não vale mais' });
  await vault.updateTask({ action: 'create', text: 'futura', due: '2026-12-30' });
  writeFileSync(join(dir, 'wiki', 'pessoas', 'Sem Nome.md'), 'x');
  report = await vault.lint();
});

test('[[nao-existe]] is a broken link', () => {
  expect(report.brokenLinks).toEqual([{ path: 'wiki/projetos/conexo.md', target: 'nao-existe' }]);
});

test('[[conexo-alpha]] resolves via aliases', () => {
  expect(report.brokenLinks.find((b) => b.target === 'conexo-alpha')).toBeUndefined();
});

test('page not linked anywhere is an orphan', () => {
  expect(report.orphans).toContain('wiki/conceitos/solta.md');
  expect(report.orphans).not.toContain('wiki/pessoas/ana.md');
  expect(report.orphans).not.toContain('wiki/projetos/conexo.md');
});

test('wiki page absent from index.md is reported', () => {
  expect(report.missingFromIndex).toEqual(
    expect.arrayContaining(['wiki/pessoas/ana.md', 'wiki/conceitos/solta.md']),
  );
  expect(report.missingFromIndex).not.toContain('wiki/projetos/conexo.md');
});

test('"R$ 1.500 de saldo" without a date is reported, with 2026-12-16 it is not', () => {
  const texts = report.undatedNumbers.map((u) => u.text);
  expect(texts.some((t) => t.includes('R$ 1.500'))).toBe(true);
  expect(texts.some((t) => t.includes('R$ 2.000'))).toBe(false);
  expect(texts.some((t) => t.includes('1990'))).toBe(false);
});

test('document identifiers such as CNPJ and CPF are not undated numbers', () => {
  const texts = report.undatedNumbers.map((u) => u.text);
  expect(texts.some((t) => t.includes('CNPJ'))).toBe(false);
});

test('overdue task is reported', () => {
  expect(report.staleTasks).toEqual([
    expect.objectContaining({ text: 'vencida', reason: 'overdue' }),
  ]);
});

test('fixed vault files such as SCHEMA.md are not reported as bad names', () => {
  expect(report.badNames).not.toContain('SCHEMA.md');
});

test('bad names and missing frontmatter are reported', () => {
  expect(report.badNames).toContain('wiki/pessoas/Sem Nome.md');
  expect(report.missingFrontmatter).toContainEqual({
    path: 'wiki/pessoas/Sem Nome.md',
    keys: ['title', 'type', 'tags', 'created', 'updated', 'aliases'],
  });
});
