import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export function tempDir(prefix = 'mimir-'): string {
  return mkdtempSync(join(tmpdir(), prefix));
}
