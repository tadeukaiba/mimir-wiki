import { simpleGit, type SimpleGit } from 'simple-git';

export const GIT_AUTHOR = { name: 'mimir', email: 'mimir@localhost' };

/** A simple-git instance for a vault, committing as `mimir <mimir@localhost>` without signing. */
export function vaultGit(dir: string): SimpleGit {
  return simpleGit({
    baseDir: dir,
    // Declared so newer simple-git versions keep accepting these per-command config keys.
    // GIT_SSH_COMMAND carries the deploy key in the container; simple-git strips it otherwise.
    ...({
      allowConfig: ['commit.gpgsign', 'core.quotepath'],
      allowEnvironment: ['GIT_SSH_COMMAND'],
    } as object),
    config: [
      `user.name=${GIT_AUTHOR.name}`,
      `user.email=${GIT_AUTHOR.email}`,
      'commit.gpgsign=false',
      'core.quotepath=false',
    ],
  });
}
