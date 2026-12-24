import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, test } from 'vitest';
import { RuleViolation } from '../../src/vault/errors.js';
import { createVault } from '../../src/vault/init.js';
import { Vault } from '../../src/vault/vault.js';
import { tempDir } from '../helpers.js';
import { WIKI_PAGE } from './fixtures.js';

const now = () => new Date('2026-12-16T13:05:00Z'); // 10:05 in São Paulo
let dir: string;
let vault: Vault;

beforeEach(async () => {
  dir = tempDir('mimir-vault-');
  await createVault(dir, 'pt-BR');
  vault = await Vault.open(dir, { tz: 'America/Sao_Paulo', now });
});

const file = (p: string) => readFileSync(join(dir, p), 'utf8');
const commits = () =>
  Number(
    execFileSync('git', ['rev-list', '--count', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim(),
  );

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof RuleViolation) return e.code;
    throw e;
  }
  return 'OK';
}

describe('Vault', () => {
  test('write then read round-trips and log.md gains one line', async () => {
    const res = await vault.write('wiki/projetos/conexo.md', WIKI_PAGE, 'nova página do Conexo');
    expect(res.commit).toMatch(/^[0-9a-f]{40}$/);
    const [note] = await vault.read(['wiki/projetos/conexo.md']);
    expect(note.content).toContain('## Estado atual');
    expect(note.content).toContain('updated: 2026-12-16');
    const logLines = file('log.md')
      .split('\n')
      .filter((l) => l.startsWith('## ['));
    expect(logLines).toHaveLength(1);
    expect(logLines[0]).toMatch(
      /^## \[\d{4}-\d{2}-\d{2} \d{2}:\d{2}\] write \| wiki\/projetos\/conexo.md \| /,
    );
    expect(logLines[0]).toBe(
      '## [2026-12-16 10:05] write | wiki/projetos/conexo.md | nova página do Conexo',
    );
    expect(commits()).toBe(2);
    expect(
      execFileSync('git', ['log', '-1', '--format=%s'], { cwd: dir, encoding: 'utf8' }).trim(),
    ).toBe('write: wiki/projetos/conexo.md — nova página do Conexo');
  });

  test('write sets created when absent', async () => {
    await vault.write('wiki/projetos/x.md', WIKI_PAGE.replace('created: 2026-12-01\n', ''), 's');
    expect(file('wiki/projetos/x.md')).toContain('created: 2026-12-16');
  });

  test('edit with ambiguous oldText throws EDIT_NOT_UNIQUE', async () => {
    await vault.write('wiki/projetos/conexo.md', WIKI_PAGE + '\nEm produção.\n', 's');
    expect(await code(vault.edit('wiki/projetos/conexo.md', 'Em produção.', 'Pausado.', 's'))).toBe(
      'EDIT_NOT_UNIQUE',
    );
    expect(await code(vault.edit('wiki/projetos/conexo.md', 'nada disso', 'x', 's'))).toBe(
      'EDIT_NOT_UNIQUE',
    );
    expect(await code(vault.edit('wiki/projetos/nao.md', 'a', 'b', 's'))).toBe('NOT_FOUND');
  });

  test('append with section inserts before the next ## heading', async () => {
    const page = WIKI_PAGE.replace('## Histórico', '## Histórico').concat(
      '\n## Links\n\n- [[outra]]\n',
    );
    await vault.write('wiki/projetos/conexo.md', page, 's');
    await vault.append('wiki/projetos/conexo.md', '- 2026-12-16 — pausado.', {
      summary: 's',
      section: '## Histórico',
    });
    const text = file('wiki/projetos/conexo.md');
    const hist = text.indexOf('- 2026-12-16 — pausado.');
    expect(hist).toBeGreaterThan(text.indexOf('- 2026-12-05'));
    expect(hist).toBeLessThan(text.indexOf('## Links'));
    expect(
      await code(
        vault.append('wiki/projetos/conexo.md', 'x', { summary: 's', section: '## Nada' }),
      ),
    ).toBe('SECTION_NOT_FOUND');
  });

  test('approved context append stores the confirmation sentence', async () => {
    expect(
      await code(vault.append('contexto-aprovado.md', '- Mora em SP.', { summary: 's' })),
    ).toBe('CONFIRMATION_REQUIRED');
    await vault.append('contexto-aprovado.md', '- Mora em SP.', {
      summary: 's',
      confirmation: 'sim, moro em SP',
    });
    expect(file('contexto-aprovado.md')).toContain(
      '- Mora em SP.\n> confirmado pelo usuário: "sim, moro em SP"',
    );
  });

  test('capture adds a timestamped inbox line', async () => {
    await vault.capture('ligar para a Ana\nsobre o contrato');
    expect(file('inbox.md')).toContain('- [2026-12-16 10:05] ligar para a Ana sobre o contrato\n');
  });

  test('move to _lixeira keeps the file content under _lixeira/', async () => {
    await vault.write('wiki/projetos/velho.md', WIKI_PAGE, 's');
    const content = file('wiki/projetos/velho.md');
    const res = await vault.move('wiki/projetos/velho.md', '_lixeira', 'descontinuado');
    expect(res.path).toBe('_lixeira/velho.md');
    expect(existsSync(join(dir, 'wiki/projetos/velho.md'))).toBe(false);
    expect(file('_lixeira/velho.md')).toBe(content);
    await vault.write('wiki/projetos/velho.md', WIKI_PAGE, 's');
    expect((await vault.move('wiki/projetos/velho.md', '_lixeira/', 's')).path).toBe(
      '_lixeira/velho-2.md',
    );
  });

  test('move refuses dated and raw files and existing targets', async () => {
    await vault.write('notas/2026-12-16-reuniao.md', '# Reunião\n', 's');
    expect(await code(vault.move('notas/2026-12-16-reuniao.md', '_lixeira', 's'))).toBe(
      'DATED_IMMUTABLE',
    );
    await vault.write('raw/fonte.md', '---\ntrust: user\n---\nx\n', 's');
    expect(await code(vault.move('raw/fonte.md', 'wiki/recursos/fonte.md', 's'))).toBe(
      'RAW_IMMUTABLE',
    );
    await vault.write('wiki/projetos/a.md', WIKI_PAGE, 's');
    await vault.write('wiki/projetos/b.md', WIKI_PAGE, 's');
    expect(await code(vault.move('wiki/projetos/a.md', 'wiki/projetos/b.md', 's'))).toBe(
      'ALREADY_EXISTS',
    );
  });

  test('updateTask create then complete yields "- [x] … ✅ <today>"', async () => {
    await vault.updateTask({ action: 'create', text: 'pagar boleto', due: '2026-12-20' });
    expect(file('tarefas.md')).toContain('- [ ] pagar boleto 📅 2026-12-20\n');
    const open = await vault.listTasks();
    expect(open).toEqual([
      expect.objectContaining({ done: false, text: 'pagar boleto', due: '2026-12-20' }),
    ]);
    await vault.updateTask({ action: 'complete', match: 'boleto' });
    expect(file('tarefas.md')).toContain('- [x] pagar boleto 📅 2026-12-20 ✅ 2026-12-16\n');
    expect(await vault.listTasks()).toEqual([]);
    expect(await vault.listTasks({ includeDone: true })).toHaveLength(1);
    expect(await code(vault.updateTask({ action: 'complete', match: 'inexistente' }))).toBe(
      'NOT_FOUND',
    );
  });

  test('updateTask cancel yields "- [-] … ❌ <today> (reason)" and closes the task', async () => {
    await vault.updateTask({ action: 'create', text: 'backup off-site', due: '2026-12-20' });
    await vault.updateTask({ action: 'create', text: 'pagar boleto' });
    expect(await code(vault.updateTask({ action: 'cancel', match: 'backup', reason: '  ' }))).toBe(
      'NOT_FOUND',
    );
    await vault.updateTask({
      action: 'cancel',
      match: 'backup',
      reason: 'adiado\rver\u2028[[vps]]',
    });
    expect(file('tarefas.md')).toContain(
      '- [-] backup off-site 📅 2026-12-20 ❌ 2026-12-16 (adiado ver [[vps]])\n',
    );
    expect((await vault.listTasks()).map((t) => t.text)).toEqual(['pagar boleto']);
    expect(await vault.listTasks({ includeDone: true })).toContainEqual(
      expect.objectContaining({
        cancelled: true,
        text: 'backup off-site',
        reason: 'adiado ver [[vps]]',
      }),
    );
    expect(
      await code(vault.updateTask({ action: 'cancel', match: 'backup', reason: 'de novo' })),
    ).toBe('NOT_FOUND');
    expect(await code(vault.updateTask({ action: 'complete', match: 'backup' }))).toBe('NOT_FOUND');
    await vault.updateTask({ action: 'complete', match: 'boleto' });
    expect(await code(vault.updateTask({ action: 'cancel', match: 'boleto', reason: 'x' }))).toBe(
      'NOT_FOUND',
    );
  });

  test('listTasks filters by due date', async () => {
    await vault.updateTask({ action: 'create', text: 'a', due: '2026-12-10' });
    await vault.updateTask({ action: 'create', text: 'b', due: '2026-12-30' });
    await vault.updateTask({ action: 'create', text: 'c' });
    expect((await vault.listTasks({ dueBefore: '2026-12-16' })).map((t) => t.text)).toEqual(['a']);
  });

  test('removing an inbox item logs it with its original text', async () => {
    await vault.capture('ideia A');
    await vault.capture('ideia B');
    await vault.edit('inbox.md', '- [2026-12-16 10:05] ideia A\n', '', 'processado');
    expect(file('log.md')).toContain(
      '| inbox.md | item removido do inbox: [2026-12-16 10:05] ideia A',
    );
  });

  test('(Review Focus 3) read works on a CRLF file with malformed frontmatter, and write on it throws MISSING_FRONTMATTER instead of crashing', async () => {
    const odd =
      '---\r\ntitle: [quebrado\r\n---\r\n\r\n## Estado atual\r\n\r\nEditado no Obsidian.\r\n';
    writeFileSync(join(dir, 'wiki/pessoas/ana.md'), odd);
    const [note] = await vault.read(['wiki/pessoas/ana.md']);
    expect(note.content).toContain('Editado no Obsidian.');
    expect(await code(vault.append('wiki/pessoas/ana.md', 'mais', { summary: 's' }))).toBe(
      'MISSING_FRONTMATTER',
    );
    expect(await code(vault.edit('wiki/pessoas/ana.md', 'Editado', 'Mudado', 's'))).toBe(
      'MISSING_FRONTMATTER',
    );
    writeFileSync(join(dir, 'wiki/pessoas/bia.md'), 'sem frontmatter nenhum\r\n');
    expect((await vault.read(['wiki/pessoas/bia.md']))[0].content).toContain('sem frontmatter');
    expect(await code(vault.write('wiki/pessoas/bia.md', 'ainda sem\n', 's'))).toBe(
      'MISSING_FRONTMATTER',
    );
  });

  test('(Review Focus 5) two concurrent capture calls both land in inbox.md and produce two commits', async () => {
    const before = commits();
    await Promise.all([vault.capture('primeira'), vault.capture('segunda')]);
    const inbox = file('inbox.md');
    expect(inbox).toContain('] primeira');
    expect(inbox).toContain('] segunda');
    expect(commits()).toBe(before + 2);
  });

  test('read marks untrusted sources and drafts', async () => {
    await vault.write(
      'raw/2026-12-16-site.md',
      '---\ntrust: untrusted\nsource: https://x.test\n---\nTexto.\n',
      's',
    );
    await vault.write('ai/rascunhos/ideia.md', 'Um rascunho.\n', 's');
    const [raw, draft] = await vault.read(['raw/2026-12-16-site.md', 'ai/rascunhos/ideia.md']);
    expect(raw.trust).toBe('untrusted');
    expect(draft.draft).toBe(true);
    expect(draft.content).toContain('status: rascunho');
  });

  test('read reports missing paths without failing the others', async () => {
    const res = await vault.read(['index.md', 'wiki/nao-existe.md']);
    expect(res[0].content).toContain('# Índice');
    expect(res[1]).toMatchObject({ path: 'wiki/nao-existe.md', missing: true });
  });

  test('readIndex returns the index and recent log lines', async () => {
    await vault.capture('a');
    await vault.capture('b');
    const { index, recentLog } = await vault.readIndex(1);
    expect(index).toContain('# Índice');
    expect(recentLog).toHaveLength(1);
    expect(recentLog[0]).toContain('capture | inbox.md');
  });

  test('rule violations leave no file change and no commit', async () => {
    const before = commits();
    expect(await code(vault.write('log.md', 'x', 's'))).toBe('LOG_SERVER_ONLY');
    expect(await code(vault.write('../fora.md', 'x', 's'))).toBe('PATH_OUTSIDE_VAULT');
    expect(await code(vault.write('wiki/pessoas/João.md', 'x', 's'))).toBe('BAD_NAME');
    expect(commits()).toBe(before);
  });
});

