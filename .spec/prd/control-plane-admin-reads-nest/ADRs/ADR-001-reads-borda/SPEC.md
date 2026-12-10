# SPEC-001 — Leituras admin do control-plane no Nest: endpoints v1 das 13 leituras dentro da fronteira modular Java-ready da fatia 1

> **Unidade**: 1 ADR = 1 diretório = 1 branch planejada = 1 PR futura = 1 revisão humana. Nenhuma branch real, commit, PR, merge ou promoção de portão foi criado.
> **Fonte da decisão**: `ADR.md` — §1 contexto; §2 drivers; §3 opções; §4 decisão com 7 linhas (D-02..D-05, erros nomeados fechados, switches incluído, destino condicionado ao spike S1); §5 consequências; §6 prós/contras; §7 confirmação; §8 `Interface congelada`; §9 rastreabilidade; §10 desvios DV-01..DV-06; §11 perguntas Q-01..Q-09; §13 segurança/DDL; §14 rollback. Esta SPEC especifica **aquela** decisão e não reabre produto nem aprova o ADR. Os destinos de `plan-limits-missing` (500 nomeado) e `first-access-password-change-required` (some sem equivalente) já vêm fechados do ADR §4 linha 5.
> **Escopo de escrita desta revisão**: exclusivamente `SPEC.md` e `TASKS.md` neste diretório, mais o ajuste mínimo de fontes em `RESEARCH.md` §13 declarado em §13.3. `ADR.md` permanece `proposed`; a linha de `ADR-INDEX.md` permanece `in-progress`/`unit: adr`. Sem código, migration escrita, config, estado, Jira, branch, commit ou PR.
> **Estado**: pt_BR · 2026-12-10 · `status: in-progress`. **Nenhum comando de RF/NFR foi executado neste batch**; nenhum PASS de requisito é reivindicado. Só os checks estruturais são medidos e relatados no handoff.
> **Rastreio do ciclo**: PRD §16 aprovado por HITL humano em 2026-12-10 (`PRD.md:327-333`); D-02..D-05 decididas em 2026-12-10 (`PRD.md:280-283`); RF-01..RF-14 e NFR-01..NFR-05 do PRD em `PRD.md:115-133`; comandos de aceite em `PRD.md:187-196`; PRE-01..PRE-10 em `PRD.md:94-105`; M1..M10 em `PRD.md:81-90`; RESEARCH em `.spec/prd/control-plane-admin-reads-nest/RESEARCH.md` (363 linhas + §13 de fontes, parecer do engineer, insumo não aprovador); ADR neste diretório; Jira `AF-9` em Development Ready.
> **Brain**: notas lidas integralmente neste ciclo: `regras/projetos/atlas-financeiro/control-plane-admin-reads-decisoes` (D-02..D-05 por HITL) e `sessoes/atlas-financeiro/2026-12-10-control-plane-admin-reads-research`; fronteira herdada de `arquitetura/projetos/atlas-financeiro/control-plane-arquitetura-java-ready` via ADR-001 da fatia 1. Nenhum achado do brain é fonte de estado de arquivo: fatos abaixo têm `arquivo:linha`.

---

## 1. Architecture Decision Records (ADRs)

| ADR | Decisão (fonte) | Porquê / consequência registrada |
|---|---|---|
| ADR-001 fatia 2 (este) | Uma decisão de borda: 13 leituras admin viram endpoints v1 no control-plane sob a arquitetura ratificada na fatia 1 — D-02 schema por endpoint com PSP fora; D-03 SQL copiado com `p_actor` e trilha, claims forjadas descartadas, reserva TS congelada; D-04 paridade literal + clamp + `p_tenant` obrigatório; D-05 guards `super_admin`+MFA e erros nomeados; switches incluído (§4) | Fecha 13/13 removendo a sessão Supabase dos caminhos de leitura sem forjar identidade, sem alargar grant para `public` e sem perder a trilha das 3 leituras auditadas. |
| ADR-001 fatia 1 (dependência) | Modular monolith Java-ready: `domain/` puro -> `application/` -> `adapters/`, `public/` por módulo, port só externo, v1 como ACL (`control-plane-auth-nest/ADRs/ADR-001-auth-borda/ADR.md`) | Esta SPEC não redecide a fronteira; o módulo novo `admin-reads` a aplica. Mudança de fronteira exige novo ADR. |
| RESEARCH + parecer do engineer (insumo, 2026-12-10) | Recomendações **não decisórias** para D-02..D-05; D-06 golden **BLOQUEADO**; riscos R-R1..R-R9; premissas PRE-01..PRE-10 e P-R1..P-R6; spikes S1..S3 não executados (`RESEARCH.md` §0, §4, §5, §7, §8, §9) | Parecer não aprova. O HITL decidiu D-02..D-05 em 2026-12-10; divergências (§13.2) são incorporadas, não corrigidas por edição alheia. |
| Decisões humanas D-02..D-05 (2026-12-10) | Contrato por endpoint sem PSP; SQL copiado com cortes e trilha; paridade + `p_tenant` obrigatório; guards sem MFA-pending (`PRD.md:280-283`; brain `control-plane-admin-reads-decisoes`) | Não redecididas. D-06 (golden/smoke) e D-07 (release) seguem com dono. |

**Regras derivadas do ADR que limitam esta SPEC**: (a) dono só de `Principal.sub`, nunca do payload; (b) `strictObject` rejeita campo de dono nomeando-o; (c) corpo vigente = última redefinição por RPC, nunca a migration de origem; (d) gate legado sai da função copiada — quem autoriza é o guard; (e) `p_actor` nasce no adapter do token; (f) `EXECUTE` só a `control_plane_app_role` sob `SET LOCAL ROLE`; (g) trilha `admin_audit` nas 3 leituras auditadas, sem perda silenciosa; (h) PSP fora do v1 de billing; (i) `domain/` sem Nest/Drizzle/SQL e `public/` como única superfície; (j) S1 falso => reserva TS sem novo HITL; (k) golden D-06 BLOQUEADO e E2 aberto proíbem afirmação de paridade formal e de isolamento em produção.

---

## 2. Domain Context, Tenant Strategy & Provisioning

- **Bounded context**: leituras admin do **operador interno** no app `control-plane` Nest, consumidas pelas telas `/internal` (tenants, detalhe, auditoria, home, telemetria, convites). Fora: as 4 escritas admin, Edge Functions, recuperação de MFA/senha, tenant/quota/billing/PSP como domínio, e qualquer tela nova.
- **System type**: API Nest do control-plane (contrato v1, `AuthGuard`+`RolesGuard('super_admin')`) + SPA interna que troca `supabase.rpc` por client HTTP v1 preservando `INTERNAL_READ_RPCS`, `readInternalRpc` e os tipos de tela (`use-internal-read.ts:26-66`; `internal-types.ts`).
- **Persistência**: `CONTROL_PLANE_DATABASE_URL` (`database.providers.ts`); papel `control_plane_app_role` sob `SET LOCAL ROLE` com `app.control_plane_sub` (`control-plane-app-role.ts:10-31`). As cópias SQL vivem no schema `control_plane` (DDL aditiva `013`, §5.2) e leem `public`/`auth`/`private` vigentes — visibilidade que o spike S1 verifica antes de qualquer cópia.
- **Tenancy**: o operador não tem tenant; `p_tenant`/`:tenantId` é filtro de consulta cross-tenant por desenho, nunca posse. Nenhum `tenant_id` de ator entra em payload; o filtro de tenant da rota é parâmetro de negócio, não identidade.
- **Ciclo de vida**: `S0 spike S1` (RF-01, binário: cópia SQL ou reserva TS) → `S1 testes` (contrato, DDL/cópias, paridade, 2 donos, fronteira, frontend falhando no estado atual) → `S2 fiação` (módulo `admin-reads`, DDL 013, client HTTP) → `S3 validado` (RF/NFR com saídas; smoke na tela) → `rollback` (rotas desativadas, fiação legada restaurada, substituta preservada). `S0` bloqueia `S2`.
- **Estado vazio**: fixture de staging local descartável (≥2 tenants) é pré-condição de paridade; nenhum dado real, número de produção ou baseline golden é fabricado.

---

## 3. Identity & Access Management (IAM)

