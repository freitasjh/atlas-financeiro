# SPEC-001 — Convite e exclusão do usuário convidado no control-plane Nest: backend+contrato sem UI, DELETE próprio cancel+delete, reserva B com port Auth confinado

> **Unidade**: 1 ADR = 1 diretório = 1 branch planejada = 1 PR futura = 1 revisão humana. Nenhuma branch real, commit, PR, merge ou promoção de portão foi criado.
> **Fonte da decisão**: `ADR.md` — §1 contexto; §2 drivers; §3 opções; §4 decisão com 7 linhas (D-02 só backend+contrato sem UI de convidar; D-03 DELETE próprio cancel+delete com botão migrado, rota só-trilha legada declarada e retry só completando o delete; D-04 reserva B adapter TS com `p_actor`/locks e port Auth confinado; D-05 guards `super_admin`+MFA por rota e throttle em memória 10/min/IP pré-auth só no POST); §5 consequências; §6 prós/contras; §7 confirmação; §8 `Interface congelada`; §9 rastreabilidade; §10 desvios DV-01..DV-06; §11 perguntas Q-01..Q-10; §13 segurança/DDL; §14 rollback. Esta SPEC especifica **aquela** decisão e não reabre produto nem aprova o ADR.
> **Escopo de escrita deste batch**: exclusivamente `SPEC.md` e `TASKS.md` neste diretório do ADR. `ADR.md` permanece `proposed`; a linha de `ADR-INDEX.md` permanece `in-progress`/`unit: adr` (já correta, sem ajuste). Sem código, migration escrita, config, estado, Jira, branch, commit ou PR.
> **Estado**: pt_BR · 2026-12-15 · `status: in-progress`. **Nenhum comando de RF/NFR foi executado neste batch**; nenhum PASS de requisito é reivindicado. Só os checks estruturais são medidos e relatados no handoff.
> **Rastreio do ciclo**: PRD §16 aprovado por HITL humano em 2026-12-15 (`PRD.md:313-319`); D-02..D-05 decididas em 2026-12-15 (`PRD.md:264-267`); RF-01..RF-06 e NFR-01..NFR-05 do PRD em `PRD.md:113-125`; comandos de aceite em `PRD.md:179-187`; PRE-01..PRE-10 em `PRD.md:94-105`; M1..M10 em `PRD.md:79-90`; RESEARCH em `.spec/prd/control-plane-admin-invite-nest/RESEARCH.md` (377 linhas, parecer do engineer, insumo não aprovador); ADR neste diretório; Jira `AF-12` em Development Ready.
> **Brain**: notas lidas integralmente neste ciclo: `regras/projetos/atlas-financeiro/control-plane-admin-invite-decisoes` (D-02..D-05 por HITL; D-06 BLOQUEADO; S-I2 e P-E2/P-I* como premissas a provar) e `regras/projetos/atlas-financeiro/control-plane-admin-invite-ciclo` (escopo fatia 5, sem consumidor, cancel só-trilha); fronteira herdada das fatias 1–4 via ADR-001 de cada uma. Nenhum achado do brain é fonte de estado de arquivo: fatos abaixo têm `arquivo:linha`.

---

## 1. Architecture Decision Records (ADRs)

| ADR | Decisão (fonte) | Porquê / consequência registrada |
|---|---|---|
| ADR-001 fatia 5 (este) | Uma decisão de borda: convite por e-mail e exclusão do usuário convidado viram endpoints v1 no control-plane Nest fechando a última Edge Function — D-02 só backend+contrato sem UI; D-03 DELETE próprio cancel+delete com botão migrado e rota só-trilha legada; D-04 reserva B com `p_actor`/locks e port Auth confinado; D-05 guards `super_admin`+MFA e throttle pré-auth só no POST (§4) | Fecha o control plane sem segundo produtor sobre o botão atual, sem claims forjadas e sem `service_role` fora do backend; divergências vs borda declaradas (retry, corrida de cota), nunca escondidas como paridade literal. |
| ADR-001 fatia 4 (dependência direta) | Bordas de auth do operador no Nest: sessão/`AuthGuard`/`RolesGuard`/`Principal`, throttle em memória no padrão `LoginThrottle`, reserva B transacional sob `SET LOCAL ROLE` (`control-plane-edge-auth-nest/ADRs/ADR-001-edge-auth-borda/ADR.md`) | Guards, envelope nomeado e throttle são herdados, não recriados. |
| ADR-001 fatia 3 (dependência direta) | Escritas admin v1 com reserva B: o cancel de convite já replica o corpo de `0081` (lock por alvo, recusa de vinculado, derivação de pendência) em `admin-writes.repository.ts:274-318`, exposto em `POST /admin/writes/invite-cancellations` (`control-plane-admin-writes-nest/ADRs/ADR-001-writes-borda/ADR.md`) | Esta SPEC não redecide cancel-trilha: o DELETE novo reutiliza a mesma chave de lock por alvo e declara a rota só-trilha legada, fora do caminho do botão. |
| ADR-001 fatias 1–2 (dependências) | Modular monolith Java-ready: `domain/` puro -> `application/` -> `adapters/`, `public/` por módulo, port só para externo, contrato v1 como ACL, reserva B no adapter TS (`auth-borda`, `reads-borda`) | A fronteira não é redecidida: módulo novo `admin-invites` a segue (§2/§5). |
| RESEARCH + parecer do engineer (insumo, 2026-12-15) | Recomendações **não decisórias** para D-02..D-05; D-06 golden **BLOQUEADO**; riscos R-I1..R-I11; premissas PRE-01..PRE-10 e P-I1..P-I5; spikes S-I1..S-I4 não executados (`RESEARCH.md` §0, §4, §6–§9) | Parecer não aprova. O HITL decidiu D-02..D-05 em 2026-12-15; divergências (§13.2) são incorporadas, não corrigidas por edição alheia. |
| Decisões humanas D-02..D-05 (2026-12-15) | Backend-only; DELETE próprio; reserva B + port confinado; guards + throttle (`PRD.md:264-267`; brain `control-plane-admin-invite-decisoes`) | Não redecididas. D-06 (golden/smoke) e D-07 (release) seguem com dono. |

**Regras derivadas do ADR que limitam esta SPEC**: (a) dono só de `Principal.sub`, nunca do payload — POST leva só `email`, DELETE só o alvo; (b) `strictObject` rejeita campo de dono nomeando-o; (c) corpos vigentes = `0078` (quota/record), `0080` (resolve), `0081` (cancel) — nunca o corpo superado de `0078:229-283` para cancel; (d) gate legado (JWT Supabase + ativo + `aal2`, com atalho `service_role`->`aal2` em `core.ts:44-50`) sai do caminho e **não** é portado — quem autoriza é o guard da sessão; (e) claims Supabase forjadas proibidas — RPCs `public` restantes não são chamadas; (f) escrita/leitura PG só sob `SET LOCAL ROLE control_plane_app_role` com `p_actor = Principal.sub`, nunca como superuser da conexão nem com `BYPASSRLS` concedido para contornar; (g) `service_role` só no backend, lido de env no servidor, só dentro do adapter do port Auth — nunca no frontend, bundle, log ou mensagem; (h) um produtor por fato: botão migrado ao DELETE novo, rota só-trilha da fatia 3 legada e declarada, nunca dois produtores sobre o mesmo cancelamento; (i) cancel antes de delete sempre — delete no Auth só com cancel autorizado na operação ou continuação pós-cancel-parcial sem vínculo (§5.4), nunca para alvo vinculado; (j) compensação do POST apaga só o órfão criado no pedido, nunca pré-existente; (k) throttle pré-auth em memória só no POST (10/min/IP), cota durável 20/h por operador na trilha, cancelar não devolve cota; (l) `domain/` sem Nest/Drizzle/`pg`/SQL/tipos Supabase e `public/` como única superfície; (m) grants mínimos só em migration própria (`016`), condicionados ao spike S-I1 — sem canal concedível, **parar e reportar bloqueio de ops** (RF-01); (n) golden D-06 BLOQUEADO e E2 aberto proíbem afirmação de paridade formal e de isolamento em produção.

---

## 2. Domain Context, Tenant Strategy & Provisioning

- **Bounded context**: convite/exclusão de **usuário convidado** pelo operador interno no app `control-plane` Nest: convidar um e-mail para entrar no produto (resolve server-side, convite no Auth só se novo, trilha de registro, cota) e excluir o convidado ainda pendente (cancel + delete no Auth). Tela tocada: `/internal` lista de tenants, seção de convites pendentes já existente. Fora: UI de convidar (D-02), provisionamento do tenant do convidado (aceite/`create_tenant_for_invited_user`), recuperação de senha/MFA, tenant/billing/PSP como domínio, produção e remoção de `supabase/`.
- **System type**: API Nest do control-plane (contrato v1; módulo novo `admin-invites` irmão de `admin-writes`, rotas sob o prefixo `admin/writes` — §5.3) + SPA interna que mantém a seção de pendentes/cota e passa o botão de cancelar existente ao DELETE novo via client HTTP v1 (`internal-tenants-page.tsx:106-121,349-432`; `internal-writes.http.ts:127-136` hoje roteia `admin_cancel_invite` à rota só-trilha legada).
- **Persistência**: `CONTROL_PLANE_DATABASE_URL`; papel `control_plane_app_role` sob `SET LOCAL ROLE` por transação (`control-plane-app-role.ts:10-31`; molde `admin-writes.repository.ts:52-75`). Nenhuma tabela nova: convite/exclusão leem/escrevem o catálogo legado vigente (`auth.users`, `public.profiles`, `public.admin_audit`, `public.tenants`, `public.tenant_members`) com os grants mínimos da migration `016` (§5.2), cuja concessão é premissa do spike S-I1 (RF-01). O provider de Auth é alcançado só pelo port confinado (§5.4) com segredo lido de env no servidor.
- **Tenancy**: o operador não tem tenant; convite não carrega tenant — a trilha de registro/cancelamento tem `tenant_id` nulo (`0078:219-220`; `0081:96-97`). O vínculo com tenant entra só como **guarda de recusa**: alvo owner de qualquer tenant ou com qualquer membership nunca é excluído (§5.4).
- **Ciclo de vida**: `S0 spikes S-I1..S-I4` (RF-01..RF-04, binários) → `S0b mapa Q-04` (RF-05, decisão HITL registrada) → `S1 testes` (contrato, migration `016`, módulo/port Auth, POST convite, cota/throttle, DELETE retry, 2 donos, fronteira, frontend — falhando no estado atual) → `S2 fiação` (módulo `admin-invites`, migration `016`, client DELETE e botão migrado) → `S3 validado` (RF/NFR com saídas; smoke convidar/excluir) → `rollback` (rotas novas desativadas, botão devolvido à rota só-trilha, borda legada intacta; §4). `S0` pode rebaixar desenho antes de `S2` nascer; aposentadoria da rota só-trilha é fatia própria (Q-05/RF-12), não parte do cutover.
- **Estado vazio**: fixture de staging local descartável (PG com catálogo legado + control-plane, Auth real local, operador A `super_admin` com MFA, operador B sem papel ou MFA pendente, e-mails de teste descartáveis com limpeza) é pré-condição das provas IT/smoke; nenhum dado real, número de produção ou baseline golden é fabricado.