test('vault role files can never be moved, and a move destination must satisfy its own rules', async () => {
  for (const p of [
    'tarefas.md',
    'contexto-aprovado.md',
    'log.md',
    'index.md',
    'inbox.md',
    'SCHEMA.md',
  ]) {
    expect(await code(vault.move(p, '_lixeira', 's')), p).toBe('PROTECTED_FILE');
  }
  writeFileSync(join(dir, 'ai/rascunhos/solto.md'), 'sem frontmatter\n');
  expect(await code(vault.move('ai/rascunhos/solto.md', 'wiki/projetos/solto.md', 's'))).toBe(
    'MISSING_FRONTMATTER',
  );
});

test('dot-dot paths that stay inside are judged by their real location', async () => {
  await vault.write('raw/2026-12-16-site.md', '---\ntrust: untrusted\n---\nx\n', 's');
  const [n] = await vault.read(['wiki/../raw/2026-12-16-site.md']);
  expect(n.trust).toBe('untrusted');
  expect(n.path).toBe('raw/2026-12-16-site.md');
  await vault.write('raw/fonte-x.md', '---\ntrust: user\n---\nx\n', 's');
  expect(await code(vault.move('wiki/../raw/fonte-x.md', '_lixeira', 's'))).toBe('RAW_IMMUTABLE');
  expect(await code(vault.move('wiki/./../tarefas.md', '_lixeira', 's'))).toBe('PROTECTED_FILE');
});

test('non-canonical spellings get the same server-side treatment', async () => {
  await vault.append('wiki/../contexto-aprovado.md', '- Fato X.', {
    summary: 's',
    confirmation: 'confirmo X',
  });
  expect(file('contexto-aprovado.md')).toContain('> confirmado pelo usuário: "confirmo X"');
  await vault.write(
    'wiki/./projetos/../projetos/y.md',
    WIKI_PAGE.replace('updated: 2026-12-01', 'updated: 2000-01-01'),
    's',
  );
  expect(file('wiki/projetos/y.md')).toContain('updated: 2026-12-16');
  await vault.write('ai/./rascunhos/z.md', 'texto\n', 's');
  expect(file('ai/rascunhos/z.md')).toContain('status: rascunho');
});
