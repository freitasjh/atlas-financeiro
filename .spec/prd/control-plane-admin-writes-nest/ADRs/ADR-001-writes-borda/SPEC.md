# SPEC-001 — Escritas admin do control-plane no Nest: endpoints v1 das 4 escritas dentro da arquitetura modular Java-ready, com atomicidade e trilha provadas

> **Unidade**: 1 ADR = 1 diretório = 1 branch planejada = 1 PR futura = 1 revisão humana. Nenhuma branch real, commit, PR, merge ou promoção de portão foi criado.
> **Fonte da decisão**: `ADR.md` — §1 contexto; §2 drivers; §3 opções; §4 decisão com 7 linhas (D-02 contrato por escrita sem parâmetros fora da tela; D-03 reserva B transacional com locks, GUCs, trilha `p_actor`, register não-idempotente e ator nulo de trigger declarado; D-04 paridade literal + mapa nomeado; D-05 guards `super_admin`+MFA; `first-access` sem equivalente fechado; register incluído sem tela); §5 consequências; §6 prós/contras; §7 confirmação; §8 `Interface congelada`; §9 rastreabilidade; §10 desvios DV-01..DV-06; §11 perguntas Q-01..Q-09; §13 segurança/DDL; §14 rollback. Esta SPEC especifica **aquela** decisão e não reabre produto nem aprova o ADR. Os destinos de `first-access-password-change-required` (some sem equivalente) e dos cases 400×409 (RESEARCH §4.3) já vêm fechados do ADR §4 linhas 4–6.
> **Escopo de escrita desta revisão**: exclusivamente `SPEC.md` e `TASKS.md` neste diretório do ADR. `ADR.md` permanece `proposed`; a linha de `ADR-INDEX.md` permanece `in-progress`/`unit: adr` (já correta, sem ajuste). Sem código, migration escrita, config, estado, Jira, branch, commit ou PR.
> **Estado**: pt_BR · 2026-12-13 · `status: in-progress`. **Nenhum comando de RF/NFR foi executado neste batch**; nenhum PASS de requisito é reivindicado. Só os checks estruturais são medidos e relatados no handoff.
> **Rastreio do ciclo**: PRD §16 aprovado por HITL humano em 2026-12-13 (`PRD.md:310-316`); D-02..D-05 decididas em 2026-12-13 (`PRD.md:261-264`); RF-01..RF-06 e NFR-01..NFR-05 do PRD em `PRD.md:110-122`; comandos de aceite em `PRD.md:169-183`; PRE-01..PRE-10 em `PRD.md:91-102`; M1..M10 em `PRD.md:76-87`; RESEARCH em `.spec/prd/control-plane-admin-writes-nest/RESEARCH.md` (390 linhas, parecer do engineer, insumo não aprovador); ADR neste diretório; Jira `AF-10` em Development Ready.
> **Brain**: notas lidas integralmente neste ciclo: `regras/projetos/atlas-financeiro/control-plane-admin-writes-decisoes` (D-02..D-05 por HITL; D-06 BLOQUEADO; grants pendentes de ops/spike S-W1) e `regras/projetos/atlas-financeiro/control-plane-admin-writes-ciclo` (escopo fatia 3); fronteira herdada de `arquitetura/projetos/atlas-financeiro/control-plane-arquitetura-java-ready` via ADR-001 das fatias 1–2. Nenhum achado do brain é fonte de estado de arquivo: fatos abaixo têm `arquivo:linha`.

---

## 1. Architecture Decision Records (ADRs)

| ADR | Decisão (fonte) | Porquê / consequência registrada |
|---|---|---|
| ADR-001 fatia 3 (este) | Uma decisão de borda: as 4 escritas admin viram endpoints `POST /admin/writes/*` v1 no control-plane sob a arquitetura ratificada nas fatias 1–2 — D-02 contrato por escrita, `rejected` como sucesso HTTP, parâmetros sem tela fora; D-03 reserva B transacional com locks/GUCs/`p_actor`, register não-idempotente e ator nulo de trigger aceitos e declarados; D-04 paridade literal + mapa nomeado; D-05 guards `super_admin`+MFA sem MFA-pending (§4) | Fecha 4/4 removendo a sessão Supabase dos caminhos de escrita sem forjar identidade, sem segundo corpo SQL e sem superfície de fatura manual/aceite sem consumidor. |
| ADR-001 fatia 2 (dependência direta) | Reserva B provada em leitura: adapter TS com SQL parametrizado sob `SET LOCAL ROLE` em transação, `domain/` puro -> `application/` -> `adapters/`, `public/` por módulo, v1 como ACL (`control-plane-admin-reads-nest/ADRs/ADR-001-reads-borda/ADR.md`; `admin-reads.module.ts:12-26`) | Esta SPEC não redecide a fronteira nem o destino pós-S1 da fatia 2: aplica a reserva B, agora transacional de escrita. Mudança de fronteira ou de modelo transacional exige novo ADR. |
| ADR-001 fatia 1 (dependência) | Modular monolith Java-ready + `AuthGuard`/`RolesGuard`/`Principal`/`control_plane_app_role` sob `SET LOCAL ROLE` (`control-plane-auth-nest/ADRs/ADR-001-auth-borda/ADR.md`; `control-plane-app-role.ts:10-31`) | Autorização e papel da app são herdados, não recriados. |
| RESEARCH + parecer do engineer (insumo, 2026-12-13) | Recomendações **não decisórias** para D-02..D-05; D-06 golden **BLOQUEADO**; riscos R-W1..R-W10; premissas PRE-01..PRE-10 e P-W1..P-W5; spikes S-W1..S-W3 não executados (`RESEARCH.md` §0, §4, §6, §7, §8, §9) | Parecer não aprova. O HITL decidiu D-02..D-05 em 2026-12-13; divergências (§13.2) são incorporadas, não corrigidas por edição alheia. |
| Decisões humanas D-02..D-05 (2026-12-13) | Contrato por escrita sem parâmetros de tela; reserva B transacional com trilha/locks; paridade + mapa de erros; guards sem MFA-pending (`PRD.md:261-264`; brain `control-plane-admin-writes-decisoes`) | Não redecididas. D-06 (golden/smoke) e D-07 (release) seguem com dono. |

**Regras derivadas do ADR que limitam esta SPEC**: (a) dono só de `Principal.sub`, nunca do payload; (b) `strictObject` rejeita campo de dono nomeando-o; (c) corpo vigente = última redefinição por escrita (cancel = `0081`, nunca `0078`); (d) gate legado sai do caminho — quem autoriza é o guard; (e) `p_actor` nasce no adapter do token; (f) escrita só sob `SET LOCAL ROLE control_plane_app_role`, nunca superuser no adapter nem `BYPASSRLS` concedido para contornar; (g) claims Supabase forjadas proibidas; (h) 1 transação por escrita, 0 escrita parcial em erro; (i) GUCs legadas replicadas na mesma transação; (j) trilha explícita com `p_actor`; linhas de trigger com ator nulo declaradas (DV-04); (k) `p_competencia`/`p_contract_version` fora do v1 inicial; (l) `domain/` sem Nest/Drizzle/SQL e `public/` como única superfície; (m) grants de escrita só mínimos e versionados, condicionados ao spike S-W1 — sem concessão possível, **parar e reportar bloqueio de ops** (RF-01); (n) golden D-06 BLOQUEADO e E2 aberto proíbem afirmação de paridade formal e de isolamento em produção.

---

## 2. Domain Context, Tenant Strategy & Provisioning

- **Bounded context**: escritas admin do **operador interno** no app `control-plane` Nest, consumidas pelas telas `/internal` (lista de tenants — cancel de convite; detalhe do tenant — override de assinatura, cancelamento de assinatura via override e reparo de onboarding). Fora: Edge Functions, recuperação de MFA/senha, criação de convite, tenant/quota/billing/PSP como domínio, fatura manual, produção e qualquer tela nova.
- **System type**: API Nest do control-plane (contrato v1, `AuthGuard`+`RolesGuard('super_admin')`) + SPA interna que troca `supabase.rpc` por client HTTP v1 preservando `writeInternalRpc`, os tipos de tela e as páginas (`internal-client.ts:202-212`; `internal-types.ts:135-139`; consumidores `internal-tenants-page.tsx:111`, `internal-tenant-detail-page.tsx:362,390,406`).
- **Persistência**: `CONTROL_PLANE_DATABASE_URL`; papel `control_plane_app_role` sob `SET LOCAL ROLE` por transação (`control-plane-app-role.ts:10-31`, `BEGIN`/`SET LOCAL ROLE`/`COMMIT` em `:17-23`). O adapter escreve em `public.*`/`private.plan_quota_overrides` vigentes com os grants mínimos da migration planejada `014` (§5.2) — grants cuja concessão no ambiente é a premissa P-W1, verificada pelo spike S-W1 (RF-01) antes de qualquer adapter de escrita nascer.
- **Tenancy**: o operador não tem tenant; `tenantId` na rota é **alvo** cross-tenant da escrita por desenho, nunca posse nem checagem de membership. No cancel, o alvo é o usuário convidado (`p_target`), cuja trilha tem `tenant_id` nulo (`0081:96-97`) — por isso a rota de cancel não é sub-rota de tenant.
- **Ciclo de vida**: `S0 spikes S-W1/S-W2/S-W3` (RF-01..RF-03, binários) → `S1 testes` (contrato, módulo, as 4 escritas com PG real, 2 donos, fronteira, frontend — falhando no estado atual) → `S2 fiação` (módulo `admin-writes`, migration `014` de grants, client HTTP das escritas) → `S3 validado` (RF/NFR com saídas; smoke na tela) → `rollback` (rotas desativadas, fiação legada restaurada, substituta preservada). `S0` bloqueia `S2`; S-W1 com veredito de bloqueio de ops **para a fatia** (RF-01).
- **Estado vazio**: fixture de staging local descartável (tenant com assinatura, convite pendente sem vínculo, tenant com drift reparável, tenant completo; 2 operadores) é pré-condição das provas IT/smoke; nenhum dado real, número de produção ou baseline golden é fabricado.

