<!-- scope: adr/ADR-001 -->
# Execution Backlog — ADR-001: auth do operador no control-plane (fronteira modular Java-ready, credenciais próprias, sessão/MFA em DB e contrato v1 aditivo)

## 1. Traceability Context

- **Layout vigente (por ADR)**: `Source ADR`: `.spec/prd/control-plane-auth-nest/ADRs/ADR-001-auth-borda/ADR.md` · `Source SPEC`: o `SPEC.md` do mesmo diretório. Não há `PLAN.md` — o ADR já é o plano.
- **Goal**: explodir cada um dos 15 `RF`/`NFR` da SPEC em ticket TDD-ready, com metadados, BDD de sucesso/falha/borda e teste antes da implementação.
- **Escopo desta revisão (2026-12-06)**: somente este arquivo e `SPEC.md` no diretório do ADR. **Nenhuma task abaixo foi executada**; nenhum checkbox existe neste arquivo; nenhuma dependência, migration, config, estado, branch, commit ou PR foi criado. `next_gate: P0` com HITL de implementação (`ADR.md` §1; `PRD.md:328-334`).
- **Decisões fixas (D-02..D-06, Q-01 e Q-02)**: fronteira modular com `domain/` puro, `application/`, `adapters/`, `public/` e v1 como ACL; D-02 export de hash em staging, bcrypt transitório, re-hash scrypt no 1º login, `sub` preservado; D-03 MFA híbrido, AES-256-GCM com `key_id`, janela ±1 e replay guard; D-04 sessão/refresh/família/revogações em DB, guard assíncrono, access em memória, recuperação no Supabase com re-login e papel único `super_admin`; D-05 mapa `kid→PEM`; D-06 contrato aditivo; Q-01 `mfa` é autoridade e `aal` derivado; Q-02 `backend/libs/security` compartilhada (`SPEC.md` §5.4/§5.5; `ADR.md` §4/§11).
- **Rastreio**: PRD aprovado em §16 (`PRD.md:328-334`); RF-01..RF-12 e NFR-01..NFR-04 em `PRD.md:123-140`; RESEARCH + parecer em `.spec/prd/control-plane-auth-nest/RESEARCH.md`; Jira `AF-8` em Development Ready; divergências D-07 BLOQUEADO e E2 aberto (`SPEC.md` §13.2).
- **Brain**: `brain_search` executado com o pedido literal antes da leitura, com variações de domínio e contraponto global. Notas lidas integralmente: `regras/projetos/atlas-financeiro/control-plane-auth-ciclo`, `regras/projetos/atlas-financeiro/control-plane-auth-decisoes-tecnicas`, `arquitetura/projetos/atlas-financeiro/control-plane-arquitetura-java-ready`. Nenhum achado do brain é fonte de estado de arquivo — os fatos vêm de `arquivo:linha` na `SPEC.md` §13.

## 2. Sprint Summary

| Phase | Task ID | Type | Priority | Risk | Complexity | Status |
|---|---|---|---|---|---|---|
| P0 — contrato | RF-01 | API | P0 | High | 4 | Todo |
| P0 — DDL/runner | RF-02 | Infra | P0 | High | 5 | Todo |
| P0 — estrutura | RF-08 | Infra | P0 | High | 4 | Todo |
| P0 — lib compartilhada | RF-09 | Domain | P0 | High | 4 | Todo |
| P0 — chaves | RF-06 | Infra | P0 | High | 4 | Todo |
| P0 — login/rehash | RF-03 | API | P0 | High | 5 | Todo |
| P0 — sessão/refresh | RF-04 | API | P0 | High | 5 | Todo |
| P0 — MFA | RF-05 | API | P0 | High | 5 | Todo |
| P0 — papel/sessão | RF-07 | API | P0 | High | 4 | Todo |
| P1 — frontend | RF-10 | API | P0 | High | 5 | Todo |
| P1 — recuperação | RF-11 | API | P0 | High | 4 | Todo (mecanismo em Q aberta) |
| P1 — smoke | RF-12 | Test | P0 | High | 4 | Todo (D-07 sem data) |
| P1 — segurança | NFR-01 | Test | P0 | High | 4 | Todo |
| P1 — E2/golden | NFR-02 | Test | P0 | Medium | 3 | Todo (E2 aberto; D-07 BLOQUEADO) |
| P2 — gates | NFR-03 | Test | P0 | Medium | 3 | Todo |

> 15 IDs na tabela ↔ 15 seções `### <ID> — <título>` na §4 ↔ 15 requisitos em `SPEC.md` §8.1/§8.2 (`RF-01..RF-12`, `NFR-01..NFR-03`). Sem órfãos e sem ID inventado. 1:1 com `SPEC.md` §8.4.

## 3. Dependency Graph

```mermaid
graph TD
    RF-01 --> RF-03
    RF-01 --> RF-05
    RF-01 --> RF-07
    RF-01 --> RF-10
    RF-02 --> RF-03
    RF-02 --> RF-04
    RF-02 --> RF-05
    RF-02 --> RF-07
    RF-08 --> RF-03
    RF-08 --> RF-04
    RF-08 --> RF-05
    RF-08 --> RF-06
    RF-08 --> RF-07
    RF-09 --> RF-03
    RF-09 --> RF-04
    RF-06 --> RF-03
    RF-06 --> RF-04
    RF-03 --> RF-04
    RF-04 --> RF-07
    RF-04 --> RF-10
    RF-04 --> RF-11
    RF-05 --> RF-07
    RF-05 --> RF-12
    RF-05 --> NFR-01
    RF-07 --> RF-10
    RF-07 --> RF-12
    RF-07 --> NFR-01
    RF-10 --> RF-11
    RF-10 --> RF-12
    RF-10 --> NFR-01
    RF-11 --> RF-12
    RF-11 --> NFR-02
    RF-12 --> NFR-02
    RF-12 --> NFR-03
    NFR-01 --> NFR-03
    NFR-02 --> NFR-03
```

Todos os 15 IDs aparecem no grafo; 0 ciclo e 0 órfão (raízes `RF-01`, `RF-02`, `RF-08`, `RF-09`). HITL de implementação/branch é pré-condição de código; **D-07** mantém golden/smoke BLOQUEADO (RF-12/NFR-02), **E2** é pré-condição de qualquer frase de isolamento (NFR-02/NFR-03), a **mecanismo de recuperação** é pergunta aberta (RF-11) e o **TTL de refresh/challenge** é configurável sem número inventado (RF-04/RF-05) — nenhuma é pré-condição de escrita de teste.

---

## 4. Task Backlog

### RF-01 — Contrato v1 aditivo do operador e Q-01 (mfa autoridade, aal derivado)

- **Source SPEC**: `SPEC.md` §8.1 RF-01 · §5.3 · §5.4 · §7.1
- **Constraint Ref**: `ADR.md` §4, §8, §11; `PRD.md:134,196`; `v1/index.ts:31-61,334-357,853-857`; `token-verifier.ts` (`Principal.mfa`); `internal-client.ts:145-158`; `operator-gate.ts:120-127`; `authz.spec.ts:64-71`
- **Depends on**: — (raiz do grafo)
- **Dependency Type**: Hard
- **Layer**: `public` — `backend/libs/shared-contracts/src/v1/index.ts`; reexport em `frontend/src/contract/v1.ts`
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: `controlPlaneCheckResponse`, `operatorLoginRequest`, `operatorSessionResponse`/`operatorSessionEnvelope`, `operatorMfaFactor`/`operatorMfaFactorsEnvelope`, `operatorMfaEnrollEnvelope`, `operatorMfaChallengeRequest`/`operatorMfaChallengeEnvelope`, `operatorMfaVerifyRequest`/`operatorMfaVerifyEnvelope`, `operatorMfaUnenrollRequest`; `libs/shared-contracts/src/v1/__tests__/operator-auth-contract.spec.ts`
- **Framework Detail**: Zod `strictObject`, `version: z.literal('v1')`, `z.email()`, `password: z.string().min(1)`; reuso de `loginResponse`, `refreshResponse`, `refreshRequest`, `logoutRequest`, `logoutResponse`, `authFlowAckEnvelope` e `authFlowErrorEnvelope`; nenhum schema existente editado

#### Contexto e impacto de domínio
- **Description**: acrescentar ao v1 as formas do operador sem editar `checkResponse`, `loginRequest`, `meResponse` ou qualquer schema congelado. `controlPlaneCheckResponse` declara `context: 'control-plane'`; `operatorLoginRequest` aceita senha legada curta; a sessão expõe id, role, mfa e aal derivado; MFA é aditivo. Q-01 fica congelada: `mfa` é a autoridade e `aal` é derivado na emissão (`aal2` se `mfa`, senão `aal1`), lido pelo frontend apenas para a chave de cache.
- **Domain Impact**: congela a borda Nest↔frontend antes de qualquer rota; sem isso o cutover fica invisível aos testes e `checkResponse` continuaria divergindo do control-plane.

