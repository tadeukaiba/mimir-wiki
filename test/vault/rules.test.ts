import { describe, expect, test } from 'vitest';
import { RuleViolation, type RuleCode } from '../../src/vault/errors.js';
import { parseNote, sectionLines } from '../../src/vault/markdown.js';
import { checkWrite, removedInboxItems, type WriteInput } from '../../src/vault/rules.js';
import { WIKI_PAGE, templateConfig } from './fixtures.js';

const cfg = templateConfig('pt-BR');

function codeOf(input: WriteInput): RuleCode | undefined {
  try {
    checkWrite(input, cfg);
    return undefined;
  } catch (e) {
    if (e instanceof RuleViolation) return e.code;
    throw e;
  }
}

const agent = { actor: 'agent' as const };
const TASKS = '# Tarefas\n\n- [ ] pagar boleto 📅 2026-12-20\n- [ ] ligar para Ana\n';
const INBOX = '# Inbox\n\n- [2026-12-16 10:00] ideia A\n- [2026-12-16 11:00] ideia B\n';

describe('checkWrite', () => {
  test.each<[string, WriteInput, RuleCode | undefined]>([
    [
      'overwrite of an existing dated note',
      { ...agent, op: 'write', path: 'notas/2026-12-16-reuniao.md', before: 'a', after: 'b' },
      'DATED_IMMUTABLE',
    ],
    [
      'edit of a dated note that keeps the prefix',
      { ...agent, op: 'edit', path: 'notas/2026-12-16-reuniao.md', before: 'a', after: 'ab' },
      'DATED_IMMUTABLE',
    ],
    [
      'append to dated note',
      {
        ...agent,
        op: 'append',
        path: 'notas/2026-12-16-reuniao.md',
        before: 'a\n',
        after: 'a\nb\n',
      },
      undefined,
    ],
    [
      'create a dated note',
      { ...agent, op: 'write', path: 'notas/2026-12-16-reuniao.md', before: null, after: 'a' },
      undefined,
    ],
    [
      'move a dated note',
      { ...agent, op: 'move', path: 'notas/2026-12-16-reuniao.md', before: 'a', after: 'a' },
      'DATED_IMMUTABLE',
    ],
    [
      'append to raw/ file',
      { ...agent, op: 'append', path: 'raw/2026-12-16-fonte.md', before: 'a\n', after: 'a\nb\n' },
      'RAW_IMMUTABLE',
    ],
    [
      'create a raw/ file',
      { ...agent, op: 'write', path: 'raw/2026-12-16-fonte.md', before: null, after: 'a' },
      undefined,
    ],
    [
      'wiki write without aliases',
      {
        ...agent,
        op: 'write',
        path: 'wiki/projetos/conexo.md',
        before: null,
        after: WIKI_PAGE.replace('aliases: [conexo-alpha]\n', ''),
      },
      'MISSING_FRONTMATTER',
    ],
    [
      'wiki write with all keys',
      { ...agent, op: 'write', path: 'wiki/projetos/conexo.md', before: null, after: WIKI_PAGE },
      undefined,
    ],
    [
      'wiki write with malformed YAML',
      {
        ...agent,
        op: 'write',
        path: 'wiki/projetos/conexo.md',
        before: null,
        after: '---\ntitle: [unclosed\n---\nx',
      },
      'MISSING_FRONTMATTER',
    ],
    [
      'editing an existing Histórico line',
      {
        ...agent,
        op: 'edit',
        path: 'wiki/projetos/conexo.md',
        before: WIKI_PAGE,
        after: WIKI_PAGE.replace('usar Postgres', 'usar MySQL'),
      },
      'HISTORY_APPEND_ONLY',
    ],
    [
      'removing a Histórico line',
      {
        ...agent,
        op: 'write',
        path: 'wiki/projetos/conexo.md',
        before: WIKI_PAGE,
        after: WIKI_PAGE.replace('- 2026-12-05 — lançamento interno.\n', ''),
      },
      'HISTORY_APPEND_ONLY',
    ],
    [
      'adding (superada em …) to a Histórico line',
      {
        ...agent,
        op: 'edit',
        path: 'wiki/projetos/conexo.md',
        before: WIKI_PAGE,
        after: WIKI_PAGE.replace('usar Postgres.', 'usar Postgres. (superada em 2026-12-16)'),
      },
      undefined,
    ],
    [
      'rewriting Estado atual and appending history',
      {
        ...agent,
        op: 'write',
        path: 'wiki/projetos/conexo.md',
        before: WIKI_PAGE,
        after: WIKI_PAGE.replace('Em produção.', 'Pausado.') + '- 2026-12-16 — pausado.\n',
      },
      undefined,
    ],
    [
      'dropping a - [ ] line from tarefas.md',
      {
        ...agent,
        op: 'write',
        path: 'tarefas.md',
        before: TASKS,
        after: TASKS.replace('- [ ] ligar para Ana\n', ''),
      },
      'TASK_REMOVED',
    ],
    [
      'flipping it to - [x]',
      {
        ...agent,
        op: 'edit',
        path: 'tarefas.md',
        before: TASKS,
        after: TASKS.replace('- [ ] ligar', '- [x] ligar'),
      },
      undefined,
    ],
    [
      'cancelling it as - [-] … ❌ date (reason)',
      {
        ...agent,
        op: 'edit',
        path: 'tarefas.md',
        before: TASKS,
        after: TASKS.replace(
          '- [ ] ligar para Ana',
          '- [-] ligar para Ana ❌ 2026-12-24 (desisti)',
        ),
      },
      undefined,
    ],
    [
      'cancelling while rewriting the text',
      {
        ...agent,
        op: 'edit',
        path: 'tarefas.md',
        before: TASKS,
        after: TASKS.replace(
          '- [ ] ligar para Ana',
          '- [-] ligar para Bia ❌ 2026-12-24 (desisti)',
        ),
      },
      'TASK_REMOVED',
    ],
    [
      'cancelling with an empty reason',
      {
        ...agent,
        op: 'edit',
        path: 'tarefas.md',
        before: TASKS,
        after: TASKS.replace('- [ ] ligar para Ana', '- [-] ligar para Ana ❌ 2026-12-24 ( )'),
      },
      'TASK_REMOVED',
    ],
    [
      'rewriting the reason of a cancelled line',
      {
        ...agent,
        op: 'edit',
        path: 'tarefas.md',
        before: `${TASKS}- [-] velha ❌ 2026-12-24 (x)\n`,
        after: `${TASKS}- [-] velha ❌ 2026-12-24 (outro)\n`,
      },
      'TASK_REMOVED',
    ],
    [
      'reopening a done line',
      {
        ...agent,
        op: 'edit',
        path: 'tarefas.md',
        before: `${TASKS}- [x] feita ✅ 2026-12-20\n`,
        after: `${TASKS}- [ ] feita\n`,
      },
      'TASK_REMOVED',
    ],
    [
      'a ❌ suffix on an open line does not hide a rewrite',
      {
        ...agent,
        op: 'edit',
        path: 'tarefas.md',
        before: TASKS,
        after: TASKS.replace('- [ ] ligar para Ana', '- [ ] ligar para Ana ❌ 2026-12-24 (x)'),
      },
      'TASK_REMOVED',
    ],
    [
      'appending text after an existing done line keeps it',
      {
        ...agent,
        op: 'edit',
        path: 'tarefas.md',
        before: `${TASKS}- [x] feita ✅ 2026-12-20\n`,
        after: `${TASKS}- [x] feita ✅ 2026-12-20\n- [ ] nova\n`,
      },
      undefined,
    ],
    [
      'dropping a cancelled line',
      {
        ...agent,
        op: 'edit',
        path: 'tarefas.md',
        before: `${TASKS}- [-] velha ❌ 2026-12-24 (x)\n`,
        after: TASKS,
      },
      'TASK_REMOVED',
    ],
    [
      'server may rewrite tasks',
      { actor: 'server', op: 'task', path: 'tarefas.md', before: TASKS, after: '# Tarefas\n' },
      undefined,
    ],
    [
      'approved-context append without confirmation',
      {
        ...agent,
        op: 'append',
        path: 'contexto-aprovado.md',
        before: '# C\n',
        after: '# C\n- fato\n',
      },
      'CONFIRMATION_REQUIRED',
    ],
    [
      'approved-context append with confirmation',
      {
        ...agent,
        op: 'append',
        path: 'contexto-aprovado.md',
        before: '# C\n',
        after: '# C\n- fato\n',
        confirmation: 'sim, pode anotar',
      },
      undefined,
    ],
    [
      'approved-context rewrite',
      {
        ...agent,
        op: 'write',
        path: 'contexto-aprovado.md',
        before: '# C\n- a\n',
        after: '# C\n- b\n',
        confirmation: 'ok',
      },
      'APPROVED_CONTEXT_APPEND_ONLY',
    ],
    [
      'agent writing log.md',
      { ...agent, op: 'append', path: 'log.md', before: '# Log\n', after: '# Log\nx\n' },
      'LOG_SERVER_ONLY',
    ],
    [
      'server writing log.md',
      { actor: 'server', op: 'append', path: 'log.md', before: '# Log\n', after: '# Log\nx\n' },
      undefined,
    ],
    [
      'content with sk-ant-api03-…',
      {
        ...agent,
        op: 'append',
        path: 'inbox.md',
        before: INBOX,
        after: INBOX + '- key sk-ant-api03-AbCdEfGhIjKlMnOpQrStUvWx\n',
      },
      'CREDENTIAL_DETECTED',
    ],
    [
      'content with CPF and CNPJ',
      {
        ...agent,
        op: 'append',
        path: 'inbox.md',
        before: INBOX,
        after: INBOX + '- CPF 123.456.789-09, CNPJ 12.345.678/0001-95, tel +55 11 98765-4321\n',
      },
      undefined,
    ],
    [
      'senha: hunter22',
      {
        ...agent,
        op: 'append',
        path: 'inbox.md',
        before: INBOX,
        after: INBOX + '- senha: hunter22\n',
      },
      'CREDENTIAL_DETECTED',
    ],
    [
      'a credential already present before is not re-flagged',
      {
        ...agent,
        op: 'append',
        path: 'inbox.md',
        before: INBOX + '- senha: hunter22\n',
        after: INBOX + '- senha: hunter22\n- outra coisa\n',
      },
      undefined,
    ],
  ])('%s', (_name, input, expected) => {
    expect(codeOf(input)).toBe(expected);
  });
});

