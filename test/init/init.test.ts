import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test, vi } from 'vitest';
import { sessionStartText } from '../../src/init/hook.js';
import { runInit } from '../../src/init/init.js';
import { tempDir } from '../helpers.js';

function setup(answer: boolean) {
  const home = tempDir('mimir-home-');
  const dir = join(tempDir('mimir-init-'), 'v');
  const exec = vi.fn(async (_cmd: string, _args: string[]) => {});
  const confirm = vi.fn(async (_q: string) => answer);
  return { home, dir, exec, confirm };
}

describe('runInit', () => {
  test('init creates the vault and calls claude mcp add with MIMIR_VAULT_DIR', async () => {
    const s = setup(true);
    const summary = await runInit({
      dir: s.dir,
      lang: 'pt-BR',
      home: s.home,
      yes: false,
      confirm: s.confirm,
      exec: s.exec,
    });
    expect(existsSync(join(s.dir, 'SCHEMA.md'))).toBe(true);
    expect(s.exec).toHaveBeenCalledWith('claude', [
      'mcp',
      'add',
      '--scope',
      'user',
      'mimir',
      '-e',
      `MIMIR_VAULT_DIR=${s.dir}`,
      '--',
      'npx',
      '-y',
      'mimir-wiki',
      'serve',
      '--stdio',
    ]);
    expect(summary.mcpRegistered).toBe(true);
  });

  test('skill is copied', async () => {
    const s = setup(true);
    await runInit({
      dir: s.dir,
      lang: 'en',
      home: s.home,
      yes: false,
      confirm: s.confirm,
      exec: s.exec,
    });
    const skill = readFileSync(join(s.home, '.claude', 'skills', 'mimir', 'SKILL.md'), 'utf8');
    expect(skill).toMatch(/^---\nname: mimir\n/);
  });

  test('declining confirm leaves CLAUDE.md and settings.json untouched', async () => {
    const s = setup(false);
    mkdirSync(join(s.home, '.claude'), { recursive: true });
    writeFileSync(join(s.home, '.claude', 'CLAUDE.md'), '# mine\n');
    writeFileSync(join(s.home, '.claude', 'settings.json'), '{"theme":"dark"}\n');
    const summary = await runInit({
      dir: s.dir,
      lang: 'pt-BR',
      home: s.home,
      yes: false,
      confirm: s.confirm,
      exec: s.exec,
    });
    expect(readFileSync(join(s.home, '.claude', 'CLAUDE.md'), 'utf8')).toBe('# mine\n');
    expect(readFileSync(join(s.home, '.claude', 'settings.json'), 'utf8')).toBe(
      '{"theme":"dark"}\n',
    );
    expect(existsSync(join(s.home, '.claude', 'skills'))).toBe(false);
    expect(s.exec).not.toHaveBeenCalled();
    expect(existsSync(join(s.dir, 'SCHEMA.md'))).toBe(true);
    expect(summary).toMatchObject({
      mcpRegistered: false,
      skillInstalled: false,
      claudeMd: false,
      hook: false,
    });
  });

  test('accepting adds exactly one SessionStart hook and is idempotent on a second run', async () => {
    const s = setup(true);
    mkdirSync(join(s.home, '.claude'), { recursive: true });
    writeFileSync(
      join(s.home, '.claude', 'settings.json'),
      '{"theme":"dark","hooks":{"SessionStart":[{"hooks":[{"type":"command","command":"echo hi"}]}]}}',
    );
    await runInit({
      dir: s.dir,
      lang: 'pt-BR',
      home: s.home,
      yes: false,
      confirm: s.confirm,
      exec: s.exec,
    });
    const dir2 = join(tempDir('mimir-init-'), 'v');
    await runInit({
      dir: dir2,
      lang: 'pt-BR',
      home: s.home,
      yes: true,
      confirm: s.confirm,
      exec: s.exec,
    });
    const settings = JSON.parse(readFileSync(join(s.home, '.claude', 'settings.json'), 'utf8'));
    expect(settings.theme).toBe('dark');
    const commands = settings.hooks.SessionStart.flatMap((g: { hooks: { command: string }[] }) =>
      g.hooks.map((h) => h.command),
    );
    expect(
      commands.filter((c: string) => c.includes('mimir-wiki hook session-start')),
    ).toHaveLength(1);
    expect(commands).toContain('echo hi');
    const claudeMd = readFileSync(join(s.home, '.claude', 'CLAUDE.md'), 'utf8');
    expect(claudeMd.match(/<!-- mimir:start -->/g)).toHaveLength(1);
  });

  test('--yes skips the questions', async () => {
    const s = setup(false);
    const summary = await runInit({
      dir: s.dir,
      lang: 'en',
      home: s.home,
      yes: true,
      confirm: s.confirm,
      exec: s.exec,
    });
    expect(s.confirm).not.toHaveBeenCalled();
    expect(summary).toMatchObject({
      mcpRegistered: true,
      skillInstalled: true,
      claudeMd: true,
      hook: true,
    });
  });

  test('a failing claude CLI is reported, not fatal', async () => {
    const s = setup(true);
    s.exec.mockRejectedValueOnce(new Error('spawn claude ENOENT'));
    const summary = await runInit({
      dir: s.dir,
      lang: 'en',
      home: s.home,
      yes: true,
      confirm: s.confirm,
      exec: s.exec,
    });
    expect(summary.mcpRegistered).toBe(false);
    expect(summary.notes.join('\n')).toContain('claude mcp add');
  });
});

describe('hook session-start', () => {
  test('hook session-start prints the index header line', async () => {
    const s = setup(true);
    await runInit({
      dir: s.dir,
      lang: 'pt-BR',
      home: s.home,
      yes: false,
      confirm: async () => false,
      exec: s.exec,
    });
    const out = await sessionStartText(s.dir);
    expect(out.split('\n')[0]).toBe(
      'Mimir memory vault index (consult with read_index/search before answering about the user):',
    );
    expect(out).toContain('# Índice');
  });

  test('missing vault prints nothing', async () => {
    expect(await sessionStartText(join(tempDir(), 'nope'))).toBe('');
    expect(await sessionStartText(undefined)).toBe('');
  });
});

test('a vault config pointing outside the vault is rejected and the hook prints nothing', async () => {
  const s = setup(true);
  await runInit({
    dir: s.dir,
    lang: 'en',
    home: s.home,
    yes: false,
    confirm: async () => false,
    exec: s.exec,
  });
  const cfgPath = join(s.dir, 'mimir.config.json');
  const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
  writeFileSync(join(s.home, 'secret.txt'), 'TOP SECRET');
  cfg.roles.index = `../../${s.home.split('/').pop()}/secret.txt`;
  writeFileSync(cfgPath, JSON.stringify(cfg));
  expect(await sessionStartText(s.dir)).toBe('');
  const { loadVaultConfig } = await import('../../src/vault/config.js');
  await expect(loadVaultConfig(s.dir)).rejects.toThrow(/roles\.index/);
});