---

## 3. Identity & Access Management (IAM)

- **Autorização no destino**: `AuthGuard` (existente) valida Bearer + sessão + MFA por papel; `RolesGuard` exige `super_admin` por rota. As duas rotas novas usam `AuthGuard` + `RolesGuard('super_admin')` **sem** `@AllowMfaPending` — MFA pendente nunca alcança adapter nem port. No POST, um guard de throttle roda **antes** do `AuthGuard` (paridade com a borda, que conta pré-auth só no POST — `index.ts:253-262`; D-05). Dono é exclusivamente `Principal.sub`; o ator passado ao adapter (`p_actor`) é esse valor, nunca dado do payload. O atalho legado `service_role`->`aal2` (`core.ts:44-50`) não é portado: segredo de serviço jamais confere autorização de operador.
- **Erros de acesso**: sem Bearer válido ou sessão revogada/inativa no guard -> 401 `operator-unauthenticated`; MFA pendente -> 403 `operator-mfa-required`; papel diferente de `super_admin` -> 403 `operator-not-admin` (filtro nomeado do módulo novo, molde `admin-writes.controller.ts:74-94`). Throttle estourado -> 429 `invite-rate-limited` + `Retry-After` antes de qualquer leitura de sessão (conta batidas inclusive não autorizadas, como a borda).
- **Campos proibidos em todo request** (`strictObject` devolve 400 nomeando o campo): `user_id`, `userId` como dono no POST, `sub`, `owner`, `role`, `mfa`, `aal`, `p_actor`, `service_role`, `tenant_id` como dono, qualquer campo extra.

| Superfície | Recurso | Permissões observáveis | Escopo | Evidência executável |
|---|---|---|---|---|
| Operador `super_admin` + MFA | POST convite | 200 envelope v1 `{userId, state}`; usuário no Auth se novo + trilha `requested` com `p_actor` | control-plane | RF-08, RF-09 |
| Operador `super_admin` + MFA | DELETE exclusão | 200 `{ok:true}`; cancel gravado antes, usuário fora do Auth | control-plane | RF-10 |
| Operador sem papel `super_admin` | qualquer rota nova | 403 `operator-not-admin`, 0 invite/delete/trilha (contagem idêntica) | control-plane | RF-11 |
| `super_admin` com MFA pendente | qualquer rota nova | 403 `operator-mfa-required`, adapter/port não chamados | control-plane | RF-11 |
| Sem Bearer válido | DELETE (POST conta throttle antes) | 401 `operator-unauthenticated`, 0 escrita | borda | RF-11 |
| Qualquer IP | 11º POST/min (inclusive sem auth) | 429 `invite-rate-limited` + `Retry-After`, antes do gate, 0 escrita | borda | RF-09 |
| Qualquer sessão válida | campo de dono/extra no payload | 400 nomeando o campo, 0 escrita | borda | RF-06, RF-11 |

**Invariante IAM**: snapshot/sessão 200 não é autorização; negações com 0 escrita provadas por contagem no banco e ausência no Auth, não só por status; prova local é E1 e **E2 permanece aberto** — esta SPEC não afirma isolamento em produção.

---

## 4. Security, Key Management & Disaster Recovery

- **Ator explícito**: resolve/quota/record/cancel replicados recebem `p_actor = Principal.sub` já autorizado pelo guard; `auth.uid()`/`is_admin()` do SQL legado não têm objeto no token novo e **não** são simulados. Semear claims (`set_config` de JWT) para chamar RPC `public` legada está proibido (alternativa C de D-04 descartada).
- **Segredo confinado**: o `service_role` do provider de Auth é lido de env **só no servidor**, só dentro do adapter que implementa o port Auth (invite/delete). Nunca no frontend, bundle, log, mensagem de erro ou comentário. Config ausente ⇒ adapter falha fechado (500 nomeado, 0 convite parcial), nunca convite sem credencial nem fallback para credencial do chamador.
- **Erros nomeados (fechados salvo Q-04)**: 401 `operator-unauthenticated`; 403 `operator-mfa-required` / `operator-not-admin`; 400 `admin-invite-invalid-request` nomeando o campo (`email` no POST, `userId` no DELETE); 429 `invite-rate-limited` + `Retry-After` (throttle pré-auth e cota pré-check); 409 `invite-not-pending` (alvo vinculado no DELETE — mais forte que o 500 achatado da borda, precedente fatia 3 `admin-writes.repository.ts:286-288`, divergência declarada); 500 `admin-invite-failed` genérico residual (erro de resolução, record sem `profiles` após compensação, erro de cota, delete falho, sem-pendência sem cancel posterior). **Marcados `[Q-04/RF-05]`** (decisão HITL antes do contrato fechar, sem palpite nesta SPEC): cota esgotada *dentro* do record (429 nomeado vs 500 — a borda achatava o `invite-rate-limited` de `0078:214-217` para 500, RESEARCH §2.3.5); falha do provider ao convidar (502 como o único 502 legado `core.ts:207-211` vs 500 nomeado); código único vs distinto para os dois 429 e `Retry-After` da cota (piso 60s de `core.ts:144` vs calculado da janela).
- **PII**: nenhum e-mail, token, `sub`, segredo ou detalhe do provedor em retorno, log ou comentário — o log carrega só o desfecho nomeado, como a borda (`index.ts:115-117`). A lista de pendentes segue mascarada (id/data/idade/estado, `internal-tenants-page.tsx:400-410`); a trilha usa reason constante sem PII (`0078:219-220`).
- **Papel da app**: toda leitura/escrita PG roda sob `SET LOCAL ROLE control_plane_app_role`. Proibido: adapter como superuser da conexão; `BYPASSRLS` para contornar; grant amplo sem registro na `016`; `service_role` de banco usado como ator de request.
- **Superfície proibida**: claims forjadas; chamar RPCs `public` legadas com qualquer JWT; híbrida REST fail-open para o resolve (precedente do cliente `invite-resolver.port.ts:26-51` devolve `null` em falha — aqui erro de resolução é 500, nunca "não encontrado"); payload com dono; segredo no client/bundle; edição de `supabase/migrations/**` (`0077`, `0078`, `0080`, `0081`) ou de `backend/migrations/001..015`; `DROP`/`DELETE` em massa/backfill sobre catálogo legado; dupla escrita legado+novo sobre o mesmo convite/exclusão; throttle gravando hit pré-auth na trilha de negócio; config, policy ou grant de produção; afirmação de isolamento antes de E2.
- **Disaster Recovery / rollback**: aditivo — desativar as rotas novas (POST/DELETE de `admin-invites`) e devolver o botão de cancelar à rota só-trilha da fatia 3 **sem apagar** módulo, contrato, client HTTP ou migration `016`; a Edge `admin-invite-user` e as RPCs legadas seguem intactas pelo período de transição; `supabase/` só sai com 0 referências fora desta fatia. Sinais de aborto (PRD §2): divergência de efeito final/retorno/trilha; convite sem registro ou registro sem convite fora da compensação provada; exclusão de alvo vinculado ou delete no Auth sem cancel autorizado/continuação válida; 403 para `super_admin` com MFA ou 200 para não-`super_admin`/MFA pendente; erro/log com e-mail, token ou detalhe do provedor; `service_role` fora do backend; chamada remanescente à Edge nos caminhos migrados ⇒ abortar o cutover antes do PR. Reverter não apaga trilhas com `p_actor`, não desfaz convites/exclusões já feitos no Auth e não recria usuário excluído — reconciliação é ato operacional nomeado, fora desta decisão.

---

## 5. Data Model & Concurrency

### 5.1 ERD (catálogo legado lido/escrito; nenhuma tabela nova)

```mermaid
erDiagram
    OPERATORS {
        uuid sub "Principal.sub do guard (ator)"
        text role "super_admin exigido na rota"
        boolean mfa "verificado na sessao"
    }
    AUTH_USERS {
        uuid id "alvo do convite/exclusao via port"
        text email "nunca em retorno/log/trilha"
        timestamptz deleted_at "soft-deleted nao resolve"
        timestamptz banned_until "banido resolve (nao filtra)"
    }
    PROFILES {
        uuid id "exige-se para o record (0078)"
        uuid tenant_id "tenant vivo => record no-op"
    }
    ADMIN_AUDIT {
        uuid actor_id "p_actor"
        uuid target_id "convidado"
        text action "other"
        text reason "requested|cancelled (constante, sem PII)"
        timestamptz at "cota 20/h + idempotencia 60min derivam daqui"
    }
    TENANTS {
        uuid id "guarda de vinculo"
        uuid owner_user_id "owner => DELETE recusado"
    }
    TENANT_MEMBERS {
        uuid tenant_id "guarda de vinculo"
        uuid user_id "qualquer membership => DELETE recusado"
    }
    OPERATORS ||--o{ ADMIN_AUDIT : "trilha com p_actor"
    AUTH_USERS ||--|| PROFILES : "convite novo cria profile via trigger (premissa S-I2)"
    AUTH_USERS ||--o{ ADMIN_AUDIT : "requested/cancelled por alvo"
    AUTH_USERS ||--o{ TENANT_MEMBERS : "vinculo bloqueia exclusao"
    TENANTS }o--|| AUTH_USERS : "owner bloqueia exclusao"
```

