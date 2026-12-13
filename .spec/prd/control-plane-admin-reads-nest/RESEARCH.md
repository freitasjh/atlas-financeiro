# RESEARCH — `control-plane-admin-reads-nest` (parecer técnico anexo do engineer)

> **prd-id**: `control-plane-admin-reads-nest` · **Jira**: `AF-9` · **Data**: 2026-12-10 · **Dono do artefato**: engineer
> **Entrada**: `PRD.md` §16 aprovado em 2026-12-10 (`PRD.md:327-333`), D-01 decidida (`PRD.md:279`), D-02..D-05 abertas para parecer (`PRD.md:280-283`), D-06 golden/smoke (`PRD.md:284`).
> **Natureza**: parecer técnico anexo, insumo para ADR. **Não decide, não aprova, não assina PRD/ADR/SPEC/TASKS.** Nenhum código, migration, config, estado, branch, commit, PR ou Jira foi escrito por este artefato. Idioma pt_BR.

---

## 0. Parecer técnico anexo — síntese

| Campo | Parecer |
|---|---|
| **Status** | Emitido em 2026-12-10; md-only; 4 pareceres (D-02..D-05) com recomendação técnica **não decisória**; D-06 (golden) **BLOQUEADO** sem baseline (§6). |
| **Viabilidade** | Viável com condições. O padrão a seguir já existe: módulo `operator-auth` com `domain` puro/`application`/`adapters`/`public` (`backend/apps/control-plane/src/operator-auth/operator-auth.module.ts:58-132`), contrato v1 `strictObject` aditivo (`backend/libs/shared-contracts/src/v1/index.ts:9-24`), guard assíncrono com sessão em DB e MFA por papel (`backend/apps/control-plane/src/auth/auth.guard.ts:27-52`; `session-store.ts:44-66`), adapters `pg` sob `SET LOCAL ROLE control_plane_app_role` (`backend/apps/control-plane/src/database/control-plane-app-role.ts:10-31`). **Condicionada** a: (a) o banco do control-plane enxergar `public`/`auth`/`private` das definições vigentes — hoje o papel só tem grants em `control_plane` (`backend/migrations/012_control_plane_auth.sql:157-164`, ver §3); (b) substituir `auth.uid()`/`auth.jwt()` das funções legadas por ator explícito (`Principal.sub`); (c) decidir a trilha `admin_audit` das 3 leituras auditadas. |
| **Riscos** | Redefinição posterior tomada como origem (mitigado: última `CREATE OR REPLACE` por RPC conferida em §2.1); `auth.uid()` dentro das funções copiadas (retorna nulo sem JWT Supabase — inferência a partir de `0037:47-48` e `0043:51`); perda silenciosa da trilha de leitura; PII (documento cru em `admin_get_tenant`, e-mail do owner no predicado de busca, ids de PSP no jsonb de billing); deriva de tipos (`bigint`→string no driver `pg`, `date`/`timestamptz`, `char(11/14)`); `p_tenant` null de `get_tenant_usage` sem equivalente de operador; E2 permanece staging local. Detalhes em §7. |
| **Premissas** | 10 premissas do PRD (`PRD.md:94-105`, PRE-01..PRE-10) + 6 novas deste parecer (P-R1..P-R6, §8). Nenhuma promovida a fato. |
| **Fonte** | Código local com `arquivo:linha` (§2.1), 3 notas do brain lidas integralmente (§2.2), saída real do `runPrdChecks` (§10). Nenhuma fonte externa nova é recomendada — o stack (Nest, Zod, `pg`/Drizzle) já está instalado no destino; qualquer recomendação sem fonte local está rotulada **inferência**. |
| **Ponto de HITL** | Humano decide D-02..D-05 **antes do ADR**; D-06 permanece bloqueado até baseline existir. Engineer não inventa DSN, URL, grant de produção, número de paridade nem resultado de teste. |

**Recomendações técnicas em uma linha** (não são decisões):

| Decisão | Recomendação técnica | Alternativa principal |
|---|---|---|
| D-02 | Schema v1 **por endpoint**: envelope `{version:'v1', data}` (`strictObject`) por leitura, com o miolo preservando a forma de fio atual (array/objeto/escalar) e mapeamento de nomes só no client | Envelope composto único com união discriminada das 13 respostas |
| D-03 | **Funções SQL estreitas copiadas** para o schema `control_plane`, com `p_actor` explícito substituindo `auth.uid()`, gate legado removido da função (guards Nest decidem) e `EXECUTE` só para `control_plane_app_role`; trilha `admin_audit` preservada com o ator explícito | Reimplementação das 13 consultas em TS no adapter (SQL cru/Drizzle) |
| D-04 | Paridade literal por RPC conforme matriz §3.1, com 1 exceção proposta: `get_tenant_usage` exige `p_tenant` (null vira 400 nomeado), porque o modo null legado resolve o tenant gravável do chamador e o operador não tem tenant gravável | Preservar null com semântica nova inventada no adapter |
| D-05 | `AuthGuard` (MFA por sessão, sem `@AllowMfaPending`) + `RolesGuard('super_admin')` por rota; erros v1 nomeados por caso (§5.4) sem PII; `must_change_password` legado sem equivalente (decisão HITL) | Autorização rechecada dentro do caso de uso (application), sem guards por rota |

---

## 1. Limites deste parecer

- Escopo de escrita cumprido: **somente este arquivo**. PRD, ADR-INDEX, ADR, SPEC, TASKS, código, config, migrations, estado e Jira intactos.
- Não reivindico execução de suíte, smoke, typecheck, build, E2 nem consulta a banco/nota de teste. O único comando executado foi o check estrutural em §10 — reportado cru.
- Spikes em §9 estão **propostos e timeboxed, não executados**. Nenhum resultado de spike é afirmado (critério C3).
- Onde não há fonte, rotulo **inferência**. Em especial: se `CONTROL_PLANE_DATABASE_URL` aponta para o mesmo cluster/banco onde vivem `public`/`auth`/`private` é **premissa não validada** (P-R1) — o repo só diz que ela é separada de `CLIENTE_DATABASE_URL` (`backend/migrations/012_control_plane_auth.sql:3`), sem afirmar o catálogo visível.
- Nenhum segredo, DSN, URL de banco ou credencial é reproduzido neste documento.
- Divergências de leitura entre PICCO/PRD e o checkout estão em §2.3; nenhuma foi "corrigida" aqui por inferência.

---

## 2. Fontes

### 2.1 Código local (lido nesta sessão, 2026-12-10)

