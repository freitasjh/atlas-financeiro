<!-- scope: adr/ADR-001 -->
# Execution Backlog — ADR-001: fluxos de auth na borda Nest (signup invite-only, recuperação opaca, troca re-verificada e 15 code points)

## 1. Traceability Context

- **Layout vigente (por ADR)**: `Source ADR`: `.spec/prd/auth-flows-nest/ADRs/ADR-001-auth-flows-nest/ADR.md` · `Source SPEC`: o `SPEC.md` do mesmo diretório. Não há `PLAN.md` — o ADR já é o plano.
- **Goal**: explodir cada um dos 16 `RF`/`NFR` da SPEC em ticket TDD-ready, com metadados, BDD de sucesso/falha/borda e teste antes da implementação.
- **Escopo desta revisão (2026-12-06)**: somente este arquivo e `SPEC.md` no diretório do ADR. **Nenhuma task abaixo foi executada**; nenhum checkbox existe neste arquivo; nenhuma dependência, migration, config, estado, branch, commit ou PR foi criado. `next_gate: P0` com HITL de implementação (`ADR.md:17-19`; `PRD.md:273-275`).
- **ADENDO DE DECISÃO (2026-12-06, orquestrador)**: `POST /auth/signup` mantém **201 genérico** para convite ausente ou e-mail duplicata — sem PII, sem escrita e sem enumeração. Adendo a D-03 no `ADR.md` §16, não nova decisão nem substituição; fonte `supabase/functions/signup-public/core.ts:310-313` e brain `regras/projetos/atlas-financeiro/auth-flows-signup-201-adendo`.
- **HITL Q-01/Q-02 DECIDIDOS EM 2026-12-06 — DESBLOQUEIO**: **Q-01** — `DeliveryPort` com adaptador **fake/dev** que registra o link em `harness/` para o smoke; envio real de e-mail fica como dívida explícita para ADR próprio, sem provedor/URL/DSN inventados. **Q-02** — signup invite-only valida convite pela RPC legada `public.admin_resolve_invited_user(p_email)` (`supabase/migrations/0080:10,77`) via `service_role` **no backend**, com 0 `supabase.auth` no cliente; dependência declarada no ADR. Fonte: brain `regras/projetos/atlas-financeiro/auth-flows-q01-q02` e `ADR.md` §11. RF-02/RF-03 deixam de estar bloqueadas; nenhuma task inventa provedor, URL, DSN, RPC de convite, role ou TTL diferente de 15 minutos.
- **Decisões fixas (HITL 2026-12-06)**: D-02 adaptador de entrega com porta configurável e 202 uniforme sem enumeração/token no body; D-03 signup invite-only com perfil/tenant no control plane; D-04 tela pública mínima fora de `internal/**` com `verifyPassword`, dono por `Principal.sub` e revogação de famílias após troca **e** recuperação; D-05 token opaco de uso único, hash SHA-256, tabela aditiva, TTL **15 minutos**, revogação no consumo, sem segredo em log/erro; D-09 senha de 15 code points sem composição, Unicode/espaço, máximo ≥64 e transição de contas 12..14 (`PRD.md:268-275`; brain `regras/projetos/atlas-financeiro/auth-flows-decisoes-tecnicas`).
- **Rastreio**: PRD aprovado em §16 (`PRD.md:319-325`); RF-01..RF-12 e NFR-01..NFR-03 em `PRD.md:114-130`; RESEARCH + parecer em `.spec/prd/auth-flows-nest/RESEARCH.md:1-354`; Jira `AF-6` em Development Ready; divergências D-06 BLOQUEADO, R-G em `accounts.service.ts:217,252` e E2 aberto (`RESEARCH.md:244-260`).
- **Brain**: `brain_search` executado com o pedido literal antes da leitura, com variações de domínio e contraponto global. Notas lidas integralmente: `regras/projetos/atlas-financeiro/auth-flows-decisoes-tecnicas`, `regras/projetos/atlas-financeiro/auth-flows-ciclo-escopo`, `arquitetura/projetos/projetos/atlas-financeiro/auth-sessao-cliente-adr001`, `arquitetura/projetos/atlas-financeiro/adr-index-adr-001-promocao-in-progress-2026-11-21` e `sessoes/atlas-financeiro/2026-12-06-auth-flows-adr`. Nenhum achado do brain é fonte de estado de arquivo — os fatos vêm de `arquivo:linha` na `SPEC.md` §13.

## 2. Sprint Summary

| Phase | Task ID | Type | Priority | Risk | Depends on | Status |
|---|---|---|---|---|---|---|
| P0 — contrato | RF-01 | API | P0 | High | — | Todo |
| P0 — rotas | RF-02 | API | P0 | High | RF-01 | Todo (Q-02 decidida 2026-12-06) |
| P0 — rotas | RF-03 | API | P0 | High | RF-01 | Todo (Q-01 decidida 2026-12-06) |
| P0 — dados/token | RF-04 | Infra | P0 | High | RF-01 | Todo |
| P0 — política | RF-09 | Domain | P0 | High | RF-01 | Todo |
| P1 — ponte/estágio | RF-05 | API | P0 | High | RF-03, RF-04 | Todo (fake/dev em `harness/`; envio real dívida) |
| P1 — definir senha | RF-06 | API | P0 | High | RF-04, RF-05 | Todo |
| P1 — troca | RF-07 | API | P0 | High | RF-01, RF-09 | Todo |
| P1 — revogação | RF-08 | Domain | P0 | High | RF-06, RF-07 | Todo |
| P1 — invariantes | RF-10 | Test | P0 | High | RF-04, RF-08 | Todo |
| P2 — UX/erros | RF-11 | Test | P0 | Medium | RF-02, RF-03, RF-06, RF-07, RF-09 | Todo |
| P2 — cutover | RF-12 | API | P0 | High | RF-05, RF-06, RF-07, RF-09, RF-10 | Todo |
| P3 — aceite | RF-13 | Test | P0 | High | RF-02, RF-03, RF-06, RF-07, RF-08, RF-11, RF-12 | Todo (D-07 sem data) |
| P2 — segurança | NFR-01 | Test | P0 | High | RF-04, RF-05, RF-07 | Todo |
| P2 — fronteira | NFR-02 | Test | P0 | Medium | RF-04, RF-12 | Todo |
| P3 — gates | NFR-03 | Test | P0 | Medium | RF-10, RF-13, NFR-01, NFR-02 | Todo |

> 16 IDs na tabela ↔ 16 seções `### <ID> — <título>` na §4 ↔ 16 requisitos em `SPEC.md` §8.1/§8.2 (`RF-01..RF-13`, `NFR-01..NFR-03`). Sem órfãos e sem ID inventado. 1:1 com `SPEC.md` §8.4.

## 3. Dependency Graph

```mermaid
graph TD
    RF-01 --> RF-02
    RF-01 --> RF-03
    RF-01 --> RF-04
    RF-01 --> RF-07
    RF-01 --> RF-09
    RF-04 --> RF-05
    RF-03 --> RF-05
    RF-04 --> RF-06
    RF-05 --> RF-06
    RF-09 --> RF-07
    RF-06 --> RF-08
    RF-07 --> RF-08
    RF-04 --> RF-10
    RF-08 --> RF-10
    RF-02 --> RF-11
    RF-03 --> RF-11
    RF-06 --> RF-11
    RF-07 --> RF-11
    RF-09 --> RF-11
    RF-05 --> RF-12
    RF-06 --> RF-12
    RF-07 --> RF-12
    RF-09 --> RF-12
    RF-10 --> RF-12
    RF-02 --> RF-13
    RF-03 --> RF-13
    RF-06 --> RF-13
    RF-07 --> RF-13
    RF-08 --> RF-13
    RF-11 --> RF-13
    RF-12 --> RF-13
    RF-04 --> NFR-01
    RF-05 --> NFR-01
    RF-07 --> NFR-01
    RF-04 --> NFR-02
    RF-12 --> NFR-02
    RF-10 --> NFR-03
    RF-13 --> NFR-03
    NFR-01 --> NFR-03
    NFR-02 --> NFR-03
```

Todos os 16 IDs aparecem no grafo; 0 ciclo e 0 órfão (raiz `RF-01`). Q-01/RF-03 e Q-02/RF-02 estão **decididas desde 2026-12-06** e desbloqueadas (adaptador fake/dev em `harness/` e RPC legada de convite via `service_role` no backend); D-06 mantém o golden BLOQUEADO (RF-13/NFR-01), E2 é pré-condição de qualquer frase de isolamento (NFR-01/NFR-03) e a validação de P-R3 (função estreita de leitura por hash) é pré-condição de aplicar a DDL (RF-04) — nenhuma é pré-condição de escrever o teste.

---

## 4. Task Backlog

### RF-01 — Contrato v1 aditivo dos três fluxos e da intenção

