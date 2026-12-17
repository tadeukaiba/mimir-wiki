import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { simpleGit } from 'simple-git';
import { clockParts } from './clock.js';
import { RuleViolation } from './errors.js';
import { normalizeEol, parseNote } from './markdown.js';
import { roleOf, validateName } from './paths.js';
import { parseTasks } from './tasks.js';
import type { VaultConfig } from './types.js';

export type LintReport = {
  brokenLinks: { path: string; target: string }[];
  orphans: string[];
  missingFromIndex: string[];
  undatedNumbers: { path: string; line: number; text: string }[];
  staleTasks: { line: number; text: string; reason: 'overdue' | 'idle>14d' }[];
  badNames: string[];
  missingFrontmatter: { path: string; keys: string[] }[];
};

const LINK = /\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g;
const MONEY_OR_PERCENT = /(R\$|US\$|€|£|\$)\s?\d|\d(?:[.,]\d+)?\s?%/;
const BIG_NUMBER = /\b\d{1,3}(?:[.,]\d{3})+(?:[.,]\d+)?\b|\b\d{4,}\b/g;
const ISO_DATE = /\d{4}-\d{2}-\d{2}/;
const IDLE_DAYS = 14;

async function listMarkdown(root: string, cfg: VaultConfig, rel = ''): Promise<string[]> {
  const out: string[] = [];
  for (const e of await readdir(join(root, rel), { withFileTypes: true })) {
    const p = rel ? `${rel}/${e.name}` : e.name;
    if (e.name === '.git' || p === cfg.roles.trash) continue;
    if (e.isDirectory()) out.push(...(await listMarkdown(root, cfg, p)));
    else if (e.isFile() && e.name.endsWith('.md')) out.push(p);
  }
  return out;
}

/** Text without fenced code blocks and inline code spans (examples there are not links). */
const withoutCode = (text: string) => text.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');

const stem = (p: string) => (p.split('/').pop() ?? p).replace(/\.md$/, '').toLowerCase();

/** Brazilian document numbers (CNPJ, CPF) are identifiers, not quantities that need a date. */
const DOCUMENT_ID = /\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b|\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g;

function isUndatedNumber(raw: string): boolean {
  const line = raw.replace(DOCUMENT_ID, '');
  if (ISO_DATE.test(line)) return false;
  if (MONEY_OR_PERCENT.test(line)) return true;
  for (const m of line.matchAll(BIG_NUMBER)) {
    const n = Number(m[0].replace(/[.,]/g, ''));
    const isYear = /^\d{4}$/.test(m[0]) && n >= 1900 && n <= 2100;
    if (n >= 1000 && !isYear) return true;
  }
  return false;
}

/** Mechanical checks only; never edits anything. */
export async function lint(
  root: string,
  cfg: VaultConfig,
  now: Date,
  tz = 'UTC',
): Promise<LintReport> {
  const today = clockParts(now, tz).date;
  const files = await listMarkdown(root, cfg);
  const texts = new Map<string, string>();
  for (const f of files) texts.set(f, normalizeEol(await readFile(join(root, f), 'utf8')));
  const wiki = files.filter((f) => roleOf(f, cfg) === 'wiki');

  // Name → page, by file stem and by aliases.
  const byName = new Map<string, string>();
  for (const f of files) byName.set(stem(f), f);
  for (const f of wiki) {
    const aliases = parseNote(texts.get(f)!).data.aliases;
    for (const a of Array.isArray(aliases) ? aliases : []) byName.set(String(a).toLowerCase(), f);
  }

  const report: LintReport = {
    brokenLinks: [],
    orphans: [],
    missingFromIndex: [],
    undatedNumbers: [],
    staleTasks: [],
    badNames: [],
    missingFrontmatter: [],
  };
  const linkedFrom = new Map<string, Set<string>>();
  for (const f of files) {
    if (roleOf(f, cfg) === 'log' || roleOf(f, cfg) === 'schema') continue;
    for (const m of withoutCode(texts.get(f)!).matchAll(LINK)) {
      const target = m[1].trim();
      const page = byName.get(target.toLowerCase()) ?? byName.get(stem(target));
      if (!page) report.brokenLinks.push({ path: f, target });
      else if (page !== f)
        (linkedFrom.get(page) ?? linkedFrom.set(page, new Set()).get(page)!).add(f);
    }
  }

  for (const f of wiki) {
    const from = linkedFrom.get(f);
    if (!from || from.size === 0) report.orphans.push(f);
    if (!from?.has(cfg.roles.index)) report.missingFromIndex.push(f);
    const note = parseNote(texts.get(f)!);
    const missing = note.malformed
      ? [...cfg.requiredFrontmatter]
      : cfg.requiredFrontmatter.filter((k) => !(k in note.data));
    if (missing.length) report.missingFrontmatter.push({ path: f, keys: missing });
    const all = texts.get(f)!.split('\n');
    const bodyStart = all.length - note.body.split('\n').length;
    all.forEach((line, i) => {
      if (i >= bodyStart && isUndatedNumber(line))
        report.undatedNumbers.push({ path: f, line: i + 1, text: line.trim() });
    });
  }

  for (const f of files) {
    if (roleOf(f, cfg) === 'schema') continue; // fixed vault file named by the config (SCHEMA.md)
    try {
      validateName(f, cfg);
    } catch (e) {
      if (e instanceof RuleViolation) report.badNames.push(f);
      else throw e;
    }
  }

  const tasksText = texts.get(cfg.roles.tasks) ?? '';
  const taskLines = tasksText.split('\n');
  const git = simpleGit(root);
  const isRepo = await git.checkIsRepo().catch(() => false);
  for (const t of parseTasks(tasksText).filter((x) => !x.done)) {
    if (t.due && t.due < today) {
      report.staleTasks.push({ line: t.line, text: t.text, reason: 'overdue' });
      continue;
    }
    if (!isRepo) continue;
    const first = (
      await git
        .raw([
          'log',
          '--reverse',
          '--format=%cI',
          '-S',
          taskLines[t.line - 1].trim(),
          '--',
          cfg.roles.tasks,
        ])
        .catch(() => '')
    )
      .split('\n')[0]
      ?.trim();
    if (first && (now.getTime() - new Date(first).getTime()) / 86_400_000 > IDLE_DAYS) {
      report.staleTasks.push({ line: t.line, text: t.text, reason: 'idle>14d' });
    }
  }
  return report;
}
