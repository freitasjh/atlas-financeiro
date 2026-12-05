# Integração Jira ↔ GitHub ↔ Harness — proposta para a equipe de harness

> **Data:** 2026-12-05 · **Autor:** orquestrador (insumo, não decisão de arquitetura)
> **Status:** mapa validado contra o Jira em 2026-12-05 (tradução automática aplicada). Requer aplicação pela equipe de harness em `.agents/rules/**`, `.opencode/plugins/**` e `harness.config.json` Requer aplicação pela equipe de harness em `.agents/rules/**`, `.opencode/plugins/**` e `harness.config.json`
> **Escopo de escrita desta unidade:** somente `.spec/governance/jira-github-flow/**` e `harness.config.json`

## 1. Diagnóstico

| Item | Estado hoje |
|---|---|
| Jira | **Acesso real confirmado** via Atlassian MCP: cloud `8d017064-10d1-4a2c-8b3b-3d909c0e6747` (`nexionsystem.atlassian.net`), read-write. Projeto **AF / atlas-financeiro** (id 10033). Kanban com 0 issues. Status atuais: `Backlog`, `Comprometido`, `Desenvolvendo`, `Em teste`, `Finalizado` — **serão alterados pelo usuário** para o mapa proposto abaixo. |
| GitHub | `gh` autenticado; repositório `freitasjh/atlas-financeiro`; PRs #1–#24 mergeadas em `develop`. |
| Regras de Jira no harness | **nenhuma**. `grep -ri jira .agents/rules` retorna apenas um arquivo de layout sem relação. |
| Regras de GitHub no harness | **nenhuma** como regra; branch/PR/merge vivo apenas no `prd-adr-pipeline.md` e no `AGENTS.md`. |
| `harness.config.json` | sem chaves `integrations`; `mcp.required: []`; `infra.composeFile: null`, portas `null`. |
| Kanban local | arquivos `JIRA_BOARD.md` espelham progresso do batch, mas **não são o Jira** e não dirigem transição. |

**Conclusão:** o fluxo de Jira não existe no harness. Precisa ser implementado pela equipe de harness (protected paths).

## 2. Fluxo correto de desenvolvimento (fonte canônica)

O fluxo do harness continua sendo P0→P6 em `.agents/skills/harness-workflow/SKILL.md`. O Jira deve ser o **espelho visível** desse fluxo, não uma fonte paralela de verdade.

| Etapa Jira | Fase canônica | Portão | Gatilho (saída) |
|---|---|---|---|
| `Backlog` | Discovery | — | Demanda registrada; PICCO emitido |
| `Discovery` / `Research` | Discovery | P0 | PRD aprovado §16 + RESEARCH com fonte |
| `Ready for Development` | Planning | P1→P2 | ADR-INDEX + ADR; SPEC `spec-gate` PASS |
| `Development Ready` | Planning | P2→P3 | TASKS `tasks-gate` PASS + `<!-- scope: adr/<ID> -->` |
| `Em andamento` (= *In Progress*, id 10037) | Execution | P3 | branch `adr/...` criada; implementação TDD |
| `Em análise` (= *In Review*, id 10046) | Testing | P4 | `code-reviewer` parecer + harness H1–H6 |
| `Quality` (= *QA*, id 10048) | Testing | P5 | QA independente `READY_FOR_P5` |
| `Fechada` (= *Done*, id 6) | Completed | P6 | merge humano + archive + traceability ≥80% |

**Tradução automática do Jira (confirmada via API em 2026-12-05):** `In Progress → Em andamento`, `In Review → Em análise`, `QA → Quality`, `Done → Fechada`. (`GQ` id 10047 é status extra do projeto, fora do mapa.) O harness usa `status_aliases` em `harness.config.json` para aceitar ambos os nomes. Categorias validadas via `listJiraStatuses` em 2026-12-05: `Em andamento` e `indeterminate` (corrigido pelo usuário).

**Regras de ouro**
1. `workflow-state.json` é a **fonte de verdade** de fase; Jira é espelho.
2. Nenhuma transição para `Done` sem merge humano em `develop`.
3. Nenhuma transição sem a evidência do portão correspondente anexada na issue.
4. Bugfix usa a esteira `BugAnalysis → BugFix → BugReview` com os mesmos estados de kanban.
5. **Histórico obrigatório:** a cada portão (PRD aprovado, RESEARCH, ADR, SPEC/TASKS, implementação, review, QA, merge), publicar um **comentário na issue Jira** com: artefato + caminho, veredito, comando→exit→resultado, riscos e próximo passo. Descrição inicial e link do PRD não bastam. Sem comentário do portão, a transição não é considerada espelhada.
6. **Comentário final de merge:** incluir `merge_sha`, PR, gate P5/P6 e dívidas pendentes (ex.: RF-05, E2, cutover).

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
- Anexar evidência curta via `addOrEditJiraIssueComment`: comando → exit → contagem de testes; NUNCA segredo, DSN ou token. Publicar 1 comentário por portão; idem no merge.
- Idempotente; `--dry-run` obrigatório antes do primeiro uso real.

### 4.5 Handoff schema
- Campos novos: `jira_issue_key`, `jira_status`, `github_pr`, `merge_sha`.
- Exemplo: ver `references/handoff-schema.md` do harness-workflow.

## 5. Pré-condições operacionais (bloqueantes)

1. ~~Conectar Jira~~ resolvido: Atlassian MCP conectado (accountId `70121:c576bdb8-4d33-4e3a-bd5e-7584f41ff4cf`).
2. ~~Project key~~ resolvido: `AF` (atlas-financeiro).
3. ~~Alterar workflow no Jira~~ **concluído pelo usuário**: `Ready for Development`, `Development Ready` e os equivalentes traduzidos estão ativos. Validei via `listJiraStatuses(mode=project, projectKey=AF)`.
4. **GitHub:** `gh` autenticado e operando (PRs #1–#26).

## 6. Riscos

- Jira como segunda fonte de verdade → divergência com `workflow-state.json`. Mitigação: espelho unidirecional.
- Atlassian MCP indisponível ou workflow ainda não alterado → gate `BLOCKED_JIRA`. Mitigação: verificar `atlassianUserInfo()` e os status antes de transicionar; nunca promover fase sem evidência.
- Status customizados do projeto podem não aceitar transições diretas (ex.: `In Review → Done` exige `QA`). Mitigação: validar com `JIRA_GET_TRANSITIONS` e ajustar mapa.

## 7. Handoff

- **Entregue:** diagnóstico, mapa de etapas, convenções e proposta de mudanças.
- **Aguardando:** autorização Jira + aplicação das mudanças pela equipe de harness.
- **Fora:** criar issues reais, transicionar status, modificar `.agents/**` ou `.opencode/**` (protected paths).
