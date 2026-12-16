import { expect, test } from 'vitest';
import { formatTask, parseTasks } from '../../src/vault/tasks.js';

test('parseTasks reads open and done tasks with due dates', () => {
  const text =
    '# Tarefas\n\n- [ ] pagar boleto 📅 2026-12-20\n- [x] ligar ✅ 2026-12-15\ntexto solto\n  - [ ] sub 📅 2026-12-01\n';
  expect(parseTasks(text)).toEqual([
    { line: 3, done: false, text: 'pagar boleto', due: '2026-12-20' },
    { line: 4, done: true, text: 'ligar' },
    { line: 6, done: false, text: 'sub', due: '2026-12-01' },
  ]);
});

test('formatTask', () => {
  expect(formatTask('a\nb', '2026-12-20')).toBe('- [ ] a b 📅 2026-12-20');
  expect(formatTask('a')).toBe('- [ ] a');
});
