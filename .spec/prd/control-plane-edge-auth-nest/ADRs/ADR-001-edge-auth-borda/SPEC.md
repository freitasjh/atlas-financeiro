# SPEC-001 — Bordas de auth do operador no Nest: verify absorvido na sessão e recovery-codes migrados para o control-plane

> **Unidade**: 1 ADR = 1 diretório = 1 branch planejada = 1 PR futura = 1 revisão humana. Nenhuma branch real, commit, PR, merge ou promoção de portão foi criado.
> **Fonte da decisão**: `ADR.md` — §1 contexto; §2 drivers; §3 opções; §4 decisão com 8 linhas (D-02 verify absorvido no `/auth/session` sem endpoint novo e recovery-codes sob `auth/mfa/recovery-codes/*` com envelope v1; D-03 consume no Nest aal1 com `@AllowMfaPending` mais `markMfaVerified` e rotate, hook extinto no caminho novo; D-04 equivalência declarada de gates, `first-access` extinto, inactive aceito como 403 `denied` via guard (Adendo F-01, 2026-12-15; 401 só no use-case isolado), atalho `service_role` não portado; D-05 tabelas novas `control_plane` espelho da `0082` sem `aal_grants`, reserva B transacional, códigos legados órfãos por padrão); §5 consequências; §6 prós/contras; §7 confirmação; §8 `Interface congelada`; §9 rastreabilidade; §10 desvios DV-01..DV-05; §11 perguntas Q-01..Q-09; §13 segurança/DDL; §14 rollback. Esta SPEC especifica **aquela** decisão e não reabre produto nem aprova o ADR.
> **Escopo de escrita desta revisão**: exclusivamente `SPEC.md` e `TASKS.md` neste diretório do ADR. `ADR.md` permanece `proposed`; a linha de `ADR-INDEX.md` permanece `in-progress`/`unit: adr` (já correta, sem ajuste). Sem código, migration escrita, config, estado, Jira, branch, commit ou PR.
> **Estado**: pt_BR · 2026-12-15 · `status: in-progress`. **Nenhum comando de RF/NFR foi executado neste batch**; nenhum PASS de requisito é reivindicado. Só os checks estruturais são medidos e relatados no handoff.
> **Rastreio do ciclo**: PRD §16 aprovado por HITL humano em 2026-12-15 (`PRD.md:303-309`); D-02..D-05 decididas em 2026-12-15 (`PRD.md:254-257`); RF-01..RF-06 e NFR-01..NFR-05 do PRD em `PRD.md:110-122`; comandos de aceite em `PRD.md:173-180`; PRE-01..PRE-10 em `PRD.md:91-100`; M1..M10 em `PRD.md:76-85`; RESEARCH em `.spec/prd/control-plane-edge-auth-nest/RESEARCH.md` (363 linhas, parecer do engineer, insumo não aprovador); ADR neste diretório; Jira `AF-11` em Development Ready.
> **Brain**: notas lidas integralmente neste ciclo: `regras/projetos/atlas-financeiro/control-plane-edge-auth-decisoes` (D-02..D-05 por HITL; D-06 BLOQUEADO; divergência inactive registrada) e `regras/projetos/atlas-financeiro/control-plane-edge-auth-ciclo` (escopo fatia 4); fronteira herdada das fatias 1–3 via ADR-001 de cada uma. Nenhum achado do brain é fonte de estado de arquivo: fatos abaixo têm `arquivo:linha`.
> **Adendo F-01 (2026-12-15) — DV-F01, inactive: 403 `denied` via guard aceito como final.** Medição do backend via HTTP real no spike S-E1: operador inactive recebe **403 com veredito `denied`**, porque o `AuthGuard` nega antes do use case de sessão — `assertSession` lança `ForbiddenException` para sessão inválida/inactive (`backend/apps/control-plane/src/auth/session-store.ts:53-55`) e o gate mapeia 403 para `denied` (`frontend/src/internal/guard/operator-gate.ts:131`). As duas superfícies ficam declaradas: (1) **via guard, caminho HTTP real** (incl. `GET /auth/session` e rotas de negócio) = **403 `denied`**, desfecho idêntico ao legado 403 `operator-inactive`; (2) **use case de sessão isolado, sem guard** (chamada direta em teste unitário) = 401 `operator-unauthenticated` (`read-operator-session.usecase.ts:18-20`), não alcançável via HTTP com o guard ativo. Decisão do orquestrador registrada em 2026-12-15: **aceitar o 403 `denied` como comportamento final, sem mudar código**. Este adendo prevalece sobre as menções a "inactive em 401 no snapshot" em §5.3/RF-10 e correlatas; a decisão D-04 (aceitar divergência de status, sem rótulo novo) não muda. **Nenhuma asserção de segurança muda**: fail-closed intacto, negação nomeada com 0 escrita antes e depois — só o status/veredito congela o valor medido (403), mais fiel ao legado.

---

## 1. Architecture Decision Records (ADRs)

| ADR | Decisão (fonte) | Porquê / consequência registrada |
|---|---|---|
| ADR-001 fatia 4 (este) | Uma decisão de borda: verify absorvido formalmente no `/auth/session` sem endpoint novo; recovery-codes (generate/status/regenerate/consume) viram rotas v1 sob `auth/mfa/recovery-codes/*` no control-plane — D-02 absorção e rotas; D-03 consume Nest aal1 com promoção na família mais rotate e hook extinto no caminho novo; D-04 equivalência declarada com `first-access` extinto, inactive em 403 `denied` via guard (Adendo F-01) e atalho `service_role` não portado; D-05 tabelas novas `control_plane` com reserva B transacional e códigos legados órfãos por padrão (§4) | Fecha as 2 bordas sem segunda autoridade de sessão ou de aal, sem claims forjadas e sem sessão Supabase residual nos caminhos migrados; divergências vs legado declaradas, nunca escondidas como paridade literal. |
| ADR-001 fatia 3 (dependência direta) | Reserva B transacional provada em escrita: adapter TS com SQL parametrizado sob `SET LOCAL ROLE` em 1 TX por operação, `domain/` puro para `application/` para `adapters/`, `public/` por módulo, v1 como ACL (`control-plane-admin-writes-nest/ADRs/ADR-001-writes-borda/ADR.md`; `admin-writes.module.ts:12-26`) | Esta SPEC não redecide a fronteira nem o modelo transacional: aplica a reserva B ao ciclo de vida dos códigos, agora com lockout, uso único e promoção de família na mesma TX. |
| ADR-001 fatia 1 (dependência) | Sessão do operador no control-plane: snapshot de `/auth/session` derivado da família do refresh (`read-operator-session.usecase.ts:16-23`; `session-policy.ts:14-23`), `AuthGuard`/`RolesGuard`/`Principal`/`control_plane_app_role` sob `SET LOCAL ROLE` (`operator-auth.controller.ts:153-161`; `control-plane-app-role.ts:10-31`), promoção `markMfaVerified` pós-TOTP (`mfa.usecases.ts:189-193`; `refresh.repository.ts:198-212`) | Verify absorvido e promoção pós-consume são herdados, não recriados. Mudança de contrato do snapshot é breaking v1 e está fora. |
| RESEARCH + parecer do engineer (insumo, 2026-12-15) | Recomendações **não decisórias** para D-02..D-05; D-06 golden **BLOQUEADO**; riscos R-E1..R-E10; premissas PRE-01..PRE-10 e P-E1..P-E5; spikes S-E1..S-E3 não executados (`RESEARCH.md` §0, §4, §6, §7, §8, §9) | Parecer não aprova. O HITL decidiu D-02..D-05 em 2026-12-15; divergências (§13.2) são incorporadas, não corrigidas por edição alheia. |
| Decisões humanas D-02..D-05 (2026-12-15) | Absorver verify; consume no Nest com hook extinto; equivalência com first-access extinto; tabelas novas com reserva B (`PRD.md:254-257`; brain `control-plane-edge-auth-decisoes`) | Não redecididas. D-06 (golden/smoke) e D-07 (release) seguem com dono. |

**Regras derivadas do ADR que limitam esta SPEC**: (a) verify sem endpoint novo — autoridade é o snapshot de `/auth/session` da fatia 1, inalterado; (b) dono só de `Principal.sub`, nunca do payload; (c) `strictObject` rejeita campo de dono nomeando-o; (d) gate legado sai do caminho — quem autoriza é o guard da sessão do control-plane sobre papel, active e MFA da família; (e) snapshot 200 nunca é autorização: rotas de negócio rechecam no guard; (f) plaintext só no 200 de generate ou regenerate, exibição única; banco guarda só sha256 hex; (g) comparação de hashes sem early-exit, uso único por UPDATE condicional, lockout 5 em 15min antes da comparação; (h) consume e promoção de família na mesma TX no sucesso; (i) falhas esperadas do consume cometem contador e auditoria como o legado, resto é rollback total; (j) hook `custom_access_token` e grants por `session_id` extintos no caminho novo, intocados no legado até 0 referências; (k) claims Supabase forjadas proibidas — proxy para RPC legada descartado; (l) escrita só sob `SET LOCAL ROLE control_plane_app_role` com GUC de sub; (m) códigos legados não consumidos órfãos por padrão, sem backfill automático, sem dupla escrita; (n) `domain/` sem Nest/Drizzle/SQL e `public/` como única superfície; (o) golden D-06 BLOQUEADO e E2 aberto proíbem afirmação de paridade formal e de isolamento em produção.

---

## 2. Domain Context, Tenant Strategy & Provisioning