---

## 3. Identity & Access Management (IAM)

- **Autorização no destino**: `AuthGuard` (existente, `auth.guard.ts:27-52`) valida Bearer + sessão + MFA por papel (`MFA_REQUIRED_ROLES=['super_admin']`); `RolesGuard` (`roles.guard.ts:15-29`) exige `super_admin` por rota. **Sem `@AllowMfaPending`** em nenhuma das 4 rotas — MFA pendente nunca alcança o adapter (molde `admin-reads.controller.ts:110-119`). Dono é exclusivamente `Principal.sub`; `p_actor` é semeado pelo adapter a partir dele.
- **Erros de acesso**: sem Bearer/token inválido/sessão revogada -> 401 `operator-unauthenticated`; MFA pendente -> 403 `operator-mfa-required`; papel != `super_admin` -> 403 `operator-not-admin`. O filtro de erros nomeados do módulo novo (molde `AdminReadDeniedFilter`, `admin-reads.controller.ts:78-99`) nomeia os três casos sem ecoar motivo interno.
- **Campos proibidos em todo request** (`strictObject` devolve 400 nomeando o campo): `user_id`, `userId`, `sub`, `tenant_id` como dono, `role`, `mfa`, `aal`, `p_actor`, `p_competencia`, `p_contract_version` (fora do v1 inicial — presente vira campo extra rejeitado). O tenant-alvo entra como `:tenantId` na rota (parâmetro de negócio, não identidade); o convidado entra como `targetUserId` no cancel — nenhum dos dois é o ator.

| Superfície | Recurso | Permissões observáveis | Escopo | Evidência executável |
|---|---|---|---|---|
| Operador `super_admin` + MFA | as 4 rotas POST de escrita | 200 envelope v1 com `data` na forma legada; efeito + trilha conferem | control-plane | RF-06..RF-10 |
| Operador sem papel `super_admin` | qualquer rota de escrita | 403 `operator-not-admin`, 0 escrita (contagem idêntica) | control-plane | RF-10 |
| `super_admin` com MFA pendente | qualquer rota de escrita | 403 `operator-mfa-required`; adapter não é chamado | control-plane | RF-10 |
| Sem Bearer válido | qualquer rota de escrita | 401 `operator-unauthenticated`, 0 escrita | borda | RF-10 |
| `super_admin` + MFA | campo de dono/`p_actor`/parâmetro fora do v1 no payload | 400 nomeando o campo, 0 escrita | borda | RF-04, RF-10 |

**Invariante IAM**: 401 != 403; negação com 0 escrita provada por contagem no banco, não só por status; prova local é E1 e **E2 permanece aberto** — esta SPEC não afirma isolamento em produção.

---

## 4. Security, Key Management & Disaster Recovery

- **Ator explícito**: o adapter recebe `p_actor = Principal.sub` do guard e grava a trilha explícita de cada escrita com esse ator; nunca do payload. Semear claims Supabase (`set_config('request.jwt.claims', ...)`) está **proibido** (alternativa E do ADR descartada por segurança) — a trilha deixaria de provar quem escreveu.
- **Papel da app**: toda escrita roda sob `SET LOCAL ROLE control_plane_app_role` dentro da transação (`control-plane-app-role.ts:10-31`). **Proibido**: rodar o adapter como superuser da conexão do provider; conceder `BYPASSRLS` ao papel para "fazer passar"; grant amplo (`ALL` em schema/tabela) sem registro. Se os grants mínimos não puderem ser concedidos ao papel no ambiente, a fatia **para e reporta bloqueio de ops** (RF-01) — nunca contorna em silêncio.
- **Erros nomeados (fechados no ADR §4 linhas 4–6)**: 401 `operator-unauthenticated`; 403 `operator-mfa-required` / `operator-not-admin`; 400 `admin-write-invalid-request` nomeando o campo (molde `admin-read-invalid-request`, `errors.ts:15`); 400 com o rótulo vigente para `tenant-reason-invalid`, `tenant-plan-invalid`, `tenant-status-invalid`, `override-resource-invalid`, `override-reason-too-short`, `tenant-onboarding-acceptance-manual`, `acceptance-version-invalid`; 404 `tenant-not-found` / `subscription-not-found` sem ecoar id; 409 `invite-not-pending`, `tenant-onboarding-membership-role-manual`, `subscription-canceled-readonly`, `tenant-onboarding-subscription-state-manual`; **`rejected` do override = 200 com outcome de negócio, nunca erro HTTP**; erro cru de constraint (ex.: `23505`) nunca vaza — resíduo inesperado vira 500 nomeado do módulo. Sem equivalente no v1: `not-admin`/`mfa-required` legados (substituídos pelos `operator-*`) e `first-access-password-change-required` (some com o gate; nenhum conceito novo nesta fatia).
- **PII**: motivo humano livre (override/register) só viaja para a trilha prevista, nunca para resposta/log; nenhum documento, e-mail, token one-shot, `sub`, segredo TOTP ou id PSP vai para log, erro ou comentário. Mensagens de erro carregam só o rótulo nomeado (+ `field` quando for campo).
- **Superfície proibida**: claims forjadas; `BYPASSRLS` concedido para contornar RLS; escrita como superuser; payload com dono; edição de `supabase/migrations/**` (em especial `0033`, `0060`, `0078`, `0079`, `0081`) ou `backend/migrations/001..013`; `DROP`/`DELETE`/backfill sobre dado legado; dupla escrita legado+novo sobre o mesmo dado; config/policy/grant de produção; afirmação de isolamento antes de E2.
- **Disaster Recovery / rollback**: aditivo — desativar as rotas novas e restaurar `writeInternalRpc` legado **sem apagar** módulo, contrato, client HTTP ou migration `014`; as 4 RPCs legadas seguem intactas na transição (inclusive para a Edge `admin-invite-user`, fora do escopo). Sinais de aborto (PRD §2): divergência de efeito final/retorno/trilha; escrita parcial em erro; duplicação em concorrência; 401 persistente após 1 refresh; `supabase.rpc` remanescente nas 4 escritas; 403 para `super_admin` ou 200 para não-`super_admin`/MFA pendente; console sujo ou quebra 375/1280 ⇒ abortar o cutover antes do PR. Reverter não apaga trilhas já gravadas nem restaura sessão Supabase (o login já é o do control-plane desde a fatia 1). Se S-W1 der bloqueio de ops, o rollback é **não começar**: nenhuma escrita do adapter nasce.

---

## 5. Data Model & Concurrency

### 5.1 ERD (módulo, adapter transacional e produtores de trilha legados)

```mermaid
erDiagram
    CONTROL_PLANE_DB {
        schema control_plane
        role control_plane_app_role
        procedure "SET LOCAL ROLE por TX"
    }
    ADMIN_WRITES_MODULE {
        module admin-writes
        domain_puro "sem Nest/Drizzle/SQL"
        public_facade "unica superficie"
    }
    ADAPTER_TX {
        transaction "1 TX por escrita"
        gucs "app.tenant_write / app.tenant_reason"
        locks "FOR UPDATE + advisory_xact_lock"
    }
    LEGACY_PUBLIC {
        tables "tenant_subscriptions, tenants, tenant_members, contract_acceptances"
        private_token "plan_quota_overrides (token one-shot)"
        audit "admin_audit (trilha explicita + trigger)"
    }
    MIRROR_TRIGGER {
        espelho "tenant_subscriptions_mirror (0058)"
        trigger "tenants_admin_audit_fn (0032) ator nulo no caminho novo"
    }
    ADMIN_WRITES_MODULE ||--o{ ADAPTER_TX : "adapters executam sob SET LOCAL ROLE"
    ADAPTER_TX ||--o{ LEGACY_PUBLIC : "escrevem o efeito vigente"
    LEGACY_PUBLIC ||--o{ MIRROR_TRIGGER : "espelho e trigger disparam igual"
    ADAPTER_TX ||--o{ LEGACY_PUBLIC : "trilha explicita com p_actor"
```

> As linhas do trigger `0032` continuam produzidas pelo banco (o espelho dispara igual), mas com `actor_id` nulo no caminho novo — divergência aceita e declarada (DV-04 do ADR; RESEARCH §3.5). Suprimir essas linhas exigiria tocar migration legada (fora do escopo) ou apagar (append-only): fora de cogitação.