- **Source SPEC**: `SPEC.md` §8.1 RF-01 · §5.3 · §7.1
- **Constraint Ref**: `ADR.md:56-68,131-134`; `PRD.md:118,179`; `v1/index.ts:3-24,328-357,724-787`; `frontend/src/contract/v1.ts`; `RESEARCH.md:130-137`
- **Depends on**: — (raiz do grafo)
- **Dependency Type**: Hard
- **Layer**: `public` — `backend/libs/shared-contracts/src/v1/index.ts`; reexport em `frontend/src/contract/v1.ts`
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: schemas `signupRequest`, `recoveryRequest`, `recoveryAcceptedEnvelope`, `recoveryIntrospectRequest`, `recoveryIntrospectEnvelope`, `passwordIntentRequest`, `passwordIntentEnvelope`, `passwordSetRequest`, `passwordChangeRequest`, `authFlowErrorEnvelope`; `__tests__/auth-flows-contract.spec.ts`
- **Framework Detail**: Zod `strictObject`, `version: z.literal('v1')`, `z.email()`, `[...value].length` para code points; nenhum schema existente editado; quebra ⇒ v2

#### Contexto e impacto de domínio
- **Description**: acrescentar ao v1 as formas dos três fluxos e do estágio de senha, com dono fora do payload e erro nomeado por `field`. Nenhum envelope devolve token, `sub`, e-mail de outro dono ou detalhe de banco.
- **Domain Impact**: congela a borda entre Nest e frontend antes de qualquer rota; um contrato divergente tornaria o cutover invisível aos testes.

#### 🛡️ Enforcement técnico
- **Rule**: `SPEC.md` §5.3; `ADR.md:131-134`; acréscimo aditivo (`v1/index.ts:3-7`).
- **Failure Mode**: aceitar `user_id`/`sub`/`tenant_id`/perfil; editar schema antigo; envelope sem `version: v1`; token no envelope 202.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** payload válido de signup/recuperação/definição/troca, **Quando** os schemas validam, **Então** aceitam e os envelopes de resposta exigem `version: v1`.
- **Cenário 2 (Falha)**: **Dado** campo `user_id`, `sub`, `tenant_id` ou perfil no request, **Quando** `safeParse` roda, **Então** rejeita nomeando o campo e nada é persistido.
- **Cenário 3 (Borda)**: **Dado** `password` com 14, 15 e 64 code points, **Quando** valida, **Então** 14 falha e 15/64 passam; nenhum schema pré-existente muda.

#### 🛠️ Implementação (TDD — teste primeiro)
1. `__tests__/auth-flows-contract.spec.ts`: TDD FIRST — escrita com os casos de sucesso, campo de dono e fronteiras 14/15/64; rodar e observar falha antes de existir schema.
2. `v1/index.ts`: acrescentar schemas no fim do arquivo, exportar tipos inferidos, sem tocar `loginRequest`/`checkResponse`/`meEnvelope`.
3. `frontend/src/contract/v1.ts`: reexportar os novos nomes; nenhum import de app/service/provider.

#### 🏁 DoD (binário)
1. **PASS se** todos os envelopes parseiam e 0 campo de dono é aceito; **FAIL se** qualquer campo proibido passa.
2. **PASS se** `git diff -- backend/libs/shared-contracts/src/v1/index.ts` contém só adições; **FAIL se** qualquer linha existente é modificada/removida.
3. **PASS se** o reexport frontend compila e não duplica nomes; **FAIL se** import quebrar ou nome ausente.

---

### RF-02 — Signup invite-only na borda Nest

- **Source SPEC**: `SPEC.md` §8.1 RF-02 · §2 · §5.3 · §5.5
- **Constraint Ref**: `ADR.md:56-62,146-152`; `PRD.md:116,177,269`; `RESEARCH.md:159-171,280`; `SignupForm.tsx:100-112`; `signup-public/index.ts:118-161`
- **Depends on**: RF-01 · **Q-02 decidida 2026-12-06 (desbloqueada)**
- **Dependency Type**: Hard
- **Layer**: `api` + `impl` — `backend/apps/cliente/src/auth/**`, registro em `app.module.ts`
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: `signup.controller.ts` (ou acréscimo em `public-auth.controller.ts`), `signup.service.ts`, `apps/cliente/test/auth-signup-invite.spec.ts`
- **Framework Detail**: validação de pré-convite pela RPC legada `public.admin_resolve_invited_user(p_email)` via `service_role` **no backend** (`0080:10,77`); escrita só em `cliente.credenciais` via `withClienteAppRole`; DVs CPF/CNPJ validados na borda; 0 `supabase.auth` no cliente; 0 RPC/DSN/role/tabela nova

#### Contexto e impacto de domínio
- **Description**: criar credencial somente para e-mail pré-convidado; perfil/tenant ficam no control plane (fora do escopo). Q-02 decidiu a fonte: RPC legada `public.admin_resolve_invited_user(p_email)` chamada por `service_role` no backend, sem `supabase.auth` no cliente e sem improvisar RPC nova.
- **Domain Impact**: elimina a compensação não atômica da Edge (`admin.deleteUser`, `signup-public/index.ts:159-161`) e a conta órfã (R-01), sem entrar em território de tenant excluído (`PRD.md:139-140`).

#### 🛡️ Enforcement técnico
- **Rule**: `ADR.md:56-62`; `RESEARCH.md:161-171`; DVs em `SignupForm.tsx:24-48` preservados na borda.
- **Failure Mode**: criar perfil/tenant no `CLIENTE_DB`; chamar a RPC no cliente com `supabase.auth`; inventar RPC/DSN/role; gravar credencial sem convite; devolver 400/404 para convite ausente ou duplicata (enumeração, quebra do adendo).

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** a RPC legada `public.admin_resolve_invited_user(p_email)` retornando UUID via `service_role` no backend, **Quando** o cadastro é enviado, **Então** 201 v1 e só `cliente.credenciais` recebe INSERT; login seguinte responde 200.
- **Cenário 2 (Falha)**: **Dado** e-mail sem convite ou e-mail duplicata, **Quando** a rota valida, **Então** 201 genérico idêntico ao caso de sucesso, sem PII, sem enumeração e com 0 escrita; DV inválido continua 400 para payload inválido.
- **Cenário 3 (Borda)**: **Dado** RPC com grant ausente ou retorno `NULL`, **Quando** a rota valida, **Então** 201 genérico sem PII, sem enumeração e 0 escrita; 0 `supabase.auth` no cliente e nenhuma RPC de convite nova é introduzida.

#### 🛠️ Implementação (TDD — teste primeiro)
1. `auth-signup-invite.spec.ts`: TDD FIRST — convite ausente e duplicata com **201 idêntico** e 0 INSERT, DV inválido com 400, convite presente com 1 INSERT em `credenciais` e 0 em qualquer tabela de perfil/tenant; rodar e observar falha antes da rota.
2. `signup.service.ts` com chamada backend à RPC legada via `service_role` e `hashPassword` (D-09 via RF-09), transação única e `Principal`-free (rota pública); nenhuma chamada Supabase no cliente.
3. `app.module.ts`/`auth.module.ts`: registrar controller/provider; nenhuma outra rota além das decididas.

#### 🏁 DoD (binário)
1. **PASS se** a RPC legada é chamada por `service_role` no backend, 0 `supabase.auth` no cliente e o handoff registra Q-02 decidida em 2026-12-06; **FAIL se** chamada no cliente ou fonte inferida.
2. **PASS se** 0 INSERT fora de `cliente.credenciais` e `git diff` não mostra RPC/DSN/role/tabela de convite **nova**; **FAIL se** qualquer um aparece ou a RPC legada for editada.
3. **PASS se** 201 genérico idêntico para convite ausente/duplicata, sem PII e sem escrita, e DV inválido ⇒ 400; **FAIL se** 400/404 enumera conta ou escrita acontece antes da decisão.

---

### RF-03 — Solicitação 202 uniforme e porta de entrega

- **Source SPEC**: `SPEC.md` §8.1 RF-03 · §5.3 · §5.5
- **Constraint Ref**: `ADR.md:56-62`; `PRD.md:119,180`; `RESEARCH.md:145-157,333`; `forgot-password-form.tsx:50-78`; OWASP Forgot Password, 2026-12-06
- **Depends on**: RF-01 · **Q-01 decidida 2026-12-06 (desbloqueada)**
- **Dependency Type**: Hard
- **Layer**: `api` + `impl` — `backend/apps/cliente/src/auth/**`; `DeliveryPort` como provider Nest
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: `recovery-request.controller.ts`, `delivery.port.ts`, `apps/cliente/test/auth-recovery-request.spec.ts`, fake de entrega no teste
- **Framework Detail**: resposta 202 idêntica em corpo e tempo; token gerado e gravado via RF-04; envio delegado à porta configurável; throttle reusando o mecanismo de `login-throttle.ts`, sem número inventado

