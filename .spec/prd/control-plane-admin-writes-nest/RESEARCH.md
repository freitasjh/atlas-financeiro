# RESEARCH — `control-plane-admin-writes-nest` (parecer técnico anexo do engineer)

> **prd-id**: `control-plane-admin-writes-nest` · **Jira**: `AF-10` · **Data**: 2026-12-13 · **Dono do artefato**: engineer
> **Entrada**: `PRD.md` §16 aprovado em 2026-12-13 (`PRD.md:310-316`), D-01/D-08 decididas (`PRD.md:260,267`), D-02..D-05 abertas para parecer (`PRD.md:261-264`), D-06 golden/smoke (`PRD.md:265`).
> **Natureza**: parecer técnico anexo, insumo para ADR. **Não decide, não aprova, não assina PRD/ADR/SPEC/TASKS.** Nenhum código, migration, config, estado, branch, commit, PR ou Jira foi escrito por este artefato. Idioma pt_BR.

---

## 0. Parecer técnico anexo — síntese

| Campo | Parecer |
|---|---|
| **Status** | Emitido em 2026-12-13; md-only; 4 pareceres (D-02..D-05) com recomendação técnica **não decisória**; D-06 (golden) **BLOQUEADO** sem baseline (§6). |
| **Viabilidade** | Viável com condições. O padrão a seguir já existe na fatia 2: módulo com `domain` puro/`application`/`adapters`/`public` (`backend/apps/control-plane/src/admin-reads/admin-reads.module.ts:12-26`), reserva B com SQL parametrizado sob `SET LOCAL ROLE control_plane_app_role` em transação (`admin-reads.repository.ts:29-35,105-107`; `database/control-plane-app-role.ts:10-31`), guards `super_admin` sem MFA-pending (`admin-reads.controller.ts:101-119`) e client HTTP com envelope v1 (`frontend/src/internal/data/internal-reads.http.ts:204-223`). **Condicionada** a: (a) grants de **escrita** do papel da app sobre `public.*`/`private.plan_quota_overrides` — hoje só reservados à fixture local de leitura+INSERT em `admin_audit` (`backend/apps/control-plane/test/admin-reads-db.spec.ts:14-21`); (b) replicar a trilha legada com ator explícito, porque os produtores legados usam `auth.uid()` — nulo sem JWT Supabase — inclusive dentro de triggers (§3.5); (c) serializar as escritas sem lock hoje (cancel, repair) com prova em PG real (§5). |
| **Riscos** | Escrita parcial sem transação única provada; trilha duplicada (adapter + triggers do espelho) ou com ator nulo nas linhas geradas por trigger; corrida override×cancel e repair×repair semântica hoje não serializada no legado para cancel/repair; `admin_register_override` sem consumidor em página (prova só contrato/banco); `p_competencia`/`p_contract_version` fora da tela virando superfície nova por acidente; grants/topologia de escrita pendentes de ops (E2 segue staging local). Detalhes em §7. |
| **Premissas** | 10 premissas do PRD (`PRD.md:91-102`, PRE-01..PRE-10) + 5 novas deste parecer (P-W1..P-W5, §8). Nenhuma promovida a fato. |
| **Fonte** | Código local com `arquivo:linha` (§2.1), 3 notas do brain lidas integralmente (§2.2), saída real do `runPrdChecks` (§10). Nenhuma fonte externa nova é recomendada — o stack (Nest, Zod, `pg`) já está instalado no destino; qualquer recomendação sem fonte local está rotulada **inferência**. |
| **Ponto de HITL** | Humano decide D-02..D-05 **antes do ADR**; D-06 permanece bloqueado até baseline existir. Engineer não inventa DSN, URL, grant de produção, número de paridade nem resultado de teste. |

**Recomendações técnicas em uma linha** (não são decisões):

| Decisão | Recomendação técnica | Alternativa principal |
|---|---|---|
| D-02 | 1 endpoint POST v1 por escrita sob `/admin/writes/*`, envelope `{version:'v1', data}` (`strictObject`), miolo preservando a forma legada (objeto do override, `void`→`data` mínimo tipado do register, booleano do cancel, estado do repair); `p_competencia` **fora** do v1 inicial | Incluir `p_competencia` (fatura manual) e `p_contract_version` (aceite) no v1 já nesta fatia |
| D-03 | Reserva B transacional: 1 transação por escrita no adapter, locks explícitos (`FOR UPDATE` na assinatura; trava por tenant/alvo nas demais), GUCs do legado (`app.tenant_write`/`app.tenant_reason`) replicados, trilha gravada pelo adapter com `p_actor=Principal.sub` | Funções SQL copiadas para `control_plane` com `p_actor` (padrão original da fatia 2, refutado pelo spike S1 para leitura — `backend/migrations/013_control_plane_admin_reads.sql:1-12`) |
| D-04 | Paridade literal de parâmetros/rótulos por RPC (§4.3), com mapa rótulo→HTTP nomeado e sem PII; `rejected` do override continua **sucesso HTTP com outcome**, não erro | Redesenho semântico (tudo vira 400/409 por classe) — quebra as telas atuais |
| D-05 | `AuthGuard`+`RolesGuard('super_admin')` por rota, sem `@AllowMfaPending`; ator = `Principal.sub`; tenant é **alvo** cross-tenant, nunca dono nem checagem de membership | Autorização rechecada dentro do caso de uso |

---

## 1. Limites deste parecer

- Escopo de escrita cumprido: **somente este arquivo**. PRD, ADR-INDEX, ADR, SPEC, TASKS, código, config, migrations, estado e Jira intactos.
- Não reivindico execução de suíte, smoke, typecheck, build, E2 nem consulta a banco. O único comando executado foi o check estrutural em §10 — reportado cru.
- Spikes em §9 estão **propostos e timeboxed, não executados**. Nenhum resultado de spike é afirmado (C3).
- Onde não há fonte, rotulo **inferência**. Em especial: grants de escrita do papel da app em staging/produção e a visibilidade de `public`/`private` na conexão do control-plane são **premissas não validadas** (P-W1, P-W2).
- Nenhum segredo, DSN, URL de banco ou credencial é reproduzido neste documento.
- Divergências de leitura entre PICCO/PRD e o checkout estão em §2.3; nenhuma foi "corrigida" aqui por inferência.

---

## 2. Fontes

### 2.1 Código local (lido nesta sessão, 2026-12-13)