### 5.2 Migration aditiva `014` de grants — conteúdo exigido (condicionada a RF-01)

**Numeração confirmada sem colisão**: `backend/migrations/` contém hoje `001`..`013` (última: `013_control_plane_admin_reads.sql`); `014` está livre. A `014` é aditiva e idempotente, contém **somente grants mínimos de escrita** ao papel da app — nenhuma função nova (reserva B), nenhuma edição de `001..013` ou de `supabase/migrations/**`. A lista final de grants por tabela é a saída do spike S-W1 (RF-01); antes dele, esta SPEC fixa o envelope máximo:

| Alvo | Conteúdo exigido | Fonte / motivo |
|---|---|---|
| Grants mínimos por tabela | Somente as tabelas que as 4 escritas tocam, só nas operações que tocam: `tenant_subscriptions` (SELECT/UPDATE do override), `tenants` (somente via espelho/GUC — §5.4), `tenant_members` (SELECT/INSERT do repair), `contract_acceptances` (INSERT do repair), `private.plan_quota_overrides` (INSERT do register), `admin_audit` (INSERT das trilhas explícitas), leituras de catálogo/plano/preço e de derivação do cancel (`admin_audit` SELECT) | RESEARCH §3, §7 R-W1; grants só em migration própria, nunca largos |
| Sem `BYPASSRLS`, sem superuser | Nenhum `ALTER ROLE ... BYPASSRLS`; nenhum caminho de escrita fora de `SET LOCAL ROLE` | ADR §13; RESEARCH §7 R-W8 |
| Fixture IT de staging | O IT espelha os grants da `014` em fixture local idempotente (molde fatia 2, `admin-reads-db.spec.ts:14-21`), somente no banco de dev/staging descartável | Prova local E1; nada de produção |
| **Fallback de ops (binário)** | **Se os grants mínimos não puderem ser concedidos ao papel da app no ambiente (P-W1 falso), a task para e reporta bloqueio de ops com a evidência crua; nenhuma escrita nasce, nenhum contorno é aplicado** | RF-01; RESEARCH §9 S-W1; ADR §11 Q-01/Q-03 |

### 5.3 Interface congelada — contrato v1 aditivo (4 endpoints)

Envelope vigente: resposta de sucesso `{version:'v1', data}` (`strictObject`, padrão `admin-reads.controller.ts:106-108` e `v1/index.ts` — nenhum schema existente é editado; acréscimos no fim de `backend/libs/shared-contracts/src/v1/index.ts`, reexportados por `frontend/src/contract/v1.ts`). Erros reusam o envelope de erro vigente (`version` + `error` + `field?`). Rotas e formas congeladas (nomes humanos do v1, parâmetros legados traduzidos):

| # | Escrita (corpo vigente) | Rota POST planejada | Request `strictObject` (sem campo de dono) | `data` (forma legada preservada) | Erros nomeados |
|---|---|---|---|---|---|
| 1 | `admin_override_subscription` (`0060:251-494`), incl. cancel de assinatura | `/admin/writes/tenants/:tenantId/subscription-override` | `{plan?, status?, reason}` — `p_competencia` **fora**; `tenantId` no path não é dono | objeto `{outcome, reason, planSlug, status, invoiceId}` — `rejected` continua `data` com outcome de negócio em **200**, nunca erro HTTP | 400 `tenant-reason-invalid`/`tenant-plan-invalid`/`tenant-status-invalid`; 404 `tenant-not-found`/`subscription-not-found` |
| 2 | `admin_register_override` (`0033:333-374`) | `/admin/writes/tenants/:tenantId/quota-overrides` | `{resourceType, reason}` | legado é `void`: `data` mínimo tipado `{registered: true}` — forma nova declarada, sem consumidor para quebrar | 400 `override-resource-invalid`/`override-reason-too-short`; 404 `tenant-not-found` |
| 3 | `admin_cancel_invite` (`0081:44-101` governa; `0078` superada) | `/admin/writes/invite-cancellations` | `{targetUserId}` no corpo — **não** é sub-rota de tenant: o alvo é o usuário convidado e a trilha tem `tenant_id` nulo | `boolean` (`true` = cancelou com 1 trilha; `false` = sem pendência, 0 escrita) em 200 | 409 `invite-not-pending` (alvo vinculado — distinto do `false`) |
| 4 | `admin_repair_tenant_onboarding` (`0079:151-346`) | `/admin/writes/tenants/:tenantId/onboarding-repair` | `{}` vazio no v1 inicial — `p_contract_version` **fora** | `string` do estado pós-reparo (`onboarding-complete`/`tenant-provision-failed`) | 400 `tenant-onboarding-acceptance-manual`/`acceptance-version-invalid`; 409 `tenant-onboarding-membership-role-manual`/`subscription-canceled-readonly`/`tenant-onboarding-subscription-state-manual`; 404 `tenant-not-found` |

**Mapa de erros completo**: o da tabela acima + §4 (401/403 do guard; 400 `admin-write-invalid-request` nomeando campo extra/de dono; 500 nomeado residual para erro cru inesperado). Nenhum corpo carrega PII: sem e-mail, documento, token, `sub`, motivo livre ou id PSP (PRD M6). Com `p_contract_version` fora, tenant sem acceptance falha com `tenant-onboarding-acceptance-manual` pela tela — exatamente como hoje (`internal-tenant-detail-page.tsx:390` envia só `p_tenant`).

### 5.4 Atomicidade, concorrência e trilha por escrita

| Escrita | Transação e locks | GUCs / guarda | Trilha explícita (adapter, `p_actor`) | Trilha de trigger (declarada) |
|---|---|---|---|---|
| Override | 1 TX; `SELECT ... FOR UPDATE` na assinatura (mesmo lock do legado, `0060:306-309`); matriz de transição replicada; erro ⇒ rollback total | `app.tenant_reason` = motivo `btrim` (como `0060:441`) para espelho/trigger receberem o mesmo `reason` | `subscription_override:<motivo≤200>` equivalente a `billing_audit` — inclusive no caminho `rejected` (1 trilha, 0 UPDATE) | Linhas `tenant_status_changed` por dimensão do espelho (`0032`) com **ator nulo** no caminho novo (DV-04) |
| Register | 1 TX: INSERT audit + INSERT token na mesma transação (`0033:367-372`); falha em qualquer um apaga os dois; sem trava nova (inserts independentes); **não-idempotente por paridade declarada** (retry = novo par) | — (nenhuma GUC legada além da do espelho quando aplicável) | 1 linha `admin_audit` `quota_override` com `p_actor` + token em `private.plan_quota_overrides` ligado por `audit_id` | Nenhuma |
| Cancel | 1 TX; advisory lock transacional por `p_target` **antes** de derivar a pendência — o 2º concorrente serializa e devolve `false` com 0 escrita; serial sequencial idempotente como o legado | — | 1 linha `tenant_onboard_invite_cancelled` com `p_actor` (reason literal preservado: contrato cruzado com Edge/derivação, RESEARCH §3.3) | Nenhuma |
| Repair | 1 TX; advisory lock por `p_tenant` cobrindo diagnóstico -> pré-validações -> INSERTs -> trilha; o 2º concorrente serializa e encontra `missing` vazio/erro de pré-validação, sem colisão crua | `app.tenant_write='on'` + `app.tenant_reason='onboarding'` (`0079:273-274`); o espelho atualiza `tenants`, nunca o adapter direto (guarda `0028:63-95`) | 1 linha `tenant_onboard_repaired:<peca>` por peça inserida, na ordem membership -> acceptance -> subscription, com `p_actor` | Via espelho da assinatura inserida: linhas de trigger com ator nulo quando houver (DV-04) |

Observável novo declarado (DV-05): cancel/repair **concorrentes** deixam de poder duplicar (hoje duplicam no legado por falta de lock, RESEARCH §3.3–§3.4) — é a propriedade M7 do PRD, não paridade literal de corrida.

---

## 6. Event Model, Integrations & Messaging Isolation

**N/A — com motivo**: o ADR não registra evento de domínio, tópico, fila, outbox, broker, storage ou Edge nova (`ADR.md` §8). A única integração nova é HTTP síncrona via contrato v1; as Edge Functions (`admin-invite-user` inclusive, que consome a mesma RPC de cancel pela borda própria), a recuperação e as leituras já migradas seguem intocadas. Os reasons literais de trilha são contrato cruzado com essas superfícies e não mudam.

---

## 7. Invariants & Property-Based Testing (PBT)

### 7.1 Invariantes de entidade / contrato