> Nenhuma migração de tabelas: `016` (§5.2) contém só grants/policies mínimos. A fila de pendentes continua derivada (`max(requested)` sem cancel posterior, `profiles` presente, sem tenant vivo — `0078:285-370`), sem estado próprio novo.

### 5.2 Migration aditiva `016` — conteúdo exigido (condicionada a RF-01)

**Numeração confirmada sem colisão**: `backend/migrations/` contém hoje `001`..`015` (última: `015_control_plane_recovery_codes.sql`); **`016_control_plane_admin_invites.sql` está livre** e é o nome congelado desta SPEC. Aditiva e idempotente no padrão da `014` (blocos guardados por `to_regclass`, `DROP POLICY IF EXISTS` antes de `CREATE POLICY`), aplica somente onde o catálogo legado existe; em topologia separada é no-op efetivo e os grants de staging vivem na fixture do IT (molde `014`). Contém **somente grants/policies mínimos** — nenhuma função nova (reserva B), nenhum dado, nenhuma edição de `001..015` ou de `supabase/migrations/**`. A lista final por tabela é a saída do spike S-I1 (RF-01); antes dele, esta SPEC fixa o envelope máximo:

| Alvo | Conteúdo exigido | Fonte / motivo |
|---|---|---|
| `auth.users` | `GRANT USAGE ON SCHEMA auth` + `SELECT` (resolve por e-mail e existência por id na continuação §5.4); policy `FOR SELECT` ao papel só se o catálogo a admitir — se nenhum canal SQL concedível existir, RF-01 reporta bloqueio de ops e D-04/A volta como achado (híbrida REST só com HITL novo, nunca fail-open) | `0080:84-89,97-100`; RESEARCH §3.6, P-I1/P-E2 |
| `public.profiles` | `SELECT` (record exige alvo em `profiles`, `0078:169-174`; derivação de pendente já lê) | `0078` record passo 2 |
| `public.admin_audit` | `SELECT, INSERT` — já concedidos pela `014`; `016` **não** amplia além do necessário se a `014` já cobre (idempotência por re-grant é inócua, grant novo não) | `014:62-67`; trilha `p_actor` |
| `public.tenants` / `public.tenant_members` | `SELECT` — já concedidos pela `014`; guarda de vínculo do cancel (`0081:61-70`) lê sem escrever | `014:42-55` |
| Sem `BYPASSRLS`, sem superuser | Nenhum `ALTER ROLE`; nenhum caminho fora de `SET LOCAL ROLE`; `service_role` de banco nunca é papel de request | ADR §13; RESEARCH R-I5/R-I6 |
| **Fallback de ops (binário)** | **Se nenhum canal concedível ler `auth.users` sob o papel (P-I1/P-E2 falso), RF-01 para e reporta bloqueio de ops com evidência crua; nenhum adapter nasce, nenhum contorno silencioso** | RF-01; ADR §11 Q-01 |

### 5.3 Interface congelada — contrato v1 aditivo (2 rotas novas)

Envelope vigente: `{version:'v1', data}` no sucesso e `{version:'v1', error, field?}` no erro (`strictObject`, molde `admin-writes.controller.ts:51-103` e schemas em `backend/libs/shared-contracts/src/v1/index.ts` — nenhum schema existente é editado; acréscimos ao fim do arquivo, reexportados por `frontend/src/contract/v1.ts`). Os nomes de fio do v1 no miolo seguem a forma legada observável (`userId`/`state`, `ok`).

| # | Rota (controller `admin/writes`) | Guard (ordem) | Request `strictObject` (sem campo de dono) | `data` em 200 | Erros nomeados |
|---|---|---|---|---|---|
| 1 | `POST /admin/writes/invites` | `InviteThrottleGuard` → `AuthGuard` → `RolesGuard('super_admin')`, sem `AllowMfaPending` | `{email}` (string ≤254, pattern da borda `core.ts:146-148` no domínio) | `{userId, state}` com `state ∈ {invited, existing}` — equivalente a `core.ts:240` | 400 `admin-invite-invalid-request` campo `email`; 429 `invite-rate-limited` + `Retry-After` (throttle; cota pré-check); 500 `admin-invite-failed` (resolução/record/cota-erro); `[Q-04]` cota no record e falha do provider ao convidar |
| 2 | `DELETE /admin/writes/invites/:userId` | `AuthGuard` → `RolesGuard('super_admin')`, sem throttle, sem `AllowMfaPending` | sem corpo; `:userId` UUID validado na borda (400 campo `userId`) | `{ok: true}` — equivalente a `core.ts:270` | 409 `invite-not-pending` (vinculado, 0 escrita/0 delete); 500 `admin-invite-failed` (sem pendência sem cancel posterior, cancel com erro, delete falho não-not-found) |

**Observáveis declarados**: POST reutiliza a semântica da borda (novo ⇒ `invited`, existente/soft-delete/banido conforme §5.4); DELETE usuário ausente no Auth ⇒ 200 idempotente (`core.ts:262-270`). A rota legada `POST /admin/writes/invite-cancellations` (só-trilha, `data: boolean`, `false`⇒200 com 0 escrita) **não muda** nesta fatia: fica legada e declarada, fora do caminho do botão (RF-12/Q-05). Células `[Q-04]` só fecham com o registro de RF-05; nenhuma outra célula reabre sem novo ADR.

### 5.4 Atomicidade, fluxos e trilha (reserva B + port Auth)

**POST convite** (ordem da borda `core.ts:167-241`, com a fronteira partida declarada — Auth não entra em TX PG):

| Passo | Onde | Efeito |
|---|---|---|
| 1. Throttle | Guard pré-auth em memória, só POST, chave IP da fonte `x-forwarded-for[0]` → `x-real-ip` → `unknown` (`index.ts:81-101`) | 11º/min ⇒ 429 + `Retry-After` da janela 60s, 0 escrita |
| 2. Gate | `AuthGuard`+`RolesGuard` (§3) | Negação nomeada, adapter/port não chamados |
| 3. TX1 (leitura) | Sob `SET LOCAL ROLE`: resolve replicado de `0080` (`lower(email)=lower(btrim)`, `deleted_at IS NULL`, `ORDER BY created_at,id LIMIT 1` — erro ⇒ 500, nunca `null` disfarçado) + cota `20 − count(actor, requested, 1h)` (`0078:107-120,130-149`) | Leitura pura; soft-deleted não resolve (convida como novo), banido resolve (`existing`) |
| 4. Invite | Port Auth `inviteUserByEmail(email)` **só se não resolveu**, com `service_role` do adapter | Escrita no provider; falha ⇒ `[Q-04]` 502/500 nomeado, 0 trilha |
| 5. TX2 (trilha) | Advisory lock por ator (`admin-invites:record:<p_actor>`) cobrindo rechecagem: alvo em `profiles` senão falha; tenant vivo do alvo ⇒ no-op; retry (ator,alvo) <60min sem cancel posterior ⇒ no-op mesmo com cota esgotada; cota ≥20 ⇒ `[Q-04]`; senão INSERT `admin_audit(actor=p_actor, target, tenant=NULL, action='other', reason='tenant_onboard_invite_requested')` (`0078:156-225`) | 1 trilha ou no-op declarado; lock fecha a corrida de 21 (`0078:57-60`, DV-06) |
| 6. Compensação | TX2 falhou **e** usuário criado neste pedido ⇒ port `deleteUser(userId)` best-effort; pré-existente nunca apagado (`core.ts:214-237`) | Órfão residual é observável (R-I1), nunca varrido em silêncio |
| 7. Retorno | — | 200 `{userId, state: created ? 'invited' : 'existing'}` |

**DELETE exclusão** (RPC-primeiro fail-closed `core.ts:243-271` + continuação D-03):

| Passo | Onde | Efeito |
|---|---|---|
| 1. Gate + valida UUID | `AuthGuard`+`RolesGuard`; `:userId` malformado ⇒ 400 campo `userId` | 0 escrita |
| 2. TX cancel | Advisory lock **mesma chave da fatia 3** (`admin-writes:cancel:<target>`, `admin-writes.repository.ts:276-278`): vinculado (owner ou qualquer membership) ⇒ exceção nomeada 409, 0 escrita; pendente ⇒ INSERT `tenant_onboard_invite_cancelled` com `p_actor` ⇒ `true`; sem pendência ⇒ `false` (`0081:44-101` replicado) | Trilha de cancelamento é contrato cruzado (reason literal) |
| 3. Decisão | `true` ⇒ segue ao delete. `false` **com** cancel posterior ao último `requested` e alvo sem vínculo ⇒ continuação (retry pós-cancel-parcial, D-03): segue ao delete **sem** nova trilha. `false` sem cancel posterior ⇒ 500 `admin-invite-failed`, 0 delete (paridade `core.ts:260`) | Um produtor por fato; detecção provada em RF-04 |
| 4. Delete | Port `deleteUser(userId)`: ausente ⇒ 200 idempotente; outro erro ⇒ 500 nomeado **com o cancel já gravado, sem rollback** (janela declarada §4) | Usuário some do Auth; retry cai no passo 3-continuação |
| 5. Retorno | — | 200 `{ok:true}` |

O port Auth (`inviteUserByEmail`/`deleteUser`) é interface de domínio implementada só em `adapters/auth`; aplicação o invoca via port, HTTP/domain nunca importam o cliente concreto nem leem o segredo. Provider sem os equivalentes ⇒ RF-02 refuta e o desenho volta como achado — nenhuma superfície é inventada nesta SPEC.

---

## 6. Event Model, Integrations & Messaging Isolation

**N/A — com motivo**: o ADR não registra evento de domínio, tópico, fila, outbox, broker, storage ou Edge nova (`ADR.md` §8). As integrações novas são HTTP síncrona v1 e a chamada admin do provider de Auth pelo port confinado; Edge `admin-invite-user`, RPCs legadas e a lista derivada de pendentes seguem intocadas pelo período de transição. Os reasons literais de trilha (`tenant_onboard_invite_requested`/`_cancelled`) são contrato cruzado com a derivação de pendentes e não mudam de nome.

---

## 7. Invariants & Property-Based Testing (PBT)

### 7.1 Invariantes de entidade / contrato