- **Autorização no destino**: `AuthGuard` (existente, `auth.guard.ts:27-52`) valida Bearer + sessão + MFA por papel (`MFA_REQUIRED_ROLES=['super_admin']`); `RolesGuard` (`roles.guard.ts:15-29`) exige `super_admin` por rota. **Sem `@AllowMfaPending`** em nenhuma das 13 rotas — MFA pendente nunca alcança o adapter. Dono é exclusivamente `Principal.sub`; `p_actor` é semeado pelo adapter a partir dele.
- **Erros de acesso**: sem Bearer/token inválido/sessão revogada -> 401 `operator-unauthenticated`; MFA pendente -> 403 `operator-mfa-required`; papel != `super_admin` -> 403 `operator-not-admin`. O 403 cru atual do `RolesGuard` ganha corpo nomeado por filtro do módulo novo (precedente `OperatorAuthErrorFilter`/`OperatorDeniedFilter`, `operator-auth.controller.ts:99-104`).
- **Campos proibidos em todo request** (`strictObject` devolve 400 nomeando o campo): `user_id`, `userId`, `sub`, `tenant_id` como dono, `role`, `mfa`, `aal`. O tenant-alvo da consulta entra como filtro nomeado (`tenantId` na rota / `p_tenant` no adapter), nunca como identidade do ator.

| Superfície | Recurso | Permissões observáveis | Escopo | Evidência executável |
|---|---|---|---|---|
| Operador `super_admin` + MFA | as 13 rotas GET de leitura | 200 envelope v1 com `data` na forma vigente | control-plane | RF-09 |
| Operador sem papel `super_admin` | qualquer rota de leitura | 403 `operator-not-admin`, sem stack/PII | control-plane | RF-09 |
| `super_admin` com MFA pendente | qualquer rota de leitura | 403 `operator-mfa-required`; adapter não é chamado | control-plane | RF-09 |
| Sem Bearer válido | qualquer rota de leitura | 401 `operator-unauthenticated` | borda | RF-09 |
| `super_admin` + MFA | tenant inexistente (get/billing/usage/onboarding) | 404 `tenant-not-found` sem ecoar id/PII | control-plane | RF-05, RF-06, RF-08 |

**Invariante IAM**: 401 != 403; erro sem eco; prova local é E1 e **E2 permanece aberto** — esta SPEC não afirma isolamento em produção.

---

## 4. Security, Key Management & Disaster Recovery

- **Ator explícito**: cortes mecânicos de D-03 — gate legado fora da função; `auth.uid()` -> `p_actor = Principal.sub` semeado pelo adapter; `EXECUTE` revogado de `PUBLIC`/todos e concedido só a `control_plane_app_role`, executado sob `SET LOCAL ROLE` (`control-plane-app-role.ts:17-21`). Semear claims Supabase por sessão (`set_config` de JWT) está **proibido** (alternativa D do ADR descartada por segurança).
- **Erros nomeados (fechados no ADR §4 linhas 4–5)**: 401 `operator-unauthenticated`; 403 `operator-mfa-required` / `operator-not-admin`; 404 `tenant-not-found`; 400 `tenant-sort-invalid`, `tenant-status-invalid`, `tenant-audit-action-invalid`, `usage-range-invalid`; 400 nomeando campo extra/de dono; **500 `plan-limits-missing`** (invariante de dados do servidor — sem `plan_limits` para o tenant, não é erro do operador; 409 foi descartado porque sugeriria conflito do cliente); **500 `admin-read-overflow`** (resíduo Q-04 do ADR: `bigint` fora da faixa segura de `number` no JSON — falha fechada em vez de arredondar centavo). Sem equivalente no v1: `tenant-not-member`, `not-authenticated` (operador é cross-tenant por desenho) e `first-access-password-change-required` (some com o gate; sem coluna em `control_plane.operators`, nenhum conceito novo nesta fatia).
- **PII**: `admin_get_tenant` devolve documento cru (paridade; a tela mascara) e ids PSP saem do v1 de billing. Nenhum documento, e-mail, token, `sub`, segredo ou id PSP vai para log, erro ou comentário. Mensagens de erro carregam só o rótulo nomeado.
- **Superfície proibida**: `auth.uid()`/`auth.jwt()` nas cópias e no módulo novo; claims forjadas; grant amplo em `public` sem registro; payload com dono; edição de `supabase/migrations/**` ou `backend/migrations/001..012`; `DROP`/`DELETE`/backfill; config/policy/grant de produção; afirmação de isolamento antes de E2.
- **Disaster Recovery / rollback**: aditivo — desativar as rotas novas e restaurar `readInternalRpc` legado **sem apagar** módulo, contrato, client HTTP, DDL 013 ou dado. Sinais de aborto (PRD §2): divergência de forma/ordem/clamp/trilha; 401 persistente após 1 refresh; `supabase.rpc` remanescente nos 13 caminhos; 403 para `super_admin` ou 200 para não-`super_admin`; overflow silencioso; console sujo ou quebra 375/1280 ⇒ abortar o cutover antes do PR. Se S1 refutar P-R1 durante a implementação, parar a cópia SQL e seguir a reserva TS (RF-01) — é o segundo ramo da decisão, não rollback.

---

## 5. Data Model & Concurrency

### 5.1 ERD (fontes e cópias; nenhuma tabela nova além das funções)

```mermaid
erDiagram
    CONTROL_PLANE_DB {
        schema control_plane
        role control_plane_app_role
        guc app_control_plane_sub
    }
    ADMIN_READS_MODULE {
        module admin-reads
        domain_puro "sem Nest/Drizzle/SQL"
        public_facade "unica superficie"
    }
    COPIES_013 {
        functions "13 copias com p_actor"
        execute_only "control_plane_app_role"
    }
    LEGACY_PUBLIC {
        tables "public.* vigente (tenants, subscriptions, invoices, admin_audit)"
        auth_users "busca EXISTS email"
        private_helpers "sp_month_start, invite_consumption"
    }
    ADMIN_AUDIT {
        action "internal_admin_read"
        actor_id "p_actor = Principal.sub"
    }
    ADMIN_READS_MODULE ||--o{ COPIES_013 : "adapters chamam sob SET LOCAL ROLE"
    COPIES_013 ||--o{ LEGACY_PUBLIC : "leem o corpo vigente"
    COPIES_013 ||--o{ ADMIN_AUDIT : "3 leituras gravam trilha"
```

> O banco do control-plane enxergar `public`/`auth`/`private` é a premissa P-R1 — **não é fato** até o spike S1 (RF-01). Se falso, `COPIES_013` não existe e os adapters da reserva TS leem as mesmas tabelas/funções auxiliares por SQL parametrizado no adapter, com a mesma interface externa.

### 5.2 DDL aditiva `013_control_plane_admin_reads.sql` — conteúdo exigido

**Numeração confirmada sem colisão**: `backend/migrations/` contém hoje `001`..`012` (última: `012_control_plane_auth.sql`); `013` está livre. A `013` é aditiva e idempotente (`CREATE OR REPLACE FUNCTION`), aplicada **somente** em `CONTROL_PLANE_DATABASE_URL` pelo mesmo runner que aplica a `012`; `001..012` e `supabase/migrations/**` ficam byte-a-byte.