| Entidade | Propriedade (invariante) | Verificação executável |
|---|---|---|
| Módulo | `admin-writes/domain/**` importa 0 `@nestjs/*`, 0 drizzle, 0 `pg`, 0 SQL, 0 tipo Supabase | teste estático de fronteira + `rg` |
| Módulo | outro módulo importa de `admin-writes` só `public/`; 0 `@Global()` | `check-boundaries` + spec de exports |
| Contrato v1 | 4 pares `strictObject` aditivos sob envelope `v1`; 0 schema existente editado; campo de dono/`p_actor`/`p_competencia`/`p_contract_version` ⇒ 400 nomeando | spec de contrato + `git diff` só adições |
| Atomicidade | 1 TX por escrita; erro forçado no meio ⇒ contagens idênticas ao estado inicial (0 escrita parcial) | IT com falha forçada (RF-03/RF-06) |
| Concorrência | 2 sessões simultâneas: override serializa no lock da assinatura; cancel/repair serializam no advisory lock — exatamente 1 efeito integral, 0 duplicação, 0 erro cru vazado | IT com 2 sessões em PG real (RF-06/RF-08/RF-09) |
| Trilha explícita | Override `applied`/`rejected`, register, cancel e repair gravam as linhas explícitas do legado com ator = `Principal.sub`; reasons literais preservados | consulta à trilha na fixture + IT |
| Trilha de trigger | Linhas do espelho/trigger presentes com action/from/to/reason fiéis e **ator nulo declarado** no caminho novo; nenhuma linha explícita ausente | consulta à trilha na fixture (DV-04) |
| Idempotência | Cancel/repair repetidos sequenciais: 0 2ª escrita; register repetido: novo par audit+token (não-idempotência declarada, `registered` idêntico) | IT sequencial por escrita |
| Autorização | `super_admin`+MFA => 200; sem papel/MFA pendente => 403 nomeado; sem Bearer => 401; negações com **0 escrita** | spec 2 donos nas 4 rotas |
| Papel da app | 0 escrita fora de `SET LOCAL ROLE`; 0 `BYPASSRLS` concedido; 0 superuser no adapter; grants só os da `014` | spec de catálogo + grep no adapter + revisão de diff |
| Segurança | dono de `Principal.sub`; 0 claim forjada; 0 PII/segredo em log/erro; 0 afirmação de isolamento em produção | spec de 2 donos + varredura |

### 7.2 Invariantes de workflow

- **Spikes primeiro**: S-W1/S-W2/S-W3 (RF-01..RF-03) executam antes de qualquer adapter de escrita; vereditos binários registrados — S-W1 com bloqueio de ops **para a fatia**, nunca vira palpite nem contorno.
- **TDD**: todo ticket escreve e roda o teste antes da implementação; nenhum teste é removido sem substituta nomeada.
- **HITL**: branch, implementação, PR e merge são eventos humanos; `ADR.md` segue `proposed`.
- **Interface congelada**: mudança de rota, envelope, modelo transacional/lock, trilha, gate ou erro nomeado exige novo ADR com `superseded-by` ou adendo no índice.
- **Fail-closed**: erro em qualquer passo da TX ⇒ rollback total; MFA pendente ⇒ 403 sem chamar adapter; campo proibido ⇒ 400 sem escrever; resíduo inesperado ⇒ 500 nomeado (nunca stack cru).
- **Rollback aditivo**: desativar rotas e restaurar a fiação legada sem deletar substituta, contrato, client HTTP ou migration `014`; `supabase/` só sai com 0 referências.
- **Divergências declaradas**: ator nulo de trigger (DV-04), concorrência mais forte que o legado (DV-05), register não-idempotente, booleano do cancel invisível na tela e D-06 BLOQUEADO não são corrigidos por implementação silenciosa.

### 7.3 Restrições de geração (dados de teste)

| Campo | Tipo | Restrição | Objetivo / fonte |
|---|---|---|---|
| `reason` (override) | texto | `btrim` mínimo 3; `>` 200 truncado só na trilha explícita como no legado | `0060:298-300,472-476` |
| `reason` (register) | texto | `btrim` mínimo 10 | `0033:357-359` |
| `resourceType` (register) | enum | whitelist de 4: `transactions/accounts/credit_cards/budgets` | `0033:353-355` |
| `plan`/`status` (override) | enum | plano existe no catálogo; status ∈ `trial/active/past_due/canceled`; matriz `trial->active/canceled`, `active->past_due`, `past_due->active` (fora dela, `rejected`) | `0060:316-325,345-361` |
| `p_actor` | uuid | igual a `Principal.sub` do operador de teste; nunca do payload | D-03/D-05 |
| Alvos de fixture | — | tenant/assinatura/convite/drift **descartáveis** de staging local; operador A `super_admin`+MFA, operador B sem papel | PRD PRE-07; RESEARCH §5 |
| Campos proibidos | — | ausentes em request válido; proibidos no schema (incl. `p_competencia`/`p_contract_version`) | NFR-01 do PRD |

---

## 8. Requisitos Funcionais e Não Funcionais (rastreáveis ao ADR/PRD/RESEARCH)

### 8.1 Requisitos

