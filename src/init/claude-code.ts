import { existsSync } from 'node:fs';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { packageRoot } from '../package-root.js';

const START = '<!-- mimir:start -->';

export function mcpAddArgs(vaultDir: string): string[] {
  return [
    'mcp',
    'add',
    '--scope',
    'user',
    // The name goes before -e: --env is variadic and would swallow it.
    'mimir',
    '-e',
    `MIMIR_VAULT_DIR=${vaultDir}`,
    '--',
    'npx',
    '-y',
    'mimir-wiki',
    'serve',
    '--stdio',
  ];
}

export async function installSkill(home: string): Promise<string> {
  const dest = join(home, '.claude', 'skills', 'mimir');
  await mkdir(dirname(dest), { recursive: true });
  await cp(join(packageRoot(), 'skill', 'mimir'), dest, { recursive: true });
  return dest;
}

/** Appends the snippet once (marker-delimited). Returns false when it was already there. */
export async function appendClaudeMd(home: string): Promise<boolean> {
  const file = join(home, '.claude', 'CLAUDE.md');
  const current = existsSync(file) ? await readFile(file, 'utf8') : '';
  if (current.includes(START)) return false;
  const snippet = await readFile(join(packageRoot(), 'docs', 'claude-md-snippet.md'), 'utf8');
  await mkdir(dirname(file), { recursive: true });
  const sep =
    current === '' ? '' : current.endsWith('\n\n') ? '' : current.endsWith('\n') ? '\n' : '\n\n';
  await writeFile(file, `${current}${sep}${snippet}`);
  return true;
}

type HookGroup = { matcher?: string; hooks: { type: string; command: string }[] };

export function hookCommand(vaultDir: string): string {
  return `MIMIR_VAULT_DIR=${JSON.stringify(vaultDir)} npx -y mimir-wiki hook session-start`;
}

/** Adds one SessionStart hook; any earlier mimir hook is replaced, other hooks are kept. */
export async function addSessionStartHook(home: string, vaultDir: string): Promise<void> {
  const file = join(home, '.claude', 'settings.json');
  const settings = existsSync(file)
    ? (JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>)
    : {};
  const hooks = (settings.hooks ?? {}) as Record<string, HookGroup[]>;
  const groups = (hooks.SessionStart ?? [])
    .map((g) => ({
      ...g,
      hooks: g.hooks.filter((h) => !h.command.includes('mimir-wiki hook session-start')),
    }))
    .filter((g) => g.hooks.length > 0);
  groups.push({ hooks: [{ type: 'command', command: hookCommand(vaultDir) }] });
  settings.hooks = { ...hooks, SessionStart: groups };
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify(settings, null, 2)}\n`);
}