| Tema | Fonte com linha |
|---|---|
| PRD integral (§16 aprovado, D-02..D-08) | `.spec/prd/control-plane-admin-writes-nest/PRD.md:1-316` |
| Precedente fatia 2 (reserva B, pareceres D-02..D-05, spike S1) | `.spec/prd/control-plane-admin-reads-nest/RESEARCH.md:29-35,148-277,324-332`; `backend/migrations/013_control_plane_admin_reads.sql:1-12` |
| Allowlist das 4 escritas | `frontend/src/internal/data/internal-client.ts:77-82` |
| Fachada atual de escrita (gate do operador → sessão Supabase legada → `supabase.rpc`) | `internal-client.ts:110-117` (`InternalLegacySessionError`), `:158-177` (`callRpc`, `hasSupabaseSession` em `:162`, `supabase.rpc` em `:166`), `:202-212` (`writeInternalRpc`) |
| Fachada de leitura já migrada (molde da fiação) | `internal-client.ts:185-200` (`readInternalRpc` → `readInternalHttp`) |
| Consumidores das escritas | `internal-tenants-page.tsx:111` (cancel); `internal-tenant-detail-page.tsx:362-367` (override), `:390` (repair), `:406-411` (cancel de assinatura via override) |
| `admin_register_override` sem consumidor em página | só allowlist (`internal-client.ts:79`), tipo gerado (`frontend/src/types/supabase.ts:621`) e specs da fachada (`internal-client.spec.ts:83`, `internal-client-real-client.spec.ts:68`) — conferido por grep em `frontend/src/internal/**` |
| Tipo de tela do retorno do override | `internal-types.ts:135-139` (`SubscriptionOverrideResult { outcome?, reason? }` — parcial vs jsonb real em `0060:478-484`) |
| Definições vigentes (última `CREATE OR REPLACE` por RPC) | override `0060:251-494`; register `0033:333-383`; cancel `0081:44-110` (substitui `0078:229-282`); repair `0079:151-361` — conferido por grep nesta sessão (1 corpo vigente por RPC; cancel tem 2, vale 0081) |
| Helpers chamados pelas escritas | `private.billing_audit` (`0059:85-103`, ator `auth.uid()`); `public.get_plan_price` (`0030:70-89`) |
| Espelho e guardas que disparam em toda escrita | espelho `tenant_subscriptions_mirror` (`0058:31-76`); guarda `tenants_write_guard` (`0028:63-95`); trilha por dimensão `tenants_admin_audit_fn` (`0032:48-70`, ator `auth.uid()`) |
| Token one-shot e consumo | tabela `private.plan_quota_overrides` (`0033:132-151`); consumo pelo trigger `enforce_plan_quota` (`0033:234-252` no corpo lido; redefinições posteriores consumindo o mesmo token em `0076:163-172`) |
| Gates legados | `is_admin()` = alias de `is_super_admin()` (`0035:65-79`); `is_super_admin()` exige papel `super_admin` + aal2, levanta `mfa-required`/`first-access-password-change-required` (`0037:65-99`) |
| Padrão fatia 2 (módulo/adapter/guard) | `admin-reads.module.ts:12-26`; `admin-reads/adapters/pg/admin-reads.repository.ts:29-35,105-115`; `admin-reads/adapters/http/admin-reads.controller.ts:71-119`; `admin-reads/domain/errors.ts:5-34`; `admin-reads/domain/ports.ts:14-21` (ator = `Principal.sub`, nunca payload) |
| Autorização fatia 1 | `auth/auth.guard.ts:44-52` (`assertSession(..., {requireMfa: !allowMfaPending})`); `auth/session-store.ts:17,44-66` (`MFA_REQUIRED_ROLES=['super_admin']`, MFA provado na sessão); `auth/roles.guard.ts:15-29` |
| Papel da app e grants atuais | `backend/migrations/012_control_plane_auth.sql:14-24,157-164` (só schema `control_plane`; `public`/`private` fora); fixture local da fatia 2 concede leitura + INSERT em `admin_audit` só no staging local (`admin-reads-db.spec.ts:14-21`) |
| Contrato v1 | `backend/libs/shared-contracts/src/v1/index.ts:1138-1153` (envelopes das 13 leituras, molde aditivo); nenhum schema de escrita admin existe |
| Client HTTP das leituras (molde da fiação) | `frontend/src/internal/data/internal-reads.http.ts:1-15,50-58,211-223` (rejeita campo fora da lista antes da rede, nomeando o campo) |

### 2.2 Brain (busca + leitura integral, 2026-12-13)

| Decisão/tema | Fonte |
|---|---|
| Ciclo fatia 3: escopo, aceite, reserva B herdada, idempotência/concorrência/trilha provadas por teste | `regras/projetos/atlas-financeiro/control-plane-admin-writes-ciclo` |
| Decisões da fatia 2 (D-02..D-05 dela) e reserva TS no adapter | `regras/projetos/atlas-financeiro/control-plane-admin-reads-decisoes` |
| Guarda de membership do cancel (0081) e runbooks do repair (0079) | `regras/projetos/atlas-financeiro/security/tenant-onboarding-delete-member-guard` |

### 2.3 Divergências e observações de leitura (não silenciosas)

1. **PRD §1 vs §16**: o cabeçalho diz "§16: pending" (`PRD.md:5`) e "Status: proposto" (`PRD.md:10`), mas `PRD.md:310-316` registra aprovação HITL em 2026-12-13. Vale o §16 (mesma divergência já corrigida na fatia 2). Não corrigi — fora do escopo de escrita.
2. **Cancel ignora o booleano na tela**: `internal-tenants-page.tsx:111-112` aguarda o retorno mas não o inspeciona — `false` (sem pendência, 0 escrita) mostra o mesmo feedback de sucesso que `true`. Paridade literal preserva esse comportamento; "corrigir" é decisão de produto (HITL em D-02), não ato técnico silencioso.
3. **Tipo de tela do override é parcial**: `SubscriptionOverrideResult` declara só `outcome`/`reason` (`internal-types.ts:136-139`), mas o jsonb real traz também `plan_slug`, `status`, `invoice_id` (`0060:354-360,478-484`) — só usados como outcome pelas duas telas (`internal-tenant-detail-page.tsx:368,412`). O v1 pode/deve declarar o objeto completo proposto em D-02.
4. **Trilha do override tem 2 produtores no legado** (não 1): `private.billing_audit` explícito (`0060:476`) **mais** o trigger `tenants_admin_audit_fn` por dimensão alterada no espelho (`0032:48-70`, via `0058:76`). O PRD cita só o primeiro caminho (`PRD.md:19`). Sob o Nest, o segundo produtor grava ator nulo — ver §3.5 e D-03. Esta é a divergência material deste parecer.
5. **Repair sem lock no legado**: nenhuma das 4 escritas trava a linha do tenant; override trava a **assinatura** (`FOR UPDATE`, `0060:306-309`), as outras 3 não travam nada (§3.3). A concorrência segura é, portanto, **mais forte** que a paridade literal em cancel/repair — proposta em D-03, não fato.

---

## 3. Inventário das 4 RPCs (corpo vigente por RPC)

### 3.1 `admin_override_subscription` — `0060:251-494`

| Aspecto | Vigente |
|---|---|
| Assinatura | `(p_tenant uuid, p_plan text=NULL, p_status text=NULL, p_reason text=NULL, p_competencia date=NULL) RETURNS jsonb` (`0060:251-257`) |
| Validações antes de escrita | gate; `btrim(reason) >= 3` senão `tenant-reason-invalid` (`:298-300`); tenant existe senão `tenant-not-found` (`:302-304`); assinatura existe senão `subscription-not-found` (`:311-313`); plano existe no catálogo senão `tenant-plan-invalid` (`:316-320`); status ∈ `trial/active/past_due/canceled` senão `tenant-status-invalid` (`:322-325`); regras do plano `free` (`:331-343`) |
| Lock | `SELECT ... FOR UPDATE` na assinatura do tenant (`:306-309`) — serializa overrides concorrentes no mesmo tenant |
| Matriz de transição | status-alvo diferente do atual fora de `trial→active/canceled`, `active→past_due`, `past_due→active` ⇒ **return** `{outcome:'rejected', reason:'subscription-transition-invalid', plan_slug:null, status:null, invoice_id:null}` com 1 trilha e **0 UPDATE** (`:345-361`) |
| Semântica de plano | preço via `get_plan_price` (`:363-364`); downgrade com ciclo aberto = diferido em `pending_*` (`:379-382`); upgrade imediato (`:383-396`); destino `free` zera ciclo/aniversário **na mesma instrução** (`:388-392`) |
| Fatura manual | só se `p_competencia` presente: pré-checa duplicata (`:412-417`) e plano `free` (`:419-421`), calcula vencimento, insere `tenant_invoices(kind='manual')` **depois** do UPDATE, com `unique_violation`→`tenant-invoice-duplicate` (`:457-470`) |
| Escritas/efeitos | 1 `UPDATE tenant_subscriptions` (`:444-454`) → dispara espelho em `tenants` (`0058`, com GUC `app.tenant_reason`=motivo humano, `:440-441`) → 0..1 INSERT fatura manual → trilha explícita `subscription_override:<motivo≤200>` via `private.billing_audit` (`:472-476`) + trilhas por dimensão do trigger (`0032`) |
| Retorno | jsonb `{outcome:'applied', reason:null, plan_slug, status, invoice_id}` (`:478-484`) ou o `rejected` acima |
| Gate/trilha legados | `is_super_admin()` senão `not-admin` (`:294-296`) — herda aal2 e first-access de `0037:65-99`. Trilha 1: `billing_audit` com ator `auth.uid()` (`0059:85-103`). Trilha 2: trigger por dimensão com ator `auth.uid()` e `reason`=GUC (`0032:48-70`) |
| Consumidor | `internal-tenant-detail-page.tsx:362-367` (modal de override: `p_plan` vazio→null, sem `p_competencia`) e `:406-411` (cancelamento: `p_status='canceled'`, `p_plan=null`); lê só `outcome` (`:368,412`) |
| Idempotência atual | **Não é idempotente por desenho**: repetir o mesmo pedido após `applied` recai na matriz — ex.: repetir `active→past_due` já aplicado vira `rejected` (transição inválida a partir do novo estado), repetição idêntica de upgrade sem mudança de status reaplica UPDATE/trilha. A proteção real é o lock + a matriz, não uma chave de idempotência |

