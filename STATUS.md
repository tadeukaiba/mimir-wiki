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

- [x] Design aprovado (2026-12-16)
- [x] Task 1: scaffold do repositório `mimir-wiki`

## Falta Implementar

- [x] Plano de implementação escrito
- [ ] Etapa 1: spike de OAuth com claude.ai/mobile/Duet (risco: issue anthropics/claude-code#46140)
- [ ] Etapas 2–6 da seção 12 do design

## Contexto para Próxima Sessão

Docs, plano e este STATUS foram movidos de `kaiba-vault/` para `mimir-wiki/` (Task 1). A pasta `kaiba-vault` vai virar o clone local do repositório privado do vault. O código vai em `~/repositories/apps/mimir-wiki` (público) e `~/repositories/apps/kaiba-auth`. Ação do Tadeu pendente para mais tarde: `npm login` com a conta `tadeukaiba` para publicar o `mimir-wiki`. `kaiba-auth` é privado.
