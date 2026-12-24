import { RuleViolation } from './errors.js';
import { normalizeEol, parseNote, sectionLines } from './markdown.js';
import { isDated, normalizeRel, roleOf } from './paths.js';
import { scanCredentials, type CredentialHit } from './secrets.js';
import type { VaultConfig } from './types.js';

export type WriteOp = 'write' | 'edit' | 'append' | 'move' | 'capture' | 'task';

export type WriteInput = {
  op: WriteOp;
  path: string;
  before: string | null;
  after: string;
  actor: 'agent' | 'server';
  confirmation?: string;
};

const TASK_LINE = /^\s*- \[( |x|X|-)\] /;
const DONE_SUFFIX = / ✅ \d{4}-\d{2}-\d{2}\s*$/;
/** An agent-written cancellation must carry a non-empty reason. */
const CANCEL_SUFFIX = / ❌ \d{4}-\d{2}-\d{2} \(\s*\S.*\)\s*$/;

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function supersededSuffix(cfg: VaultConfig): RegExp {
  const [pre, post] = cfg.labels.supersededMarker.split('{date}').map(escapeRe);
  return new RegExp(` ${pre}\\d{4}-\\d{2}-\\d{2}${post ?? ''}$`);
}

function multiset(hits: CredentialHit[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const h of hits)
    m.set(`${h.kind}:${h.fingerprint}`, (m.get(`${h.kind}:${h.fingerprint}`) ?? 0) + 1);
  return m;
}

function newCredentials(before: string | null, after: string): CredentialHit[] {
  const had = multiset(scanCredentials(before ?? ''));
  const out: CredentialHit[] = [];
  for (const h of scanCredentials(after)) {
    const k = `${h.kind}:${h.fingerprint}`;
    const n = had.get(k) ?? 0;
    if (n > 0) had.set(k, n - 1);
    else out.push(h);
  }
  return out;
}

function checkHistory(path: string, before: string, after: string, cfg: VaultConfig): void {
  const heading = cfg.labels.historyHeading;
  const old = sectionLines(before, heading).filter((l) => l.trim() !== '');
  if (old.length === 0) return;
  const now = new Set(sectionLines(after, heading).map((l) => l.trimEnd()));
  const marker = supersededSuffix(cfg);
  for (const line of old) {
    const l = line.trimEnd();
    if (now.has(l)) continue;
    const marked = [...now].some((n) => marker.test(n) && n.replace(marker, '') === l);
    if (marked) continue;
    const example = cfg.labels.supersededMarker.replace('{date}', 'YYYY-MM-DD');
    throw new RuleViolation(
      'HISTORY_APPEND_ONLY',
      `${heading} in ${path} is append-only: the line ${JSON.stringify(l)} was changed or removed. Add new dated lines instead; the only allowed change to an existing line is appending " ${example}".`,
    );
  }
}

/**
 * The text an open task keeps when it is closed. A suffix is stripped only for the
 * marker it belongs to (`[x]` + ✅, `[-]` + ❌ date (reason)); a `[-]` line without a
 * well-formed reason keeps its whole text and so matches no open task.
 */
function closedKey(line: string): string {
  const mark = TASK_LINE.exec(line)?.[1];
  const body = line.replace(TASK_LINE, '');
  if (mark === 'x' || mark === 'X') return body.replace(DONE_SUFFIX, '').trim();
  if (mark === '-')
    return CANCEL_SUFFIX.test(body) ? body.replace(CANCEL_SUFFIX, '').trim() : `\0${body}`;
  return body.trim();
}

const isOpenLine = (line: string) => TASK_LINE.exec(line)?.[1] === ' ';

function take(pool: Map<string, number>, k: string): boolean {
  const n = pool.get(k) ?? 0;
  if (n === 0) return false;
  pool.set(k, n - 1);
  return true;
}

/**
 * Task lines never disappear. A closed line (`[x]`/`[-]`) stays exactly as it is;
 * an open line stays open or becomes `[x] … ✅ date` / `[-] … ❌ date (reason)` with
 * the same text.
 */
