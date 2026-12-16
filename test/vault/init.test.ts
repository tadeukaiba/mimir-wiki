import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { simpleGit } from 'simple-git';
import { describe, expect, test } from 'vitest';
import { createVault, type VaultConfig } from '../../src/vault/init.js';
import { tempDir } from '../helpers.js';

describe('createVault', () => {
  test('createVault pt-BR creates every role path and mimir.config.json parses', async () => {
    const dir = tempDir();
    await createVault(dir, 'pt-BR');
    const cfg = JSON.parse(readFileSync(join(dir, 'mimir.config.json'), 'utf8')) as VaultConfig;
    expect(cfg.version).toBe(1);
    expect(cfg.lang).toBe('pt-BR');
    expect(cfg.roles.tasks).toBe('tarefas.md');
    expect(cfg.roles.trash).toBe('_lixeira');
    for (const p of Object.values(cfg.roles)) expect(existsSync(join(dir, p)), p).toBe(true);
    for (const sub of ['pessoas', 'projetos', 'conceitos', 'areas', 'recursos']) {
      expect(existsSync(join(dir, 'wiki', sub))).toBe(true);
    }
    expect(cfg.requiredFrontmatter).toEqual([
      'title',
      'type',
      'tags',
      'created',
      'updated',
      'aliases',
    ]);
  });

  test('createVault en uses English role names', async () => {
    const dir = tempDir();
    await createVault(dir, 'en');
    const cfg = JSON.parse(readFileSync(join(dir, 'mimir.config.json'), 'utf8')) as VaultConfig;
    expect(cfg.roles).toMatchObject({
      tasks: 'tasks.md',
      approvedContext: 'approved-context.md',
      notes: 'notes',
      drafts: 'ai/drafts',
      trash: '_trash',
    });
    for (const p of Object.values(cfg.roles)) expect(existsSync(join(dir, p)), p).toBe(true);
    expect(existsSync(join(dir, 'wiki', 'people'))).toBe(true);
  });

  test('createVault refuses a non-empty directory', async () => {
    const dir = tempDir();
    writeFileSync(join(dir, 'x.md'), 'hi');
    await expect(createVault(dir, 'pt-BR')).rejects.toThrow(/not empty/);
  });

  test('SCHEMA.md contains the agentSectionHeading', async () => {
    for (const lang of ['pt-BR', 'en'] as const) {
      const dir = tempDir();
      await createVault(dir, lang);
      const cfg = JSON.parse(readFileSync(join(dir, 'mimir.config.json'), 'utf8')) as VaultConfig;
      const schema = readFileSync(join(dir, 'SCHEMA.md'), 'utf8');
      expect(schema).toContain(`\n${cfg.agentSectionHeading}\n`);
      expect(schema).toContain(cfg.labels.historyHeading);
    }
  });

  test('git log has exactly one commit', async () => {
    const dir = tempDir();
    await createVault(dir, 'pt-BR');
    const log = await simpleGit(dir).log();
    expect(log.total).toBe(1);
    expect(log.latest?.message).toBe('init: vault');
    expect(log.latest?.author_name).toBe('mimir');
  });
});