- **Bounded context**: bordas de auth do **operador interno** no app `control-plane` Nest: o gate que decide acesso ao painel (`/internal`) a partir da sessão já migrada, mais o ciclo de vida dos códigos de recuperação MFA do próprio operador (enrollment na página MFA, indicador e regenerate na home, desafio de consumo). Fora: `admin-invite-user`, recuperação de senha do app cliente, tenant/billing/PSP como domínio, produção e qualquer tela nova.
- **System type**: API Nest do control-plane (contrato v1; rotas novas sob o prefixo `auth` do módulo `operator-auth`, controller `@Controller('auth')` em `operator-auth.controller.ts:98`) + SPA interna que troca as 2 Edge Functions e a RPC de consume do browser pelo client HTTP v1 preservando services, páginas, dialog e challenge (`internal-mfa-page.tsx:149,368-370`; `internal-home-page.tsx:78,85-93`; `mfa-recovery-challenge.tsx:20-76`).
- **Persistência**: `CONTROL_PLANE_DATABASE_URL`; papel `control_plane_app_role` sob `SET LOCAL ROLE` por transação com GUC `app.control_plane_sub` (`control-plane-app-role.ts:10-31`; padrão RLS FORCE da `012_control_plane_auth.sql:106-164`). Códigos vivem em tabelas novas do schema `control_plane` (migration `015`, §5.2) — as legadas em `public` com FK para `auth.users` (`0082:29-157`) seguem intocadas e inalcançáveis da conexão do control-plane (`013:3-12`).
- **Tenancy**: operador não tem tenant; os códigos são do operador (`sub`), nunca de tenant. Nenhum parâmetro de rota carrega tenant nesta fatia.
- **Ciclo de vida**: `S0 spikes S-E1/S-E2/S-E3` (RF-01..RF-03, binários) → `S1 testes` (contrato, migration `015`, módulo, ciclo completo dos códigos com PG real e 2 donos, fronteira, frontend — falhando no estado atual) → `S2 fiação` (subcontexto recovery-codes no `operator-auth`, client HTTP, aposentadoria do service morto de verify) → `S3 validado` (RF/NFR com saídas; smoke na tela) → `rollback` (rotas novas desativadas, fiação legada restaurada, substituta preservada; §4). `S0` pode rebaixar desenho antes de `S2` nascer; backfill de códigos legados é task bloqueada por Q-01 (RF-13), não parte do cutover padrão.
- **Estado vazio**: fixture de staging local descartável (operador A `super_admin` com MFA verificado e sessão aal1 disponível, operador B sem papel ou MFA pendente, operador inactive) é pré-condição das provas IT/smoke; nenhum dado real, número de produção ou baseline golden é fabricado.

---

## 3. Identity & Access Management (IAM)

- **Autorização no destino**: `AuthGuard` (existente, `auth.guard.ts:20-52`) valida Bearer mais sessão, exigindo MFA para `super_admin` salvo sob `@AllowMfaPending` (`allow-mfa-pending.decorator.ts:9`; molde session e enroll em `operator-auth.controller.ts:153-190`); `RolesGuard` (`roles.guard.ts:12-29`) exige `super_admin` por rota. Generate, status e regenerate usam `AuthGuard` mais `RolesGuard('super_admin')` **sem** `AllowMfaPending` — MFA pendente nunca alcança o adapter. O consume é a **única exceção**: `AuthGuard` mais `RolesGuard('super_admin')` sob `@AllowMfaPending()`, porque quem consome está por definição com sessão aal1 ainda não promovida (igual a enroll e challenge). Dono é exclusivamente `Principal.sub`; o ator passado ao adapter é esse valor, nunca dado do payload.
- **Verify absorvido**: não há rota nova. O gate vivo já consome `GET /auth/session` via `verifyInternalOperator` (`internal-client.ts:441-479`, com retry de 1 refresh em 403) e traduz o snapshot com `verdictFromOperatorSession` (`operator-gate.ts:119-146`). O mapa legado para novo está congelado em §5.3; o snapshot em si não muda.
- **Erros de acesso**: sem Bearer válido ou sessão revogada ou inativa no guard -> 401 `operator-unauthenticated`; MFA pendente fora da exceção de consume -> 403 `operator-mfa-required`; papel diferente de `super_admin` -> 403 `operator-not-admin`. O filtro de erros nomeados do controller novo (molde dos filtros de `admin-writes.controller.ts` e do controller de `operator-auth`) nomeia os três casos sem ecoar motivo interno.
- **Campos proibidos em todo request** (`strictObject` devolve 400 nomeando o campo): `user_id`, `userId`, `sub`, `owner`, `role`, `mfa`, `aal`, `p_actor`, `session_id`, `sessionId`.

| Superfície | Recurso | Permissões observáveis | Escopo | Evidência executável |
|---|---|---|---|---|
| Operador `super_admin` + MFA | generate, status, regenerate | 200 envelope v1; generate e regenerate com 10 códigos uma vez; status só whitelist | control-plane | RF-06..RF-08, RF-10 |
| Operador `super_admin` aal1 (MFA pendente) | consume | 200 com outcome; sucesso promove a família e o rotate seguinte sai aal2 | control-plane | RF-09, RF-02 |
| Operador `super_admin` aal1 | generate, status, regenerate | 403 `operator-mfa-required`, 0 escrita, adapter não chamado | control-plane | RF-10 |
| Operador sem papel `super_admin` | qualquer rota nova | 403 `operator-not-admin`, 0 escrita (contagem idêntica) | control-plane | RF-10 |
| Sem Bearer válido | qualquer rota nova | 401 `operator-unauthenticated`, 0 escrita | borda | RF-10 |
| Operador inactive | snapshot `/auth/session` via guard | 403 `denied` (guard nega antes do use case, `session-store.ts:53-55`); use case isolado sem guard = 401 `unauthenticated` — Adendo F-01 (2026-12-15) | borda | RF-01, RF-10 |
| Qualquer sessão válida | campo proibido no payload | 400 nomeando o campo, 0 escrita | borda | RF-04, RF-10 |

**Invariante IAM**: snapshot 200 não é autorização; negação com 0 escrita provada por contagem no banco, não só por status; prova local é E1 e **E2 permanece aberto** — esta SPEC não afirma isolamento em produção.

---

## 4. Security, Key Management & Disaster Recovery

- **Gate equivalente ao R2**: ordem congelada por rota de negócio — sessão válida no guard, papel `super_admin`, MFA da sessão ou família (exceto consume), active pela sessão viva. Erro ou timeout em qualquer leitura nega antes de escrita: nenhuma escrita de código, attempts ou auditoria de uso abre antes do gate passar (auditoria de tentativa negada no guard não existe, como no legado).
- **Segredo**: plaintext só no 200 de generate ou regenerate; banco guarda só sha256 hex de 64 caracteres; status nunca devolve hash nem plaintext; nenhum log, erro, comentário ou corpo de erro carrega código, hash, `sub`, token, segredo TOTP ou e-mail. A auditoria guarda ação, instante, set e o `jti` do access no consume — nunca o código nem o hash.
- **Comparação**: todos os hashes do set ativo são comparados sem early-exit (equivalente prático do XOR legado `0083:224-232`; desenho a provar no spike S-E3 e na revisão de segurança, premissa P-E5 rotulada, não fato afirmado).
- **Erros nomeados (fechados no ADR §4)**: 401 `operator-unauthenticated`; 403 `operator-mfa-required` / `operator-not-admin`; 400 nomeando o campo proibido; 409 `mfa-recovery-active-set-conflict` (generate com set ativo); 409 `mfa-recovery-confirmation-required` (regenerate sem confirmação exata, 0 escrita); 409 `mfa-recovery-no-active-set` (status sem set ativo). O **consume responde 200 com outcome discriminado em `data`** para falhas esperadas de negócio — `mfa-recovery-code-invalid`, `mfa-recovery-code-used`, `mfa-recovery-locked` com `retryAfterSeconds`, `mfa-recovery-no-active-set` — porque essas falhas cometem contador e auditoria por desenho legado; falhas de autenticação, autorização e validação continuam HTTP 401/403/400 do guard e do contrato.
- **Papel da app**: toda escrita e leitura de códigos roda sob `SET LOCAL ROLE control_plane_app_role` com GUC de sub (`control-plane-app-role.ts:10-31`). Proibido: rodar adapter como superuser da conexão; conceder `BYPASSRLS`; semear claims Supabase (`set_config` de JWT) para chamar RPC legada.
- **Superfície proibida**: claims forjadas; proxy Nest para `mfa_recovery_consume` legada; payload com dono; edição de `supabase/migrations/**` (`0082`, `0083`, `0084`) ou de `backend/migrations/001..014`; `DROP`/`DELETE`/backfill sobre dado legado sem HITL de Q-01; dupla escrita legado mais novo sobre o mesmo código; hook `custom_access_token` reativado no caminho novo; atalho papel `service_role` como prova de aal; config, policy ou grant de produção; afirmação de isolamento antes de E2.
- **Disaster Recovery / rollback**: aditivo — desativar as rotas novas e devolver services à fiação legada **sem apagar** módulo, contrato, client HTTP ou migration `015`; Edge Functions e RPCs legadas seguem intactas pelo período de transição; `supabase/` só sai com 0 referências. O verify reverte por construção: o gate volta ao service legado sem tocar o snapshot. Sinais de aborto (PRD §2): divergência de gate, whitelist, efeito ou trilha; código revogado que consome; reuso com 2 sucessos; segredo fora do 200 permitido; 200 para não-`super_admin` ou MFA pendente fora do consume; chamada remanescente às Edge Functions ou a token Supabase nos caminhos migrados; 401 persistente em página limpa, console sujo ou quebra 375/1280 ⇒ abortar o cutover antes do PR. Reverter não apaga auditoria já gravada nem restaura códigos legados invalidados — por isso Q-01 fecha antes do cutover.

---

## 5. Data Model & Concurrency

### 5.1 ERD (subcontexto recovery-codes, família de sessão e legado congelado)

```mermaid
erDiagram
    OPERATORS {
        uuid sub PK
        text role
        boolean active
    }
    OPERATOR_REFRESH_FAMILIES {
        uuid family_id PK
        uuid sub FK
        timestamptz mfa_verified_em
    }
    RECOVERY_CODE_SETS {
        uuid id PK
        uuid sub FK
        timestamptz created_at
        timestamptz revoked_at
    }
    RECOVERY_CODES {
        uuid id PK
        uuid set_id FK
        text code_hash
        timestamptz used_at
    }
    RECOVERY_ATTEMPTS {
        uuid sub PK
        int failed_count
        timestamptz locked_until
    }
    RECOVERY_AUDIT {
        bigint id PK
        uuid sub
        text action
        uuid set_id
        text session_ref
    }
    LEGACY_PUBLIC_0082 {
        tables "5 tabelas public com FK auth.users — congeladas, orfas no cutover"
    }
    OPERATORS ||--o{ OPERATOR_REFRESH_FAMILIES : "familias de sessao"
    OPERATORS ||--|| RECOVERY_ATTEMPTS : "lockout por operador"
    OPERATORS ||--o{ RECOVERY_CODE_SETS : "sets do dono"
    RECOVERY_CODE_SETS ||--o{ RECOVERY_CODES : "10 codigos por set (so hash)"
    OPERATORS ||--o{ RECOVERY_AUDIT : "trilha append-only sem codigo nem hash"
```