describe('scanCredentials', async () => {
  const { scanCredentials } = await import('../../src/vault/secrets.js');
  test.each([
    ['AKIAIOSFODNN7EXAMPLE', 'aws'],
    ['ghp_' + 'a'.repeat(36), 'github'],
    ['github_pat_' + 'a'.repeat(30), 'github'],
    ['xoxb-1234567890-abcdef', 'slack'],
    [
      'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U',
      'jwt',
    ],
    ['-----BEGIN RSA PRIVATE KEY-----', 'private-key'],
    ['4111 1111 1111 1111', 'card'],
    ['api_key = abcdef123456', 'secret-field'],
    ['Password: correcthorse', 'secret-field'],
  ])('%s is detected as %s', (text, kind) => {
    const hits = scanCredentials(`texto ${text} fim`);
    expect(hits.map((h) => h.kind)).toContain(kind);
    expect(hits[0].excerpt).toMatch(/…$/);
    expect(hits[0].excerpt.length).toBeLessThanOrEqual(5);
  });

  test('a 16-digit Luhn-valid card is detected, a Luhn-invalid one passes', () => {
    expect(scanCredentials('cartão 4111-1111-1111-1111')).toHaveLength(1);
    expect(scanCredentials('número 4111-1111-1111-1112')).toHaveLength(0);
  });

  test('personal data passes', () => {
    expect(
      scanCredentials(
        'CPF 123.456.789-09 RG 12.345.678-9 CNPJ 12.345.678/0001-95 tel (11) 98765-4321 +55 11 98765-4321 CEP 01310-100',
      ),
    ).toEqual([]);
    expect(scanCredentials('senha guardada no 1Password')).toEqual([]);
  });
});