#### Contexto e impacto de domínio
- **Description**: substituir `resetPasswordForEmail` por rota Nest que emite o token, grava só o hash e delega o envio a uma porta. Q-01 decidiu o adaptador **fake/dev**, que registra o link em `harness/` para o smoke; envio real de e-mail é dívida explícita para ADR próprio e nenhum valor de ambiente é escrito.
- **Domain Impact**: remove a enumeração de existência de conta e o vazamento do token na resposta, preservando a UX do form de esquecimento (`forgot-password-form.tsx:73-77`).

#### 🛡️ Enforcement técnico
- **Rule**: `ADR.md:56-62`; OWASP 2026-12-06; `RESEARCH.md:147-157`.
- **Failure Mode**: devolver token no body; resposta diferente por existência; montar URL com `Host` header; escrever provedor/URL/DSN; deixar de registrar o artefato do link em `harness/`.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** e-mail existente e inexistente, **Quando** a solicitação roda, **Então** ambos recebem 202 com corpo idêntico e o fake de entrega registra exatamente 1 chamada por solicitação.
- **Cenário 2 (Falha)**: **Dado** token no corpo, mensagem diferente, provedor concreto no diff ou artefato ausente em `harness/`, **Quando** a spec roda, **Então** falha.
- **Cenário 3 (Borda)**: **Dado** excesso de solicitações do mesmo IP, **Quando** o throttle atua, **Então** 429 com `field`/`version: v1` e `Retry-After`, sem revelar existência; nenhum número de limiar é inventado aqui.

#### 🛠️ Implementação (TDD — teste primeiro)
1. `auth-recovery-request.spec.ts`: TDD FIRST — corpos idênticos, 0 token no body, 1 chamada ao fake, 429 sem enumeração; rodar e observar falha antes da rota.
2. `delivery.port.ts` com interface configurável e adaptador fake/dev injetado, gravando o link em `harness/` para o smoke; envio real de e-mail **não** é implementado nesta fatia (dívida de ADR próprio).
3. Controller com `strictObject` de `recoveryRequest`, geração de token (RF-04) e `SecurityLogger` fechado.

#### 🏁 DoD (binário)
1. **PASS se** 202 idêntico para existente/inexistente e 0 token no body; **FAIL se** qualquer diferença ou token vazado.
2. **PASS se** o adaptador fake/dev registra 1 artefato legível em `harness/` por solicitação e o handoff registra Q-01 decidida em 2026-12-06 com envio real como dívida; **FAIL se** provedor/URL/DSN escrito ou artefato ausente.
3. **PASS se** `git diff` não contém `resetPasswordForEmail` no fluxo nem `Host`-based URL; **FAIL se** qualquer um aparece.

---

### RF-04 — Token opaco, DDL aditiva 011 e TTL de 15 minutos

- **Source SPEC**: `SPEC.md` §8.1 RF-04 · §5.1 · §5.2 · §5.5
- **Constraint Ref**: `ADR.md:64,131-134`; `PRD.md:120,181`; `RESEARCH.md:187-199,226-240,281`; `001_cliente_auth.sql:18-117`; `refresh-service.ts:28-34`
- **Depends on**: RF-01
- **Dependency Type**: Hard
- **Layer**: `impl` + dados — `backend/migrations/011_cliente_auth_flows.sql`, `backend/apps/cliente/src/auth/recovery-token.service.ts`
- **Task Type**: Infra
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: `011_cliente_auth_flows.sql` (planejada), `auth-recovery-token.spec.ts`, `recovery-token.service.ts`
- **Framework Detail**: `randomBytes` CSPRNG + `createHash('sha256')`; colunas `token_hash`, `intent_id`, `estado`, `expira_em`, `consumido_em`; `CHECK` de 15 min; `ENABLE`+`FORCE RLS`; função `SECURITY DEFINER` estreita (P-R3)

#### Contexto e impacto de domínio
- **Description**: criar as duas tabelas aditivas em `cliente`, com intenção e token ligados por `intent_id`. Nenhuma tabela de convite/tenant e nenhuma edição de `001`/`002..010`. Leitura por hash sem sessão depende de P-R3, validada por spike S3 antes de aplicar.
- **Domain Impact**: transforma o link em credencial revogável e de uso único, no padrão de `refresh_tokens`, sem sessão Supabase.

#### 🛡️ Enforcement técnico
- **Rule**: `SPEC.md` §5.2; D-05; `001:47-87` como padrão de RLS/grants.
- **Failure Mode**: token em claro; TTL diferente de 15 minutos; `DROP`/backfill; edição de migration aplicada; `SECURITY DEFINER` ampla ou sem `search_path` fixo.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** banco de teste com `001..010`, **Quando** a `011` é aplicada, **Então** as duas tabelas existem com hash único, TTL de 15 min, estados, índice, RLS `FORCE` e função estreita com `REVOKE ALL`.
- **Cenário 2 (Falha)**: **Dado** token em claro, TTL de 60 min ou edição de `001`/`002..010`, **Quando** a spec roda, **Então** falha apontando a divergência.
- **Cenário 3 (Borda)**: **Dado** 2ª aplicação da `011`, **Quando** roda, **Então** é idempotente; 0 linha backfillada; leitura por hash sem sessão retorna só `sub` (P-R3 validada antes da aplicação).

#### 🛠️ Implementação (TDD — teste primeiro)
1. `auth-recovery-token.spec.ts`: TDD FIRST — `to_regclass`, `pg_constraint` de TTL/estado, coluna `token_hash` sem valor cru, RLS, 2ª aplicação e `git diff` vazio em `001..010`; rodar e observar falha antes da migration.
2. `011_cliente_auth_flows.sql`: conteúdo de `SPEC.md` §5.2; sem `DROP`, backfill ou tabela de tenant.
3. `recovery-token.service.ts`: emissão com `randomBytes`/SHA-256, validação de expiração e transição atômica `ativo → usado` com `consumido_em`.

#### 🏁 DoD (binário)
1. **PASS se** `pg_constraint` mostra o CHECK de 15 minutos e `token_hash` é único; **FAIL se** TTL/estado divergentes.
2. **PASS se** `git diff -- backend/migrations/001* 002* ... 010*` vazio e 0 backfill; **FAIL se** qualquer edição.
3. **PASS se** P-R3 validada e a função de leitura tem `search_path` fixo + `REVOKE ALL`; **FAIL se** `SECURITY DEFINER` ampla.

---

### RF-05 — Ponte do fragmento e substituta pendingAuthIntent

- **Source SPEC**: `SPEC.md` §8.1 RF-05 · §5.4 · §5.5
- **Constraint Ref**: `ADR.md:64,131-134`; `PRD.md:120-121,181-182`; `auth-hash-intent.ts:1-8,43-82`; `auth-hash-bootstrap.ts:1-43`; `pending-password-setup.ts:1-109`; `guards.tsx:138-144`; `RESEARCH.md:111-127`
- **Depends on**: RF-03, RF-04 · runtime usa o adaptador fake/dev decidido por Q-01, não altera o parse do fragmento
- **Dependency Type**: Hard
- **Layer**: `frontend` — `frontend/src/lib/auth-hash-intent.ts`, `auth-hash-bootstrap.ts`, `auth-intent-session.ts`, `pending-password-setup.ts`, `frontend/src/routes/guards.tsx`
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: specs existentes `auth-hash-intent.spec.ts`, `auth-hash-bootstrap.spec.ts`, `pending-password-setup.spec.ts`; novos `auth-intent-session.ts`/`.spec.ts`; ajuste em `guards.tsx`
- **Framework Detail**: `readAuthHashIntent` passa a classificar `token` opaco (não `access_token`/`refresh_token`); `history.replaceState` antes de qualquer navegação; `POST /auth/recovery/introspect` grava intenção e cookie `pendingAuthIntent` no mesmo handler; prova do link em memória

#### Contexto e impacto de domínio
- **Description**: trocar `supabase.auth.setSession` pela borda Nest e substituir `pendingPasswordSetup` por `pendingAuthIntent` (`sub:origem:intentId`, sem token, TTL ≤15 min). A autoridade é o estado no banco; o cookie é ponteiro de UX. Nenhum commit deixa os dois guardas desligados.
- **Domain Impact**: fecha R-07 (token na barra) e R-05 (sessão duplicada) sem abrir janela em que o usuário navigue ao dashboard com senha ainda pendente.