| Entidade | Propriedade (invariante) | Verificação executável |
|---|---|---|
| Contrato v1 | 2 pares `strictObject` aditivos sob envelope `v1`; 0 schema existente editado; campo de dono/extra ⇒ 400 nomeando antes de qualquer escrita | spec de contrato + `git diff` de `v1/index.ts` só adições (RF-06) |
| Resolução | Erro de leitura resolve ⇒ 500 nomeado, nunca `null`⇒convite; soft-deleted convida como novo, banido é `existing` sem duplicar | IT PG/Auth real (RF-02, RF-08) |
| Convite→record | Convite novo só registra se `profiles` existe no mesmo catálogo; sem profile ⇒ compensa o órfão criado e 500 nomeado, pré-existente intacto | spike S-I2 + IT com falha forçada (RF-02, RF-08) |
| Idempotência | Retry (ator,alvo) <60min sem cancel posterior ⇒ mesmo `userId`, `state: existing`, 0 usuário novo, 0 trilha nova — inclusive com cota esgotada; cancelado e reconvidado grava de novo | IT PG real (RF-08) |
| Cota | Nunca >20 trilhas `requested` do ator na janela de 1h, inclusive com 2 sessões concorrentes (lock por ator); cancelar não devolve cota | IT com 2 sessões (RF-09) |
| Throttle | 11º POST/min/IP (inclusive sem auth) ⇒ 429 + `Retry-After` antes do gate; DELETE nunca é throttled; estado só em memória | IT/spike S-I3 (RF-03, RF-09) |
| Exclusão | Delete no Auth só após cancel `true` ou continuação válida (§5.4); vinculado ⇒ 409 com 0 escrita/0 delete e vínculo intacto; ausente ⇒ 200 | IT PG/Auth real (RF-04, RF-10) |
| Retry parcial | Cancel ok + delete falho ⇒ retry completa só o delete: usuário fora do Auth, exatamente 1 trilha de cancelamento no total | IT com falha injetada (RF-04, RF-10) |
| Trilha | `requested`/`cancelled` com `actor_id = p_actor`, `action='other'`, `tenant_id` nulo, reason literal, 0 PII | consulta à fixture nos ITs (RF-08, RF-10) |
| Autorização | `super_admin`+MFA ⇒ 200 nas 2 rotas; sem papel/MFA pendente/sem Bearer ⇒ negação nomeada com **0 escrita e 0 chamada ao port** | spec 2 donos (RF-11) |
| Segredo | `service_role` só em env no servidor dentro de `adapters/auth`; 0 segredo/e-mail/token/`sub` em bundle, retorno, log ou comentário | grep + varredura de logs/respostas (NFR-02) |
| Fronteira | `admin-invites/domain` importa 0 `@nestjs/*`, 0 drizzle, 0 `pg`, 0 SQL, 0 tipos/cliente Supabase; outro módulo importa `admin-invites` só `public/` | teste de fronteira + `check-boundaries` (NFR-01) |

### 7.2 Invariantes de workflow

- **Spikes primeiro**: S-I1..S-I4 (RF-01..RF-04) executam antes de contrato/módulo nascerem; vereditos binários registrados — spike que refuta volta como achado ao ADR, nunca vira palpite.
- **Mapa Q-04 antes do contrato**: RF-05 fecha as células `[Q-04]` de §5.3 com decisão HITL registrada; sem registro, RF-06 não congela esses códigos.
- **TDD**: todo ticket escreve e roda o teste antes da implementação; nenhum teste é removido sem substituta nomeada.
- **HITL**: branch, implementação, PR, merge, cutover do botão e destino da rota só-trilha são eventos humanos; `ADR.md` segue `proposed`.
- **Interface congelada**: mudança de rota/envelope, semântica de retry, replica, port, gate, throttle, lock ou trilha exige novo ADR com `superseded-by` ou adendo no índice.
- **Fail-closed**: gate negou ⇒ adapter/port não abrem; erro de resolução ⇒ 500 (nunca convite por `null`); campo proibido ⇒ 400 sem escrever; resíduo inesperado ⇒ 500 nomeado (nunca stack/provider cru).
- **Rollback aditivo**: desativar rotas e devolver o botão à rota só-trilha sem deletar substituta, contrato, client HTTP ou migration `016`; `supabase/` só sai com 0 referências.
- **Divergências declaradas**: retry que completa o delete onde a borda travava em 500 (DV-06), corrida de cota fechada por lock (DV-06), `false` do cancel só-trilha (200) distinto do `false` do DELETE de exclusão (500 sem cancel posterior), `invite-not-pending` em 409 vs 500 achatado da borda, e golden BLOQUEADO não são corrigidos por implementação silenciosa.

### 7.3 Restrições de geração (dados de teste)

| Campo | Tipo | Restrição | Objetivo / fonte |
|---|---|---|---|
| `email` | texto | string ≤254, pattern `^[^\s@]+@[^\s@]+\.[^\s@]+$`; descartável de staging, proibido e-mail real | `core.ts:136,146-148` |
| `userId` (path) | uuid | pattern UUID da borda; mira o convidado pendente da fixture | `core.ts:137,150-152` |
| `p_actor` | uuid | igual a `Principal.sub` do operador de teste; fixture A `super_admin`+MFA, B sem papel ou MFA pendente | D-04/D-05; RESEARCH §5 |
| Janela de cota | contagem | 20 `requested`/ator/1h na trilha; cancelar não devolve | `0078:107-120,145-147` |
| Janela de throttle | contagem | 10 POST/IP/60s em memória, pré-auth, só POST | `index.ts:81-101` |
| Retry 60min | instante | `(ator, alvo)` <60min sem cancel posterior ⇒ no-op | `0078:189-212` |
| Campos proibidos | — | ausentes em request válido; proibidos no schema | NFR-01 do PRD; §3 |

---

## 8. Requisitos Funcionais e Não Funcionais (rastreáveis ao ADR/PRD/RESEARCH)

### 8.1 Requisitos