test('removedInboxItems returns the removed line text', () => {
  expect(removedInboxItems(INBOX, '# Inbox\n\n- [2026-12-16 11:00] ideia B\n')).toEqual([
    '[2026-12-16 10:00] ideia A',
  ]);
  expect(removedInboxItems(INBOX, INBOX)).toEqual([]);
});

describe('markdown', () => {
  test('parseNote tolerates CRLF', () => {
    const n = parseNote(WIKI_PAGE.replace(/\n/g, '\r\n'));
    expect(n.data.title).toBe('Conexo');
    expect(n.malformed).toBeFalsy();
  });

  test('parseNote flags malformed YAML instead of throwing', () => {
    const n = parseNote('---\ntitle: [unclosed\n---\nbody');
    expect(n.malformed).toBe(true);
    expect(n.data).toEqual({});
  });

  test('sectionLines returns the lines of one section', () => {
    expect(sectionLines(WIKI_PAGE, '## Histórico').filter(Boolean)).toEqual([
      '- 2026-12-01 — decidimos usar Postgres.',
      '- 2026-12-05 — lançamento interno.',
    ]);
  });
});

test('JavaScript frontmatter is never evaluated', () => {
  const g = globalThis as { __mimirPwned?: number };
  const n = parseNote('---js\n(globalThis.__mimirPwned = 1, { title: "x" })\n---\nbody');
  expect(g.__mimirPwned).toBeUndefined();
  expect(n.data).toEqual({});
  const m = parseNote('---javascript\n(globalThis.__mimirPwned = 2, {})\n---\nbody');
  expect(g.__mimirPwned).toBeUndefined();
  expect(m.malformed).toBe(true);
});

test('a new credential sharing its first chars with an old one is still detected', () => {
  expect(
    codeOf({
      actor: 'agent',
      op: 'write',
      path: 'inbox.md',
      before: INBOX + '- senha: hunter22\n',
      after: INBOX + '- senha: hunter99\n',
    }),
  ).toBe('CREDENTIAL_DETECTED');
});