#### 🛡️ Enforcement técnico
- **Rule**: ordem de `auth-hash-bootstrap.ts:10-13,23-24`; `SPEC.md` §5.4; 0 access em storage/cookie.
- **Failure Mode**: `setSession`; token em cookie/storage; gravar cookie antes de intenção ativa; limpar legado antes da substituta; reload sem guard.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** fragmento com token de recuperação, **Quando** o boot processa, **Então** a URL é reescrita antes da navegação, a borda valida, a intenção fica ativa e `pendingAuthIntent` é gravado no mesmo handler; `RequireSession` redireciona para `/definir-senha?origem=`.
- **Cenário 2 (Falha)**: **Dado** `supabase.auth.setSession`, access em storage ou cookie gravado antes da intenção, **Quando** a spec roda, **Então** falha; `error_code=otp_expired` ⇒ `/link-expirado?motivo=expirado`.
- **Cenário 3 (Borda)**: **Dado** reload sem prova em memória, **Quando** a página carrega, **Então** a intenção continua ativa no servidor, o guard permanece e a tela pede reabertura do link — 0 acesso ao dashboard.

#### 🛠️ Implementação (TDD — teste primeiro)
1. `auth-hash-intent.spec.ts` + `auth-hash-bootstrap.spec.ts` + `auth-intent-session.spec.ts` + `pending-password-setup.spec.ts`: TDD FIRST — fragmento com `token`, `replaceState` antes de `introspect`, intenção ativa antes do cookie, 0 access, reload sem prova; rodar e observar falha antes das mudanças.
2. `auth-hash-intent.ts`: reclassificar para `token` opaco, manter `?origem=`/`?motivo=` e reescrever o comentário da linha 8.
3. `auth-hash-bootstrap.ts`: chamar a borda, gravar intenção e cookie no mesmo handler; `auth-intent-session.ts` guarda a prova em memória; `pending-password-setup.ts` passa a escrever a substituta.
4. `guards.tsx:138-144`: validar `GET /auth/password/intent` antes de decidir; legado removido só na mesma task em que a substituta está ativa.

#### 🏁 DoD (binário)
1. **PASS se** `grep -rn "supabase.auth\|setSession"` nos arquivos da task ⇒ 0 e `replaceState` precede a chamada; **FAIL se** qualquer ocorrência.
2. **PASS se** intenção ativa e cookie escritos no mesmo handler e guard contínuo em reload; **FAIL se** janela sem guarda detectada.
3. **PASS se** 0 access em cookie/storage e nenhum token cru em `pendingAuthIntent`; **FAIL se** qualquer um.

---

### RF-06 — SetPasswordPage via borda Nest sem sessão

- **Source SPEC**: `SPEC.md` §8.1 RF-06 · §5.3 · §5.4
- **Constraint Ref**: `ADR.md:64`; `PRD.md:121,182`; `SetPasswordPage.tsx:27,42-90,107-173,183-188`; `RESEARCH.md:106-107,239-240`; OWASP 2026-12-06
- **Depends on**: RF-04, RF-05
- **Dependency Type**: Hard
- **Layer**: `frontend` + `api` — `frontend/src/pages/SetPasswordPage.tsx`, client HTTP, `backend/apps/cliente/src/auth/password-set.service.ts`
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: `set-password-page.spec.tsx` (existente), `apps/cliente/test/auth-password-set.spec.ts`, client de password set
- **Framework Detail**: `checking|present|absent` preservado; `GET /auth/password/intent` no lugar de `getSession`; `POST /auth/password/set` atômico; `clearPendingPasswordSetup` substituído pela limpeza da intenção; login normal depois

#### Contexto e impacto de domínio
- **Description**: redefinir senha sem sessão Supabase, preservando títulos por origem, `?retorno=` somente no convite e o alerta de erro. Consumo do token, troca do hash, revogação de famílias (RF-08) e limpeza da intenção acontecem na mesma transação.
- **Domain Impact**: remove `updateUser` e a dependência de sessão; alinha OWASP (login normal após reset) sem quebrar PRE-07.

#### 🛡️ Enforcement técnico
- **Rule**: `ADR.md:64`; `SPEC.md` §5.4/§5.5; 0 emissão de access/refresh no consumo.
- **Failure Mode**: `supabase.auth`; sessão emitida; `?retorno=` na recuperação; limpeza da intenção fora da transação; 410 distinto de expirado.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** intenção ativa e prova do link em memória, **Quando** a senha é enviada, **Então** 200 v1, hash substituído, token consumido, intenção limpa e famílias revogadas; login com a nova senha responde 200.
- **Cenário 2 (Falha)**: **Dado** `supabase.auth`, sessão emitida no consumo ou senha inválida, **Quando** a spec roda, **Então** falha; token consumido reusado ⇒ 410 sem troca de senha.
- **Cenário 3 (Borda)**: **Dado** convite com `?retorno=` e recuperação sem ele, **Quando** a tela navega, **Então** convite usa `sanitizeReturnTo` e recuperação cai em `/`; 0 diff em `internal/**`.

#### 🛠️ Implementação (TDD — teste primeiro)
1. `set-password-page.spec.tsx` + `auth-password-set.spec.ts`: TDD FIRST — 0 Supabase, origens, `?retorno=`, consumo/reuso e sem sessão na resposta; rodar e observar falha antes da implementação.
2. `SetPasswordPage.tsx`: trocar `getSession` por `GET /auth/password/intent` mantendo os três estados; `updateUser` por client HTTP; `min(6)` removido via RF-09.
3. `password-set.service.ts`: transação atômica com `hashPassword`, `estado=usado`, `consumido_em`, revogação de famílias e limpeza da intenção.

#### 🏁 DoD (binário)
1. **PASS se** `grep -rn "supabase.auth\|updateUser" frontend/src/pages/SetPasswordPage.tsx` ⇒ 0; **FAIL se** qualquer ocorrência.
2. **PASS se** consumo atômico e 410 em reuso sem escrita de senha; **FAIL se** parcial.
3. **PASS se** 0 access/refresh na resposta e convite/recuperação intactos; **FAIL se** sessão emitida ou origem trocada.

---

### RF-07 — Tela pública de troca com verifyPassword

- **Source SPEC**: `SPEC.md` §8.1 RF-07 · §5.3
- **Constraint Ref**: `ADR.md:64`; `PRD.md:122,183,270`; `RESEARCH.md:173-185`; `password-hasher.ts:67-75`; `auth.controller.ts:31-74`; `session.ts:252-267`
- **Depends on**: RF-01, RF-09
- **Dependency Type**: Hard
- **Layer**: `api` + `frontend` — rota guardada em `backend/apps/cliente/src/auth/**`; tela nova fora de `frontend/src/internal/**`
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: `auth-password-change.spec.ts`, spec da tela nova (fora de `internal/**`), `password-change.service.ts`
- **Framework Detail**: `AuthGuard` + `Principal.sub`; `verifyPassword` no backend; `fetchWithAuth`; chaves i18n existentes; 0 import dinâmico de `internal/**`

#### Contexto e impacto de domínio
- **Description**: autorizar tela pública mínima nova (DV-02 aprovado em D-04) sem reutilizar `SetPasswordPage` com `?origem=troca`, evitando `sanitizeReturnTo` e `use-internal-operator` (`SetPasswordPage.tsx:12,42-50`). Re-verificação ocorre no backend, nunca só no form.
- **Domain Impact**: fecha o critério de aceite RF-07 sem tocar no guard de primeiro acesso do control plane.

#### 🛡️ Enforcement técnico
- **Rule**: `ADR.md:64`; `RESEARCH.md:177-185`; `PRD.md:138`.
- **Failure Mode**: confiar só no form; tela dentro de `internal/**`; `currentPassword` no payload de leitura; 403 em vez de 401.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** usuário autenticado e senha atual correta, **Quando** troca pela tela nova, **Então** 200 v1 e o login com a nova senha funciona.
- **Cenário 2 (Falha)**: **Dado** senha atual errada, **Quando** a rota valida, **Então** 401/400 com erro nomeado e sem PII; nada é alterado.
- **Cenário 3 (Borda)**: **Dado** payload com `sub`/`user_id`, **Quando** valida, **Então** 400 nomeando o campo; `git diff -- frontend/src/internal/` vazio.

#### 🛠️ Implementação (TDD — teste primeiro)
1. `auth-password-change.spec.ts` + spec da tela: TDD FIRST — senha certa/errada, campo de dono, 0 diff em `internal/**`; rodar e observar falha antes da rota/tela.
2. `password-change.service.ts`: `verifyPassword(currentPassword, hash)` antes de `hashPassword`, dono por `Principal.sub`, `set_config` por transação.
3. Tela nova com `fetchWithAuth`, estados e i18n reaproveitados; nenhuma edição em `SetPasswordPage.tsx` além de RF-06/RF-09.

#### 🏁 DoD (binário)
1. **PASS se** `grep -rn "verifyPassword" backend/apps/cliente/src/auth/` inclui a rota de troca; **FAIL se** verificação só no frontend.
2. **PASS se** senha errada ⇒ erro nomeado sem PII e 0 gravação; **FAIL se** aceita.
3. **PASS se** `git diff -- frontend/src/internal/` vazio; **FAIL se** qualquer diff.

---

### RF-08 — Revogação de famílias após troca e recuperação