| ID | Origem (ADR/PRD/RESEARCH) | Requisito | Evidência executável |
|---|---|---|---|
| **RF-01** | `ADR.md` §11 Q-01/Q-03; RESEARCH §9 S-W1, §8 P-W1/P-W2/P-W4, §7 R-W1/R-W8; PRD PRE-01/PRE-02 | **Spike S-W1 executável como primeira task, com comando/SQL real** em staging/PG real descartável: conceder os grants mínimos candidatos ao papel da app e, sob `SET LOCAL ROLE` com as GUCs do legado, executar 1 override e 1 repair por SQL direto, inspecionando espelho + todas as linhas de `admin_audit` (contagem, ator, reason). Critério binário registrado: grants concedíveis + papel efetivo + comportamento de GUC/guarda conferem => destrava RF-05..RF-09 e fecha a lista da `014`; **se os grants de escrita não puderem ser concedidos ao papel da app no ambiente, a task PARA e reporta bloqueio de ops com a evidência crua — nunca conceder `BYPASSRLS` silenciosamente nem usar superuser no adapter**. Nenhum veredito por palpite | SQL/acl real em staging (saída registrada, sem DSN); lista final de grants da `014` ou relatório de bloqueio de ops |
| **RF-02** | `ADR.md` §11 Q-01; RESEARCH §9 S-W2, §8 P-W3; PRD M7/PRE-02 | **Spike S-W2 executável** (após RF-01): 2 sessões concorrentes executando cancel e repair sobre o mesmo alvo/tenant com trava consultiva transacional (`pg_advisory_xact_lock`), medindo duplicação e ordem de término. Critério binário: exatamente 1 efeito integral + resultado sequencial limpo para o 2º, sem deadlock com o `FOR UPDATE` do override; se a trava não serializar, o desenho de lock volta como achado registrado antes de RF-08/RF-09 nascerem | IT/SQL com 2 sessões em PG real; contagens antes/depois registradas |
| **RF-03** | `ADR.md` §11 Q-01; RESEARCH §9 S-W3, §5 cenário 7; PRD PRE-02 | **Spike S-W3 executável** (após RF-01): protótipo mínimo do caso register (audit+token na mesma TX) com falha forçada no 2º INSERT. Critério binário: rollback apaga os dois (0 linha nas duas tabelas); qualquer escrita parcial refuta o desenho e volta como achado antes de RF-07 | IT com falha forçada em PG real; contagens idênticas ao estado inicial |
| **RF-04** | `ADR.md` §4 linha 1; PRD RF-01..RF-06/NFR-01; RESEARCH §4.1 A | Contrato v1 aditivo: 4 pares request/response `strictObject` sob envelope `version:'v1'` + `data` em `shared-contracts/src/v1/index.ts` (reexport `frontend/src/contract/v1.ts`); miolo legado por escrita (§5.3); **`rejected` = 200 com outcome**; `p_competencia`/`p_contract_version` **fora** (presença ⇒ 400); register `data` `{registered: true}` declarado | spec de contrato: 4 schemas parseiam, campo de dono/`p_actor`/parâmetro fora do v1 ⇒ 400 nomeando, `git diff` de `index.ts` só adições |
| **RF-05** | `ADR.md` §4 linhas 2/5, §8; PRD NFR-02/RF-06; RESEARCH §4.2 A/§4.4 A | Módulo backend `admin-writes` no padrão das fatias 1–2 (`domain/` puro -> `application/` -> `adapters/` -> `public/`; controller fino com guards `@UseGuards(AuthGuard, RolesGuard)` + `@Roles('super_admin')` **sem** `AllowMfaPending`; adapter PG único ponto de SQL, 1 TX por escrita sob `SET LOCAL ROLE`), registrado no `app.module.ts`; erros nomeados de §4 via filtro do módulo; module só exporta `public/`; GUCs/locks de §5.4 mecânicos neste esqueleto | spec de módulo/exports + `check-boundaries`; controller sem regra de negócio; adapter sem superuser (grep) |
| **RF-06** | `ADR.md` §4 linhas 2–4; PRD RF-01/RF-02/M4/M7; RESEARCH §3.1, §5 cenários 1–2 | Override de assinatura com paridade: validação (`btrim` >= 3, plano/status, regras do plano `free`), `FOR UPDATE` na assinatura, matriz com `rejected` (1 trilha explícita, 0 UPDATE), upgrade imediato/downgrade diferido, espelho via GUC `app.tenant_reason`, trilha explícita `subscription_override:<motivo≤200>` com `p_actor`, cancel via status preservado; concorrência de 2 sessões serializada com exatamente 1 efeito integral | IT PG real (2 sessões): estado final + espelho + trilhas por classe (explícita com ator de teste; trigger com ator nulo declarado) conferem com `0060` |
| **RF-07** | `ADR.md` §4 linhas 3/7; PRD RF-03/M4; RESEARCH §3.2, §5 cenário 3 | Register de override de cota: whitelist de 4 recursos, motivo mínimo 10, tenant existe; 1 `admin_audit` `quota_override` + 1 token one-shot ligados por `audit_id` **na mesma TX**; erros com 0 escrita; repetição emite novo par (não-idempotência declarada); **endpoint incluído apesar de 0 consumidor em página — prova por contrato e banco** | IT PG real: feliz = 1+1 ligados; inválidos = 0 linhas nas duas tabelas; repetido = 2º par (divergência declarada, não defeito) |
| **RF-08** | `ADR.md` §4 linhas 2–4; PRD RF-04/M4/M7; RESEARCH §3.3, §5 cenário 4 | Cancel de convite no corpo vigente de `0081`: alvo vinculado (owner ou membership) ⇒ 409 `invite-not-pending` com 0 escrita e vínculo intacto; sem pedido/já cancelado ⇒ `false` com 0 escrita; pendente válido ⇒ `true` + 1 trilha `tenant_onboard_invite_cancelled` com `p_actor`; sob advisory lock, 2 concorrentes ⇒ 1 `true` + 1 `false` | IT PG real (2 sessões): contagens e vínculo conferidos; booleano/`false` preservados literais |
| **RF-09** | `ADR.md` §4 linhas 2–4; PRD RF-05/M4/M7; RESEARCH §3.4, §5 cenário 5 | Repair de onboarding: diagnóstico `missing` na ordem fixa, pré-validações com 0 escrita e rótulos vigentes (role-drift, `canceled`, `past_due`, acceptance sem versão), INSERTs só das peças faltantes na ordem com 1 trilha `tenant_onboard_repaired:<peca>` por peça, GUCs replicadas, 2ª chamada sem efeito; sob advisory lock por tenant, concorrente serializa sem duplicar peça nem vazar erro cru | IT PG real (2 sessões): peças/trilhas conferem com `0079`; pré-validações com contagens inalteradas |
| **RF-10** | `ADR.md` §4 linhas 4–5; PRD M5/M6/NFR-03, PRE-06; RESEARCH §4.3 A/§4.4 A | Autorização e erros nas 4 rotas: matriz 2 donos; erros nomeados de §4/§5.3 (401/403/404/409/400/500 residual) sem PII; `rejected` nunca vira erro HTTP; `first-access-*` sem equivalente; negação com 0 escrita | spec 2 donos: A `super_admin`+MFA ⇒ 200 nas 4; B sem papel ⇒ 403 `operator-not-admin`; MFA pendente ⇒ 403 `operator-mfa-required`; sem Bearer ⇒ 401; tudo nomeado, contagens idênticas nas negações |
| **RF-11** | `ADR.md` §4 linha 1; PRD RF-06/PRE-04; RESEARCH §4.1 A, §3.6 | Frontend: `writeInternalRpc` roteia os 4 nomes ao client HTTP v1 (`internal-writes.http.ts`, desempacotando `data`, rejeitando campo fora da lista antes da rede), preservando assinatura pública, tipos e páginas (`rejected` sem fechar modal, booleano do cancel, estado do repair); **0 `supabase.rpc` nas 4 escritas e allowlist legada `INTERNAL_WRITE_RPCS` vazia após o cutover** — substituta nomeada = mapa HTTP nome->rota + spec guarda `internal-writes-http.spec.ts` (motivo de `internal-client.ts` em `debt-files.json` atualizado e guarda G-02 verde com a substituta); `lib/supabase*` intocado | `grep -rn "\.rpc(" frontend/src/internal/` ⇒ 0 nas escritas; spec da fachada (4 nomes via HTTP, rejected/boolean/string preservados); `npm run check:internal` verde; `git diff` sem páginas/`lib/supabase*` |
| **RF-12** | `ADR.md` §5/§7; PRD RF-06/M8, checklist §12; RESEARCH §5 cenário 8 | Smoke em browser real (staging local): override aplicado e rejeitado, cancel de convite e repair com efeito visível + reload; register só por contrato/banco (declarado); **0 401 em página limpa; console 0 ERROR/WARN; 375/1280**; segundo operador sem papel negado com 0 escrita (tentativa registrada + contagens); QA reexecuta após integração; **D-06 golden BLOQUEADO**; **E2 aberto** | registro de smoke com Network/Console + contagens da negação; checklist do PRD §12 marcado só com execução |
| **NFR-01** | `ADR.md` §4/§8; PRD NFR-02/M10 | Fronteira de domínio: `domain/` sem import de Nest/Drizzle/`pg`/SQL/tipo Supabase; `admin-writes` expõe só `public/`; port só para o repositório PG externo; teste de fronteira verde | `grep` no `domain/` ⇒ 0; spec de fronteira + `check-boundaries` verdes |
| **NFR-02** | `ADR.md` §4/§13; PRD NFR-03/M6 | Segurança sem PII e sem contorno: nenhum documento, e-mail, token, `sub`, motivo livre ou id PSP em log/erro/comentário; 0 claim forjada; 0 `BYPASSRLS` concedido; 0 superuser no adapter; `strictObject` rejeita proibido antes de qualquer escrita; falha fechada | varredura de mensagens/logs + spec 2 donos (RF-10) + grep de `set_config`/claims no módulo + revisão de diff da `014` |
| **NFR-03** | `ADR.md` §5/§7; PRD NFR-05, PRE-08/PRE-10 | Afirmação limitada: **golden D-06 BLOQUEADO** sem baseline; E2 = staging local com contas descartáveis; **topologia e grants de escrita pendentes de ops declarados** (substrato do S-W1); **0 afirmação de isolamento em produção** em SPEC, handoff, código ou comentário | redação revisada; rótulo BLOQUEADO no artefato de golden; `git diff` sem config/policy de produção |
| **NFR-04** | `ADR.md` §7; PRD NFR-04/M9 | Qualidade e rastreabilidade: backend `test:run`/`test:gate`/`typecheck`/`build` 0; raiz `test:run`/`typecheck`/`check:internal` 0; `check-adr` 37/37; `runPrdChecks` `ok=true` (PRD-01/ADR-01/ADR-02 PASS); spec-gate 9/9; tasks-gate 9/9; AF-10 com comentário por gate quando executado | comandos de §8.3/§9 executados pelos agentes responsáveis; handoff com saídas cruas |

### 8.2 BDD por requisito (sucesso / falha / borda)

| Req. | Sucesso | Falha | Borda |
|---|---|---|---|
| RF-01 | Grants mínimos concedíveis ao papel + espelho/trilhas fiéis sob `SET LOCAL ROLE` ⇒ lista da `014` registrada | Grants não concedíveis no ambiente ⇒ **bloqueio de ops registrado e fatia parada**, sem `BYPASSRLS`/superuser | Trigger grava ator nulo (esperado, DV-04) — não é falha do spike; divergência de contagem/reason, sim |
| RF-02 | 2 concorrentes no mesmo alvo ⇒ 1 efeito integral + 1 resultado sequencial limpo | Duplicação, deadlock ou erro cru vazado ⇒ achado registrado antes de RF-08/RF-09 | Cancel e repair usam chaves distintas; override concorrente não deadlocka com advisory locks |
| RF-03 | Falha no 2º INSERT ⇒ rollback apaga audit+token (0 linhas) | Qualquer escrita parcial ⇒ desenho refutado, volta como achado | Caminho feliz do protótipo ⇒ 1 par ligado por `audit_id` |
| RF-04 | 4 schemas parseiam sob envelope v1; `rejected` tipado como `data` | Campo de dono/`p_actor`/`p_competencia` aceito ou schema existente editado | Register `data {registered:true}` é forma nova declarada (legado `void`) |
| RF-05 | Módulo registrado, só `public/`, TX sob `SET LOCAL ROLE` | Import lateral, `@Global()`, SQL no domínio/controller ou escrita como superuser | Sem `@AllowMfaPending` em nenhuma das 4 rotas |
| RF-06 | `applied` com estado/espelho/trilha fiéis; upgrade e downgrade diferido corretos | Divergência de matriz/preço/espelho vs `0060`; `rejected` virando erro HTTP | `rejected` ⇒ 0 UPDATE + exatamente 1 trilha explícita; 2 concorrentes ⇒ 1 efeito integral |
| RF-07 | 1 audit + 1 token ligados na mesma TX | Recurso/motivo inválido ou erro no meio ⇒ escrita parcial | Repetição ⇒ 2º par (não-idempotência declarada, não defeito) |
| RF-08 | Pendente sem vínculo ⇒ `true` + 1 trilha | Vinculado ⇒ 409 com vínculo intacto; concorrência duplicando trilha | Sem pedido/já cancelado ⇒ `false` 200 com 0 escrita (distinto do 409) |
| RF-09 | Drift reparável ⇒ só peças faltantes, ordem fixa, 1 trilha/peça | Pré-validação furada (escreve antes do erro) ou `past_due` virando `active` | Já completo/2ª chamada ⇒ estado atual, 0 escrita; concorrente serializa sem `23505` cru |
| RF-10 | A ⇒ 200 nas 4; B/MFA pendente ⇒ 403 nomeado | 200 para B/MFA pendente; 403 cru; escrita na negação | Sem Bearer ⇒ 401; campo proibido ⇒ 400 sem escrever |
| RF-11 | 4 nomes via HTTP com fachada/tipos/páginas intactos; `rejected` não fecha modal | `supabase.rpc` remanescente; allowlist legada não vazia; export quebrado | 401 ⇒ 1 refresh do client; persistente limpa a sessão, nunca cai p/ rpc |
| RF-12 | Efeitos visíveis, 0 401 em página limpa, console limpo, 375/1280 | 401/console sujo/quebra ou negação do operador B escrevendo | Register sem tela não reprova o smoke (coberto por RF-07, declarado) |
| NFR-01 | Domínio puro; só `public/` exportado | Import de Nest/Drizzle/`pg` no domínio | Port único para repositório externo |
| NFR-02 | Erros/logs só com rótulo nomeado | Motivo livre/`sub`/token em mensagem; claim forjada; `BYPASSRLS` | 404 sem ecoar id; `rejected` não carrega PSP além do `invoice_id` legado |
| NFR-03 | Handoff rotula E1, D-06 BLOQUEADO, E2/grants pendentes | Frase de isolamento em produção ou golden afirmado | Fixture descartável com limpeza ao final |
| NFR-04 | Suites e checks verdes após execução real | Resultado reivindicado sem execução ou gate FAIL omitido | ADR-01 destravado por esta SPEC+TASKS (fontes do RESEARCH já ≥2, §13.3) |