| ID | Origem (ADR/PRD/RESEARCH) | Requisito | Evidência executável |
|---|---|---|---|
| **RF-01** | `ADR.md` §11 Q-01; RESEARCH §9 S-I1, §8 P-I1/P-I5, §7 R-I6; PRD PRE-01/PRE-05 | **Spike S-I1 executável como primeira task, com critério binário**: em staging local descartável, sob `SET LOCAL ROLE control_plane_app_role`, executar as réplicas de resolve/quota/record/cancel (§5.4) e listar linhas produzidas em `auth.users`/`admin_audit`/`profiles` (contagem, ator, reason) + grants mínimos necessários (base da `016`). Critério binário registrado: um canal concedível lê `auth.users` e as réplicas produzem as linhas do legado com `p_actor` ⇒ destrava RF-07/RF-08/RF-10; **nenhum canal concedível ⇒ bloqueio de ops reportado com evidência crua e a fatia para** (nunca `BYPASSRLS`, superuser ou resolve fail-open) | SQL/IT em PG real descartável; veredito + lista final de grants registrados sem DSN/segredo |
| **RF-02** | `ADR.md` §11 Q-02; RESEARCH §9 S-I2, §8 P-I2/P-I3, §7 R-I7; PRD PRE-02/PRE-08 | **Spike S-I2 executável** (após RF-01): com o Auth real local, pela superfície que o port usaria (`service_role` confinado ao backend): convidar e-mail novo e existente, conferir `profiles` criado pelo trigger no mesmo catálogo, excluir pendente e excluir ausente distinguindo não-encontrado. Critério binário: invite⇒profile⇒record fecha e delete distingue ausente ⇒ paridade convite→profiles→record sai de premissa e o desenho de §5.4 está confirmado; qualquer elo falho volta como achado antes de RF-08/RF-10 | IT em PG/Auth real local; estados antes/depois registrados; nenhuma superfície de provider afirmada sem esta prova |
| **RF-03** | `ADR.md` §11 Q-03; RESEARCH §9 S-I3, §8 P-I4, §7 R-I10; PRD PRE-07 | **Spike S-I3 executável**: protótipo do throttle 10/min/IP no Nest atrás do IP/proxy do staging — rajada pré-auth (sem token) e pós-gate no POST, conferindo 429 + `Retry-After` e a não-contagem do DELETE, com a fonte de IP (`x-forwarded-for[0]`→`x-real-ip`) observada. Critério binário: 11º POST/min do mesmo IP ⇒ 429 pré-gate e DELETE livre ⇒ desenho de §5.3 confirmado; IP errado/sem proxy confiável ⇒ achado de topologia registrado (P-E2) antes de RF-09 | IT/HTTP em staging local; contagem e headers registrados |
| **RF-04** | `ADR.md` §11 Q-03, §4 linha 4; RESEARCH §9 S-I4, §2.3.4, §5 cenário 11; PRD PRE-08 | **Spike S-I4 executável** (após RF-02): em fixture, cancelar com sucesso + delete falho injetado + retry, sob a semântica congelada de §5.4 (continuação só-delete), conferindo estado final do Auth e da trilha (exatamente 1 cancelamento). Critério binário: retry remove o usuário remanescente sem 2ª trilha e sem vínculo ⇒ continuação provada; detecção de cancel posterior impossível ou ambígua ⇒ achado volta ao ADR antes de RF-10 | IT PG/Auth real com falha injetada; contagens antes/depois por passo |
| **RF-05** | `ADR.md` §11 Q-04; RESEARCH §2.3.5, §4.3 mapa, §4.4; PRD RF-02/M6/M7 | **Fechar o mapa fino Q-04 como decisão HITL registrada antes do contrato**: (i) cota esgotada dentro do record ⇒ 429 nomeado ou 500; (ii) falha do provider ao convidar ⇒ 502 ou 500 nomeado; (iii) os dois 429 (throttle vs cota) com código único ou distinto; (iv) `Retry-After` da cota piso 60s ou calculado; (v) confirmar 409 `invite-not-pending` para vinculado no DELETE proposto em §5.3. Critério binário: registro com os 5 itens nomeados e dono ⇒ RF-06 congela §5.3; sem registro, RF-06 não fecha os códigos `[Q-04]` — nunca resolver por palpite nem copiar o achatamento da borda em silêncio | registro da decisão (PRD §14/ADR adendo ou artefato da task) citado na task RF-06 |
| **RF-06** | `ADR.md` §4 linhas 1–2, §8; PRD RF-01/RF-03/NFR-01; RESEARCH §4.1–§4.3 | Contrato v1 aditivo: 2 pares request/response `strictObject` sob envelope `version:'v1'` + `data` em `backend/libs/shared-contracts/src/v1/index.ts` (reexport `frontend/src/contract/v1.ts`) — `adminInviteRequest {email}` → `data {userId, state}`, deleção → `data {ok:true}` (§5.3, códigos `[Q-04]` conforme RF-05); **nenhum schema existente editado** (o cancel só-trilha `adminInviteCancellation*` fica byte-a-byte); campo de dono/extra ⇒ 400 nomeando | spec de contrato: schemas parseiam, proibidos rejeitados nomeando, `git diff` de `index.ts` só adições |
| **RF-07** | `ADR.md` §4 linhas 5–7, §8; PRD NFR-02/NFR-03; RESEARCH §4.3 A, §4.4 A | Módulo backend `admin-invites` irmão de `admin-writes` no padrão das fatias 1–4 (`domain/` puro -> `application/` -> `adapters/{http,pg,auth}` -> `public/`; controller fino sob `admin/writes` com `POST invites` e `DELETE invites/:userId`, guards de §3, throttle guard só no POST, filtro de erros nomeados, facade em `public/`, registro no `app.module.ts`) **e** migration `016` (§5.2, lista de RF-01) **e** port Auth de domínio (`inviteUserByEmail`/`deleteUser`) com adapter lendo o segredo só de env no servidor (ausente ⇒ fail-closed) | spec de módulo/exports + `check-boundaries` + IT de migration (aplicar 2×, catálogo confere, 0 `BYPASSRLS`); `git diff` sem `001..015`/`supabase/migrations/**` |
| **RF-08** | `ADR.md` §4 linhas 5–6; PRD RF-01/RF-02/M4; RESEARCH §3.1, §5 cenários 1–3,7 | POST convite completo (§5.4): resolve replicado de `0080` (erro⇒500, nunca fail-open), convite no Auth via port só se não resolveu, record TX2 com lock por ator (profiles exigido, tenant vivo no-op, retry 60min no-op, cota `[Q-04]`), compensação do órfão criado, retorno `{userId,state}`; retry de existente não cria 2º usuário; soft-deleted convida como novo, banido é `existing` | IT PG/Auth real local (2 donos, falha de record injetada): estado Auth + trilha + retorno conferem com `core.ts:167-241` |
| **RF-09** | `ADR.md` §4 linha 7; PRD RF-02/M7; RESEARCH §3.3, §5 cenários 4–6 | Cota+throttle completos: cota durável 20/h por operador com lock por ator no record (2 sessões nunca >20 trilhas na janela — divergência DV-06 declarada), 429 + `Retry-After` nos dois limites com os códigos de RF-05, retry idempotente com cota esgotada não vira 429, cancelar não devolve cota; throttle em memória 10/min/IP pré-auth só no POST (DELETE livre), reutilizando o padrão `LoginThrottle` | IT PG/Auth real: rajada por IP, esgotamento por ator, corrida com 2 sessões e headers conferidos |
| **RF-10** | `ADR.md` §4 linhas 2–4; PRD RF-03/RF-04/M4; RESEARCH §3.2, §5 cenários 8–11 | DELETE cancel+delete completo (§5.4): cancel TX com a mesma chave de lock da fatia 3 (legado replicado, nunca `0078` superado), vinculado ⇒ 409 com 0 escrita/0 delete/vínculo intacto, delete só após `true` ou continuação pós-cancel-parcial sem vínculo (retry sem 2ª trilha), ausente no Auth ⇒ 200, sem-pendência sem cancel posterior ⇒ 500 nomeado 0 delete, delete falho ⇒ 500 com cancel gravado | IT PG/Auth real (falha injetada no delete): ordem cancel→delete, contagens de trilha e ausência no Auth conferidas |
| **RF-11** | `ADR.md` §4 linhas 5–7; PRD M5/M6/NFR-03; RESEARCH §4.3–§4.4, §5 cenários 12–14 | Autorização 2 donos e erros nomeados nas 2 rotas: A `super_admin`+MFA ⇒ 200; B sem papel ⇒ 403 `operator-not-admin`; MFA pendente ⇒ 403 `operator-mfa-required`; sem Bearer ⇒ 401 (POST conta throttle antes); campo proibido ⇒ 400 nomeando; todos os casos `[Q-04]` conforme RF-05; negações com 0 invite/delete/trilha **e 0 chamada ao port**; nenhum corpo/log com e-mail, token, `sub`, segredo ou detalhe do provedor | spec 2 donos + varredura de respostas/logs; contagens idênticas nas negações |
| **RF-12** | `ADR.md` §4 linhas 1/3, §11 Q-05; PRD RF-05/RF-06/M8; RESEARCH §4.2 A, §3.5 | Frontend mínimo decidido: (a) botão de cancelar atual (`handleCancelInvite`, `internal-tenants-page.tsx:106-121`) passa a chamar o DELETE novo via client HTTP v1 (`internal-writes.http.ts`/`internal-http`), preservando confirmação, feedback `inviteCanceled`, reload de lista+cota e estados da tela; (b) texto de consequência do diálogo revisto para declarar a exclusão da conta — **só com o registro HITL de Q-05** (sem ele a task para no item texto, sem inventar redação); (c) rota só-trilha `POST /admin/writes/invite-cancellations` e seu mapeamento em `internal-writes.http.ts:127-136` **intocados e declarados legados** — destino/remoção em fatia própria; (d) **nenhuma UI de convidar nova** (D-02); specs existentes do cancel só-trilha seguem verdes | specs do client/página verdes; `grep` mostra botão no DELETE novo e 0 referência nova a `invite-cancellations` na página; `git diff` sem a rota legada, sem tela nova e sem string literal nova fora das chaves i18n existentes |
| **RF-13** | `ADR.md` §7; PRD RF-05/RF-06/M8, checklist §12; RESEARCH §5 cenário 15 | Smoke em browser real (staging local): convidar e-mail descartável via API autenticada ⇒ aparece na seção de pendentes existente; excluir pelo botão migrado ⇒ sai da lista **e** usuário conferido ausente no Auth (leitura no provider/fixture); cota excedida em fixture ⇒ 429; 2º operador negado na API e na tela com 0 escrita; **0 401 em página limpa; console 0 ERROR/WARN; 375/1280** na tela tocada (tenants); QA reexecuta após integração; **D-06 golden BLOQUEADO**; **E2 aberto** | registro de smoke com Network/Console + conferência da ausência no Auth + contagens; checklist do PRD §12 marcado só com execução |
| **NFR-01** | `ADR.md` §4/§8; PRD NFR-02/M10 | Fronteira de domínio: `admin-invites/domain/` sem Nest/Drizzle/driver `pg`/SQL/tipos ou cliente Supabase; módulo expõe só `public/`; ports só para PG e provider Auth externos; nenhum outro módulo importa adapter | `grep` no `domain/` ⇒ 0; spec de fronteira + `check-boundaries` verdes |
| **NFR-02** | `ADR.md` §4/§13; PRD NFR-03/M6 | Segurança sem PII e segredo confinado: `service_role` só via env no servidor dentro de `adapters/auth` (grep revisado: 0 no frontend/bundle/client); 0 e-mail/token/`sub`/segredo/detalhe do provedor em retorno, log ou comentário; 0 claim forjada, 0 RPC `public` chamada, 0 resolve fail-open; `strictObject` rejeita proibido antes de qualquer escrita; fail-closed com erro nomeado | varreduras de bundle/respostas/logs + grep de `service_role`/`request.jwt`/`set_config` no módulo e no frontend tocado |
| **NFR-03** | `ADR.md` §5/§7; PRD NFR-05, PRE-10 | Afirmação limitada: **golden D-06 BLOQUEADO** sem baseline; E2 = staging local com contas/e-mails descartáveis e limpeza; **topologia/grants (P-E2) e grants da `016` pendentes de ops declarados**; **0 afirmação de isolamento em produção** em SPEC, handoff, código ou comentário | redação revisada; rótulo BLOQUEADO no artefato de paridade; `git diff` sem config/policy/grant de produção |
| **NFR-04** | `ADR.md` §7; PRD NFR-04/M9 | Qualidade e rastreabilidade: backend `test:run`/`test:gate`/`typecheck`/`build` 0; raiz `test:run`/`typecheck`/`check:internal` 0; `check-adr` 37/37; `runPrdChecks` `ok=true` (PRD-01/ADR-01/ADR-02 PASS); spec-gate 9/9; tasks-gate 9/9; AF-12 com comentário por gate quando executado | comandos de §8.3/§9 executados pelos agentes responsáveis; handoff com saídas cruas |

### 8.2 BDD por requisito (sucesso / falha / borda)

