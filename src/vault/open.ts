import { resolve } from 'node:path';
import { loadVaultConfig } from './config.js';
import { GitSync } from './git.js';
import { Vault } from './vault.js';

/** Opens the vault named by MIMIR_VAULT_DIR (default: cwd) with git sync from MIMIR_GIT_REMOTE. */
export async function openVaultFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): Promise<{ vault: Vault; git: GitSync }> {
  const dir = resolve(env.MIMIR_VAULT_DIR || process.cwd());
  const tz = env.MIMIR_TZ || 'UTC';
  const cfg = await loadVaultConfig(dir);
  const interval = env.MIMIR_PUSH_INTERVAL_SEC ? Number(env.MIMIR_PUSH_INTERVAL_SEC) : 300;
  const holder: { vault?: Vault } = {};
  const git = new GitSync({
    dir,
    remote: env.MIMIR_GIT_REMOTE || undefined,
    pushIntervalSec: Number.isFinite(interval) ? interval : 300,
    tz,
    conflictSuffix: cfg.labels.conflictSuffix,
    log: async (line) => {
      const [op, path, summary] = line.split(' | ');
      await holder.vault?.recordEvent(op, path ?? '', summary ?? '');
    },
  });
  const vault = await Vault.open(dir, { git, tz });
  holder.vault = vault;
  git.start();
  return { vault, git };
}
