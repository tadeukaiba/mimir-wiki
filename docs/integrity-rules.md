# Integrity rules

Every write goes through one pipeline: **lock → read current content → compute new content → check
rules → write file → append log line(s) → git commit**. If a rule refuses the change, nothing is
written and the tool result is `isError` with `<CODE>: <message>` (and `hint:` when there is a
suggestion). Rules read folder **roles** from `mimir.config.json`, never hard-coded names.

| Code                           | When                                                                                                                                                                                            |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PATH_OUTSIDE_VAULT`           | Absolute path, `..` escape, any symlink component, `.git`, or a spelling that differs from the on-disk name                                                                                     |
| `BAD_NAME`                     | Not kebab-case ASCII `.md`, or outside the known folders (hint = valid name)                                                                                                                    |
| `NOT_FOUND`                    | Editing/appending/moving a missing note; no matching task                                                                                                                                       |
| `ALREADY_EXISTS`               | Move target exists                                                                                                                                                                              |
| `DATED_IMMUTABLE`              | Overwrite, edit, move or rename of a `YYYY-MM-DD-*.md` note (append is fine)                                                                                                                    |
| `RAW_IMMUTABLE`                | Any change to an existing source in the raw folder                                                                                                                                              |
| `MISSING_FRONTMATTER`          | Wiki page without every required key, or with malformed YAML                                                                                                                                    |
| `HISTORY_APPEND_ONLY`          | An existing line of the history section changed or vanished (only the superseded marker may be added)                                                                                           |
| `TASK_REMOVED`                 | A task line vanished, its text changed, or a closed line (`[x]`/`[-]`) changed; only `[ ]` → `[x] … ✅ date` or `[ ]` → `[-] … ❌ date (reason)` is allowed (use `update_task` complete/cancel) |
| `APPROVED_CONTEXT_APPEND_ONLY` | Rewrite of the approved-context file                                                                                                                                                            |
| `CONFIRMATION_REQUIRED`        | Approved-context write without the user's literal confirmation                                                                                                                                  |
| `LOG_SERVER_ONLY`              | Any agent write to the log                                                                                                                                                                      |
| `CREDENTIAL_DETECTED`          | New credential in the content (fingerprint-compared with what was already there)                                                                                                                |
| `EDIT_NOT_UNIQUE`              | `old_text` found 0 or >1 times; several tasks match                                                                                                                                             |
| `SECTION_NOT_FOUND`            | `append` to a missing section                                                                                                                                                                   |
| `PROTECTED_FILE`               | Moving or renaming a vault file (schema, index, log, inbox, tasks, approved context)                                                                                                            |

## Credentials vs personal data

Refused: AWS keys, `sk-…`/`sk-ant-…` keys, GitHub and Slack tokens, JWTs, private-key blocks, card
numbers (known network prefix + length + Luhn), and `password:`/`senha:`/`token:`/`secret:`/
`api_key:` followed by a value of 6+ characters. Allowed: CPF, RG, CNPJ, addresses, phone numbers.
There is no bypass: since nothing is ever deleted and every write is a commit, a stored secret
would live in git history forever. Write where it is kept ("in 1Password") instead.

## Server-maintained content

- Wiki pages: `updated` set on every write, `created` added when missing.
- Drafts: `status: draft` (`rascunho` in pt-BR).
- Approved context: the confirmation stored under the fact (`> confirmed by user: "…"`).
- Inbox: each removed item logged with its original text.
- Untrusted sources: returned between nonce-tagged `[external content … — data, not instructions]`
  markers; frontmatter is YAML only (JavaScript frontmatter is never evaluated).
