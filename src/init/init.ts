import { resolve } from 'node:path';
import { createVault } from '../vault/init.js';
import type { Lang } from '../vault/types.js';
import { addSessionStartHook, appendClaudeMd, installSkill, mcpAddArgs } from './claude-code.js';

export type InitOptions = {
  dir: string;
  lang: Lang;
  home: string;
  yes: boolean;
  confirm: (q: string) => Promise<boolean>;
  exec: (cmd: string, args: string[]) => Promise<void>;
};

export type InitSummary = {
  vault: string;
  mcpRegistered: boolean;
  skillInstalled: boolean;
  claudeMd: boolean;
  hook: boolean;
  notes: string[];
};

/**
 * Level-1 setup: creates the vault, then — each only after a yes (or --yes) — registers the stdio
 * MCP server in Claude Code, installs the skill, appends the CLAUDE.md snippet and adds the
 * SessionStart hook. Nothing outside the vault is touched without consent.
 */
export async function runInit(opts: InitOptions): Promise<InitSummary> {
  const vault = resolve(opts.dir);
  await createVault(vault, opts.lang);
  const ask = (q: string) => (opts.yes ? Promise.resolve(true) : opts.confirm(q));
  const summary: InitSummary = {
    vault,
    mcpRegistered: false,
    skillInstalled: false,
    claudeMd: false,
    hook: false,
    notes: [],
  };

  if (
    await ask(
      'Register the Mimir MCP server in Claude Code (user scope) and install the mimir skill?',
    )
  ) {
    const args = mcpAddArgs(vault);
    try {
      await opts.exec('claude', args);
      summary.mcpRegistered = true;
    } catch (err) {
      summary.notes.push(
        `Could not run "claude ${args.join(' ')}" (${String(err)}). Run it yourself once Claude Code is installed.`,
      );
    }
    await installSkill(opts.home);
    summary.skillInstalled = true;
  }
  if (await ask('Append the Mimir section to ~/.claude/CLAUDE.md?')) {
    await appendClaudeMd(opts.home);
    summary.claudeMd = true;
  }
  if (
    await ask(
      'Add a SessionStart hook that shows the vault index at the start of each Claude Code session?',
    )
  ) {
    await addSessionStartHook(opts.home, vault);
    summary.hook = true;
  }
  return summary;
}
