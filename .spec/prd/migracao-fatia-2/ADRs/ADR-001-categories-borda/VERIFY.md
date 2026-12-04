# VERIFY — ADR-001: borda `categories` no app dono

> **Veredito P5: APROVADO.** 18/18 requisitos `proven` (QA independente, 2 rodadas).
> **P6: APROVADO em 2026-12-04** — 109/111 checkboxes (98,2%) ≥ 80%, com decisão humana explícita;
> archive do PRD ocorre somente após o merge humano da PR.
>
> **Data:** 2026-12-04 · **Branch:** `adr/migracao-fatia-2/01-categories-borda`
> **Base:** `develop@ceab236` · **Q4:** C2 + E1 agora + E2 pré-condição (`DECISAO-Q4.md` §0)
> **Matriz QA:** `harness/adr-001-categories-verify.{json,md}` (gitignored)

## 1. Suíte (medida independentemente)

| Comando | exit | Resultado |
|---|---|---|
| `cd backend && npm run test:run` | 0 | 48 arquivos pass / 1 skip; **276 passed / 2 skipped (278)**, estável em 2×QA + 5×eng + 2×orq |
| `cd backend && npx vitest --run apps/cliente/test/golden` | 0 | 8 arquivos; **60/60** |
| `cd backend && npm run build` | 0 | `nest build cliente && control-plane` |
| `cd backend && npm run typecheck` | 0 | `tsc --noEmit` |
| `cd backend && npm run test:gate` | 0 | 33/33; G1: 114 arquivos, 0 cruzados/0 módulos/0 env/0 segredo |
| `npm run test:run` (root) | 0 | **259 arquivos / 1791 testes** |
| `npm run typecheck` (root) | 0 | `tsc --noEmit` |

Os 2 skips são pré-existentes (B2/`RLS_DB_AVAILABLE`). Nenhum skip novo.

## 2. Matriz de requisitos (18/18 `proven`)

| ID | Evidência principal |
|---|---|
| RF-01 | `categories-edge.spec.ts` — dono via `Principal.sub`; sub não-UUID ⇒ 404 sem eco |
| RF-02 | filtro `eq(userId)` em toda leitura; `usageCount` em lote, sem N+1 |
| RF-03 | `v1/index.ts` aditivo (54+/0−); `categories-controller` 5 rotas da SPEC §5.4 |
| RF-04 | create/update preservam `name`/`type`/`color_hex`; 400 nomeia campo (inclusive plural) |
| RF-05 | delete atômico guard→count→DELETE; 409 com `usageCount`; 0 linhas ⇒ 404; sombra |
| RF-06 | fixture `frozen`/`humano`/2026-12-04; estação "depois" ao vivo com `divergences: []` |
| RF-07 | rollback aditivo 0 diff; 0 DROP/DELETE; identidades efêmeras por spec |
| RF-08 | `categories.http.ts` em sombra; store/tela e 4 consumidores no legado |
| RF-09 | defaults de 12 categorias no trigger Supabase; Nest não provisiona |
| RF-10 | `parent_id`/`is_system`/`icon_code`/`spending_limit_cents` fora do contrato/DDL |
| RF-11 | 0 `tenant_id` em `src/categories` e na migration 002 |
| RF-12 | nenhuma afirmação de isolamento em produção; E2 aberto |
| NFR-01 | `CLIENTE_DATABASE_URL` mantida; 0 variável nova em `env.schema.ts` |
| NFR-02 | C2 `f|f`, membro INHERIT, sem `SET ROLE`; `WITH CHECK` real; `accounts` sem `42501` |
| NFR-03 | rótulos "prova local E1, não produção"; guard de linguagem |
| NFR-04 | migrations 002/003 aditivas; 0 deleção em `frontend/`/`supabase/` |
| NFR-05 | 0 import cruzado/`CONTROL_PLANE_DB`/`@supabase` na borda |
| NFR-06 | build/typecheck 0 |

## 3. Rastreabilidade de checkboxes

`TASKS.md`: **109 `[x]` / 2 `[ ]`** (111) = **98,2%**.

Abertos por decisão, não por falta de prova:
- **NFR-02:167** — `Flip` da URL de produção: intencionalmente não executado (E2 aberto; credencial de ops).
- **NFR-04:86** — item condicional ("só se a guarda apontar violação"); a guarda não apontou.

## 4. Fixture golden

- `status: frozen`, `aprovado_por: humano`, `data: 2026-12-04`, capturada sob `SET LOCAL ROLE authenticated` + claim (`rolbypassrls=false` medido).
- 6 casos congelados (listar, criar, atualizar próprio, atualizar estrangeiro, excluir sem uso, negação cross-tenant A=12/B=0) + 1 **BLOCKED** documentado: `excluir com uso` (seed em `public.transactions` falha em `enforce_tenant_quota`); coberto na borda por `categories-delete.spec.ts`.
- Identidades efêmeras por spec eliminam a corrida de `categories_pkey`; prova de concorrência dedicada.

## 5. Harness H1–H6

| Portão | Estado | Evidência |
|---|---|---|
| H1 | ✅ | backend 276/2 estável; root 1791 |
| H2 | ✅ | `test:gate` 33/33; build/typecheck 0 |
| H3 | n/a | nenhuma UI/tela alterada; cliente HTTP em sombra |
| H4 | ✅ escopo | QA 18/18 + 2 pareceres de review (0 crítico/alto) |
| H5 | ✅ | sem servidor/porta; encerramentos por PID quando houve |
| H6 | ⏸ | apto 98,2%; aprovação/archive pendentes de HITL |

## 6. Limitações e dívidas declaradas

- **E2 não executado** — produção 🔴; E1 prova o mecanismo 🟠. Role/credencial C2 de produção é de ops.
- **`cliente.transactions` ausente em produção** — list/usage/patch/delete respondem **503 `usage-source-missing`** (fail-closed, nunca 0); delete permanece em sombra até a fatia de `transactions`.
- **Golden não capturou "excluir com uso"** — BLOCKED por quota do Supabase; sem outcome forjado.
- **Defaults de 12 categorias** seguem no trigger Supabase; Nest não provisiona.
- **`CategoryInUseError` duplicado** entre `categories.service.ts` e `categories.http.ts`; unificação fica para o cutover (`instanceof` da tela).
- **Rollback usa adaptador** sobre `cliente.categories`, não o PostgREST legado real.
- **CI exige CREATEDB** para `categories-usage-source.spec.ts` (banco isolado).
- **Cutover não executado** — store/tela e 4 consumidores no legado (ADR §9/D4).
- **Brain MCP indisponível**; `brainStore: []`.

## 7. Portões

| Portão | Status | Base |
|---|---|---|
| P1→P2 (SPEC) | aprovado | `spec-gate` 9/9 |
| P2→P3 (TASKS) | aprovado | `tasks-gate` PASS 9/9; `<!-- scope: adr/ADR-001 -->` |
| P3 (implementação) | aprovado | review APPROVED + recheck APPROVED |
| P4/P5 | **aprovado** | QA `READY_FOR_P5`; 18/18 proven |
| P5→P6 | **aprovado** | 109/111 = 98,2% ≥ 80%; decisão humana registrada em 2026-12-04 |

**Próximo passo:** commit/PR desta unidade; após merge humano, archive do PRD `migracao-fatia-2`.
