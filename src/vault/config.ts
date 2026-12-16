import { readFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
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
  for (const [role, rel] of Object.entries(cfg.roles)) {
    const parts = typeof rel === 'string' ? rel.split(/[\\/]/) : [];
    if (
      typeof rel !== 'string' ||
      rel === '' ||
      isAbsolute(rel) ||
      /^[a-zA-Z]:/.test(rel) ||
      parts.some((p) => p === '..' || p === '.' || p === '' || p.toLowerCase() === '.git')
    ) {
      throw new Error(
        `Invalid ${CONFIG_FILE} in ${dir}: roles.${role} must be a plain path inside the vault`,
      );
    }
  }
  return cfg;
}