> O legado `public` (`0082`/`0083`/`0084`) não é tocado nem alcançado pela conexão do control-plane nesta fatia; códigos nele emitidos e não consumidos ficam órfãos por padrão (Q-01/RF-13). A tabela legada de grants de aal **não** tem espelho: a promoção vive em `operator_refresh_families.mfa_verified_em` (`012:44-45`).

### 5.2 Migration aditiva `015` — conteúdo exigido

**Numeração confirmada sem colisão**: `backend/migrations/` contém hoje `001`..`014` (última: `014_control_plane_admin_writes.sql`); **`015_control_plane_recovery_codes.sql` está livre** e é o nome congelado desta SPEC. Aditiva e idempotente no padrão da `012` (`CREATE TABLE IF NOT EXISTS`, `DROP POLICY IF EXISTS` antes de `CREATE POLICY`, grants repetíveis), aplica somente em `CONTROL_PLANE_DATABASE_URL`. Contém **somente DDL de tabelas novas e grants** — nenhuma função nova (reserva B), nenhum dado, nenhum backfill, nenhuma edição de `001..014` ou de `supabase/migrations/**`.

| Alvo | Conteúdo exigido | Fonte / motivo |
|---|---|---|
| `control_plane.operator_recovery_code_sets` | `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`, `sub uuid NOT NULL REFERENCES control_plane.operators(sub) ON DELETE CASCADE`, `created_at timestamptz NOT NULL DEFAULT now()`, `revoked_at timestamptz NULL`; índice único parcial `WHERE revoked_at IS NULL` por `sub` (máx. 1 set ativo por dono, espelho de `0082:29-45`) | RESEARCH §3.4, §4.4 A |
| `control_plane.operator_recovery_codes` | `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`, `set_id uuid NOT NULL REFERENCES ...code_sets(id) ON DELETE CASCADE`, `code_hash text NOT NULL CHECK (code_hash ~ '^[0-9a-f]{64}$')`, `used_at timestamptz NULL`, `created_at ... DEFAULT now()`; `UNIQUE (set_id, code_hash)` (espelho de `0082:49-65`) | Só sha256 hex gravado; usado é autoridade de uso único |
| `control_plane.operator_recovery_attempts` | `sub uuid PRIMARY KEY REFERENCES control_plane.operators(sub) ON DELETE CASCADE`, `failed_count int NOT NULL DEFAULT 0 CHECK (failed_count >= 0 AND failed_count <= 5)`, `locked_until timestamptz NULL` (espelho de `0082:89-102`) | Lockout 5 em 15min por operador |
| `control_plane.operator_recovery_audit` | `id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY`, `sub uuid NOT NULL` (sem FK, trilha preservada), `action text NOT NULL CHECK (action IN ('generate','consume','invalid','reuse-denied','locked','regenerate'))`, `set_id uuid NULL`, `session_ref text NULL` (jti do access só no consume), `occurred_at timestamptz NOT NULL DEFAULT now()` (espelho de `0082:106-128`) | Append-only; nunca código nem hash |
| RLS FORCE + grants | `ENABLE` mais `FORCE ROW LEVEL SECURITY` nas 4 tabelas; policy `*_own` por tabela: `sub = NULLIF(current_setting('app.control_plane_sub', true), '')::uuid` TO `control_plane_app_role` (molde `012:106-155`); `REVOKE ALL ... FROM PUBLIC`; grants: sets e codes `SELECT, INSERT, UPDATE`; attempts `SELECT, INSERT, UPDATE`; audit `SELECT, INSERT` (sem UPDATE/DELETE — append-only por grant). Sem `BYPASSRLS`, sem função `SECURITY DEFINER` (sub já é conhecido do guard) | RESEARCH §4.4 A; padrão `012` |
| **Backfill** | **Fora**: `015` não contém `INSERT`, `COPY` ou referência a `public.*`. Backfill de hash dos códigos legados só existe como script separado e **bloqueado por Q-01** (humano mais ops), task RF-13 | ADR §4 linha 8; PRD §7 (sem dupla escrita) |

### 5.3 Interface congelada — contrato v1 aditivo (4 rotas novas; verify sem rota)

Envelope vigente: `{version:'v1', data}` no sucesso e `{version:'v1', error, field?}` no erro HTTP (`strictObject`, molde `admin-writes.controller.ts` e schemas em `backend/libs/shared-contracts/src/v1/index.ts` — nenhum schema existente é editado; acréscimos ao fim do arquivo, reexportados por `frontend/src/contract/v1.ts`). Os nomes de fio do v1 são camelCase; o client HTTP traduz para as formas legadas de tela (§8, RF-11).

| # | Rota (controller `auth/mfa/recovery-codes`) | Guard | Request `strictObject` (sem campo de dono) | `data` em 200 | Erros nomeados |
|---|---|---|---|---|---|
| 1 | `POST generate` | `AuthGuard` + `RolesGuard('super_admin')`, sem `AllowMfaPending` | corpo vazio | `{setId, codes:[10× ^[a-z2-7]{24}$]}` — **único lugar com plaintext** | 409 `mfa-recovery-active-set-conflict` se já há set ativo |
| 2 | `GET status` | idem | — | `{total:10, remaining, low: remaining<=2, codes:[{id, usedAt}]}` — whitelist, 0 hash/plaintext | 409 `mfa-recovery-no-active-set` |
| 3 | `POST regenerate` | idem | `{confirmation}` | igual ao generate | 409 `mfa-recovery-confirmation-required` (0 escrita); valida **antes** de qualquer escrita |
| 4 | `POST consume` | `AuthGuard` + `RolesGuard('super_admin')` + `@AllowMfaPending()` | `{code}` (normalização no domínio: lower, sem hífen nem whitespace) | outcome discriminado: `{ok:true, remaining}` ou `{ok:false, error, attemptsRemaining?, retryAfterSeconds?}` | HTTP só para 401/403/400; falha de negócio é outcome 200 (legado `0083` devolve `ok:false` comitando contador/audit) |

**Verify absorvido — mapa de desfechos congelado** (sem endpoint novo; snapshot de `GET /auth/session` inalterado, `operator-session` em `v1/index.ts:891-901`):

| Desfecho legado (`verify-operator/core.ts:190-215`) | Novo (snapshot absorvido mais veredito do cliente) | Paridade |
|---|---|---|
| Sem ou inválido Bearer -> 401 | `AuthGuard` 401 -> veredito `unauthenticated` | ✅ |
| Profile ausente, erro ou timeout -> 403 fail-closed | Via guard (HTTP real): inactive negado antes do use case -> 403 `denied` (`session-store.ts:53-55`; `operator-gate.ts:131`); use case isolado sem guard -> 401 (`read-operator-session.usecase.ts:18-20`) -> `unauthenticated` (Adendo F-01) | ✅ via guard (403 legado); ⚠️ só no use-case isolado |
| `must_change_password` -> `first-access` | **Inexistente**: sem coluna, sem fluxo, sem veredito (D-04) | ❌ extinto declarado |
| Role diferente de `super_admin` -> 403 genérico | Snapshot 200 com papel da própria sessão -> cliente `denied`; rotas de negócio 403 `operator-not-admin` | ✅ observável; no snapshot, cliente-side |
| aal diferente de aal2 -> `mfa-required` (com atalho `service_role`) | Snapshot deriva aal da família; `mfa !== true` ou aal1 -> cliente `mfa-required`; rotas de negócio 403 `operator-mfa-required`; consume é a exceção aal1 | ✅ mais forte; atalho não portado |
| Sem operador active -> `operator-inactive` | Via guard: 403 `denied` aceito como final (Adendo F-01, 2026-12-15; `session-store.ts:53-55`); snapshot sem guard (use case isolado): 401 `unauthenticated`; rotas de negócio negam inactive no guard com 0 escrita | ✅ via guard = 403 legado |
| Tudo certo -> 200 aal2 | Snapshot `mfa:true` mais aal2 -> veredito `operator` | ✅ |

### 5.4 Ciclo de vida dos códigos — transação por operação (reserva B)

| Operação | Transação (1 TX sob `SET LOCAL ROLE`, GUC de sub) | Efeito e trilha |
|---|---|---|
| Generate | Lock/insere set: se existe set ativo do dono -> 409 sem emitir (unique parcial é a trava física); senão gera 10 segredos (15 bytes `randomBytes` para 24 base32 minúsculos, precedente `node:crypto` local), grava só sha256 hex, 1 audit `generate` | 200 único com plaintext; banco com 0 plaintext |
| Status | Leitura do set ativo mais recente do dono sob RLS; sem set ativo -> 409 nomeado, 0 escrita | Só total, remaining, low e id mais `usedAt` por código |
| Regenerate | Confirmação exata validada **no domínio antes do repositório** (divergente -> 409, 0 escrita); 1 TX: `FOR UPDATE` no set ativo, `revoked_at = now()`, zera attempts, emite 10 novos, audit `regenerate` | Código antigo não consome; sessão já promovida **não** é revogada (paridade declarada) |
| Consume sucesso | 1 TX: `FOR UPDATE` no set ativo; lockout checado antes do hash; normaliza e hasheia; compara **todos** os hashes sem early-exit; `UPDATE ... WHERE used_at IS NULL RETURNING`; zera attempts; audit `consume`; `UPDATE operator_refresh_families SET mfa_verified_em = COALESCE(mfa_verified_em, now())` da família do `jti` (mesmo SQL de `refresh.repository.ts:198-212`) | Exatamente 1 sucesso; prova na família na mesma TX — falha em qualquer passo apaga uso, auditoria e promoção juntos |
| Consume falha esperada | Mesma TX retorna outcome e **comita** contador mais auditoria: sem match -> incrementa attempts (5ª falha trava 15min e vira outcome `locked`, audit `locked`); match já usado no set ativo -> `code-used` mais audit `reuse-denied` **sem incrementar** (espelho do ramo `0083` do UPDATE condicional perdedor); hash de código usado em set revogado do mesmo dono -> `code-used` com incremento; código de outro dono ou inexistente -> `code-invalid` uniforme (sem oráculo de existência); já travado na entrada -> outcome `locked` com `retryAfterSeconds`, audit `locked`, sem comparar hash | Como o legado `0083:157-319` lido integralmente; sem set ativo -> outcome `no-active-set` com 0 escrita |

