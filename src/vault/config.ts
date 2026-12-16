import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { VaultConfig } from './types.js';

export const CONFIG_FILE = 'mimir.config.json';

export async function loadVaultConfig(dir: string): Promise<VaultConfig> {
  let raw: string;
  try {
    raw = await readFile(join(dir, CONFIG_FILE), 'utf8');
  } catch {
    throw new Error(
      `No ${CONFIG_FILE} in ${dir}: not a Mimir vault (create one with "mimir-wiki init")`,
    );
  }
  const cfg = JSON.parse(raw) as VaultConfig;
  if (cfg.version !== 1 || !cfg.roles || !cfg.labels || !Array.isArray(cfg.requiredFrontmatter)) {
    throw new Error(`Invalid ${CONFIG_FILE} in ${dir}`);
  }
  return cfg;
}