#### 🛡️ Enforcement técnico
- **Rule**: `SPEC.md` §5.3/§5.4; `ADR.md` §8; acréscimo aditivo (`v1/index.ts:3-7`).
- **Failure Mode**: aceitar `user_id`/`sub`/`tenant_id`/`role`/`mfa`/`aal` no request; editar schema antigo; envelope sem `version: v1`; tornar `aal` autoridade.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** payload válido de login, sessão e MFA, **Quando** os schemas validam, **Então** aceitam e os envelopes exigem `version: v1`; `mfa=true` produz `aal2` e `mfa=false` produz `aal1` no teste de derivação.
- **Cenário 2 (Falha)**: **Dado** campo `user_id`, `sub`, `tenant_id`, `role`, `mfa` ou `aal` no request, **Quando** `safeParse` roda, **Então** rejeita nomeando o campo e nada é persistido.
- **Cenário 3 (Borda)**: **Dado** `checkResponse` existente e o novo `controlPlaneCheckResponse`, **Quando** o diff é lido, **Então** só houve acréscimo; o cliente continua validando seu contexto e o control-plane o seu.

#### 🛠️ Implementação (TDD — teste primeiro)
1. `operator-auth-contract.spec.ts`: TDD FIRST — casos de sucesso, campos de dono/`aal`/`mfa`/`role`, `checkResponse` intacto e derivação `mfa → aal`; rodar e observar falha antes dos schemas.
2. `v1/index.ts`: acrescentar schemas no fim do arquivo, exportar tipos inferidos, sem tocar `loginRequest`/`checkResponse`/`meResponse`.
3. `frontend/src/contract/v1.ts`: reexportar os novos nomes; nenhum import de app/service/provider.
4. `authz.spec.ts`: validar a resposta de `/auth/check` com `controlPlaneCheckResponse` no teste, sem alterar o corpo atual.

#### 🏁 DoD (binário)
1. **PASS se** todos os envelopes parseiam e 0 campo de dono/`aal`/`mfa`/`role` é aceito no request; **FAIL se** qualquer campo proibido passa.
2. **PASS se** `git diff -- backend/libs/shared-contracts/src/v1/index.ts` contém só adições; **FAIL se** linha existente é modificada/removida.
3. **PASS se** o teste prova `mfa=true ⇒ aal=aal2` e `mfa=false ⇒ aal=aal1`; **FAIL se** `aal` vier do cliente ou for autoridade.

---

### RF-02 — DDL aditiva 012 no schema control_plane e fiação do runner

- **Source SPEC**: `SPEC.md` §8.1 RF-02 · §5.1 · §5.2 · §7.1
- **Constraint Ref**: `ADR.md` §4, §8, §13; `PRD.md:121,151,198`; `database.providers.ts:14-36`; `database.tokens.ts:3-10`; `001_cliente_auth.sql:7-16,47-117`; `scripts/migrate-dev.sh`; `RESEARCH.md` §3.3
- **Depends on**: — (raiz do grafo)
- **Dependency Type**: Hard
- **Layer**: `backend/migrations/012_control_plane_auth.sql` + `scripts/migrate-dev.sh`/runner do control-plane + `backend/apps/control-plane/test/support/**`
- **Task Type**: Infra
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: `012_control_plane_auth.sql`; runner/guard do control-plane; `apps/control-plane/test/operator-auth-migration.spec.ts`
- **Framework Detail**: SQL transacional idempotente, `CREATE SCHEMA IF NOT EXISTS`, `CREATE ROLE ... NOLOGIN` condicional, `CREATE TABLE IF NOT EXISTS`, policies `TO control_plane_app_role` sobre `app.control_plane_sub`, funções `SECURITY DEFINER` estreitas com `search_path` fixo

#### Contexto e impacto de domínio
- **Description**: criar a base física do control-plane no schema `control_plane` com `operators`, famílias/tokens de refresh, revogações, segredos MFA com `key_id` e challenges. O `operator_password_intents` é **N/A** justificado: nenhum reset/troca migra nesta fatia; a recuperação é RF-11 e a única mutação é o re-hash no login. A `012` é aplicada **somente** em `CONTROL_PLANE_DATABASE_URL`; `scripts/migrate-dev.sh` hoje aplica tudo em `CLIENTE_DATABASE_URL`, então a fiação do runner é parte da task.
- **Domain Impact**: o provider e os tokens já referenciam `control_plane`/`control_plane_app_role` sem DDL; sem esta task nenhuma sessão/credencial pode persistir e o guard assíncrono não tem fonte.

#### 🛡️ Enforcement técnico
- **Rule**: `SPEC.md` §5.2; `ADR.md` §13; `001_cliente_auth.sql` como padrão; D-04.
- **Failure Mode**: `012` aplicada no banco do cliente; edição de `001..011`; tabela sem `sub`/policy; `operator_password_intents` criado sem fluxo; função `SECURITY DEFINER` ampla; `DROP`/backfill; segredo em claro.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** banco de teste do control-plane, **Quando** a `012` é aplicada pelo runner correto, **Então** todas as tabelas existem com RLS `FORCE`, grants e funções estreitas; 2ª aplicação é no-op.
- **Cenário 2 (Falha)**: **Dado** `012` no caminho do cliente, edição de `001..011` ou tabela sem policy, **Quando** a spec roda, **Então** falha apontando a divergência.
- **Cenário 3 (Borda)**: **Dado** `operator_password_intents` ausente, **Quando** a SPEC é lida, **Então** o N/A tem motivo e nenhum fluxo de senha é inventado; 0 linha é backfillada.

#### 🛠️ Implementação (TDD — teste primeiro)
1. `operator-auth-migration.spec.ts`: TDD FIRST — `to_regclass` das tabelas, `pg_constraint`, `pg_policies`, `key_id`, 2ª aplicação, diff vazio de `001..011` e ausência de `012` no runner do cliente; rodar e observar falha antes da migration.
2. `backend/migrations/012_control_plane_auth.sql`: conteúdo de `SPEC.md` §5.2, com `BEGIN/COMMIT` idempotente; sem edição de migration existente.
3. Runner: separar `012` do laço do cliente e aplicá-la com `CONTROL_PLANE_DATABASE_URL` (script/etapa própria); suporte de teste do control-plane aplica a `012` antes de IT; guard do cliente intocado.
4. Registrar no handoff que `operator_password_intents` é N/A com motivo e que nenhum DSN/role/segredo é fixado.

#### 🏁 DoD (binário)
1. **PASS se** `to_regclass` encontra todas as tabelas e `pg_constraint`/`pg_policies` mostram os invariantes de §5.2; **FAIL se** qualquer alvo ausente.
2. **PASS se** `git diff` em `backend/migrations/001..011` e em `supabase/migrations/**` está vazio e 0 backfill existe; **FAIL se** qualquer edição.
3. **PASS se** `012` roda no `CONTROL_PLANE_DATABASE_URL` e **não** no `CLIENTE_DATABASE_URL`; **FAIL se** cair no banco errado.

---

### RF-03 — Login do operador e migração de hash (D-02)

- **Source SPEC**: `SPEC.md` §8.1 RF-03 · §5.3 · §5.6 · §7.1; `SPEC.md` §5.5 (hasher)
- **Constraint Ref**: `ADR.md` §4, §8, §11; `PRD.md:125-126,131,192`; D-02; `0041_internal_operators.sql:53-58`; `password-hasher.ts:1-95`; `supabase/seed.sql:106,174,240`; `RESEARCH.md` §4.1
- **Depends on**: RF-01, RF-02, RF-06, RF-08, RF-09
- **Dependency Type**: Hard
- **Layer**: `backend/apps/control-plane/src/operator-auth/{domain,application,adapters}/**` + `scripts/export-operator-credentials.mjs` (staging)
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: `operator-login.usecase.ts`; `operator.repository.ts` (adapter); `password-transition.ts` (domain + adapter bcrypt transitório); `scripts/export-operator-credentials.mjs`; `apps/control-plane/test/operator-login.spec.ts`; `operator-credential-migration.spec.ts`
- **Framework Detail**: `sub_por_email` estreita; verificação scrypt via `libs/security`; hash legado com prefixo de algoritmo; re-hash na mesma transação do login; resposta/tempo uniformes com dummy hash e throttle; `sub` copiado de `auth.users.id` no export