Ordem do consume congelada: guard -> lock do set -> lockout antes do hash -> normalização e sha256 -> comparação sem early-exit sobre os hashes do set ativo -> UPDATE condicional -> (sucesso: zera attempts, audit, promoção da família) — espelho de `0083` passo a passo, trocando grant por `session_id` por prova na família e `auth.uid()` por `Principal.sub`.

---

## 6. Event Model, Integrations & Messaging Isolation

**N/A — com motivo**: o ADR não registra evento de domínio, tópico, fila, outbox, broker, storage ou Edge nova (`ADR.md` §8). A única integração nova é HTTP síncrona via contrato v1; as Edge Functions legadas, o hook `custom_access_token` e `admin-invite-user` seguem intocados pelo período de transição. Os rótulos de auditoria e de erro preservados são contrato cruzado com as telas existentes e não mudam de nome no cliente.

---

## 7. Invariants & Property-Based Testing (PBT)

### 7.1 Invariantes de entidade / contrato

| Entidade | Propriedade (invariante) | Verificação executável |
|---|---|---|
| Contrato v1 | 4 pares `strictObject` aditivos sob envelope `v1` para as rotas novas; snapshot de `/auth/session` byte-a-byte inalterado; 0 schema existente editado; campo proibido ⇒ 400 nomeando | spec de contrato + `git diff` de `index.ts` só adições; diff do schema de sessão vazio |
| Segredo | Plaintext existe só no retorno do use case de generate ou regenerate; banco com só sha256 hex (64); 0 plaintext, hash, `sub` ou token em log, erro ou resposta fora desse 200 | IT com leitura direta das tabelas + varredura de respostas/logs (RF-06, NFR-02) |
| Comparação | Nenhum caminho de decisão compara hash com early-exit sobre o set; código usado é decidido por presença no resultado da comparação completa mais UPDATE condicional | spike S-E3 + revisão + IT de reuso |
| Uso único | Mesmo código consumido 2 vezes (sequencial ou concorrente) ⇒ exatamente 1 sucesso; 2ª é `code-used` com audit `reuse-denied` | IT com 2 sessões em PG real (RF-09) |
| Lockout | 5 falhas ⇒ travado 15min; durante a trava até o código certo é negado sem comparar; sucesso zera contador; regenerate zera contador | IT com relógio/fixture de attempts (RF-09) |
| Revogação | Regenerate com confirmação revoga o set inteiro na mesma TX; código antigo nunca consome; sem confirmação, 0 escrita | IT (RF-08) |
| Promoção atômica | Sucesso do consume e `mfa_verified_em` da família cometem juntos; falha forçada entre eles faz rollback dos dois | spike S-E2 + IT com falha forçada |
| Autorização | `super_admin`+MFA ⇒ rotas de negócio; aal1 só consume; sem papel, MFA pendente fora do consume ou inactive ⇒ negação nomeada com **0 escrita** | spec 2 donos (RF-10) |
| Papel da app | 0 acesso fora de `SET LOCAL ROLE` com GUC; 0 `BYPASSRLS`; grants só os da `015`; audit sem UPDATE/DELETE para o papel | spec de migration/catálogo + grep |
| Verify absorvido | Snapshot inalterado; vereditos do cliente conferem com o mapa de §5.3, incluídos inactive via guard→403/`denied` (use-case isolado 401/`unauthenticated`, Adendo F-01) e ausência de `first-access` | matriz S-E1 + spec do gate (RF-01, RF-10) |
| Fronteira | `recovery-codes/domain` importa 0 `@nestjs/*`, 0 drizzle, 0 `pg`, 0 SQL; outro módulo importa de `operator-auth` só `public/` | teste de fronteira + `check-boundaries` |

### 7.2 Invariantes de workflow

- **Spikes primeiro**: S-E1, S-E2 e S-E3 (RF-01..RF-03) executam antes do módulo novo nascer; vereditos binários registrados — spike que refuta o desenho volta como achado, nunca vira palpite.
- **TDD**: todo ticket escreve e roda o teste antes da implementação; nenhum teste é removido sem substituta nomeada (o spec do service morto de verify sai **com** o arquivo, porque o comportamento passa a ser provado pelo gate sobre o snapshot — RF-11).
- **HITL**: branch, implementação, PR, merge e qualquer backfill são eventos humanos; `ADR.md` segue `proposed`; cutover exige Q-01 fechada (RF-13 bloqueada até lá).
- **Interface congelada**: mudança de rota, envelope, mapa de vereditos do snapshot, guards, tabelas, lockout, comparação, promoção ou destino de códigos legados exige novo ADR com `superseded-by` ou adendo no índice.
- **Fail-closed**: gate negou ⇒ adapter não abre TX; erro inesperado ⇒ rollback total e 500 nomeado residual; campo proibido ⇒ 400 sem escrever; falha esperada do consume é a única que comete contador e auditoria, por desenho explícito de §5.4.
- **Rollback aditivo**: desativar rotas e restaurar fiação legada sem deletar substituta, contrato, client HTTP ou migration `015`; verify reverte só refiando o gate ao service legado; `supabase/` só sai com 0 referências.
- **Divergências declaradas**: `first-access` extinto (DV-04), inactive via guard em 403 `denied` aceito (DV-F01/Adendo F-01; 401 só no use case isolado), atalho `service_role` não portado, rotate em vez de re-login pós-consume (DV-03), sessão promovida sobrevivendo ao regenerate e golden BLOQUEADO não são corrigidos por implementação silenciosa.

### 7.3 Restrições de geração (dados de teste)

| Campo | Tipo | Restrição | Objetivo / fonte |
|---|---|---|---|
| Código gerado | texto | 15 bytes aleatórios para 24 chars base32 minúsculos (`^[a-z2-7]{24}$`); exibição agrupada de 4 em 4 só no cliente | `0083:64-108`; `mfa-recovery-codes.ts:22-34` |
| `code_hash` | texto | sha256 hex do código normalizado, 64 chars; CHECK na tabela | `0082:49-65`; `0083:215-218` |
| Entrada do consume | texto | normalizada antes do hash: lower, sem hífens, sem whitespace (aceita colar com agrupamento) | `mfa-recovery-codes.ts:26-28`; `0083:215-218` |
| `confirmation` | texto | exatamente `REVOGAR_CODIGOS_ATUAIS`, validada antes de qualquer escrita | `core.ts:27,283-291` |
| `failed_count` / `locked_until` | int / timestamptz | 0..5; trava de 15min na 5ª falha; zerado no sucesso e no regenerate | `0082:89-102`; `0083:201-212` |
| `sub` (ator/dono) | uuid | igual a `Principal.sub` do operador de teste; fixture A `super_admin`+MFA, B sem papel ou MFA pendente, C inactive | D-02..D-05; RESEARCH §5 |
| Campos proibidos | — | ausentes em request válido; proibidos no schema (incl. `sessionId`) | NFR-01 do PRD; §3 |

---

## 8. Requisitos Funcionais e Não Funcionais (rastreáveis ao ADR/PRD/RESEARCH)

### 8.1 Requisitos

