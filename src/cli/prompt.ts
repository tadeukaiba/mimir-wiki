import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';

/** Reads a line from the terminal without echoing it. */
export function promptHidden(question: string): Promise<string> {
  let muted = false;
  const output = new Writable({
    write(chunk, _enc, cb) {
      if (!muted) process.stdout.write(chunk);
      cb();
    },
  });
  const rl = createInterface({ input: process.stdin, output, terminal: true });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write('\n');
      resolve(answer);
    });
    muted = true;
  });
}

let stdinClosed = false;

/** Reads one answer; a closed stdin (non-interactive run) answers "". */
export function promptLine(question: string): Promise<string> {
  if (stdinClosed) {
    process.stdout.write(`${question}\n`);
    return Promise.resolve('');
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    let done = false;
    rl.on('close', () => {
      if (done) return;
      stdinClosed = true;
      process.stdout.write('\n');
      resolve('');
    });
    rl.question(question, (answer) => {
      done = true;
      rl.close();
      resolve(answer.trim());
    });
  });
}
