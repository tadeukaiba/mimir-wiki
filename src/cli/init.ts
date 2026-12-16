import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { sessionStartText } from '../init/hook.js';
import { runInit } from '../init/init.js';
import type { Lang } from '../vault/types.js';
import { promptLine } from './prompt.js';

function flag(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  if (i !== -1) return args[i + 1];
  const eq = args.find((a) => a.startsWith(`${name}=`));
  return eq?.slice(name.length + 1);
}

function defaultLang(): Lang {
  const env =
    process.env.LC_ALL || process.env.LANG || Intl.DateTimeFormat().resolvedOptions().locale;
  return /^pt/i.test(env ?? '') ? 'pt-BR' : 'en';
}

const exec = (cmd: string, args: string[]) =>
  new Promise<void>((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: 'inherit' });
    child.on('error', reject);
    child.on('close', (code) =>
      code === 0 ? resolve() : reject(new Error(`${cmd} exited with ${code}`)),
    );
  });

export async function init(args: string[]): Promise<void> {
  const lang = (flag(args, '--lang') ?? defaultLang()) as Lang;
  if (lang !== 'pt-BR' && lang !== 'en') throw new Error('--lang must be pt-BR or en');
  const positional = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--lang');
  const summary = await runInit({
    dir: positional[0] ?? '.',
    lang,
    home: homedir(),
    yes: args.includes('--yes') || args.includes('-y'),
    confirm: async (q) => /^(y|yes|s|sim)$/i.test(await promptLine(`${q} [y/N] `)),
    exec,
  });
  console.log(`\nVault created at ${summary.vault}`);
  console.log(`  MCP server registered in Claude Code: ${summary.mcpRegistered ? 'yes' : 'no'}`);
  console.log(`  Skill installed: ${summary.skillInstalled ? 'yes' : 'no'}`);
  console.log(`  CLAUDE.md section: ${summary.claudeMd ? 'yes' : 'no'}`);
  console.log(`  SessionStart hook: ${summary.hook ? 'yes' : 'no'}`);
  for (const n of summary.notes) console.log(`  note: ${n}`);
}

export async function hook(args: string[]): Promise<void> {
  if (args[0] !== 'session-start') throw new Error('Usage: mimir-wiki hook session-start');
  process.stdout.write(await sessionStartText(process.env.MIMIR_VAULT_DIR));
}