| ID | Origem (ADR/PRD/RESEARCH) | Requisito | Evidência executável |
|---|---|---|---|
| **RF-01** | `ADR.md` §11 Q-02; RESEARCH §9 S-E1, §8 P-E1, §3.5; PRD PRE-02/PRE-04 | **Spike S-E1 executável como primeira task, com critério binário**: fixture local com os 6 casos (sem sessão, aal1, papel errado, inactive, erro de leitura simulado, `super_admin` com MFA) contra `GET /auth/session` mais `verdictFromOperatorSession`, diffados contra a ordem legada de `verify-operator/core.ts:190-215`. Critério binário registrado: lista exata de desvios confere com o mapa congelado de §5.3 (incl. inactive via guard⇒403/`denied` medido em HTTP real e `first-access` sem equivalente; use case isolado 401/`unauthenticated` — Adendo F-01) ⇒ destrava o desenho de absorção; qualquer desvio novo volta como achado ao ADR antes de RF-05. Inclui a prova por grep de que `verify-operator.service.ts` não tem consumidor em runtime (só o próprio spec importa) | IT/spec de matriz executada sobre snapshot mais gate; saída registrada sem afirmação de produção |
| **RF-02** | `ADR.md` §11 Q-03; RESEARCH §9 S-E2, §8 P-E3; PRD PRE-03 | **Spike S-E2 executável** (após RF-01): protótipo mínimo do consume — adapter consumindo 1 código em fixture descartável e chamando a promoção da família (`markMfaVerified`), depois rotate, conferindo snapshot aal2 e guard das rotas de negócio. Critério binário: sessão pós-consume indistinguível do verify TOTP (snapshot aal2, guards liberam) ⇒ custo de D-03 fechado e desenho atômico de §5.4 confirmado; se promoção e consume não fecharem na mesma TX, o achado volta antes de RF-09 | IT/SQL em PG real de staging; snapshot antes/depois registrado |
| **RF-03** | `ADR.md` §11 Q-03; RESEARCH §9 S-E3, §8 P-E5, §7 R-E7; PRD PRE-01/PRE-05 | **Spike S-E3 executável** (após RF-01): protótipo transacional de generate mais regenerate (tabela temporária em staging) com falha forçada no meio e concorrência de 2 consumes do mesmo código, exercitando a comparação sem early-exit sobre os 10 hashes. Critério binário: falha no meio ⇒ rollback total (set anterior ativo, 0 órfão); concorrência ⇒ exatamente 1 sucesso; comparação percorre todos os hashes em todo caminho (inspeção do desenho registrada para a revisão de segurança) | IT com 2 sessões em PG real; contagens antes/depois; desenho de comparação lavrado |
| **RF-04** | `ADR.md` §4 linhas 1–3; PRD RF-01..RF-06/NFR-01; RESEARCH §4.1 A | Contrato v1 aditivo: 4 pares request/response `strictObject` sob envelope `version:'v1'` + `data` em `backend/libs/shared-contracts/src/v1/index.ts` (reexport `frontend/src/contract/v1.ts`) para generate, status, regenerate e consume (§5.3); **nenhum schema existente editado, em especial `operatorSessionEnvelope` inalterado**; campo proibido inclusive `sessionId` ⇒ 400 nomeando; codes com pattern de 10 itens declarado no schema de resposta | spec de contrato: 4 schemas parseiam, proibidos rejeitados nomeando, `git diff` de `index.ts` só adições e schema de sessão intocado |
| **RF-05** | `ADR.md` §4 linhas 2/7/8, §8; PRD NFR-02; RESEARCH §4.4 A | Migration `015_control_plane_recovery_codes.sql` (§5.2 integral: 4 tabelas sem grants de aal, RLS FORCE por GUC, grants mínimos com audit append-only) **e** esqueleto do subcontexto no módulo `operator-auth`: `recovery-codes/{domain,application,adapters/http,adapters/pg}` mais controller `auth/mfa/recovery-codes` com guards de §3, filtro de erros nomeados, facade aditiva em `public/` e registro no `operator-auth.module.ts`; **0 backfill, 0 dado**; promoção acessada só via port existente de refresh | IT de migration (aplicar 2× idempotente, catálogo confere) + spec de módulo/exports + `check-boundaries`; `git diff` sem `001..014`/`supabase/migrations/**` |
| **RF-06** | `ADR.md` §4 linha 7; PRD RF-02/M5/M7; RESEARCH §3.3–§3.4, §5 cenário 2 | Generate: `super_admin` com MFA gera 10 códigos; 200 único com plaintext e `setId`; banco só sha256 hex ×10; segundo generate com set ativo ⇒ 409 `mfa-recovery-active-set-conflict` sem emitir; audit `generate` sem código nem hash | IT PG real (2 donos): contagens, hashes e retorno conferem; plaintext ausente de qualquer outra superfície |
| **RF-07** | `ADR.md` §4 linha 7; PRD RF-03/M5; RESEARCH §3.3, §5 cenário 3 | Status: devolve só `total:10`, `remaining`, `low` e códigos com `id` mais `usedAt`; sem set ativo ⇒ 409 `mfa-recovery-no-active-set`; 0 hash e 0 plaintext em qualquer campo, inclusive após 1 consumo (`remaining:9`) | IT PG real: whitelist campo a campo conferida contra `core.ts:191-209` |
| **RF-08** | `ADR.md` §4 linha 7; PRD RF-04/M5; RESEARCH §3.3–§3.4, §5 cenários 4–5 | Regenerate: confirmação divergente ou ausente ⇒ 409 `mfa-recovery-confirmation-required` com **0 escrita** (contagens e `revoked_at` inalterados); confirmação válida ⇒ 1 TX revogando set anterior, zerando attempts, emitindo 10 novos e auditando `regenerate`; código antigo não consome depois | IT PG real: antes/depois de contagens; tentativa de consume do código antigo negada |
| **RF-09** | `ADR.md` §4 linha 3; PRD RF-05/M6; RESEARCH §3.4, §4.2 A, §5 cenários 6–9 | Consume aal1 com a ordem de §5.4: sucesso único com promoção da família na mesma TX e `remaining` correto; reuso sequencial e concorrente ⇒ exatamente 1 sucesso e `code-used`/`reuse-denied` auditado; lockout 5 em 15min antes do hash com `retryAfterSeconds`; código de outro dono ou inexistente ⇒ `code-invalid` uniforme; sem sessão válida ⇒ guard nega com 0 escrita; auditoria de todas as falhas esperadas sem código nem hash | IT PG real (2 sessões, 2 donos): contagens, attempts, promoção e trilha conferidos |
| **RF-10** | `ADR.md` §4 linhas 4–6; PRD M4/M5/NFR-03, PRE-04; RESEARCH §4.3 A | Autorização e mapa de vereditos/erros: matriz 2 donos nas 4 rotas novas (A ⇒ 200; B sem papel ⇒ 403 `operator-not-admin`; MFA pendente fora do consume ⇒ 403 `operator-mfa-required`; sem Bearer ⇒ 401) **mais** matriz do snapshot absorvido de §5.3 (inactive via guard ⇒ 403 `denied`; use case isolado sem guard ⇒ 401 `unauthenticated` — Adendo F-01; papel cliente-side; `first-access` sem veredito); negações com 0 escrita; erros nomeados sem segredo | spec 2 donos nas rotas + spec do gate sobre snapshot; contagens idênticas nas negações |
| **RF-11** | `ADR.md` §4 linhas 1–3; PRD RF-06/PRE-06; RESEARCH §2.3.1, §2.3.4, §7 R-E10 | Frontend: (a) `verify-operator.service.ts` e seu spec **removidos** — substituta nomeada já viva = `verifyInternalOperator` sobre `GET /auth/session` mais `verdictFromOperatorSession`, sem janela sem guarda porque o gate nunca dependeu do service em runtime (prova RF-01); (b) `mfa-recovery-codes.service.ts` e consumo de `mfa-recovery-supabase.ts` fiados ao client HTTP v1 sobre `internalFetch`/`internalJson` (Bearer da sessão do control-plane, refresh único em 401 do `internal-http`), preservando assinaturas públicas, `RecoveryCodesService`, `RecoveryConsumeOutcome`, páginas, dialog e challenge; consume com sucesso rotaciona via refresh interno e confirma aal2 no token novo, **sem descartar a sessão e sem `clearInternalTokens`**; `getSupabaseAccessToken`/`hasSupabaseSession` removidos com seus consumidores; (c) inventário de dívida atualizado (pins dos arquivos removidos fora, motivo de `internal-client.ts` reescrito) com `check:internal` verde | `grep -rn "functions/v1" frontend/src/internal/` ⇒ 0 nos caminhos migrados; `grep` de `supabase` nos arquivos migrados ⇒ 0; specs de service/cliente verdes; 0 diff em páginas/dialog/challenge além da fiação |
| **RF-12** | `ADR.md` §5/§7; PRD RF-06/M8, checklist §12; RESEARCH §5 cenário 12 | Smoke em browser real (staging local): operador entra pelo gate (verify absorvido), gera códigos na página MFA com exibição única, vê status na home, regenera uma vez com confirmação, consome 1 código pelo challenge (aal1⇒aal2 sem re-login) e desloga; 2º operador (sem papel ou MFA pendente) negado nas telas com tentativa registrada e 0 escrita; **0 401 em página limpa; console 0 ERROR/WARN; 375/1280**; QA reexecuta após a integração; **D-06 golden BLOQUEADO**; **E2 aberto** | registro de smoke com Network/Console + contagens da negação; checklist do PRD §12 marcado só com execução |
| **RF-13** | `ADR.md` §4 linha 8, §11 Q-01; RESEARCH §4.4, §8 P-E4; PRD §7 | **Backfill de códigos legados — BLOQUEADA por Q-01**: nenhum script de migração de hash é escrito ou executado sem aprovação de humano mais ops registrando P-E1 (identidade `operators.sub` igual a `auth.users.id`) e P-E4 (contagem dos sets vivos em staging). Esta task existe para que o destino fique nomeado e rastreado: enquanto bloqueada, 0 script, 0 backfill, 0 dupla escrita; desbloqueio exige HITL novo e vira desenho próprio (script ops único, auditado, antes do cutover) | estado bloqueado registrado com dono humano+ops; `git diff` sem script de backfill e sem leitura de `public.*` legada no backend novo |
| **NFR-01** | `ADR.md` §4/§8; PRD NFR-02/M10 | Fronteira de domínio: `recovery-codes/domain/` sem Nest/Drizzle/`pg`/SQL/tipo Supabase; `operator-auth` expõe o subcontexto só por `public/`; port único para o repositório PG; nenhum outro módulo importa adapter; teste de fronteira verde | `grep` no `domain/` ⇒ 0; spec de fronteira + `check-boundaries` verdes |
| **NFR-02** | `ADR.md` §4/§13; PRD NFR-03/M7 | Segurança sem segredo e sem contorno: plaintext só no 200 de generate ou regenerate; 0 código, hash, `sub`, token ou segredo TOTP em log, erro ou comentário; 0 claim forjada, 0 proxy para RPC legada, 0 atalho `service_role`; comparação sem early-exit em todo caminho de decisão; `strictObject` rejeita proibido antes de qualquer escrita | varreduras de respostas/logs + grep de claims/`mfa_recovery_consume`/`service_role` no módulo novo + spec 2 donos (RF-10) |
| **NFR-03** | `ADR.md` §5/§7; PRD NFR-05, PRE-08/PRE-10 | Afirmação limitada: **golden D-06 BLOQUEADO** sem baseline; E2 = staging local com contas descartáveis e limpeza; **destino de códigos legados e grants/topologia de staging pendentes declarados**; **0 afirmação de isolamento em produção** em SPEC, handoff, código ou comentário | redação revisada; rótulo BLOQUEADO no artefato de paridade; `git diff` sem config/policy de produção |
| **NFR-04** | `ADR.md` §7; PRD NFR-04/M9 | Qualidade e rastreabilidade: backend `test:run`/`test:gate`/`typecheck`/`build` 0; raiz `test:run`/`typecheck`/`check:internal` 0; `check-adr` 37/37; `runPrdChecks` `ok=true` (PRD-01/ADR-01/ADR-02 PASS); spec-gate 9/9; tasks-gate 9/9; AF-11 com comentário por gate quando executado | comandos de §8.3/§9 executados pelos agentes responsáveis; handoff com saídas cruas |

### 8.2 BDD por requisito (sucesso / falha / borda)