function checkTasks(path: string, before: string, after: string): void {
  const beforeTasks = normalizeEol(before)
    .split('\n')
    .filter((l) => TASK_LINE.test(l));
  const afterTasks = normalizeEol(after)
    .split('\n')
    .filter((l) => TASK_LINE.test(l));
  const exact = new Map<string, number>();
  for (const l of afterTasks) exact.set(l.trimEnd(), (exact.get(l.trimEnd()) ?? 0) + 1);
  const fail = (l: string, closed: boolean) =>
    new RuleViolation(
      'TASK_REMOVED',
      closed
        ? `Closed task lines in ${path} never change: ${JSON.stringify(l.trim())} was changed or removed.`
        : `Task lines in ${path} never disappear: ${JSON.stringify(l.trim())} is missing. Close tasks with update_task (complete, or cancel with a reason) instead; the task text is never rewritten.`,
    );
  // Closed lines first, by exact text; what is left can absorb the open ones.
  for (const l of beforeTasks) {
    if (!isOpenLine(l) && !take(exact, l.trimEnd())) throw fail(l, true);
  }
  const pool = new Map<string, number>();
  for (const [l, n] of exact) if (n > 0) pool.set(closedKey(l), (pool.get(closedKey(l)) ?? 0) + n);
  for (const l of beforeTasks) {
    if (isOpenLine(l) && !take(pool, closedKey(l))) throw fail(l, false);
  }
}

/** Throws a RuleViolation when a write breaks a vault integrity rule. */
export function checkWrite(input: WriteInput, cfg: VaultConfig): void {
  const path = normalizeRel(input.path);
  const { op, before, actor } = input;
  const after = normalizeEol(input.after);
  const role = roleOf(path, cfg);

  const FILE_ROLES = ['schema', 'index', 'log', 'inbox', 'tasks', 'approvedContext'];
  if (op === 'move' && FILE_ROLES.includes(role)) {
    throw new RuleViolation(
      'PROTECTED_FILE',
      `${path} is a vault file and cannot be moved or renamed.`,
    );
  }

  if (role === 'log' && actor !== 'server') {
    throw new RuleViolation(
      'LOG_SERVER_ONLY',
      `${path} is written only by the server, one line per write.`,
    );
  }

  if (isDated(path) && before !== null) {
    if (op === 'move') {
      throw new RuleViolation(
        'DATED_IMMUTABLE',
        `${path} is a dated note: it cannot be moved or renamed.`,
      );
    }
    if (op !== 'append' || !after.startsWith(normalizeEol(before))) {
      throw new RuleViolation(
        'DATED_IMMUTABLE',
        `${path} is a dated note: it can only be appended to, never rewritten or edited.`,
      );
    }
  }

  if (role === 'raw' && before !== null) {
    throw new RuleViolation(
      'RAW_IMMUTABLE',
      `${path} is a source in ${cfg.roles.raw}/: immutable once created.`,
    );
  }

  if (role === 'wiki' && op !== 'move') {
    const note = parseNote(after);
    const missing = cfg.requiredFrontmatter.filter((k) => !(k in note.data));
    if (note.malformed || missing.length) {
      throw new RuleViolation(
        'MISSING_FRONTMATTER',
        note.malformed
          ? `${path} has malformed YAML frontmatter; rewrite it with: ${cfg.requiredFrontmatter.join(', ')}.`
          : `${path} is missing required frontmatter: ${missing.join(', ')}.`,
      );
    }
  }

  if (before !== null && op !== 'move') checkHistory(path, normalizeEol(before), after, cfg);

  if (role === 'tasks' && actor !== 'server' && before !== null) checkTasks(path, before, after);

  if (role === 'approvedContext' && actor !== 'server') {
    if (before !== null && (op !== 'append' || !after.startsWith(normalizeEol(before)))) {
      throw new RuleViolation('APPROVED_CONTEXT_APPEND_ONLY', `${path} is append-only.`);
    }
    if (!input.confirmation?.trim()) {
      throw new RuleViolation(
        'CONFIRMATION_REQUIRED',
        `Writing ${path} requires "confirmation": the user's literal sentence confirming the fact.`,
      );
    }
  }

  const leaked = newCredentials(before === null ? null : normalizeEol(before), after);
  if (leaked.length) {
    throw new RuleViolation(
      'CREDENTIAL_DETECTED',
      `Refused: the content contains credentials (${leaked.map((h) => `${h.kind} ${h.excerpt}`).join(', ')}). Never store secrets in the vault; note where the credential is kept instead (e.g. "API key in 1Password").`,
    );
  }
}

const TOP_ITEM = /^- (.*)$/;

/** Top-level `- ` list items present in `before` and absent from `after` (by exact text). */
export function removedInboxItems(before: string, after: string): string[] {
  const left = new Map<string, number>();
  for (const l of normalizeEol(after).split('\n')) {
    const m = TOP_ITEM.exec(l.trimEnd());
    if (m) left.set(m[1], (left.get(m[1]) ?? 0) + 1);
  }
  const removed: string[] = [];
  for (const l of normalizeEol(before).split('\n')) {
    const m = TOP_ITEM.exec(l.trimEnd());
    if (!m) continue;
    const n = left.get(m[1]) ?? 0;
    if (n > 0) left.set(m[1], n - 1);
    else removed.push(m[1]);
  }
  return removed;
}