#### Contexto e impacto de domínio
- **Description**: operador existente entra com a senha antiga; o hash bcrypt é verificado uma vez e regravado como scrypt; `sub` não muda; o próximo login já é scrypt. O export de staging lê id/email/hash de `auth.users` sem imprimir hash e sem DSN literal no repo. Operador inativo e credencial inválida respondem igual, sem enumeração. A contingência convite/reset é declarada (re-export após reset ou seed de staging), não é rota nova.
- **Domain Impact**: sem esta task os operadores existentes ficam sem login; com ela a identidade de `auth.users` continua juntável à recuperação/códigos, sem senha ou hash em log.

#### 🛡️ Enforcement técnico
- **Rule**: D-02 (`ADR.md` §4); `SPEC.md` §5.2/§5.6/§5.5; scrypt é o único hasher novo; bcrypt só transitório e isolado.
- **Failure Mode**: `sub` trocado; hash em log/erro; re-hash fora da transação; enumeração por erro/tempo; segunda implementação de scrypt; bcrypt manual; DSN literal.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** operador com hash legado e senha correta, **Quando** loga, **Então** 200 v1, `password_hash` vira scrypt e o 2º login usa scrypt; `sub` é o mesmo.
- **Cenário 2 (Falha)**: **Dado** senha errada, operador inativo ou e-mail inexistente, **Quando** loga, **Então** mesma resposta e mesmo tempo, sem revelar existência, e nada é gravado.
- **Cenário 3 (Borda)**: **Dado** hash legado ilegível ou formato desconhecido, **Quando** loga, **Então** falha fechado e a contingência documentada é acionada sem inventar novo fluxo; 0 hash aparece em log.

#### 🛠️ Implementação (TDD — teste primeiro)
1. `operator-login.spec.ts` + `operator-credential-migration.spec.ts`: TDD FIRST — legado→scrypt→scrypt, `sub` preservado, inválido/inativo uniformes, 0 hash em log, throttle; rodar e observar falha antes do use case.
2. `domain/`: política pura de transição de credencial (legado, scrypt, inválido) sem Nest/SQL.
3. `adapters/`: repositório com `sub_por_email` e update transacional; verificação bcrypt transitória isolada; hasher de `libs/security`.
4. `application/`: `LoginOperatorUseCase` orquestra verificação, re-hash, emissão de sessão (RF-04) e erro uniforme.
5. `scripts/export-operator-credentials.mjs`: lê de env de staging, faz upsert sem hash em stdout, valida contagem e aborta sem DSN.

#### 🏁 DoD (binário)
1. **PASS se** o 2º login após a migração usa scrypt e `sub` não mudou; **FAIL se** hash legado permanece após sucesso.
2. **PASS se** inválido e inativo devolvem a mesma resposta/tempo e 0 hash/senha/`sub` aparece em log; **FAIL se** qualquer vazamento.
3. **PASS se** o export não imprime hash e o diff não contém DSN/credencial literal; **FAIL se** qualquer segredo versionado.

---

### RF-04 — Sessão, refresh rotativo, família, revogação e guard assíncrono (D-04)

- **Source SPEC**: `SPEC.md` §8.1 RF-04 · §5.1 · §5.6 · §7.1
- **Constraint Ref**: `ADR.md` §4, §8, §13; `PRD.md:126-127,135,193`; D-04; `refresh-service.ts:28-198`; `database-session-store.ts:8-56`; `001_cliente_auth.sql:18-45`
- **Depends on**: RF-01, RF-02, RF-06, RF-08, RF-09, RF-03
- **Dependency Type**: Hard
- **Layer**: `backend/apps/control-plane/src/operator-auth/**` + `auth/auth.guard.ts` + `auth/session-store.ts` + `auth/auth.module.ts` + testes
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: `refresh-operator.usecase.ts`; `logout-operator.usecase.ts`; `operator-session.store.ts` (DB); `auth.guard.ts` assíncrono; `apps/control-plane/test/operator-session.spec.ts`; `operator-refresh-family.spec.ts`
- **Framework Detail**: `canActivate` retorna `Promise<boolean>`; store consulta `operator_revocations`/MFA no DB por `app.control_plane_sub`; rotação `UPDATE ... WHERE estado='ativo' RETURNING` + INSERT na mesma transação; TTL do refresh lido de config (sem número fixo)

#### Contexto e impacto de domínio
- **Description**: o operador recebe access ES256 de 900 s com `jti`, `mfa` e `aal` derivado, e refresh opaco hash-only em família. Rotação atômica; reuso revoga a família; logout revoga família e `jti`; restart preserva revogação e MFA. O guard e o store viram assíncronos e DB-backed. No frontend, access e refresh ficam só em memória (D-04): F5 = novo login.
- **Domain Impact**: substitui o store em memória (`session-store.ts:4-28`), que perde estado a cada restart, e fecha o risco R-SESSION sem tocar o schema do cliente.

#### 🛡️ Enforcement técnico
- **Rule**: D-04 (`ADR.md` §4); `SPEC.md` §5.2/§5.6; padrão `cliente` como referência, não cópia de schema.
- **Failure Mode**: reuso não revoga; logout só local; token em claro; access em storage/cookie; guard síncrono; TTL inventado; família de outro dono tocada.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** refresh ativo, **Quando** renova, **Então** recebe par novo, o antigo fica `usado` e o access só existe em memória.
- **Cenário 2 (Falha)**: **Dado** refresh reusado, **Quando** renova, **Então** 401 e a família inteira é revogada; **Dado** logout, **Então** família e jti são revogados no DB.
- **Cenário 3 (Borda)**: **Dado** restart do app ou refresh de outro dono, **Quando** verifica, **Então** revogação sobrevive e a família alheia não é tocada; TTL do refresh vem de config sem valor fixado na SPEC.

#### 🛠️ Implementação (TDD — teste primeiro)
1. `operator-session.spec.ts` + `operator-refresh-family.spec.ts`: TDD FIRST — rotação, reuso, logout, restart, guard assíncrono, 0 storage; rodar e observar falha antes da implementação.
2. `domain/`: transição pura de refresh (`invalid|expired|reuse|family-revoked|rotate`) e regra `requiredMfa(role, mfa)`.
3. `adapters/`: repositório de famílias/tokens/revogações com `set_config` por transação; store de sessão assíncrono; emissor ES256 com `kid` (RF-06).
4. `application/`: use cases de login/refresh/logout/session; `AuthGuard` `Promise<boolean>`; atualizar `test/session.spec.ts` para assíncrono.
5. `auth.module.ts`: provider `SESSION_STORE` DB-backed; manter in-memory só para teste, se necessário, com recusa em produção.

#### 🏁 DoD (binário)
1. **PASS se** reuso revoga família, logout revoga família+jti e restart preserva revogação; **FAIL se** qualquer estado se perde.
2. **PASS se** `AuthGuard.canActivate` retorna `Promise<boolean>` e o store é DB-backed; **FAIL se** guard síncrono ou store em memória em produção.
3. **PASS se** 0 access/refresh em storage/cookie e TTL não fixado sem decisão; **FAIL se** token persistido ou TTL inventado.

---

### RF-05 — MFA TOTP híbrido, AES-256-GCM/key_id, janela ±1 e replay guard (D-03)

- **Source SPEC**: `SPEC.md` §8.1 RF-05 · §5.1 · §5.2 · §7.1; RFC 6238
- **Constraint Ref**: `ADR.md` §4, §8, §13; `PRD.md:129-130,137,194`; D-03; `0040_record_mfa_enrolled.sql:13,23,63`; `internal-client.ts:207-351`; RFC 6238, 2026-12-06
- **Depends on**: RF-01, RF-02, RF-08
- **Dependency Type**: Hard
- **Layer**: `backend/apps/control-plane/src/operator-auth/{domain,application,adapters}/**` + testes
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: `totp.ts` (domain puro); `mfa-secret.cipher.ts` (adapter AES-256-GCM); `enroll-mfa.usecase.ts`; `challenge-mfa.usecase.ts`; `verify-mfa.usecase.ts`; `operator-mfa.spec.ts`; script de migração de segredo (staging)
- **Framework Detail**: TOTP RFC 6238 com parâmetros persistidos (algoritmo, dígitos, período); janela ±1; `last_used_step` como replay guard; AES-256-GCM com nonce único, tag e `key_id`; challenge de uso único; sem segredo em log/erro

#### Contexto e impacto de domínio
- **Description**: migrar o TOTP do GoTrue para o control-plane: listar fatores, enroll com segredo/URI otpauth (nome existente preservado), challenge, verify e unenroll só de não verificado. O segredo é migrado quando exportável e re-cifrado; senão o operador faz re-enroll. O autenticador existente continua aceito porque os parâmetros são do fator, não hardcoded.
- **Domain Impact**: o segundo fator deixa de depender do GoTrue, mas o operador não pode ficar bloqueado: o fallback de re-enroll e os códigos de recuperação existentes cobrem a janela.