| Req. | Sucesso | Falha | Borda |
|---|---|---|---|
| RF-01 | 6 casos diffados conferem com §5.3 ⇒ absorção destravada | Desvio novo fora do mapa ⇒ achado ao ADR antes de RF-05 | Inactive ⇒ 401/`unauthenticated` é esperado (fechado), não falha do spike |
| RF-02 | Consume protótipo + rotate ⇒ snapshot aal2 e guards liberam | Promoção não fecha com o consume ⇒ achado de atomicidade antes de RF-09 | Sessão sem `jti` conhecido (access antigo) não promove — negado nomeado |
| RF-03 | Falha no meio ⇒ rollback total; concorrência ⇒ 1 sucesso | Escrita parcial, 2 sucessos ou comparação com desvio ⇒ desenho refutado | Regenerate concorrente ao consume serializa no lock do set |
| RF-04 | 4 schemas parseiam sob envelope v1; sessão intocada | Campo proibido aceito ou schema existente editado | `code` fora do pattern pós-normalização vira outcome inválido do consume, não 500 |
| RF-05 | `015` aplica 2× idempotente; catálogo e RLS conferem | Policy/grant errado, `BYPASSRLS` ou dado backfillado | Audit sem grant de UPDATE/DELETE ao papel (append-only por grant) |
| RF-06 | 10 códigos uma vez; banco só hash | Plaintext em qualquer outra superfície; 2º generate emitindo | Conflito de set ativo ⇒ 409 com audit do conflito apenas |
| RF-07 | Status com whitelist exata após consumo | Hash ou plaintext vazado em campo extra | Sem set ativo ⇒ 409 nomeado (não status zero inventado) |
| RF-08 | Revoga tudo e emite novos; antigo não consome | Escrita sem confirmação; revogação parcial | Sessão já promovida sobrevive ao regenerate (paridade declarada, não defeito) |
| RF-09 | 1 sucesso promove a família; reuso negado | 2 sucessos, promoção sem consume ou consume sem promoção | 5ª falha trava e a 6ª (código certo) é negada até expirar; código de outro dono ⇒ `invalid` uniforme |
| RF-10 | Matriz A/B/borda nomeada com 0 escrita nas negações | 200 para B, pendente ou inactive; 403 cru sem rótulo | Snapshot 200 aal1 não libera rota de negócio (guards rechecam) |
| RF-11 | Services fiados ao HTTP v1; morto removido; telas intactas | Chamada a Edge ou token Supabase remanescente no caminho migrado | 401 no meio ⇒ 1 refresh do `internal-http`; persistente limpa sessão, nunca cai para RPC |
| RF-12 | Ciclo completo visível; 2º operador negado; 375/1280 | 401 em página limpa, console sujo ou negação escrevendo | Exibição única não reaparece em reload nem no status |
| RF-13 | Bloqueada com dono e pré-condições nomeadas (estado correto) | Script executado sem HITL Q-01 | Desbloqueio vira desenho próprio com prova P-E1/P-E4 antes do cutover |
| NFR-01 | Domínio puro; só `public/` expõe o subcontexto | Import de Nest/Drizzle/`pg` no domínio | Port único para o repositório externo |
| NFR-02 | Erros/logs só com rótulo nomeado | Código/hash/`sub` em mensagem; claim forjada; early-exit | 409 de conflito/confirmação sem ecoar entrada |
| NFR-03 | Handoff rotula E1, D-06 BLOQUEADO, E2 e Q-01 abertos | Frase de isolamento em produção ou golden afirmado | Fixture descartável com limpeza ao final |
| NFR-04 | Suites e checks verdes após execução real | Resultado reivindicado sem execução ou gate FAIL omitido | ADR-01 destravado por esta SPEC+TASKS (fontes do RESEARCH já ≥2, §13.3) |

### 8.3 Aceite executável (comando + saída esperada)

> **Nenhum comando de RF/NFR foi executado neste batch.** Os comandos reproduzem PRD §9 e ADR §7 como **critérios de aceite da fatia**. Arquivos ainda inexistentes são alvos planejados, não fatos.

| Req. | Comando | Saída esperada (após execução pelos agentes responsáveis) |
|---|---|---|
| RF-01 | Spec/IT de matriz: fixture dos 6 casos contra `GET /auth/session` mais `verdictFromOperatorSession` + `grep -rn "verify-operator.service" frontend/src` | Desvios conferem com a tabela de §5.3; grep ⇒ só o spec do service morto (a remover em RF-11) |
| RF-02 | IT em PG real: consume mínimo em fixture + `markMfaVerified` + refresh, lendo snapshot antes/depois | Snapshot pós-rotate aal2 com `mfa:true`; guards de negócio liberam; falha de promoção ⇒ rollback do consume |
| RF-03 | IT com 2 sessões em PG real: falha forçada no regenerate + 2 consumes concorrentes do mesmo código + contagens | Rollback total na falha; exatamente 1 sucesso na concorrência; desenho de comparação lavrado |
| RF-04 | `grep -n "operatorRecoveryCode" backend/libs/shared-contracts/src/v1/index.ts` + spec de contrato | 4 pares aditivos `strictObject`; proibidos ⇒ 400 nomeando; diff só adições; `operatorSessionEnvelope` sem diff |
| RF-05 | Aplicar `015` 2× em PG de staging + inspeção de catálogo (`pg_policies`, ACL) + spec de exports + `node backend/scripts/check-boundaries.mjs` | Idempotente; RLS FORCE nas 4; grants mínimos; 0 `INSERT`/backfill na `015`; módulo expõe só `public/` |
| RF-06 | IT PG real generate (2 donos): feliz, conflito, leitura direta de `operator_recovery_codes` | 10× sha256 hex no banco, 0 plaintext; conflito ⇒ 409 sem novos; audit `generate` limpo |
| RF-07 | IT PG real status após generate e após 1 consume | Whitelist exata de `core.ts:191-209`; sem hash/plaintext; sem set ⇒ 409 nomeado |
| RF-08 | IT PG real regenerate: sem confirmação, confirmação errada, válida, consume do código antigo | Sem/errada ⇒ 409 e contagens inalteradas; válida ⇒ antigo revogado e morto, novos consomem |
| RF-09 | IT PG real consume (2 sessões, 2 donos): sucesso, reuso sequencial/concorrente, lockout 5/15min, outro dono, sem sessão | 1 sucesso com promoção; reuso `code-used`; trava nega até expirar; negações nomeadas com trilha e 0 vazamento |
| RF-10 | Spec 2 donos nas 4 rotas + matriz do gate sobre snapshot (inactive, aal1, papel errado) + contagens | 200/403/401 nomeados nas rotas; inactive via guard⇒403/`denied` (use-case isolado 401/`unauthenticated`, Adendo F-01); 0 escrita nas negações |
| RF-11 | `grep -rn "functions/v1\|getSupabaseAccessToken\|mfa_recovery_consume" frontend/src/internal/` + specs de service + `npm run check:internal` | 0 nos caminhos migrados; service morto ausente; exports/telas intactos; `debt-files.json` sem os pins removidos |
| RF-12 | `bash scripts/start-dev.sh` + migrate `015` em staging + browser real (gate, página MFA, home, challenge) em 375/1280 + tentativa do 2º operador | Ciclo visível; 0 401 em página limpa; console 0 ERROR/WARN; B negado com 0 escrita |
| RF-13 | Revisão de estado: `git diff` + leitura da task | Bloqueada por Q-01 com dono nomeado; 0 script de backfill no diff |
| NFR-01 | `grep -rn "@nestjs\|drizzle\|from 'pg'\|SQL" backend/apps/control-plane/src/operator-auth/recovery-codes/domain/` + spec de fronteira | 0 imports proibidos; fronteira verde |
| NFR-02 | `grep -rni "request.jwt\|mfa_recovery_consume\|service_role.*aal2\|BYPASSRLS" backend/apps/control-plane/src/operator-auth/recovery-codes/ backend/migrations/015*.sql` revisado + spec de erros | 0 claim/proxy/atalho; erros só com rótulo; segredo só no 200 permitido |
| NFR-03 | Leitura do handoff + `git diff` em config/policy de produção | D-06 BLOQUEADO, E2 aberto e Q-01 pendente rotulados; 0 afirmação de isolamento em produção |
| NFR-04 | `node .agents/skills/adr-authoring/scripts/check-adr.mjs <ADR.md>` + `runPrdChecks` canônico + backend test:run/test:gate/typecheck/build + raiz test:run/typecheck/check:internal | 37/37; `ok=true` PRD-01/ADR-01/ADR-02 PASS; suites 0 falhas **após execução** |

### 8.4 Rastreabilidade SPEC → TASKS

| Requisito da SPEC | Task ID em `TASKS.md` | Seção da task |
|---|---|---|
| RF-01 | RF-01 | `### RF-01 — Spike S-E1: matriz do verify absorvido contra snapshot e gate` |
| RF-02 | RF-02 | `### RF-02 — Spike S-E2: consume protótipo com markMfaVerified e rotate` |
| RF-03 | RF-03 | `### RF-03 — Spike S-E3: generate/regenerate transacional, comparação e concorrência` |
| RF-04 | RF-04 | `### RF-04 — Contrato v1 aditivo: 4 schemas recovery-codes (sessão intocada)` |
| RF-05 | RF-05 | `### RF-05 — Migration 015 e esqueleto do subcontexto recovery-codes (D-05)` |
| RF-06 | RF-06 | `### RF-06 — Generate: 10 códigos uma vez, só hash no banco` |
| RF-07 | RF-07 | `### RF-07 — Status: whitelist exata sem hash nem plaintext` |
| RF-08 | RF-08 | `### RF-08 — Regenerate: confirmação antes da escrita e revogação em 1 TX` |
| RF-09 | RF-09 | `### RF-09 — Consume aal1: uso único, lockout, promoção atômica e trilha` |
| RF-10 | RF-10 | `### RF-10 — Autorização 2 donos, mapa de vereditos do snapshot e erros nomeados` |
| RF-11 | RF-11 | `### RF-11 — Frontend: aposentadoria do verify morto e recovery via HTTP v1` |
| RF-12 | RF-12 | `### RF-12 — Smoke: entra, gera/lista/regenera, consome, desloga; B negado` |
| RF-13 | RF-13 | `### RF-13 — Backfill de códigos legados (BLOQUEADA por Q-01)` |
| NFR-01 | NFR-01 | `### NFR-01 — Fronteira de domínio e teste de fronteira` |
| NFR-02 | NFR-02 | `### NFR-02 — Segurança: segredo só no 200, sem claims, sem early-exit` |
| NFR-03 | NFR-03 | `### NFR-03 — Afirmação limitada: D-06 BLOQUEADO, E2 e Q-01 abertos` |
| NFR-04 | NFR-04 | `### NFR-04 — Gates, evidência e rastreabilidade` |

> **1:1 estrito**: 17 requisitos (`RF-01..RF-13` + `NFR-01..NFR-04`) ↔ 17 IDs na tabela de sprint ↔ 17 seções `### <ID> — <título>` no `TASKS.md`. RF-01..RF-03 (spikes) são pré-condições executáveis de RF-05..RF-09; RF-13 permanece bloqueada até HITL de Q-01. Mapeamento ao PRD: RF-06→PRD RF-02; RF-07→RF-03; RF-08→RF-04; RF-09→RF-05; RF-01/RF-10→PRD RF-01 (verify absorvido); RF-11→RF-06; RF-04→NFR-01 do PRD; RF-05/NFR-01→NFR-02 do PRD.

---

## 9. Test Strategy

