import { lstatSync, readdirSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { RuleViolation } from './errors.js';
import type { VaultConfig, VaultRoles } from './types.js';

const SEGMENT = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const FILE = /^[a-z0-9]+(-[a-z0-9]+)*\.md$/;
const DATED = /^\d{4}-\d{2}-\d{2}-[a-z0-9]+(-[a-z0-9]+)*\.md$/;

const FILE_ROLES = ['schema', 'index', 'log', 'inbox', 'tasks', 'approvedContext'] as const;
const FOLDER_ROLES = ['raw', 'wiki', 'notes', 'drafts', 'trash'] as const;

export type Role = keyof VaultRoles | 'other';

/** Canonical vault-relative path (forward slashes, no `.`/`..`), after the safety checks of resolveInVault. */
export function canonicalRel(root: string, rel: string): string {
  const abs = resolveInVault(root, rel);
  return relative(realpathSync(root), abs).split(sep).join('/');
}

/** Normalizes a vault-relative path to forward slashes without leading `./`. */
export function normalizeRel(rel: string): string {
  return rel.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+/g, '/').replace(/\/$/, '');
}

function outside(rel: string): RuleViolation {
  return new RuleViolation(
    'PATH_OUTSIDE_VAULT',
    `Path is outside the vault or not allowed: ${JSON.stringify(rel)}`,
  );
}

/**
 * Resolves a vault-relative path to an absolute one, refusing absolute paths, `..` escapes, the
 * `.git` directory, and symlinks that lead outside the vault (checked on the nearest existing
 * ancestor, so it also covers files about to be created).
 */
export function resolveInVault(root: string, rel: string): string {
  if (typeof rel !== 'string' || rel.trim() === '' || isAbsolute(rel) || /^[a-zA-Z]:/.test(rel)) {
    throw outside(rel);
  }
  const rootReal = realpathSync(root);
  const abs = resolve(rootReal, rel);
  const relToRoot = relative(rootReal, abs);
  if (relToRoot === '' || relToRoot.startsWith('..') || isAbsolute(relToRoot)) throw outside(rel);
  const parts = relToRoot.split(sep);
  // Case-insensitive file systems (macOS, Windows) also treat `.GIT` or `.git.` as `.git`.
  if (parts.some((s) => s.toLowerCase().replace(/[. ]+$/, '') === '.git')) throw outside(rel);
  // Walk every component with lstat: any symlink (dangling or not) is refused, so a write can
  // never follow a link out of the vault.
  let cur = rootReal;
  for (const part of parts) {
    cur = join(cur, part);
    let st;
    try {
      st = lstatSync(cur);
    } catch {
      break; // the rest does not exist yet
    }
    if (st.isSymbolicLink()) throw outside(rel);
    // On case-insensitive file systems `RAW/x.md` would open `raw/x.md` while escaping the
    // role checks: existing components must match the on-disk spelling exactly.
    if (!readdirSync(dirname(cur)).includes(part)) throw outside(rel);
  }
  return join(rootReal, relToRoot);
}

export function slugify(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

export function isDated(rel: string): boolean {
  const base = normalizeRel(rel).split('/').pop() ?? '';
  return DATED.test(base);
}

const under = (rel: string, folder: string) => rel === folder || rel.startsWith(`${folder}/`);

export function roleOf(rel: string, cfg: VaultConfig): Role {
  const p = normalizeRel(rel);
  for (const r of FILE_ROLES) if (p === cfg.roles[r]) return r;
  for (const r of FOLDER_ROLES) if (under(p, cfg.roles[r])) return r;
  return 'other';
}

function suggest(rel: string): string {
  const parts = normalizeRel(rel).split('/');
  const file = parts.pop() ?? '';
  const stem = file.replace(/\.[^.]*$/, '');
  return [...parts.map((p) => slugify(p) || 'x'), `${slugify(stem) || 'untitled'}.md`].join('/');
}

/** Refuses names that are not kebab-case ASCII `.md` files inside a known vault folder. */
export function validateName(rel: string, cfg: VaultConfig): void {
  const p = normalizeRel(rel);
  const parts = p.split('/');
  const file = parts[parts.length - 1];
  const dirs = parts.slice(0, -1);
  const hint = suggest(p);
  if (
    !FILE.test(file) ||
    !dirs.every((d) => SEGMENT.test(d) || d === cfg.roles.trash || /^_[a-z0-9-]+$/.test(d))
  ) {
    throw new RuleViolation(
      'BAD_NAME',
      `Invalid name ${JSON.stringify(p)}: use kebab-case ASCII without accents and the .md extension, e.g. ${hint}`,
      hint,
    );
  }
  const role = roleOf(p, cfg);
  if (role === 'other' || (dirs.length === 0 && !FILE_ROLES.some((r) => cfg.roles[r] === p))) {
    const folders = FOLDER_ROLES.map((r) => `${cfg.roles[r]}/`).join(', ');
    throw new RuleViolation(
      'BAD_NAME',
      `${JSON.stringify(p)} is not inside a known vault folder (${folders}) nor a vault file`,
      `${cfg.roles.wiki}/${hint.split('/').pop()}`,
    );
  }
}
