import { cp, mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { packageRoot } from '../package-root.js';
import { vaultGit } from './git-identity.js';
import type { Lang } from './types.js';

export type { Lang, VaultConfig, VaultLabels, VaultRoles } from './types.js';

const IGNORABLE = new Set(['.DS_Store']);

/** Creates a vault from the template for `lang` in `dir` (missing or empty), with one git commit. */
export async function createVault(dir: string, lang: Lang): Promise<void> {
  await mkdir(dir, { recursive: true });
  const existing = (await readdir(dir)).filter((n) => !IGNORABLE.has(n));
  if (existing.length > 0) throw new Error(`Directory is not empty: ${dir}`);
  await cp(join(packageRoot(), 'templates', lang), dir, { recursive: true });
  const git = vaultGit(dir);
  await git.init(['--initial-branch=main']);
  await git.add('.');
  await git.commit('init: vault');
}