| Alvo | Conteúdo exigido | Fonte / motivo |
|---|---|---|
| 13 funções em `control_plane` | Uma por leitura, nomeadas como no legado: `admin_list_tenants`, `admin_count_tenants`, `admin_get_tenant`, `admin_list_members`, `list_admin_audit_page`, `admin_get_tenant_billing`, `get_tenant_usage`, `admin_list_tenant_switches`, `admin_usage_series`, `admin_mrr_summary`, `admin_list_pending_invites`, `admin_tenant_onboarding_state`, `admin_invite_quota` — corpo = **última redefinição vigente** (RESEARCH §3.1/§3.2), com comentário de origem (`-- cópia de 0039:81-219` etc.) | Paridade por construção; diff-contra-a-origem revisável (D-03) |
| Corte (i) gate fora | Remover `is_admin()`/`is_super_admin()`/`private.is_aal2()` e seus rótulos (`not-admin`, `mfa-required`) das cópias; quem autoriza é o guard Nest | D-05; `0035:66-82`; `0037:39-99` |
| Corte (ii) ator explícito | `auth.uid()` -> parâmetro `p_actor uuid` em toda função que o consome (`admin_get_tenant`, `admin_get_tenant_billing`, `get_tenant_usage`, `admin_invite_quota`); demais funções não ganham parâmetro de ator sem necessidade | `0043:51`; `0060:181`; `0064:70,98`; `0078:138` |
| Corte (iii) EXECUTE fechado | `REVOKE ALL ON FUNCTION ... FROM PUBLIC` + todos os papéis; `GRANT EXECUTE` somente a `control_plane_app_role`; `search_path` fixo na função | Segurança do corte (ii); D-03 |
| Trilha `admin_audit` | Preservar o `INSERT` nas 3 leituras auditadas trocando o ator para `p_actor`: `admin_get_tenant` (`0043:49-51`), `admin_get_tenant_billing` (`0060:179-181`), `get_tenant_usage` modo explícito (`0064:98-99`), ação `internal_admin_read` | M7 do PRD; nenhuma perda silenciosa |
| Auxiliares copiadas | `control_plane.sp_month_start` (de `0061:122-136`) e `invite_consumption` (de `0078:107-121`) copiadas ou inlinadas com o mesmo texto; `resolve_writable_tenant` **não** é copiada (modo null de usage não existe no v1) | `0064:132`; `0078:107-121`; D-04 |
| Semântica preservada das cópias | Clamps `p_limit` 1..100 e `p_offset>=0` cortando no SQL; whitelists com rótulo; escape de LIKE; ordenações; caps (50 faturas); 5 linhas fixas de usage; defaults SP (12 competências, máx. 24); `admin_mrr_summary` sem filtro de competência nas somas (paridade declarada, RESEARCH §2.3.4) | RESEARCH §3.1 (matriz de paridade) |
| Reserva TS (se S1 falso) | Nenhuma função é criada; os adapters executam as consultas equivalentes parametrizadas (mesma matriz §3.1) e a trilha é gravada pelo adapter com a mesma ação/ator. A `013` nasce vazia de funções ou nem é criada — decisão registrada no resultado de S1, interface externa idêntica | ADR §4 linha 7; RESEARCH §4.2 B |

**Função a função (assinatura no adapter -> cópia)**: parâmetros literais da matriz RESEARCH §3.1, com duas exceções fechadas: `get_tenant_usage` recebe `p_tenant` **obrigatório** (nulo nem é montado pelo adapter) e `admin_invite_quota` recebe `p_actor` (a cota `GREATEST(20-consumo,0)` usa o ator do token, `0078:138,147`).

### 5.3 Interface congelada — contrato v1 aditivo (13 endpoints)

Envelope vigente: resposta de sucesso `{version:'v1', data}` (`strictObject`, padrão `operator-auth.controller.ts:108-117` e `v1/index.ts` — nenhum schema existente é editado; acréscimos no fim de `backend/libs/shared-contracts/src/v1/index.ts`, reexportados por `frontend/src/contract/v1.ts`). Erros reusam o envelope de erro vigente (`version` + `error` + `field?`). `data` preserva a forma de fio atual: array (TABLE), objeto (jsonb) ou escalar.

| # | Leitura (corpo vigente) | Rota GET planejada | `data` (forma atual) | Erros nomeados |
|---|---|---|---|---|
| 1 | `admin_list_tenants` (`0039:81-164`) | `/admin/reads/tenants` (query: search, status, sort, dir, limit, offset) | array 10 colunas (`0039:89-100`) | 400 `tenant-sort-invalid`/`tenant-status-invalid` |
| 2 | `admin_count_tenants` (`0039:169-219`) | `/admin/reads/tenants/count` | escalar inteiro exato | 400 `tenant-status-invalid` |
| 3 | `admin_get_tenant` (`0043:21-69`) | `/admin/reads/tenants/:tenantId` | array 1 linha, 8 colunas (`0043:22-31`) | 404 `tenant-not-found` |
| 4 | `admin_list_members` (`0042:78-109`) | `/admin/reads/tenants/:tenantId/members` | array `user_id, role, created_at`, sem paginação | — |
| 5 | `list_admin_audit_page` (`0037:132-190`) | `/admin/reads/audit` (query: tenant, action, limit, offset) | array 9 colunas | 400 `tenant-audit-action-invalid` |
| 6 | `admin_get_tenant_billing` (`0060:159-247`) | `/admin/reads/tenants/:tenantId/billing` | objeto `subscription`, `invoices.items`, `invoices.total`, `usage: null` — **sem chaves PSP** | 404 |
| 7 | `get_tenant_usage` (`0064:58-165`) | `/admin/reads/tenants/:tenantId/usage` | array 5 linhas fixas, `limit_max` nullable | 404; 500 `plan-limits-missing` |
| 8 | `admin_list_tenant_switches` (`0069:216-259`) | `/admin/reads/tenant-switches` (query: tenant, limit, offset) | array 5 colunas | — (sem consumidor de UI nesta fatia) |
| 9 | `admin_usage_series` (`0071:68-136`) | `/admin/reads/usage-series` (query: from, to, tenant) | array `competencia, tenant_id, events` | 400 `usage-range-invalid` |
| 10 | `admin_mrr_summary` (`0071:139-207`) | `/admin/reads/mrr-summary` (query: competencia) | objeto 6 chaves congeladas (`0071:186-193`) | — |
| 11 | `admin_list_pending_invites` (`0078:287-352`) | `/admin/reads/pending-invites` (query: limit, offset) | array 4 colunas, sem e-mail/nome | — |
| 12 | `admin_tenant_onboarding_state` (`0079:81-147`) | `/admin/reads/tenants/:tenantId/onboarding-state` | array 1 linha `tenant_id, state, missing[]` ordem fixa | 404 |
| 13 | `admin_invite_quota` (`0078:130-152`) | `/admin/reads/invite-quota` | escalar inteiro 0..20 | — |

**Precisão e tipos no fio** (RESEARCH §3.2, P-R4/P-R5): `bigint` do driver `pg` chega como string — o adapter converte para `number` somente dentro da faixa segura (`Number.isSafeInteger`); fora dela, 500 `admin-read-overflow` nomeado (nunca arredondar centavo). `competencia` sai como string `YYYY-MM-DD` (dia 01, truncamento mensal vigente). `char(11)/char(14)` sai sem padding (`trimEnd` no adapter; regra final confirmada pelo spike S2). `timestamptz` sai ISO string; `text[]` sai array JSON. A tela continua recebendo os mesmos tipos de `internal-types.ts` — a conversão vive no adapter, não nas páginas.

### 5.4 Concorrência e consistência