- **Source SPEC**: `SPEC.md` §8.1 RF-08 · §5.5
- **Constraint Ref**: `ADR.md:64`; `PRD.md:122,270`; `RESEARCH.md:183-185`; `refresh-service.ts:149-183`; `auth.controller.ts:64-74`
- **Depends on**: RF-06, RF-07
- **Dependency Type**: Hard
- **Layer**: `impl` — `backend/apps/cliente/src/auth/refresh-service.ts`, revogações
- **Task Type**: Domain
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: `auth-refresh-family.spec.ts`, extensão de `RefreshService` com revogação por `sub`
- **Framework Detail**: reutilizar `revokeFamily` (`refresh-service.ts:170-183`); nova operação `revokeAllFamiliesForSub` na mesma transação da troca/recuperação; 0 mudança em parâmetros scrypt ou formato do hash

#### Contexto e impacto de domínio
- **Description**: após troca autenticada e após recuperação bem-sucedida, revogar todas as famílias de refresh do dono. O logout atual (`revokeFamilyByToken`) permanece idempotente e continua revogando só a família apresentada.
- **Domain Impact**: limita a janela de sessões derivadas de credencial comprometida, conforme decisão HITL D-04 e OWASP 2026-12-06.

#### 🛡️ Enforcement técnico
- **Rule**: `ADR.md:64`; `SPEC.md` §5.5; `refresh-service.ts:143-167` como padrão de idempotência.
- **Failure Mode**: revogar família de outro `sub`; perder rotação atômica; revogar só o token apresentado; mudar scrypt.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** duas famílias ativas do mesmo dono, **Quando** troca ou recuperação termina, **Então** ambas ficam `revogado` e o refresh antigo ⇒ 401.
- **Cenário 2 (Falha)**: **Dado** falha na revogação, **Quando** a troca roda, **Então** transação inteira faz rollback — senha não muda sem revogação.
- **Cenário 3 (Borda)**: **Dado** famílias de A e B, **Quando** A troca senha, **Então** só as de A são revogadas; logout segue 200 idempotente para token desconhecido.

#### 🛠️ Implementação (TDD — teste primeiro)
1. `auth-refresh-family.spec.ts`: TDD FIRST — duas famílias por dono, reuso ⇒ 401, rollback em falha, isolamento A/B; rodar e observar falha antes da operação.
2. `refresh-service.ts`: `revokeAllFamiliesForSub` com `withClienteAppRole` e GUC do dono; chamar nas duas rotas de troca na mesma transação.
3. Confirmar 0 alteração em `password-hasher.ts` e na lógica de rotação/reuso.

#### 🏁 DoD (binário)
1. **PASS se** famílias do dono revogadas após troca **e** recuperação; **FAIL se** alguma sobrevive.
2. **PASS se** rollback atômico em falha e 0 família de outro dona tocada; **FAIL se** vazamento cross-user.
3. **PASS se** scrypt/rotação/formato inalterados e logout segue idempotente; **FAIL se** parâmetro mudou.

---

### RF-09 — Política de 15 code points em quatro camadas

- **Source SPEC**: `SPEC.md` §8.1 RF-09 · §7.3
- **Constraint Ref**: `ADR.md:64`; `PRD.md:154,275`; `SignupForm.tsx:133,156-159`; `v1/index.ts:31-34`; `password-hasher.ts:4,54-57`; `SetPasswordPage.tsx:86-90`; NIST SP 800-63B-4, 2026-12-06
- **Depends on**: RF-01
- **Dependency Type**: Hard
- **Layer**: `public` + `impl` + `frontend` — contrato, hasher, form de signup, tela de definir senha
- **Task Type**: Domain
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: `auth-password-policy.spec.ts`, `signup-form.spec.tsx`, ajustes nos quatro pontos
- **Framework Detail**: contagem por code points (`[...value].length`), sem composição, Unicode/espaço aceitos, teto ≥64; `min(6)` removido; transição para contas 12..14 sem recusa silenciosa

#### Contexto e impacto de domínio
- **Description**: acabar com as quatro regras divergentes (8..72 bytes, `min(12)` UTF-16, `MIN_PASSWORD_LENGTH=12`, `min(6)`) usando uma única unidade. Nenhuma regra de composição é inventada; blocklist e throttling permanecem fora desta fatia.
- **Domain Impact**: senha aceita no cadastro deixa de ser rejeitada no login; contas 12..14 entram na transição decidida por humano.

#### 🛡️ Enforcement técnico
- **Rule**: `ADR.md:64`; NIST 2026-12-06; 0 segredo exposto em erro de validação.
- **Failure Mode**: medir bytes ou UTF-16; `min(6)` restante; teto 72 mantido; compor maiúscula/número obrigatórios.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** senha de 15 code points com espaço e Unicode, **Quando** form, contrato e hasher validam, **Então** todos aceitam e o hash mantém `ln=17,r=8,p=1`.
- **Cenário 2 (Falha)**: **Dado** 14 code points ou 65, **Quando** valida, **Então** 400 nomeando `password` nos quatro pontos; `min(6)` removido.
- **Cenário 3 (Borda)**: **Dado** conta com senha atual de 12..14 caracteres, **Quando** tenta login/troca, **Então** segue na transição declarada — nenhuma recusa silenciosa e nenhuma promessa de compatibilidade inventada.

#### 🛠️ Implementação (TDD — teste primeiro)
1. `auth-password-policy.spec.ts` + `signup-form.spec.tsx`: TDD FIRST — 14/15/64/65, Unicode, espaço, 0 `min(6)`, 0 `byteLength` como autoridade; rodar e observar falha antes dos ajustes.
2. Ajustar `SignupForm.tsx`, `v1/index.ts`, `password-hasher.ts` e `SetPasswordPage.tsx` para a mesma contagem de code points.
3. Registrar textos i18n existentes; nenhuma literal nova de composição.

#### 🏁 DoD (binário)
1. **PASS se** 15/64 aceitos e 14/65 rejeitados nos quatro pontos; **FAIL se** divergência em qualquer camada.
2. **PASS se** `grep -rn "min(6)\|byteLength" ...` ⇒ 0 como autoridade; **FAIL se** qualquer restante.
3. **PASS se** 0 regras de composição e scrypt inalterado; **FAIL se** parâmetro ou formato mudou.

---

### RF-10 — Invariantes de scrypt, refresh e access em memória

- **Source SPEC**: `SPEC.md` §8.1 RF-10 · §7.1
- **Constraint Ref**: `ADR.md:132-134`; `PRD.md:123,184`; `password-hasher.ts:3-12,44-75`; `refresh-service.ts:28-183`; `session.ts:46-105,252-267`; `session-store.ts:1-45`
- **Depends on**: RF-04, RF-08
- **Dependency Type**: Hard
- **Layer**: `impl` + `frontend` — varredura e specs de invariantes
- **Task Type**: Test
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: `auth-session-invariants.spec.ts`
- **Framework Detail**: `N=2^17`, `r=8`, `p=1`, `maxmem` 256 MiB; refresh opaco SHA-256; `REFRESH_STORAGE_KEY`; `credentials: 'omit'`; 1 refresh em 401

#### Contexto e impacto de domínio
- **Description**: provar que a migração não alterou as invariantes fechadas em `auth-sessao-cliente` — a política de senha muda (RF-09), a derivação não muda. Access continua só em memória, refresh espelhado, 0 store em memória em produção.
- **Domain Impact**: impede regressão de segurança enquanto as três rotas novas são acrescentadas.

#### 🛡️ Enforcement técnico
- **Rule**: `ADR.md:132-134`; `RESEARCH.md:23,249-250`.
- **Failure Mode**: trocar `scrypt` por outra função; store em memória em produção; access em cookie/storage; 2 refresh em 401.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** login, refresh e troca rodando, **Quando** as invariantes são avaliadas, **Então** formato `scrypt$ln=17,r=8,p=1`, refresh com hash/rotação/família e access ausente de storage/cookie.
- **Cenário 2 (Falha)**: **Dado** parâmetro alterado, token em claro ou 2 refresh, **Quando** a spec roda, **Então** falha com o nome da invariante.
- **Cenário 3 (Borda)**: **Dado** 401 transitório (429/5xx) e 401 persistente, **Quando** `fetchWithAuth` trata, **Então** transitório preserva a sessão e persistente limpa memória + espelho.

#### 🛠️ Implementação (TDD — teste primeiro)
1. `auth-session-invariants.spec.ts`: TDD FIRST — parâmetros, formato, hash-only, reuso, 0 storage, 1 refresh e persistente; rodar e observar falha antes de qualquer alteração.
2. Reforçar apenas os pontos que a fatia tocou; nenhuma reescrita de `password-hasher.ts` além de RF-09 e de `refresh-service.ts` além de RF-08.
3. Varredura literal em `backend/apps/cliente/src/auth/` e `frontend/src/session/session.ts`.