#### 🛡️ Enforcement técnico
- **Rule**: D-03 (`ADR.md` §4); `SPEC.md` §5.2/§5.6; RFC 6238 §5.2 (máximo ±1 passo), 2026-12-06.
- **Failure Mode**: janela > ±1; replay aceito; segredo em claro/log; fator de outro operador; unenroll de verificado; algoritmos/dígitos fixos que recusam o autenticador atual.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** fator migrado ou novo, **Quando** enroll/challenge/verify com código RFC válido, **Então** 200 e `aal2`; o segredo só aparece no enroll e está cifrado no DB.
- **Cenário 2 (Falha)**: **Dado** código inválido ou o mesmo passo reusado, **Quando** verifica, **Então** 401/409 sem consumir o challenge duas vezes; **Dado** fator verificado, **Quando** tenta unenroll, **Então** 409.
- **Cenário 3 (Borda)**: **Dado** `key_id` ausente ou segredo de outro operador, **Quando** decifra/verifica, **Então** falha fechado sem gravar segredo; re-enroll documentado quando o segredo não é exportável.

#### 🛠️ Implementação (TDD — teste primeiro)
1. `operator-mfa.spec.ts`: TDD FIRST — vetores RFC 6238, ±1, replay, challenge único, cifra/decifra com `key_id`, unenroll, fator de outro operador; rodar e observar falha antes da implementação.
2. `domain/totp.ts`: geração/validação de código pura com parâmetros do fator; `domain/mfa.ts`: regras de janela e replay.
3. `adapters/`: cifra AES-256-GCM (nonce/tag/`key_id`), repositório de segredos/challenges, clock.
4. `application/`: enroll/list/challenge/verify/unenroll; migração de segredo quando exportável e caminho de re-enroll declarado; nenhum segredo em log.
5. Atualizar a fachada do frontend (RF-10) para os novos envelopes, preservando nomes de export.

#### 🏁 DoD (binário)
1. **PASS se** código RFC válido aceito e replay recusado, janela ±1 provada; **FAIL se** janela maior ou replay aceito.
2. **PASS se** segredo nunca em claro em DB/log/erro e `key_id` presente em toda linha; **FAIL se** texto claro ou chave fixa.
3. **PASS se** 1 fator verificado por operador e unenroll de verificado recusado; **FAIL se** dois fatores verificados ou remoção indevida.

---

### RF-06 — ES256 com mapa kid→PEM e rotação (D-05)

- **Source SPEC**: `SPEC.md` §8.1 RF-06 · §5.6 · §7.1
- **Constraint Ref**: `ADR.md` §4, §8; `PRD.md:168,195`; D-05; `jwt-config.ts:4-16`; `token-verifier.ts:23-43,60-66`; `env.schema.ts:4-10`
- **Depends on**: RF-08
- **Dependency Type**: Hard
- **Layer**: `backend/apps/control-plane/src/auth/{jwt-config.ts,token-verifier.ts}` + `config/env.schema.ts` + testes
- **Task Type**: Infra
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: `jwt-keyring.ts`; `env.schema.ts` aditivo; `apps/control-plane/test/operator-jwt-kid.spec.ts`
- **Framework Detail**: mapa `kid→PEM` em env + `kid` ativo; `@nestjs/jwt` assina com `keyid`; verificação seleciona a chave pelo header; `kid` desconhecido ⇒ 401; sobreposição ≥ 900 s + margem

#### Contexto e impacto de domínio
- **Description**: substituir a chave única que deriva a pública da privada (`token-verifier.ts:60-66`) por um keyring versionado. O `kid` do header decide a chave de verificação; o ativo assina. Rotação = incluir K2, ativar K2, manter K1 até a sobreposição passar.
- **Domain Impact**: permite rotação sem derrubar sessões e prepara um JWKS público para a futura borda Java; nenhum PEM ou valor real entra no repo.

#### 🛡️ Enforcement técnico
- **Rule**: D-05 (`ADR.md` §4); `PRD.md:168,195`; TTL de access de 900 s como referência de sobreposição.
- **Failure Mode**: `kid` ignorado; chave antiga removida antes da margem; PEM/segredo no repo; HS256 reintroduzido como atalho; token sem `kid` aceito.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** K1 ativa, **Quando** emite token, **Então** header tem `kid=K1`; ao ativar K2, token K1 ainda verifica e novo token assina K2.
- **Cenário 2 (Falha)**: **Dado** `kid` desconhecido ou token sem `kid`, **Quando** verifica, **Então** 401 genérico sem revelar a chave esperada.
- **Cenário 3 (Borda)**: **Dado** mapa com K1/K2 e remoção de K1 só após ≥ 900 s + margem, **Quando** testa, **Então** a janela é respeitada; env inválido falha no boot, não em request.

#### 🛠️ Implementação (TDD — teste primeiro)
1. `operator-jwt-kid.spec.ts`: TDD FIRST — assinatura com K1, verificação após ativar K2, `kid` desconhecido, token sem `kid`, janela de sobreposição e env inválido; rodar e observar falha antes do keyring.
2. `jwt-keyring.ts`: parse do mapa, seleção do ativo, `keyid` no sign, seleção por `kid` no verify.
3. `env.schema.ts`: adicionar os nomes do mapa/ativo sem valores; falha de boot se faltar/inválido.
4. `token-verifier.ts`: remover a derivação da pública a partir da privada; manter `Principal` e `clockTolerance: 0`.

#### 🏁 DoD (binário)
1. **PASS se** K1 verifica após K2 ativa e K2 assina novos tokens; **FAIL se** rotação derruba token válido.
2. **PASS se** `kid` desconhecido/ausente ⇒ 401; **FAIL se** aceito.
3. **PASS se** 0 PEM/chave literal no repo e env inválido falha no boot; **FAIL se** segredo versionado ou falha em request.

---

### RF-07 — Papel único super_admin e sessão do operador sem PII

- **Source SPEC**: `SPEC.md` §8.1 RF-07 · §5.3 · §7.1
- **Constraint Ref**: `ADR.md` §4, §8; `PRD.md:128,130,196`; D-04/D-06; `session-store.ts:13`; `0051_operator_gate.sql:114-122`; `verify-operator/index.ts:14`; `operator-gate.ts:120-127`
- **Depends on**: RF-01, RF-02, RF-04, RF-05
- **Dependency Type**: Hard
- **Layer**: `backend/apps/control-plane/src/auth/**` + `operator-auth/**` + `frontend/src/internal/guard/operator-gate.ts` (só se a semântica do cache exigir) + testes
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: `operatorSession` no contrato; `auth/session-store.ts` com `MFA_REQUIRED_ROLES = ['super_admin']`; testes de sessão/gate
- **Framework Detail**: `super_admin` como único nome; sessão com id, role, mfa e aal derivado; gate mantém `mfa-required` ≠ `denied` e cache `userId:aalKey`

#### Contexto e impacto de domínio
- **Description**: resolver a divergência `superadmin` (control-plane) vs `super_admin` (banco/Edge) com um único nome: `super_admin`. A sessão do operador expõe id, role, mfa e aal derivado, sem e-mail/nome. O gate continua distinguindo `mfa-required` de `denied` e usando `aalKey` só no cache.
- **Domain Impact**: evita que o guard exija MFA para um papel que não é o do banco e mantém a decisão de autorização no estado de sessão, não na claim isolada.

#### 🛡️ Enforcement técnico
- **Rule**: D-04/D-06 (`ADR.md` §4); `SPEC.md` §5.3/§5.4; `0051_operator_gate.sql:114-122` como fonte do nome.
- **Failure Mode**: `superadmin` novo; e-mail/nome na sessão; gate pulando MFA; `aal` virando autoridade; cache invalidado por claim forjada.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** operador `super_admin` com MFA, **Quando** consulta sessão, **Então** 200 com id, role, mfa e aal2; o gate libera o shell.
- **Cenário 2 (Falha)**: **Dado** `super_admin` sem MFA, **Quando** tenta shell, **Então** gate `mfa-required`; **Dado** papel não permitido, **Então** `denied`, nunca `operator`.
- **Cenário 3 (Borda)**: **Dado** token com `mfa=false` e `aal=aal2` forjado no payload, **Quando** o backend valida, **Então** a decisão usa o estado de sessão/DB e recusa; `aal` do frontend só muda a chave de cache.

#### 🛠️ Implementação (TDD — teste primeiro)
1. `operator-role-session.spec.ts`: TDD FIRST — sessão sem PII, `super_admin` em `MFA_REQUIRED_ROLES`, `mfa-required`/`denied`/`operator`, cache `userId:aalKey`; rodar e observar falha antes do rename.
2. `session-store.ts` e usos: `superadmin` → `super_admin`; atualizar `test/session.spec.ts`.
3. `operator-auth/adapters`: endpoint `GET /auth/session` com id/role/mfa/aal.
4. `operator-gate.ts`: conferir que nenhuma comparação de papel novo é necessária; se for, mudar só a fonte do veredito, mantendo a semântica.

