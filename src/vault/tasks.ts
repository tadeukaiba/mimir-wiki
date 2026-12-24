import { normalizeEol } from './markdown.js';

export type Task = {
  line: number;
  done: boolean;
  cancelled?: true;
  text: string;
  due?: string;
  reason?: string;
};

const TASK = /^\s*- \[( |x|X|-)\] (.*)$/;
const DUE = /\s*📅\s*(\d{4}-\d{2}-\d{2})/;
const DONE = /\s*✅\s*\d{4}-\d{2}-\d{2}/;
/** Suffix of a cancelled task: ` ❌ YYYY-MM-DD (reason)`, reason optional. */
export const CANCEL_SUFFIX = /\s*❌\s*\d{4}-\d{2}-\d{2}(?:\s+\((.*)\))?\s*$/;

export const isOpen = (t: Task) => !t.done && !t.cancelled;

/**
 * Parses `- [ ] text 📅 YYYY-MM-DD` lines (`[x]` done, `[-]` cancelled with
 * `❌ YYYY-MM-DD (reason)`); `line` is 1-based.
 */
export function parseTasks(text: string): Task[] {
  const out: Task[] = [];
  normalizeEol(text)
    .split('\n')
    .forEach((l, i) => {
      const m = TASK.exec(l);
      if (!m) return;
      const cancelled = m[1] === '-';
      const cancel = cancelled ? CANCEL_SUFFIX.exec(m[2]) : null;
      const rest = cancel ? m[2].slice(0, cancel.index) : m[2];
      const due = DUE.exec(rest)?.[1];
      const body = rest.replace(DUE, '').replace(DONE, '').trim();
      const reason = cancel?.[1]?.trim();
      out.push({
        line: i + 1,
        done: m[1] === 'x' || m[1] === 'X',
        ...(cancelled ? { cancelled: true as const } : {}),
        text: body,
        ...(due ? { due } : {}),
        ...(reason ? { reason } : {}),
      });
    });
  return out;
}

export function formatTask(text: string, due?: string): string {
  const t = text.replace(/\s*[\r\n\u2028\u2029]+\s*/g, ' ').trim();
  return `- [ ] ${t}${due ? ` 📅 ${due}` : ''}`;
}