### 3.2 `admin_register_override` — `0033:333-383`

| Aspecto | Vigente |
|---|---|
| Assinatura | `(p_tenant_id uuid, p_resource_type text, p_reason text) RETURNS void` (`0033:333-338`) |
| Validações antes de escrita | ator `auth.uid()` presente + `is_admin()` senão `not-admin` (`:344,349-351`); recurso ∈ whitelist de 4 (`transactions/accounts/credit_cards/budgets`) senão `override-resource-invalid` (`:353-355`); `btrim(reason) >= 10` senão `override-reason-too-short` (`:357-359`); tenant existe senão `tenant-not-found` (`:361-365`) |
| Escritas/efeitos | 1 INSERT `admin_audit(action='quota_override', from_value=recurso, reason=motivo, actor=auth.uid(), target=tenant)` retornando id (`:367-369`) **+** 1 INSERT token em `private.plan_quota_overrides(tenant_id, resource_type, audit_id)` (`:371-372`). O token é consumido uma única vez pelo trigger `enforce_plan_quota` na próxima criação acima da cota (`0033:234-252`) |
| Retorno | `void` |
| Gate/trilha legados | `is_admin()` (= alias super_admin+aal2, `0035:66-79`/`0037:65-99`). Trilha = a linha `admin_audit` acima; o token **não** é trilha (é credencial efêmera, `0033:142-146`) |
| Consumidor | **nenhum em página** (§2.3/§2.1) — prova é contrato + banco |
| Idempotência atual | **Não idempotente**: cada chamada emite 1 par audit+token novo. Repetir por retry de rede emite 2 tokens liberáveis (cada um libera 1 criação). Concorrência é segura no sentido de não corromper (inserts independentes, mesmo em transação), mas duplicação por retry é comportamento vigente — D-03 trata |

### 3.3 `admin_cancel_invite` — `0081:44-110` (vigente; `0078:229-282` superada)

| Aspecto | Vigente |
|---|---|
| Assinatura | `(p_target uuid) RETURNS boolean` — `p_target` é o **usuário convidado**, não um tenant (`0081:44`) |
| Validações antes de escrita | `is_admin()` senão `not-admin` (`:54-56`); alvo **vinculado** — `owner_user_id` de algum tenant **ou** qualquer linha em `tenant_members` — ⇒ `invite-not-pending` com 0 escrita (`:61-70`) |
| Derivação de pendência | último `tenant_onboard_invite_requested` do alvo em `admin_audit` (action=`other`); sem pedido ⇒ `false`; cancelamento posterior ao último pedido ⇒ `false` (`:75-94`) |
| Escritas/efeitos | sucesso: 1 INSERT `admin_audit(actor=auth.uid(), target=p_target, tenant_id=NULL, action='other', reason='tenant_onboard_invite_cancelled')` ⇒ `true` (`:96-99`). Nenhuma outra tabela; não devolve cota (`:103-104`) |
| Gate/trilha legados | `is_admin()` (super_admin+aal2). Trilha é a própria linha de cancelamento acima |
| Consumidor | `internal-tenants-page.tsx:111` com `{p_target: inviteTarget}`, ignora o booleano (§2.3.2) |
| Idempotência/concorrência atual | sequencial idempotente (2ª chamada ⇒ `false`, 0 escrita). **Concorrente não**: sem lock, duas chamadas simultâneas leem o mesmo "sem cancelamento posterior" e inserem 2 linhas, ambas `true`. Este é um furo de concorrência do legado que a paridade literal herdaria — D-03 propõe fechá-lo |
| Consumidores indiretos fora da fatia | Edge `admin-invite-user.handleDelete` consome a mesma RPC (fora do escopo; continua no SQL legado pela borda própria — PRD §7). A derivação lê linhas escritas por `admin_record_invite` (`0078:220`), também fora da fatia: **as strings de reason são contrato cruzado** e não podem mudar |

### 3.4 `admin_repair_tenant_onboarding` — `0079:151-361`

| Aspecto | Vigente |
|---|---|
| Assinatura | `(p_tenant uuid, p_contract_version text=NULL) RETURNS text` (`0079:151-155`) |
| Diagnóstico | `missing` ⊆ `{membership, acceptance, subscription}` na ordem fixa (espelha `admin_tenant_onboarding_state`, `0079:185-209`); nada faltando ⇒ retorna `'onboarding-complete'` com **0 escrita** (`:211-214`) |
| Pré-validações (0 escrita, ordem fixa) | role-drift ⇒ `tenant-onboarding-membership-role-manual` (`:225-239`); sem assinatura + tenant `canceled` ⇒ `subscription-canceled-readonly` (`:246-248`); sem assinatura + `past_due` ⇒ `tenant-onboarding-subscription-state-manual` (`:257-259`); aceite sem versão ⇒ `tenant-onboarding-acceptance-manual`, versão fora de `^[A-Za-z0-9._-]+$`/1..64 ⇒ `acceptance-version-invalid` (`:262-270`). Gate `is_admin()` senão `not-admin` (`:171-173`); tenant inexistente ⇒ `tenant-not-found` (`:180-182`) |
| Escritas/efeitos | seta GUCs `app.tenant_write='on'` e `app.tenant_reason='onboarding'` (`:273-274`); por peça faltante, na ordem membership→acceptance→subscription: INSERT da peça (membership `owner`; acceptance com `p_contract_version` e `now()`; subscription nasce `active`, `plan_slug=tenants.plan_id`, sem período/trial, `billing_day`=dia SP se plano pago — nunca trial, `:281-327`) **+ 1 linha** `admin_audit(action='other', reason='tenant_onboard_repaired:<peca>', actor=auth.uid())` (`:330-337`). O INSERT da assinatura dispara o espelho (`0058`) — inclusive pode reescrever `tenants.subscription_status` (ex.: `trial→active`), com trilha por dimensão do trigger `0032` |
| Retorno | estado pós-reparo via a RPC de diagnóstico (`:341-344`): `'onboarding-complete'` ou `'tenant-provision-failed'` |
| Consumidor | `internal-tenant-detail-page.tsx:390` com **só** `{p_tenant}` — sem `p_contract_version`, logo tenant sem acceptance falha com `tenant-onboarding-acceptance-manual` pela tela hoje |
| Idempotência/concorrência atual | sequencial idempotente (2ª chamada ⇒ estado atual, 0 escrita). **Concorrente não**: sem lock no tenant, dois reparos simultâneos calculam o mesmo `missing` e o 2º colide em PK/unique (`tenant_members_pkey`, `tenant_subscriptions_tenant_uq` `0055:47`) com erro cru — o pré-check de role-drift cobre o caso serial, não a corrida. D-03 propõe serializar |