#### 🏁 DoD (binário)
1. **PASS se** `rg "superadmin" backend/apps/control-plane frontend/src/internal` não encontra código novo (só histórico/comentário justificado); **FAIL se** qualquer uso funcional.
2. **PASS se** sessão tem só id, role, mfa, aal e 0 e-mail/nome; **FAIL se** PII.
3. **PASS se** `mfa-required` e `denied` são distintos e `aal` não autoriza sozinho; **FAIL se** gate pula MFA.

---

### RF-08 — Fronteira modular domain/application/adapters e teste automatizado

- **Source SPEC**: `SPEC.md` §8.1 RF-08 · §2 · §7.1
- **Constraint Ref**: `ADR.md` §4, §8; `PRD.md:137,199`; brain `control-plane-arquitetura-java-ready` D1..D7; `backend/scripts/check-boundaries.mjs`
- **Depends on**: — (raiz do grafo)
- **Dependency Type**: Hard
- **Layer**: `backend/apps/control-plane/src/operator-auth/**` (estrutura) + `apps/control-plane/test/operator-auth-boundary.spec.ts` + `backend/scripts/check-boundaries.mjs` (se preciso)
- **Task Type**: Infra
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: `operator-auth/{domain,application,adapters,public}/`; `operator-auth.module.ts`; `operator-auth-boundary.spec.ts`
- **Framework Detail**: `domain/` sem `@nestjs/*`, drizzle, `pg`, SQL ou tipos Supabase; `public/` exportado por `exports`; port só para DB/TOTP/key provider; 0 `@Global()`

#### Contexto e impacto de domínio
- **Description**: criar a espinha modular Java-ready antes do código de auth: domínio puro com entidades, erros e ports; application com use cases; adapters com Nest/Drizzle/cripto; public como única API do módulo. O teste estático varre o domínio e o `check-boundaries` garante que nenhum app cruza outro. O mapa para Spring Modulith (module, controller, provider, port, adapter, Zod→Bean Validation, Drizzle→JDBC/JPA) fica documentado na SPEC §1/§2.
- **Domain Impact**: sem essa fronteira, o domínio nasce acoplado ao Nest/SQL e a substituição futura por Java vira reescrita.

#### 🛡️ Enforcement técnico
- **Rule**: brain D1..D7 (`ADR.md` §4); `SPEC.md` §2; `check-boundaries.mjs` como gate autoritativo.
- **Failure Mode**: decorator Nest/Drizzle/SQL no domínio; import lateral entre módulos; `@Global()`; port para helper interno; ciclo de dependência.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** o módulo `operator-auth`, **Quando** a varredura roda, **Então** o domínio não importa infraestrutura e outro módulo só alcança `public/`.
- **Cenário 2 (Falha)**: **Dado** um import de `@nestjs/*`, `drizzle`, `pg` ou SQL no domínio, **Quando** o teste roda, **Então** falha com arquivo e linha.
- **Cenário 3 (Borda)**: **Dado** um port para um helper interno ou um `@Global()`, **Quando** revisado, **Então** é removido ou justificado como externo substituível; mapa Java documentado.

#### 🛠️ Implementação (TDD — teste primeiro)
1. `operator-auth-boundary.spec.ts`: TDD FIRST — varredura de `domain/**` por padrões proibidos, imports permitidos e exports de `public/`; rodar e observar falha antes da estrutura.
2. Criar `operator-auth/{domain,application,adapters,public}/` com tipos e erros puros; `operator-auth.module.ts` exporta só `public/`.
3. Definir ports apenas para repositório, TOTP e chave; nenhum port para helper interno.
4. Rodar `node backend/scripts/check-boundaries.mjs`; registrar o mapa Java na SPEC e 0 `@Global()`.

#### 🏁 DoD (binário)
1. **PASS se** `rg "@nestjs|drizzle|from 'pg'|SQL" operator-auth/domain/` ⇒ 0 e o teste verde; **FAIL se** qualquer import de infraestrutura.
2. **PASS se** `check-boundaries.mjs` verde e o módulo só expõe `public/`; **FAIL se** import lateral ou `@Global()`.
3. **PASS se** todo port é externo substituível e o mapa Java está documentado; **FAIL se** port interno ou mapa ausente.

---

### RF-09 — Q-02: libs/security compartilhada (hasher e primitivas de refresh)

- **Source SPEC**: `SPEC.md` §8.1 RF-09 · §5.5 · §7.1
- **Constraint Ref**: `ADR.md` §4, §8, §11 Q-02; `PRD.md:246,266`; `password-hasher.ts:1-95`; `refresh-service.ts:28-198`; `backend/scripts/check-boundaries.mjs`; `backend/tsconfig.json`
- **Depends on**: — (raiz do grafo)
- **Dependency Type**: Hard
- **Layer**: `backend/libs/security/src/**` + `backend/tsconfig.json` + `apps/cliente/src/auth/password-hasher.ts` (re-export) + `refresh-service.ts` (imports) + testes
- **Task Type**: Domain
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: `libs/security/src/password-hasher.ts`; `libs/security/src/refresh-token.ts`; `libs/security/src/__tests__/*`; ajuste de imports no cliente
- **Framework Detail**: lib pura sem Nest/DB; mesmos parâmetros scrypt e formato; primitivas CSPRNG/SHA-256 e decisão pura de transição; path `@security/*`

#### Contexto e impacto de domínio
- **Description**: resolver Q-02 sem importar de `apps/cliente` (proibido pelo gate) nem duplicar formato/lógica. O hasher e as primitivas puras de refresh vão para `backend/libs/security`; o cliente importa da lib com comportamento inalterado; o control-plane usa a mesma lib e mantém sua persistência própria.
- **Domain Impact**: uma única implementação de hash e da decisão de refresh entre dois apps, sem acoplar schemas nem mover o serviço DB do cliente.

#### 🛡️ Enforcement técnico
- **Rule**: Q-02 (`ADR.md` §11); `SPEC.md` §5.5; `check-boundaries.mjs` cross-context.
- **Failure Mode**: import de `apps/cliente` no control-plane; cópia do formato; parâmetro scrypt alterado; mover o `RefreshService` inteiro e arrastar o schema do cliente.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** a lib criada, **Quando** cliente e control-plane importam, **Então** ambos usam o mesmo formato e a suíte de auth do cliente segue verde.
- **Cenário 2 (Falha)**: **Dado** um import `apps/cliente → apps/control-plane` ou formato duplicado, **Quando** o gate roda, **Então** falha com arquivo e specifier.
- **Cenário 3 (Borda)**: **Dado** hash antigo e novo, **Quando** verifica com a lib, **Então** o formato é o mesmo e `needsRehash` continua correto; 0 tabela/TTL do cliente muda.

#### 🛠️ Implementação (TDD — teste primeiro)
1. `libs/security/src/__tests__/password-hasher.spec.ts` + `refresh-token.spec.ts`: TDD FIRST — vetores atuais do formato, parâmetros, `needsRehash` e decisão de transição; rodar e observar falha antes da lib.
2. Mover `password-hasher.ts` verbatim para a lib; `apps/cliente/src/auth/password-hasher.ts` vira re-export para impacto mínimo.
3. Extrair `generateOpaqueRefresh`, `hashRefreshToken` e a decisão pura de `refresh-service.ts`; o cliente importa da lib sem mudar SQL/comportamento.
4. `tsconfig` path `@security/*`; rodar `password-hash.spec.ts`, `auth-session-invariants.spec.ts`, `auth-refresh-family.spec.ts` e `check-boundaries.mjs`.

#### 🏁 DoD (binário)
1. **PASS se** a suíte de auth do cliente permanece verde sem mudança de comportamento; **FAIL se** qualquer teste muda de expectativa.
2. **PASS se** `check-boundaries.mjs` verde e 0 import cross-app; **FAIL se** qualquer violação.
3. **PASS se** existe 1 formato de hash e 1 decisão de refresh pura compartilhada; **FAIL se** duplicata ou parâmetro diferente.

---

### RF-10 — Frontend internal-client.ts fiado ao cliente HTTP v1

- **Source SPEC**: `SPEC.md` §8.1 RF-10 · §5.3 · §5.4 · §7.1
- **Constraint Ref**: `ADR.md` §4, §8; `PRD.md:132-134,197`; `internal-client.ts:139-351`; `operator-runtime.ts`; `operator-gate.ts`; `session.ts:252-273`; `frontend/docs/debt-files.json:22`
- **Depends on**: RF-01, RF-04, RF-07
- **Dependency Type**: Hard
- **Layer**: `frontend/src/internal/data/{internal-http.ts,internal-client.ts,operator-runtime.ts}` + specs; `frontend/src/internal/guard/*` só se a semântica exigir
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: `internal-http.ts`; `internal-client.ts` fiado; specs de fachada/HTTP; runtime atualizado
- **Framework Detail**: tokens em memória; 1 refresh em 401; `credentials: 'omit'`; `safeParse` dos envelopes v1; nenhuma persistência; exports preservados

