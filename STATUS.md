# STATUS.md

_Última atualização: 2026-12-17_

## Plano Ativo

Design do Mimir (`mimir-wiki`, MCP de memória open source) + `kaiba-auth` (OAuth compartilhado dos MCPs da KaibaTech). Spec: `docs/superpowers/specs/2026-12-15-mimir-wiki-design.md`. Design aprovado em 2026-12-16. Plano: `docs/superpowers/plans/2026-12-16-mimir-wiki.md` (17 tarefas, 4 fases), em execução inline desde 2026-12-16.

## Implementado

- [x] Brief original analisado; Karpathy LLM Wiki, GBrain e concorrentes (Basic Memory, Mem0, Supermemory) pesquisados
- [x] Decisões: nome Mimir / `mimir-wiki`; VPS (Coolify + Traefik); OAuth na v1; OAuth separado em `kaiba-auth`; git como backup; sem rotinas agendadas na v1
- [x] Documento de design escrito e revisado por um builder
- [x] DNS `mcp.kaibatech.com.br` → CNAME `kaibaserver.kaibatech.com.br` criado (2026-12-16)
- [x] Logo do README: https://ai-images.kaibatech.com.br/mimir-wiki/mimir-logo.png

## Em Andamento

Tudo de código do plano está feito (201 testes; `npm run test`). Produção no ar em `https://mcp.kaibatech.com.br/vault`.

Feito nesta sessão (além das Tasks 1–14):

- [x] npm: `mimir-wiki` 0.1.0 publicado pelo Tadeu (2026-12-16); 0.2.0 publicado em 2026-12-17 (CIMD fix + um-arquivo-por-coisa), tag `v0.2.0` no GitHub
- [x] VPS: apps `mimir-wiki` e `kaiba-auth` no Coolify, Traefik, firewall, deploy key do vault (ver `~/.claude/knowledge/mcp-kaibatech.md`)
- [x] Spike claude.ai web: login OAuth + `ping` → `pong`. Achou bug no CIMD (lookup no Node ≥ 20), corrigido em dd66a1d
- [x] Aceitação (critério 3): "anota que o Mimir entrou em produção hoje" pelo celular → commit `c759012` no `kaiba-vault`
- [x] MCP remoto registrado no Claude Code (escopo user), skill `mimir` em `~/.claude/skills/`, seção Mimir no `~/.claude/CLAUDE.md` global
- [x] Regra "um arquivo por pessoa/projeto/tema" (o celular tinha usado `capture` → inbox): SCHEMA (templates + vault do Tadeu, commit e6fad0c), descrições de `capture`/`write_note`, skill, snippet; entrypoint faz `git pull --ff-only` no boot; redeploy feito e conferido
- [x] Knowledge global `~/.claude/knowledge/mcp-kaibatech.md` (listado no CLAUDE.md global)

## Falta Implementar

1. **Autenticar o Mimir no Claude Code** (nova sessão → `/mcp` → mimir → Authenticate → login senha + TOTP). Conferir com `claude mcp list` que não aparece mais "Needs authentication".
2. **Arquivar o item do inbox** ("Mimir entrou em produção hoje") em `wiki/projetos/mimir.md` (com frontmatter completo + linha no `index.md`) — via MCP, ou pedindo "processa meu inbox".
3. **Aceitação restante:** numa conversa nova no celular, "o que eu tinha sobre o Mimir?" → resposta cita o caminho da página (critério 4). `ping` no Duet OK (critério 7, 2026-12-17).
4. **Task 16:** via MCP remoto no Claude Code: buscar Karpathy LLM Wiki gist, github.com/garrytan/gbrain, docs da Alpaca, repo TradingAgents, repo DeerFlow → `raw/2026-12-16-<slug>.md` (`trust: untrusted`, `source:` URL, resumo fiel; o que não achar, dizer) → `wiki/recursos/second-brains-e-agentes-de-financas.md` + linha no `index.md`; `lint` sem links quebrados. Depois Tadeu pergunta no celular "o que eu tinha sobre agentes de finanças?" (critério 9). Usar essas fontes para reforçar a seção de comparação/créditos do README.
5. **kaiba-auth:** trocar a dependência `github:tadeukaiba/mimir-wiki` pela versão do npm (`npm i mimir-wiki@^0.2.0`) e redeploy.
6. **Investigar** o 400 isolado na 1ª requisição do claude.ai ao `/vault` (não bloqueia; o retry seguinte funciona).
7. **Minors adiados:** aspas do caminho no comando do hook (`$`/crase); o commit do entrypoint ficou sem revisão automática de segurança (HTTP 429).
8. Publicar pelo GitHub Actions com trusted publishing (OIDC) para não depender de `npm publish` manual com 2FA no navegador (o 2FA da conta é passkey: `npm publish --auth-type=web` num terminal interativo; não funciona via `!` no Claude Code).

## Contexto para Próxima Sessão

- Ledger com as ~60 decisões e o custo de cada: `.superpowers/sdd/2026-12-16-mimir-wiki/progress.md` (git-ignored).
- Deploy do mimir: push no `main` do `mimir-wiki` + `GET /deploy?uuid=jbci88h7ckzggx36z6nbahkf` no Coolify. O vault no servidor é single-writer; edições locais no `kaiba-vault` (só SCHEMA ou consertos) entram por push + redeploy.
- Testes de rede: `MIMIR_LIVE_TESTS=1 npx vitest run test/auth/cimd-live.test.ts`.
- O container gera a deploy key em `/data/ssh` no 1º boot e imprime a chave pública no log; adicionar no `kaiba-vault` com escrita.

## Instância do Tadeu

Ver `~/.claude/knowledge/mcp-kaibatech.md` (apps e UUIDs no Coolify, portas 18080/18090, firewall, Traefik, como criar novo MCP atrás do mesmo login).