### 3.5 Efeito transversal: produtores de trilha que leem `auth.uid()`

Três produtores legados derivam o ator de `auth.uid()` (ausente no token do control-plane):

1. `private.billing_audit` (`0059:85-103`) — trilha explícita do override, inclusive no caminho `rejected`.
2. `tenants_admin_audit_fn` (`0032:48-70`) — trigger AFTER UPDATE em `tenants`: 1 linha `tenant_status_changed` por dimensão (plano/status) alterada pelo **espelho**, com `reason` vindo da GUC `app.tenant_reason`. Dispara em override (mudou plano/status) e em repair (INSERT de assinatura via espelho).
3. As linhas diretas das RPCs register/cancel/repair (`0033:367`, `0081:96`, `0079:330`) — estas o adapter **consegue** replicar com `p_actor` explícito sem dificuldade.

Consequência (inferência forte a partir dos corpos, a confirmar no spike S-W1): se o adapter só replicar as trilhas diretas e deixar os triggers dispararem, o caminho novo produz as linhas de trigger com `actor_id` **nulo**, enquanto o legado as produzia com o uid do operador. Paridade de trilha, portanto, inclui decidir o destino dessas linhas — ver D-03. Replicar claims forjadas para alimentar `auth.uid()` está descartado desde a fatia 2 por segurança (precedente `control-plane-admin-reads-decisoes`) e pelo PRD §7 ("claims forjadas" fora).

Efeito transversal 2 — **guarda de escrita direta**: `tenants_write_guard` (`0028:63-95`) barra INSERT/UPDATE/DELETE em `tenants` salvo GUC `app.tenant_write='on'` ou `current_user` DBA. O espelho seta a GUC por dentro (`0058:57`), e o repair a seta explicitamente (`0079:273`). Um adapter TS que atualize `tenants` diretamente (não deve — quem atualiza `tenants` é o espelho) ou que insira assinatura sem a GUC quebra. O desenho correto é deixar o espelho trabalhar e setar as **mesmas GUCs** que o legado seta, na mesma transação.

### 3.6 Lacunas do control-plane hoje

| Lacuna | Evidência |
|---|---|
| Nenhum módulo/rota de escrita admin existe | `app.module.ts:7-16` importa só `OperatorAuth`, `AdminReads`, Auth, Database, Health, Contracts |
| Papel da app sem grants de escrita em `public`/`private` | `012:157-164` só concede sobre tabelas de `control_plane`; grants atuais sobre `public.*` vivem apenas na fixture local da fatia 2 (`admin-reads-db.spec.ts:14-21`), que concede leitura + INSERT em `admin_audit` — escrita em `tenant_subscriptions`/`tenant_invoices`/`tenant_members`/`contract_acceptances`/`private.plan_quota_overrides` não está concedida em nenhum lugar versionado |
| `SET LOCAL ROLE` sob pool do control-plane | `control-plane-app-role.ts:10-31` — sob esse papel, triggers e RLS do catálogo legado decidem; comportamento sob o papel (quem é `current_user` para a guarda `0028:83`) é premissa P-W2 |
| Sem schema v1 de escrita | `shared-contracts/src/v1/index.ts:1138-1153` tem só os envelopes das 13 leituras |
| Sem conceito de `first-access`/`must_change_password` no operador | legado levanta `first-access-password-change-required` dentro de `is_super_admin()` (`0037:89-91`); `control_plane.operators` não tem a coluna (precedente fatia 2, `control-plane-admin-reads-nest/RESEARCH.md:143`) |
| Topologia em aberto | spike S1 da fatia 2: a conexão do control-plane enxergava só o schema `control_plane` no staging provado, e o IT roda apontado ao catálogo Supabase local (`013:1-12`; `admin-reads-db.spec.ts:14-21`). Qual listener/DSN serve as escritas em staging fecha em E2 — premissa P-W1, **não** afirmo isolamento em produção |

---

## 4. Pareceres D-02..D-05

Critérios por alternativa (C2/C4): custo, acoplamento, testabilidade, segurança, aderência ao stack e reversibilidade. **Recomendação técnica ≠ decisão** — quem decide é o HITL (§11).

### 4.1 D-02 — Contrato v1 por escrita (método, rota, envelope, retorno)

**Alternativa A — 1 endpoint POST por escrita sob `/admin/writes/*` (recomendada).** Um `strictObject` de request e um de resposta por escrita, sob o envelope vigente `{version:'v1', data}`; o client traduz os 4 nomes legados para as 4 rotas e desempacota `data`, mantendo `writeInternalRpc`/`INTERNAL_WRITE_RPCS` estáveis para as páginas (`internal-client.ts:77-82,202-212` — molde idêntico ao das leituras, `internal-reads.http.ts:211-223`).

Forma proposta por escrita (nomes finais são do ADR/HITL):

| Escrita | Rota proposta | Request (sem campo de dono) | `data` preserva |
|---|---|---|---|
| override (incl. cancel de assinatura) | `POST /admin/writes/tenants/:tenantId/subscription-override` | `{plan?, status?, reason}` — `p_competencia` **fora** (ver abaixo); `tenantId` vai no path, não é dono | objeto `{outcome, reason, planSlug, status, invoiceId}` — `rejected` continua `data` com outcome de negócio, **não** erro HTTP |
| register | `POST /admin/writes/tenants/:tenantId/quota-overrides` | `{resourceType, reason}` | legado é `void`: v1 devolve `data` mínimo tipado (`{registered: true}`) — forma nova declarada, sem consumidor para quebrar |
| cancel invite | `POST /admin/writes/invite-cancellations` | `{targetUserId}` no corpo — **não** é sub-rota de tenant: o alvo é o usuário convidado e a trilha tem `tenant_id=NULL` (`0081:96-97`); fingir escopo de tenant aqui seria contrato falso | `boolean` (true/false com 0 escrita no false) |
| repair | `POST /admin/writes/tenants/:tenantId/onboarding-repair` | `{contractVersion?}` — ver abaixo | `string` do estado pós-reparo (`onboarding-complete`/`tenant-provision-failed`) |

Sobre `p_competencia`/`p_contract_version` (PRE-05): nenhuma tela os envia hoje (`internal-tenant-detail-page.tsx:362-367,390`). Incluí-los no v1 **cria superfície nova sem consumidor** (fatura manual via API; aceite versionado no repair) — ganho de completude, custo de superfície e de prova (a fatura manual é o ramo mais arriscado do override, §3.1). Recomendo **excluir os dois do v1 inicial**, registrando-os como extensão aditiva futura possível (o envelope `strictObject` aceita campo novo depois sem quebrar quem já consome). A alternativa B abaixo é exatamente incluí-los.

| Critério | Avaliação |
|---|---|
| Custo | Baixo-médio: 4 pares request/response + 4 rotas finas; é o padrão repetido nas fatias 1–2 (`admin-reads.controller.ts:106-119`) |
| Acoplamento | Baixo: cada tela consome só o seu endpoint; o client HTTP é a única tradução nome-legado→rota |
| Testabilidade | Alta: schema isolado por escrita; teste "campo de dono (`sub`/`user_id`) → 400 nomeando o campo" por endpoint |
| Segurança | `strictObject` rejeita dono no payload por construção; excluir `p_competencia` fecha a emissão de fatura manual sem tela (superfície menor) |
| Aderência | Total: espelha `/admin/reads/*` da fatia 2 e os POSTs da fatia 1 |
| Reversibilidade | **Fácil**: rota/schema novos são aditivos; incluir `p_competencia` depois é campo novo no request, sem renomear nada |

**Alternativa B — incluir `p_competencia` e `p_contract_version` já no v1.** Mesma forma da A, mais os dois campos opcionais fiéis ao SQL.

