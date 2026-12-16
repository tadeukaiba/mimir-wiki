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
- [ ] Task 6 (deploy + spike claude.ai): falta `auth-setup` do Tadeu, Coolify, Traefik (`kaiba-auth/deploy/mcp-kaibatech.yml`)
- [ ] Task 15: repo privado `kaiba-vault` criado e vault inicial no ar no GitHub; falta deploy, deploy key, envs, acceptance
- [x] Task 17: README (en + pt-BR), docs, metadados do pacote; instalação limpa testada a partir do tarball
- [ ] Task 17: `npm publish` (precisa do `npm login` do Tadeu)
- [ ] Task 16 (conteúdo real via MCP remoto) — depende do deploy
- [x] Revisão final (self-review): 1 bug importante corrigido (deploy key ignorada no push)

## Contexto para Próxima Sessão

Ledger completo com todas as decisões: `.superpowers/sdd/2026-12-16-mimir-wiki/progress.md` (git-ignored).
Deploy: publicar portas só no gateway (`172.18.0.1:18080:8080`, `172.18.0.1:18090:8090`) e setar `AUTH_TRUST_PROXY`/`MIMIR_TRUST_PROXY=172.16.0.0/12`.
O container gera a deploy key em `/data/ssh` no 1º boot e imprime a chave pública no log; adicionar no `kaiba-vault` com escrita.
