# VERIFY — ADR-001: borda `accounts` v1 no app dono

> **Veredito P5: APROVADO (escopo da fatia).** Implementação, golden e rollback verificados
> com evidência executável. **P6: APROVADO em 2026-12-03** — rastreabilidade de checkboxes
> 67/75 (89,3%) após decisão humana registrada em `DECISAO-P6-RECONCILIACAO.md`; archive do
> ADR ainda não executado. Ver §4/§7.
>
> **Data:** 2026-12-03 · **Branch:** `adr/migracao-supabase-nestjs/01-accounts-borda-v1`
> **Último commit da fatia:** `d5ca6e1` (`POST /accounts/set-default`, contrato v1 aditivo, pins Drizzle)
> **Parecer de código:** 1º `APPROVED` (0 crítico/0 alto); 2º `CHANGES_REQUIRED` (1 crítico + 1 médio),
> corrigido e reconfirmado. **QA independente:** 14 requisitos `proven`, 0 `not_proven`, 1 `n/a_por_fase`.
> **Matriz QA:** `harness/adr-001-accounts-verify.{json,md}` (gitignored).

## 1. Estado da suíte (medido nesta sessão)

| Comando | exit | Resultado |
|---|---|---|
| `cd backend && npm run test:run` | 0 | 29 arquivos pass / 1 skip; **176 passed / 2 skipped (178)** |
| `cd backend && npm run test:run` ×12 consecutivos | 0 | 12/12 verdes, 0 `deadlock detected`, contagens estáveis |
| `cd backend && npx vitest run apps/cliente/test/golden` | 0 | 5 arquivos, **39 testes** |
| `cd backend && npm run build` | 0 | `nest build cliente && control-plane` |
| `cd backend && npm run typecheck` | 0 | `tsc --noEmit` |
| `cd backend && npm run test:gate` | 0 | 33 node tests; G1: 0 cruzados/0 módulo proibido/0 env proibido/0 segredo |
| `cd backend && npm run drizzle:generate` (2×) | 0/0 | 1ª gera `cliente.accounts` (3 colunas, 1 índice); 2ª `No schema changes` |
| `cd backend && npm run drizzle:check` | 0 | `Everything's fine` |
| `npm run test:run` (root) | 0 | **256 arquivos / 1762 testes** |
| `npm run typecheck` (root) | 0 | `tsc --noEmit` |

## 2. Matriz de requisitos (QA independente)

| ID | Status | Evidência principal |
|---|---|---|
| RF-01 | proven | `golden/auth-after.spec.ts:191-210,324-330`; 3 rotas de auth, `divergences=[]` |
| RF-02 | proven | `DECISAO-RF-02.md:23-44`; `v1/index.ts:63-69`; `accounts.controller.ts:21-33` |
| RF-03 | proven | `accounts.controller.ts:21-34`, `accounts.module.ts:9-29`, `app.module.ts:3,14`; promoter frontend via HTTP |
| RF-04 | proven | `strictObject`; 400 nomeia `injectedField`/`userId`/`tenantId` (`accounts-contract.spec.ts:23-48`) |
| RF-05 | proven* | `accounts-before.spec.ts:30-99`, `accounts-after.spec.ts:147-217`; 204/401/404, 0 diff |
| RF-06 | proven | `grep supabase|VITE_SUPABASE` em `backend/apps/cliente/src/accounts` = 0; `debt-files-inventory.spec.ts` |
| RF-07 | proven | `authz.spec.ts`, `jwt-alg.spec.ts:76`, `refresh-rotation.spec.ts`; 403 sem refresh |
| RF-08 | proven | `test:gate` G1 = 0 cruzados; 0 `CONTROL_PLANE_DB` na fatia |
| RF-09 | proven* | `accounts-rollback.spec.ts:213-288`; 0 DROP/DELETE; `src/accounts` preservado |
| RF-10 | proven* | pins exatos; `npm ls` 0 conflito; named-only; `generate`/`check` idempotentes |
| NFR-01 | proven | 15 seções; marcador TDD em todas |
| NFR-02 | `n/a_por_fase` | constraint de escrita do batch de planejamento; superada por implementação autorizada (§9.5) |
| NFR-03 | proven | nenhuma afirmação de isolamento; Q4 aberto |
| NFR-04 | proven | 15 tickets sem tema proibido implementado |
| NFR-05 | proven | `frontend/tests/gates/prd-checks.test.mjs`: PRD-01/ADR-01/ADR-02 PASS |

`*` — com limitação declarada em §6.

## 3. RF-10 — condições da implementação (§9.4)

| Item | Status | Evidência |
|---|---|---|
| 1. Pins exatos | proven | `backend/package.json:23,26,39`; `npm ls` sem conflito |
| 2. Kit no repo | proven | `backend/migrations/drizzle.config.ts`; `drizzle:generate` 2× idempotente; `drizzle:check` 0 |
| 3. Named-only | proven | `grep`: 0 `process.env.DATABASE_URL`, 0 `CONTROL_PLANE_DB`, `CLIENTE_DB` presente |
| 4. Helpers/RLS | insumo | 157 ocorrências `auth.uid()/auth.jwt()` em 50 arquivos; **não é PASS de RLS** |
| 5. Diff SQL↔TS | proven | `0046:28,39,44-53`; TS espelha dono por token, ordem desmarcar→promover, rótulo fixo |
| 6. Migrate fora do boot | proven | `grep 'migrate('` em `src` = 0; `migrate` segue etapa de release |
| 7. Validação da fatia | proven | build/typecheck 0; golden 39/39; rollback 0 diff |