### 8.3 Aceite executável (comando + saída esperada)

> **Nenhum comando de RF/NFR foi executado neste batch.** Os comandos reproduzem PRD §9 e ADR §7 como **critérios de aceite da fatia**. Arquivos ainda inexistentes são alvos planejados, não fatos.

| Req. | Comando | Saída esperada (após execução pelos agentes responsáveis) |
|---|---|---|
| RF-01 | SQL real em staging/PG descartável: conceder grants candidatos + `BEGIN; SET LOCAL ROLE control_plane_app_role; set_config GUCs do legado;` UPDATE/INSERTs mínimos de 1 override e 1 repair + inspeção de `admin_audit`/espelho + `ROLLBACK;` (sem DSN no repo) | Veredito binário registrado: concedível+fiéis ⇒ destrava `014`/RF-05; não concedível ⇒ relatório de bloqueio de ops, fatia parada, 0 `BYPASSRLS`/superuser |
| RF-02 | IT/SQL com 2 sessões concorrentes (cancel e repair, mesmo alvo/tenant) com `pg_advisory_xact_lock` por chave + contagens antes/depois | Exatamente 1 efeito integral; 2º resultado sequencial limpo; 0 duplicação/erro cru |
| RF-03 | IT com falha forçada no 2º INSERT da TX audit+token do register + contagens nas duas tabelas | Rollback total: contagens idênticas ao estado inicial |
| RF-04 | `grep -n "adminSubscriptionOverride\|adminQuotaOverride\|version: z.literal('v1')" backend/libs/shared-contracts/src/v1/index.ts` + spec de contrato | 4 pares aditivos `strictObject`; proibidos ⇒ 400 nomeando; `git diff` de `index.ts` só adições |
| RF-05 | `sed -n` do `admin-writes.module.ts` + spec de exports + `node backend/scripts/check-boundaries.mjs` + grep de superuser/`AllowMfaPending` no módulo | Módulo registrado; só `public/`; 0 `@Global()`/`AllowMfaPending`; adapter sob `SET LOCAL ROLE` |
| RF-06 | IT PG real override: upgrade, downgrade diferido, cancel via status, `rejected` pela matriz, 2 concorrentes (estado + espelho + trilhas por classe) | Fiéis a `0060`; `rejected` ⇒ 0 UPDATE + 1 trilha explícita; concorrente ⇒ 1 efeito integral |
| RF-07 | IT PG real register: feliz, recurso inválido, motivo curto, tenant inexistente, repetição | Feliz ⇒ 1+1 ligados; erros ⇒ 0 linhas; repetido ⇒ 2º par declarado |
| RF-08 | IT PG real cancel (2 sessões): pendente, repetido, vinculado, sem pedido, concorrentes | 1 `true`+1 trilha sob concorrência; vinculado ⇒ 409 0 escrita; sem pedido ⇒ `false` 0 escrita |
| RF-09 | IT PG real repair: drift completo/parcial, já completo, pré-validações nomeadas, 2 concorrentes | Peças/trilhas fiéis a `0079`; pré-validação ⇒ contagens inalteradas; concorrente serializa sem erro cru |
| RF-10 | Spec 2 donos nas 4 rotas (A `super_admin`+MFA, B sem papel, MFA pendente, sem Bearer) + contagens | 200 / 403 `operator-not-admin` / 403 `operator-mfa-required` / 401, nomeados, 0 escrita nas negações |
| RF-11 | `grep -rn "\.rpc(" frontend/src/internal/` + spec da fachada + `npm run check:internal` | 0 `.rpc(` nas 4 escritas; allowlist legada vazia; exports/tipos/páginas intactos; G-02 verde com substituta nomeada |
| RF-12 | `bash scripts/start-dev.sh` + migrate/grants de staging + browser real nas telas de tenants/detalhe (§9) em 375/1280 + tentativa do operador B | Efeitos visíveis; 0 401 em página limpa; console 0 ERROR/WARN; B negado com 0 escrita; checklist PRD §12 marcado com execução |
| NFR-01 | `grep -rn "@nestjs\|drizzle\|from 'pg'\|SQL" backend/apps/control-plane/src/admin-writes/domain/` + spec de fronteira | 0 imports proibidos no domínio; teste de fronteira verde |
| NFR-02 | `grep -rni "set_config.*jwt\|request.jwt.claims\|BYPASSRLS" backend/apps/control-plane/src/admin-writes/ backend/migrations/014*.sql` revisado + spec de erros | 0 claim forjada/`BYPASSRLS`; erros só com rótulo nomeado; sem PII |
| NFR-03 | Leitura do handoff + `git diff` em config/policy de produção | D-06 BLOQUEADO, E2 aberto e grants/topologia pendentes rotulados; 0 afirmação de isolamento em produção |
| NFR-04 | `node .agents/skills/adr-authoring/scripts/check-adr.mjs <ADR.md>` + `runPrdChecks` canônico + backend test:run/test:gate/typecheck/build + raiz test:run/typecheck/check:internal | 37/37; `ok=true` PRD-01/ADR-01/ADR-02 PASS; suites 0 falhas **após execução** |

### 8.4 Rastreabilidade SPEC → TASKS

| Requisito da SPEC | Task ID em `TASKS.md` | Seção da task |
|---|---|---|
| RF-01 | RF-01 | `### RF-01 — Spike S-W1: grants de escrita sob SET LOCAL ROLE e fallback de ops` |
| RF-02 | RF-02 | `### RF-02 — Spike S-W2: advisory locks serializando cancel/repair concorrentes` |
| RF-03 | RF-03 | `### RF-03 — Spike S-W3: atomicidade audit↔token do register sob falha forçada` |
| RF-04 | RF-04 | `### RF-04 — Contrato v1 aditivo: 4 schemas strictObject (D-02, params fora)` |
| RF-05 | RF-05 | `### RF-05 — Módulo admin-writes: esqueleto transacional, guards e migration 014 (D-03/D-05)` |
| RF-06 | RF-06 | `### RF-06 — Override de assinatura: matriz, FOR UPDATE, trilha e concorrência` |
| RF-07 | RF-07 | `### RF-07 — Register de override: audit+token atômicos (sem tela)` |
| RF-08 | RF-08 | `### RF-08 — Cancel de convite (0081): advisory lock, 409 vs false` |
| RF-09 | RF-09 | `### RF-09 — Repair de onboarding: ordem de peças, pré-validações e lock por tenant` |
| RF-10 | RF-10 | `### RF-10 — Autorização 2 donos e mapa de erros nomeados (D-04/D-05)` |
| RF-11 | RF-11 | `### RF-11 — Frontend: writeInternalRpc via HTTP v1, allowlist legada vazia, G-02` |
| RF-12 | RF-12 | `### RF-12 — Smoke: override/rejected, cancel, repair visíveis; B negado; 375/1280` |
| NFR-01 | NFR-01 | `### NFR-01 — Fronteira de domínio e teste de fronteira` |
| NFR-02 | NFR-02 | `### NFR-02 — Segurança: erros sem PII, sem claims, sem BYPASSRLS/superuser` |
| NFR-03 | NFR-03 | `### NFR-03 — Afirmação limitada: D-06 BLOQUEADO, E2 e grants de ops abertos` |
| NFR-04 | NFR-04 | `### NFR-04 — Gates, evidência e rastreabilidade` |

> **1:1 estrito**: 16 requisitos (`RF-01..RF-12` + `NFR-01..NFR-04`) ↔ 16 IDs na tabela de sprint ↔ 16 seções `### <ID> — <título>` no `TASKS.md`. RF-01..RF-03 (spikes) são pré-condições executáveis de RF-05..RF-09; RF-01 com bloqueio de ops interrompe a fatia. Mapeamento ao PRD: RF-06→PRD RF-01/RF-02; RF-07→RF-03; RF-08→RF-04; RF-09→RF-05; RF-11→RF-06; RF-10→PRD M5/M6; RF-04→NFR-01 do PRD; RF-05/NFR-01→NFR-02 do PRD.

