import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import * as z from 'zod';
import { RuleViolation } from '../vault/errors.js';
import { wrapUntrusted } from '../vault/search.js';
import type { Vault, WriteResult } from '../vault/vault.js';

export const DRAFT_PREFIX = '[draft — not a fact]';

const ok = (text: string): CallToolResult => ({ content: [{ type: 'text', text }] });

const written = (r: WriteResult) => ok(`ok: ${r.path} (commit ${r.commit.slice(0, 7)})`);

/** Runs a tool body; rule violations become `isError` results the agent can act on. */
async function guarded(fn: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof RuleViolation) {
      const text = `${err.code}: ${err.message}${err.hint ? `\nhint: ${err.hint}` : ''}`;
      return { isError: true, content: [{ type: 'text', text }] };
    }
    process.stderr.write(
      `${JSON.stringify({ ts: new Date().toISOString(), level: 'error', msg: 'tool failed', error: String(err) })}\n`,
    );
    return {
      isError: true,
      content: [{ type: 'text', text: 'INTERNAL_ERROR: the server failed to complete this call' }],
    };
  }
}

const summary = z
  .string()
  .min(1)
  .max(200)
  .describe('One-line summary of the change, written to the vault log and commit message.');
const notePath = z
  .string()
  .min(1)
  .describe('Vault-relative path, kebab-case ASCII ending in .md, e.g. wiki/people/joao-avila.md');