## 4. Rastreabilidade de checkboxes

`TASKS.md`: **67 `[x]` / 8 `[ ]`** (75 ocorrências) = **89,3%**.

Marcados: 49 itens com evidência desta sessão + 11 reclassificados por decisão humana de
2026-12-03 (10 batch-scoped cumpridos no batch de planejamento + NFR-05:196, cuja constraint
"não editar ADR-INDEX/PRD/RESEARCH/ADR.md" foi mantida) + 7 de cobertura estrutural.
Decisão registrada em `DECISAO-P6-RECONCILIACAO.md`.

Abertos (8), todos por artefato prescrito inexistente — nenhum por falta de prova de produto:

- **Artefato prescrito inexistente, sem equivalente** (7): NFR-04:82,83,86
  (`scope-outside-slice.spec.ts`), NFR-01:120,121 (asserção TDD de TASKS),
  NFR-02:158 (`write-scope.spec.ts`), NFR-05:195 (`prd-checks.spec.ts` no backend;
  o teste real vive em `frontend/tests/gates/prd-checks.test.mjs`).
- **Artefato prescrito inexistente com cobertura equivalente** (1): RF-02:422
  (`accounts-edge-gate.spec.ts`; cobertura em `accounts-edge.spec.ts`).

## 5. Harness H1–H6

| Portão | Estado | Evidência |
|---|---|---|
| H1 | ✅ | backend 176/2 + root 1762, 12/12 runs determinísticos |
| H2 | ✅ | `test:gate` 33/33, build/typecheck 0 |
| H3 | n/a | sem mudança visual; `ShowcaseTabs` restaurado; nenhuma tela alterada |
| H4 | ✅ escopo | QA independente + review 2 rodadas; limitações declaradas em §6 |
| H5 | ✅ | nenhum servidor/porta iniciado; encerramentos por PID quando houve |
| H6 | ✅ | P6 aprovado em 89,3%; archive pendente de pedido explícito (§7) |

## 6. Limitações e dívidas declaradas (não maquiadas)

- **Golden "antes" é fixture aprovada por humano, não captura executada do SDK.**
  A estação compara fixture × `LEGACY_HTTP_MAP`; a aprovação humana (2026-12-03) é a âncora.
- **Guarda de aprovação é auto-referente**: aceita 1 aprovador da allow-list e aponta para o
  próprio arquivo da fixture. Forjável por edição; mecanismo é 🟡 processo.
- **RF-09 usa adaptador proxy** (`cliente.legacy_set_default_account`) modelado sobre a `0046`;
  a RPC real `public.set_default_account` não é montada no banco de teste. Paridade é textual.
- **Q4 (role/DB/RLS) permanece aberto** 🔴; nenhum isolamento foi afirmado.
- **2 skips pré-existentes**: `auth-before.spec.ts:239` (aprovação pendente do ADR auth) e
  `control-plane/test/rls-denial.spec.ts` (provisionamento B2).
- **Flake residual pré-existente**: `security-logs.spec.ts` estourou `testTimeout` 5s por CPU
  (scrypt N=2^17) em 1 de 24 runs; não reproduzido nos 12 finais. Não é regressão desta fatia.
- **Guard de migration**: version-guard por hash sem sentinela; reset parcial (tabelas dropadas,
  controle mantido) falha alto com `relation does not exist`, nunca verde silencioso. Risco baixo.
- **API_BASE duplicado** em `accounts.service.ts` (espelho de `session.ts`), documentado.
- **Promoção pós-insert não transacional**: 401/404/5xx após insert Supabase deixam conta com
  `is_default=false`; padrão pré-existente, agora cruzando serviços.
- **ADR-002 corrigido**: 17 promoções por `grep TODO = 0` demovidas (60/126, 47,6%) após
  restauração do `TODO-FE-07`; VERIFY/H6/estado reconciliados. ADR-002 segue bloqueado.
- **Brain MCP indisponível** nesta sessão; nenhuma decisão registrada no Brain (`brainStore: []`).

## 7. Portões

| Portão | Status | Base |
|---|---|---|
| P1→P2 (SPEC) | `not_evidenced` | aprovação de SPEC não localizada; não afirmada |
| P2→P3 (TASKS) | aprovado | `tasks-gate` PASS 9/9 (`TASKS.md` §6) |
| P3 (implementação) | aprovado | `d5ca6e1` + working tree; review 0 crítico/alto |
| P4/P5 | **aprovado** | H1/H2/H4 verdes; QA `READY_FOR_P5` |
| P5→P6 | **aprovado** | rastreabilidade 67/75 = 89,3% após decisão de 2026-12-03 (`DECISAO-P6-RECONCILIACAO.md`) |

**Próximo passo:** archive do ADR-001 (mover para `.spec/archive/` e atualizar `ADR-INDEX.md`
para `merged`), somente com pedido explícito do humano. P6 de verificação já está aprovado; os
8 checkboxes abertos são artefatos de planejamento que nunca existiram e não bloqueiam o P6.