| Critério | Avaliação |
|---|---|
| Custo | Médio: exige implementar e provar o ramo de fatura manual (duplicidade, vencimento, TOCTOU de `0060:407-470`) e o ramo de aceite do repair sem nenhum consumidor de tela — a prova é só de contrato/banco, como o register |
| Acoplamento | Médio: o contrato passa a expor duas capacidades que nenhuma página usa; quem chamar terá de conhecer a semântica de competência/versão |
| Testabilidade | Mais baixa: fatura manual concorrente e aceite versionado viram casos obrigatórios de IT sem smoke de tela correspondente |
| Segurança | Superfície maior: emissão de fatura manual por API sem UI é capacidade financeira nova de fato, mesmo que já exista no SQL |
| Aderência | Média: paridade com a **assinatura SQL**, não com o **uso real** observado nas telas |
| Reversibilidade | **Difícil** depois de consumidores adotarem: retirar campo usado quebra quem chamou; manter para sempre carrega a prova |

**Alternativa C — despachante único espelhando a RPC** (`POST /admin/writes` com `{name, args}`): descartada nos mesmos termos da alternativa B da fatia 2 (`control-plane-admin-reads-nest/RESEARCH.md:165-174`) — carrega o acoplamento RPC para dentro do v1, enfraquece o `strictObject` por endpoint e mistura as 4 escritas (inclusive a sem tenant) num contrato só.

**Recomendação técnica**: A, com `p_competencia`/`p_contract_version` fora do v1 inicial e o `rejected` do override preservado como `data` (nunca erro HTTP — é o que mantém os dois modais funcionando sem reescrita, `internal-tenant-detail-page.tsx:368-369,412-413`). **HITL**: aprovar rotas/formas, o destino de `p_competencia`/`p_contract_version`, e se o `false` silencioso do cancel (feedback de sucesso na tela) é preservado ou vira feedback distinto (§2.3.2).

### 4.2 D-03 — Atomicidade, idempotência, concorrência e trilha de cada escrita

Estado atual resumido (§3): override já é transacional+serializado no legado (função PL/pgSQL = 1 transação, `FOR UPDATE`); register é atômico por ser 1 função, mas **não idempotente**; cancel e repair são idempotentes **só sequencialmente** (sem lock).

**Alternativa A — reserva B transacional no adapter, com locks explícitos por escrita (recomendada).** Cada escrita roda inteira numa única transação sob `SET LOCAL ROLE` (molde `control-plane-app-role.ts:10-31` + `admin-reads.repository.ts:105-107`), com:

- **override**: `SELECT ... FOR UPDATE` na assinatura (mesmo lock do legado, `0060:306-309`), matriz/unidades de plano replicadas em SQL parametrizado; GUC `app.tenant_reason` = motivo `btrim` (como `0060:441`) para o espelho e o trigger de dimensão receberem o mesmo `reason` de hoje; trilha explícita gravada pelo adapter com `p_actor` (equivalente a `billing_audit` + `subscription_override:<motivo≤200>`). Sem fatura manual nesta fatia (D-02/A) ⇒ sem INSERT em `tenant_invoices`. Erro em qualquer passo ⇒ ROLLBACK total (0 escrita parcial), igual ao legado.
- **register**: INSERT audit + INSERT token na **mesma** transação (`0033:367-372`); falha em qualquer um dos dois apaga os dois. Sem trava nova: emissões concorrentes são inserts independentes, como hoje. Idempotência: **não há** — retry emite novo par (paridade). Dedupe por janela/chave de idempotência seria comportamento novo (HITL, não recomendo nesta fatia por não haver consumidor que justifique).
- **cancel**: trava por alvo antes de derivar a pendência — `pg_catalog.pg_advisory_xact_lock(hash)` sobre `p_target` (inferência de desenho: não há linha única natural para `FOR UPDATE` sobre um usuário que pode não ter vínculo; a trava consultiva transacional é o mecanismo padrão para serializar por chave — confirmar no spike S-W2). Com a trava, a derivação + INSERT viram seção crítica: o 2º concorrente lê o cancelamento do 1º e devolve `false` com 0 escrita. É **mais forte** que o legado (§3.3) e é exatamente a propriedade M7 do PRD.
- **repair**: mesma trava por tenant (chave = `p_tenant`) cobrindo diagnóstico→pré-validações→INSERTs→trilha; o 2º concorrente serializa e encontra `missing` vazio (ou o erro de pré-validação já produzido), sem colisão crua de PK. GUCs `app.tenant_write='on'`/`app.tenant_reason='onboarding'` replicadas (`0079:273-274`).
- **trilha de trigger** (§3.5): as linhas `tenant_status_changed` dos triggers continuam sendo produzidas pelo banco (espelho dispara igual), mas com `actor_id` nulo no caminho novo. Proposta honesta: **aceitar e declarar** — o adapter grava a trilha explícita com ator correto; as linhas de trigger preservam `action/from/to/reason` e divergem só no ator. Alternativa de "suprimir" as de trigger não existe sem tocar migrations legadas (fora do escopo) nem apagar (append-only, `0032`).

| Critério | Avaliação |
|---|---|
| Custo | Médio-alto: reescrever a matriz de transição, a semântica de plano/preço e o diagnóstico do repair em SQL parametrizado (a fatia 2 já pagou o custo análogo de leitura); locks/GUCs são mecânicos |
| Acoplamento | Alinhado à reserva B: SQL mora só no adapter; domínio puro não conhece lock nem GUC. **Depende de P-W1/P-W2** (grants de escrita + comportamento sob o papel) |
| Testabilidade | Alta com PG real: concorrência com 2 sessões prova as travas (§5); rollback em erro prova-se por contagem de linhas antes/depois |
| Segurança | Boa com disciplina: ator só do token (`Principal.sub`) nas trilhas diretas; nenhuma claim forjada; grants mínimos por tabela (só as 4 escritas escrevem) |
| Aderência | Total: é a reserva B ratificada pós-spike S1 (`013:1-12`) e herdada pelo PICCO |
| Reversibilidade | **Média**: trocar o adapter depois é reescrever SQL; voltar ao legado durante a transição é religar o client (as 4 RPCs legadas continuam existindo intactas) |

**Alternativa B — funções SQL copiadas para `control_plane` com `p_actor`.** Era a alternativa A original da fatia 2; o spike S1 a refutou para leitura no staging provado (`013:1-12`) porque a conexão do control-plane não enxergava `public`/`auth`. Para escrita o refutamento vale mais: as cópias precisariam ler/escrever `public.*`/`private.*` e setar GUCs que os triggers leem — a cópia não elimina nenhuma dependência do catálogo legado, só adiciona um 2º corpo para manter em paridade com o 1º (que continua vivo para Edge/recuperação). Custo de manutenção contínuo alto, ganho nulo sobre A. Reversibilidade média. **Não recomendada** — registrada porque D-03 do PRD a nomeia como comparável.

**Alternativa C — chamar a função `public` legada direto do Nest, forjando claims Supabase** (`set_config('request.jwt.claims', …)` para `auth.uid()`/`is_admin()` funcionarem): **descartada**. Foi a alternativa C da fatia 2, descartada por segurança/acoplamento (`control-plane-admin-reads-nest/RESEARCH.md:202-210`): forjar `sub`/`aal` dentro do próprio processo apaga a fronteira que o guard criou e torna o ator da trilha auto-declarado. Para escrita o estrago é maior (a trilha deixaria de provar quem escreveu). Custo baixo para subir, inaceitável para sustentar.

**Recomendação técnica**: A. Pontos que exigem HITL explícito por mudarem o observável vs legado: (i) cancel/repair **concorrentes** deixam de poder duplicar (hoje podem — §3.3/§3.4); (ii) linhas de trilha de trigger com ator nulo no caminho novo (§3.5); (iii) register continua não-idempotente (retry = novo token) — declarar, não maquiar. **Spikes S-W1/S-W2** (§9) decidem P-W1/P-W2 antes do ADR fechar custo.