---

## 9. Test Strategy

| Camada | O que cobre | Comando canônico | Gate |
|---|---|---|---|
| Spike S-W1 | grants concedíveis ao papel, papel efetivo sob `SET LOCAL ROLE`, GUCs/guarda, espelho + trilhas de 1 override/1 repair; fallback de ops | SQL real em staging descartável registrado no artefato da task (sem DSN) | RF-01 |
| Spike S-W2 | advisory locks serializando cancel/repair concorrentes (2 sessões) | IT/SQL com 2 sessões em PG real | RF-02 |
| Spike S-W3 | atomicidade audit↔token do register sob falha forçada | IT com falha forçada em PG real | RF-03 |
| Contrato v1 | 4 schemas, `strictObject`, proibidos ⇒ 400, `rejected` como `data` | `npm run test:run -- libs/shared-contracts/src/v1/__tests__/admin-writes-contract.spec.ts` | RF-04 |
| Módulo HTTP | rotas POST, guards, filtro de erros nomeados, fachada `public/`, TX sob `SET LOCAL ROLE` | `npm run test:run -- apps/control-plane/test/admin-writes-http.spec.ts` | RF-05, RF-10 |
| Migration/grants | `014` só grants mínimos, idempotente; `001..013`/`supabase/migrations/**` byte-a-byte; 0 `BYPASSRLS` | `npm run test:run -- apps/control-plane/test/admin-writes-grants.spec.ts` | RF-05, NFR-02 |
| Override | `applied`/`rejected`, matriz, downgrade diferido, espelho, trilha por classe, concorrência 2 sessões | `npm run test:run -- apps/control-plane/test/admin-writes-override.spec.ts` (IT, PG real) | RF-06 |
| Register | audit+token mesma TX, whitelist/motivo, não-idempotência declarada | `npm run test:run -- apps/control-plane/test/admin-writes-register.spec.ts` | RF-07 |
| Cancel | `0081`: vinculado 409, sem pendência `false`, concorrentes serializados | `npm run test:run -- apps/control-plane/test/admin-writes-cancel.spec.ts` | RF-08 |
| Repair | ordem de peças, pré-validações 0 escrita, GUCs, concorrentes sem erro cru | `npm run test:run -- apps/control-plane/test/admin-writes-repair.spec.ts` | RF-09 |
| Autorização | matriz 2 donos + MFA pendente + sem Bearer nas 4 rotas, 0 escrita nas negações | `npm run test:run -- apps/control-plane/test/admin-writes-authz.spec.ts` | RF-10, NFR-02 |
| Fronteira | domínio puro, só `public/`, 0 `@Global()` | `npm run test:run -- apps/control-plane/test/admin-writes-boundary.spec.ts` + `node backend/scripts/check-boundaries.mjs` | NFR-01 |
| Frontend | fachada HTTP, 0 `supabase.rpc` nas 4, allowlist legada vazia, G-02, tipos/páginas intactos | `npm run test:run -- frontend/src/internal/data/__tests__/internal-writes-http.spec.ts` + `npm run check:internal` | RF-11 |
| Smoke browser | override aplicado/rejeitado, cancel, repair visíveis; B negado 0 escrita; 0 401, console limpo, 375/1280; QA reexecutado | `bash scripts/start-dev.sh` + migrate/grants + browser real | RF-12, NFR-04 |
| Golden | **BLOQUEADO** — a matriz IT por escrita cobre a comparação de estado+trilha contra os corpos vigentes; baseline formal inexistente | fixture de staging (RF-06..RF-09) | NFR-03 |
| Gates de código | suíte, gate, typecheck, build, `check:internal` | backend `npm run test:run`/`test:gate`/`typecheck`/`build`; raiz `npm run test:run`/`typecheck`/`check:internal` | NFR-04 |
| Estrutural PRD/ADR | 37/37, `ok=true`, 9/9 | comandos de NFR-04 em §8.3 | NFR-04 (não é RF) |

**Ordem obrigatória por ticket**: escrever o teste (falhando ou congelando o comportamento atual) → só então tocar em implementação, migration ou contrato. Concorrência, trilha e rollback só se provam com PG real e 2 sessões/donos — pool fake não reproduz lock nem escrita parcial (precedente `admin-reads-db.spec.ts:12-21`). Nenhum resultado é reivindicado como PASS neste batch.

---

## 10. Fora desta especificação

Fatura manual (`p_competencia`) e aceite versionado (`p_contract_version`); Edge Functions `verify-operator`, `mfa-recovery-codes`, `admin-invite-user` (esta segue consumindo o SQL legado pela borda própria); recuperação de MFA/senha (`mfa-recovery-supabase.ts` intocado); remoção de `supabase/`, `frontend/src/lib/supabase*` ou `@supabase/supabase-js` antes de 0 referências; criação de convite e qualquer RPC fora das 4 nomeadas; tenant/quota/billing/PSP/asaas como domínio, webhooks e provisionamento; edição de `supabase/migrations/**` e `backend/migrations/001..013`; funções SQL novas em `control_plane` (alternativa D descartada); claims forjadas, `BYPASSRLS` e escrita como superuser como "solução" de grants; redesenho das páginas internal e qualquer feedback novo para o `false` do cancel; `first-access-password-change-required` como conceito novo; código, config, estado, Jira, branch real, commit, PR ou merge; RLS/grant/config de produção e qualquer afirmação de isolamento antes de E2; D-06 golden formal, D-07 release e demais fatias do ciclo. Divergências do RESEARCH são **declaradas**, não corrigidas por edição de artefato alheio.

---

## 11. Delta Specs

**N/A — com motivo**: nenhum documento vivo (`.agents/rules/**`, `AGENTS.md`, `opencode.json`, `harness.config.json`) é alterado. A decisão está em `ADR.md`; este batch escreve `SPEC.md`/`TASKS.md` no diretório do ADR. Inventário de dívida (`frontend/docs/debt-files.json`) e guarda G-02 (`scripts/check-internal.mjs`) são arquivos de implementação do frontend, atualizados na task RF-11 com substituta nomeada — não são docs vivos de governança.

| Documento | ADDED | MODIFIED | REMOVED |
|---|---|---|---|
| `AGENTS.md` | 0 | 0 | 0 |
| `.agents/rules/**` | 0 | 0 | 0 |

---

## 12. spec-gate — relatório item a item

| # | Item (`asserts/spec-gate.md`) | Veredito | Justificativa |
|---|---|---|---|
| 1.1 | ADRs | ✅ | §1 registra ADR-001 desta fatia (7 linhas), ADR-001 reads-borda como dependência direta, ADR-001 auth-borda, RESEARCH como insumo não aprovador e decisões HITL D-02..D-05; fontes `ADR.md` §4/§8 e `RESEARCH.md` §0/§4. |
| 1.2 | DDD Modular | ✅ | §2/§3/§5 separam `public` (contrato v1 + `public/` do módulo), `api` (controller com guards), `impl` (domain/application/adapters) e legado congelado; fronteira em NFR-01. |
| 1.3 | Segurança/IAM | ✅ | §3/§4: `AuthGuard`+`RolesGuard('super_admin')` sem MFA-pending, dono de `Principal.sub`, `p_actor` do token, `SET LOCAL ROLE` obrigatório, 0 claim forjada/`BYPASSRLS`/superuser, erros nomeados sem PII, E2 aberto, D-06 BLOQUEADO. `@HasPermission` não existe no stack; equivalente rastreado em RF-10/NFR-02. |
| 2.1 | ERD | ✅ | §5.1 com módulo, adapter transacional, legado `public`/`private`, espelho/trigger e trilhas; §5.2 detalha a `014` e §5.4 a atomicidade por escrita. |
| 2.2 | Event Registry | N/A — sem evento/fila/outbox/Edge nesta fatia | Motivo em §6; integração é HTTP síncrona e Edge/recuperação seguem no caminho existente; não entra no denominador. |
| 2.3 | Migrations (Java) | N/A — destino TypeScript/Nest + SQL versionado | Grants em `backend/migrations/014_control_plane_admin_writes.sql` (planejada, condicionada a RF-01), sem Flyway/Liquibase e sem migration escrita neste batch (§5.2/§10). |
| 3.1 | Invariantes de entidade | ✅ | §7.1 tabela com invariantes de módulo, contrato, atomicidade, concorrência, trilha (explícita e de trigger), idempotência, autorização, papel da app e segurança, cada um com verificação executável. |
| 3.2 | Invariantes de workflow | ✅ | §7.2 define spikes-primeiro com fallback de ops, TDD, HITL, interface congelada, fail-closed, rollback aditivo e divergências declaradas. |
| 3.3 | Test Strategy | ✅ | §9 com camadas e comandos, §8.3 com comando + saída por requisito, smoke na tela e varreduras; ordem TDD; nenhum resultado reivindicado. |
| 4.1 | Single File | ✅ | Especificação coesa em único `SPEC.md`; `TASKS.md` é artefato separado por contrato do compilador. |
| 4.2 | Domínio claro | ✅ | §2 identifica as escritas admin do operador no control-plane e as telas `/internal`, com Edge/recuperação/fatura manual como contexto fora. |