| Camada | O que cobre | Comando canônico | Gate |
|---|---|---|---|
| Spike S-E1 | matriz do verify absorvido (6 casos) contra snapshot mais gate; grep do consumidor morto | IT/spec de matriz em staging local | RF-01 |
| Spike S-E2 | consume protótipo consumindo 1 código mais promoção e rotate conferindo snapshot aal2 | IT em PG real de staging | RF-02 |
| Spike S-E3 | generate/regenerate transacional com falha forçada, concorrência e comparação sem early-exit | IT/SQL com 2 sessões em PG real | RF-03 |
| Contrato v1 | 4 schemas, `strictObject`, proibidos ⇒ 400, sessão intocada | `npm run test:run -- libs/shared-contracts/src/v1/__tests__/operator-recovery-codes-contract.spec.ts` (em `backend/`) | RF-04 |
| Migration `015` | 4 tabelas espelho sem grants de aal, RLS FORCE, grants mínimos, idempotência, 0 backfill | `npm run test:run -- apps/control-plane/test/operator-recovery-codes-migration.spec.ts` (IT, PG real) | RF-05, NFR-02 |
| Módulo HTTP | rotas sob `auth/mfa/recovery-codes/*`, guards por rota, exceção aal1 só no consume, filtro nomeado, TX sob `SET LOCAL ROLE` | `npm run test:run -- apps/control-plane/test/operator-recovery-codes-http.spec.ts` | RF-05, RF-10 |
| Generate/status | 10 códigos uma vez, conflito 409, whitelist, sem set 409 | `npm run test:run -- apps/control-plane/test/operator-recovery-codes-generate.spec.ts` (IT, PG real, 2 donos) | RF-06, RF-07 |
| Regenerate | confirmação antes da escrita, revogação em 1 TX, código antigo morto | `npm run test:run -- apps/control-plane/test/operator-recovery-codes-regenerate.spec.ts` (IT, PG real) | RF-08 |
| Consume | uso único, reuso sequencial/concorrente, lockout 5/15min, promoção atômica, outro dono | `npm run test:run -- apps/control-plane/test/operator-recovery-codes-consume.spec.ts` (IT, PG real, 2 sessões) | RF-09, RF-02 |
| Autorização/snapshot | matriz 2 donos nas rotas novas mais vereditos do gate sobre snapshot (inactive via guard 403 `denied`; use-case isolado 401 — Adendo F-01) | `npm run test:run -- apps/control-plane/test/operator-recovery-codes-authz.spec.ts` + spec do gate no frontend | RF-10 |
| Fronteira | domínio puro, só `public/` expõe, 0 import lateral | `npm run test:run -- apps/control-plane/test/operator-recovery-codes-boundary.spec.ts` + `node backend/scripts/check-boundaries.mjs` | NFR-01 |
| Frontend | services via HTTP v1, verify morto removido, substituta nomeada, telas intactas, dívida atualizada | `npm run test:run -- src/internal/data/__tests__/mfa-recovery-client.spec.ts` + `npm run check:internal` (raiz) | RF-11 |
| Smoke browser | entra (verify absorvido), gera/lista/regenera, consome aal1⇒aal2, desloga; B negado; 0 401, console limpo, 375/1280; QA reexecutado | `bash scripts/start-dev.sh` + migrate `015` + browser real | RF-12, NFR-04 |
| Golden | **BLOQUEADO** — a matriz IT do ciclo cobre a comparação de estado, retorno e trilha contra o comportamento lido; baseline formal inexistente | fixture de staging (RF-06..RF-09) | NFR-03 |
| Gates de código | suíte, gate, typecheck, build, `check:internal` | backend `npm run test:run`/`test:gate`/`typecheck`/`build`; raiz `npm run test:run`/`typecheck`/`check:internal` | NFR-04 |
| Estrutural PRD/ADR | 37/37, `ok=true`, 9/9 | comandos de NFR-04 em §8.3 | NFR-04 (não é RF) |

**Ordem obrigatória por ticket**: escrever o teste (falhando ou congelando o comportamento atual) → só então tocar em implementação, migration ou contrato. Concorrência, lockout, uso único e promoção atômica só se provam com PG real e 2 sessões/donos — pool fake não reproduz lock, UPDATE condicional nem rollback (precedente `admin-writes-db.spec.ts` com IT real). Nenhum resultado é reivindicado como PASS neste batch.

---

## 10. Fora desta especificação

`admin-invite-user`; recuperação de senha do app cliente e fluxo de primeiro acesso (`first-access` não ganha coluna, tela nem veredito); re-login obrigatório pós-consume como volta ao legado; remoção de `supabase/`, das Edge Functions, de `frontend/src/lib/supabase*` ou de `@supabase/supabase-js` antes de 0 referências; backfill de códigos legados sem HITL de Q-01 (RF-13 bloqueada); edição de `supabase/migrations/0082`, `0083`, `0084` e de `backend/migrations/001..014`; funções SQL novas em `control_plane` (alternativa H do ADR descartada); hook `custom_access_token` reativado no caminho novo e tabela de grants de aal; proxy para RPC legada e claims forjadas; endpoint verify novo e qualquer edição do snapshot de `/auth/session`; tenant/billing/PSP/asaas como domínio e webhooks; redesenho das páginas, do dialog e do challenge de MFA; código, config, estado, Jira, branch real, commit, PR ou merge; listener/DSN de produção, grant ou policy de produção e qualquer afirmação de isolamento antes de E2; D-06 golden formal, D-07 release e demais fatias do ciclo. Divergências do RESEARCH são **declaradas**, não corrigidas por edição de artefato alheio.

---

## 11. Delta Specs

**N/A — com motivo**: nenhum documento vivo (`.agents/rules/**`, `AGENTS.md`, `opencode.json`, `harness.config.json`) é alterado. A decisão está em `ADR.md`; este batch escreve `SPEC.md`/`TASKS.md` no diretório do ADR. O inventário de dívida (`frontend/docs/debt-files.json`) é arquivo de implementação do frontend, atualizado na task RF-11 com substituta nomeada — não é doc vivo de governança.

| Documento | ADDED | MODIFIED | REMOVED |
|---|---|---|---|
| `AGENTS.md` | 0 | 0 | 0 |
| `.agents/rules/**` | 0 | 0 | 0 |

---

## 12. spec-gate — relatório item a item

| # | Item (`asserts/spec-gate.md`) | Veredito | Justificativa |
|---|---|---|---|
| 1.1 | ADRs | ✅ | §1 registra ADR-001 desta fatia (8 linhas), ADR-001 writes-borda como dependência direta, ADR-001 auth-borda, RESEARCH como insumo não aprovador e decisões HITL D-02..D-05; fontes `ADR.md` §4/§8 e `RESEARCH.md` §0/§4. |
| 1.2 | DDD Modular | ✅ | §2/§5 separam `public` (contrato v1 mais facade), `api` (controller com guards), `impl` (domain/application/adapters do subcontexto) e legado congelado; fronteira em NFR-01. |
| 1.3 | Segurança/IAM | ✅ | §3/§4: guards por rota com exceção aal1 só no consume, dono de `Principal.sub`, snapshot não-autorização, `SET LOCAL ROLE` obrigatório, 0 claim forjada/proxy/atalho, plaintext só no 200 permitido, E2 aberto, D-06 BLOQUEADO. `@HasPermission` não existe no stack; equivalente rastreado em RF-10/NFR-02. |
| 2.1 | ERD | ✅ | §5.1 com operators, famílias, sets/codes/attempts/audit novos e legado `0082` congelado; §5.2 detalha a `015` e §5.4 a transação por operação. |
| 2.2 | Event Registry | N/A — sem evento/fila/outbox/Edge nova nesta fatia | Motivo em §6; integração é HTTP síncrona e Edge/hook legados seguem no caminho existente até 0 referências; não entra no denominador. |
| 2.3 | Migrations (Java) | N/A — destino TypeScript/Nest + SQL versionado | DDL em `backend/migrations/015_control_plane_recovery_codes.sql` (planejada, §5.2), sem Flyway/Liquibase e sem migration escrita neste batch (§10). |
| 3.1 | Invariantes de entidade | ✅ | §7.1 tabela com invariantes de contrato, segredo, comparação, uso único, lockout, revogação, promoção atômica, autorização, papel da app, verify absorvido e fronteira, cada um com verificação executável. |
| 3.2 | Invariantes de workflow | ✅ | §7.2 define spikes-primeiro, TDD, HITL com Q-01 bloqueando backfill, interface congelada, fail-closed, rollback aditivo e divergências declaradas. |
| 3.3 | Test Strategy | ✅ | §9 com camadas e comandos, §8.3 com comando mais saída por requisito, smoke na tela e varreduras; ordem TDD; nenhum resultado reivindicado. |
| 4.1 | Single File | ✅ | Especificação coesa em único `SPEC.md`; `TASKS.md` é artefato separado por contrato do compilador. |
| 4.2 | Domínio claro | ✅ | §2 identifica as bordas de auth do operador (gate da sessão mais códigos de recuperação MFA) e as telas `/internal`, com invite, senha do app e produção como contexto fora. |

**Cálculo**: aplicáveis = 11 − 2 N/A = **9**; atendidos = **9**; `score = 9/9 × 100 = 100%`. Gaps: **nenhum** (0 🔴/🟠/🟡/🟢). Os 2 N/A têm motivo escrito no próprio item. Check estrutural `runPrdChecks` é relatado no handoff e **não** substitui prova de requisito.

---

## 13. Fontes, premissas e inferências

### 13.1 Fontes locais verificadas (2026-12-15)

