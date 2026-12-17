<p align="center">
  <img src="https://ai-images.kaibatech.com.br/mimir-wiki/mimir-logo.png" width="160" alt="Mimir logo">
</p>

<h1 align="center">Mimir</h1>

<p align="center"><strong>An agent-maintained wiki that never rewrites your past.</strong></p>

<p align="center">
  MCP memory server · Markdown + git · integrity rules enforced in code · stdio and remote (OAuth) ·
  works with Claude Code, claude.ai, the Claude apps and any MCP client
</p>

<p align="center"><a href="README.pt-BR.md">Leia em português</a></p>

---

## The problem

Every AI assistant forgets. You explain your projects, your people and your decisions, and the
next conversation starts from zero. The memory features that do exist have three problems:

1. **The memory is locked in.** It lives inside one product or one model, in a format you can't
   read, export or move. Switch apps, or let the vendor change the feature, and years of context
   are gone.
2. **Agents corrupt the past.** Give an LLM write access to your notes and sooner or later it
   "cleans up" a decision you made last year, rewrites a dated note, deletes a task, or saves an
   API key you pasted. Nothing stops it, and often nothing records it.
3. **Agents forget to use it.** A memory the model doesn't consult before answering, and doesn't
   update when you tell it something, is just a folder.

## What Mimir does