#### Contexto e impacto de domínio
- **Description**: trocar as chamadas `supabase.auth.*` de login/refresh/logout/sessão/MFA TOTP por um client HTTP do control-plane, preservando a fachada exportada e a semântica do gate. O client é próprio porque `fetchWithAuth` do app cliente persiste refresh em `atlas-cliente-refresh` e serve outra identidade; o interno não persiste (D-04). `subscribeInternalAuthState` vira evento local do client, não `onAuthStateChange` do GoTrue.
- **Domain Impact**: fecha M1 (11 → 0 no caminho migrado) sem reescrever as páginas e sem acoplar a sessão interna à sessão do app cliente.

#### 🛡️ Enforcement técnico
- **Rule**: D-04/D-06 (`ADR.md` §4); `SPEC.md` §5.3; `Interface congelada`; 0 header manual.
- **Failure Mode**: `supabase.auth` remanescente; assinatura da fachada alterada; 2 refreshes; access em storage; página fora do cutover com diff.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** login válido, **Quando** a tela carrega, **Então** o client injeta o Bearer da memória, valida o envelope v1 e a sessão do gate reflete mfa/aal.
- **Cenário 2 (Falha)**: **Dado** 401 persistente após 1 refresh, **Quando** o client trata, **Então** limpa a sessão e devolve erro nomeado; 2 refreshes ⇒ falha.
- **Cenário 3 (Borda)**: **Dado** F5 ou outra aba, **Quando** recarrega, **Então** novo login é exigido (nada em storage) e os exports da fachada são os mesmos.

#### 🛠️ Implementação (TDD — teste primeiro)
1. Specs da fachada e do HTTP: TDD FIRST — exports antes/depois, 0 `supabase.auth` no caminho migrado, 1 refresh, 0 storage, `credentials: 'omit'`; rodar e observar falha antes do client.
2. `internal-http.ts`: estado em memória, `request()` com refresh single-flight e limpeza no 401 persistente.
3. `internal-client.ts`: reimplementar login/logout/sessão/MFA TOTP sobre o client, mantendo os nomes e tipos exportados; `readAalFromAccessToken` continua lendo o `aal` derivado.
4. `operator-runtime.ts`: sessão do control-plane e assinatura local; `verify-operator.service.ts` deixa de ser usado no runtime (não é deletado).
5. Rodar `npm run check:internal` e comparar exports; nenhuma página de login/MFA/shell muda de contrato.

#### 🏁 DoD (binário)
1. **PASS se** `grep -rn "supabase.auth" internal-client.ts` ⇒ 0 no caminho migrado e os exports são idênticos; **FAIL se** qualquer quebra.
2. **PASS se** 1 refresh em 401, 0 storage e `credentials: 'omit'`; **FAIL se** 2 refreshes ou token persistido.
3. **PASS se** `check:internal` verde e 0 diff em páginas fora do cutover; **FAIL se** qualquer regressão.

---

### RF-11 — Fronteira da recuperação Supabase com re-login

- **Source SPEC**: `SPEC.md` §8.1 RF-11 · §5.3 · §7.1
- **Constraint Ref**: `ADR.md` §4, §8, §11; `PRD.md:133,149,171`; D-04; `internal-client.ts:353-442`; `mfa-recovery-codes.service.ts`; `frontend/docs/debt-files.json:22`; `scripts/check-internal.mjs:13`
- **Depends on**: RF-04, RF-10
- **Dependency Type**: Hard
- **Layer**: `frontend/src/internal/data/mfa-recovery-supabase.ts` (novo accessor isolado) + `internal-client.ts` + `frontend/docs/debt-files.json` + `scripts/check-internal.mjs` + specs
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: accessor Supabase isolado; G-02 atualizado; spec de fronteira da recuperação
- **Framework Detail**: o accessor usa a sessão Supabase existente; nenhum aal2 Supabase vira sessão do control-plane; após consumir código, reset + login; `lib/supabase.ts` não é apagado

#### Contexto e impacto de domínio
- **Description**: manter a recuperação no Supabase nesta fatia, fora do caminho migrado. O import de `@/lib/supabase` sai de `internal-client.ts` e fica confinado ao accessor de recuperação; G-02 passa a pinar esse arquivo. O consumo continua usando JWT/refresh do Supabase; ao terminar, a sessão do control-plane é descartada e o operador reloga. **Pergunta aberta**: como obter a sessão Supabase aal1 para o consumo depois que o login migrar (frontend-engineer + engineer) — a SPEC não inventa o mecanismo.
- **Domain Impact**: impede misturar aal2 do Supabase com a sessão do control-plane (R-07) e preserva a recuperação enquanto ela não é migrada.

#### 🛡️ Enforcement técnico
- **Rule**: D-04 (`ADR.md` §4); G-02 (`check-internal.mjs:13`); nenhum aal2 Supabase promovido.
- **Failure Mode**: `supabase.auth` no login/refresh/sessão/MFA TOTP; aal2 promovido; G-02 quebrado; `lib/supabase` apagado antes de 0 referências.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** código de recuperação válido, **Quando** consome, **Então** o refresh Supabase confirma aal2, mas a árvore interna exige novo login do control-plane.
- **Cenário 2 (Falha)**: **Dado** aal2 do Supabase sem login do control-plane, **Quando** o gate avalia, **Então** não vira `operator`; **Dado** `supabase.auth` fora do accessor, **Então** falha.
- **Cenário 3 (Borda)**: **Dado** ausência de sessão Supabase, **Quando** a recuperação tenta consumir, **Então** erro nomeado e orientação de re-login; G-02 aceita só o accessor novo.

#### 🛠️ Implementação (TDD — teste primeiro)
1. Spec de fronteira: TDD FIRST — aal2 Supabase não vira sessão, re-login após código, `supabase` só no accessor, G-02 allowlist; rodar e observar falha antes da mudança.
2. Mover o acesso Supabase de `internal-client.ts` para `mfa-recovery-supabase.ts`; manter `consumeRecoveryCode` e o serviço de códigos funcionando.
3. Atualizar `frontend/docs/debt-files.json` e `scripts/check-internal.mjs` para o novo arquivo; não apagar `lib/supabase.ts`.
4. Registrar a pergunta do mecanismo de sessão Supabase no handoff e no gate do operador; nenhum aal2 é persistido.

#### 🏁 DoD (binário)
1. **PASS se** `supabase` aparece só no accessor de recuperação e G-02 verde; **FAIL se** qualquer outro arquivo.
2. **PASS se** aal2 do Supabase não promove a sessão do control-plane e re-login é obrigatório; **FAIL se** promoção.
3. **PASS se** `lib/supabase.ts` não foi apagado e a pergunta do mecanismo tem dono; **FAIL se** legado removido ou pergunta omitida.

---

### RF-12 — Smoke login→MFA→logout e refresh; 0 401; 375/1280

- **Source SPEC**: `SPEC.md` §8.1 RF-12 · §9; `PRD.md:135,198,254`; regra `checklist-fechamento-fatia-migracao`
- **Constraint Ref**: `ADR.md` §7; `PRD.md:249-257`; `internal-tree.tsx`; `internal-login-page.tsx`; `internal-mfa-page.tsx`
- **Depends on**: RF-05, RF-07, RF-10, RF-11
- **Dependency Type**: Hard
- **Layer**: browser em `http://localhost:5173` + QA
- **Task Type**: Test
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: registro do smoke com 0 401, checklist de 6 itens marcado com execução, reexecução dos testes do QA
- **Framework Detail**: `scripts/start-dev.sh` + `scripts/migrate-dev.sh`; browser real; Console/Network; 375px e 1280px

#### Contexto e impacto de domínio
- **Description**: provar na tela o fluxo real: login → MFA → logout e refresh na árvore interna; 0 401 em página limpa; console limpo; 375/1280. O checklist de 6 itens só é marcado com execução observada; QA reexecuta os testes após a integração.
- **Domain Impact**: fetch cru não prova frontend integrado; sem smoke a fatia fica "backend pronto", não migração concluída.

#### 🛡️ Enforcement técnico
- **Rule**: `ADR.md` §7; `PRD.md:249-257`; regra `checklist-fechamento-fatia-migracao`.
- **Failure Mode**: checklist marcado sem execução; 401 mascarado; smoke só de API; 375/1280 ignorados; data de release inventada.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** frontend fiado, **Quando** o smoke roda, **Então** login → MFA → logout e refresh completam, com 0 401 em página limpa e console limpo.
- **Cenário 2 (Falha)**: **Dado** 401 persistente, MFA pulado ou console sujo, **Quando** o smoke roda, **Então** a fatia não é concluída e o rollback é sinalizado antes do PR.
- **Cenário 3 (Borda)**: **Dado** 375px e 1280px, **Quando** os fluxos rodam, **Então** sem quebra; D-07 sem data; 0 afirmação de isolamento em produção.