**Cálculo**: aplicáveis = 11 − 2 N/A = **9**; atendidos = **9**; `score = 9/9 × 100 = 100%`. Gaps: **nenhum** (0 🔴/🟠/🟡/🟢). Os 2 N/A têm motivo escrito no próprio item. Check estrutural `runPrdChecks` é relatado no handoff e **não** substitui prova de requisito.

---

## 13. Fontes, premissas e inferências

### 13.1 Fontes locais verificadas (2026-12-13)

| # | Fonte local | Afirmação usada |
|---|---|---|
| L1 | `ADR.md` desta fatia (§1–§15) | Decisão D-02..D-05 + linhas 5–7, drivers, opções, confirmação executável, desvios DV-01..DV-05, perguntas Q-01..Q-09. |
| L2 | `PRD.md:76-102,110-122,128-140,169-183,243-252,261-264,310-316` | Métricas M1..M10, premissas PRE-01..PRE-10, RF/NFR, fora de escopo, comandos, segurança, decisões e §16. |
| L3 | `RESEARCH.md` §0–§13 (390 linhas) | Parecer, inventário das 4 com corpo vigente (§3), produtores de trilha (§3.5), pareceres D-02..D-05 (§4), prova (§5), D-06 bloqueado (§6), riscos R-W1..R-W10 (§7), premissas P-W1..P-W5 (§8), spikes S-W1..S-W3 (§9). |
| L4 | `backend/apps/control-plane/src/admin-reads/**` (module, controller, repository, domain) | Molde a copiar: módulo registrado em `app.module.ts:15-16`, guards por rota sem MFA-pending (`admin-reads.controller.ts:110-119`), filtros nomeados (`:71-99`), adapter sob `SET LOCAL ROLE` (`admin-reads.repository.ts:106`). |
| L5 | `backend/apps/control-plane/src/auth/**`; `database/control-plane-app-role.ts:10-31` (`BEGIN`/`SET LOCAL ROLE`/`COMMIT` em `:17-23`); `operator-auth/**` | Guards/`Principal` existentes; TX com papel trocado por transação. |
| L6 | `backend/libs/shared-contracts/src/v1/index.ts` (envelopes das leituras em `:1138-1153`); `frontend/src/contract/v1.ts` | `strictObject` + envelope; 0 schema de escrita admin hoje — acréscimos apendados. |
| L7 | `backend/migrations/` (`001..013`, última `013_control_plane_admin_reads.sql`); `supabase/migrations/0060:251-494,441`, `0033:333-374`, `0081:44-101`, `0079:151-346,273-274` | `014` livre; corpos vigentes, `FOR UPDATE` e GUCs legadas. |
| L8 | `frontend/src/internal/data/internal-client.ts:77-82,110-117,158-177,185-212`; `internal-reads.http.ts`; `internal-types.ts:135-139`; páginas `internal-tenants-page.tsx:111`, `internal-tenant-detail-page.tsx:362,390,406` | Allowlist viva das 4, fachada a preservar, molde HTTP das leituras, consumidores e o booleano ignorado do cancel. |
| L9 | `scripts/check-internal.mjs` (G-02); `frontend/docs/debt-files.json:225` | `internal-client.ts` pinado só pelas 4 escritas; substituta nomeada atualizada em RF-11. |
| L10 | `backend/apps/control-plane/test/admin-reads-db.spec.ts:12-21` | Precedente IT com PG real + fixture de grants local idempotente (só leitura+trilha hoje). |
| L11 | `.spec/prd/control-plane-admin-reads-nest/ADRs/ADR-001-reads-borda/{SPEC,TASKS}.md` | Formato de gates auditados, rastreabilidade 1:1, BDD/TDD/DoD. |
| L12 | Jira `AF-10` (Development Ready) | Estado citado, sem escrita neste batch. |

### 13.2 Premissas abertas, afirmações e inferências

- **P-W1 (DECIDE RF-01)**: a conexão/DSN que servirá as escritas em staging enxerga o catálogo Supabase (`public`/`private`) com grants de escrita concedíveis ao papel da app. Não validada; se falsa, **bloqueio de ops e fatia parada** — nunca `BYPASSRLS` silencioso nem superuser no adapter (RESEARCH §8, §9 S-W1).
- **P-W2 (dentro de RF-01)**: sob `SET LOCAL ROLE`, triggers e a guarda `tenants_write_guard` (`0028:63-95`) se comportam por GUC (não por `current_user` DBA), e `auth.uid()` devolve nulo sem vazar ator. Inferência a partir dos corpos; RF-01 a testa com SQL real.
- **P-W3 (DECIDE RF-02)**: `pg_advisory_xact_lock` por tenant/alvo serializa cancel/repair concorrentes sem deadlock com o `FOR UPDATE` do override. Desenho proposto, não fato.
- **P-W4 (dentro de RF-01)**: espelho (`0058`) + trigger de dimensão (`0032`) produzem, a partir do adapter com as GUCs certas, exatamente as mesmas linhas do legado exceto o ator. Confirmável só na fixture.
- **P-W5 (confirmada por grep no RESEARCH)**: nenhuma tela envia `p_competencia`/`p_contract_version` — base factual da exclusão em D-02.
- **PRE-03 (confirmada por grep no RESEARCH)**: `0081` governa o cancel (última redefinição); `0078` é corpo superado e nunca fonte de paridade.
- **Divergência PRD RF-06 × esta SPEC**: o PRD diz "`writeInternalRpc` mantém assinatura e allowlist"; a instrução do ciclo manda a allowlist **legada** (a que roteava p/ `supabase.rpc`) ficar **vazia** após o cutover, com a substituta nomeada sendo o mapa HTTP. Esta SPEC preserva assinatura pública, tipos e estados de tela e esvazia somente a allowlist de roteamento legado (RF-11) — registrado aqui, não corrigido por edição alheia.
- **D-06 (BLOQUEADO)**: golden sem baseline; a matriz IT por escrita (RF-06..RF-09) cobre a comparação de estado+trilha, mas nenhuma paridade formal é afirmada. Dono: qa-engineer + humano.
- **D-07 (ABERTA)**: release e janela; nenhuma data inventada. Dono: humano.
- **E2 (🔴)**: não executado ⇒ nenhuma afirmação de isolamento em produção; prova local rotulada E1 com contas descartáveis. Topologia/grants de escrita pendentes de ops são parte explícita dessa abertura (Q-03 do ADR).
- **Nenhum teste de RF/NFR executado** neste batch; nenhum PASS de requisito é reivindicado. Checks estruturais são medidos no handoff.

### 13.3 Diagnóstico `ADR-01` / fontes do RESEARCH

- **Estado**: `ADR-01` reprova hoje somente por `unit=adr` sem `SPEC.md`/`TASKS.md` neste diretório (medido no batch do ADR). O mínimo de fontes do RESEARCH já está atendido pela §13 daquele artefato (2 URLs oficiais consultadas em 2026-12-13) — nenhuma edição no RESEARCH é necessária nem feita aqui.
- **Resíduo**: com esta SPEC + `TASKS.md`, `runPrdChecks` deve retornar `ok=true` (PRD-01/ADR-01/ADR-02 PASS), condição cobrada em NFR-04/RF-12 do fechamento.

---

## 14. Handoff

Objetivo: SPEC/TASKS do ADR-001 do ciclo `control-plane-admin-writes-nest` (AF-10). Decisões rastreadas: D-02 contrato por escrita sem parâmetros fora da tela e `rejected` como 200; D-03 reserva B transacional (1 TX/escrita, `FOR UPDATE` override, advisory locks cancel/repair, GUCs replicadas, trilha `p_actor`, register não-idempotente declarado, trigger espelho com ator nulo aceito/declarado, funções copiadas descartadas); D-04 paridade literal + mapa nomeado sem PII + `first-access` sem equivalente; D-05 guards `super_admin` sem MFA-pending, tenant como alvo. Estrutura: RF-01 spike S-W1 binário primeiro com fallback de ops (parar sem `BYPASSRLS`/superuser); RF-02 spike S-W2 (locks); RF-03 spike S-W3 (atomicidade register); RF-04 contrato; RF-05 módulo + `014` de grants; RF-06..RF-09 as 4 escritas com PG real; RF-10 matriz 2 donos; RF-11 frontend HTTP com allowlist legada vazia e substituta nomeada; RF-12 smoke; NFR-01..NFR-04 fronteira/segurança/E2/gates. Origem: `PRD.md:110-122,261-264,310-316`, `RESEARCH.md` (§3 inventário, §4 pareceres, §5 prova, §9 spikes), `ADR.md`, brain e Jira `AF-10`. Divergências em §13.2. Paramos em `SPEC.md` + `TASKS.md`; sem código, branch, commit, PR, Jira ou aprovação automática. Próximos: HITL de implementação; engineer executa RF-01..RF-03 e registra os vereditos; backend/frontend implementam com TDD; QA resolve fixture/baseline D-06 e executa o smoke; `ADR.md` segue `proposed` até aprovação técnica humana.