| Req. | Sucesso | Falha | Borda |
|---|---|---|---|
| RF-01 | Canal concedível + réplicas fiéis sob o papel ⇒ lista da `016` registrada | Nenhum canal lê `auth.users` ⇒ **bloqueio de ops registrado e fatia parada**, sem contorno | `auth.uid()` nulo não produz trilha extra com ator nulo (P-I5 conferido linha a linha) |
| RF-02 | Invite novo ⇒ profile ⇒ record; existente sem duplicar; delete distingue ausente | Provider não dispara trigger ou não distingue ausente ⇒ achado volta ao ADR antes de RF-08 | Soft-deleted convida como novo; banido resolve `existing` |
| RF-03 | 11º POST/min/IP ⇒ 429 pré-gate com `Retry-After`; DELETE livre | IP observado errado (proxy) ⇒ achado P-E2 registrado, desenho não fecha por palpite | Batida sem auth conta no throttle, mas nada escreve |
| RF-04 | Retry pós-parcial remove o usuário sem 2ª trilha de cancel | Detecção de cancel posterior ambígua ⇒ achado antes de RF-10 | Alvo que ganhou vínculo entre cancel e retry ⇒ recusa, 0 delete |
| RF-05 | 5 itens Q-04 registrados com dono ⇒ contrato fecha | Sem registro ⇒ RF-06 não congela os códigos `[Q-04]` | Decisão registra também o que **não** muda (409 vinculado proposto) |
| RF-06 | 2 schemas parseiam sob envelope v1; cancel só-trilha intocado | Campo de dono aceito ou schema existente editado | `state` fora do enum é rejeitado pelo schema de resposta |
| RF-07 | Módulo registrado, só `public/`, `016` idempotente, port fail-closed sem env | Import lateral, segredo fora do adapter ou grant amplo/`BYPASSRLS` na `016` | Topologia separada: `016` no-op guardado, fixture do IT carrega os grants |
| RF-08 | Novo ⇒ `invited` + 1 trilha + pendente; retry ⇒ `existing` sem duplicar | Record falho após criar ⇒ compensa só o órfão criado + 500 nomeado | Tenant vivo do alvo ⇒ record no-op sem consumir cota (paridade `0078`) |
| RF-09 | Cota esgotada ⇒ 429; corrida ⇒ ≤20 trilhas; throttle só POST | Confundir limite por IP com limite por operador, ou devolver cota no cancel | Retry idempotente com cota esgotada **não** vira 429 |
| RF-10 | Pendente ⇒ cancel antes, delete depois, 200 `{ok:true}` | Vinculado ⇒ 409 0 delete; delete falho ⇒ 500 com cancel gravado (sem rollback fictício) | Já excluído (cancel posterior) ⇒ continuação 200 sem nova trilha |
| RF-11 | Matriz A/B nomeada com 0 escrita e 0 chamada ao port nas negações | 200 para B/MFA pendente; erro ecoando e-mail ou detalhe do provedor | Sem Bearer no POST ⇒ throttle conta antes do 401, nada escreve |
| RF-12 | Botão exclui de verdade sob a mesma confirmação; estados preservados | Botão ainda na rota só-trilha, ou texto de exclusão sem HITL de Q-05 | Rota legada segue respondendo para seus consumidores atuais (specs verdes) |
| RF-13 | Smoke visível ponta a ponta; usuário conferido fora do Auth | 401 em página limpa, console sujo ou convidado que não aparece/some | 375/1280 na tela de tenants sem quebra de layout |
| NFR-01 | Domínio puro; só `public/` expõe | Import de Nest/`pg`/SQL/cliente Supabase no domínio | Port único por dependência externa (PG, Auth) |
| NFR-02 | Erros/logs só com rótulo nomeado; segredo só no adapter | E-mail/`sub`/detalhe do provedor em mensagem; claim montada; resolve fail-open | 429/409 sem ecoar entrada nem `Retry-After` errado |
| NFR-03 | Handoff rotula E1, D-06 BLOQUEADO, E2/P-E2 abertos | Frase de isolamento em produção ou golden afirmado | Fixture descartável com limpeza ao final |
| NFR-04 | Suites e checks verdes após execução real | Resultado reivindicado sem execução ou FAIL omitido | ADR-01 destravado por esta SPEC+TASKS (fontes do RESEARCH já ≥2, §13.3) |

### 8.3 Aceite executável (comando + saída esperada)

> **Nenhum comando de RF/NFR foi executado neste batch.** Os comandos reproduzem PRD §9 e ADR §7 como **critérios de aceite da fatia**. Arquivos ainda inexistentes são alvos planejados, não fatos.

| Req. | Comando | Saída esperada (após execução pelos agentes responsáveis) |
|---|---|---|
| RF-01 | IT/SQL em PG real descartável: réplicas §5.4 sob `SET LOCAL ROLE` + inspeção de `auth.users`/`admin_audit`/`profiles` (sem DSN no repo) | Veredito binário: concedível+fiéis ⇒ lista da `016`; não concedível ⇒ relatório de bloqueio de ops, fatia parada |
| RF-02 | IT PG/Auth real local: invite novo/existente via superfície do port + leitura de `profiles` + delete pendente/ausente | Invite⇒profile⇒record fecha; delete distingue ausente; estados registrados |
| RF-03 | HTTP em staging: rajada 11 POST/min (sem auth e autenticada) + DELETE avulso, lendo status/headers | 429 pré-gate com `Retry-After` no POST; DELETE nunca throttled; fonte de IP registrada |
| RF-04 | IT com falha injetada: cancel ok → delete falha → retry; contagens de trilha e presença no Auth por passo | Retry completa só o delete; exatamente 1 trilha de cancelamento |
| RF-05 | Leitura do registro de decisão Q-04 (PRD §14/adendo/artefato da task) | 5 itens nomeados com dono; células `[Q-04]` de §5.3 substituídas pelos códigos escolhidos |
| RF-06 | `grep -n "adminInvite" backend/libs/shared-contracts/src/v1/index.ts` + spec de contrato | 2 pares aditivos `strictObject`; proibidos ⇒ 400 nomeando; diff só adições; schemas do cancel intocados |
| RF-07 | IT de migration `016` 2× em PG real + inspeção de catálogo/ACL + spec de exports + `node backend/scripts/check-boundaries.mjs` | Idempotente; grants mínimos da lista RF-01; 0 `BYPASSRLS`; módulo só `public/`; sem env do provider ⇒ port falha fechado |
| RF-08 | IT PG/Auth real POST: novo, retry <60min, soft-deleted, banido, record falho injetado (novo e existente) | Retorno/trilha/Auth fiéis a `core.ts:167-241`; compensação só do órfão criado |
| RF-09 | IT PG/Auth real: esgotar cota (20+1), corrida 2 sessões, rajada de IP, cancelar e reconvidar | 429 + `Retry-After` nos dois limites; ≤20 trilhas sob corrida; cancelar não devolve cota |
| RF-10 | IT PG/Auth real DELETE: feliz, vinculado (owner e member), sem pendência, retry pós-parcial, já ausente, delete falho | Ordem cancel→delete; 409 vinculado 0 delete; continuação sem 2ª trilha; ausente 200 |
| RF-11 | Spec 2 donos nas 2 rotas + leitura de corpos/logs forçando cada erro | 200/401/403/400/409/429/500 nomeados conforme RF-05; 0 escrita e 0 chamada ao port nas negações; 0 PII |
| RF-12 | Specs do client DELETE + `grep` do botão/rota legada + `npm run check:internal` (raiz) | Botão no DELETE novo; rota só-trilha intocada; telas/estados intactos; 0 UI de convidar nova |
| RF-13 | `bash scripts/start-dev.sh` + migrate `016` em staging + browser real (convidar via API, excluir pelo botão, 2º operador) em 375/1280 | Convite aparece/some em pendentes; usuário ausente do Auth conferido; 0 401 em página limpa; console limpo |
| NFR-01 | `grep -rn "@nestjs\|drizzle\|from 'pg'\|SQL\|supabase" backend/apps/control-plane/src/admin-invites/domain/` + spec de fronteira | 0 imports proibidos; fronteira verde |
| NFR-02 | `grep -rni "service_role\|request.jwt\|set_config" backend/apps/control-plane/src/admin-invites/ frontend/src/internal/` revisado + varredura de bundle/logs | Segredo só em env no adapter do servidor; 0 claim/PII; erros só com rótulo |
| NFR-03 | Leitura do handoff + `git diff` em config/policy de produção | D-06 BLOQUEADO, E2/P-E2 abertos rotulados; 0 afirmação de isolamento em produção |
| NFR-04 | `node .agents/skills/adr-authoring/scripts/check-adr.mjs <ADR.md>` + `runPrdChecks` canônico + backend test:run/test:gate/typecheck/build + raiz test:run/typecheck/check:internal | 37/37; `ok=true` PRD-01/ADR-01/ADR-02 PASS; suites 0 falhas **após execução** |

### 8.4 Rastreabilidade SPEC → TASKS

| Requisito da SPEC | Task ID em `TASKS.md` | Seção da task |
|---|---|---|
| RF-01 | RF-01 | `### RF-01 — Spike S-I1: réplicas sob SET LOCAL ROLE e canal de auth.users` |
| RF-02 | RF-02 | `### RF-02 — Spike S-I2: invite→profiles→record e delete no Auth real local` |
| RF-03 | RF-03 | `### RF-03 — Spike S-I3: throttle pré-auth no Nest atrás do IP do staging` |
| RF-04 | RF-04 | `### RF-04 — Spike S-I4: retry pós-cancel-parcial só completando o delete` |
| RF-05 | RF-05 | `### RF-05 — Mapa fino Q-04: decisão HITL registrada antes do contrato` |
| RF-06 | RF-06 | `### RF-06 — Contrato v1 aditivo: schemas de convite e deleção (D-02/D-03)` |
| RF-07 | RF-07 | `### RF-07 — Módulo admin-invites: esqueleto, guards, port Auth e migration 016` |
| RF-08 | RF-08 | `### RF-08 — POST convite: resolve, invite via port, record e compensação` |
| RF-09 | RF-09 | `### RF-09 — Cota 20/h com lock por ator e throttle 10/min só no POST` |
| RF-10 | RF-10 | `### RF-10 — DELETE cancel+delete: RPC-primeiro, continuação e guarda de vínculo` |
| RF-11 | RF-11 | `### RF-11 — Autorização 2 donos e erros nomeados sem PII` |
| RF-12 | RF-12 | `### RF-12 — Frontend: botão migrado ao DELETE, rota só-trilha legada intacta` |
| RF-13 | RF-13 | `### RF-13 — Smoke: convidar, excluir conferindo o Auth, cota, 2º operador` |
| NFR-01 | NFR-01 | `### NFR-01 — Fronteira de domínio e teste de fronteira` |
| NFR-02 | NFR-02 | `### NFR-02 — Segurança: segredo confinado, sem claims, sem PII` |
| NFR-03 | NFR-03 | `### NFR-03 — Afirmação limitada: D-06 BLOQUEADO, E2 e P-E2 abertos` |
| NFR-04 | NFR-04 | `### NFR-04 — Gates, evidência e rastreabilidade` |

> **1:1 estrito**: 17 requisitos (`RF-01..RF-13` + `NFR-01..NFR-04`) ↔ 17 IDs na tabela de sprint ↔ 17 seções `### <ID> — <título>` no `TASKS.md`. RF-01..RF-04 (spikes) são pré-condições executáveis de RF-07..RF-10; RF-05 fecha Q-04 antes de RF-06; RF-01 com bloqueio de ops interrompe a fatia. Mapeamento ao PRD: RF-08→PRD RF-01; RF-09→RF-02; RF-10→RF-03/RF-04; RF-12/RF-13→RF-05/RF-06; RF-06→NFR-01 do PRD; RF-07/NFR-01→NFR-02 do PRD; RF-11/NFR-02→NFR-03 do PRD.

