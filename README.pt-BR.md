<p align="center">
  <img src="https://ai-images.kaibatech.com.br/mimir-wiki/mimir-logo.png" width="160" alt="Logo do Mimir">
</p>

<h1 align="center">Mimir</h1>

<p align="center"><strong>Um wiki mantido por agentes que nunca reescreve o seu passado.</strong></p>

<p align="center">
  Servidor MCP de memória · Markdown + git · regras de integridade garantidas no código · stdio e
  remoto (OAuth) · funciona com Claude Code, claude.ai, os apps do Claude e qualquer cliente MCP
</p>

<p align="center"><a href="README.md">Read in English</a></p>

---

## O problema

Todo assistente de IA esquece. Você explica seus projetos, suas pessoas e suas decisões, e a
próxima conversa começa do zero. As memórias que existem têm três problemas:

1. **A memória fica presa.** Mora dentro de um produto ou de um modelo, num formato que você não
   lê, não exporta e não leva embora. Trocou de app, ou o fornecedor mudou o recurso, e anos de
   contexto somem.
2. **O agente corrompe o passado.** Dê acesso de escrita às suas notas e, cedo ou tarde, ele
   "arruma" uma decisão do ano passado, reescreve uma nota datada, apaga uma tarefa ou grava uma
   chave de API que você colou. Nada impede, e muitas vezes nada registra.
3. **O agente esquece de usar.** Uma memória que o modelo não consulta antes de responder, e não
   atualiza quando você conta algo, é só uma pasta.

## O que o Mimir faz