| Tema | Fonte com linha |
|---|---|
| PRD integral (§16 aprovado, D-02..D-08) | `.spec/prd/control-plane-admin-reads-nest/PRD.md:1-333` |
| Allowlist das 13 leituras + 4 escritas | `frontend/src/internal/data/internal-client.ts:55-76` |
| Furo atual: sessão Supabase legada antes do request | `internal-client.ts:99-110,151-169` (`hasSupabaseSession` em `:154`, `supabase.rpc` em `:158`) |
| Fachada estável `readInternalRpc`/`writeInternalRpc` | `internal-client.ts:171-189` |
| Único caminho de leitura das telas | `frontend/src/internal/ui/use-internal-read.ts:26-66` (`readInternalRpc` em `:49`) |
| Tipos de fio atuais das telas | `frontend/src/internal/data/internal-types.ts:9-133` |
| Consumidores (páginas) | `internal-tenants-page.tsx:72-94`; `internal-tenant-detail-page.tsx:89,131,225,264,319-326`; `internal-audit-page.tsx:48-52`; `internal-home-page.tsx:63-65`; `internal-telemetry-page.tsx:32` |
| `admin_list_tenant_switches` sem consumidor | só allowlist (`internal-client.ts:63`) e tipo gerado (`frontend/src/types/supabase.ts:602`) — conferido por grep em `frontend/src/internal/**` |
| Definições vigentes (última `CREATE OR REPLACE` por RPC) | `0039:81-219` (list/count); `0043:21-69` (get_tenant); `0042:78-109` (members); `0037:132-190` (audit page); `0060:159-247` (billing); `0064:58-165` (usage); `0069:216-259` (switches); `0071:68-207` (series+mrr); `0078:107-152,287-352` (quota+invites pendentes); `0079:81-147` (onboarding state) |
| Redefinições anteriores (não vigentes) | `0031:33,117`; `0036:51,138`; `0032:107`; `0033:417`; `0034:446`; `0042:26` — substituídas pelas acima; grep §10 confirma 0 redefinição após o corpo vigente citado |
| Gates legados | `0035:66-82` (`is_admin` = alias de `is_super_admin`); `0037:39-99` (`private.is_aal2()` via `auth.jwt()`, `is_super_admin()` via `auth.uid()`+`profiles`) |
| Trilha `admin_audit` nas leituras | `0043:49-51`; `0060:179-181`; `0064:98-99` (ator = `auth.uid()`); consumo de cota em `0078:107-121,138,147` |
| Padrão fatia 1 (módulo, controller, facade) | `operator-auth.module.ts:58-132`; `operator-auth/adapters/http/operator-auth.controller.ts:98-223`; `operator-auth/public/operator-auth.facade.ts` (via `operator-auth.module.ts:92-129`) |
| Autorização fatia 1 | `auth/auth.guard.ts:27-52`; `auth/session-store.ts:17,44-66` (`MFA_REQUIRED_ROLES=['super_admin']`); `auth/roles.guard.ts:15-29`; `auth/public/index.ts:1-22`; `auth/allow-mfa-pending.decorator.ts` (fatia 1 usa `@AllowMfaPending()` nas rotas de bootstrap, `operator-auth.controller.ts:142-216`) |
| DB do control-plane | `database/database.providers.ts:14-36` (pool de `CONTROL_PLANE_DATABASE_URL`, `search_path=control_plane` no probe); `database/control-plane-app-role.ts:10-31` (`SET LOCAL ROLE` + `app.control_plane_sub`) |
| Grants atuais do papel | `backend/migrations/012_control_plane_auth.sql:23-24,157-164` (só schema `control_plane`; tabelas de auth) |
| Contrato v1 | `backend/libs/shared-contracts/src/v1/index.ts:9-24` e ss. (`strictObject` + `version:'v1'`); `frontend/src/contract/v1.ts` (re-exporta) |
| Client HTTP do operador | `frontend/src/internal/data/internal-http.ts:24-35` (rotas `INTERNAL_AUTH_ROUTES`), `:157-174` (Bearer em memória, 1 refresh em 401 — conforme PRD `§13`) |

### 2.2 Brain (busca + leitura integral, 2026-12-10)

| Decisão/tema | Fonte |
|---|---|
| Ciclo fatia 1: escopo, aceite por fatia, RPCs admin 13+4 fora da fatia 1 | `regras/projetos/atlas-financeiro/control-plane-auth-ciclo` |
| Direção Java-ready: modular monolith, domain puro → application → adapters, `public/` por módulo, port só externo, v1 como ACL | `arquitetura/projetos/atlas-financeiro/control-plane-arquitetura-java-ready`; ratificado em `.spec/prd/control-plane-auth-nest/ADR-INDEX.md:15` (citado em `PRD.md:21`) |
| Decisões técnicas da fatia 1 (D-02..D-06 dela) e E2 aberto | `regras/projetos/atlas-financeiro/control-plane-auth-decisoes-tecnicas` |

### 2.3 Divergências e observações de leitura (não silenciosas)

1. **Linha da allowlist**: o PICCO cita `internal-client.ts:16-30`; o checkout observado tem a lista em `:55-69`. Mesmos 13 nomes (`PRD.md:17` já registra). Este parecer usa `:55-69`.
2. **Cabeçalho do PRD vs §16**: `PRD.md:10-12` diz "§16 pendente", mas `PRD.md:327-333` registra aprovação HITL em 2026-12-10. Vale o §16; o cabeçalho está desatualizado (não corrigi — fora do escopo de escrita).
3. **Billing entrega mais do que o tipo declara**: a SQL devolve `psp_subscription_id`/`psp_customer_id` (`0060:196-197`) e `psp_invoice_id`/`psp_payment_id` (`0060:224-225`), mas `TenantBillingSubscription`/`TenantBillingInvoice` (`internal-types.ts:100-126`) não os declaram e as páginas internas não os consomem (grep em `frontend/src/internal/**` = 0). Paridade literal de SQL ≠ paridade de contrato v1: excluir PSP do v1 é **estreitamento proposto** (§4.2/D-02), não fato.
4. **`admin_mrr_summary` ignora a competência nas somas**: `v_comp` é calculada (`0071:159-163`) e devolvida, mas MRR/`past_due`/`overdue` somam a história inteira sem filtro de data (`0071:165-184`). Preservar é paridade; "corrigir" seria mudança de regra (HITL, §7).
5. **Bodies posteriores conferidos**: nenhuma das 13 é redefinida depois do corpo citado como vigente (grep em `supabase/migrations/0080*`..`0101*` = 0 `CREATE OR REPLACE` para os 13 nomes). Uso posterior existe como **consumo**, não redefinição: `0074:154,220` chama `get_tenant_usage`/`list_admin_audit_page` por dentro de outra leitura.

---

## 3. Inventário das 13 RPCs (corpo vigente por RPC)