#### 🛠️ Implementação (TDD — teste primeiro)
1. Escrever a asserção de smoke (6 itens, 0 401, console limpo, 375/1280) **antes** de executar; rodar e observar falha no estado atual.
2. Executar `bash scripts/start-dev.sh` e `bash scripts/migrate-dev.sh`; abrir o browser, logar, concluir MFA, dar refresh e sair.
3. Marcar cada item do checklist só com evidência observada; QA reexecuta os testes após o cutover; registrar 0 401 e nenhuma data de release.

#### 🏁 DoD (binário)
1. **PASS se** os 6 itens estão marcados com execução real e 0 401 em página limpa; **FAIL se** item sem smoke.
2. **PASS se** login → MFA → logout e refresh funcionam na tela em 375px e 1280px com console limpo; **FAIL se** só fetch cru foi verificado.
3. **PASS se** QA reexecutou e o handoff declara D-07 BLOQUEADO e E2 aberto; **FAIL se** resultado reivindicado sem execução.

---

### NFR-01 — Segurança: dono, segredo, PII e erros

- **Source SPEC**: `SPEC.md` §8.1 NFR-01 · §3 · §4 · §13; `PRD.md:138,200`
- **Constraint Ref**: `ADR.md` §7, §8, §13; RESEARCH §6; `security-logger.ts:4-61`; `login-throttle.ts:1-104`; `password-hasher.ts:1-95`
- **Depends on**: RF-03, RF-04, RF-05, RF-07, RF-10
- **Dependency Type**: Hard
- **Layer**: testes de segurança + varredura + redação do handoff
- **Task Type**: Test
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: spec de 2 donos; varredura de log/mensagens/campos; relatório de diff de dependências
- **Framework Detail**: `Principal.sub`; GUC por transação; erro uniforme; throttle; scrypt inalterado

#### Contexto e impacto de domínio
- **Description**: provar que A não vê B, que o dono vem do token, que segredo/token/hash/senha/`sub`/e-mail não vazam em log ou erro, que o tempo de login é uniforme e que nenhuma dependência nova de hash entrou.
- **Domain Impact**: fecha as armadilhas de enumeração, PII e segundo hasher registradas no RESEARCH (R-ENUM/R-SECRET).

#### 🛡️ Enforcement técnico
- **Rule**: `ADR.md` §13; PRD §13; `SPEC.md` §4.
- **Failure Mode**: `auth.uid()`/`tenant_id` em payload; PII/segredo em log; 2 hashers; timing distinguível; throttle inventado.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** A e B autenticados, **Quando** cada um usa sessão/MFA, **Então** só a própria identidade é tocada; `app.control_plane_sub` é definido na transação.
- **Cenário 2 (Falha)**: **Dado** acesso ao fator/sessão de B, **Quando** avalia, **Então** erro fixo sem eco; `rg "auth.uid()|tenant_id"` no módulo novo ⇒ 0 em payload.
- **Cenário 3 (Borda)**: **Dado** login inválido e válido, **Quando** mede, **Então** resposta/tempo uniformes com dummy hash e throttle; 0 token/hash/segredo em log.

#### 🛠️ Implementação (TDD — teste primeiro)
1. Spec de 2 donos + varredura de log: TDD FIRST — cross-user fechado, GUC por transação, 0 `auth.uid()`/`tenant_id`, 0 PII em log, scrypt inalterado; rodar e observar falha antes dos ajustes.
2. Reforçar filtros de dono e o logger fechado em todas as rotas novas.
3. Rodar `rg` de campos proibidos e revisar o diff de dependências; registrar níveis E1/E2 no handoff.

#### 🏁 DoD (binário)
1. **PASS se** A não vê B e 0 `auth.uid()`/`tenant_id`/`user_id` em payload; **FAIL se** vazamento.
2. **PASS se** 0 token/hash/segredo/senha/`sub`/e-mail em log ou erro; **FAIL se** qualquer PII.
3. **PASS se** scrypt permanece `2^17/8/1` e nenhuma dependência nova de hash entrou; **FAIL se** parâmetro ou dependência mudou.

---

### NFR-02 — Afirmação limitada: E2 aberto e golden D-07 BLOQUEADO

- **Source SPEC**: `SPEC.md` §8.1 NFR-02 · §13; `PRD.md:139,200`; RESEARCH §5; brain `e2-escopo-staging-local`
- **Constraint Ref**: `ADR.md` §7, §8; `PRD.md:263-273`; D-07
- **Depends on**: RF-11, RF-12
- **Dependency Type**: Hard
- **Layer**: redação do handoff + artefato de golden
- **Task Type**: Test
- **Priority**: P0
- **Risk Level**: Medium
- **Parallelizable**: No
- **Artifact**: handoff com rótulos "prova local E1", "E2 aberto", "produção 🔴", "golden D-07 BLOQUEADO"; fixture/artefato de golden sem baseline
- **Framework Detail**: nenhuma policy/grant/config de produção; contas descartáveis e limpeza em staging local

#### Contexto e impacto de domínio
- **Description**: garantir que nenhum documento da fatia afirme isolamento em produção ou 0 divergência de golden sem baseline. O golden fica `BLOQUEADO`; E2 fica aberto; a prova é E1.
- **Domain Impact**: impede promoção de prova local a produção e baseline fabricado.

#### 🛡️ Enforcement técnico
- **Rule**: `ADR.md` §7/§8; PRD §13; NFR-03 do PRD.
- **Failure Mode**: frase "isolado em produção"; "0 divergência" sem fixture; data de release inventada; dado real de operador.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** o handoff final, **Quando** lido, **Então** rotula E1, E2 aberto, produção 🔴 e golden BLOQUEADO.
- **Cenário 2 (Falha)**: **Dado** uma frase de isolamento em produção ou 0 divergência sem baseline, **Quando** a varredura roda, **Então** falha.
- **Cenário 3 (Borda)**: **Dado** contas de teste, **Quando** o smoke termina, **Então** são descartáveis e limpas; nenhum dado real é usado.

#### 🛠️ Implementação (TDD — teste primeiro)
1. Escrever a asserção de linguagem/rótulos e a de golden `BLOQUEADO` **antes** do handoff; rodar e observar falha no estado atual.
2. Registrar no handoff E2 aberto, produção 🔴, golden BLOQUEADO e D-07 com dono; nenhuma data.
3. Revisar o artefato de golden: sem baseline, rótulo explícito; nenhuma comparação é afirmada.

#### 🏁 DoD (binário)
1. **PASS se** o handoff não contém afirmação de isolamento em produção e rotula E2 aberto; **FAIL se** qualquer frase.
2. **PASS se** o golden está `BLOQUEADO` e 0 divergência não é afirmada; **FAIL se** baseline inventado.
3. **PASS se** 0 policy/grant/config de produção no diff e contas descartáveis limpas; **FAIL se** produção tocada.

---

### NFR-03 — Gates, evidência e rastreabilidade

- **Source SPEC**: `SPEC.md` §8.1 NFR-03 · §9 · §12; `PRD.md:140,201`; `harness.config.json:60-79`
- **Constraint Ref**: `ADR.md` §7; `PRD.md:191-201`; `.agents/skills/adr-authoring/scripts/check-adr.mjs`; `.opencode/plugins/lib/prd-adr-pipeline/checks.mjs`
- **Depends on**: RF-12, NFR-01, NFR-02
- **Dependency Type**: Hard
- **Layer**: verificação final + redação de evidência
- **Task Type**: Test
- **Priority**: P0
- **Risk Level**: Medium
- **Parallelizable**: No
- **Artifact**: saídas de `check-adr.mjs`, `runPrdChecks`, backend/root gates, spec-gate 9/9, tasks-gate 9/9; handoff com divergências e riscos
- **Framework Detail**: `check-adr` verifica só forma; `runPrdChecks` é estrutural; gates de código executados pelos agentes responsáveis; nenhum resultado reivindicado sem execução

#### Contexto e impacto de domínio
- **Description**: fechar a unidade com evidência honesta: 37/37, `ok=true` com PRD-01/ADR-01/ADR-02 PASS, 9/9 nos dois gates de SDD e suíte/smoke executados, com D-07, E2 e mecanismo de recuperação ainda com dono.
- **Domain Impact**: separa conformidade estrutural de prova de comportamento e impede "done" fabricado.