#### 🏁 DoD (binário)
1. **PASS se** parâmetros e formato idênticos aos de `password-hasher.ts:3-12`; **FAIL se** qualquer mudança.
2. **PASS se** 0 access em cookie/storage e reuso revoga família; **FAIL se** vazamento ou reuso silencioso.
3. **PASS se** `fetchWithAuth` faz 1 refresh em 401; **FAIL se** 0 ou 2.

---

### RF-11 — Erros nomeados, i18n e a11y

- **Source SPEC**: `SPEC.md` §8.1 RF-11 · §5.3
- **Constraint Ref**: `ADR.md:64,118-129`; `PRD.md:124,185,226`; `SignupForm.tsx:245-277,315-323`; `forgot-password-form.tsx:57-70,106-114`; `SetPasswordPage.tsx:199-207`; `security-logger.ts:1-55`
- **Depends on**: RF-02, RF-03, RF-06, RF-07, RF-09
- **Dependency Type**: Soft
- **Layer**: `frontend` + `api` — mapeamento de envelopes e renderização
- **Task Type**: Test
- **Priority**: P0
- **Risk Level**: Medium
- **Parallelizable**: Yes
- **Artifact**: specs das quatro telas, varredura de log/mensagens
- **Framework Detail**: `fieldErrorEnvelopeSchema`; chaves `auth.signup.*`, `auth.forgot.*`, `auth.setPassword.*`, `auth.linkError.*`, `tenant.*`; `role="alert"`, alvos ≥44px, 375/1280

#### Contexto e impacto de domínio
- **Description**: garantir que nenhum erro cru, token, `sub`, e-mail ou detalhe técnico apareça em log ou tela, preservando as chaves i18n e a acessibilidade das telas existentes e da tela nova de troca.
- **Domain Impact**: mantém a promessa de UX da fatia legada (M8/H7) durante a troca de transporte HTTP.

#### 🛡️ Enforcement técnico
- **Rule**: `ADR.md:64`; `PRD.md:124,226`; `security-logger.ts:4-55` payload fechado.
- **Failure Mode**: toast com mensagem crua; chave removida; literal/hex novo; 429 sem `field`; token em log.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** 400/429/401 forçados na tela, **Quando** renderiza, **Então** mostra só chave i18n com `role="alert"`, `field` nomeado e 0 PII.
- **Cenário 2 (Falha)**: **Dado** erro cru ou token em log, **Quando** a spec roda, **Então** falha nomeando o campo vazado.
- **Cenário 3 (Borda)**: **Dado** 202 uniforme e link expirado, **Quando** a tela renderiza, **Então** textos de `auth.linkError.*` preservados (`expirado`, `consumido`, `invalido`, `sem-sessao`).

#### 🛠️ Implementação (TDD — teste primeiro)
1. Specs das telas: TDD FIRST — 400/429/401, 202, link expirado, 0 PII/token, `role="alert"`; rodar e observar falha antes de qualquer ajuste de mapeamento.
2. Mapear envelopes nomeados para chaves existentes; nenhuma literal ou hex novo.
3. Confirmar `SecurityLogger` com payload fechado em todas as rotas novas.

#### 🏁 DoD (binário)
1. **PASS se** 0 token/`sub`/e-mail/senha em log e mensagem; **FAIL se** qualquer vazamento.
2. **PASS se** chaves i18n e `role="alert"` preservadas e alvos ≥44px; **FAIL se** chave ausente ou alvo menor.
3. **PASS se** 375/1280 sem overflow; **FAIL se** quebra detectada.

---

### RF-12 — Cutover do frontend para clients HTTP

- **Source SPEC**: `SPEC.md` §8.1 RF-12 · §5.3
- **Constraint Ref**: `ADR.md:56-68,131-134`; `PRD.md:125,186`; `RESEARCH.md:99-109`; `session.ts:252-267`; `SignupForm.tsx:11,100-112`; `forgot-password-form.tsx:9,54`; `auth-hash-bootstrap.ts:28`; `SetPasswordPage.tsx:10,69-70,110`
- **Depends on**: RF-05, RF-06, RF-07, RF-09, RF-10
- **Dependency Type**: Hard
- **Layer**: `frontend` — clients HTTP, fachadas, telas e boot
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: clients HTTP dos três fluxos, specs dos clients e das telas, comentário reescrito em `auth-hash-intent.ts:8`
- **Framework Detail**: `fetchWithAuth` como único ponto de Bearer/refresh; envelopes v1 `safeParse`; DVs e máscara de CPF/CNPJ preservados; legado congelado até substituta existir

#### Contexto e impacto de domínio
- **Description**: substituir as 5 chamadas `supabase.auth`/functions por clients HTTP com `fetchWithAuth`, mantendo CPF/CNPJ, convite/recuperação, erros nomeados e i18n. Nenhuma tela é considerada migrada sem client + smoke (regra `backend-exige-frontend-integrado`).
- **Domain Impact**: fecha a meta M1 (5 chamadas → 0) sem apagar o cliente Supabase legado antes da substituta.

#### 🛡️ Enforcement técnico
- **Rule**: `ADR.md:131-134`; `PRD.md:142-144`; 0 header `Authorization` montado à mão.
- **Failure Mode**: `supabase` restante; fachada com assinatura alterada; 401 não tratado; limpeza do legado antes do cutover.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** as telas fiadas, **Quando** os fluxos rodam, **Então** `fetchWithAuth` injeta Bearer, os envelopes v1 são validados e 0 chamada Supabase aparece na aba Network.
- **Cenário 2 (Falha)**: **Dado** chamada legada restante ou header manual, **Quando** o grep roda, **Então** falha com arquivo:linha.
- **Cenário 3 (Borda)**: **Dado** 401 persistente, **Quando** o client trata, **Então** sessão limpa e erro nomeado; comentário em `auth-hash-intent.ts:8` reescrito para 0 falso positivo no grep.

#### 🛠️ Implementação (TDD — teste primeiro)
1. Specs dos clients e das telas: TDD FIRST — 0 `supabase.auth`/functions, `fetchWithAuth`, envelopes, DVs e convite/recuperação; rodar e observar falha antes de escrever o client.
2. Clients HTTP com `safeParse` dos schemas de RF-01; fachadas preservam assinaturas públicas.
3. Reescrever o comentário em `auth-hash-intent.ts:8`; legado permanece até RF-13 passar.

#### 🏁 DoD (binário)
1. **PASS se** `grep -rn "supabase.auth\|supabase.functions"` nos quatro paths ⇒ 0; **FAIL se** qualquer chamada ou comentário antigo.
2. **PASS se** `fetchWithAuth` presente em todos os clients e 1 refresh em 401; **FAIL se** header manual.
3. **PASS se** `git diff` em `frontend/src/internal/**` e legado Supabase vazio; **FAIL se** limpeza antecipada.

---

### RF-13 — Smoke dos três fluxos na tela e QA

- **Source SPEC**: `SPEC.md` §8.1 RF-13 · §9
- **Constraint Ref**: `ADR.md:118-129`; `PRD.md:126,187,237-243`; `RESEARCH.md:255-259`; regra `checklist-fechamento-fatia-migracao`
- **Depends on**: RF-02, RF-03, RF-06, RF-07, RF-08, RF-11, RF-12
- **Dependency Type**: Hard
- **Layer**: browser em `http://localhost:5173` + QA
- **Task Type**: Test
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: registro do smoke, checklist de 6 itens marcado com execução, reexecução dos testes do QA
- **Framework Detail**: `scripts/start-dev.sh` + `scripts/migrate-dev.sh`; login Nest; signup→login, recuperação→`SetPasswordPage`→login, troca certa/errada; 0 401 em página limpa; console limpo; 375/1280

#### Contexto e impacto de domínio
- **Description**: provar na tela os três fluxos ponta a ponta. Fetch cru não prova frontend integrado; sem smoke, a fatia fica como "backend pronto". D-06 segue BLOQUEADO e R-G permanece declarado — nenhum é apresentado como resolvido pelo smoke.
- **Domain Impact**: bloqueia a conclusão falsa da fatia e mantém o sinal de rollback de `PRD.md:34` observável.

#### 🛡️ Enforcement técnico
- **Rule**: `ADR.md:118-129`; `PRD.md:237-245`; checklist de 6 itens.
- **Failure Mode**: checklist marcado sem execução; smoke só de API; 401 mascarado; 375/1280 ignorados; D-07 com data inventada.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** frontend fiado e canais decididos, **Quando** o smoke roda no browser, **Então** signup→login, recuperação→definir senha→login e troca certa/errada completam; 0 401 em página limpa e console limpo.
- **Cenário 2 (Falha)**: **Dado** 401 persistente, falta de perfil, token em log ou troca com senha errada aceita, **Quando** o smoke falha, **Então** fatia não é concluída e rollback é sinalizado antes do PR.
- **Cenário 3 (Borda)**: **Dado** 375px e 1280px, **Quando** os fluxos rodam, **Então** sem overflow; golden segue `BLOQUEADO`, R-G declarado e 0 afirmação de isolamento em produção.