### 3.1 Assinatura, parâmetros, defaults, clamps e ordenação

| # | RPC (corpo vigente) | Parâmetros e defaults | Clamps/validações | Ordenação |
|---|---|---|---|---|
| 1 | `admin_list_tenants` (`0039:81-88`) | `p_search=null`, `p_status=null`, `p_sort='created_at'`, `p_dir='desc'`, `p_limit=20`, `p_offset=0` | `p_limit` 1..100 (`:113`); `p_offset>=0` (`:114`); sort whitelist `created_at/name/plan/status` senão `tenant-sort-invalid` (`:121-131`); status whitelist `trial/active/past_due/canceled` senão `tenant-status-invalid` (`:133-136`); busca com escape de LIKE `%/_/\` literal (`:108`) | coluna da whitelist + `id ASC` fixo (`:149`) |
| 2 | `admin_count_tenants` (`0039:169-173`) | `p_search=null`, `p_status=null` | mesmo predicado/escape/validação de status da #1 (`:180-206`) | — (total) |
| 3 | `admin_get_tenant` (`0043:21`) | `p_tenant` (obrigatório) | inexistente → `tenant-not-found` (`:44-47`) | linha única (RETURNS TABLE) |
| 4 | `admin_list_members` (`0042:78`) | `p_tenant` (obrigatório) | nenhum clamp — **sem paginação** | `created_at ASC` (`:98`) |
| 5 | `list_admin_audit_page` (`0037:132-137`) | `p_tenant=null`, `p_action=null`, `p_limit=20`, `p_offset=0` | `p_limit` 1..100 (`:156`); `p_offset>=0` (`:157`); ação whitelist de 9 (`:163-170`): `grant_admin, revoke_admin, change_plan, tenant_status_changed, quota_override, grant_super_admin, revoke_super_admin, mfa_enrolled, other` | `at DESC, id ASC` (`:178`) |
| 6 | `admin_get_tenant_billing` (`0060:159`) | `p_tenant` (obrigatório) | inexistente → `tenant-not-found` (`:175-177`); faturas cap fixo 50 (`:231`) | faturas `competencia DESC, id ASC` (`:211,230`) |
| 7 | `get_tenant_usage` (`0064:58`) | `p_tenant=null` (**dupla semântica**, ver §4.3) | sem `auth.uid()` → `not-authenticated` (`:84-86`); explícito+admin inexistente → `tenant-not-found` (`:94-96`); explícito+não-membro → `tenant-not-member` (`:103-108`); sem `plan_limits` → `plan-limits-missing` (`:125-127`) | 5 linhas fixas na ordem do `VALUES` (`:150-155`) |
| 8 | `admin_list_tenant_switches` (`0069:216-220`) | `p_tenant=null`, `p_limit=20`, `p_offset=0` | `p_limit` 1..100 (`:234`); `p_offset>=0` (`:235`) | `switched_at DESC, id DESC` (`:247`) |
| 9 | `admin_usage_series` (`0071:68-72`) | `p_from=null`, `p_to=null`, `p_tenant=null` | `p_to<p_from` → `usage-range-invalid` (`:103-105`); >24 competências → `usage-range-invalid` (`:107-115`) | `competencia ASC, tenant_id ASC` (`:125`) |
| 10 | `admin_mrr_summary` (`0071:139`) | `p_competencia=null` | nenhuma além do gate | objeto único (sem ordenação) |
| 11 | `admin_list_pending_invites` (`0078:287-290`) | `p_limit=20`, `p_offset=0` | `p_limit` 1..100 (`:304`); `p_offset>=0` (`:305`) | `requested_at DESC, invited_user_id ASC` (`:345`) |
| 12 | `admin_tenant_onboarding_state` (`0079:81`) | `p_tenant` (obrigatório) | inexistente → `tenant-not-found` (`:105-107`) | `missing` em ordem fixa `membership, acceptance, subscription` (`:109-134`) |
| 13 | `admin_invite_quota` (`0078:130`) | nenhum (ator vem de `auth.uid()`, `:138`) | resultado `GREATEST(20-consumo,0)` 0..20 (`:147`); consumo = `count` de `tenant_onboard_invite_requested` do ator na janela de 1h (`0078:107-121`) | escalar |

Defaults derivados (não são default de parâmetro):

- #9 `admin_usage_series`: `p_to` ausente → mês corrente em `America/Sao_Paulo` truncado (`0071:93-97`); `p_from` ausente → `p_to − 11 meses` = **12 competências** (`:98-101`); ambos truncam dia/hora via `date_trunc('month', …::timestamp)`.
- #10 `admin_mrr_summary`: `p_competencia` ausente → mês corrente SP truncado, devolvido como `competencia` (`0071:159-163,187`) — mas **não filtra** as somas (ver §2.3.4).
- #7 `get_tenant_usage` (modo null): `p_tenant` null resolve `private.resolve_writable_tenant(v_uid)` e devolve **0 linhas** se o chamador não tem tenant gravável (`0064:88-92`; definição em `0061:150`); janela de `transactions` = mês SP via `private.sp_month_start()` (`0064:132`; `0061:122-136`).

### 3.2 Retorno, gate legado, trilha legada e consumidor na tela

| # | RPC | Retorno vigente | Gate legado | Trilha legada | Consumidor |
|---|---|---|---|---|---|
| 1 | `admin_list_tenants` | TABLE 10 cols: `id, kind, cpf char(11), cnpj char(14), razao_social, nome_fantasia, plan_id, subscription_status, created_at, owner_user_id` (`0039:89-100`) | `is_admin()` senão `not-admin` (`:117-119`) | nenhuma | `internal-tenants-page.tsx:84` (`listArgs` em `:72-82`) |
| 2 | `admin_count_tenants` | `bigint` (`0039:173`) | `is_admin()` (`:185-187`) | nenhuma | `internal-tenants-page.tsx:85`; `internal-home-page.tsx:64` (sem args) |
| 3 | `admin_get_tenant` | TABLE 8 cols com `document` = cpf/cnpj por `kind` (`0043:22-31,54-56`) | `is_admin()` (`:40-42`) | **sim**: `INSERT admin_audit(actor=auth.uid(), target=tenant, tenant, 'other', 'internal_admin_read')` (`:49-51`) | `internal-tenant-detail-page.tsx:319` (lê `[0]`, `:346`) |
| 4 | `admin_list_members` | TABLE `user_id, role, created_at` (`0042:79-83`) | `is_admin()` (`:90-92`) | nenhuma | `internal-tenant-detail-page.tsx:225` |
| 5 | `list_admin_audit_page` | TABLE 9 cols (`0037:138-148`) | `is_admin()` (`:159-161`) | nenhuma (é a própria trilha) | `internal-audit-page.tsx:48`; `internal-tenant-detail-page.tsx:264` |
| 6 | `admin_get_tenant_billing` | jsonb `{subscription, invoices:{items,total}, usage:null}` (`0060:234-238`); inclui ids PSP no jsonb (§2.3.3) | `is_super_admin()` direto (`:171-173`) | **sim** (`:179-181`) | `internal-tenant-detail-page.tsx:131` |
| 7 | `get_tenant_usage` | TABLE 5 linhas fixas `transactions/accounts/credit_cards/budgets/members`, `used bigint`, `limit_max int` nullable = ilimitado (`0064:59-63,150-155`) | misto: autenticado; explícito exige `is_admin()` **ou** membership (`:93-109`) | **sim, só no modo explícito+admin** (`:98-99`) | `internal-tenant-detail-page.tsx:89` (sempre com `p_tenant` da rota) |
| 8 | `admin_list_tenant_switches` | TABLE 5 cols `actor_id, from_tenant_id, to_tenant_id, switched_at, source` (`0069:221-227`) | `is_super_admin()` (`:237-239`) | nenhuma (agregado, `:214`) | **nenhum** (§2.1) |
| 9 | `admin_usage_series` | TABLE `competencia date, tenant_id, events bigint` (`0071:73-77`) | `is_super_admin()` (`:89-91`) | nenhuma | `internal-home-page.tsx:65`; `internal-telemetry-page.tsx:32` (ambos sem args) |
| 10 | `admin_mrr_summary` | jsonb 6 chaves congeladas: `competencia, mrr_cents, active_count, past_due_count, overdue_cents, overdue_count` (`0071:186-193`); MRR só de `active` (`:165-171`) | `is_super_admin()` (`:155-157`) | nenhuma | `internal-home-page.tsx:63` (sem args) |
| 11 | `admin_list_pending_invites` | TABLE 4 cols `invited_user_id, requested_at, age_hours, state='invite-pending'` (`0078:291-296,320-325`); derivada de `admin_audit` sem e-mail/nome (`:311-344`) | `is_admin()` (`:307-309`) | nenhuma (leitura derivada) | `internal-tenants-page.tsx:89-93` (`enabled: invitesOpen`) |
| 12 | `admin_tenant_onboarding_state` | TABLE 1 linha `tenant_id, state, missing text[]`; `state` ∈ `onboarding-complete|tenant-provision-failed` (`0079:136-142`) | `is_admin()` (`:97-99`) | nenhuma | `internal-tenant-detail-page.tsx:322-326` |
| 13 | `admin_invite_quota` | `integer` 0..20 (`0078:131,147`) | `is_admin()` (`:141-143`) | nenhuma | `internal-tenants-page.tsx:94` (`enabled: invitesOpen`) |

Notas de forma que afetam D-02:

- PostgREST devolve TABLE como **array** (a página lê `[0]` em `internal-tenant-detail-page.tsx:346-348`), jsonb como **objeto** (#6, #10) e escalar como **número** (#2, #13). Os tipos de tela espelham isso (`internal-types.ts:29-38,82-90,128-133`), exceto `missing: string[] | null` (#12, `internal-types.ts:79`) — a SQL devolve `text[]` sempre presente (`0079:136-142`), então `null` no tipo é folga da tela, não da função.
- `bigint` (#2, e `used`/`events`/`*_cents` em #7/#9/#10) chega ao JS como número nas telas (`internal-home-page.tsx:64` tipa `number`). No driver `pg` do adapter, `bigint` tende a vir como **string** (inferência de comportamento de driver — não verificada neste parecer, P-R4); somar em centavos exige regra explícita no adapter.
- `char(11)/char(14)` (#1 `cpf`/`cnpj`) pode vir com padding de `bpchar` (inferência, P-R5) — a tela hoje só recebe via PostgREST.

### 3.3 Lacunas do control-plane hoje

| Lacuna | Evidência |
|---|---|
| Nenhum módulo/rota de leitura admin existe | `app.module.ts:9-21` importa só `Auth`, `OperatorAuth`, `Health`, `Contracts` |
| Papel da app sem acesso a `public`/`auth`/`private` | `012:157-164` concede só tabelas de `control_plane`; `database.providers.ts:20-21` fixa schema `control_plane` |
| Sem `set_config` de claims Supabase | adapter existente usa `SET LOCAL ROLE` + `app.control_plane_sub` (`control-plane-app-role.ts:17-21`); nada escreve `request.jwt.claims` — logo `auth.uid()`/`auth.jwt()` dentro de função legada chamada pelo Nest devolveria nulo/false (inferência a partir de `0037:47-48`, `0043:51`) |
| Sem schema v1 de leitura admin | `shared-contracts/src/v1/index.ts` (nenhum schema das 13 formas; tipos atuais vivem só em `internal-types.ts:9-133`) |
| `must_change_password` sem coluna no control-plane | legado levanta `first-access-password-change-required` (`0037:89-91`); `control_plane.operators` não tem essa coluna (`012:27-35`) |
| Sem consumidor/smoke para #8 switches | §2.1 — endpoint e contrato testável por teste direto, sem tela |

---

## 4. Pareceres D-02..D-05

Critérios por alternativa (C2/C4): custo, acoplamento, testabilidade, segurança, aderência ao stack e reversibilidade. **Recomendação técnica ≠ decisão** — quem decide é o HITL (§9).

### 4.1 D-02 — Forma do contrato v1 (schema por endpoint vs envelope composto)

**Alternativa A — schema por endpoint (recomendada).** Um `strictObject` de request e um de resposta por leitura, sob o envelope já vigente `{version:'v1', data}` (`operator-auth.controller.ts:108-117`); o miolo de `data` preserva a forma de fio atual (array para TABLE, objeto para jsonb #6/#10, escalar para #2/#13); o client mapeia os 13 nomes antigos para 13 rotas v1 e desempacota `data`, mantendo `readInternalRpc`/`INTERNAL_READ_RPCS` estáveis para as páginas (`internal-client.ts:55-69,171-177`).

| Critério | Avaliação |
|---|---|
| Custo | 13 pares request/response no `shared-contracts` + 13 rotas finas; é o padrão já repetido no repo (ex.: `categoryEnvelope`/`categoryListEnvelope`, `index.ts:84-96`) |
| Acoplamento | Baixo: cada tela consome só o seu schema; trocar uma forma não toca as outras 12 |
| Testabilidade | Cada schema valida isolado (inclui teste "campo de dono → 400 nomeando o campo", `PRD.md` M3) |
| Segurança | `strictObject` rejeita `user_id`/`sub`/`tenant_id` de dono por construção; excluir PSP do miolo de #6 é decisão de schema visível (§2.3.3) |
| Aderência | Total: é o padrão fatia 1 (`version:'v1'` literal + `strictObject`) |
| Reversibilidade | **Fácil**: schema novo é aditivo; remover/renomear rota não afeta as demais |

**Alternativa B — envelope composto único.** Um envelope genérico `{version:'v1', data}` com união discriminada das 13 respostas (e possivelmente 1 rota `POST /admin/reads` com `name`+`args` espelhando a RPC).

| Critério | Avaliação |
|---|---|
| Custo | Menor em número de rotas, maior em tipos: a união de 13 formas (`bigint`, `date`, `text[]`, jsonb aninhado) num schema só dificulta reuso e versionamento parcial |
| Acoplamento | **Alto**: qualquer mudança de forma toca o schema comum; o client vira um despachante por nome — espelha a allowlist atual, mas carrega o acoplamento RPC para dentro do v1 |
| Testabilidade | Validação por nome exige fixtures das 13 formas num lugar só |
| Segurança | Agregação de parâmetros num body único (`Record<string,unknown>`) enfraquece o `strictObject` por endpoint — campo extra só é detectado após o dispatch |
| Aderência | Média: envelope sim, rota única não (fatia 1 é 1 rota por operação, `operator-auth.controller.ts:119-223`) |
| Reversibilidade | **Difícil**: migrar depois de consumidores fiados no despachante é refactor de contrato inteiro |

**Recomendação técnica**: A. Preservar a forma do miolo (array/objeto/escalar) é o que mantém as páginas intocadas (`internal-types.ts:9-133` continua válido como molde, salvo PSP em #6 — HITL). **HITL**: confirmar excluir PSP de #6 do v1 e confirmar escalares (`bigint`→`number` no JSON) vs `string` de precisão.

### 4.2 D-03 — Onde vive o SQL e a trilha `admin_audit`

**Alternativa A — funções estreitas copiadas para `control_plane` (recomendada).** Cada leitura vira uma função SQL no schema `control_plane` com o corpo vigente (§3) e três cortes mecânicos: (i) **gate legado removido da função** — quem autoriza é `AuthGuard`+`RolesGuard` da fatia 1 (§4.4); (ii) **`auth.uid()` → parâmetro `p_actor uuid`** semeado pelo adapter a partir de `Principal.sub` (nunca do payload); (iii) `EXECUTE` revogado de todos e concedido só a `control_plane_app_role`, executada sob `SET LOCAL ROLE` como hoje (`control-plane-app-role.ts:17-21`). Funções auxiliares que o corpo chama (`private.sp_month_start`, `private.invite_consumption`, `private.resolve_writable_tenant` se aplicável) são copiadas junto ou substituídas por expressão equivalente com o mesmo texto.

| Critério | Avaliação |
|---|---|
| Custo | Médio: 13 cópias com diff pequeno; revisão é diff-contra-a-origem (`0039`/`0043`/…), item a item |
| Acoplamento | Médio-baixo: o adapter chama função nomeada; o domínio não conhece SQL. **Depende de P-R1** (o banco do control-plane precisa enxergar `public.*`/`auth.users` que os corpos leem — ex.: `EXISTS auth.users` em `0039:147,201-205`; se for banco separado, a cópia não roda e a alternativa morre) |
| Testabilidade | Alta: paridade é SQL contra SQL — mesma fixture, `ORDER BY`/clamp/`jsonb_agg` idênticos por construção; golden vira comparação de saída (§6) |
| Segurança | Boa se o corte (ii) for disciplinado: ator só do token; `EXECUTE` fechado no papel da app; trilha preservada com ator explícito nas 3 leituras auditadas (#3/#6/#7) em vez de `auth.uid()` nulo |
| Aderência | Alta: "SQL padrão legível pelo Java" e migrações SQL puro são a direção ratificada (brain `arquitetura/.../control-plane-arquitetura-java-ready`, D5) |
| Reversibilidade | **Média**: trocar para TS depois é reescrever adapters; manter as duas cópias vivas (legada e `control_plane`) exige teste de paridade contínuo enquanto a legada existir (ela continua existindo para as 4 escritas) |

**Alternativa B — reimplementação TS no adapter.** As 13 consultas reescritas em SQL cru parametrizado ou Drizzle dentro dos adapters do módulo novo.

| Critério | Avaliação |
|---|---|
| Custo | **Alto**: reescrever escape de LIKE+trgm (`0039:108,140-153`), derivação de convites com CTE sobre `admin_audit` (`0078:311-347`), `jsonb_agg` ordenado de faturas (`0060:208-232`), janela SP de usage (`0064:129-148`) — cada um é uma chance de deriva silenciosa |
| Acoplamento | Baixo no papel (SQL mora no adapter), mas **alto com o driver**: `bigint`→string, `Date` de `pg`, `char` — a forma de fio passa a depender de conversão TS em 13 lugares |
| Testabilidade | Média: exige IT com banco real para provar paridade; teste unitário de adapter não pega deriva de ordenação/clamp |
| Segurança | Neutra se parametrizado igual; risco maior de filtro concatenado exatamente onde o corpo vigente usa `USING` (comentário em `0039:138-139`) |
| Aderência | Média: SQL no adapter é o padrão, mas reescrever 13 corpos estáveis compra pouco — o ganho (tipagem TS) é cosmético diante do risco de paridade |
| Reversibilidade | **Média-fácil** depois de pronta (trocar adapter), **difícil** de validar antes |

**Alternativa C — chamar a função `public` legada direto do Nest.** Conceder `EXECUTE` a `control_plane_app_role` e semear as claims do JWT Supabase por sessão (`set_config('request.jwt.claims', …)`) para `auth.uid()`/`is_admin()` funcionarem.

| Critério | Avaliação |
|---|---|
| Custo | Baixo para subir; **alto para sustentar** — simular claims de outro provedor é dívida ativa por definição |
| Acoplamento | **Altíssimo**: o control-plane fica eternamente acoplado ao schema `public`/`auth` do Supabase que a migração quer deixar |
| Testabilidade | Baixa: exige montar JWT falso convincente em teste |
| Segurança | **Ruim**: forjar `sub`/`aal` por `set_config` dentro do próprio processo apaga a fronteira que o guard Nest acabou de criar; o ator da trilha vira auto-declarado |
| Reversibilidade | Fácil de desfazer, difícil de justificar ter entrado |

**Recomendação técnica**: A, com C descartada por segurança/acoplamento e B como reserva se P-R1 refutar A (banco separado sem `public` — aí B é o caminho e o custo sobe). **Trilha**: nas 3 leituras auditadas (#3 `0043:49-51`, #6 `0060:179-181`, #7 modo explícito `0064:98-99`), gravar com `p_actor`; qualquer outra mudança de produtor é decisão HITL registrada, nunca perda silenciosa (M7 do PRD). **Spike S1** (§9) decide P-R1 antes do ADR fechar custo. **HITL**: aprovar cópia-com-cortes + ator explícito.

### 4.3 D-04 — Parâmetros, filtros, defaults, clamps e paginação

Matriz de paridade proposta = §3.1 literal, com estes pontos nomeados:

1. **Clamps são do servidor, não do schema**: `p_limit` 1..100 e `p_offset>=0` nos corpos (`0039:113-114`, `0037:156-157`, `0069:234-235`, `0078:304-305`) **cortam** em vez de rejeitar. Duas leituras fiéis possíveis: (a) o schema Zod aceita `int` e o adapter/SQL aplica o clamp (paridade de comportamento com request fora da faixa: a tela nunca recebe erro por limite grande); (b) o schema rejeita com 400 (estrece, mas quebra paridade observável). **Recomendo (a)** — é o comportamento vigente que as telas podem estar exercitando sem saber (`INTERNAL_PAGE_SIZE` em `internal-tenants-page.tsx:79`).
2. **`get_tenant_usage` com `p_tenant` obrigatório no v1 (recomendado)**. O modo null legado resolve o tenant **gravável do chamador** (`0064:88-92`) — o operador do control-plane não é membro de tenant nenhum; preservar null exigiria inventar semântica nova (ex.: "primeiro tenant do ator" = conjunto vazio na prática). Nenhuma tela usa null: o único consumidor passa o tenant da rota (`internal-tenant-detail-page.tsx:89`). Alternativa preservada para o HITL: `p_tenant` opcional com null → 0 linhas (paridade de forma, semântica de operador vazia) — mais fiel à assinatura, mais enganosa para quem lê o contrato.
3. **Whitelists são erro nomeado, não clamp**: sort/status (§3.1 #1), ação da auditoria (#5, `0037:169`) e faixa de competências (#9, `0071:104,114`) levantam rótulo — no v1 viram 400 com o nome do caso (§4.4). Sort/dir não podem virar enum fechado no Zod sem perder o rótulo `tenant-sort-invalid` quando a tela mandar valor novo; recomendo validar no adapter/caso de uso e mapear para o erro nomeado.
4. **Sem paginação onde hoje não há**: #4 (membros, lista inteira `0042:98`), #6 (cap fixo 50, `0060:231`), #12 (linha única), #13 (escalar), #3 (linha única). Inventar `limit/offset` nelas seria contrato novo disfarçado de paridade.
5. **Datas**: `competencia` (#9/#10) é `date` truncado ao mês (§3.1); no JSON v1 recomendo string `YYYY-MM-DD` do primeiro dia do mês — a tela hoje recebe via PostgREST e formata (inferência a partir de `internal-types.ts:84,94` tipando `string`).

| Alternativa | Custo | Acoplamento | Testabilidade | Segurança | Reversibilidade |
|---|---|---|---|---|---|
| **A — paridade literal + clamp no servidor + `p_tenant` obrigatório em #7** | Baixo (matriz §3.1 já é a spec) | Baixo | Alta (fixtures por RPC cobrem clamp/default/ordem) | Boa (semântica null eliminada em vez de simulada) | **Fácil** (afrouxar `p_tenant` depois é aditivo) |
| B — paridade literal incluindo null de #7 | Baixo | Médio (semântica vazia documentada) | Média (teste de "null → vazio" eterniza a ambiguidade) | Média (operador pode sondar leitura sem tenant-alvo) | Difícil (retirar null depois quebra quem adotou) |
| C — contratos redesenhados (constraints no Zod, paginação uniforme) | Alto | Alto (telas mudam junto) | Média | Boa no papel | **Difícil** (muda comportamento observável sem baseline) |

**Recomendação técnica**: A (com B registrada como alternativa honesta). **HITL**: ponto 2 (`p_tenant` null) e ponto 1 (clamp vs 400).

### 4.4 D-05 — Autorização (`super_admin` + MFA) e erros nomeados v1

Estado atual da fatia 1: `AuthGuard` exige Bearer, verifica o token do control-plane e chama `assertSession(..., {requireMfa: !allowMfaPending})` (`auth.guard.ts:44-52`); `assertSession` exige sessão ativa/não-revogada e, para `super_admin`, prova de MFA **da sessão** (`session-store.ts:49-65`). As rotas de bootstrap do MFA usam `@AllowMfaPending()` para não se trancarem (`operator-auth.controller.ts:142-216`). `RolesGuard` nega com `ForbiddenException` crua quando o papel não está na lista (`roles.guard.ts:25-27`) — **sem corpo nomeado**.

**Alternativa A — guards por rota, sem `@AllowMfaPending` (recomendada).** Cada rota de leitura: `@UseGuards(AuthGuard, RolesGuard)` + `@Roles('super_admin')`, reutilizando `auth/public` (`auth/public/index.ts:1-22`), com um filter de erro nomeado no módulo novo seguindo o precedente `OperatorAuthErrorFilter`/`OperatorDeniedFilter` do controller da fatia 1 (`operator-auth.controller.ts:99-104`).

| Critério | Avaliação |
|---|---|
| Custo | Baixo: compõe peças existentes; só o corpo do 403 precisa de nome |
| Acoplamento | Baixo: autorização mora na borda HTTP, caso de uso recebe `Principal.sub` já autorizado |
| Testabilidade | Alta: matriz 2 donos (super_admin+MFA → 200; sem papel → 403 nomeado; MFA pendente → 403 nomeado) é testável sem banco de tenants |
| Segurança | Boa: falha fechada no guard; MFA pendente nunca alcança o adapter (substitui `mfa-required` do legado `0037:93-95`); ator da trilha = `Principal.sub` |
| Reversibilidade | **Fácil**: trocar guard-ordem/política é mudança local do módulo |

**Alternativa B — autorização dentro do caso de uso.** Guards só autenticam; cada use case checa papel+MFA a partir do `Principal`.

| Critério | Avaliação |
|---|---|
| Custo | Médio: repetir a checagem em 13 use cases (ou num base class — acoplamento novo) |
| Acoplamento | Médio: regra de borda dentro do domínio/application |
| Testabilidade | Alta no unit, mas a matriz de negação precisa ser provada 13× |
| Segurança | Equivalente se perfeita; pior na prática (1 esquecimento = 200 indevido) |
| Reversibilidade | Média |

**Alternativa C — confiar no gate da função copiada.** Manter `is_admin()` dentro das funções da alternativa A de D-03.

| Critério | Avaliação |
|---|---|
| Custo | Baixo | **Inviável sem a alternativa C de D-03**: `is_admin()` lê `auth.uid()`/`profiles` (`0037:73-97`) e falha fechado para o token do control-plane (nulo) — ou abre, se as claims forem forjadas. Descartada pela mesma razão da alternativa C de D-03. |

Erros v1 nomeados propostos (recomendação, nomes finais são do ADR/HITL):

| Caso legado | Origem | Mapa proposto |
|---|---|---|
| sem Bearer / token inválido / revogada | `auth.guard.ts:33-42`, `session-store.ts:50-55` | 401 `operator-unauthenticated` (existente, fatia 1) |
| `mfa-required` | `0037:93-95`; `session-store.ts:57-65` | 403 `operator-mfa-required` |
| `not-admin` (papel ≠ super_admin) | `roles.guard.ts:25-27` | 403 `operator-not-admin` |
| `tenant-not-found` | `0043:46`, `0060:176`, `0064:95`, `0079:106` | 404 `tenant-not-found` (sem ecoar id/PII) |
| `tenant-sort-invalid`, `tenant-status-invalid`, `tenant-audit-action-invalid` | `0039:126,135`, `0037:169` | 400 com o mesmo rótulo |
| `usage-range-invalid` | `0071:104,114` | 400 `usage-range-invalid` |
| `plan-limits-missing` | `0064:126` | 500 nomeado ou 409 — **HITL** (não é erro do operador) |
| `tenant-not-member`, `not-authenticated` | `0064:85,106` | **sem equivalente** no v1 de operador (cross-tenant por desenho; `p_tenant` é filtro, não posse) — remover, não mapear |
| `first-access-password-change-required` | `0037:89-91` | **sem equivalente** (sem coluna no control-plane, §3.3) — HITL decide se nasce conceito novo noutra fatia; nesta, some com o gate |
| campo extra / dono no payload | `strictObject` (padrão v1) | 400 nomeando o campo (precedente fatia 1: `operator-auth.controller.ts:90-94`) |

**Recomendação técnica**: A + tabela acima. **HITL**: nomes finais, `plan-limits-missing`, destino de `first-access`.

---

## 5. D-06 — Golden e paridade (BLOQUEADO sem baseline)

Golden continua **BLOQUEADO**: não existe baseline de saída das 13 RPCs registrada neste ciclo, e este parecer não executou nenhuma consulta — nenhum número de paridade é afirmado. Estratégia proposta para quando o baseline existir (não é execução):

1. **Fixture de staging local descartável** (E2): ≥2 tenants com membros, assinatura `active`+`past_due`, faturas em ≥2 competências com valores em centavos distintos (incl. `0` e valor > 2^31 em centavos, em desenho de fixture — não em dado real), trilha `admin_audit` semeada (incl. ação `mfa_enrolled` e um `internal_admin_read`), convite pendente + cancelado, switches. Nada de dado real.
2. **Comparação canônica por RPC**: mesmo input (§3.1) contra a função legada (PostgREST, sessão Supabase local) e contra o endpoint v1 — comparar JSON normalizado: chaves, ordem de array, `competencia` como data, centavos como inteiro exato, `char(11/14)` sem padding (§3.2).
3. **Trilha**: após #3/#6/#7 pelo endpoint, consultar `admin_audit` e conferir 1 linha `internal_admin_read` com `actor_id` = `Principal.sub` do operador de teste.
4. **Autorização**: matriz §4.4 com operador A (`super_admin`+MFA) e operador B (sem papel) — 200 vs 403 nomeado.
5. **Smoke sem golden**: páginas internal em browser real (checklist do PRD §12) — coberto pelo QA; switches (#8) sem tela entra só pela fixture.

Custo da fixture é o custo real do D-06; sem ela, "paridade" é afirmação vazia.

---

## 7. Riscos

| ID | Risco | Evidência | Mitigação proposta |
|---|---|---|---|
| R-R1 | P-R1 falso: banco do control-plane sem `public`/`auth.users` mata D-03/A | `0039:147`, `012:157-164` | Spike S1 antes do ADR fechar custo (§9) |
| R-R2 | Função copiada com `auth.uid()` residual devolve ator nulo ou gate fechado | `0043:51`, `0060:181`, `0064:70,98`, `0078:138` | Corte mecânico (ii) de D-03/A + grep de aceite `auth\.uid\|auth\.jwt` nas cópias = 0 |
| R-R3 | Perda da trilha de leitura nas 3 funções auditadas | `0043:49-51`, `0060:179-181`, `0064:98-99` | D-03 preserva com `p_actor`; fixture §5 passo 3 |
| R-R4 | PII: documento cru em #3 (tela mascara, `internal-tenant-detail-page.tsx:531-532`), e-mail do owner no predicado de #1/#2 (`0039:147,201-205`), PSP em #6 (§2.3.3) | acima | Erros/logs sem PII (NFR-03 do PRD); PSP fora do v1 proposto — HITL |
| R-R5 | Deriva de tipo: `bigint` (centavos, contagens), `date`, `char(11/14)` | `0060:222`, `0071:74,166`, `0039:92-93` | Fixture §5 com centavos grandes; regra de conversão explícita no adapter |
| R-R6 | `admin_invite_quota` com ator errado zera ou infla a cota | `0078:138,147` | `p_actor=Principal.sub`; fixture com consumo semeado na janela de 1h |
| R-R7 | Redefinição futura das funções legadas diverge da cópia | histórico `0031→0036→0039`, `0042→0043` (§2.1) | Enquanto a legada viver (4 escritas), teste de paridade contínuo; cópia marcada com migration de origem no comentário |
| R-R8 | Escopo vaza para escritas/Edge/recuperação | `internal-client.ts:71-76` | PRD §7; este parecer não toca |
| R-R9 | Afirmação de isolamento em produção a partir de prova local | E2 (brain `e2-escopo-staging-local`) | Linguagem deste parecer: staging local, E1; 0 afirmação de produção |

## 8. Premissas não validadas

Do PRD (`PRD.md:94-105`): PRE-01 (v1 aditivo sem dono) — plausível pelo padrão §2.1, **aberta**; PRE-02 (guards reproduzem o gate) — §4.4, **aberta**; PRE-03 (SQL sem grant excessivo) — depende de P-R1, **aberta**; PRE-04 (última redefinição governa) — **confirmada neste parecer** por grep (§2.3.5), ao contrário das demais; PRE-05 (preservar filtros/clamps) — §4.3, **aberta** (ponto `p_tenant`); PRE-06 (fachada preservada) — depende de D-02/A, **aberta**; PRE-07/PRE-08 (fixture 2 donos; golden bloqueado) — §5, **abertas**; PRE-09 (escopo fechado) — **aberta** por natureza; PRE-10 (0 produção) — linguagem vigiada, **aberta**.

Novas (P-R*):

| ID | Premissa | Como validar |
|---|---|---|
| P-R1 | `CONTROL_PLANE_DATABASE_URL` enxerga o mesmo catálogo com `public`/`auth`/`private` | Spike S1 (só leitura de catálogo em staging local) |
| P-R2 | O owner das funções copiadas tem privilégio para `public`/`auth.users` via `SECURITY DEFINER` | Spike S1 |
| P-R3 | `auth.uid()`/`auth.jwt()` fora do PostgREST devolvem nulo/false (não levantam) | Spike S1 com `SELECT` puro em staging |
| P-R4 | `pg` devolve `bigint` como string e `date` como `Date`/string conforme tipo | Spike S2 (§9) com 1 consulta de cada tipo |
| P-R5 | `char(11)/char(14)` chega com/sem padding conforme o caminho | Spike S2 |
| P-R6 | Nenhuma tela depende dos campos PSP de #6 (§2.3.3) | Grep já feito (0 consumo em `frontend/src/internal/**`); confirmar no ADR |

## 9. Spikes propostos (timeboxed, **não executados**)

| ID | Spike | Timebox | Pergunta que responde | Registra em |
|---|---|---|---|---|
| S1 | Em staging local, listar schemas/tabelas visíveis na conexão do control-plane e testar `auth.uid()`/`is_admin()` pós-`SET LOCAL ROLE` | 1 sessão curta (≤2h), só leitura de catálogo | P-R1, P-R2, P-R3 → viabiliza ou mata D-03/A | RESEARCH (adição posterior pelo orquestrador) ou ADR |
| S2 | 1 consulta `pg` por tipo (`bigint`, `date`, `timestamptz`, `char(11)`, `text[]`, jsonb) imprimindo `typeof`/valor | ≤1h | P-R4, P-R5 → regra de conversão do adapter em D-02 | ADR (seção de consequências) |
| S3 | Fixture mínima de 1 tenant + 1 fatura executando #1/#6 legado vs cópia | ≤2h após S1 | Custo real de D-03/A antes de aprovar as 13 | ADR |

Nenhum spike foi rodado para este parecer; resultados acima não existem ainda.

## 10. Evidência executada nesta sessão

Comando: `node -e "import('./.opencode/plugins/lib/prd-adr-pipeline/checks.mjs').then(m=>process.stdout.write(JSON.stringify(m.runPrdChecks(process.cwd()))))"`

Saída crua (2026-12-10):

```json
{"ok":true,"results":[{"id":"PRD-01","status":"PASS","detail":"PRD.md com as 7 seções obrigatórias conformes"},{"id":"ADR-01","status":"PASS","detail":"ADR-INDEX.md 1:1 com ADRs/<dir>/ (sem órfãos)"},{"id":"ADR-02","status":"PASS","detail":"ADR-INDEX.md: sequência e branch conformes"}]}
```

PRD-01 PASS confere com o §16 aprovado. Nenhum outro comando (teste, build, smoke, banco) foi executado ou é reivindicado.

## 11. Perguntas abertas e pontos de HITL

1. **D-02**: aprova schema por endpoint (A) e envelope `{version:'v1',data}`? PSP de #6 entra ou fica fora do v1?
2. **D-03**: aprova funções copiadas com `p_actor` e gate fora (A), condicionado ao spike S1? Trilha das 3 leituras auditadas preservada com ator explícito?
3. **D-04**: clamp no servidor (não 400) e `p_tenant` obrigatório em `get_tenant_usage`?
4. **D-05**: guards por rota (A)? Nomes finais dos erros? Destino de `plan-limits-missing` e do legado `first-access-password-change-required` (some nesta fatia)?
5. **D-06**: golden segue BLOQUEADO até a fixture §5 existir — quem produz a fixture e quando?
6. **D-07/D-08**: release/janela e autorização formal para o ADR — fora deste parecer.

## 12. Handoff

- **Arquivo**: `.spec/prd/control-plane-admin-reads-nest/RESEARCH.md` (este; md-only, parecer anexo, sem decisão).
- **Li**: PRD integral (`PRD.md:1-333`); as 13 redefinições vigentes (§2.1) + gates `0035/0037`; `internal-client.ts:55-189`; `use-internal-read.ts:26-66`; `internal-types.ts:9-133`; consumidores nas 5 páginas; padrão fatia 1 (`auth.guard.ts`, `session-store.ts`, `roles.guard.ts`, `operator-auth.module.ts:58-132`, controller `:98-223`); `012` (grants `:157-164`); brain `control-plane-auth-ciclo`, `control-plane-auth-decisoes-tecnicas`, `control-plane-arquitetura-java-ready` (leitura integral).
- **Pareceres**: D-02 schema por endpoint (§4.1/A vs envelope composto); D-03 funções copiadas com `p_actor` (§4.2/A vs TS no adapter vs chamar legada); D-04 paridade literal + `p_tenant` obrigatório (§4.3/A vs null preservado); D-05 guards por rota + erros nomeados (§4.4/A vs auth no use case). D-06 BLOQUEADO (§5).
- **Divergências registradas**: allowlist em `:55-69` ≠ `:16-30` do PICCO; cabeçalho do PRD (§16 pendente) vs §16 aprovado; PSP no jsonb de billing sem consumo na tela (§2.3).
- **Fontes**: locais com `arquivo:linha` (§2.1); brain com paths (§2.2); nenhuma externa nova (§0).
- **Riscos**: R-R1..R-R9 (§7). **Premissas**: PRE-01..PRE-10 + P-R1..P-R6 (§8), nenhuma promovida a fato (exceto PRE-04, confirmada por grep).
- **HITL**: §11, antes do ADR. Spikes S1..S3 propostos e **não executados** (§9). Nenhum ADR, SPEC, TASKS, código, estado ou Jira produzido aqui.

---

## 13. Fontes externas (formato URL + data)

> Ajuste mínimo de forma em 2026-12-10 (batch SPEC/TASKS da fatia 2): o checker `ADR-01` conta fontes por literais de URL no RESEARCH; as fontes substantivas deste parecer são locais (`arquivo:linha`, §2.1/§2.2). Nenhuma recomendação nova nasce destas URLs — registram apenas a direção já ratificada.

- NestJS — Modules (módulos como fronteira de API pública via `exports`): https://docs.nestjs.com/modules — consulta 2026-12-10.
- Spring Modulith 2.2.0 — destino Java do mapeamento modular: https://spring.io/projects/spring-modulith — consulta 2026-12-10.