#### 🛡️ Enforcement técnico
- **Rule**: `ADR.md` §7; `harness.config.json`; 1 ADR = 1 branch = 1 PR futura = 1 revisão humana.
- **Failure Mode**: marcar completo sem evidência; promover ADR sem aprovação; esconder gate FAIL; afirmar resultado não executado.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** SPEC/TASKS entregues, **Quando** os checks rodam, **Então** 37/37, `ok=true` com PRD-01/ADR-01/ADR-02 PASS, 9/9 e gates de código 0 falhas após execução.
- **Cenário 2 (Falha)**: **Dado** qualquer check FAIL ou gate vermelho, **Quando** verifica, **Então** a unidade não é completada e o gap é listado com severidade.
- **Cenário 3 (Borda)**: **Dado** golden BLOQUEADO e E2 aberto, **Quando** o handoff é lido, **Então** 0 divergência e 0 isolamento em produção são afirmados; nenhuma data de release é inventada.

#### 🛠️ Implementação (TDD — teste primeiro)
1. Escrever a asserção de saída (37/37, `ok=true`, 9/9, 0 falhas, rótulos no handoff) **antes** de marcar a task concluída; rodar e observar falha no estado atual.
2. Executar `check-adr.mjs`, `runPrdChecks` e os comandos de `harness.config.json` pelos agentes responsáveis.
3. Registrar a saída crua; submeter ao code-reviewer; nenhuma branch, PR ou merge é criado nesta task.

#### 🏁 DoD (binário)
1. **PASS se** 37/37, `ok=true` com PRD-01/ADR-01/ADR-02 PASS, spec-gate 9/9 e tasks-gate 9/9 medidos; **FAIL se** qualquer check FAIL.
2. **PASS se** gates de código terminam 0 falhas após execução e o handoff registra D-07, E2 e recuperação; **FAIL se** resultado reivindicado sem execução.
3. **PASS se** `ADR.md` segue `proposed` e nenhuma branch/PR/merge existe; **FAIL se** promoção automática.

---

## 5. Coverage Validation

| Verificação | Resultado auditável |
|---|---|
| 15 requisitos da SPEC convertidos em 15 seções (`RF-01..RF-12`, `NFR-01..NFR-03`) | 1:1 com `SPEC.md` §8.4; 15 IDs na tabela da §2 e 15 seções `### <ID> — <título>` na §4; 0 órfão |
| Origem explícita de cada task | `Source SPEC` + `Constraint Ref` com `arquivo:linha` em todas as seções |
| BDD completo por task | 3 cenários (Sucesso / Falha / Borda) em todas as 15 seções |
| TDD antes da implementação | 15 marcadores `#### 🛠️ Implementação (TDD — teste primeiro)`; o primeiro passo de cada um cria/roda o teste |
| Grafo Mermaid | 15 nós conectados, 0 ciclo, raízes `RF-01`/`RF-02`/`RF-08`/`RF-09`; sem macro-tarefa fora da SPEC |
| Contrato e Q-01 | `controlPlaneCheckResponse` novo, `checkResponse` intacto; `mfa` autoridade, `aal` derivado; campo de dono ⇒ 400 (RF-01) |
| DDL e runner | `012` com as tabelas de §5.2, RLS/`app.control_plane_sub`, `key_id`, funções estreitas, idempotente, só no DB do control-plane; `001..011` intactas (RF-02) |
| Credencial e Q-02 | bcrypt transitório + re-hash scrypt + `sub` preservado; `libs/security` compartilhada sem duplicar formato/lógica (RF-03/RF-09) |
| Sessão/MFA/chaves | refresh rotativo com família, guard assíncrono, access em memória; TOTP RFC com replay; `kid` rotativo (RF-04/RF-05/RF-06) |
| Papel e recuperação | `super_admin` único; recuperação isolada no Supabase com re-login e G-02 atualizado (RF-07/RF-11) |
| Frontend e fechamento | client HTTP próprio, exports preservados, 0 `supabase.auth` no caminho migrado, smoke 0 401 e 375/1280 (RF-10/RF-12) |
| Segurança e riscos | `Principal.sub`/GUC, 0 PII/segredo, E2 aberto, golden BLOQUEADO, D-07 sem data (NFR-01/NFR-02) |
| Checkbox e execução | 0 checkbox neste arquivo; nenhuma task executada; nenhum resultado reivindicado |
| Marcador de escopo | `<!-- scope: adr/ADR-001 -->` no cabeçalho, casa com a linha de `ADR-INDEX.md` |

## 6. tasks-gate — veredito item a item

| # | Item (`asserts/tasks-gate.md`) | Veredito | Evidência |
|---|---|---|---|
| 1.1 | Traceability 1:1 | ✅ | 15 IDs da tabela = 15 seções = 15 RF/NFR da SPEC (§8.4); 0 ID inventado. |
| 1.2 | Metadata Enrichment | ✅ | Toda seção traz Priority, Risk, Task Type, Depends on/Dependency Type, Layer, Artifact e Framework Detail. |
| 1.3 | Layer-to-Folder Mapping | ✅ | Paths reais: `backend/apps/control-plane/src/{auth,operator-auth,config,database}/**`, `backend/libs/{shared-contracts,security}/**`, `backend/migrations/012_control_plane_auth.sql` (planejada), `backend/apps/control-plane/test/**`, `frontend/src/internal/data/**`, `frontend/src/internal/guard/**`, `frontend/src/contract/v1.ts`, `frontend/src/session/session.ts`, `frontend/docs/debt-files.json`, `scripts/{migrate-dev,start-dev}.sh`, `scripts/check-internal.mjs`, `backend/scripts/check-boundaries.mjs`; legado citado só como fonte. |
| 2.1 | BDD Scenarios | ✅ | 3 cenários por seção (Sucesso / Falha / Borda). |
| 2.2 | TDD Order | ✅ | 15 marcadores `#### 🛠️ Implementação (TDD — teste primeiro)`; o primeiro passo de cada seção cria/roda o teste antes de qualquer implementação. |
| 2.3 | Granularidade | ✅ | Tasks atômicas; RF-02, RF-03, RF-04, RF-05 e RF-10 (maior acoplamento) subdivididas em 4-5 passos observáveis, uma responsabilidade por item; cada passo estimável em <2h. |
| 3.1 | Mermaid Graph | ✅ | 15 nós, 0 ciclo, 0 órfão (raízes `RF-01`/`RF-02`/`RF-08`/`RF-09`); HITL/golden/E2/recuperação são rótulos em prosa, não nós. |
| 3.2 | Consistency Check | ✅ | Nenhuma macro-tarefa inventada: contrato de `v1/index.ts:31-61,334-357`; DDL de `001_cliente_auth.sql:7-16,47-117` + `database.providers.ts:21-22`; login de `password-hasher.ts` + D-02; sessão de `refresh-service.ts` + D-04; MFA de `internal-client.ts:207-351` + RFC 6238; `kid` de `jwt-config.ts` + D-05; fronteira de `check-boundaries.mjs` + brain; Q-02 de `password-hasher.ts`/`refresh-service.ts`; frontend de `internal-client.ts`; recuperação de `internal-client.ts:400-442`; smoke de `PRD.md:249-257`. Divergências registradas em `SPEC.md` §13.2 e `ADR.md` §10/§11. |
| 4.1 | DoD Per Task | ✅ | `#### 🏁 DoD (binário)` em todas as 15 seções, com critério PASS/FAIL observável. |

**Veredito**: **PASS (9/9 ✅)**. Gaps: nenhum (0 🔴/🟠/🟡/🟢). Ressalvas fora do gate: Q-01/Q-02 resolvidas na SPEC (§5.4/§5.5); D-07 BLOQUEADO sem baseline; D-08 aberta; E2 aberto com produção 🔴 e 0 afirmação de isolamento; mecanismo de sessão Supabase da recuperação em pergunta aberta; TTL de refresh/challenge sem número fixado; contagem do RESEARCH divergente (409 citadas vs 407 medidas); nenhum PASS de RF/NFR reivindicado neste batch.

## 7. Limites

Nenhuma task foi executada nesta revisão. Nenhuma branch, commit, PR, merge, promoção de fase/portão, dependência, migration, `package.json`, lockfile, `workflow-state.json`, config, Jira, GitHub, PEM, DSN ou segredo foi criado ou alterado. `next_gate: P0`; HITL é pré-condição para implementação e merge. Rollback é aditivo e preserva a substituta; migrations legadas e serviço Supabase não são editados. `ADR.md` permanece `proposed` e intocado; a linha do `ADR-INDEX.md` permanece `in-progress`/`unit: adr`. D-07, D-08, E2, o mecanismo de recuperação e as premissas P-R1..P-R6 seguem com seus donos; nenhum valor de DSN, role, porta, senha, `kid`, PEM, baseline ou data de release é fixado.