#### 🛠️ Implementação (TDD — teste primeiro)
1. Escrever a asserção de smoke (6 itens, 3 fluxos, 0 401, console limpo, 375/1280) **antes** de executar; rodar e observar falha no estado atual.
2. Executar `bash scripts/start-dev.sh` e `bash scripts/migrate-dev.sh`; percorrer os três fluxos no browser.
3. Marcar cada item do checklist só com evidência observada; QA reexecuta os testes após o cutover; nenhuma data de release é inventada.

#### 🏁 DoD (binário)
1. **PASS se** 6 itens marcados com execução real e 0 401; **FAIL se** item marcado sem smoke.
2. **PASS se** os três fluxos completam na tela em 375/1280 e console limpo; **FAIL se** apenas fetch cru foi verificado.
3. **PASS se** QA reexecutou e handoff declara D-06 BLOQUEADO, R-G, E2 aberto e D-07 sem data; **FAIL se** resultado reivindicado sem execução.

---

### NFR-01 — Dono, C2, E2 aberto, golden e R-G

- **Source SPEC**: `SPEC.md` §8.1 NFR-01 · §3 · §4 · §13.2
- **Constraint Ref**: `ADR.md:131-134,192-196`; `PRD.md:128,189,258`; `RESEARCH.md:244-260`; `001_cliente_auth.sql:47-87`; `cliente-app-role.ts:1-25`
- **Depends on**: RF-04, RF-05, RF-07
- **Dependency Type**: Hard
- **Layer**: `impl` + redação de handoff
- **Task Type**: Test
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: spec de 2 donos, varredura literal, handoff com rótulos "prova local E1", E2 🔴, golden `BLOQUEADO` e R-G
- **Framework Detail**: `Principal.sub` validado; `set_config` por transação; RLS `FORCE`; 0 `auth.uid()`; 404 sem PII; função estreita de leitura por hash

#### Contexto e impacto de domínio
- **Description**: garantir que nenhum dado de A aparece para B, que o dono vem só do token e que nenhum handoff afirma isolamento em produção antes de E2. Golden permanece BLOQUEADO sem baseline dos três fluxos e R-G fica declarado, sem promessa de M2.
- **Domain Impact**: impede duas armadilhas registradas no RESEARCH — falsa prova de isolamento e baseline de golden fabricado.

#### 🛡️ Enforcement técnico
- **Rule**: `ADR.md:192-196`; PRD §13; `RESEARCH.md:255-259`.
- **Failure Mode**: `auth.uid()` reintroduzido; `tenant_id` em payload; frase de isolamento; 0 divergência afirmada; R-G escondido.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** A e B autenticados, **Quando** usam os três fluxos, **Então** só a identidade de cada um é tocada e `app.cliente_sub` é definido na transação.
- **Cenário 2 (Falha)**: **Dado** tentativa de acesso ao intent/credencial de B, **Quando** avaliada, **Então** 404/410 fixo sem eco; `rg "auth.uid()|tenant_id"` no módulo ⇒ 0 em payload.
- **Cenário 3 (Borda)**: **Dado** E2 não executado e golden sem fixture dos três fluxos, **Quando** o handoff é lido, **Então** produção é 🔴, golden é `BLOQUEADO` e R-G em `accounts.service.ts:217,252` aparece declarado sem prometer M2.

#### 🛠️ Implementação (TDD — teste primeiro)
1. Spec de 2 donos: TDD FIRST — cross-user 404/410, GUC por transação, 0 `auth.uid()`/`tenant_id`; rodar e observar falha antes de ajustar filtros.
2. Reforçar `withClienteAppRole` e filtros por `sub` em todas as rotas novas.
3. Redigir handoff com rótulos explícitos: "prova local E1; E2 aberto; produção 🔴", "golden BLOQUEADO" e "R-G declarado".

#### 🏁 DoD (binário)
1. **PASS se** A não vê dados de B e 0 `auth.uid()`/`tenant_id` em payload; **FAIL se** vazamento.
2. **PASS se** handoff afirma E2 aberto, golden BLOQUEADO e R-G; **FAIL se** frase de isolamento em produção ou 0 divergência.
3. **PASS se** 0 tabela/RPC de convite ou tenant no `CLIENTE_DB`; **FAIL se** qualquer uma aparece.

---

### NFR-02 — Rollback aditivo e fronteira fechada

- **Source SPEC**: `SPEC.md` §8.1 NFR-02 · §4 · §10
- **Constraint Ref**: `ADR.md:134,198-200`; `PRD.md:136-144`; `RESEARCH.md:93,161`; `migrations/002..010`
- **Depends on**: RF-04, RF-12
- **Dependency Type**: Hard
- **Layer**: verificação de diff e redação de rollback
- **Task Type**: Test
- **Priority**: P0
- **Risk Level**: Medium
- **Parallelizable**: No
- **Artifact**: relatório de diff, handoff com rollback aditivo e Q-01/Q-02 decididas em 2026-12-06 com envio real como dívida
- **Framework Detail**: `git diff` em `frontend/src/internal/**`, quota/tenant/PSP e `backend/migrations/002..010`; 0 `DROP`/`DELETE`/backfill; nenhum provedor/URL/DSN/RPC

#### Contexto e impacto de domínio
- **Description**: verificar que a fatia não escorreu para território excluído e que o rollback preserva a substituta e os dados. A limpeza do cliente Supabase, Edge e cookie legado fica para ciclo posterior.
- **Domain Impact**: impede que a correção de um fluxo de auth reabra AF-1/tenant/PSP ou destrua dados de `cliente`.

#### 🛡️ Enforcement técnico
- **Rule**: `ADR.md:134,198-200`; `PRD.md:136-144`.
- **Failure Mode**: diff em `internal/**`; edição de `001`/`002..010`; `DROP`/`DELETE`/backfill; provedor/URL/DSN escrito sem HITL; limpeza do legado antes da substituta.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** a branch pronta, **Quando** o diff é varrido, **Então** só paths da ADR aparecem e o handoff descreve rollback por desativação de rotas, sem corte de dados.
- **Cenário 2 (Falha)**: **Dado** arquivo proibido no diff ou `DROP`/backfill, **Quando** a varredura roda, **Então** falha listando path e motivo.
- **Cenário 3 (Borda)**: **Dado** Q-01/Q-02 decididas por HITL em 2026-12-06, **Quando** o handoff é lido, **Então** adaptador fake/dev e RPC legada aparecem como decisões humanas, e o envio real como dívida de ADR próprio — nenhum provedor inventado.

#### 🛠️ Implementação (TDD — teste primeiro)
1. Escrever a asserção de fronteira (paths proibidos, 0 `DROP`/backfill, 0 provedor/DSN) **antes** da varredura final; rodar e observar falha no estado atual.
2. Executar `git diff` nos paths de §8.3 e corrigir qualquer vazamento.
3. Registrar rollback aditivo, decisões Q-01/Q-02 e a dívida de envio real no handoff; nenhuma edição em arquivos de config.

#### 🏁 DoD (binário)
1. **PASS se** `git diff` nos paths proibidos vazio; **FAIL se** qualquer arquivo proibido tocado.
2. **PASS se** 0 `DROP`/`DELETE`/backfill e substituta preservada no rollback; **FAIL se** corte de dados.
3. **PASS se** handoff registra Q-01/Q-02 decididas em 2026-12-06 e a dívida de envio real com dono de ADR próprio; **FAIL se** decisão inventada ou dívida omitida.

---

### NFR-03 — Gates, checks e HITL bloqueantes

- **Source SPEC**: `SPEC.md` §8.1 NFR-03 · §9 · §12
- **Constraint Ref**: `ADR.md:118-129,160-174`; `PRD.md:188,190`; `harness.config.json`; `scripts/check-adr.mjs`; `checks.mjs`
- **Depends on**: RF-10, RF-13, NFR-01, NFR-02
- **Dependency Type**: Hard
- **Layer**: verificação final + redação de evidência
- **Task Type**: Test
- **Priority**: P0
- **Risk Level**: Medium
- **Parallelizable**: No
- **Artifact**: saídas de `check-adr.mjs`, `runPrdChecks`, backend/root gates, spec-gate 9/9 e tasks-gate 9/9; handoff com divergências
- **Framework Detail**: `check-adr.mjs` verifica só forma; `runPrdChecks` é estrutural; gates de código são executados pelos agentes responsáveis; nenhum resultado é reivindicado sem execução

#### Contexto e impacto de domínio
- **Description**: fechar a unidade com evidência honesta: 37/37, `ok=true` com PRD-01/ADR-01/ADR-02 PASS, 9/9 nos dois gates de SDD, suíte verde e smoke executado, com Q-01/Q-02 decididas e D-06, R-G e E2 ainda com dono.
- **Domain Impact**: separa conformidade estrutural de prova de comportamento e impede "done" fabricado.