### 4.3 D-04 — Parâmetros e erros nomeados por RPC

Matriz de paridade proposta = assinaturas §3, com este mapa rótulo→v1 (nomes finais são do ADR/HITL; nenhum corpo carrega PII — sem e-mail, documento, token, `sub`, motivo livre ou id de PSP, PRD M6):

| Caso legado | Origem | Mapa proposto |
|---|---|---|
| sem Bearer / token inválido / sessão revogada | `auth.guard.ts:44-52`; `session-store.ts:49-55` | 401 `operator-unauthenticated` (existente) |
| MFA pendente (`mfa-required` legado) | `0037:94-96`; `session-store.ts:56-65` | 403 `operator-mfa-required` (existente nas leituras) |
| papel ≠ `super_admin` (`not-admin` legado) | `roles.guard.ts:25-27` | 403 `operator-not-admin` (existente) |
| campo extra / dono no payload | `strictObject` (padrão v1) | 400 `admin-write-invalid-request` nomeando o campo (precedente: `admin-read-invalid-request`, `errors.ts:15`) |
| `tenant-reason-invalid` (motivo < 3) | `0060:298-300` | 400 com o mesmo rótulo |
| `tenant-not-found` | `0060:303`, `0033:364`, `0079:181` | 404 `tenant-not-found` (sem ecoar id) |
| `subscription-not-found` | `0060:311-313` | 404 `subscription-not-found` |
| `tenant-plan-invalid`, `tenant-status-invalid` | `0060:319,324,332,338,342,420,425` | 400 com o mesmo rótulo |
| `tenant-invoice-duplicate` | `0060:416,468` | só existe se `p_competencia` entrar (D-02/B); mapa: 409 |
| `override-resource-invalid`, `override-reason-too-short` | `0033:353-359` | 400 com o mesmo rótulo |
| `invite-not-pending` (alvo vinculado) | `0081:69` | 409 `invite-not-pending` — **distinto** do `false` (200, sem pendência): são dois casos legados diferentes e a tela hoje trata os dois como feedback de sucesso/erro genérico; o v1 os nomeia separados e a fiação decide a tela |
| `tenant-onboarding-membership-role-manual` | `0079:237` | 409 com o mesmo rótulo (runbook, não erro do operador) |
| `subscription-canceled-readonly` | `0079:247` | 409 com o mesmo rótulo |
| `tenant-onboarding-subscription-state-manual` | `0079:258` | 409 com o mesmo rótulo |
| `tenant-onboarding-acceptance-manual`, `acceptance-version-invalid` | `0079:264,268` | 400 com o mesmo rótulo — com `p_contract_version` fora do v1 (D-02/A), o 1º caso é o retorno esperado para tenant sem acceptance |
| `first-access-password-change-required` | `0037:89-91` | **sem equivalente** no v1 (precedente fatia 2) — some com o gate; HITL confirma |
| `23505` cru / qualquer erro de constraint | colisões concorrentes do legado (§3.4) | **nunca** vaza: sob D-03/A as travas serializam; residual inesperado vira 500 nomeado do módulo (molde `admin-read-overflow`, `errors.ts:17`) |

**Alternativa A — paridade literal de parâmetros + mapa acima (recomendada).** Custo baixo (a matriz §3 já é a spec); acoplamento baixo; testabilidade alta (1 fixture por rótulo); segurança boa (erros sem PII, `rejected` preservado como outcome); aderência total ao padrão das leituras; reversibilidade fácil (rótulo novo é aditivo).

**Alternativa B — redesenho semântico** (400 para toda validação, 409 para todo conflito, sem reutilizar os rótulos legados): custo médio (mapa novo + telas reaprendem mensagens), risco de quebrar os estados atuais de tela (`actions.rejected`/`actions.failed` são os únicos textos hoje, `internal-tenant-detail-page.tsx:369,379`), e perde a rastreabilidade rótulo-legado↔rótulo-v1 que a prova de paridade usa. Reversibilidade difícil depois de fiado. **Não recomendada.**

**Recomendação técnica**: A. **HITL**: nomes finais, o mapa 400×409 dos casos `*-manual`/`invite-not-pending`, e a confirmação de que `first-access` some (como na fatia 2).

### 4.4 D-05 — Autorização (`super_admin` + MFA por sessão) e escopo por tenant

Equivalência com o legado: as 4 escritas eram gated por `is_super_admin()` (override) ou `is_admin()` — alias estrito da mesma (`0035:66-79`) — que exige papel `super_admin`, prova aal2 e ausência de first-access (`0037:65-99`). No control-plane, `AuthGuard` exige MFA da **sessão** para `super_admin` (`session-store.ts:17,56-65`) e `RolesGuard` nega papel diverso (`roles.guard.ts:25-27`); a fatia 2 já decidiu o molde (guards por rota, sem `@AllowMfaPending`, `admin-reads.controller.ts:110-119`). Escopo por tenant: o operador é cross-tenant por desenho — nas leituras e nas escritas legadas o tenant é **alvo**, nunca dono; nenhuma escrita checa membership do operador no tenant. O v1 preserva isso; `tenant_id`/`sub`/`user_id` como dono no payload continuam rejeitados pelo `strictObject`.

**Alternativa A — guards por rota, sem `@AllowMfaPending` (recomendada).** Molde idêntico ao das leituras: `@UseGuards(AuthGuard, RolesGuard)` + `@Roles('super_admin')` nas 4 rotas, filtro de erro nomeado no módulo novo (molde `AdminReadDeniedFilter`, `admin-reads.controller.ts:78-99`), `p_actor = request.principal.sub` repassado ao adapter — nunca ao payload.

| Critério | Avaliação |
|---|---|
| Custo | Baixo: compõe peças existentes; só o corpo dos erros e o módulo novo são novos |
| Acoplamento | Baixo: autorização na borda HTTP, caso de uso recebe ator já autorizado (precedente `admin-reads-usecases.ts:24-27`) |
| Testabilidade | Alta: matriz 2 donos (super_admin+MFA → 200; sem papel → 403 `operator-not-admin`; MFA pendente → 403 `operator-mfa-required`; tudo com 0 escrita conferida no banco) |
| Segurança | Boa: falha fechada no guard antes de qualquer SQL de escrita; MFA pendente nunca alcança o adapter |
| Aderência | Total: é a decisão D-05 da fatia 2 (`control-plane-admin-reads-decisoes`) |
| Reversibilidade | **Fácil**: política é local ao módulo |

**Alternativa B — autorização dentro do caso de uso.** Guards só autenticam; cada use case checa papel+MFA. Custo médio (repetir ou abstrair em 4 casos de uso), acoplamento maior (regra de borda dentro da aplicação), mesma segurança só se perfeita — 1 esquecimento = escrita indevida, que é pior que leitura indevida. Foi a alternativa B da fatia 2, não recomendada lá. Reversibilidade média.

**Alternativa C — manter o gate dentro do SQL copiado** (`is_admin()` nas funções): inviável sem forjar claims (alternativa C de D-03) e contrária à reserva B ratificada. Descartada.

**Recomendação técnica**: A. **HITL**: confirmar que `first-access-password-change-required` não renasce como conceito novo nesta fatia (some com o gate, como nas leituras) e que o escopo cross-tenant sem checagem de membership é a semântica desejada também para escrita.

---

## 5. Estratégia de prova (PG real: concorrência com 2 sessões, trilha, efeito final)

Desenho proposto para a fase de implementação/QA (não executado aqui). Molde: IT contra PG real da fatia 2 (`admin-reads-db.spec.ts:14-21`) — fixture local idempotente, 2 operadores (A `super_admin`+MFA, B sem papel), tenants/assinaturas/convites **descartáveis**, limpeza ao final. Nenhuma afirmação de produção.

