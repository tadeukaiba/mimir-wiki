import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { SimpleGit } from 'simple-git';
import { clockParts } from './clock.js';
import { vaultGit } from './git-identity.js';

export type PushResult = 'pushed' | 'nothing' | 'failed' | 'conflict';

export type GitSyncOptions = {
  dir: string;
  remote?: string;
  pushIntervalSec: number;
  now?: () => Date;
  tz?: string;
  /** Word used in conflict copies: `<name>.<suffix>-YYYY-MM-DD.md` (from the vault labels). */
  conflictSuffix?: string;
  log?: (line: string) => Promise<void>;
};

const REMOTE = 'origin';

/**
 * Local commit per write, batched push. All git operations run one at a time through an
 * internal queue, so the push timer never races a write's commit.
 */
export class GitSync {
  private readonly git: SimpleGit;
  private queue: Promise<unknown> = Promise.resolve();
  private timer?: NodeJS.Timeout;
  private remoteReady = false;

  constructor(private readonly opts: GitSyncOptions) {
    this.git = vaultGit(opts.dir);
  }

  private run<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.queue.then(fn, fn);
    this.queue = next.catch(() => undefined);
    return next;
  }

  /** Commits the given paths (adds, changes and removals). Returns the new commit hash, or HEAD when nothing changed. */
  commit(message: string, paths: string[]): Promise<string> {
    return this.run(async () => {
      await this.git.raw(['add', '-A', '--', ...paths]);
      const staged = await this.git.raw(['diff', '--cached', '--name-only']);
      if (staged.trim() !== '') await this.git.commit(message);
      return (await this.git.revparse(['HEAD'])).trim();
    });
  }

  private async branch(): Promise<string> {
    return (await this.git.revparse(['--abbrev-ref', 'HEAD'])).trim();
  }

  private async ensureRemote(): Promise<void> {
    if (this.remoteReady || !this.opts.remote) return;
    const remotes = await this.git.getRemotes(true);
    const current = remotes.find((r) => r.name === REMOTE);
    if (!current) await this.git.addRemote(REMOTE, this.opts.remote);
    else if (current.refs.push !== this.opts.remote)
      await this.git.remote(['set-url', REMOTE, this.opts.remote]);
    this.remoteReady = true;
  }

  pushNow(): Promise<PushResult> {
    if (!this.opts.remote) return Promise.resolve('nothing');
    let conflictLine: string | undefined;
    const result = this.run(async (): Promise<PushResult> => {
      await this.ensureRemote();
      const branch = await this.branch();
      try {
        await this.git.fetch(REMOTE, branch);
      } catch (err) {
        // An empty remote has no branch yet: that is not a network failure.
        if (!/couldn't find remote ref|could not find remote ref/i.test(String(err)))
          return 'failed';
      }
      const tracking = `${REMOTE}/${branch}`;
      const hasRemoteBranch =
        (await this.git.raw(['branch', '-r', '--list', tracking])).trim() !== '';
      if (hasRemoteBranch) {
        const ahead = Number(
          (await this.git.raw(['rev-list', '--count', `${tracking}..HEAD`])).trim(),
        );
        const behind = Number(
          (await this.git.raw(['rev-list', '--count', `HEAD..${tracking}`])).trim(),
        );
        if (ahead === 0) {
          if (behind > 0)
            await this.git.raw(['merge', '--ff-only', tracking]).catch(() => undefined);
          return 'nothing';
        }
        if (behind > 0) {
          try {
            await this.git.raw(['rebase', tracking]);
          } catch {
            await this.git.raw(['rebase', '--abort']).catch(() => undefined);
            const paths = await this.keepLocalAndCopyRemote(tracking);
            conflictLine = `conflict | ${paths.join(', ')} | remote version saved as conflict copy`;
            return (await this.push(branch)) ? 'conflict' : 'failed';
          }
        }
      }
      return (await this.push(branch)) ? 'pushed' : 'failed';
    });
    return result.then(async (r) => {
      if (conflictLine && this.opts.log) await this.opts.log(conflictLine);
      return r;
    });
  }

  private async push(branch: string): Promise<boolean> {
    try {
      await this.git.push(REMOTE, branch, ['--set-upstream']);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Merges the remote history keeping the local version of every conflicting hunk, and saves the
   * remote version of each file changed on both sides as `<name>.<suffix>-<date>.md`.
   */
  private async keepLocalAndCopyRemote(tracking: string): Promise<string[]> {
    const base = (await this.git.raw(['merge-base', 'HEAD', tracking])).trim();
    const changed = async (to: string) =>
      new Set(
        (await this.git.raw(['diff', '--name-only', base, to]))
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
      );
    const mine = await changed('HEAD');
    const theirs = await changed(tracking);
    const both = [...mine].filter((p) => theirs.has(p));
    try {
      await this.git.raw(['merge', '--no-edit', '-X', 'ours', tracking]);
    } catch {
      await this.git.raw(['merge', '--abort']).catch(() => undefined);
      await this.git.raw(['merge', '--no-edit', '-s', 'ours', tracking]);
    }
    const { date } = clockParts((this.opts.now ?? (() => new Date()))(), this.opts.tz);
    const suffix = this.opts.conflictSuffix ?? 'conflict';
    const copies: string[] = [];
    for (const p of both) {
      let remoteContent: string;
      try {
        remoteContent = await this.git.show([`${tracking}:${p}`]);
      } catch {
        continue; // deleted on the remote
      }
      const copy = p.replace(/(\.md)?$/, `.${suffix}-${date}.md`);
      await writeFile(join(this.opts.dir, copy), remoteContent);
      copies.push(copy);
    }
    if (copies.length) {
      await this.git.raw(['add', '--', ...copies]);
      await this.git.commit(`conflict: ${both.join(', ')} — remote version saved`);
    }
    return both;
  }

  start(): void {
    if (this.timer || !this.opts.remote || this.opts.pushIntervalSec <= 0) return;
    this.timer = setInterval(
      () => void this.pushNow().catch(() => undefined),
      this.opts.pushIntervalSec * 1000,
    );
    this.timer.unref();
  }

  /** Stops the timer and makes a final push. */
  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    await this.pushNow().catch(() => undefined);
  }
}