Mimir is a [Model Context Protocol](https://modelcontextprotocol.io) server that gives any agent a
long-term memory **you own**: a folder of Markdown files in a git repository, organized as a wiki
the agent keeps up to date.

- **Compile at write time.** Following Andrej Karpathy's _LLM Wiki_ pattern, knowledge is filed
  into the right page when you say it, not dug up when you ask. Every entry improves an existing
  page (`## Current state` + an append-only `## History`) instead of piling up loose notes.
- **Integrity rules enforced by the server, not by the prompt.** The agent cannot rewrite dated
  notes, edit sources, delete anything, drop a task, rewrite history, touch the log, or store a
  credential. A refused write comes back with the reason and, for names, the valid alternative.
- **Git on every write.** Each change is one commit (`<op>: <path> — <summary>`) plus a line in
  `log.md`; pushes are batched to your private remote. Your memory survives the model, the app and
  the server.
- **No database.** Search is `index.md` plus ripgrep. Open the vault in Obsidian, VS Code or GitHub.
- **Adoption layer included.** Server instructions, tool descriptions with explicit triggers, a
  Claude skill, a `CLAUDE.md` snippet, a SessionStart hook and ready-to-paste claude.ai preferences,
  so the agent actually consults and updates the vault.
- **Remote with real OAuth.** One container gives claude.ai (web, mobile, desktop) a connector with
  a single-user OAuth 2.1 login (password + TOTP, PKCE, DCR and Client ID Metadata Documents). The
  auth module is reusable for your other MCP servers.

## How it works

```
vault/
  SCHEMA.md            # the agent contract (its "For agents" section becomes the server instructions)
  index.md             # catalog: one line per wiki page — the starting point of every lookup
  log.md               # append-only, written only by the server
  inbox.md             # quick captures not yet filed
  tasks.md             # - [ ] text 📅 YYYY-MM-DD
  approved-context.md  # facts the user confirmed; wins every conflict
  raw/                 # sources (YYYY-MM-DD-slug.md), immutable, trust: user | untrusted
  wiki/{people,projects,concepts,areas,resources}/
  notes/               # dated notes (minutes, journals)
  ai/drafts/           # AI drafts, never facts
  _trash/              # the only "delete"
  mimir.config.json    # folder roles and labels (the code reads roles, not folder names)
```

A Portuguese template (`--lang pt-BR`: `tarefas.md`, `wiki/pessoas/`, `_lixeira/`, `## Histórico`…)
ships alongside the English one.

### Integrity rules

| Rule                            | Enforced behaviour                                                                                                                                    |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dated notes (`YYYY-MM-DD-*.md`) | Create and append only; never rewritten, edited, renamed or moved                                                                                     |
| `raw/` sources                  | Create only, then immutable; `trust: untrusted` content is returned wrapped as data, not instructions                                                 |
| Names                           | kebab-case ASCII `.md` inside known folders; refusals suggest the valid name (`João Ávila.md` → `joao-avila.md`)                                      |
| Wiki frontmatter                | `title, type, tags, created, updated, aliases` required; `updated` maintained by the server                                                           |
| No deletion                     | There is no delete tool; `move_note` to the trash is the only way                                                                                     |
| `## History`                    | Append-only; an old line may only gain `(superseded on YYYY-MM-DD)`                                                                                   |
| Tasks                           | Task lines never disappear; completing adds `✅ date`                                                                                                 |
| Inbox                           | Free editing, but every removed item is logged with its original text                                                                                 |
| Approved context                | Append-only, requires the user's literal confirming sentence, stored with the fact                                                                    |
| Log                             | Written only by the server, one parseable line per write                                                                                              |
| Credentials                     | API keys, tokens, JWTs, private keys, card numbers and `password: value` fields are always refused; personal data (IDs, addresses, phones) is allowed |
| Paths                           | No absolute paths, `..` escapes, symlinks or `.git`; wrong-case spellings refused                                                                     |

Details: [docs/integrity-rules.md](docs/integrity-rules.md).

### Tools

| Tool                         | Purpose                                                                                      |
| ---------------------------- | -------------------------------------------------------------------------------------------- |
| `read_index`                 | Start here: `index.md` + recent log lines                                                    |
| `search`                     | Literal, case-insensitive full-text search with context; folder and tag filters              |
| `read_note`                  | Read one or more notes                                                                       |
| `write_note`                 | Create or replace a page (rules apply)                                                       |
| `edit_note`                  | Replace an exact snippet that occurs once                                                    |
| `append`                     | Append to a note or to the end of a named section                                            |
| `capture`                    | "Note this": timestamped line in the inbox                                                   |
| `list_tasks` / `update_task` | List, create and complete tasks                                                              |
| `move_note`                  | Rename/move; the only path to the trash                                                      |
| `lint`                       | Broken links, orphans, pages missing from the index, undated numbers, stale tasks, bad names |

Prompts: `note`, `process-inbox`, `lint` (`anotar`, `processar-inbox`, `lint` in pt-BR vaults).

## Quickstart

### Level 1 — local, for Claude Code (no server, no login)

```bash
mkdir my-vault && cd my-vault
npx mimir-wiki init . --lang en
```

`init` creates the vault and its first commit, then asks before each step outside the vault:
register the stdio server in Claude Code (`claude mcp add --scope user mimir …`), install the
`mimir` skill, append a section to `~/.claude/CLAUDE.md`, and add a SessionStart hook that shows
the index at the start of each session. Add `--yes` to accept all.

Push to a private remote by setting `MIMIR_GIT_REMOTE` in the server's env.

### Level 2 — Docker with a static token (Claude Code remote, scripts)

```bash
docker run -d --name mimir -p 127.0.0.1:8080:8080 \
  -v mimir-data:/data \
  -e MIMIR_AUTH=token -e MIMIR_TOKEN="$(openssl rand -hex 24)" \
  mimir-wiki   # build it first: docker build -t mimir-wiki .

claude mcp add --transport http --scope user mimir http://localhost:8080/vault \
  --header "Authorization: Bearer <token>"
```

claude.ai does not accept static tokens; use level 3 for it.

### Level 3 — Docker with built-in OAuth (claude.ai web, mobile and desktop)

```bash
npx mimir-wiki auth-setup        # choose a password, scan the TOTP QR code
docker run -d --name mimir -p 127.0.0.1:8080:8080 -v mimir-data:/data \
  -e MIMIR_AUTH=builtin \
  -e MIMIR_PUBLIC_URL=https://mcp.example.com \
  -e AUTH_PASSWORD_HASH='…' -e AUTH_TOTP_SECRET='…' -e AUTH_DATA_DIR=/data/auth \
  -e MIMIR_TRUST_PROXY=172.16.0.0/12 \
  -e MIMIR_GIT_REMOTE=git@github.com:you/your-vault.git \
  mimir-wiki
```

Put it behind HTTPS, then in claude.ai: **Settings → Connectors → Add custom connector** →
`https://mcp.example.com/vault`. On first boot with a remote, the container prints the public half
of its SSH deploy key: add it to the vault repository with write access.

Full guide: [docs/self-hosting.md](docs/self-hosting.md). OAuth details and reuse in other MCP
servers: [docs/auth.md](docs/auth.md).

## Making agents actually use it

- **Server instructions** — a fixed preamble plus the `For agents` section of your `SCHEMA.md`.
- **Tool descriptions with triggers** — e.g. `read_index`: "Start here. Call before answering
  anything about the user…"; `capture`: "Use when the user says 'note this', 'remember'…".
- **Skill** — [`skill/mimir/SKILL.md`](skill/mimir/SKILL.md), installed by `init` for Claude Code;
  zip the folder to upload it as a skill in claude.ai.
- **Preferences text** — paste [docs/claude-ai-preferences.en.md](docs/claude-ai-preferences.en.md)
  into claude.ai personal preferences (applies to the apps too).
- **CLAUDE.md snippet and SessionStart hook** — offered by `init`.

## Why "Mimir"

In Norse myth, Mímir was the wisest of the gods. After he was beheaded, Odin preserved his head
with herbs and charms and kept consulting it for counsel. Your agents change, the models change —
the head stays.

## Inspiration and credits

- **Andrej Karpathy — [LLM Wiki](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f)** (April 2026): the core pattern — an
  LLM-maintained wiki compiled at write time instead of RAG at question time, in three layers
  (immutable raw sources, the wiki, a schema file) with three operations (ingest, query, lint), an
  `index.md` catalog, an append-only `log.md` in a parseable format, and valuable answers filed back
  as pages. Mimir's `raw/`, wiki folders and `SCHEMA.md` map one-to-one onto those layers.
- **[GBrain](https://github.com/garrytan/gbrain)** by Garry Tan: typed links in frontmatter and trust
  labels on sources, with untrusted content handed to the model as data rather than instructions.

What Mimir does differently: the rules are **enforced in server code** (with tests) rather than
requested in a prompt, every write is a **git commit**, there is **no database**, and the same
package serves **local stdio and remote OAuth**.

## How it compares

Honest summary; each of these projects has strengths Mimir doesn't try to match.

- **Basic Memory** — also Markdown files exposed over MCP, and the closest in spirit. Mimir adds
  server-enforced integrity rules, a commit per write and a built-in OAuth login for claude.ai.
  Basic Memory is AGPL; Mimir is MIT.
- **Mem0** and **Supermemory** — memory layers built around embeddings and retrieval APIs, aimed at
  developers building products. Better for large-scale semantic recall; the memory lives in their
  stores rather than in files you read and version yourself.
- **GBrain** — shared agent memory over Markdown that inspired Mimir's typed links and trust
  labels. It indexes your notes in a database (PGLite or Postgres/pgvector) with a typed knowledge
  graph and optional hybrid vector search, so it goes further on retrieval. Mimir stays with plain
  files and git, no database, and focuses on guarantees: what the agent may and may not do to your
  past is code, not prompt.

Choose Mimir if you want a personal memory that stays readable forever and that an agent cannot
quietly corrupt. Choose the others for semantic retrieval at scale or multi-user products.

## FAQ

**Do I need a server?** No. Level 1 runs over stdio, started by Claude Code itself.

**Can two machines write to the same vault?** Not in v1: one vault, one writer. Use the remote
server from every client instead.

**What if GitHub is down?** Writes still commit locally; the push is retried on the next interval
and on shutdown. If someone edited the remote, the server keeps its version and saves the remote
one as `<name>.conflict-YYYY-MM-DD.md`, logged.

**Can I edit the vault by hand?** Yes (Obsidian works well). Hand edits are read normally; if a
page ends up breaking a rule (e.g. malformed frontmatter), writes to it return a clear error.

**Is it safe to expose?** The HTTP endpoint never runs without auth outside localhost; OAuth uses
PKCE S256, short-lived ES256 JWTs bound to the resource URL, rotating refresh tokens, login lockout
and rate limits. Read [docs/auth.md](docs/auth.md) before deploying.

## Keywords / also known as

second brain for AI agents · agent memory · AI memory · persistent memory for Claude · Claude Code
memory · MCP memory server · Model Context Protocol server · LLM wiki · Karpathy LLM wiki · personal
knowledge base · personal knowledge management (PKM) · Obsidian MCP · Markdown memory · git-backed
memory · long-term memory for LLMs · claude.ai custom connector · MCP OAuth · self-hosted MCP ·
remote MCP server with OAuth · knowledge graph alternative · memória para IA · segundo cérebro

## License

[MIT](LICENSE) © Tadeu Kaiba