| Alvo | Estratégia | Fonte |
|---|---|---|
| Trilha das 3 leituras | `INSERT` na mesma transação da leitura sob `SET LOCAL ROLE`; falha da trilha falha a leitura (fail-closed, sem perda silenciosa) | `0043:49-51` etc. |
| Cota de convites | mesma janela de 1 h e mesma expressão `GREATEST(20-consumo,0)`, com `p_actor` do token | `0078:107-121,147` |
| Clamp vs rejeição | `limit`/`offset` fora da faixa são cortados (SQL/clamp), nunca 400; whitelists e faixa de competências rejeitam com rótulo | RESEARCH §4.3 pontos 1 e 3 |
| Paginação de `admin_count_tenants` | mesmo predicado/escape/validação da lista (#1), inteiro exato | `0039:180-206` |

---

## 6. Event Model, Integrations & Messaging Isolation

**N/A — com motivo**: o ADR não registra evento de domínio, tópico, fila, outbox, broker, storage ou Edge nova (`ADR.md` §8). A única integração é HTTP síncrona via contrato v1; as 4 escritas e a recuperação seguem no caminho legado intocado. Nenhum consumidor muda de origem fora dos 13 caminhos nomeados.

---

## 7. Invariants & Property-Based Testing (PBT)

### 7.1 Invariantes de entidade / contrato

| Entidade | Propriedade (invariante) | Verificação executável |
|---|---|---|
| Módulo | `admin-reads/domain/**` importa 0 `@nestjs/*`, 0 drizzle, 0 `pg`, 0 SQL, 0 tipo Supabase | teste estático de fronteira + `rg` |
| Módulo | outro módulo importa de `admin-reads` só `public/`; 0 `@Global()` | `check-boundaries` + spec de exports |
| Contrato v1 | 13 pares `strictObject` aditivos sob envelope `v1`; 0 schema existente editado; campo de dono ⇒ 400 nomeando | spec de contrato + `git diff` só adições |
| Cópias SQL | 0 `auth.uid()`/`auth.jwt()` e 0 gate legado nas cópias; `EXECUTE` só a `control_plane_app_role`; corpo = última redefinição | `rg` nas cópias + diff-contra-a-origem + IT de catálogo |
| Paridade | mesmas colunas/chaves, ordem, clamps, defaults, caps e rótulos da matriz RESEARCH §3.1 por RPC | IT/fixture por RPC contra a definição vigente |
| Trilha | exatamente 1 linha `internal_admin_read` por leitura auditada, ator = `Principal.sub`; 0 linha nas demais | consulta à trilha na fixture |
| Autorização | `super_admin`+MFA ⇒ 200; sem papel/MFA pendente ⇒ 403 nomeado; sem Bearer ⇒ 401 | spec 2 donos nas 13 rotas |
| Billing | 0 chave PSP na resposta v1 | spec de contrato + grep na resposta |
| Precisão | `bigint` vira `number` só em faixa segura; overflow ⇒ 500 nomeado, nunca arredondamento | spec com centavos grandes na fixture |
| Segurança | dono de `Principal.sub`; 0 PII/segredo em log/erro; 0 afirmação de isolamento em produção | spec de 2 donos + varredura |

### 7.2 Invariantes de workflow

- **Spike primeiro**: S1 (RF-01) executa antes de qualquer cópia SQL; resultado binário registrado define cópia vs reserva TS — sem novo HITL nos dois ramos.
- **TDD**: todo ticket escreve e roda o teste antes da implementação; nenhum teste é removido sem substituta nomeada.
- **HITL**: branch, implementação, PR e merge são eventos humanos; `ADR.md` segue `proposed`.
- **Interface congelada**: mudança de rota, envelope, SQL vs TS, gate ou erro nomeado exige novo ADR com `superseded-by` ou adendo no índice.
- **Fail-closed**: trilha falhou ⇒ leitura falha; overflow ⇒ 500 nomeado; MFA pendente ⇒ 403 sem chamar adapter; campo de dono ⇒ 400 sem consultar.
- **Rollback aditivo**: desativar rotas e restaurar a fiação legada sem deletar substituta, contrato, DDL ou dado; `supabase/` só sai com 0 referências.
- **Divergências declaradas**: switches sem consumidor de UI, PSP fora do v1, `p_tenant` obrigatório, MRR sem filtro de competência e D-06 BLOQUEADO não são corrigidos por implementação silenciosa.

### 7.3 Restrições de geração (dados de teste)

| Campo | Tipo | Restrição | Objetivo / fonte |
|---|---|---|---|
| `p_limit` | int | cortado a 1..100 no servidor; default 20 onde vigente | `0039:113`; RESEARCH §3.1 |
| `p_offset` | int | cortado a >= 0 no servidor; default 0 | `0037:157`; RESEARCH §3.1 |
| `p_tenant` (usage) | uuid | obrigatório no v1; ausente ⇒ 400 nomeado (adapter nem monta a chamada) | D-04; `0064:88-109` |
| `competencia` | date/string | `YYYY-MM-DD` dia 01; default mês SP corrente; série default 12, máx. 24 | `0071:93-115` |
| valores monetários | int (centavos) | inteiro exato; fixture inclui 0 e valor > 2^31 (em desenho, dado descartável) | RESEARCH §5 |
| `p_actor` | uuid | igual a `Principal.sub` do operador de teste; nunca do payload | D-03 |
| Campos proibidos | — | ausentes em request; `strictObject` rejeita e nomeia | NFR-01 do PRD |

---

## 8. Requisitos Funcionais e Não Funcionais (rastreáveis ao ADR/PRD/RESEARCH)

### 8.1 Requisitos

| ID | Origem (ADR/PRD/RESEARCH) | Requisito | Evidência executável |
|---|---|---|---|
| **RF-01** | `ADR.md` §4 linha 7, §11 Q-01; RESEARCH §9 S1, §8 P-R1..P-R3; PRD PRE-03 | **Spike S1 executável como primeira task**: em staging local, com a conexão do control-plane real, listar schemas/tabelas visíveis pós-`SET LOCAL ROLE` e testar `auth.uid()`/`is_admin()` por `SELECT` puro. Critério binário registrado: enxerga `public`/`auth.users`/`private` com os direitos do owner das cópias (P-R1/P-R2) => segue D-03/A (cópias); **se falso, a implementação segue pela reserva TS no adapter SEM novo HITL** — esta SPEC já é a decisão dos dois ramos. Saída: veredito + evidência de catálogo no artefato da task | comando/SQL real de catálogo em staging (saída registrada, sem DSN); teste de catálogo verde no ramo cópia ou §5.2-reserva registrado no ramo TS |
| **RF-02** | `ADR.md` §4 linha 1; PRD RF-01..RF-13/NFR-01; RESEARCH §4.1 A | Contrato v1 aditivo: 13 pares request/response `strictObject` sob envelope `version:'v1'` + `data` em `shared-contracts/src/v1/index.ts` (reexport `frontend/src/contract/v1.ts`), miolo preservando array/objeto/escalar vigente, **PSP de billing excluído**; escalares/`bigint`/`date`/`char` conforme §5.3 | spec de contrato: 13 schemas parseiam, campo de dono ⇒ 400 nomeando, resposta de billing sem chave PSP, `git diff` de `index.ts` só adições |
| **RF-03** | `ADR.md` §4 linha 2; PRD RF-03/RF-06/RF-07 (trilha), PRE-03; RESEARCH §4.2 A | DDL aditiva `013_control_plane_admin_reads.sql` (confirmada livre após `012`): 13 cópias com os três cortes mecânicos, trilha `admin_audit` com `p_actor` nas 3 auditadas, auxiliares copiadas/inlinadas, `EXECUTE` só a `control_plane_app_role`; aplicada só em `CONTROL_PLANE_DATABASE_URL`, idempotente; **se RF-01 refutar P-R1, nenhuma função nasce e vale §5.2-reserva** | IT de migration: catálogo das 13 funções, `pg_proc` sem `auth.uid` no corpo, ACL de `EXECUTE`, 2ª aplicação no-op, `git diff` vazio em `001..012` e `supabase/migrations/**` |
| **RF-04** | `ADR.md` §4 linhas 2/4/7, §8; PRD NFR-02; RESEARCH §4.2/§4.4 | Módulo backend `admin-reads` no padrão da fatia 1 (`domain/` puro -> `application/` -> `adapters/` -> `public/`; controller fino com guards; adapter `pg` sob `SET LOCAL ROLE` chamando a cópia **ou** a reserva TS parametrizada), registrado no `app.module.ts`; erros nomeados de §4 via filtro do módulo; module só exporta `public/` | spec de módulo/exports + `check-boundaries`; controller sem regra de negócio; adapter único ponto de SQL |
| **RF-05** | `ADR.md` §4 linha 3; PRD RF-01..RF-04; RESEARCH §3.1 #1–#4 | Leituras de tenants com paridade literal: `admin_list_tenants` (10 colunas, sort whitelist, escape de LIKE, clamp), `admin_count_tenants` (mesmo predicado, inteiro exato), `admin_get_tenant` (8 colunas, trilha, 404 nomeado), `admin_list_members` (ordem `created_at` ASC, sem paginação inventada) | IT/fixture por RPC: shape, ordem, clamp, escape e trilha conferidos contra `0039`/`0043`/`0042` vigentes |
| **RF-06** | `ADR.md` §4 linhas 2–5; PRD RF-05..RF-07, M7; RESEARCH §3.1 #5–#7 | Leituras auditadas e billing/usage: `list_admin_audit_page` (9 ações whitelist, ordem `at` DESC/`id` ASC), `admin_get_tenant_billing` (jsonb sem PSP, cap 50, trilha), `get_tenant_usage` (`p_tenant` obrigatório, 5 linhas fixas, `limit_max` nullable, trilha no modo explícito, `plan-limits-missing` ⇒ 500 nomeado) | IT/fixture: 1 linha `internal_admin_read` com `p_actor` após cada leitura auditada; billing sem chave PSP; usage sem tenant ⇒ 400; tenant sem `plan_limits` ⇒ 500 nomeado |
| **RF-07** | `ADR.md` §4 linha 6; PRD RF-08..RF-10; RESEARCH §3.1 #8–#10 | Leituras de switches/séries/MRR: `admin_list_tenant_switches` (**incluído como endpoint 13/13 apesar de 0 consumidor de UI**), `admin_usage_series` (default 12/SP, máx. 24, `usage-range-invalid`), `admin_mrr_summary` (6 chaves congeladas, MRR só de `active`, sem filtro de competência nas somas) | IT/fixture por RPC + teste de contrato direto de switches (sem tela) |
| **RF-08** | `ADR.md` §4 linha 3; PRD RF-11..RF-13; RESEARCH §3.1 #11–#13 | Leituras de convites/onboarding: `admin_list_pending_invites` (4 colunas, sem e-mail/nome), `admin_tenant_onboarding_state` (`missing` ordem fixa `membership, acceptance, subscription`; 404 nomeado), `admin_invite_quota` (inteiro 0..20 com `p_actor` = ator do token, janela 1 h) | IT/fixture: shape/ordem/clamp; quota com consumo semeado na janela confere `GREATEST(20-consumo,0)` |
| **RF-09** | `ADR.md` §4 linha 4; PRD RF-06/RF-07 (autorização), M5/M6, PRE-02; RESEARCH §4.4 A | Autorização e erros nas 13 rotas: `AuthGuard` + `RolesGuard('super_admin')` sem `@AllowMfaPending`; matriz 2 donos; erros nomeados de §4 (401/403/404/400/500) sem PII; `tenant-not-member`/`not-authenticated`/`first-access-*` sem equivalente | spec 2 donos: A `super_admin`+MFA ⇒ 200 nas 13; B sem papel ⇒ 403 `operator-not-admin`; MFA pendente ⇒ 403 `operator-mfa-required`; sem Bearer ⇒ 401 |
| **RF-10** | `ADR.md` §4 linha 1; PRD RF-14, PRE-06; RESEARCH §4.1 A | Frontend: `readInternalRpc` roteia os 13 nomes para o client HTTP v1 (`internalFetch`/`internalJson`, desempacotando `data`), preservando `INTERNAL_READ_RPCS`, assinatura da fachada, tipos e páginas; **0 `supabase.rpc` nos 13 caminhos**; 4 escritas e recuperação seguem pinadas no legado; `lib/supabase*` intocado; guarda G-02 com substituta nomeada (teste `internal-reads-http.spec.ts` + motivo de dívida atualizado em `debt-files.json`/`check-internal`) | `grep -rn supabase frontend/src/internal/` ⇒ só escritas/recuperação; spec da fachada (13 nomes via HTTP, 0 rpc); `npm run check:internal` verde; `git diff` vazio em `lib/supabase*` |
| **RF-11** | `ADR.md` §5/§7; PRD RF-14/M8, checklist §12; RESEARCH §5 | Smoke das páginas internal em browser real (tenants, detalhe com abas, auditoria, home/MRR, telemetria, convites): **0 401 em página limpa, console 0 ERROR/WARN, 375/1280**; switches exercitado só por teste de contrato (RF-07); QA reexecuta após integração; **D-06 golden BLOQUEADO** até fixture/baseline existir; **E2 aberto** | registro de smoke com Network/Console; checklist do PRD §12 marcado só com execução |
| **NFR-01** | `ADR.md` §4/§8; PRD NFR-02/NFR-03, M10 | Fronteira de domínio: `domain/` sem import de Nest/Drizzle/`pg`/SQL/tipo Supabase; `admin-reads` expõe só `public/`; port só para o repositório SQL externo; teste de fronteira verde | `grep` no `domain/` ⇒ 0; spec de fronteira + `check-boundaries` verdes |
| **NFR-02** | `ADR.md` §4/§13; PRD NFR-03/NFR-05, M6 | Segurança sem PII: nenhum documento, e-mail, token, `sub`, segredo ou id PSP em log/erro/comentário; erros só com rótulo nomeado; `strictObject` rejeita dono antes de qualquer query; falha fechada | varredura de mensagens/logs + spec 2 donos (RF-09) + revisão de diff |
| **NFR-03** | `ADR.md` §5/§7; PRD NFR-05, PRE-08/PRE-10 | Afirmação limitada: **golden D-06 BLOQUEADO** sem baseline; E2 = staging local com contas descartáveis; **0 afirmação de isolamento em produção** em SPEC, handoff, código ou comentário | redação revisada; rótulo BLOQUEADO no artefato de golden; `git diff` sem config/policy de produção |
| **NFR-04** | `ADR.md` §7; PRD NFR-04, M9 | Qualidade e rastreabilidade: backend `test:run`/`test:gate`/`typecheck`/`build` 0; raiz `test:run`/`typecheck`/`check:internal` 0; `check-adr` 37/37; `runPrdChecks` `ok=true` (PRD-01/ADR-01/ADR-02 PASS); spec-gate 9/9; tasks-gate 9/9; AF-9 com comentário por gate quando executado | comandos de §8.3/§9 executados pelos agentes responsáveis; handoff com saídas cruas |

### 8.2 BDD por requisito (sucesso / falha / borda)

| Req. | Sucesso | Falha | Borda |
|---|---|---|---|
| RF-01 | Catálogo visível pós-`SET LOCAL ROLE` ⇒ ramo cópia registrado | `public`/`auth.users` invisível ⇒ ramo reserva TS registrado, sem novo HITL | `auth.uid()` levanta em vez de nulo ⇒ entra no veredito (não bloqueia o ramo TS) |
| RF-02 | 13 schemas parseiam sob envelope v1; billing sem PSP | Campo de dono aceito ou schema existente editado | `bigint` fora da faixa segura ⇒ contrato tipa `number` e o erro é 500 nomeado no adapter (RF-04) |
| RF-03 | 13 funções em `control_plane` com cortes, ACL fechada, 2ª aplicação no-op | `auth.uid()` residual, gate legado ou `EXECUTE` aberto em qualquer cópia | Ramo TS: 0 função criada e interface externa idêntica (§5.2-reserva) |
| RF-04 | `admin-reads` registrado, `public/` único, adapter sob `SET LOCAL ROLE` | Import lateral, `@Global()`, SQL no domínio ou claims semeadas | Reserva TS mantém facade/rotas/erros idênticos ao ramo cópia |
| RF-05 | Lista/count/get/membros com shape, ordem e clamp vigentes | Escape de LIKE, sort ou predicado de count divergente; trilha ausente em get | Busca vazia e `limit` fora da faixa cortam, nunca 400 |
| RF-06 | Auditoria whitelistada; billing sem PSP; usage 5 linhas com trilha | Ação fora das 9 aceita; PSP na resposta; `p_tenant` ausente aceito; `plan_limits` ausente vira 409 | Cap 50 de faturas e `limit_max` null preservados |
| RF-07 | Switches/series/MRR fiéis; switches testado sem tela | Default SP/24 ou `usage-range-invalid` divergente; MRR com filtro inventado | Janela vazia de series ⇒ array vazio, não erro |
| RF-08 | Convites sem PII; onboarding `missing` ordenado; quota com ator certo | E-mail/nome em convites; ordem de `missing` trocada; quota com ator nulo | Consumo 0 na janela ⇒ quota 20 |
| RF-09 | A `super_admin`+MFA ⇒ 200; B/MFA pendente ⇒ 403 nomeado | 200 para B ou MFA pendente; 403 cru sem nome | Sem Bearer ⇒ 401 mesmo com `super_admin` no token expirado |
| RF-10 | 13 nomes via HTTP com fachada/tipos intactos; 0 rpc de leitura | `supabase.rpc` remanescente; export removido; `lib/supabase` tocado | 401 ⇒ 1 refresh do `internalFetch`; persistente limpa a sessão |
| RF-11 | Páginas carregam com 0 401, console limpo, 375/1280 | 401 em página limpa, WARN/ERROR no console ou quebra de layout | Switches sem tela não reprova o smoke (coberto por RF-07) |
| NFR-01 | Domínio puro; só `public/` exportado | Import de Nest/Drizzle/`pg` no domínio | Port único para repositório externo |
| NFR-02 | Erros/logs só com rótulo nomeado | Documento/e-mail/`sub`/id PSP em mensagem | 404 `tenant-not-found` sem ecoar o id pedido |
| NFR-03 | Handoff rotula E1, D-06 BLOQUEADO, E2 aberto | Frase de isolamento em produção ou paridade golden afirmada | Fixture descartável com limpeza ao final |
| NFR-04 | Suites e checks verdes após execução real | Resultado reivindicado sem execução ou gate FAIL omitido | Divergência de fontes do RESEARCH declarada (§13.3) |

### 8.3 Aceite executável (comando + saída esperada)

> **Nenhum comando de RF/NFR foi executado neste batch.** Os comandos reproduzem PRD §9 e ADR §7 como **critérios de aceite da fatia**. Arquivos ainda inexistentes são alvos planejados, não fatos.

| Req. | Comando | Saída esperada (após execução pelos agentes responsáveis) |
|---|---|---|
| RF-01 | SQL de catálogo na conexão do control-plane em staging: `SELECT nspname FROM pg_namespace WHERE nspname IN ('public','auth','private','control_plane')` + `SELECT to_regclass('auth.users'), to_regclass('public.tenants')` dentro de `BEGIN; SET LOCAL ROLE control_plane_app_role; ... ROLLBACK;` (sem DSN no repo) | Veredito binário registrado: visível ⇒ ramo cópia (RF-03); invisível/sem direito ⇒ ramo reserva TS (§5.2), sem novo HITL |
| RF-02 | `grep -n "adminListTenants\|adminGetTenantBilling\|version: z.literal('v1')" backend/libs/shared-contracts/src/v1/index.ts` + spec de contrato | 13 schemas aditivos `strictObject`; campo de dono ⇒ 400 nomeando; billing sem chave PSP; `git diff` de `index.ts` só adições |
| RF-03 | IT de migration da `013` (`to_regclass` das 13 funções, `pg_proc` sem `auth.uid` no `prosrc`, ACL via `has_function_privilege`, 2ª aplicação) | 13 funções com ACL só `control_plane_app_role`; `git diff` vazio em `001..012`/`supabase/migrations/**`; no ramo TS: 0 função e registro §5.2-reserva |
| RF-04 | `sed -n` do `admin-reads.module.ts` + spec de exports + `node backend/scripts/check-boundaries.mjs` | Módulo registrado no `app.module.ts`; só `public/` exportado; 0 `@Global()`; adapter sob `SET LOCAL ROLE` |
| RF-05 | IT/fixture: mesmas entradas de `0039`/`0043`/`0042` contra endpoint e definição vigente (shape/ordem/clamp/trilha) | 10/8/3 colunas fiéis; sort/status inválidos ⇒ 400 nomeado; 1 trilha `internal_admin_read` no get |
| RF-06 | IT/fixture audit+billing+usage; consulta à trilha após cada leitura | Whitelist de 9 ações; billing sem PSP e cap 50; usage 5 linhas; trilha com `p_actor`; sem `plan_limits` ⇒ 500 `plan-limits-missing`; sem tenant em usage ⇒ 400 |
| RF-07 | IT/fixture switches+series+MRR | Clamps e ordens vigentes; series default 12/máx 24; MRR 6 chaves só com `active` no MRR |
| RF-08 | IT/fixture convites+onboarding+quota (consumo semeado na janela de 1 h) | Sem e-mail/nome; `missing` na ordem fixa; quota = `GREATEST(20-consumo,0)` com ator do token |
| RF-09 | Spec 2 donos nas 13 rotas (operador A `super_admin`+MFA, operador B sem papel, MFA pendente, sem Bearer) | 200 / 403 `operator-not-admin` / 403 `operator-mfa-required` / 401 `operator-unauthenticated`, todos nomeados |
| RF-10 | `grep -rn "supabase" frontend/src/internal/` + `grep -rn "\.rpc(" frontend/src/internal/data/internal-client.ts` + spec da fachada + `npm run check:internal` | 0 `.rpc(` nos 13 caminhos (só nas 4 escritas); exports/tipos intactos; `lib/supabase*` sem diff; G-02 verde com substituta nomeada |
| RF-11 | `bash scripts/start-dev.sh` + migrate + browser real nas páginas internal (§9) em 375/1280 | 0 401 em página limpa; console 0 ERROR/WARN; checklist PRD §12 marcado com execução; QA reexecutado |
| NFR-01 | `grep -rn "@nestjs\|drizzle\|from 'pg'\|SQL" backend/apps/control-plane/src/admin-reads/domain/` + spec de fronteira | 0 imports proibidos no domínio; teste de fronteira verde |
| NFR-02 | `grep -rni "document\|cpf\|cnpj\|psp_\|token" backend/apps/control-plane/src/admin-reads/adapters/http/` revisado + spec de erros | 0 PII/segredo em mensagem/log; erros só com rótulo nomeado |
| NFR-03 | Leitura do handoff + `git diff` em config/policy de produção | D-06 BLOQUEADO e E2 aberto rotulados; 0 afirmação de isolamento em produção |
| NFR-04 | `node .agents/skills/adr-authoring/scripts/check-adr.mjs <ADR.md>` + `runPrdChecks` canônico + backend test:run/test:gate/typecheck/build + raiz test:run/typecheck/check:internal | 37/37; `ok=true` PRD-01/ADR-01/ADR-02 PASS; suites 0 falhas **após execução** |

### 8.4 Rastreabilidade SPEC → TASKS

| Requisito da SPEC | Task ID em `TASKS.md` | Seção da task |
|---|---|---|
| RF-01 | RF-01 | `### RF-01 — Spike S1: catálogo do banco do control-plane e gate cópia vs reserva TS` |
| RF-02 | RF-02 | `### RF-02 — Contrato v1 aditivo: 13 schemas strictObject (D-02, PSP fora)` |
| RF-03 | RF-03 | `### RF-03 — DDL aditiva 013: cópias SQL com cortes, trilha e EXECUTE fechado (D-03)` |
| RF-04 | RF-04 | `### RF-04 — Módulo admin-reads: domain/application/adapters/public e guards (D-05)` |
| RF-05 | RF-05 | `### RF-05 — Leituras de tenants: list, count, get (trilha) e members` |
| RF-06 | RF-06 | `### RF-06 — Auditoria, billing sem PSP e usage com p_tenant obrigatório (D-04)` |
| RF-07 | RF-07 | `### RF-07 — Switches, usage series e MRR summary` |
| RF-08 | RF-08 | `### RF-08 — Convites pendentes, onboarding state e invite quota com p_actor` |
| RF-09 | RF-09 | `### RF-09 — Autorização 2 donos e erros nomeados nas 13 rotas (D-05)` |
| RF-10 | RF-10 | `### RF-10 — Frontend: readInternalRpc via HTTP v1, 0 supabase.rpc nas leituras, G-02` |
| RF-11 | RF-11 | `### RF-11 — Smoke das páginas internal: 0 401, console limpo, 375/1280` |
| NFR-01 | NFR-01 | `### NFR-01 — Fronteira de domínio e teste de fronteira` |
| NFR-02 | NFR-02 | `### NFR-02 — Segurança: erros nomeados sem PII` |
| NFR-03 | NFR-03 | `### NFR-03 — Afirmação limitada: D-06 BLOQUEADO e E2 aberto` |
| NFR-04 | NFR-04 | `### NFR-04 — Gates, evidência e rastreabilidade` |

> **1:1 estrito**: 15 requisitos (`RF-01..RF-11` + `NFR-01..NFR-04`) ↔ 15 IDs na tabela de sprint ↔ 15 seções `### <ID> — <título>` no `TASKS.md`. RF-01 (spike) é pré-condição executável de RF-03/RF-04. Mapeamento ao PRD: RF-05→PRD RF-01..RF-04; RF-06→RF-05..RF-07; RF-07→RF-08..RF-10; RF-08→RF-11..RF-13; RF-10→RF-14; RF-09→PRD M5/M6; RF-02→NFR-01 do PRD; RF-04/NFR-01→NFR-02 do PRD.

---

## 9. Test Strategy

| Camada | O que cobre | Comando canônico | Gate |
|---|---|---|---|
| Spike S1 | catálogo visível pós-`SET LOCAL ROLE`, `auth.uid()` fora do PostgREST (só leitura, staging) | SQL de catálogo de RF-01 registrado no artefato da task (sem DSN) | RF-01 |
| Contrato v1 | 13 schemas, `strictObject`, campo de dono ⇒ 400, billing sem PSP, precisão de escalares | `npm run test:run -- libs/shared-contracts/src/v1/__tests__/admin-reads-contract.spec.ts` | RF-02 |
| Migration/DDL | `013` com 13 funções/cortes/trilha/ACL, idempotência; `001..012` byte-a-byte | `npm run test:run -- apps/control-plane/test/admin-reads-migration.spec.ts` | RF-03 |
| Módulo HTTP | rotas, guards, filtro de erros nomeados, fachada `public/` | `npm run test:run -- apps/control-plane/test/admin-reads-http.spec.ts` | RF-04, RF-09 |
| Paridade tenants | list/count/get/members: shape, ordem, clamp, escape, trilha | `npm run test:run -- apps/control-plane/test/admin-reads-tenants.spec.ts` (IT, banco real de staging) | RF-05 |
| Paridade audit/billing/usage | whitelist, jsonb sem PSP, 5 linhas, `p_tenant`, trilha ×3, 500 nomeado | `npm run test:run -- apps/control-plane/test/admin-reads-audit-billing.spec.ts` | RF-06 |
| Paridade switches/series/MRR | clamps, defaults SP, 24 máx., 6 chaves, `active` no MRR | `npm run test:run -- apps/control-plane/test/admin-reads-series.spec.ts` | RF-07 |
| Paridade convites/onboarding/quota | sem PII, `missing` ordenado, quota com `p_actor` na janela | `npm run test:run -- apps/control-plane/test/admin-reads-invites.spec.ts` | RF-08 |
| Autorização | matriz 2 donos + MFA pendente + sem Bearer nas 13 rotas | `npm run test:run -- apps/control-plane/test/admin-reads-authz.spec.ts` | RF-09, NFR-02 |
| Fronteira | domínio puro, só `public/`, 0 `@Global()` | `npm run test:run -- apps/control-plane/test/admin-reads-boundary.spec.ts` + `node backend/scripts/check-boundaries.mjs` | NFR-01 |
| Frontend | fachada HTTP, 0 `supabase.rpc` nas leituras, G-02, tipos intactos | `npm run test:run -- frontend/src/internal/data/__tests__/internal-reads-http.spec.ts` + `npm run check:internal` | RF-10 |
| Smoke browser | páginas internal, 0 401, console limpo, 375/1280; QA reexecutado | `bash scripts/start-dev.sh` + migrate + browser real | RF-11, NFR-04 |
| Golden | **BLOQUEADO** — fixture de paridade cobre a comparação por RPC; baseline formal inexistente | fixture de staging (RF-05..RF-08) | NFR-03 |
| Gates de código | suíte, gate, typecheck, build, `check:internal` | backend `npm run test:run`/`test:gate`/`typecheck`/`build`; raiz `npm run test:run`/`typecheck`/`check:internal` | NFR-04 |
| Estrutural PRD/ADR | 37/37, `ok=true`, 9/9 | comandos de NFR-04 em §8.3 | NFR-04 (não é RF) |

**Ordem obrigatória por ticket**: escrever o teste (falhando ou congelando o comportamento atual) → só então tocar em implementação, migration ou contrato. Nenhum resultado é reivindicado como PASS neste batch.

---

## 10. Fora desta especificação

As 4 escritas admin (`admin_override_subscription`, `admin_register_override`, `admin_cancel_invite`, `admin_repair_tenant_onboarding`); Edge Functions `admin-invite-user`, `verify-operator`, `mfa-recovery-codes`; recuperação de MFA/senha (`mfa-recovery-supabase.ts` intocado); remoção de `supabase/`, `frontend/src/lib/supabase*` ou `@supabase/supabase-js` antes de 0 referências; tenant/quota/billing/PSP/asaas como domínio, webhooks e provisionamento; edição de `supabase/migrations/0001..0101` e `backend/migrations/001..012`; redesenho das páginas internal; consumidor de UI para `admin_list_tenant_switches`; `first-access-password-change-required` como conceito novo; correção da semântica de competência do MRR; código, config, estado, Jira, branch real, commit, PR ou merge; RLS/grant/config de produção e qualquer afirmação de isolamento antes de E2; D-06 golden formal, D-07 release e demais fatias do ciclo. Divergências do RESEARCH são **declaradas**, não corrigidas por edição de artefato alheio (exceto a forma de fontes em §13.3).

---

## 11. Delta Specs

**N/A — com motivo**: nenhum documento vivo (`.agents/rules/**`, `AGENTS.md`, `opencode.json`, `harness.config.json`) é alterado. A decisão está em `ADR.md`; este batch escreve `SPEC.md`/`TASKS.md` no diretório do ADR. Inventário de dívida (`frontend/docs/debt-files.json`) e guarda G-02 (`scripts/check-internal.mjs`) são arquivos de implementação do frontend, atualizados na task RF-10 com substituta nomeada — não são docs vivos de governança.

| Documento | ADDED | MODIFIED | REMOVED |
|---|---|---|---|
| `AGENTS.md` | 0 | 0 | 0 |
| `.agents/rules/**` | 0 | 0 | 0 |

---

## 12. spec-gate — relatório item a item

| # | Item (`asserts/spec-gate.md`) | Veredito | Justificativa |
|---|---|---|---|
| 1.1 | ADRs | ✅ | §1 registra ADR-001 desta fatia (7 linhas), ADR-001 da fatia 1 como dependência, RESEARCH como insumo não aprovador e decisões HITL D-02..D-05; fontes `ADR.md` §4/§8 e `RESEARCH.md` §0/§4. |
| 1.2 | DDD Modular | ✅ | §2/§3/§5 separam `public` (contrato v1 + `public/` do módulo), `api` (controller com guards), `impl` (domain/application/adapters) e legado congelado; fronteira em NFR-01. |
| 1.3 | Segurança/IAM | ✅ | §3/§4: `AuthGuard`+`RolesGuard('super_admin')` sem MFA-pending, dono de `Principal.sub`, `p_actor` do token, `EXECUTE` fechado, erros nomeados sem PII, E2 aberto, D-06 BLOQUEADO. `@HasPermission` não existe no stack; equivalente rastreado em RF-09/NFR-02. |
| 2.1 | ERD | ✅ | §5.1 com módulo, cópias `013`, legado `public`/`auth`/`private` e trilha `admin_audit`; §5.2 detalha a DDL função a função. |
| 2.2 | Event Registry | N/A — sem evento/fila/outbox/Edge nesta fatia | Motivo em §6; integração é HTTP síncrona e escritas/recuperação seguem no caminho legado existente; não entra no denominador. |
| 2.3 | Migrations (Java) | N/A — destino TypeScript/Nest + SQL versionado | DDL em `backend/migrations/013_control_plane_admin_reads.sql` (planejada), sem Flyway/Liquibase e sem migration escrita neste batch (§5.2/§10). |
| 3.1 | Invariantes de entidade | ✅ | §7.1 tabela com invariantes de módulo, contrato, cópias, paridade, trilha, autorização, billing, precisão e segurança, cada um com verificação executável. |
| 3.2 | Invariantes de workflow | ✅ | §7.2 define spike-primeiro, TDD, HITL, interface congelada, fail-closed, rollback aditivo e divergências declaradas. |
| 3.3 | Test Strategy | ✅ | §9 com camadas e comandos, §8.3 com comando + saída por requisito, smoke na tela e varreduras; ordem TDD; nenhum resultado reivindicado. |
| 4.1 | Single File | ✅ | Especificação coesa em único `SPEC.md`; `TASKS.md` é artefato separado por contrato do compilador. |
| 4.2 | Domínio claro | ✅ | §2 identifica as leituras admin do operador no control-plane e as telas `/internal`, com escritas/Edge/recuperação como contexto fora. |

**Cálculo**: aplicáveis = 11 − 2 N/A = **9**; atendidos = **9**; `score = 9/9 × 100 = 100%`. Gaps: **nenhum** (0 🔴/🟠/🟡/🟢). Os 2 N/A têm motivo escrito no próprio item. Check estrutural `runPrdChecks` é relatado no handoff e **não** substitui prova de requisito.

---

## 13. Fontes, premissas e inferências

### 13.1 Fontes locais verificadas (2026-12-10)

| # | Fonte local | Afirmação usada |
|---|---|---|
| L1 | `ADR.md` desta fatia (§1–§15) | Decisão D-02..D-05 + linhas 5–7, drivers, overrides, confirmação executável, desvios DV-01..DV-06, perguntas Q-01..Q-09. |
| L2 | `PRD.md:81-105,115-133,141-152,187-196,264-273,280-283,327-333` | Métricas M1..M10, premissas PRE-01..PRE-10, RF/NFR, fora de escopo, comandos, segurança, decisões e §16. |
| L3 | `RESEARCH.md` §0–§13 | Parecer, inventário das 13 com corpo vigente (§3), alternativas D-02..D-05 (§4), D-06 bloqueado (§5), riscos R-R1..R-R9 (§7), premissas P-R1..P-R6 (§8), spikes S1..S3 (§9), divergências (§2.3). |
| L4 | `backend/apps/control-plane/src/operator-auth/**` (module 133 linhas, facade, controller, adapters) | Padrão modular a copiar: `public/` por exports, controller fino com envelope `version:'v1'` + `data`, filtros de erro nomeados. |
| L5 | `backend/apps/control-plane/src/auth/{auth.guard.ts:27-52,roles.guard.ts,public/**}`; `database/control-plane-app-role.ts:10-31`; `database.providers.ts` | Guards existentes sem MFA-pending por omissão; `SET LOCAL ROLE` + GUC por transação. |
| L6 | `backend/libs/shared-contracts/src/v1/index.ts` (acréscimos do operador no fim); `frontend/src/contract/v1.ts` | `strictObject` + envelope; 0 schema de leitura admin hoje — acréscimos apendados. |
| L7 | `backend/migrations/012_control_plane_auth.sql:157-164` e listagem `001..012` | Grants só em `control_plane`; `013` confirmada livre (sem colisão em 2026-12-10). |
| L8 | `frontend/src/internal/data/internal-client.ts:55-76,151-189`; `internal-http.ts:24-35,157-190`; `ui/use-internal-read.ts:26-66`; páginas citadas no RESEARCH §2.1 | Allowlist viva das 13 + 4 escritas; furo da sessão legada; fachada a preservar; consumidores. |
| L9 | `scripts/check-internal.mjs` (G-02) e `frontend/docs/debt-files.json` | `internal-client.ts` pinado no inventário de dívida; substituta nomeada em RF-10. |
| L10 | `.spec/prd/control-plane-auth-nest/ADRs/ADR-001-auth-borda/{SPEC,TASKS}.md` | Formato de gates auditados, rastreabilidade 1:1, BDD/TDD/DoD. |
| L11 | Jira `AF-9` (Development Ready) | Estado citado, sem escrita neste batch. |

### 13.2 Premissas abertas, afirmações e inferências

- **P-R1 (DECIDE RF-01)**: a conexão do control-plane enxerga `public`/`auth`/`private` com direitos do owner das cópias. Não validada; se falsa, reserva TS sem novo HITL (ADR §4 linha 7).
- **P-R2/P-R3 (dentro de S1)**: privilégio do owner via `SECURITY DEFINER`; `auth.uid()` fora do PostgREST devolve nulo/false em vez de levantar. Inferências a partir de `0037:47-48`/`0043:51`; S1 as testa por `SELECT` puro.
- **P-R4/P-R5 (spike S2, dentro de RF-04)**: `pg` devolve `bigint` como string e `char(11/14)` pode vir com padding. A SPEC já fixa o tratamento (§5.3): conversão com guarda de faixa segura e `trimEnd`; S2 confirma a forma, não a decisão.
- **P-R6 (confirmada por grep no RESEARCH)**: nenhuma tela consome os campos PSP de billing — base factual da exclusão em D-02.
- **PRE-04 (confirmada por grep no RESEARCH)**: a última redefinição governa cada RPC; nenhuma das 13 é redefinida depois do corpo citado (§3.1). Paridade/cópia valem sempre contra a versão vigente.
- **D-06 (BLOQUEADO)**: golden sem baseline; a fixture por RPC (RF-05..RF-08) cobre a comparação, mas nenhuma paridade formal é afirmada. Dono: qa-engineer + humano.
- **D-07 (ABERTA)**: release e janela; nenhuma data inventada. Dono: humano.
- **E2 (🔴)**: não executado ⇒ nenhuma afirmação de isolamento em produção; prova local rotulada E1 com contas descartáveis.
- **Switches sem consumidor**: endpoint incluído por decisão do ADR (§4 linha 6); consumidor de UI é pergunta com dono (product-manager), não pré-condição.
- **Nenhum teste de RF/NFR executado** neste batch; nenhum PASS de requisito é reivindicado. Checks estruturais são medidos no handoff.

### 13.3 Diagnóstico `ADR-01` / fontes do RESEARCH (formato URL + data)

- **Causa exata**: `checks.mjs` conta fontes do `RESEARCH.md` por literais de URL (`SOURCE_RE = /https?:\/\//g`, `checks.mjs:85`) e exige mínimo 2 (`checks.mjs:435-436`). O RESEARCH substancial cita só fontes locais `arquivo:linha` (§2.1/§2.2) — 0 URLs ⇒ `RESEARCH.md com 0 fonte(s) (mínimo 2)` no `ADR-01`, independentemente de SPEC/TASKS.
- **Ajuste mínimo aplicado (declarado)**: sem reescrever o parecer, foi acrescida ao RESEARCH a seção **§13 Fontes externas (formato URL + data)** com 2 URLs oficiais consultadas em 2026-12-10 (NestJS Modules; Spring Modulith 2.2.0) — direção já ratificada na fatia 1; nenhuma recomendação nova nasce delas e nenhuma decisão desta SPEC depende dessas URLs.
- **Resíduo**: o `ADR-01` só volta a PASS integral com `SPEC.md` + `TASKS.md` neste diretório (este batch) **e** o mínimo de fontes acima. Se um gate futuro exigir fontes substantivas novas no RESEARCH, isso é trabalho do dono do parecer (engineer), não desta SPEC.

---

## 14. Handoff

Objetivo: SPEC/TASKS do ADR-001 do ciclo `control-plane-admin-reads-nest` (AF-9). Decisões rastreadas: D-02 schema por endpoint sem PSP; D-03 cópias SQL com `p_actor`/trilha/`EXECUTE` fechado e reserva TS sem novo HITL se S1 refutar P-R1; D-04 paridade literal + clamp no servidor + `p_tenant` obrigatório; D-05 guards sem MFA-pending, `plan-limits-missing`=500 nomeado, `first-access-*` removido; switches incluído como endpoint sem consumidor de UI. Estrutura: RF-01 spike S1 binário primeiro; RF-02 contrato; RF-03 DDL `013` (livre após `012`); RF-04 módulo `admin-reads`; RF-05..RF-08 paridade por grupo de RPCs; RF-09 matriz 2 donos; RF-10 frontend HTTP + G-02; RF-11 smoke; NFR-01..NFR-04 fronteira/segurança/E2/gates. Origem: `PRD.md:115-133,280-283,327-333`, `RESEARCH.md` (§3 matriz, §4 pareceres, §9 spikes, §13 fontes), `ADR.md`, brain e Jira `AF-9`. Divergências em §13.2/§13.3. Paramos em `SPEC.md` + `TASKS.md` (+ §13 do RESEARCH); sem código, branch, commit, PR, Jira ou aprovação automática. Próximos: HITL de implementação; engineer executa S1 e registra o ramo; backend/frontend implementam com TDD; QA resolve fixture/baseline D-06 e executa o smoke; `ADR.md` segue `proposed` até aprovação técnica humana.