O Mimir é um servidor [Model Context Protocol](https://modelcontextprotocol.io) que dá a qualquer
agente uma memória de longo prazo **sua**: uma pasta de arquivos Markdown num repositório git,
organizada como um wiki que o agente mantém atualizado.

- **Compila ao anotar.** Seguindo o padrão _LLM Wiki_ do Andrej Karpathy, o conhecimento vai para a
  página certa quando você fala, e não é garimpado quando você pergunta. Cada entrada melhora uma
  página existente (`## Estado atual` + `## Histórico` só de adição) em vez de virar nota solta.
- **Regras de integridade garantidas pelo servidor, não pelo prompt.** O agente não consegue
  reescrever notas datadas, editar fontes, apagar nada, sumir com tarefa, reescrever histórico,
  mexer no log nem gravar credencial. A escrita recusada volta com o motivo e, para nomes, a
  alternativa válida.
- **Git a cada escrita.** Cada mudança é um commit (`<op>: <caminho> — <resumo>`) mais uma linha no
  `log.md`; o push vai em lote para o seu repositório privado. A memória sobrevive ao modelo, ao
  app e ao servidor.
- **Sem banco de dados.** Busca = `index.md` + ripgrep. Abra o vault no Obsidian, no VS Code ou no
  GitHub.
- **Camada de adoção inclusa.** Instruções do servidor, descrições das ferramentas com gatilhos,
  uma skill do Claude, um trecho de `CLAUDE.md`, um hook de SessionStart e texto pronto para as
  preferências do claude.ai, para o agente consultar e atualizar o vault de verdade.
- **Remoto com OAuth de verdade.** Um container dá ao claude.ai (web, celular, desktop) um conector
  com login OAuth 2.1 de um usuário (senha + TOTP, PKCE, DCR e Client ID Metadata Documents). O
  módulo de auth é reaproveitável nos seus outros servidores MCP.

## Como funciona

```
vault/
  SCHEMA.md             # contrato do agente (a seção "Para agentes" vira as instruções do servidor)
  index.md              # catálogo: uma linha por página do wiki — ponto de partida de toda consulta
  log.md                # só adição, escrito só pelo servidor
  inbox.md              # capturas ainda não arquivadas
  tarefas.md            # - [ ] texto 📅 AAAA-MM-DD
  contexto-aprovado.md  # fatos confirmados pelo usuário; vence qualquer conflito
  raw/                  # fontes (AAAA-MM-DD-slug.md), imutáveis, trust: user | untrusted
  wiki/{pessoas,projetos,conceitos,areas,recursos}/
  notas/                # notas datadas (atas, diários)
  ai/rascunhos/         # rascunhos da IA, nunca fato
  _lixeira/             # o único "apagar"
  mimir.config.json     # papéis das pastas e rótulos (o código lê papéis, não nomes de pastas)
```

O template em inglês (`--lang en`: `tasks.md`, `wiki/people/`, `_trash/`, `## History`…) vem junto.

### Regras de integridade

| Regra                             | Comportamento garantido                                                                                                                                                        |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Notas datadas (`AAAA-MM-DD-*.md`) | Só criar e acrescentar; nunca reescritas, editadas, renomeadas ou movidas                                                                                                      |
| Fontes em `raw/`                  | Só criação, depois imutáveis; conteúdo `trust: untrusted` volta embrulhado como dado, não instrução                                                                            |
| Nomes                             | kebab-case ASCII `.md` nas pastas conhecidas; a recusa sugere o nome válido (`João Ávila.md` → `joao-avila.md`)                                                                |
| Frontmatter do wiki               | `title, type, tags, created, updated, aliases` obrigatórios; `updated` mantido pelo servidor                                                                                   |
| Sem apagar                        | Não existe ferramenta de apagar; `move_note` para a lixeira é o único caminho                                                                                                  |
| `## Histórico`                    | Só adição; uma linha antiga só pode ganhar `(superada em AAAA-MM-DD)`                                                                                                          |
| Tarefas                           | Linhas de tarefa nunca somem; concluir acrescenta `✅ data`                                                                                                                    |
| Inbox                             | Edição livre, mas cada item removido vai para o log com o texto original                                                                                                       |
| Contexto aprovado                 | Só adição, exige a frase literal do usuário que confirmou, gravada junto                                                                                                       |
| Log                               | Escrito só pelo servidor, uma linha parseável por escrita                                                                                                                      |
| Credenciais                       | Chaves de API, tokens, JWT, chaves privadas, números de cartão e campos `senha: valor` são sempre recusados; dados pessoais (CPF, RG, CNPJ, endereço, telefone) são permitidos |
| Caminhos                          | Sem caminho absoluto, `..`, symlink ou `.git`; grafia com maiúsculas diferentes recusada                                                                                       |

Detalhes: [docs/integrity-rules.md](docs/integrity-rules.md) (em inglês).

### Ferramentas

| Ferramenta                   | Função                                                                                         |
| ---------------------------- | ---------------------------------------------------------------------------------------------- |
| `read_index`                 | Comece aqui: `index.md` + últimas linhas do log                                                |
| `search`                     | Busca literal, sem diferenciar maiúsculas, com contexto; filtros de pasta e tag                |
| `read_note`                  | Lê uma ou várias notas                                                                         |
| `write_note`                 | Cria ou substitui uma página (com as regras)                                                   |
| `edit_note`                  | Troca um trecho exato que aparece uma vez                                                      |
| `append`                     | Acrescenta ao fim de uma nota ou de uma seção                                                  |
| `capture`                    | "Anota isso": linha com data e hora no inbox                                                   |
| `list_tasks` / `update_task` | Lista, cria e conclui tarefas                                                                  |
| `move_note`                  | Renomeia/move; único caminho para a lixeira                                                    |
| `lint`                       | Links quebrados, órfãs, páginas fora do índice, números sem data, tarefas paradas, nomes ruins |

Prompts: `anotar`, `processar-inbox`, `lint` (`note`, `process-inbox`, `lint` em vaults em inglês).

## Começo rápido

### Nível 1 — local, para o Claude Code (sem servidor, sem login)

```bash
mkdir meu-vault && cd meu-vault
npx mimir-wiki init . --lang pt-BR
```

O `init` cria o vault e o primeiro commit e pergunta antes de cada passo fora do vault: registrar o
servidor stdio no Claude Code (`claude mcp add --scope user mimir …`), instalar a skill `mimir`,
acrescentar uma seção ao `~/.claude/CLAUDE.md` e adicionar um hook de SessionStart que mostra o
índice no começo de cada sessão. `--yes` aceita tudo.

Para fazer push num repositório privado, defina `MIMIR_GIT_REMOTE` no ambiente do servidor.

### Nível 2 — Docker com token fixo (Claude Code remoto, scripts)

```bash
docker build -t mimir-wiki .
docker run -d --name mimir -p 127.0.0.1:8080:8080 -v mimir-data:/data \
  -e MIMIR_AUTH=token -e MIMIR_TOKEN="$(openssl rand -hex 24)" -e MIMIR_LANG=pt-BR \
  mimir-wiki

claude mcp add --transport http --scope user mimir http://localhost:8080/vault \
  --header "Authorization: Bearer <token>"
```

O claude.ai não aceita token fixo; para ele, use o nível 3.

### Nível 3 — Docker com OAuth embutido (claude.ai web, celular e desktop)

```bash
npx mimir-wiki auth-setup        # escolha a senha, escaneie o QR do TOTP
docker run -d --name mimir -p 127.0.0.1:8080:8080 -v mimir-data:/data \
  -e MIMIR_AUTH=builtin \
  -e MIMIR_PUBLIC_URL=https://mcp.exemplo.com \
  -e AUTH_PASSWORD_HASH='…' -e AUTH_TOTP_SECRET='…' -e AUTH_DATA_DIR=/data/auth \
  -e MIMIR_TRUST_PROXY=172.16.0.0/12 -e MIMIR_TZ=America/Sao_Paulo \
  -e MIMIR_GIT_REMOTE=git@github.com:voce/seu-vault.git \
  mimir-wiki
```

Coloque atrás de HTTPS e, no claude.ai: **Configurações → Conectores → Adicionar conector
personalizado** → `https://mcp.exemplo.com/vault`. No primeiro boot com remoto, o container imprime
a chave pública de deploy no log: adicione-a ao repositório do vault com permissão de escrita.

Guia completo: [docs/self-hosting.md](docs/self-hosting.md). OAuth e reuso em outros MCPs:
[docs/auth.md](docs/auth.md).

## Fazendo o agente usar de verdade

- **Instruções do servidor** — preâmbulo fixo + a seção `Para agentes` do seu `SCHEMA.md`.
- **Descrições com gatilhos** — ex.: `read_index`: "Start here. Call before answering anything about
  the user…"; `capture`: "Use when the user says 'note this', 'remember', 'anota'…".
- **Skill** — [`skill/mimir/SKILL.md`](skill/mimir/SKILL.md), instalada pelo `init` no Claude Code;
  compacte a pasta em zip para subir como skill no claude.ai.
- **Texto de preferências** — cole
  [docs/claude-ai-preferences.pt-BR.md](docs/claude-ai-preferences.pt-BR.md) nas instruções
  pessoais do claude.ai (vale também para os apps).
- **Trecho do CLAUDE.md e hook de SessionStart** — oferecidos pelo `init`.

## Por que "Mimir"

Na mitologia nórdica, Mímir era o mais sábio dos deuses. Depois de decapitado, Odin preservou a
cabeça dele com ervas e encantamentos e continuou a consultá-la. Seus agentes mudam, os modelos
mudam — a cabeça fica.

## Inspiração e créditos

- **Andrej Karpathy — [LLM Wiki](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f)** (abril de 2026): o padrão central — um
  wiki mantido por LLM, compilado na hora de anotar em vez de RAG na hora de perguntar, em três
  camadas (fontes brutas imutáveis, o wiki, um arquivo de schema) e três operações (ingerir,
  consultar, lint), com o catálogo `index.md`, `log.md` só de adição em formato parseável e respostas
  valiosas que viram páginas. O `raw/`, as pastas do wiki e o `SCHEMA.md` do Mimir correspondem
  uma a uma a essas camadas.
- **[GBrain](https://github.com/garrytan/gbrain)**, do Garry Tan: links tipados no frontmatter e
  rótulo de confiança nas fontes, com conteúdo não confiável entregue ao modelo como dado, e não
  como instrução.

O que o Mimir faz diferente: as regras são **garantidas no código do servidor** (com testes), não
pedidas num prompt; toda escrita é um **commit git**; **não há banco**; e o mesmo pacote serve
**stdio local e OAuth remoto**.

## Comparação

Resumo honesto; cada projeto tem pontos fortes que o Mimir não tenta igualar.

- **Basic Memory** — também arquivos Markdown expostos por MCP, o mais próximo em espírito. O Mimir
  acrescenta regras garantidas pelo servidor, um commit por escrita e login OAuth embutido para o
  claude.ai. O Basic Memory é AGPL; o Mimir é MIT.
- **Mem0** e **Supermemory** — camadas de memória baseadas em embeddings e APIs de recuperação,
  voltadas a quem constrói produtos. Melhores para busca semântica em escala; a memória fica nos
  armazenamentos deles, não em arquivos que você lê e versiona.
- **GBrain** — memória compartilhada entre agentes sobre Markdown, que inspirou os links tipados e
  os rótulos de confiança do Mimir. Ele indexa as notas num banco (PGLite ou Postgres/pgvector), com
  grafo de conhecimento tipado e busca vetorial híbrida opcional, então vai mais longe na busca. O
  Mimir fica com arquivos puros e git, sem banco, e foca em garantias: o que o agente pode ou não
  fazer com o seu passado é código, não prompt.

Escolha o Mimir se quer uma memória pessoal legível para sempre e que um agente não consegue
corromper em silêncio. Escolha os outros para busca semântica em escala ou produtos multiusuário.

## Perguntas frequentes

**Preciso de servidor?** Não. O nível 1 roda via stdio, iniciado pelo próprio Claude Code.

**Duas máquinas podem escrever no mesmo vault?** Não na v1: um vault, um escritor. Use o servidor
remoto em todos os clientes.

**E se o GitHub cair?** As escritas continuam com commit local; o push é refeito no próximo
intervalo e no desligamento. Se alguém editou o remoto, o servidor mantém a versão dele e salva a
remota como `<nome>.conflito-AAAA-MM-DD.md`, registrado no log.

**Posso editar o vault à mão?** Pode (o Obsidian funciona bem). Edições manuais são lidas
normalmente; se uma página passar a violar uma regra (ex.: frontmatter quebrado), escrever nela
devolve um erro claro.

**É seguro expor?** O endpoint HTTP nunca roda sem auth fora do localhost; o OAuth usa PKCE S256,
JWT ES256 de vida curta preso à URL do recurso, refresh token com rotação, bloqueio de login e rate
limit. Leia [docs/auth.md](docs/auth.md) antes de publicar.

## Palavras-chave / também conhecido como

segundo cérebro para IA · memória para agentes · memória persistente para o Claude · memória do
Claude Code · servidor MCP de memória · LLM wiki · wiki do Karpathy · base de conhecimento pessoal ·
gestão de conhecimento pessoal (PKM) · Obsidian MCP · memória em Markdown · memória versionada em
git · conector personalizado do claude.ai · MCP com OAuth · MCP auto-hospedado · second brain ·
agent memory · MCP memory server

## Licença

[MIT](LICENSE) © Tadeu Kaiba