Por escrita, o ciclo de prova é o mesmo: estado antes → chamada(identidade) → estado depois + contagem de trilha:

| # | Cenário | Prova observável |
|---|---|---|
| 1 | override `applied` (upgrade e downgrade diferido), cancel via status, `rejected` pela matriz | `tenant_subscriptions` + espelho em `tenants` conferem com §3.1; `rejected` ⇒ 0 UPDATE e exatamente 1 trilha explícita nova; `applied` ⇒ trilha explícita + (dimensões alteradas) linhas de trigger, ator nulo declarado (§3.5) |
| 2 | override concorrente: 2 sessões, mesmo tenant, payloads em conflito | serializa no `FOR UPDATE`; estado final = exatamente um dos dois efeitos integrais, sem fatura duplicada (sem `p_competencia` nesta fatia), sem estado rasgado |
| 3 | register: caminho feliz + recurso inválido + motivo curto + tenant inexistente | feliz ⇒ 1 `admin_audit` `quota_override` + 1 token pendente com `audit_id` correspondente; erros ⇒ 0 linhas nas duas tabelas. Repetição ⇒ 2º par audit+token (não-idempotência declarada) |
| 4 | cancel: pendente sem vínculo; repetido sequencial; **2 sessões concorrentes**; alvo vinculado (owner/member); alvo sem pedido | `true`+1 linha uma única vez sob concorrência (2ª ⇒ `false`, 0 escrita); vinculado ⇒ 409 `invite-not-pending`, 0 escrita, vínculo intacto; sem pedido ⇒ `false`, 0 escrita |
| 5 | repair: drift completo, drift parcial, já completo (2ª chamada), pré-validações (role-drift, `canceled`, `past_due`, acceptance sem versão), **2 sessões concorrentes** no mesmo tenant | peças inseridas só as faltantes, na ordem, 1 trilha por peça; concorrente serializa e a 2ª devolve o estado pós-reparo sem duplicar peça nem vazar `23505`; pré-validações ⇒ erro nomeado com contagem de linhas inalterada |
| 6 | autorização nos 4 endpoints | A ⇒ efeito; B e MFA-pendente ⇒ 403 nomeado com **0 escrita** (contagem de `admin_audit` e das tabelas-alvo idêntica antes/depois) |
| 7 | rollback em erro forçado no meio (ex.: erro na 2ª escrita da transação do register/repair) | nenhuma escrita parcial: contagens idênticas ao estado inicial |
| 8 | smoke de tela (override/cancel/repair) | efeito visível + reload + banner de drift resolvido; register provado só por esta matriz (sem tela, D-06) |

---

## 6. D-06 — Golden e paridade (BLOQUEADO sem baseline)

Golden continua **BLOQUEADO**: não existe baseline registrada das 4 escritas (entrada→estado final+trilha) neste ciclo, e este parecer não executou nenhuma escrita — nenhum número de paridade é afirmado. A matriz §5 é o substituto executável: compara efeito final e trilha contra o comportamento **lido** nos corpos vigentes (§3), não contra uma fixture dourada. Quando o baseline existir (fixture versionada de tenant/assinatura/convite/drift), a comparação canônica é: mesmo input contra a RPC legada (sessão Supabase local) e contra o endpoint v1, conferindo estado final das tabelas-alvo, retorno observável (incl. `rejected`/`false`/estado) e as linhas de `admin_audit` **com a divergência de ator de trigger declarada** (§3.5) — ou seja, golden de escrita é comparação de **estado**, não só de payload.

---

## 7. Riscos

| ID | Risco | Evidência | Mitigação proposta |
|---|---|---|---|
| R-W1 | Reserva B era só leitura: escrita sob `SET LOCAL ROLE` esbarra em grants inexistentes em `public`/`private` | `012:157-164`; fixture atual só leitura+trilha (`admin-reads-db.spec.ts:14-21`) | Spike S-W1 (§9) lista grants mínimos por tabela antes do ADR fechar custo; grants só em migration própria da fatia, nunca largos |
| R-W2 | Trilha duplicada ou com ator nulo: triggers (`0032`) disparam sob o espelho com `auth.uid()` nulo | `0059:85-103`; `0032:48-70`; `0058:31-76` | D-03/A: adapter grava trilha explícita com `p_actor`; divergência de ator nas linhas de trigger declarada ao HITL; nunca forjar claims |
| R-W3 | Corrida override×cancel / cancel×cancel / repair×repair duplica efeito (legado não serializa cancel/repair) | `0081:75-99` sem lock; `0079:185-209` sem lock | D-03/A: travas transacionais por tenant/alvo; prova §5 cenários 2/4/5 com 2 sessões |
| R-W4 | Repair parcial: inserir membership/acceptance e falhar na subscription deixa drift novo | ordem de pré-validações existe justamente para o erro preceder INSERTs (`0079:216-270`), mas só na mesma transação do legado | 1 transação por escrita (D-03/A) + cenário 7 de §5 |
| R-W5 | `p_competencia`/`p_contract_version` fora da tela entram no v1 por inércia e ampliam superfície (fatura manual sem UI) | `internal-tenant-detail-page.tsx:362-367,390`; `0060:407-470` | D-02/A os exclui do v1 inicial; reintrodução é aditiva e exige HITL próprio |
| R-W6 | `admin_register_override` sem consumidor: paridade só por teste pode passar despercebida e o smoke de tela não o cobre | §3.2; PRD M8 | Matriz §5 cenário 3 obrigatória; nenhum "smoke verde" desta fatia cobre o register — declarar no handoff de QA |
| R-W7 | Guarda `tenants_write_guard` barra escrita direta sem GUC; adapter ingênuo quebra ou pior, contorna a guarda | `0028:63-95`; GUCs em `0060:441`, `0079:273-274` | Replicar as GUCs do legado na mesma transação; deixar o espelho atualizar `tenants` (nunca o adapter direto) |
| R-W8 | Papel da app é superuser na conexão do provider: sem `SET LOCAL ROLE` a RLS não morde e a guarda de escrita é contornada | `control-plane-app-role.ts:3-9` | Toda escrita sob `withControlPlaneAppRole` (molde existente); teste §5 cenário 6 prova negação no guard, e S-W1 confirma o papel efetivo dentro da transação |
| R-W9 | Topologia/grants de produção pendentes (E2): provar em staging local e afirmar isolamento seria falso | `013:1-12`; PRD PRE-10 | Linguagem deste parecer: staging local, E1; 0 afirmação de produção |
| R-W10 | Strings de `reason` do cancel/repair são contrato cruzado com Edge e leituras não migradas | `0081:79,90,97`; derivação em `admin-reads.repository.ts:454-492` | Preservar literais exatos (`tenant_onboard_invite_cancelled`, `tenant_onboard_repaired:<peca>`); divergência é breaking change, não detalhe |

## 8. Premissas não validadas

Do PRD (`PRD.md:91-102`): PRE-01 (reserva B cobre escrita) — §4.2, **aberta** (a fatia 2 provou leitura); PRE-02 (transação única sem escrita parcial) — §4.2/§5, **aberta**; PRE-03 (0081 governa o cancel) — **confirmada neste parecer** por grep (§2.1: última redefinição é `0081:44`), ao contrário das demais; PRE-04 (fachada preservada) — depende de D-02/A, **aberta**; PRE-05 (`p_competencia`/`p_contract_version` fora) — §4.1, **aberta** (HITL); PRE-06 (autorização reproduz o gate) — §4.4, **aberta**; PRE-07 (2 donos + fixtures descartáveis) — §5, **aberta**; PRE-08 (golden bloqueado, smoke sem número inventado) — §6, **aberta**; PRE-09 (escopo fechado) — **aberta** por natureza; PRE-10 (0 produção) — linguagem vigiada, **aberta**.

