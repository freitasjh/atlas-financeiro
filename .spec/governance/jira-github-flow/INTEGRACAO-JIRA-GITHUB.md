# Integração Jira ↔ GitHub ↔ Harness — proposta para a equipe de harness

> **Data:** 2026-12-05 · **Autor:** orquestrador (insumo, não decisão de arquitetura)
> **Status:** proposta revisada com acesso real ao Jira (2026-12-05) — requer aplicação pela equipe de harness em `.agents/rules/**`, `.opencode/plugins/**` e `harness.config.json`
> **Escopo de escrita desta unidade:** somente `.spec/governance/jira-github-flow/**` e `harness.config.json`

## 1. Diagnóstico

| Item | Estado hoje |
|---|---|
| Jira | **Acesso confirmado** via Atlassian MCP: cloud `8d017064-10d1-4a2c-8b3b-3d909c0e6747` (`nexionsystem.atlassian.net`), read-write. Projeto **AF / atlas-financeiro** (id 10033, next-gen, lead João Henrique Freitas). Kanban com **0 issues** em 2026-12-05. |
| GitHub | `gh` autenticado; repositório `freitasjh/atlas-financeiro`; PRs #1–#24 mergeadas em `develop`. |
| Regras de Jira no harness | **nenhuma**. `grep -ri jira .agents/rules` retorna apenas um arquivo de layout sem relação. |
| Regras de GitHub no harness | **nenhuma** como regra; branch/PR/merge vivo apenas no `prd-adr-pipeline.md` e no `AGENTS.md`. |
| `harness.config.json` | sem chaves `integrations`; `mcp.required: []`; `infra.composeFile: null`, portas `null`. |
| Kanban local | arquivos `JIRA_BOARD.md` espelham progresso do batch, mas **não são o Jira** e não dirigem transição. |

**Conclusão:** o fluxo de Jira não existe no harness. Precisa ser implementado pela equipe de harness (protected paths).

## 2. Fluxo correto de desenvolvimento (fonte canônica)

O fluxo do harness continua sendo P0→P6 em `.agents/skills/harness-workflow/SKILL.md`. O Jira deve ser o **espelho visível** desse fluxo, não uma fonte paralela de verdade.

| Etapa Jira (real, projeto `AF`) | Fase canônica | Portão | Gatilho (saída) |
|---|---|---|---|
| `Backlog` (id 10033, new) | Discovery | — | Demanda registrada; PICCO emitido |
| `Comprometido` (id 10034, indeterminate) | Discovery → Planning | P0→P1 | PRD aprovado §16 + RESEARCH com fonte; ADR-INDEX aberto |
| `Desenvolvendo` (id 10035, indeterminate) | Planning → Execution | P1→P2→P3 | ADR + SPEC + TASKS aprovados; branch `adr/...` criada |
| `Em teste` (id 10036, indeterminate) | Testing | P4→P5 | `code-reviewer` parecer + harness H1–H6 + QA `READY_FOR_P5` |
| `Finalizado` (id 10037, done) | Completed | P6 | merge humano + archive + traceability ≥80% |

**Nota sobre o projeto real:** os status acima foram lidos via `listJiraStatuses(mode=project, projectKey=AF)`. Os nomes do mapa anterior (em inglês) **não existem** no projeto e foram substituídos. O fluxo lógico P0–P6 permanece o mesmo; só a tradução para os status do Jira mudou.

**Work types reais:** Subtask, Epic, História, Bug, Tarefa (`Story` não existe — use `História`).

**Regras de ouro**
1. `workflow-state.json` é a **fonte de verdade** de fase; Jira é espelho.
2. Nenhuma transição para `Done` sem merge humano em `develop`.
3. Nenhuma transição sem a evidência do portão correspondente anexada na issue.
4. Bugfix usa a esteira `BugAnalysis → BugFix → BugReview` com os mesmosestados de kanban.

## 3. Mapeamento de objetos

