# STATUS.md

_Última atualização: 2026-12-16_

## Plano Ativo

Design do Mimir (`mimir-wiki`, MCP de memória open source) + `kaiba-auth` (OAuth compartilhado dos MCPs da KaibaTech). Spec: `docs/superpowers/specs/2026-12-15-mimir-wiki-design.md`. Design aprovado em 2026-12-16. Plano: `docs/superpowers/plans/2026-12-16-mimir-wiki.md` (17 tarefas, 4 fases), em execução inline desde 2026-12-16.

## Implementado

- [x] Brief original analisado; Karpathy LLM Wiki, GBrain e concorrentes (Basic Memory, Mem0, Supermemory) pesquisados
- [x] Decisões: nome Mimir / `mimir-wiki`; VPS (Coolify + Traefik); OAuth na v1; OAuth separado em `kaiba-auth`; git como backup; sem rotinas agendadas na v1
- [x] Documento de design escrito e revisado por um builder
- [x] DNS `mcp.kaibatech.com.br` → CNAME `kaibaserver.kaibatech.com.br` criado (2026-12-16)
- [x] Logo do README: https://ai-images.kaibatech.com.br/mimir-wiki/mimir-logo.png

## Em Andamento

- [x] Tasks 1–5, 7–14 do plano concluídas (200 testes verdes); Task 6 e 15 com código pronto
- [x] Task 6/15: app `mimir-wiki` no Coolify no ar (vault clonado via deploy key), Traefik + firewall feitos, `https://mcp.kaibatech.com.br/vault` responde 401 com metadata
- [x] Task 6: kaiba-auth no ar; claude.ai web: login + `ping` → `pong` (2026-12-16). Spike achou bug no CIMD (corrigido em dd66a1d)
- [ ] Task 6: testar no app do celular e no Duet
- [x] Task 15: MCP remoto registrado no Claude Code (escopo user) + skill instalada
- [ ] Task 15: autenticar no Claude Code (`/mcp`), testes de aceitação no celular, trecho no CLAUDE.md global (aguarda ok do Tadeu)
- [ ] Investigar o 400 isolado na 1ª requisição do claude.ai (não bloqueia)
- [x] Task 17: README (en + pt-BR), docs, metadados do pacote; instalação limpa testada a partir do tarball
- [ ] Task 17: `npm publish --access public --otp=<código>` (npm exige 2FA; Tadeu roda)
- [ ] Task 16 (conteúdo real via MCP remoto) — depende do deploy
- [x] Revisão final (self-review): 1 bug importante corrigido (deploy key ignorada no push)

## Contexto para Próxima Sessão

Ledger completo com todas as decisões: `.superpowers/sdd/2026-12-16-mimir-wiki/progress.md` (git-ignored).
Deploy: publicar portas só no gateway (`172.18.0.1:18080:8080`, `172.18.0.1:18090:8090`) e setar `AUTH_TRUST_PROXY`/`MIMIR_TRUST_PROXY=172.16.0.0/12`.
O container gera a deploy key em `/data/ssh` no 1º boot e imprime a chave pública no log; adicionar no `kaiba-vault` com escrita.

## Instância do Tadeu

Ver `~/.claude/knowledge/mcp-kaibatech.md` (apps e UUIDs no Coolify, portas 18080/18090, firewall, Traefik, como criar novo MCP atrás do mesmo login).
