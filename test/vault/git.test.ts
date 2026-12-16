import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { GitSync } from '../../src/vault/git.js';
import { tempDir } from '../helpers.js';

const git = (cwd: string, ...args: string[]) =>
  execFileSync(
    'git',
    ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args],
    {
      cwd,
      encoding: 'utf8',
    },
  ).trim();

function setup() {
  const remote = tempDir('mimir-remote-');
  git(remote, 'init', '--bare', '--initial-branch=main');
  const dir = tempDir('mimir-local-');
  git(dir, 'init', '--initial-branch=main');
  writeFileSync(join(dir, 'inbox.md'), '# Inbox\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-m', 'init');
  return { remote, dir };
}

const now = () => new Date('2026-12-16T15:00:00Z');

describe('GitSync', () => {
  test('commit creates one commit with the given message', async () => {
    const { dir } = setup();
    const g = new GitSync({ dir, pushIntervalSec: 300 });
    writeFileSync(join(dir, 'inbox.md'), '# Inbox\n- a\n');
    const hash = await g.commit('capture: inbox.md — a', ['inbox.md']);
    expect(hash).toMatch(/^[0-9a-f]{7,40}$/);
    expect(git(dir, 'log', '-1', '--format=%s|%an|%ae')).toBe(
      'capture: inbox.md — a|mimir|mimir@localhost',
    );
    expect(git(dir, 'rev-list', '--count', 'HEAD')).toBe('2');
  });

  test('pushNow pushes pending commits to the bare repo', async () => {
    const { dir, remote } = setup();
    const g = new GitSync({ dir, remote, pushIntervalSec: 300 });
    expect(await g.pushNow()).toBe('pushed');
    writeFileSync(join(dir, 'inbox.md'), '# Inbox\n- b\n');
    await g.commit('capture: b', ['inbox.md']);
    expect(await g.pushNow()).toBe('pushed');
    expect(git(remote, 'log', '-1', '--format=%s', 'main')).toBe('capture: b');
  });

  test('pushNow with no new commits returns nothing', async () => {
    const { dir, remote } = setup();
    const g = new GitSync({ dir, remote, pushIntervalSec: 300 });
    await g.pushNow();
    expect(await g.pushNow()).toBe('nothing');
    expect(await new GitSync({ dir, pushIntervalSec: 300 }).pushNow()).toBe('nothing');
  });

  test('(Review Focus 4) unreachable remote returns failed and keeps the commit; after fixing the URL the next pushNow returns pushed', async () => {
    const { dir, remote } = setup();
    const lines: string[] = [];
    const g = new GitSync({
      dir,
      remote: join(remote, 'does-not-exist'),
      pushIntervalSec: 300,
      log: async (l) => void lines.push(l),
    });
    writeFileSync(join(dir, 'inbox.md'), '# Inbox\n- offline\n');
    await g.commit('capture: offline', ['inbox.md']);
    expect(await g.pushNow()).toBe('failed');
    expect(git(dir, 'log', '-1', '--format=%s')).toBe('capture: offline');
    const fixed = new GitSync({ dir, remote, pushIntervalSec: 300 });
    expect(await fixed.pushNow()).toBe('pushed');
    expect(git(remote, 'log', '-1', '--format=%s', 'main')).toBe('capture: offline');
  });

  test('remote edit to the same file yields conflict, keeps local content, creates the .conflict file and pushes', async () => {
    const { dir, remote } = setup();
    const lines: string[] = [];
    const g = new GitSync({
      dir,
      remote,
      pushIntervalSec: 300,
      now,
      log: async (l) => void lines.push(l),
    });
    await g.pushNow();
    // Someone edits the same file on the remote.
    const other = tempDir('mimir-other-');
    git(other, 'clone', remote, '.');
    writeFileSync(join(other, 'inbox.md'), '# Inbox\n- remote version\n');
    git(other, 'commit', '-am', 'remote edit');
    git(other, 'push', 'origin', 'main');
    // Local edit to the same line.
    writeFileSync(join(dir, 'inbox.md'), '# Inbox\n- local version\n');
    await g.commit('capture: local', ['inbox.md']);

    expect(await g.pushNow()).toBe('conflict');
    expect(readFileSync(join(dir, 'inbox.md'), 'utf8')).toBe('# Inbox\n- local version\n');
    const copy = join(dir, 'inbox.conflict-2026-12-16.md');
    expect(existsSync(copy)).toBe(true);
    expect(readFileSync(copy, 'utf8')).toBe('# Inbox\n- remote version\n');
    git(other, 'pull', 'origin', 'main');
    expect(readFileSync(join(other, 'inbox.md'), 'utf8')).toBe('# Inbox\n- local version\n');
    expect(existsSync(join(other, 'inbox.conflict-2026-12-16.md'))).toBe(true);
    expect(lines.some((l) => l.includes('conflict') && l.includes('inbox.md'))).toBe(true);
    expect(git(dir, 'status', '--porcelain')).toBe('');
  });

  test('non-conflicting remote commit is rebased and pushed', async () => {
    const { dir, remote } = setup();
    const g = new GitSync({ dir, remote, pushIntervalSec: 300 });
    await g.pushNow();
    const other = tempDir('mimir-other-');
    git(other, 'clone', remote, '.');
    writeFileSync(join(other, 'outro.md'), 'x\n');
    git(other, 'add', '.');
    git(other, 'commit', '-m', 'remote add');
    git(other, 'push', 'origin', 'main');
    writeFileSync(join(dir, 'inbox.md'), '# Inbox\n- local\n');
    await g.commit('capture: local', ['inbox.md']);
    expect(await g.pushNow()).toBe('pushed');
    expect(existsSync(join(dir, 'outro.md'))).toBe(true);
  });
});

test('GIT_SSH_COMMAND from the environment (the container deploy key) reaches git', async () => {
  const { dir } = setup();
  const marker = join(tempDir('mimir-ssh-'), 'used');
  const prev = process.env.GIT_SSH_COMMAND;
  process.env.GIT_SSH_COMMAND = `sh -c 'touch ${marker}; exit 1' --`;
  try {
    const g = new GitSync({
      dir,
      remote: 'ssh://git@example.invalid/vault.git',
      pushIntervalSec: 300,
    });
    expect(await g.pushNow()).toBe('failed');
    expect(existsSync(marker)).toBe(true);
  } finally {
    if (prev === undefined) delete process.env.GIT_SSH_COMMAND;
    else process.env.GIT_SSH_COMMAND = prev;
  }
});