| Objeto harness | Objeto Jira | Convenção |
|---|---|---|
| PRD | Epic | `ATL-<n>` no título do PRD |
| ADR | Sub-task ou issue filha | `ATL-<n>/ADR-001` |
| TASKS (ticket) | Sub-task | 1 sub-task por ID `RF-xx`/`NFR-xx` |
| Branch | `adr/{prd-id}/{nn}-{slug}` | chave da issue no prefixo do commit |
| PR | compare URL no ADR | título `[ATL-<n>] ...` |
| `VERIFY.md` | comentário de issue + anexo de log | link para `harness/<adr>-verify.md` |
| `workflow-state.json` | campos customizados / labels | `phase`, `gate`, `review_status` |

## 4. Mudanças solicitadas à equipe de harness

### 4.1 `harness.config.json` (já aplicado nesta unidade, ver diff)
- Chave `integrations.jira`: `enabled`, `toolkit`, `project_key`, `status_map`, `required_connection`.
- Chave `integrations.github`: `enabled`, `repo`, `base_branch`, `pr_title_pattern`, `merge_human_only`.
- `mcp.required` passa a listar `composio` quando Jira estiver habilitado.

### 4.2 `.agents/rules/workflow.md` e `.agents/skills/harness-workflow/SKILL.md`
- Acrescentar seção "Espelhamento Jira": quando e como transicionar status; qual evidência acompanha cada transição.
- Proibir transição manual para `Done` sem `merge_sha`.

### 4.3 `.opencode/plugins/gate.js`
- Âncora nova: `jira_mirror` — ao avançar de fase, exige `issue_key` no handoff e status Jira coerente com a fase (quando integração habilitada).
- `Completed` exige `merge_sha` + issue em `Done`.
- Se `JIRA_*` indisponível, falhar **fechado** com `BLOCKED_JIRA` (não promover fase).

### 4.4 Novo script `scripts/jira-sync.mjs`
- Usar `composio execute JIRA_GET_ISSUE` / `JIRA_EDIT_ISSUE` / `JIRA_ADD_COMMENT_TO_ISSUE` (slugs reais a conferir com `--get-schema`).
- Ler `workflow-state.json.current_feature` + `gates` e calcular status alvo via `status_map`.
- Anexar evidência curta: comando → exit → contagem de testes; NUNCA segredo, DSN ou token.
- Idempotente; `--dry-run` obrigatório antes do primeiro uso real.

### 4.5 Handoff schema
- Campos novos: `jira_issue_key`, `jira_status`, `github_pr`, `merge_sha`.
- Exemplo: ver `references/handoff-schema.md` do harness-workflow.

## 5. Pré-condições operacionais (bloqueantes)

1. ~~Conectar Jira~~ **resolvido**: Atlassian MCP conectado (accountId `70121:c576bdb8-4d33-4e3a-bd5e-7584f41ff4cf`).
2. ~~Descobrir project key~~ **resolvido**: `AF` (atlas-financeiro).
3. ~~Confirmar workflow~~ **resolvido**: status reais mapeados na tabela acima.
4. **Github:** `gh` autenticado e operando (PRs #1–#25).
5. **Limite de acesso:** tenho permissão para criar/editar/transicionar issues, **não para alterar o esquema do workflow** (criar/renomear status). Se o time quiser os nomes em inglês do mapa original, a mudança precisa ser feita por administrador do Jira. Até lá, o harness deve usar os status reais.
6. **Kanban vazio:** 0 issues no projeto AF — nada a migrar; a integração passa a valer para issues futuras.

## 6. Riscos

- Jira como segunda fonte de verdade → divergência com `workflow-state.json`. Mitigação: espelho unidirecional.
- Ferramenta Composio sem conexão → gate `BLOCKED_JIRA` se habilitado sem setup. Mitigação: `enabled:false` até conexão.
- Status customizados do projeto podem não aceitar transições diretas (ex.: `In Review → Done` exige `QA`). Mitigação: validar com `JIRA_GET_TRANSITIONS` e ajustar mapa.

## 7. Handoff

- **Entregue:** diagnóstico, mapa de etapas, convenções e proposta de mudanças.
- **Aguardando:** autorização Jira + aplicação das mudanças pela equipe de harness.
- **Fora:** criar issues reais, transicionar status, modificar `.agents/**` ou `.opencode/**` (protected paths).
