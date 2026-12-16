import { readFile } from 'node:fs/promises';
import { loadVaultConfig } from '../vault/config.js';
import { resolveInVault } from '../vault/paths.js';

export const HOOK_HEADER =
  'Mimir memory vault index (consult with read_index/search before answering about the user):';
const MAX_LINES = 60;

/** Text a Claude Code SessionStart hook injects: the top of index.md. Empty when there is no vault. */
export async function sessionStartText(vaultDir: string | undefined): Promise<string> {
  if (!vaultDir) return '';
  try {
    const cfg = await loadVaultConfig(vaultDir);
    const index = await readFile(resolveInVault(vaultDir, cfg.roles.index), 'utf8');
    return `${HOOK_HEADER}\n${index.split(/\r?\n/).slice(0, MAX_LINES).join('\n')}\n`;
  } catch {
    return '';
  }
}