export function registerTools(server: McpServer, vault: Vault): void {
  const { roles } = vault.cfg;

  server.registerTool(
    'read_index',
    {
      description:
        'Start here. Call before answering anything about the user, their people, projects, decisions or past notes, and before creating any page. Returns index.md (one line per wiki page) and the most recent log lines.',
      inputSchema: {
        log_lines: z
          .number()
          .int()
          .min(0)
          .max(200)
          .optional()
          .describe('How many recent log lines (default 20).'),
      },
      annotations: { readOnlyHint: true },
    },
    ({ log_lines }) =>
      guarded(async () => {
        const { index, recentLog } = await vault.readIndex(log_lines ?? 20);
        return ok(`${index.trimEnd()}\n\n--- recent log ---\n${recentLog.join('\n') || '(empty)'}`);
      }),
  );

  server.registerTool(
    'search',
    {
      description:
        'Use to find pages and notes by words, names or aliases before answering or before creating a page. Literal, case-insensitive full-text search over the vault (trash excluded); returns path:line and 2 lines of context.',
      inputSchema: {
        query: z.string().min(1).describe('Words to find (literal text, case-insensitive).'),
        folder: z.string().optional().describe(`Limit to a folder, e.g. ${roles.wiki}/`),
        tag: z.string().optional().describe('Only pages whose frontmatter tags include this tag.'),
        max_results: z.number().int().min(1).max(100).optional().describe('Default 20.'),
      },
      annotations: { readOnlyHint: true },
    },
    ({ query, folder, tag, max_results }) =>
      guarded(async () => {
        const hits = await vault.search({ query, folder, tag, maxResults: max_results });
        if (hits.length === 0) return ok('No results.');
        return ok(
          hits
            .map((h) => `${h.path}:${h.line}${h.draft ? ` ${DRAFT_PREFIX}` : ''}\n${h.snippet}`)
            .join('\n\n'),
        );
      }),
  );

  server.registerTool(
    'read_note',
    {
      description:
        'Read one or more notes in full, by path (from read_index or search). Cite these paths in your answer.',
      inputSchema: {
        paths: z.array(z.string().min(1)).min(1).max(20).describe('Vault-relative paths.'),
      },
      annotations: { readOnlyHint: true },
    },
    ({ paths }) =>
      guarded(async () => {
        const notes = await vault.read(paths);
        return ok(
          notes
            .map((n) => {
              if (n.missing) return `=== ${n.path}: NOT_FOUND ===`;
              let body = n.content;
              if (n.trust === 'untrusted') body = wrapUntrusted(body);
              if (n.draft) body = `${DRAFT_PREFIX}\n${body}`;
              return `=== ${n.path} ===\n${body}`;
            })
            .join('\n\n'),
        );
      }),
  );

  server.registerTool(
    'write_note',
    {
      description: `Create a page or replace a whole page. Keep one page per person, project or topic (e.g. ${roles.wiki}/<folder>/<name>.md) — never put several people or projects in one file. Search first: never create a page that already exists under another name or alias, and add the new page to ${roles.index}. Wiki pages need frontmatter (title, type, tags, created, updated, aliases); dated notes can only be created, raw/ sources are immutable, credentials are refused.`,
      inputSchema: {
        path: notePath,
        content: z.string().describe('Full Markdown content.'),
        summary,
      },
    },
    ({ path, content, summary: s }) =>
      guarded(async () => written(await vault.write(path, content, s))),
  );

  server.registerTool(
    'edit_note',
    {
      description:
        'Replace an exact piece of text in a note (must occur exactly once). Use for small changes such as updating the current state; history lines may only gain the superseded marker.',
      inputSchema: {
        path: notePath,
        old_text: z.string().min(1).describe('Exact text to replace, copied from read_note.'),
        new_text: z.string().describe('Replacement text (empty to remove).'),
        summary,
      },
    },
    ({ path, old_text, new_text, summary: s }) =>
      guarded(async () => written(await vault.edit(path, old_text, new_text, s))),
  );

  server.registerTool(
    'append',
    {
      description: `Add text to the end of a note, or to the end of a named section such as the history section. Use for dated history entries, additions to dated notes, and ${roles.approvedContext} (which requires "confirmation": the user's literal sentence).`,
      inputSchema: {
        path: notePath,
        text: z.string().min(1),
        section: z
          .string()
          .optional()
          .describe('Heading of the section to append to, e.g. "## History".'),
        confirmation: z
          .string()
          .optional()
          .describe(
            `Required for ${roles.approvedContext}: the user's literal words confirming the fact.`,
          ),
        summary,
      },
    },
    ({ path, text, section, confirmation, summary: s }) =>
      guarded(async () =>
        written(await vault.append(path, text, { summary: s, section, confirmation })),
      ),
  );

  server.registerTool(
    'capture',
    {
      description: `Last resort for "note this" / "remember" / "anota": appends a timestamped line to ${roles.inbox}. Prefer filing the information in its own page (one page per person, project or topic: search, then append/edit_note or write_note). Use capture only when it doesn't belong to any single page or you truly have no time; never as the default.`,
      inputSchema: { text: z.string().min(1).max(4000) },
    },
    ({ text }) => guarded(async () => written(await vault.capture(text))),
  );

  server.registerTool(
    'list_tasks',
    {
      description: `List tasks from ${roles.tasks} (open ones by default; include_done also lists done [x] and cancelled [-] ones). Use when the user asks what is pending or due.`,
      inputSchema: {
        due_before: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional()
          .describe('Only tasks due before this date (YYYY-MM-DD).'),
        include_done: z.boolean().optional(),
      },
      annotations: { readOnlyHint: true },
    },
    ({ due_before, include_done }) =>
      guarded(async () => {
        const tasks = await vault.listTasks({ dueBefore: due_before, includeDone: include_done });
        if (tasks.length === 0) return ok('No tasks.');
        return ok(
          tasks
            .map(
              (t) =>
                `${t.cancelled ? '[-]' : t.done ? '[x]' : '[ ]'} ${t.text}${t.due ? ` 📅 ${t.due}` : ''}${t.cancelled ? ` ❌${t.reason ? ` (${t.reason})` : ''}` : ''} (line ${t.line})`,
            )
            .join('\n'),
        );
      }),
  );

  server.registerTool(
    'update_task',
    {
      description: `Create a task, mark one done, or cancel one in ${roles.tasks}. Tasks are never deleted or rewritten: complete turns "- [ ]" into "- [x]" and adds ✅ and the date; cancel (for a task that will not be done: dropped, postponed indefinitely, superseded) turns it into "- [-]" and adds ❌, the date and the reason. Never mark a task done that was not done.`,
      inputSchema: {
        action: z.enum(['create', 'complete', 'cancel']),
        text: z.string().optional().describe('Task text (create).'),
        due: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional()
          .describe('Due date YYYY-MM-DD (create).'),
        match: z
          .string()
          .optional()
          .describe('Words that identify exactly one open task (complete, cancel).'),
        reason: z
          .string()
          .max(500)
          .optional()
          .describe('Why the task will not be done (cancel; required). Kept on the task line.'),
      },
    },
    ({ action, text, due, match, reason }) =>
      guarded(async () => {
        if (action === 'create') {
          if (!text?.trim())
            throw new RuleViolation('NOT_FOUND', '"text" is required to create a task');
          return written(await vault.updateTask({ action, text, due }));
        }
        if (!match?.trim())
          throw new RuleViolation('NOT_FOUND', `"match" is required to ${action} a task`);
        if (action === 'cancel') {
          if (!reason?.trim())
            throw new RuleViolation('NOT_FOUND', '"reason" is required to cancel a task');
          return written(await vault.updateTask({ action, match, reason }));
        }
        return written(await vault.updateTask({ action, match }));
      }),
  );

  server.registerTool(
    'move_note',
    {
      description: `Rename or move a non-dated page. This is the only way to delete: move it to "${roles.trash}". Update links and ${roles.index} afterwards.`,
      inputSchema: {
        from: notePath,
        to: z.string().min(1).describe(`New path, or "${roles.trash}" to discard.`),
        summary,
      },
    },
    ({ from, to, summary: s }) => guarded(async () => written(await vault.move(from, to, s))),
  );

  server.registerTool(
    'lint',
    {
      description:
        'Mechanical health check of the vault, without editing: broken [[links]], orphan pages, pages missing from the index, numbers without dates, overdue or idle tasks, bad names, missing frontmatter. Returns a JSON report.',
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    () => guarded(async () => ok(JSON.stringify(await vault.lint(), null, 2))),
  );
}