| # | Fonte local | Afirmação usada |
|---|---|---|
| L1 | `ADR.md` desta fatia (§1–§15) | Decisão D-02..D-05 com 8 linhas, drivers, opções, confirmação executável, desvios DV-01..DV-05, perguntas Q-01..Q-09. |
| L2 | `PRD.md:76-100,110-122,128-140,173-180,243-257,303-309` | Métricas M1..M10, premissas PRE-01..PRE-10, RF/NFR, fora de escopo, comandos, segurança, decisões e §16. |
| L3 | `RESEARCH.md` §0–§13 (363 linhas) | Parecer, divergências de leitura (§2.3), inventário das bordas e do hook (§3), pareceres D-02..D-05 (§4), matriz de prova (§5), D-06 bloqueado (§6), riscos R-E1..R-E10 (§7), premissas P-E1..P-E5 (§8), spikes S-E1..S-E3 (§9). |
| L4 | `supabase/functions/verify-operator/core.ts:6-15,78-88,190-215`; `mfa-recovery-codes/core.ts:6-27,88-98,191-215,264-312` | Ordem canônica e atalho `service_role` do verify; rotas, gate R2 sem atalho, confirmação e whitelists do recovery. |
| L5 | `supabase/migrations/0082` (schema), `0083` (RPCs, consume lido integralmente `157-319`), `0084` (hook) | Espelho de tabelas da `015` sem grants; ordem do consume, ramos de reuso e lockout congelados em §5.4. |
| L6 | `backend/migrations/012_control_plane_auth.sql` (inteira) e listagem `001..014` | Padrão RLS FORCE por GUC e grants; `015` livre; operators sem `must_change_password`; prova de MFA na família. |
| L7 | `operator-auth.controller.ts:98,153-222`; `read-operator-session.usecase.ts:16-23`; `session-policy.ts:5-23`; `mfa.usecases.ts:189-193`; `refresh.repository.ts:198-228` | Prefixo `auth`, snapshot com `@AllowMfaPending`, inactive em 401 no use case isolado e 403 via guard (`session-store.ts:53-55`, Adendo F-01), molde `markMfaVerified`, promoção na família. |
| L8 | `auth.guard.ts:20-52`; `roles.guard.ts:12-29`; `allow-mfa-pending.decorator.ts:9`; `control-plane-app-role.ts:10-31`; `app.module.ts` | Guards e exceção aal1; TX sob papel trocado; onde o módulo novo se registra. |
| L9 | `admin-writes.module.ts:12-26`; `admin-writes.controller.ts` (filtros, guards, envelope); `admin-writes/domain/{ports,errors}.ts`; `backend/scripts/check-boundaries.mjs` | Molde de módulo, filtros nomeados, port único e teste de fronteira — copiados pelo subcontexto novo. |
| L10 | `backend/libs/shared-contracts/src/v1/index.ts:874-961` (sessão e MFA) e fim do arquivo (envelopes das escritas) | Envelope vigente e onde os 4 schemas novos se apendenciam sem editar existentes. |
| L11 | `frontend/src/internal/data/operator-runtime.ts:16-20`; `internal-client.ts:441-479`; `guard/operator-gate.ts:119-146` | Gate vivo já sobre o snapshot; mapa de vereditos de §5.3; retry 403-com-refresh. |
| L12 | `verify-operator.service.ts:11,44-84` mais grep de consumidores; `mfa-recovery-codes.service.ts` (inteiro); `mfa-recovery-supabase.ts` (inteiro) | Service morto provado (só spec importa); token Supabase ainda no recovery; consume legado com re-login a substituir. |
| L13 | `internal-http.ts` (client em memória, refresh único) e `INTERNAL_AUTH_ROUTES`; `internal-reads.http.ts`; `internal-writes.http.ts` | Molde do client HTTP v1 que RF-11 segue; Bearer único sem montar header à mão. |
| L14 | `internal-mfa-page.tsx:149,368-381`; `internal-home-page.tsx:78-93,221-233`; `mfa-recovery-challenge.tsx` (estados e outcome); `mfa-recovery-codes.ts` (tipos e normalização) | Consumidores e estados preservados; formato do outcome que o consume novo deve devolver. |
| L15 | `frontend/docs/debt-files.json` (pins de `mfa-recovery-supabase.ts`, `verify-operator.service.spec.ts` e motivo de `internal-client.ts`) | Substituta nomeada e atualização de inventário em RF-11; G-02 de `scripts/check-internal.mjs`. |
| L16 | `.spec/prd/control-plane-admin-writes-nest/ADRs/ADR-001-writes-borda/{SPEC,TASKS}.md` | Formato de gates auditados, rastreabilidade 1:1, BDD/TDD/DoD. |
| L17 | Jira `AF-11` (Development Ready) | Estado citado, sem escrita neste batch. |

### 13.2 Premissas abertas, afirmações e inferências

- **P-E1 (DECIDE RF-01/RF-13)**: `operators.sub` do control-plane é o mesmo uuid do `auth.users.id` legado na população migrada. Não validada; só importa se Q-01 for desbloqueada para backfill — o cutover padrão (órfãos) não depende dela.
- **P-E2 (pré-condição de cutover, Q-04 do ADR)**: nenhum operador migrado está com `must_change_password` pendente no legado, tornando a extinção do `first-access` segura. Inferência a partir da migração da fatia 1; a conferir em staging antes do cutover — se falso, a extinção volta ao HITL.
- **P-E3 (DECIDE RF-02)**: `markMfaVerified` mais rotate produz sessão indistinguível do verify TOTP. Desenho proposto, não fato.
- **P-E4 (DECIDE RF-13/Q-01)**: códigos legados não consumidos podem ser declarados órfãos sem bloquear o regenerate dos operadores. Decisão sobre backfill é de humano mais ops.
- **P-E5 (DECIDE RF-03)**: comparação acumulativa sem early-exit sobre os 10 hashes preserva a propriedade do XOR legado. Inferência de desenho; spike e revisão de segurança decidem.
- **Adendo F-01 / DV-F01 (2026-12-15, decisão do orquestrador)**: medição HTTP real do spike S-E1 provou inactive ⇒ **403 `denied` via guard** (`session-store.ts:53-55` nega antes do use case; `operator-gate.ts:131` mapeia 403 para `denied`), contra o 401 congelado em §5.3/RF-10 a partir da leitura do use case isolado. Registrado como adendo datado no cabeçalho desta SPEC, sem reescrever a decisão D-04: aceitar divergência de status sem rótulo novo continua valendo — agora com o valor medido (403, idêntico ao legado). Use-case isolado sem guard segue 401 `unauthenticated`, superfície distinta declarada. **Nenhuma asserção de segurança muda** (fail-closed intacto, 0 escrita nas negações) e **nenhum código muda** por este adendo.
- **PRE-02 (refutada em parte pelo RESEARCH)**: verify absorvível **sem perder desfecho** é falso — perde `first-access`; inactive, antes lido como 401 do use case, é 403 `denied` via guard no caminho HTTP real (Adendo F-01); esta SPEC congela a absorção com os desvios declarados em §5.3, não paridade literal.
- **Divergência PRD × checkout**: o PRD lista `verify-operator.service.ts` como consumidor vivo (`PRD.md:19`) e D-02 como pergunta aberta; o checkout prova o gate já sobre o snapshot e o service só importado pelo spec (RESEARCH §2.3.1). Esta SPEC trata absorção como formalização mais aposentadoria do morto (RF-01/RF-11), registrado aqui, não corrigido por edição alheia.
- **Divergência de redação do PRD**: cabeçalho (`PRD.md:5,10`) e lista de abertas em §16 (`PRD.md:308`) dizem pendente/abertas enquanto §14, brain e o veredito de §16 registram D-02..D-05 decididas e este ADR aberto; vale §14 mais brain mais §16 (ADR §9), reconciliação de redação é task de fechamento (NFR-04).
- **D-06 (BLOQUEADO)**: golden sem baseline; a matriz IT do ciclo (RF-06..RF-09) cobre a comparação contra o comportamento lido, mas nenhuma paridade formal é afirmada. Dono: qa-engineer mais humano.
- **D-07 (ABERTA)**: release e janela; nenhuma data inventada. Dono: humano.
- **E2 (🔴)**: não executado ⇒ nenhuma afirmação de isolamento em produção; prova local rotulada E1 com contas descartáveis; listener/grants de staging para a `015` são decisão de ops fora desta SPEC.
- **Nenhum teste de RF/NFR executado** neste batch; nenhum PASS de requisito é reivindicado. Checks estruturais são medidos no handoff.

### 13.3 Diagnóstico `ADR-01` / fontes do RESEARCH

- **Estado**: `ADR-01` reprova hoje somente por `unit=adr` sem `SPEC.md`/`TASKS.md` neste diretório (medido no batch do ADR: 37/37, PRD-01 PASS, ADR-02 PASS). O mínimo de fontes do RESEARCH já está atendido pela §13 daquele artefato (2 URLs oficiais: hook do Supabase consultada em 2026-11-21 e NestJS Modules em 2026-12-06) — nenhuma edição no RESEARCH é necessária nem feita aqui.
- **Resíduo**: com esta SPEC mais `TASKS.md`, `runPrdChecks` deve retornar `ok=true` (PRD-01/ADR-01/ADR-02 PASS), condição cobrada em NFR-04/RF-12 do fechamento.

---

## 14. Handoff

Objetivo: SPEC/TASKS do ADR-001 do ciclo `control-plane-edge-auth-nest` (AF-11). Decisões rastreadas: D-02 verify absorvido no `/auth/session` sem endpoint novo (mapa de vereditos em §5.3) e recovery-codes sob `auth/mfa/recovery-codes/*` com envelope v1; D-03 consume Nest aal1 sob `@AllowMfaPending` com promoção na família mais rotate na mesma TX e hook extinto no caminho novo; D-04 equivalência declarada com `first-access` extinto, inactive aceito como 403 `denied` via guard (Adendo F-01; 401 só no use-case isolado) e atalho `service_role` não portado; D-05 tabelas novas `control_plane` na migration `015` (espelho da `0082` sem grants de aal, RLS/GUC padrão `012`, audit append-only por grant), sha256, comparação sem early-exit, lockout e auditoria em reserva B transacional, códigos legados órfãos por padrão com backfill bloqueado em RF-13/Q-01. Estrutura: RF-01..RF-03 spikes S-E1/S-E2/S-E3 binários primeiro; RF-04 contrato; RF-05 migration mais esqueleto; RF-06..RF-09 generate/status/regenerate/consume com PG real; RF-10 matriz 2 donos mais vereditos do snapshot; RF-11 frontend com aposentadoria do service morto nomeada e recovery via HTTP v1; RF-12 smoke; RF-13 backfill bloqueada; NFR-01..NFR-04 fronteira/segurança/E2/gates. Origem: `PRD.md:110-122,254-257,303-309`, `RESEARCH.md` (§2.3 divergências, §3 inventário, §4 pareceres, §5 prova, §9 spikes), `ADR.md`, brain e Jira `AF-11`. Divergências em §13.2. Paramos em `SPEC.md` mais `TASKS.md`; sem código, branch, commit, PR, Jira ou aprovação automática. Próximos: HITL de implementação; engineer executa RF-01..RF-03 e as conferências P-E1/P-E2; backend e frontend implementam com TDD; humano mais ops decidem Q-01 antes do cutover; QA resolve fixture/baseline D-06 e executa o smoke; `ADR.md` segue `proposed` até aprovação técnica humana.
