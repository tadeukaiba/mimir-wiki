import { existsSync, statSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { simpleGit } from 'simple-git';
import { clockParts } from './clock.js';
import { loadVaultConfig } from './config.js';
import { RuleViolation } from './errors.js';
import { GitSync } from './git.js';
import { normalizeEol, parseNote } from './markdown.js';
import {
  canonicalRel,
  isDated,
  normalizeRel,
  resolveInVault,
  roleOf,
  validateName,
} from './paths.js';
import { checkWrite, removedInboxItems, type WriteOp } from './rules.js';
import { formatTask, isOpen, parseTasks, type Task } from './tasks.js';
import type { VaultConfig } from './types.js';
import { Mutex } from './mutex.js';
import { lint, type LintReport } from './lint.js';
import { search, type SearchHit, type SearchQuery } from './search.js';

export type WriteResult = { path: string; commit: string };
export type ReadResult = {
  path: string;
  content: string;
  trust?: 'user' | 'untrusted';
  draft?: boolean;
  missing?: boolean;
};
export type TaskOp =
  | { action: 'create'; text: string; due?: string }
  | { action: 'complete'; match: string }
  | { action: 'cancel'; match: string; reason: string };

export type VaultOptions = { git?: GitSync; tz?: string; now?: () => Date };

const DATE = /^\d{4}-\d{2}-\d{2}$/;

const oneLine = (s: string) =>
  s
    .replace(/\s*[\r\n\u2028\u2029]+\s*/g, ' ')
    .replace(/\|/g, '/')
    .trim();

function countOccurrences(text: string, needle: string): number {
  if (!needle) return 0;
  let n = 0;
  for (let i = text.indexOf(needle); i !== -1; i = text.indexOf(needle, i + needle.length)) n++;
  return n;
}

/** Sets (or, with `onlyIfMissing`, adds) a top-level key in an existing YAML frontmatter block. */
function setFrontmatter(text: string, key: string, value: string, onlyIfMissing = false): string {
  if (!text.startsWith('---\n')) return text;
  const end = text.indexOf('\n---', 4);
  if (end === -1) return text;
  const block = text.slice(4, end);
  const re = new RegExp(`^${key}:.*$`, 'm');
  if (re.test(block)) {
    return onlyIfMissing ? text : `---\n${block.replace(re, `${key}: ${value}`)}${text.slice(end)}`;
  }
  return `---\n${block}${block ? '\n' : ''}${key}: ${value}${text.slice(end)}`;
}

/** The vault service: every write is serialized, rule-checked, logged and committed. */
export class Vault {
  private readonly mutex = new Mutex();

  private constructor(
    readonly root: string,
    readonly cfg: VaultConfig,
    private readonly git: GitSync,
    private readonly tz: string,
    private readonly now: () => Date,
  ) {}

  static async open(dir: string, opts: VaultOptions = {}): Promise<Vault> {
    const cfg = await loadVaultConfig(dir);
    const tz = opts.tz ?? 'UTC';
    if (!existsSync(join(dir, '.git'))) await simpleGit(dir).init(['--initial-branch=main']);
    const git =
      opts.git ??
      new GitSync({ dir, pushIntervalSec: 0, tz, conflictSuffix: cfg.labels.conflictSuffix });
    return new Vault(dir, cfg, git, tz, opts.now ?? (() => new Date()));
  }

  private clock() {
    return clockParts(this.now(), this.tz);
  }

  private today(): string {
    return this.clock().date;
  }

  private async readRel(rel: string): Promise<string | null> {
    const abs = resolveInVault(this.root, rel);
    if (!existsSync(abs) || !statSync(abs).isFile()) return null;
    return readFile(abs, 'utf8');
  }

  private logLine(op: string, path: string, summary: string): string {
    const { date, time } = this.clock();
    return `## [${date} ${time}] ${op} | ${path} | ${oneLine(summary)}`;
  }

  private async appendLog(lines: string[]): Promise<void> {
    const logRel = this.cfg.roles.log;
    const before = (await this.readRel(logRel)) ?? '';
    const base = before === '' || before.endsWith('\n') ? before : `${before}\n`;
    const after = `${base}${lines.join('\n')}\n`;
    checkWrite({ op: 'append', path: logRel, before, after, actor: 'server' }, this.cfg);
    await writeFile(resolveInVault(this.root, logRel), after);
  }

  /** Records an event (e.g. a git conflict) as a log line with its own commit. */
  recordEvent(op: string, path: string, summary: string): Promise<string> {
    return this.mutex.run(async () => {
      await this.appendLog([this.logLine(op, path, summary)]);
      return this.git.commit(`${op}: ${path} — ${oneLine(summary)}`, [this.cfg.roles.log]);
    });
  }

  /**
   * The write pipeline: lock → read before → compute after → rule check → write → log → commit.
   * Nothing is written when a rule refuses the change.
   */
  private mutate(
    op: WriteOp,
    rawPath: string,
    summary: string,
    /** Receives the canonical path: role decisions must never use the caller's spelling. */
    compute: (before: string | null, path: string) => string,
    opts: { confirmation?: string; actor?: 'agent' | 'server'; mustExist?: boolean } = {},
  ): Promise<WriteResult> {
    return this.mutex.run(async () => {
      const path = canonicalRel(this.root, rawPath);
      validateName(path, this.cfg);
      const before = await this.readRel(path);
      if (opts.mustExist && before === null)
        throw new RuleViolation('NOT_FOUND', `${path} does not exist`);
      const after = normalizeEol(compute(before === null ? null : normalizeEol(before), path));
      checkWrite(
        { op, path, before, after, actor: opts.actor ?? 'agent', confirmation: opts.confirmation },
        this.cfg,
      );
      const abs = resolveInVault(this.root, path);
      await mkdir(dirname(abs), { recursive: true });
      await writeFile(abs, after);
      const lines = [this.logLine(op, path, summary)];
      if (roleOf(path, this.cfg) === 'inbox' && before !== null) {
        for (const item of removedInboxItems(before, after)) {
          lines.push(
            this.logLine('inbox-remove', path, `${this.cfg.labels.inboxRemoved}: ${item}`),
          );
        }
      }
      await this.appendLog(lines);
      const commit = await this.git.commit(`${op}: ${path} — ${oneLine(summary)}`, [
        path,
        this.cfg.roles.log,
      ]);
      return { path, commit };
    });
  }

  /** Server-maintained frontmatter: `updated`/`created` on wiki pages, `status` on drafts. */
  private maintain(path: string, text: string, creating: boolean): string {
    const role = roleOf(path, this.cfg);
    let out = text;
    if (role === 'wiki' && !isDated(path) && !parseNote(out).malformed) {
      out = setFrontmatter(out, 'updated', this.today());
      if (creating) out = setFrontmatter(out, 'created', this.today(), true);
    }
    if (role === 'drafts') {
      const status = this.cfg.labels.draftStatus;
      out = out.startsWith('---\n')
        ? setFrontmatter(out, 'status', status)
        : `---\nstatus: ${status}\n---\n\n${out}`;
    }
    return out;
  }

  async readIndex(logLines = 20): Promise<{ index: string; recentLog: string[] }> {
    const index = (await this.readRel(this.cfg.roles.index)) ?? '';
    const log = (await this.readRel(this.cfg.roles.log)) ?? '';
    const entries = normalizeEol(log)
      .split('\n')
      .filter((l) => l.startsWith('## ['));
    return { index, recentLog: logLines > 0 ? entries.slice(-logLines) : [] };
  }

  async read(paths: string[]): Promise<ReadResult[]> {
    const out: ReadResult[] = [];
    for (const raw of paths) {
      const path = canonicalRel(this.root, raw);
      const content = await this.readRel(path);
      if (content === null) {
        out.push({ path, content: '', missing: true });
        continue;
      }
      const result: ReadResult = { path, content };
      const role = roleOf(path, this.cfg);
      if (role === 'raw') {
        const trust = parseNote(content).data.trust;
        result.trust = trust === 'user' ? 'user' : 'untrusted';
      }
      if (role === 'drafts') result.draft = true;
      out.push(result);
    }
    return out;
  }

  write(path: string, content: string, summary: string): Promise<WriteResult> {
    return this.mutate('write', path, summary, (before, rel) =>
      this.maintain(rel, normalizeEol(content), before === null),
    );
  }

  edit(path: string, oldText: string, newText: string, summary: string): Promise<WriteResult> {
    return this.mutate(
      'edit',
      path,
      summary,
      (before, rel) => {
        const old = normalizeEol(oldText);
        const n = countOccurrences(before!, old);
        if (n !== 1) {
          throw new RuleViolation(
            'EDIT_NOT_UNIQUE',
            n === 0
              ? `old_text was not found in ${rel}; read the note and copy the exact text`
              : `old_text occurs ${n} times in ${rel}; include more surrounding text so it occurs once`,
          );
        }
        const i = before!.indexOf(old);
        const next = before!.slice(0, i) + normalizeEol(newText) + before!.slice(i + old.length);
        return this.maintain(rel, next, false);
      },
      { mustExist: true },
    );
  }

  append(
    path: string,
    text: string,
    opts: { summary: string; section?: string; confirmation?: string },
  ): Promise<WriteResult> {
    return this.mutate(
      'append',
      path,
      opts.summary,
      (before, rel) => {
        let block = normalizeEol(text).replace(/\n+$/, '');
        if (roleOf(rel, this.cfg) === 'approvedContext' && opts.confirmation?.trim()) {
          block += `\n${this.cfg.labels.confirmedBy.replace('{text}', oneLine(opts.confirmation))}`;
        }
        const base = before!;
        let next: string;
        if (opts.section) {
          const heading = opts.section.startsWith('#')
            ? opts.section.trim()
            : `## ${opts.section.trim()}`;
          const lines = base.split('\n');
          const start = lines.findIndex((l) => l.trimEnd() === heading);
          if (start === -1) {
            throw new RuleViolation(
              'SECTION_NOT_FOUND',
              `Section ${JSON.stringify(heading)} not found in ${rel}`,
            );
          }
          let end = lines.findIndex((l, i) => i > start && /^#{1,2} /.test(l));
          if (end === -1) end = lines.length;
          let insertAt = end;
          while (insertAt > start + 1 && lines[insertAt - 1].trim() === '') insertAt--;
          const blank = end < lines.length ? [''] : [];
          const tail = lines.slice(end);
          next = [...lines.slice(0, insertAt), ...block.split('\n'), ...blank, ...tail].join('\n');
          if (end === lines.length && !next.endsWith('\n')) next += '\n';
        } else {
          next = `${base === '' || base.endsWith('\n') ? base : `${base}\n`}${block}\n`;
        }
        return isDated(rel) ? next : this.maintain(rel, next, false);
      },
      { mustExist: true, confirmation: opts.confirmation },
    );
  }

  capture(text: string): Promise<WriteResult> {
    const { date, time } = this.clock();
    const line = `- [${date} ${time}] ${oneLine(text)}`;
    return this.mutate('capture', this.cfg.roles.inbox, oneLine(text).slice(0, 80), (before) => {
      const base = before ?? '';
      return `${base === '' || base.endsWith('\n') ? base : `${base}\n`}${line}\n`;
    });
  }

  move(from: string, to: string, summary: string): Promise<WriteResult> {
    return this.mutex.run(async () => {
      const src = canonicalRel(this.root, from);
      const content = await this.readRel(src);
      if (content === null) throw new RuleViolation('NOT_FOUND', `${src} does not exist`);
      checkWrite(
        { op: 'move', path: src, before: content, after: content, actor: 'agent' },
        this.cfg,
      );
      let dest = normalizeRel(to);
      const trash = this.cfg.roles.trash;
      if (dest === trash || to.endsWith('/')) {
        const folder = dest;
        const stem = basename(src, '.md');
        dest = `${folder}/${stem}.md`;
        for (let i = 2; folder === trash && existsSync(resolveInVault(this.root, dest)); i++) {
          dest = `${folder}/${stem}-${i}.md`;
        }
      }
      resolveInVault(this.root, dest);
      validateName(dest, this.cfg);
      if (existsSync(resolveInVault(this.root, dest))) {
        throw new RuleViolation('ALREADY_EXISTS', `${dest} already exists`);
      }
      // The destination is a new file: it must satisfy the rules of where it lands.
      checkWrite(
        { op: 'write', path: dest, before: null, after: content, actor: 'agent' },
        this.cfg,
      );
      const absDest = resolveInVault(this.root, dest);
      await mkdir(dirname(absDest), { recursive: true });
      await rename(resolveInVault(this.root, src), absDest);
      await this.appendLog([this.logLine('move', `${src} → ${dest}`, summary)]);
      const commit = await this.git.commit(`move: ${src} → ${dest} — ${oneLine(summary)}`, [
        src,
        dest,
        this.cfg.roles.log,
      ]);
      return { path: dest, commit };
    });
  }

  search(q: SearchQuery): Promise<SearchHit[]> {
    return search(this.root, this.cfg, q);
  }

  lint(): Promise<LintReport> {
    return lint(this.root, this.cfg, this.now(), this.tz);
  }

  async listTasks(opts: { dueBefore?: string; includeDone?: boolean } = {}): Promise<Task[]> {
    const text = (await this.readRel(this.cfg.roles.tasks)) ?? '';
    return parseTasks(text).filter(
      (t) =>
        (opts.includeDone || isOpen(t)) &&
        (!opts.dueBefore || (t.due !== undefined && t.due < opts.dueBefore)),
    );
  }

  updateTask(op: TaskOp): Promise<WriteResult> {
    const rel = this.cfg.roles.tasks;
    if (op.action === 'create') {
      if (op.due !== undefined && !DATE.test(op.due)) {
        return Promise.reject(
          new RuleViolation('BAD_NAME', `due must be YYYY-MM-DD, got ${JSON.stringify(op.due)}`),
        );
      }
      const line = formatTask(op.text, op.due);
      return this.mutate(
        'task',
        rel,
        `create: ${oneLine(op.text)}`,
        (before) => {
          const base = before ?? '';
          return `${base === '' || base.endsWith('\n') ? base : `${base}\n`}${line}\n`;
        },
        { actor: 'server' },
      );
    }
    const reason = op.action === 'cancel' ? oneLine(op.reason ?? '') : '';
    if (op.action === 'cancel' && !reason) {
      return Promise.reject(
        new RuleViolation('NOT_FOUND', '"reason" is required to cancel a task'),
      );
    }
    return this.mutate(
      'task',
      rel,
      `${op.action}: ${oneLine(op.match)}${reason ? ` (${reason})` : ''}`,
      (before) => {
        const lines = (before ?? '').split('\n');
        const needle = op.match.toLowerCase();
        const hits = parseTasks(before ?? '').filter(
          (t) => isOpen(t) && t.text.toLowerCase().includes(needle),
        );
        if (hits.length === 0)
          throw new RuleViolation('NOT_FOUND', `No open task matches ${JSON.stringify(op.match)}`);
        if (hits.length > 1) {
          throw new RuleViolation(
            'EDIT_NOT_UNIQUE',
            `${hits.length} open tasks match ${JSON.stringify(op.match)}: ${hits.map((h) => h.text).join('; ')}`,
          );
        }
        const i = hits[0].line - 1;
        lines[i] =
          op.action === 'cancel'
            ? `${lines[i].replace('- [ ]', '- [-]').trimEnd()} ❌ ${this.today()} (${reason})`
            : `${lines[i].replace('- [ ]', '- [x]').trimEnd()} ✅ ${this.today()}`;
        return lines.join('\n');
      },
      { actor: 'server', mustExist: true },
    );
  }
}
