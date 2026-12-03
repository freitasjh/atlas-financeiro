---
tipo: registro-de-decisao (reclassificação de checkboxes de planejamento)
autor: orchestrator
data: 2026-12-03
aprovador: humano
origem_decisao: HITL 2026-12-03 — "Esta autorizado a executar", após apresentação explícita da reclassificação e das contagens
escopo_de_escrita: exclusivamente este arquivo, TASKS.md, VERIFY.md e workflow-state.json
---

# DECISAO-P6-RECONCILIACAO — ADR-001 `accounts-borda-v1`

## 0. Decisão

O humano autorizou, em 2026-12-03, reclassificar **11 checkboxes** do `TASKS.md` que
registravam condições **batch-scoped** do batch de planejamento (rev. 2, 2026-12-02), já
superadas pela implementação autorizada (`d5ca6e1`) e pela decisão de dependência
(`DECISAO-RF-10.md` §9.4/§9.5). A reclassificação move a rastreabilidade de checkboxes de
**56/75 (74,7%)** para **67/75 (89,3%)** e aprova o portão **P6**.

**O que esta decisão NÃO faz:** não cria evidência nova, não altera código, não declara
verificado o que não foi medido, e não fecha as limitações declaradas no `VERIFY.md` §6
(Q4/RLS, golden "antes", adaptador proxy de RF-09, guarda de aprovação auto-referente).

## 1. Itens reclassificados (11)

10 condições batch-scoped cumpridas no batch em que foram escritas:

| Linha atual | ID | Condição original | Por que foi cumprida no batch |
|---|---|---|---|
| 159 | NFR-02 | corrigir somente os 2 arquivos permitidos | batch de planejamento escreveu só `SPEC.md`/`TASKS.md` |
| 162 | NFR-02 | `find … ⇒ 5 arquivos` | havia 5 arquivos na rev. 2; `DECISAO-RF-10`/`SPIKE` vieram depois |
| 163 | NFR-02 | zero branch/commit/dependência/lockfile | verdadeiro no batch; implementação veio sob autorização (§9.5) |
| 239 | RF-10 | gate reportado como não aberto, spikes pendentes | verdadeiro no handoff de 2026-12-02; spikes executados depois (§9) |
| 240 | RF-10 | zero `package.json`/lockfile alterado | verdadeiro no batch de spikes; edição/instalação na implementação |
| 348 | NFR-03 | nenhuma edição em `workflow-state.json` | verdadeiro no batch; estado passou a ser registrado no fechamento |
| 390 | RF-04 | `git diff` de `index.ts` vazio neste batch | verdadeiro na revisão de planejamento |
| 428 | RF-02 | `git diff` de `src/**` vazio nesta revisão | verdadeiro antes do HITL de implementação |
| 466 | RF-03 | 204 coberto; 0 dependência instalada; 0 migration | 204 coberto e 0 migration; dependências são as autorizadas em §9.5 |
| 503 | RF-05 | 3/3 estações; nenhum resultado reivindicado neste batch | verdadeiro no batch; estações existem e foram medidas depois |

1 constraint que se manteve:

| Linha atual | ID | Constraint | Evidência |
|---|---|---|---|
| 196 | NFR-05 | nenhuma alteração em `ADR-INDEX.md`, `PRD.md`, `RESEARCH.md` ou `ADR.md` | nenhum desses arquivos foi editado na implementação |

## 2. Itens que permanecem abertos (8)

Todos por artefato prescrito que nunca existiu no repo — não por falta de prova de produto:

- NFR-04:82,83,86 — `scope-outside-slice.spec.ts` (3).
- NFR-01:120,121 — asserção TDD de estrutura de TASKS (2).
- NFR-02:158 — `write-scope.spec.ts` (1).
- NFR-05:195 — `prd-checks.spec.ts` no backend; teste real em `frontend/tests/gates/prd-checks.test.mjs` (1).
- RF-02:422 — `accounts-edge-gate.spec.ts`; cobertura em `accounts-edge.spec.ts` (1).

Esses 8 não bloqueiam P6 (89,3% ≥ 80%) e não são convertidos em `[x]` sem artefato.

## 3. Limites

- A decisão é de **classificação de evidência de planejamento**, não de produto.
- Permaneceram abertos: Q4 (role/DB/RLS), captura real do golden "antes", RPC `0046` real no
  rollback, guarda de aprovação externa, flake de timeout de CPU em `security-logs`.
- Archive do ADR não é executado por esta decisão.