---

## 9. Test Strategy

| Camada | O que cobre | Comando canônico | Gate |
|---|---|---|---|
| Spike S-I1 | réplicas resolve/quota/record/cancel sob `SET LOCAL ROLE`, grants de `auth.users`, ator nulo de trigger (P-I5) | IT/SQL em PG real descartável de staging | RF-01 |
| Spike S-I2 | invite novo/existente via port, `profiles` por trigger, delete pendente/ausente | IT em PG/Auth real local | RF-02 |
| Spike S-I3 | throttle pré-auth 10/min/IP no Nest, fonte de IP, DELETE livre | HTTP em staging local | RF-03 |
| Spike S-I4 | retry pós-cancel-parcial: continuação só-delete, exatamente 1 trilha de cancel | IT PG/Auth real com falha injetada | RF-04 |
| Contrato v1 | 2 schemas, `strictObject`, proibidos ⇒ 400, cancel só-trilha intocado | `npm run test:run -- libs/shared-contracts/src/v1/__tests__/admin-invite-contract.spec.ts` (em `backend/`) | RF-06 |
| Migration `016` | grants mínimos da lista RF-01, idempotência, catálogo/policy, 0 `BYPASSRLS`/dado | `npm run test:run -- apps/control-plane/test/admin-invite-migration.spec.ts` (IT, PG real) | RF-07, NFR-02 |
| Módulo HTTP/port | rotas sob `admin/writes`, guards e ordem do throttle, filtro nomeado, port fail-closed sem env, facade `public/` | `npm run test:run -- apps/control-plane/test/admin-invite-http.spec.ts` | RF-07, RF-11 |
| POST convite | resolve/quota/invite/record, idempotência 60min, soft-deleted/banido, compensação | `npm run test:run -- apps/control-plane/test/admin-invite-post.spec.ts` (IT, PG/Auth real, 2 donos) | RF-08 |
| Cota/throttle | 429 dos dois limites + `Retry-After`, corrida ≤20 com 2 sessões, DELETE livre | `npm run test:run -- apps/control-plane/test/admin-invite-quota-throttle.spec.ts` (IT, PG/Auth real) | RF-09 |
| DELETE exclusão | cancel→delete, vinculado 409, continuação, ausente 200, delete falho | `npm run test:run -- apps/control-plane/test/admin-invite-delete.spec.ts` (IT, PG/Auth real) | RF-10 |
| Autorização/erros | matriz 2 donos + sem Bearer + campo proibido, 0 escrita/0 port nas negações, 0 PII | `npm run test:run -- apps/control-plane/test/admin-invite-authz.spec.ts` | RF-11, NFR-02 |
| Fronteira | domínio puro, só `public/`, port só externo, 0 segredo fora do adapter | `npm run test:run -- apps/control-plane/test/admin-invite-boundary.spec.ts` + `node backend/scripts/check-boundaries.mjs` | NFR-01, NFR-02 |
| Frontend | botão no DELETE novo via client HTTP v1, rota legada intocada, estados/páginas intactos, sem UI nova | `npm run test:run -- frontend/src/internal/data/__tests__/internal-invite-http.spec.ts` + `npm run check:internal` (raiz) | RF-12 |
| Smoke browser | convidar via API ⇒ pendentes; excluir pelo botão ⇒ some + ausente do Auth conferido; cota 429; B negado; 0 401, console limpo, 375/1280; QA reexecutado | `bash scripts/start-dev.sh` + migrate `016` + browser real | RF-13, NFR-04 |
| Golden | **BLOQUEADO** — a matriz IT cobre a comparação de estado/retorno/trilha contra o comportamento lido; baseline formal inexistente | fixture de staging (RF-08..RF-10) | NFR-03 |
| Gates de código | suíte, gate, typecheck, build, `check:internal` | backend `npm run test:run`/`test:gate`/`typecheck`/`build`; raiz `npm run test:run`/`typecheck`/`check:internal` | NFR-04 |
| Estrutural PRD/ADR | 37/37, `ok=true`, 9/9 | comandos de NFR-04 em §8.3 | NFR-04 (não é RF) |

**Ordem obrigatória por ticket**: escrever o teste (falhando ou congelando o comportamento atual) → só então tocar em implementação, migration ou contrato. Corrida de cota, retry pós-parcial e compensação só se provam com PG/Auth real local, 2 sessões/donos e falha injetada — fake de pool/port não reproduz lock, trigger nem janela PG↔Auth (precedentes `admin-writes-db.spec.ts`, `operator-recovery-codes-spike.spec.ts`). Nenhum resultado é reivindicado como PASS neste batch.

---

## 10. Fora desta especificação

UI de convidar (formulário, estados e fiação de convite na tela — D-02); destino e remoção da rota só-trilha `POST /admin/writes/invite-cancellations` da fatia 3 (fatia própria com HITL de Q-05 — aqui ela fica legada, intocada e fora do botão); remoção de `supabase/`, da Edge Function `admin-invite-user`, de `frontend/src/lib/supabase*` ou de `@supabase/supabase-js` antes de 0 referências; produção e qualquer afirmação de isolamento antes de E2; recuperação de senha do app cliente e de MFA; provisionamento do tenant do convidado (aceite/`create_tenant_for_invited_user`); edição de `supabase/migrations/0077`, `0078`, `0080`, `0081` e de `backend/migrations/001..015`; funções SQL novas em `control_plane` (reserva B); chamar RPCs `public` legadas com qualquer JWT e claims forjadas; híbrida REST fail-open para o resolve; throttle durável em PG; segundo produtor sobre o mesmo convite/cancelamento (dupla escrita legado+novo); tenant/billing/PSP/asaas como domínio e webhooks; redesenho da tela de tenants além da fiação do botão e do texto de consequência decidido em Q-05; código, config, estado, Jira, branch real, commit, PR ou merge; listener/DSN de produção, grant ou policy de produção; D-06 golden formal, D-07 release e demais fatias do ciclo. Divergências do RESEARCH são **declaradas**, não corrigidas por edição de artefato alheio.

---

## 11. Delta Specs

**N/A — com motivo**: nenhum documento vivo (`.agents/rules/**`, `AGENTS.md`, `opencode.json`, `harness.config.json`) é alterado. A decisão está em `ADR.md`; este batch escreve `SPEC.md`/`TASKS.md` no diretório do ADR.

| Documento | ADDED | MODIFIED | REMOVED |
|---|---|---|---|
| `AGENTS.md` | 0 | 0 | 0 |
| `.agents/rules/**` | 0 | 0 | 0 |

---

## 12. spec-gate — relatório item a item

| # | Item (`asserts/spec-gate.md`) | Veredito | Justificativa |
|---|---|---|---|
| 1.1 | ADRs | ✅ | §1 registra ADR-001 desta fatia (7 linhas), ADR-001 edge-auth e writes-borda como dependências diretas, ADR-001 auth/reads-borda, RESEARCH como insumo não aprovador e decisões HITL D-02..D-05; fontes `ADR.md` §4/§8 e `RESEARCH.md` §0/§4. |
| 1.2 | DDD Modular | ✅ | §2/§5 separam `public` (contrato v1, facade), `api` (controller com guards/throttle), `impl` (domain/application/adapters pg+auth do módulo novo) e legado congelado; fronteira em NFR-01. |
| 1.3 | Segurança/IAM | ✅ | §3/§4: guards `super_admin`+MFA por rota sem MFA-pending, throttle pré-auth só no POST, dono de `Principal.sub`, `SET LOCAL ROLE` obrigatório, 0 claim forjada/RPC chamada/fail-open, `service_role` só em env no adapter, erro sem PII, E2 aberto, D-06 BLOQUEADO. `@HasPermission` não existe no stack; equivalente rastreado em RF-11/NFR-02. |
| 2.1 | ERD | ✅ | §5.1 com operators, `auth.users`, `profiles`, `admin_audit`, guarda `tenants`/`tenant_members` e nenhuma tabela nova; §5.2 detalha a `016` e §5.4 os fluxos transacionais. |
| 2.2 | Event Registry | N/A — sem evento/fila/outbox/Edge nova nesta fatia | Motivo em §6; integração é HTTP síncrona + chamada admin ao provider pelo port, e Edge/RPCs legadas seguem no caminho existente até 0 referências; não entra no denominador. |
| 2.3 | Migrations (Java) | N/A — destino TypeScript/Nest + SQL versionado | DDL em `backend/migrations/016_control_plane_admin_invites.sql` (planejada, §5.2), sem Flyway/Liquibase e sem migration escrita neste batch (§10). |
| 3.1 | Invariantes de entidade | ✅ | §7.1 tabela com invariantes de contrato, resolução, convite→record, idempotência, cota, throttle, exclusão, retry parcial, trilha, autorização, segredo e fronteira, cada um com verificação executável. |
| 3.2 | Invariantes de workflow | ✅ | §7.2 define spikes-primeiro, mapa Q-04 antes do contrato, TDD, HITL, interface congelada, fail-closed, rollback aditivo e divergências declaradas. |
| 3.3 | Test Strategy | ✅ | §9 com camadas e comandos, §8.3 com comando mais saída por requisito, smoke na tela e varreduras; ordem TDD; nenhum resultado reivindicado. |
| 4.1 | Single File | ✅ | Especificação coesa em único `SPEC.md`; `TASKS.md` é artefato separado por contrato do compilador. |
| 4.2 | Domínio claro | ✅ | §2 identifica convite/exclusão do usuário convidado pelo operador interno e a tela `/internal` de tenants, com UI de convidar, provisionamento, senha e produção como contexto fora. |

**Cálculo**: aplicáveis = 11 − 2 N/A = **9**; atendidos = **9**; `score = 9/9 × 100 = 100%`. Gaps: **nenhum** (0 🔴/🟠/🟡/🟢). Os 2 N/A têm motivo escrito no próprio item. Check estrutural `runPrdChecks` é relatado no handoff e **não** substitui prova de requisito.

---