#### 🛡️ Enforcement técnico
- **Rule**: `ADR.md:17-19,118-129`; `harness.config.json`; 1 ADR = 1 branch = 1 PR futura = 1 revisão humana.
- **Failure Mode**: marcar completo sem evidência; promover ADR sem aprovação; esconder gate FAIL; afirmar resultado não executado.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** SPEC/TASKS entregues, **Quando** os checks rodam, **Então** 37/37, `ok=true` com ADR-01 PASS, 9/9 e gates de código 0 falhas após execução.
- **Cenário 2 (Falha)**: **Dado** qualquer check FAIL ou gate vermelho, **Quando** a verificação roda, **Então** a unidade não é completada e o gap é listado com severidade.
- **Cenário 3 (Borda)**: **Dado** golden BLOQUEADO e E2 aberto, **Quando** o handoff é lido, **Então** 0 divergência e 0 isolamento em produção são afirmados; nenhuma data de release é inventada.

#### 🛠️ Implementação (TDD — teste primeiro)
1. Escrever a asserção de saída (37/37, `ok=true`, 9/9, 0 falhas nos gates, rótulos no handoff) **antes** de marcar a task concluída; rodar e observar falha no estado atual.
2. Executar `node .agents/skills/adr-authoring/scripts/check-adr.mjs`, `runPrdChecks` e os comandos de `harness.config.json` pelos agentes responsáveis.
3. Registrar evidência crua; submeter ao code-reviewer; nenhuma branch, PR ou merge é criado nesta task.

#### 🏁 DoD (binário)
1. **PASS se** 37/37, `ok=true` com ADR-01 PASS, spec-gate 9/9 e tasks-gate 9/9 medidos; **FAIL se** qualquer check FAIL.
2. **PASS se** gates de código terminam 0 falhas após execução e handoff registra Q-01/Q-02 decididas, além de D-06, R-G e E2; **FAIL se** resultado reivindicado sem execução.
3. **PASS se** `ADR.md` segue `proposed` e nenhuma branch/PR/merge existe; **FAIL se** promoção automática.

---

## 5. Coverage Validation

| Verificação | Resultado auditável |
|---|---|
| 16 requisitos da SPEC convertidos em 16 seções (`RF-01..RF-13`, `NFR-01..NFR-03`) | 1:1 com `SPEC.md` §8.4; 16 IDs na tabela da §2 e 16 seções `### <ID> — <título>` na §4; 0 órfão |
| Origem explícita de cada task | `Source SPEC` + `Constraint Ref` com `arquivo:linha` em todas as seções |
| BDD completo por task | 3 cenários (Sucesso / Falha / Borda) em todas as 16 seções |
| TDD antes da implementação | 16 marcadores `#### 🛠️ Implementação (TDD — teste primeiro)`; o primeiro passo de cada um cria/roda o teste |
| Grafo Mermaid | 16 nós conectados, 0 ciclo, raiz `RF-01`; sem macro-tarefa fora da SPEC |
| Contrato e borda | v1 `strictObject` aditivo sem dono no payload; signup invite-only; 202 uniforme sem token; 0 provedor no diff (RF-01..RF-03) |
| Token e estágio | DDL `011` aditiva com TTL 15 min, hash SHA-256, revogação no consumo; `pendingAuthIntent` com intenção ativa antes do cookie e 0 janela sem guarda (RF-04/RF-05) |
| Senha e revogação | 15 code points nos quatro pontos; `verifyPassword` na troca; famílias revogadas após troca e recuperação; scrypt/refresh inalterados (RF-07..RF-10) |
| Frontend e fechamento | `fetchWithAuth`, 0 Supabase nos fluxos, erros nomeados/i18n/a11y, smoke dos 3 fluxos com 0 401 e 375/1280 (RF-11..RF-13) |
| Segurança e riscos | `Principal.sub`/GUC/C2, 0 `auth.uid()`, golden BLOQUEADO, R-G declarado, E2 aberto, Q-01/Q-02 decididas, adendo 201 sem enumeração e envio real como dívida com dono (NFR-01/NFR-03) |
| Rollback e limites | Aditivo, substituta preservada; `internal/**`, quota/tenant/PSP e `002..010` fora (SPEC §10; NFR-02) |
| Checkbox e execução | 0 checkbox neste arquivo; nenhuma task executada; nenhum resultado reivindicado |
| Marcador de escopo | `<!-- scope: adr/ADR-001 -->` no cabeçalho, casa com a linha de `ADR-INDEX.md` |

## 6. tasks-gate — veredito item a item

| # | Item (`asserts/tasks-gate.md`) | Veredito | Evidência |
|---|---|---|---|
| 1.1 | Traceability 1:1 | ✅ | 16 IDs da tabela = 16 seções = 16 RF/NFR da SPEC (§8.4); 0 ID inventado. |
| 1.2 | Metadata Enrichment | ✅ | Toda seção traz Priority, Risk, Task Type, Depends on/Dependency Type, Layer, Artifact, Framework Detail. |
| 1.3 | Layer-to-Folder Mapping | ✅ | Paths reais: `backend/apps/cliente/src/auth/**`, `backend/libs/shared-contracts/src/v1/**` (acréscimo), `backend/migrations/011_cliente_auth_flows.sql` (planejada), `backend/apps/cliente/test/**`, `frontend/src/{components/auth,components/shadcn/auth,pages,boot,lib}/**`, `frontend/src/routes/guards.tsx`, `frontend/src/session/session.ts`, `scripts/start-dev.sh`, `scripts/migrate-dev.sh`; legado citado só como fonte. |
| 2.1 | BDD Scenarios | ✅ | 3 cenários por seção (Sucesso / Falha / Borda). |
| 2.2 | TDD Order | ✅ | 16 marcadores `#### 🛠️ Implementação (TDD — teste primeiro)`; o primeiro passo de cada seção cria/roda o teste antes de qualquer implementação. |
| 2.3 | Granularidade | ✅ | Tasks atômicas; RF-05 e RF-12 (maior acoplamento) subdivididas em 4/3 passos observáveis, uma responsabilidade por item; cada uma estimável em <2h. |
| 3.1 | Mermaid Graph | ✅ | 16 nós, 0 ciclo, 0 órfão (raiz `RF-01`); Q-01/Q-02 decididas e desbloqueio registrados em prosa, D-06/E2 seguem como rótulos de bloqueio; nenhum é nó de macro-tarefa. |
| 3.2 | Consistency Check | ✅ | Nenhuma macro-tarefa inventada: contrato vem de `v1/index.ts:3-24`; signup de `PRD.md:269` + `signup-public/index.ts:118-161`; 202 de `forgot-password-form.tsx:73-77` + OWASP 2026-12-06; token de `RESEARCH.md:226-240` + `001:25-33`; estágio de `pending-password-setup.ts:9-11` + `guards.tsx:138-144`; política de `SignupForm.tsx:156-159` + NIST 2026-12-06; revogação de `refresh-service.ts:170-183`. Divergências registradas em `SPEC.md` §13.2 e `ADR.md` §10. |
| 4.1 | DoD Per Task | ✅ | `#### 🏁 DoD (binário)` em todas as 16 seções, com critério PASS/FAIL observável. |

**Veredito**: **PASS (9/9 ✅)**. Gaps: nenhum (0 🔴/🟠/🟡/🟢). Adendo 2026-12-06 registrado no ADR §16 (201 genérico no signup, sem PII/escrita/enumeração) e refletido em RF-02. Ressalvas fora do gate: **Q-01/Q-02** decididas em 2026-12-06 e desbloqueiam RF-02/RF-03; envio real de e-mail é dívida explícita para ADR próprio; **D-06/D-07** abertas; **golden BLOQUEADO** sem baseline dos três fluxos; **R-G** em `accounts.service.ts:217,252` declarado; **E2** aberto com produção 🔴 e 0 afirmação de isolamento; nenhum PASS de RF/NFR reivindicado neste batch.

## 7. Limites

Nenhuma task foi executada nesta revisão. Nenhuma branch, commit, PR, merge, promoção de fase/portão, dependência, migration, `package.json`, lockfile, `workflow-state.json`, config, Jira, GitHub ou provedor de entrega foi criado ou alterado. `next_gate: P0`; os demais HITL seguem como pré-condição para implementação e merge. Rollback é aditivo e preserva a substituta; migrations legadas e serviço Supabase não são editados. `ADR.md` permanece `proposed` e intocado; a linha do `ADR-INDEX.md` permanece `in-progress`/`unit: adr`. Q-01/Q-02 e o adendo 201 foram decididos em 2026-12-06; D-06, D-07, R-G e E2 seguem com seus donos; nenhum valor de DSN, role, porta, senha, baseline ou data de release é fixado e o envio real de e-mail fica como dívida de ADR próprio.