Novas (P-W*):

| ID | Premissa | Como validar |
|---|---|---|
| P-W1 | A conexão/DSN que servirá as escritas em staging enxerga o catálogo Supabase (`public`/`private`) com grants de escrita concedíveis ao papel da app | Spike S-W1 (§9) |
| P-W2 | Sob `SET LOCAL ROLE control_plane_app_role`, triggers e guarda (`0028`) se comportam por GUC (não por `current_user` DBA), e `auth.uid()` devolve nulo sem vazar ator | Spike S-W1 |
| P-W3 | `pg_advisory_xact_lock` por tenant/alvo serializa cancel/repair concorrentes sem deadlock com o `FOR UPDATE` do override | Spike S-W2 (§9) |
| P-W4 | O espelho (`0058`) + trigger de dimensão (`0032`) produzem, a partir de UPDATE/INSERT do adapter com as GUCs certas, exactamente as mesmas linhas do legado exceto o ator | Spike S-W1 com 1 override e 1 repair em fixture descartável |
| P-W5 | Nenhuma tela depende de `p_competencia`/`p_contract_version` (grep já feito: 0 envios em `internal-tenant-detail-page.tsx`) | Grep feito nesta sessão; confirmar no ADR |

## 9. Spikes propostos (timeboxed, **não executados**)

| ID | Spike | Timebox | Pergunta que responde | Registra em |
|---|---|---|---|---|
| S-W1 | Em staging local descartável: conceder grants mínimos de escrita ao papel da app, executar 1 override e 1 repair via SQL direto sob `SET LOCAL ROLE` com as GUCs do legado, e inspecionar espelho + todas as linhas de `admin_audit` produzidas (contagem, ator, reason) | ≤2h, só fixture local | P-W1, P-W2, P-W4 → lista real de grants e custo de D-03/A | RESEARCH (adição posterior) ou ADR |
| S-W2 | 2 sessões concorrentes executando cancel e repair sobre o mesmo alvo/tenant com trava consultiva transacional, medindo duplicação e ordem de término | ≤1h após S-W1 | P-W3 → desenho de lock de D-03/A | ADR (seção de consequências) |
| S-W3 | Protótipo mínimo do caso register (audit+token na mesma transação) com falha forçada no 2º INSERT | ≤1h | Atomicidade audit↔token sob rollback (cenário 7 de §5) | ADR |

Nenhum spike foi rodado para este parecer; resultados acima não existem ainda.

## 10. Evidência executada nesta sessão

Comando: `node -e "import('./.opencode/plugins/lib/prd-adr-pipeline/checks.mjs').then(m=>process.stdout.write(JSON.stringify(m.runPrdChecks(process.cwd()))))"`

Saída crua (2026-12-13):

```json
{"ok":true,"results":[{"id":"PRD-01","status":"PASS","detail":"PRD.md com as 7 seções obrigatórias conformes"},{"id":"ADR-01","status":"PASS","detail":"ADR-INDEX.md 1:1 com ADRs/<dir>/ (sem órfãos)"},{"id":"ADR-02","status":"PASS","detail":"ADR-INDEX.md: sequência e branch conformes"}]}
```

PRD-01 PASS confere com o §16 aprovado. Nenhum outro comando (teste, build, smoke, banco) foi executado ou é reivindicado.

## 11. Perguntas abertas e pontos de HITL

1. **D-02**: aprova 1 POST por escrita sob `/admin/writes/*` (A) com o miolo preservado? `p_competencia` e `p_contract_version` ficam **fora** do v1 inicial? O `false` do cancel continua invisível para a tela (feedback de sucesso) ou ganha feedback próprio?
2. **D-03**: aprova a reserva B transacional com locks novos em cancel/repair (mais forte que o legado) e a divergência declarada de ator nulo nas linhas de trilha geradas por trigger (§3.5)? Register continua não-idempotente?
3. **D-04**: aprova o mapa de rótulos §4.3 (incl. 400×409 e `first-access` sem equivalente)?
4. **D-05**: aprova guards por rota `super_admin` sem MFA-pending (A) e o escopo cross-tenant sem checagem de membership também para escrita?
5. **D-06**: golden segue BLOQUEADO até a fixture da §6 existir — quem produz a fixture e quando? A matriz §5 é aceite suficiente para esta fatia?
6. **E2/topologia**: qual listener/DSN serve as escritas em staging e quem concede os grants de escrita (S-W1) — decisão de ops fora deste parecer; nenhuma afirmação de produção.

## 12. Handoff

- **Arquivo**: `.spec/prd/control-plane-admin-writes-nest/RESEARCH.md` (este; md-only, parecer anexo, sem decisão).
- **Li**: PRD integral (`PRD.md:1-316`); corpos vigentes das 4 escritas (`0060:251-494`, `0033:333-383`, `0081:44-110` + superada `0078:229-282`, `0079:151-361`) e produtores transversais (`0059:85-103`, `0058`, `0028:63-95`, `0032:48-70`, `0033:132-252`); `internal-client.ts:77-212`; consumidores `internal-tenants-page.tsx:106-121` e `internal-tenant-detail-page.tsx:357-425`; molde fatia 2 (`admin-reads.module.ts`, `admin-reads.controller.ts`, `admin-reads.repository.ts:29-115`, `domain/errors.ts`, `internal-reads.http.ts`); guards (`auth.guard.ts:44-52`, `session-store.ts:17,44-66`, `roles.guard.ts`); grants (`012:157-164`, `013`); precedente `.spec/prd/control-plane-admin-reads-nest/RESEARCH.md`; brain `control-plane-admin-writes-ciclo`, `control-plane-admin-reads-decisoes`, `tenant-onboarding-delete-member-guard` (leitura integral).
- **Pareceres**: D-02 contrato por endpoint sem `p_competencia`/`p_contract_version` (§4.1/A vs incluir-os vs despachante único); D-03 reserva B transacional com locks e trilha explícita (§4.2/A vs funções copiadas vs claims forjadas); D-04 paridade de parâmetros/rótulos com mapa §4.3 (A vs redesenho semântico); D-05 guards por rota super_admin+MFA, ator `Principal.sub`, tenant-alvo cross-tenant (§4.4/A vs auth no use case). D-06 BLOQUEADO (§6).
- **Divergências registradas**: cabeçalho do PRD (§16 pending) vs §16 aprovado; booleano do cancel ignorado pela tela; tipo de tela do override parcial; trilha do override tem 2 produtores (explícita + trigger) — a de trigger grava ator nulo no caminho novo; cancel/repair concorrentes duplicam no legado (sem lock).
- **Fontes**: locais com `arquivo:linha` (§2.1); brain com paths (§2.2); nenhuma externa nova (§0).
- **Riscos**: R-W1..R-W10 (§7). **Premissas**: PRE-01..PRE-10 + P-W1..P-W5 (§8), nenhuma promovida a fato (exceto PRE-03, confirmada por grep).
- **HITL**: §11, antes do ADR. Spikes S-W1..S-W3 propostos e **não executados** (§9). Nenhum ADR, SPEC, TASKS, código, estado ou Jira produzido aqui.

---

## 13. Fontes externas (formato URL + data)

> Nenhuma recomendação nova nasce destas URLs — registram apenas a direção já ratificada nas fatias 1–2 (mesmo ajuste de forma do precedente). As fontes substantivas deste parecer são locais (`arquivo:linha`, §2.1/§2.2).

- NestJS — Modules (módulos como fronteira de API pública via `exports`): https://docs.nestjs.com/modules — consulta 2026-12-13.
- Spring Modulith 2.2.0 — destino Java do mapeamento modular: https://spring.io/projects/spring-modulith — consulta 2026-12-13.