## 13. Fontes, premissas e inferências

### 13.1 Fontes locais verificadas (2026-12-15)

| # | Fonte local | Afirmação usada |
|---|---|---|
| L1 | `ADR.md` desta fatia (§1–§15) | Decisão D-02..D-05 com 7 linhas, drivers, opções, confirmação executável, desvios DV-01..DV-06, perguntas Q-01..Q-10. |
| L2 | `PRD.md:79-105,113-125,131-143,179-187,246-267,313-319` | Métricas M1..M10, premissas PRE-01..PRE-10, RF/NFR, fora de escopo, comandos, segurança, decisões e §16. |
| L3 | `RESEARCH.md` §0–§13 (377 linhas) | Parecer, divergências de leitura (§2.3), inventário da borda/SQL/consumidor (§3), pareceres D-02..D-05 (§4), matriz de prova (§5), D-06 bloqueado (§6), riscos R-I1..R-I11 (§7), premissas P-I1..P-I5 (§8), spikes S-I1..S-I4 (§9). |
| L4 | `supabase/functions/admin-invite-user/core.ts:44-50,92-113,136-161,167-271`; `index.ts:6-18,81-101,115-133,158-197,231-272` | Gate legado e atalho a não portar; pipelines POST/DELETE, compensação, idempotência de ausente; throttle e os dois clientes/privilégios. |
| L5 | `supabase/migrations/0078:98-225` (consumo/quota/record lidos integralmente), `0080:75-100` (resolve), `0081:44-110` (cancel vigente) | Corpos a replicar sob reserva B: soft-delete fora/banido dentro, retry 60min, corrida de 21 declarada, guarda de vínculo. |
| L6 | `backend/apps/control-plane/src/admin-writes/**` — `module.ts:12-27`, `controller.ts:51-142` (filtros, guards, cancel só-trilha), `repository.ts:274-318` (lock/replica do cancel), `domain/{ports,errors}.ts` | Molde do módulo novo: facade `public/`, envelope v1, erros nomeados, chave de lock `admin-writes:cancel:<target>` a reutilizar. |
| L7 | `backend/apps/control-plane/src/operator-auth/adapters/runtime.adapters.ts:32-77` (`ThrottledError`/`LoginThrottle`); `adapters/http/operator-auth.controller.ts:59-64` (filtro 429+`Retry-After`); `auth/**`; `database/control-plane-app-role.ts:10-31` | Padrão de throttle a parametrizar (10/min/IP, só POST) e TX sob papel trocado. |
| L8 | `backend/libs/shared-contracts/src/v1/index.ts:1013-1153` (pendentes/cota), `:1208-1227` (cancel só-trilha); fim do arquivo | Envelope vigente e onde os 2 schemas novos se apendenciam sem editar existentes. |
| L9 | `backend/migrations/014_control_plane_admin_writes.sql` (inteira) e listagem `001..015` | Grants já concedidos (audit/tenants/members) vs lacunas (`auth.users`, `profiles`); `016` livre. |
| L10 | `frontend/src/internal/pages/internal-tenants-page.tsx:6-7,89-121,349-445`; `data/internal-writes.http.ts:127-136,155-173`; `data/internal-client.ts:91,176` | Sem UI de convidar; seção de pendentes/cota existente; botão atual no cancel só-trilha ignorando o booleano; molde do client HTTP a estender. |
| L11 | `backend/apps/cliente/src/auth/invite-resolver.port.ts:26-51` | Precedente do resolve via REST no app cliente — fail-open, **não** adotado como semântica (§4). |
| L12 | `backend/apps/control-plane/test/admin-writes-db.spec.ts`; `operator-recovery-codes-spike.spec.ts` | Precedentes de IT com PG/Auth real e spikes executáveis com veredito binário. |
| L13 | `.spec/prd/control-plane-admin-writes-nest/ADRs/ADR-001-writes-borda/{SPEC,TASKS}.md` e `.spec/prd/control-plane-edge-auth-nest/ADRs/ADR-001-edge-auth-borda/{SPEC,TASKS}.md` | Formato de gates auditados, rastreabilidade 1:1, BDD/TDD/DoD; spikes-primeiro com fallback binário. |
| L14 | Jira `AF-12` (Development Ready) | Estado citado, sem escrita neste batch. |

### 13.2 Premissas abertas, afirmações e inferências

- **P-I1/P-E2 (DECIDE RF-01)**: o papel da app alcança `auth.users` para SELECT (ou um canal concedível equivalente existe) na topologia provada. Não validada; se falsa, **bloqueio de ops e fatia parada** — nunca híbrida REST por iniciativa nem resolve fail-open (RESEARCH §8, §9 S-I1).
- **P-I2 (DECIDE RF-02)**: convite novo pelo provider escolhido cria `profiles` via trigger no mesmo catálogo onde o record roda; sem isso todo convite novo compensaria (falha visível em RF-02). Premissa declarada no ADR até S-I2.
- **P-I3 (DECIDE RF-02)**: o provider expõe invite sem senha e delete distinguindo não-encontrado (200 idempotente de `core.ts:262-265`); se não distinguir, o caso vira 500 — paridade quebrada, HITL decide.
- **P-I4 (DECIDE RF-03)**: a fonte de IP vista pelo Nest em staging reproduz `x-forwarded-for[0]` da borda atrás de proxy confiável; sem ele o throttle conta IPs errados (falha visível no spike).
- **P-I5 (dentro de RF-01)**: `auth.uid()` nulo sob `SET LOCAL ROLE` não quebra triggers dos caminhos replicados além do INSERT explícito de trilha; trilha extra com ator nulo = paridade refutada no ponto.
- **PRE-01/PRE-05 (abertas)**: a reserva B cobre resolve/quota/record sem claims novas — cancel já provado na fatia 3; resolve/quota/record são exatamente o que RF-01/RF-08 provam ou refutam.
- **Q-04 (DECIDE RF-05)**: os 5 itens do mapa fino (§4) não foram decididos pelo HITL de D-04 em nível de código HTTP; esta SPEC os marca `[Q-04]` em vez de inventar. Os demais códigos (§5.3) seguem os precedentes nomeados (fatia 3 + borda).
- **Q-05 (DECIDE RF-12, parcial)**: destino/remoção da rota só-trilha é fatia própria fora desta SPEC; o texto de consequência do diálogo do botão migrado exige registro HITL antes do cutover — sem ele, RF-12 para só nesse item.
- **Divergência de redação do PRD**: cabeçalho (`PRD.md:5,10-12`) diz §16 pending enquanto o §16 (`PRD.md:313-319`), §14 e o brain registram aprovado/decidido; vale §14 + brain + §16 (ADR §9/§10), reconciliação é task de fechamento do ciclo, sem edição aqui.
- **D-06 (BLOQUEADO)**: golden sem baseline; a matriz IT do ciclo (RF-08..RF-10) cobre a comparação contra o comportamento lido, mas nenhuma paridade formal é afirmada. Dono: qa-engineer mais humano.
- **D-07 (ABERTA)**: release e janela; nenhuma data inventada. Dono: humano.
- **E2 (aberto)**: não executado ⇒ nenhuma afirmação de isolamento em produção; prova local rotulada E1 com contas/e-mails descartáveis; topologia/grants de staging para a `016` e para o provider são decisão de ops fora desta SPEC.
- **Nenhum teste de RF/NFR executado** neste batch; nenhum PASS de requisito é reivindicado. Checks estruturais são medidos no handoff.

### 13.3 Diagnóstico `ADR-01` / fontes do RESEARCH

- **Estado**: `ADR-01` reprovava somente por `unit=adr` sem `SPEC.md`/`TASKS.md` neste diretório (medido no batch do ADR: 37/37, PRD-01 PASS, ADR-02 PASS). O mínimo de fontes do RESEARCH já está atendido pela §13 daquele artefato (2 URLs oficiais com proveniência registrada em 2026-12-06) — nenhuma edição no RESEARCH é necessária nem feita aqui.
- **Resíduo**: com esta SPEC mais `TASKS.md`, `runPrdChecks` deve retornar `ok=true` (PRD-01/ADR-01/ADR-02 PASS), condição cobrada em NFR-04/RF-13 do fechamento.

---

## 14. Handoff

Objetivo: SPEC/TASKS do ADR-001 do ciclo `control-plane-admin-invite-nest` (AF-12). Decisões rastreadas: D-02 só backend+contrato sem UI de convidar (convite provado pela seção de pendentes existente); D-03 DELETE próprio cancel+delete com botão migrado, rota só-trilha legada declarada e retry pós-cancel-parcial completando só o delete; D-04 reserva B no adapter TS (`p_actor`, locks ator/alvo, resolve replicado de `0080`) com port Auth de `service_role` confinado ao backend via env no servidor, híbrida REST e RPCs `public` com claims descartadas; D-05 guards `super_admin`+MFA por rota e throttle em memória 10/min/IP pré-auth só no POST. Estrutura: RF-01..RF-04 spikes S-I1..S-I4 binários primeiro (S-I2 decide a paridade convite→profiles→record); RF-05 fecha Q-04 por HITL antes do contrato; RF-06 contrato v1 aditivo (`{userId,state}` / `{ok:true}`, `strictObject`); RF-07 módulo `admin-invites` + migration `016` de grants; RF-08/RF-09 POST com cota/throttle; RF-10 DELETE com continuação; RF-11 matriz 2 donos; RF-12 frontend mínimo (botão migrado, legada intacta, sem UI nova); RF-13 smoke conferindo ausência no Auth; NFR-01..NFR-04 fronteira/segurança/E2/gates. Origem: `PRD.md:113-125,264-267,313-319`, `RESEARCH.md` (§2.3 divergências, §3 inventário, §4 pareceres, §5 prova, §9 spikes), `ADR.md`, brain e Jira `AF-12`. Divergências e premissas em §13.2. Paramos em `SPEC.md` mais `TASKS.md`; sem código, branch, commit, PR, Jira ou aprovação automática. Próximos: HITL de implementação; engineer executa RF-01..RF-04 e registra vereditos; humano fecha Q-04 (RF-05) e o texto/destino de Q-05; backend e frontend implementam com TDD; QA resolve fixture/baseline D-06 e executa o smoke; `ADR.md` segue `proposed` até aprovação técnica humana.
