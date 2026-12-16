import { normalizeEol } from './markdown.js';

export type Task = { line: number; done: boolean; text: string; due?: string };

const TASK = /^\s*- \[( |x|X)\] (.*)$/;
const DUE = /\s*📅\s*(\d{4}-\d{2}-\d{2})/;
const DONE = /\s*✅\s*\d{4}-\d{2}-\d{2}/;

/** Parses `- [ ] text 📅 YYYY-MM-DD` lines; `line` is 1-based. */
export function parseTasks(text: string): Task[] {
  const out: Task[] = [];
  normalizeEol(text)
    .split('\n')
    .forEach((l, i) => {
      const m = TASK.exec(l);
      if (!m) return;
      const due = DUE.exec(m[2])?.[1];
      const body = m[2].replace(DUE, '').replace(DONE, '').trim();
      out.push({ line: i + 1, done: m[1] !== ' ', text: body, ...(due ? { due } : {}) });
    });
  return out;
}

export function formatTask(text: string, due?: string): string {
  const t = text.replace(/\s*\n\s*/g, ' ').trim();
  return `- [ ] ${t}${due ? ` 📅 ${due}` : ''}`;
}
