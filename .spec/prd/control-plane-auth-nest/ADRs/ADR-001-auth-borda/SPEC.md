# SPEC-001 — Auth do operador no control-plane: fronteira modular Java-ready, credenciais próprias, sessão/MFA em DB e contrato v1 aditivo

> **Unidade**: 1 ADR = 1 diretório = 1 branch planejada = 1 PR futura = 1 revisão humana. Nenhuma branch real, commit, PR, merge ou promoção de portão foi criado.
> **Fonte da decisão**: `ADR.md` — cabeçalho e metadados; §1 contexto; §2 drivers; §3 opções; §4 decisão com 6 facetas; §5 consequências; §6 prós/contras; §7 confirmação; §8 implicações e `Interface congelada`; §9 rastreabilidade; §10 desvios; §11 perguntas; §12 fontes; §13 segurança/DDL; §14 rollback; §15 handoff. Esta SPEC especifica **aquela** decisão e não reabre produto, não aprova o ADR e não decide HITL em aberto.
> **Escopo de escrita desta revisão**: exclusivamente `SPEC.md` e `TASKS.md` neste diretório. `ADR.md` permanece `proposed` e intocado; a linha de `ADR-INDEX.md` permanece `in-progress`/`unit: adr`. Sem código, migration escrita, config, `workflow-state.json`, Jira, branch, commit ou PR.
> **Estado**: pt_BR · 2026-12-06 · `status: in-progress` · HITL de implementação é pré-condição de `S1→S2`. PRD §16 aprovado em 2026-12-06 não implica aprovação técnica do ADR. **Nenhum comando de RF/NFR foi executado neste batch**; nenhum PASS de requisito é reivindicado. Só os checks estruturais são medidos, relatados no handoff.
> **Rastreio do ciclo**: PRD aprovado em §16 por HITL humano em 2026-12-06 (`PRD.md:328-334`); D-01..D-06 decididas em 2026-12-06 (`PRD.md:279-284`); RF-01..RF-12 e NFR-01..NFR-04 em `PRD.md:123-140`; comandos de aceite em `PRD.md:191-201`; PRE-01..PRE-12 em `PRD.md:102-115`; M1..M12 em `PRD.md:85-98`; checklist de fechamento em `PRD.md:249-257`; RESEARCH entregue em `.spec/prd/control-plane-auth-nest/RESEARCH.md` (parecer técnico anexo do engineer; contagem registrada em §13.2); ADR em `.spec/prd/control-plane-auth-nest/ADRs/ADR-001-auth-borda/ADR.md`; Jira `AF-8` em Development Ready.
> **Brain**: `brain_search` executado com o pedido literal antes da leitura, com variações de domínio e contraponto global. Notas lidas integralmente: `regras/projetos/atlas-financeiro/control-plane-auth-ciclo`, `regras/projetos/atlas-financeiro/control-plane-auth-decisoes-tecnicas`, `arquitetura/projetos/atlas-financeiro/control-plane-arquitetura-java-ready`. Nenhum achado do brain é fonte de estado de arquivo: fatos abaixo têm `arquivo:linha`.
>
> | Decisão da SPEC | Fonte no brain (camada/escopo/caminho) |
> |---|---|
> | D-02..D-06 aprovadas em 2026-12-06 e divergências conhecidas | `regras/projetos/atlas-financeiro/control-plane-auth-decisoes-tecnicas` |
> | Escopo da fatia 1, aceite e itens fora | `regras/projetos/atlas-financeiro/control-plane-auth-ciclo` |
> | Fronteira domain/application/adapters, public/, ports, v1 como ACL e mapa Java | `arquitetura/projetos/atlas-financeiro/control-plane-arquitetura-java-ready` |
>
> **Divergências do RESEARCH incorporadas, não corrigidas por edição alheia**: (1) papel `superadmin` (`session-store.ts:13`) vs `super_admin` (`0051_operator_gate.sql:114-122`; `verify-operator/index.ts:14`) — resolvido em RF-07; (2) claim `aal` (frontend, `internal-client.ts:145-158`) vs `mfa` (backend, `token-verifier.ts:79-87`) — resolvido em RF-01/Q-01 com `mfa` como autoridade e `aal` derivado; (3) `checkResponse` do cliente (`v1/index.ts:57-61`) vs resposta do control-plane (`authz.spec.ts:64-71`) — resolvido por schema novo em RF-01; (4) recuperação em `internal-client.ts:400-442,430` — fronteira em RF-11, com pergunta aberta sobre o mecanismo de sessão Supabase; (5) hasher/refresh/throttle/logger só em `apps/cliente/src/auth/**` — resolvido em RF-09/Q-02; (6) `control_plane` referenciado sem DDL (`database.providers.ts:21-22`; `database.tokens.ts:6`) — resolvido em RF-02; (7) D-07 golden/smoke **BLOQUEADO** sem baseline; (8) E2 aberto — **0 afirmação de isolamento em produção**.
> **Fontes externas versionadas (herdadas do ADR/RESEARCH, não reconsultadas nesta SPEC)**: RFC 6238, TOTP, https://www.rfc-editor.org/rfc/rfc6238, consulta 2026-12-06 (janela máxima de ±1 passo); OWASP ASVS 5.0.0, https://owasp.org/www-project-application-security-verification-standard/, consulta 2026-12-06 (rate limiting, resposta uniforme, tokens revogáveis, segredo de segundo fator protegido); NestJS modules, https://docs.nestjs.com/modules, consulta 2026-12-06; Spring Modulith, https://spring.io/projects/spring-modulith, consulta 2026-12-06 (destino Java 2.2.0 declarado no PICCO); Strangler Fig, https://martinfowler.com/bliki/StranglerFigApplication.html, consulta 2026-12-06. Nenhuma biblioteca, API ou padrão **novo** é recomendado; o mecanismo de bcrypt transitório usa o que existir no ambiente e é detalhado em task, sem dependência inventada.

---

## 1. Architecture Decision Records (ADRs)

| ADR | Decisão (fonte) | Porquê / consequência registrada |
|---|---|---|
| ADR-001 (este) | Uma decisão de fronteira com seis facetas: módulo `operator-auth` em `domain/` puro → `application/` → `adapters/` com `public/` por exports; D-02 credenciais exportadas com bcrypt transitório e re-hash scrypt; D-03 MFA híbrido AES-256-GCM com `key_id` e janela ±1 com replay guard; D-04 sessão/refresh/família/revogações em DB com guard assíncrono, access em memória e recuperação isolada; D-05 mapa `kid→PEM`; D-06 contrato v1 aditivo (`ADR.md` §4, §8) | Remove as 11 chamadas Supabase do caminho do operador sem transportar dono, sem editar schemas v1 existentes, sem apagar legado antes de 0 referências e mantendo o domínio substituível por Java; alternativas do ADR §3 descartadas com motivo. |
| RESEARCH + parecer do engineer (insumo, 2026-12-06) | Recomendações **não decisórias** para D-02..D-06, D-07 **BLOQUEADO**, riscos R-HASH..R-DUALDB, premissas PRE-01..PRE-12 e P-R1..P-R6, spikes S1..S5 não executados (`RESEARCH.md` §0, §4, §5, §6, §7, §8) | Parecer não aprova. Divergências voltam ao dono do ADR; nenhuma é corrigida por edição aqui. |
| Padrão interno do app `cliente` (congelado 2026-11-24) | `AuthGuard` → `Principal.sub` → `withClienteAppRole` → `set_config` por transação; scrypt `2^17/8/1`; refresh opaco hash-only com rotação/revogação de família; access só em memória; v1 `strictObject` aditivo (`public-auth.controller.ts`; `auth.controller.ts`; `password-hasher.ts:1-95`; `refresh-service.ts:28-198`; `001_cliente_auth.sql:18-119`) | Forma reaproveitada no control-plane; nenhum mecanismo é reescrito. O schema do control-plane é `control_plane`, não `cliente`. |
| Decisões humanas D-02..D-06 (2026-12-06) | Export + re-hash scrypt; MFA híbrido/cifrado; store/refresh em DB, guard assíncrono, access em memória, recuperação isolada, papel único; mapa `kid`; contrato aditivo (`PRD.md:280-284`; brain `control-plane-auth-decisoes-tecnicas`) | Não redecididas. D-07 (golden/smoke) e D-08 (release) seguem com dono humano. |

**Regras derivadas do ADR que limitam esta SPEC**: (a) nenhuma identidade vem do payload; dono só de `Principal.sub` (`ADR.md` §8); (b) `strictObject` rejeita campo extra nomeando-o (`v1/index.ts:20-24`); (c) `mfa` booleano é a autoridade de MFA no backend e `aal` é derivado, nunca campo de entrada; (d) o papel canônico é `super_admin`; (e) access em memória, refresh opaco hash-only com família revogável; (f) segredo TOTP cifrado com AES-256-GCM e `key_id`; (g) chaves ES256 em mapa `kid→PEM` com `kid` no header e sobreposição ≥ 900 s + margem; (h) recuperação permanece no Supabase nesta fatia, não promove aal2 do Supabase a sessão do control-plane e exige re-login; (i) domínio sem Nest/Drizzle/SQL/Supabase e módulo só expõe `public/`; (j) golden D-07 BLOQUEADO e E2 aberto proíbem 0 divergência e isolamento em produção; (k) rollback aditivo preserva a substituta.

---

## 2. Domain Context, Tenant Strategy & Provisioning

- **Bounded context**: autenticação e sessão do **operador interno** no app `control-plane` Nest, consumida pelas telas `/internal/login`, `/internal/mfa` e shell interno. Fora: RPCs admin (`INTERNAL_READ_RPCS`/`INTERNAL_WRITE_RPCS`), Edge Functions `verify-operator`/`mfa-recovery-codes`/`admin-invite-user`, tenant/quota/billing/PSP, dados financeiros e `frontend/src/internal/**` fora do cutover de sessão/MFA.
- **System type**: API Nest do control-plane (contrato v1, `AuthGuard`+`RolesGuard`) + SPA React/Vite que troca o provedor de sessão do operador do Supabase Auth por um cliente HTTP do control-plane, preservando a fachada de `internal-client.ts` (`internal-client.ts:139-351`; `session.ts:252-273` como padrão).
- **Provisionamento de identidade**: operadores existentes vêm de `auth.users`/`internal_operators` (`0041_internal_operators.sql:53-58`). A migração de credencial é D-02 (RF-03): export em staging, `sub = auth.users.id` preservado, bcrypt transitório e re-hash scrypt no 1º login; recriação via convite/reset é contingência declarada, não rota nova nesta fatia. Nenhum DSN, chave ou número de operadores é inventado.
- **Persistência**: `control_plane` no `CONTROL_PLANE_DATABASE_URL` (`database.providers.ts:14-36`; `database.tokens.ts:3-10`). A `012_control_plane_auth.sql` é aditiva e idempotente; o runner de desenvolvimento hoje aplica `backend/migrations/*` só em `CLIENTE_DATABASE_URL` (`scripts/migrate-dev.sh`), então a fiação do runner/guard do control-plane é dependência explícita de RF-02.
- **Tenancy**: o operador do control-plane não tem tenant; nenhum `tenant_id` entra em tabela, contrato, filtro ou payload. Isolamento é por dono do token e `sub` no GUC `app.control_plane_sub`.
- **Ciclo de vida**: `S0 decisão` concluída (`ADR.md` §4) → `S1 testes` (contrato, DDL, login/rehash, sessão/refresh, MFA, `kid`, fronteira, frontend e smoke falhando no estado atual) → `S2 fiação` (módulo, migration, contrato, adapters, cliente HTTP) → `S3 validado` (RF/NFR com saídas; smoke na tela) → `rollback` (rotas desativadas, fiação anterior restaurada, substituta preservada). `S1→S2` bloqueada por HITL de implementação/branch; `ADR.md` segue `proposed`.
- **Estado vazio**: tabelas novas sem backfill; lista de fatores vazia é estado normal; nenhum operador, segredo, hash ou token é fabricado nesta SPEC.

---

## 3. Identity & Access Management (IAM)

- **Emissor/protocolo**: o control-plane passa a assinar access JWT **ES256** com `kid` no header, `iss`/`aud` de `CONTROL_PLANE_JWT_ISSUER`/`CONTROL_PLANE_JWT_AUDIENCE` e `context: control-plane` (`jwt-config.ts:4-16`; `token-verifier.ts:23-43`). Refresh é opaco, não-JWT, emitido e rotacionado por RF-04.
- **Autorização no destino**: `AuthGuard` valida o Bearer e expõe `Principal`; `RolesGuard` decide rota. Dono é exclusivamente `Principal.sub`, validado antes de qualquer query. Nenhum `user_id`, `sub`, `tenant_id`, `role`, `mfa` ou `aal` é aceito do cliente como autoridade; `strictObject` devolve 400 nomeando o campo (`v1/index.ts:20-24`). `@HasPermission` não existe neste stack; o equivalente é `AuthGuard` + `RolesGuard` + estado de sessão em DB.
- **Sessão**: access de 900 s (precedente local `backend/apps/cliente/src/auth/token-verifier.ts:31`) em memória no frontend; refresh opaco em memória também (D-04: sem persistência; F5 = novo login); 1 refresh em 401; `credentials: 'omit'`; nenhum access em storage/cookie.
- **MFA**: TOTP RFC 6238; `mfa` booleano no `Principal` é a autoridade; `aal` derivado (`aal2` se `mfa`, senão `aal1`) compõe apenas a chave de cache `userId:aalKey` do gate (`operator-gate.ts:120-127`). Papel `super_admin` exige MFA (`MFA_REQUIRED_ROLES = ['super_admin']`).

| Superfície | Recurso | Permissões observáveis | Escopo | Evidência executável |
|---|---|---|---|---|
| Operador com credencial válida | `POST /auth/login` | 200 v1 com access+refresh; 0 dono no payload | control-plane | RF-03 |
| Portador de refresh ativo | `POST /auth/refresh` | 200 v1 com par rotacionado; reuso revoga família | control-plane | RF-04 |
| Operador autenticado | `GET /auth/session`, `GET /auth/check` | 200 com id/role/mfa/aal; sem PII | control-plane | RF-01, RF-07 |
| Operador autenticado | `POST /auth/logout` | 200 v1; família e jti revogados | control-plane | RF-04 |
| Operador sem fator verificado | `POST /auth/mfa/enroll`, `POST /auth/mfa/challenge` | 200 com segredo só no enroll; challenge id | control-plane | RF-05 |
| Operador com challenge ativo | `POST /auth/mfa/verify` | 200 somente com código válido e não reusado | control-plane | RF-05 |
| Sem token válido / 401 persistente | qualquer rota guardada | 401 do `AuthGuard`; frontend limpa a sessão após 1 refresh | borda + frontend | RF-10, NFR-01 |

**Invariante IAM**: 401 ≠ 403; erro de dono é fechado e sem eco; prova local é E1 e **E2 permanece aberto** — esta SPEC não afirma isolamento em produção.

---

## 4. Security, Key Management & Disaster Recovery

- **Chaves JWT**: mapa `kid→PEM` em env, `kid` ativo para assinar, header `kid` para verificar; sobreposição ≥ 900 s + margem antes de remover a chave antiga. Nomes finais e valores são de ops; nenhum PEM, segredo ou `kid` concreto é escrito no repo. `CONTROL_PLANE_JWT_SECRET` atual (`jwt-config.ts:12`) é citado só como nome legado; a forma final do mapa é D-05.
- **Segredo MFA**: cifrado na aplicação com AES-256-GCM, nonce único por registro, `key_id` por linha para rotação; chave em env de ops. Nunca em log, erro ou resposta fora do enroll. Parâmetros do fator (algoritmo, dígitos, período) persistidos para aceitar o autenticador existente.
- **Senha**: scrypt existente `N=2^17, r=8, p=1`, salt de 16 bytes, `maxmem` 256 MiB e `timingSafeEqual` (`password-hasher.ts:1-95`); bcrypt só na janela transitória de D-02, atrás de um adapter isolado, sem reimplementação manual e sem segundo hasher scrypt. Hash nunca em log/erro; resposta e tempo uniformes no login, com throttle reusando o padrão de `login-throttle.ts` sem número novo de decisão.
- **Refresh**: opaco por CSPRNG, só hash SHA-256 em DB, rotação atômica, revogação de família em reuso/logout, `jti` revogável. Nenhum token em claro em DB, log ou resposta de erro.
- **Erros e log**: envelope `authFlowErrorEnvelope` (`version`, `error`, `field?`) reutilizado; payload de log fechado, sem token, hash, segredo, senha, `sub` ou e-mail (`security-logger.ts:4-61` como precedente).
- **Superfície proibida**: `supabase.auth` nos caminhos migrados de login/refresh/logout/sessão/MFA TOTP; `user_id`/`sub`/`tenant_id`/`role`/`mfa`/`aal` como campo de request; access em storage/cookie; edição de `001..011` ou de migrations Supabase; `DROP`/`DELETE`/backfill; afirmação de isolamento em produção antes de E2; chave/PEM/DSN/segredo literal; alteração de parâmetros scrypt.
- **RLS/C2 — níveis explícitos**: mecanismo de `cliente` é 🟢 em E1 (`001_cliente_auth.sql:47-87`); a tabela nova do control-plane segue o mesmo padrão com `app.control_plane_sub` e RLS `FORCE`, e sua negação cross-user é 🟠 prova local; isolamento em produção é 🔴 até E2 (`ENABLE`+`FORCE` são necessários e insuficientes para superuser/`BYPASSRLS`).
- **Disaster Recovery / rollback**: aditivo — desativar as rotas novas e restaurar a fiação Supabase anterior **sem apagar** módulo, contrato, cliente HTTP, migration ou dado; 0 `DROP`/`DELETE`/corte. Sinais de aborto de `PRD.md:35`: 401 persistente após 1 refresh; MFA aceito sem segundo fator ou fator de outro operador; access em storage/cookie; refresh reusado sem revogar família; segredo TOTP em log/erro; TOTP incompatível com o autenticador; `supabase.auth` remanescente no caminho migrado; console sujo ou quebra em 375/1280 ⇒ abortar o cutover e manter a fiação anterior.

---

## 5. Data Model & Concurrency

### 5.1 ERD (contrato congelado; nenhuma migration é escrita nesta revisão)

```mermaid
erDiagram
    CONTROL_PLANE_DB {
        schema control_plane
        role control_plane_app_role
        guc app.control_plane_sub
    }
    OPERATORS {
        uuid sub PK "= auth.users.id"
        text email UK
        text password_hash "scrypt ou bcrypt$ transitório"
        text role "super_admin"
        boolean active
        timestamptz created_at
        timestamptz updated_at
    }
    REFRESH_FAMILIES {
        uuid family_id PK
        uuid sub FK
        text estado "ativo | revogado"
        text motivo
        timestamptz criado_em
        timestamptz revogado_em
    }
    REFRESH_TOKENS {
        text token_hash PK "SHA-256"
        uuid family_id FK
        uuid sub
        uuid jti UK
        text estado "ativo | usado | revogado"
        timestamptz expira_em
        timestamptz criado_em
        timestamptz usado_em
    }
    REVOCATIONS {
        text jti PK
        uuid sub
        text motivo
        timestamptz criado_em
    }
    MFA_SECRETS {
        uuid sub FK
        uuid factor_id
        bytea secret_ciphertext
        bytea iv
        bytea tag
        text key_id
        text algorithm
        int digits
        int period
        timestamptz verified_at
        bigint last_used_step
    }
    MFA_CHALLENGES {
        uuid id PK
        uuid sub
        uuid factor_id
        timestamptz expira_em
        timestamptz consumido_em
    }
    SUPABASE_LEGACY {
        auth.users "fonte D-02"
        auth.mfa_factors "fonte D-03"
        mfa_recovery_consume "recuperação isolada"
    }
    OPERATORS ||--o{ REFRESH_FAMILIES : "dono"
    REFRESH_FAMILIES ||--o{ REFRESH_TOKENS : "rotaciona"
    OPERATORS ||--o{ REVOCATIONS : "revoga jti"
    OPERATORS ||--o{ MFA_SECRETS : "fator TOTP"
    MFA_SECRETS ||--o{ MFA_CHALLENGES : "challenge"
    SUPABASE_LEGACY ||--o| OPERATORS : "export staging D-02/D-03"
```

> `control_plane.operators` não existe hoje; o provider e os tokens referenciam o schema/papel sem DDL (`database.providers.ts:21-22`; `database.tokens.ts:6`). `auth.users` e `auth.mfa_factors` são fontes congeladas de leitura em staging, nunca editadas.

### 5.2 DDL aditiva `012_control_plane_auth.sql` — conteúdo exigido

| Alvo | DDL exigida | Fonte / motivo |
|---|---|---|
| Schema/papel | `CREATE SCHEMA IF NOT EXISTS control_plane`; `CREATE ROLE control_plane_app_role NOLOGIN` se ausente; `REVOKE ALL ON SCHEMA control_plane FROM PUBLIC`; `GRANT USAGE` ao papel | Nomes já referenciados (`database.providers.ts:21-22`; `database.tokens.ts:6`); espelha `001_cliente_auth.sql:7-16`. |
| `control_plane.operators` | `sub uuid PRIMARY KEY`, `email text NOT NULL UNIQUE`, `password_hash text NOT NULL`, `role text NOT NULL`, `active boolean NOT NULL DEFAULT true`, `created_at`/`updated_at timestamptz NOT NULL DEFAULT now()`; índice `(email)` | Identidade D-02; `sub = auth.users.id` preservado (`0041:53-58`); sem senha/hash em claro. |
| `control_plane.operator_refresh_families` | `family_id uuid PRIMARY KEY DEFAULT gen_random_uuid()`, `sub uuid NOT NULL REFERENCES control_plane.operators(sub) ON DELETE CASCADE`, `estado text NOT NULL CHECK (estado IN ('ativo','revogado'))`, `motivo text NULL`, `criado_em`, `revogado_em timestamptz NULL` | Porta o padrão de família de `refresh-service.ts`; estado sobrevive a restart (D-04). |
| `control_plane.operator_refresh_tokens` | `token_hash text PRIMARY KEY` (SHA-256), `family_id uuid NOT NULL REFERENCES ... ON DELETE CASCADE`, `sub uuid NOT NULL`, `jti uuid NOT NULL UNIQUE`, `estado text NOT NULL CHECK (estado IN ('ativo','usado','revogado'))`, `expira_em timestamptz NOT NULL`, `criado_em`, `usado_em timestamptz NULL`; índice `(family_id, estado)` | Rotação atômica, reuso detecção e hash-only (`refresh-service.ts:62-141`). |
| `control_plane.operator_revocations` | `jti text PRIMARY KEY`, `sub uuid NOT NULL`, `motivo text NOT NULL`, `criado_em timestamptz NOT NULL DEFAULT now()` | Revogação de access no logout (`database-session-store.ts`/`revogacoes`). |
| `control_plane.operator_mfa_secrets` | `sub uuid NOT NULL REFERENCES operators(sub) ON DELETE CASCADE`, `factor_id uuid NOT NULL`, `secret_ciphertext bytea NOT NULL`, `iv bytea NOT NULL`, `tag bytea NOT NULL`, `key_id text NOT NULL`, `algorithm text NOT NULL`, `digits integer NOT NULL`, `period integer NOT NULL`, `verified_at timestamptz NULL`, `last_used_step bigint NULL`, `criado_em timestamptz NOT NULL DEFAULT now()`; PK `(sub, factor_id)`; índice único parcial de 1 fator verificado por `sub` | D-03; replay guard; parâmetros do autenticador; segredo nunca em claro. |
| `control_plane.operator_mfa_challenges` | `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`, `sub uuid NOT NULL`, `factor_id uuid NOT NULL`, `expira_em timestamptz NOT NULL`, `consumido_em timestamptz NULL`; índice `(sub, factor_id, expira_em)` | Challenge de uso único, TTL curto configurável; nenhum número de TTL fixado aqui. |
| `operator_password_intents` | **N/A — com motivo**: nenhum fluxo de reset/troca de senha é migrado nesta fatia; a recuperação permanece no Supabase (RF-11) e a única mutação de senha é o re-hash transparente no login (RF-03). Se um fluxo de troca/reset entrar depois, exige ADR/tabela próprios | `PRD.md:149-150`; `ADR.md` §8. |
| RLS/grants | `ENABLE`+`FORCE ROW LEVEL SECURITY` em todas as tabelas; policy `TO control_plane_app_role` com `sub = NULLIF(current_setting('app.control_plane_sub', true), '')::uuid`; `GRANT SELECT, INSERT, UPDATE, DELETE` ao papel; funções `SECURITY DEFINER` estreitas `sub_por_email(text)` e `sub_por_hash_refresh(text)` com `search_path` fixo, `REVOKE ALL` e `GRANT EXECUTE` só ao papel | Padrão de `001_cliente_auth.sql:47-117`; `RESEARCH.md` §3.3; prova local E1, 0 config de produção. |
| `001..011` e Supabase | byte-a-byte; 0 `ALTER`/`DROP`/backfill/`DELETE FROM`/`TRUNCATE`; nenhuma migration Supabase editada | D-04/D-02; migrations fechadas (`PRD.md:151`). |
| Runner/guard | `012` aplicada **somente** em `CONTROL_PLANE_DATABASE_URL`; `scripts/migrate-dev.sh` deixa de aplicá-la em `CLIENTE_DATABASE_URL`; suporte de teste do control-plane aplica a `012` antes de IT; guard do cliente intocado | Hoje `scripts/migrate-dev.sh` itera `backend/migrations/*` no URL do cliente; sem ajuste, a `012` cairia no banco errado. |

### 5.3 Interface congelada — contrato v1 aditivo

Toda rota exige `AuthGuard` onde aplicável; nenhum schema existente é editado; mudança incompatível vai para v2 (`v1/index.ts:3-7`). Acréscimos apendados ao final de `backend/libs/shared-contracts/src/v1/index.ts` e reexportados por `frontend/src/contract/v1.ts:192`.

| Operação | Rota planejada | Request (`strictObject`) | Sucesso | Erros nomeados |
|---|---|---|---|---|
| Login do operador | `POST /auth/login` | `operatorLoginRequest` (email, senha `min(1)`); 0 dono/role/mfa/aal | 200 reusa `loginResponse` (access, refresh, expiresIn) | 400 campo; 401 uniforme; 429 |
| Refresh | `POST /auth/refresh` | reusa `refreshRequest` | 200 reusa `refreshResponse` | 400; 401 família/reuso |
| Logout | `POST /auth/logout` | reusa `logoutRequest` | 200 reusa `logoutResponse` | 401 |
| Sessão do operador | `GET /auth/session` | sem corpo | 200 `operatorSessionEnvelope` com `id`, `role`, `mfa`, `aal`; sem e-mail/nome | 401 |
| Check do control-plane | `GET /auth/check` | sem corpo | 200 `controlPlaneCheckResponse` com `authorized`, `context: control-plane`, `role` | 401/403 |
| Listar fatores | `GET /auth/mfa/factors` | sem corpo | 200 `operatorMfaFactorsEnvelope` (id, status, friendlyName) | 401 |
| Enroll | `POST /auth/mfa/enroll` | sem corpo ou nome fixo preservado | 200 `operatorMfaEnrollEnvelope` (factorId, secret, uri) | 401; 409 conflito de nome |
| Challenge | `POST /auth/mfa/challenge` | `operatorMfaChallengeRequest` (factorId) | 200 `operatorMfaChallengeEnvelope` (challengeId) | 400; 401; 409 sem fator verificado |
| Verify | `POST /auth/mfa/verify` | `operatorMfaVerifyRequest` (factorId, challengeId, code de 6 dígitos) | 200 `operatorMfaVerifyEnvelope` (verified true, aal `aal2`) | 400; 401 código inválido; 409 replay |
| Unenroll de fator não verificado | `POST /auth/mfa/unenroll` | `operatorMfaUnenrollRequest` (factorId) | 200 reusa `authFlowAckEnvelope` | 401; 409 fator verificado |

**Campos proibidos em todo request** (`strictObject` devolve 400 nomeando o campo, nada persistido): `user_id`, `userId`, `sub`, `tenant_id`, `role`, `mfa`, `aal`, `accessToken`, `refreshToken` fora das rotas de refresh/logout, `secret`, `code` fora de verify. Nenhum envelope devolve token, segredo, e-mail, `sub` em erro ou detalhe de banco. Erro reusa `authFlowErrorEnvelope` (`v1/index.ts:853-857`).

### 5.4 Q-01 resolvida — `mfa` é autoridade, `aal` é derivado

- **Fonte**: `Principal.mfa: boolean` é o campo canônico do backend (`backend/apps/control-plane/src/auth/token-verifier.ts`); o frontend lê `aal` do payload para a chave de cache (`internal-client.ts:145-158`; `operator-gate.ts:120-127`), e o comentário do gate declara que `aalKey` nunca é autorização.
- **Decisão**: o access token do control-plane carrega `mfa` (booleano) **e** `aal` derivado na emissão (`aal2` se `mfa`, senão `aal1`); `GET /auth/session` expõe `mfa` e o `aal` derivado. Nenhum dos dois é aceito como entrada do cliente; `RolesGuard`/`assertSession` decidem por `mfa` + estado de sessão em DB. `readAalFromAccessToken` continua funcionando sem alteração de contrato.
- **Critério**: teste do contrato recusa `aal`/`mfa` no request; teste de emissão prova `mfa=true ⇒ aal=aal2` e `mfa=false ⇒ aal=aal1`; gate com MFA pendente não monta shell; após verify, `aal2` e shell liberado.
- **Alternativa registrada se a fonte contradizer**: emitir só `mfa` e alterar o frontend para ler `mfa` (`operator-gate.ts:120-127` e `internal-client.ts:145-158`) — não escolhida porque toca a semântica do gate e amplia o cutover; só será adotada com fonte que invalide a derivação.

### 5.5 Q-02 resolvida — `backend/libs/security` compartilhada, sem duplicar hasher nem lógica de refresh

- **Fonte da restrição**: `backend/scripts/check-boundaries.mjs` é o gate autoritativo e trata `libs/**` como contexto `shared`; importar de `apps/cliente` para `apps/control-plane` é violação `cross-context` medida. Duplicar o formato `scrypt$ln=17,r=8,p=1$...` ou a decisão de rotação/reuso também é proibido pelo ADR.
- **Decisão**: criar `backend/libs/security/src/` com (1) o hasher de senha **movido** de `apps/cliente/src/auth/password-hasher.ts` (mesmo formato, mesmos parâmetros, mesmos testes), e (2) as primitivas puras de refresh: geração do opaco por CSPRNG, hash SHA-256 e decisão pura de transição (`invalid | expired | reuse | family-revoked | rotate`). `apps/cliente` passa a importar da lib (o arquivo antigo vira re-export para impacto mínimo); `apps/control-plane` importa a mesma lib. A persistência/SQL de refresh continua em cada app, porque as tabelas e roles são diferentes.
- **Impacto mínimo declarado no app `cliente`**: `apps/cliente/src/auth/password-hasher.ts` (re-export), `refresh-service.ts` (importa primitivas e decisão), `backend/tsconfig.json` (path `@security/*`) e testes existentes (`password-hash.spec.ts`, `auth-session-invariants.spec.ts`, `auth-refresh-family.spec.ts`) permanecem verdes sem mudança de comportamento. Nenhuma tabela, TTL, parâmetro scrypt ou contrato do cliente muda.
- **Alternativas rejeitadas**: importar de `apps/cliente` (viola `check-boundaries.mjs`); duplicar hasher (dois formatos divergem); mover o `RefreshService` inteiro para lib (arrasta schema/role do cliente para uma lib compartilhada e viola a fronteira de ports).

### 5.6 Concorrência e consistência

| Alvo | Estratégia | Fonte |
|---|---|---|
| Rotação de refresh | `UPDATE ... WHERE token_hash=$1 AND estado='ativo' RETURNING family_id` + INSERT do novo par na mesma transação; rowcount ≠ 1 ⇒ revogar família | `refresh-service.ts:88-141` |
| Reuso de refresh | token `usado` ⇒ revogar família inteira e responder 401 `refresh-reuse`; `revogado` ⇒ `family-revoked` | `refresh-service.ts:62-141` |
| Logout | revoga família do refresh apresentado + grava `jti` em `operator_revocations`; idempotente | `refresh-service.ts:143-167`; RF-03 |
| Re-hash de senha | verificação bcrypt transitória + `UPDATE password_hash` scrypt na mesma transação do login bem-sucedido; falha ⇒ sem login | D-02; `password-hasher.ts:70-95` |
| Código TOTP | comparação em tempo constante; `last_used_step` impede o mesmo passo duas vezes; challenge consumido atomicamente | RFC 6238, 2026-12-06; D-03 |
| Challenge MFA | `UPDATE ... SET consumido_em=now() WHERE id=$1 AND consumido_em IS NULL RETURNING ...`; 0 linha ⇒ replay/409 | `refresh-service.ts:88-95` como padrão |
| Chave JWT | assinatura com `kid` ativo; verificação pelo `kid` do header; `kid` desconhecido ⇒ 401; sobreposição ≥ 900 s + margem | D-05 |
| Operador inativo | login e sessão falham fechado com erro uniforme, sem revelar existência/estado | OWASP 2026-12-06; RF-03 |

---

## 6. Event Model, Integrations & Messaging Isolation

**N/A — com motivo**: o ADR não registra evento de domínio, tópico, fila, outbox, broker, storage, Edge nova ou RPC nova (`ADR.md` §8). A única integração é HTTP síncrono via contrato v1; a recuperação isolada ainda chama a RPC/Edge do Supabase (RF-11), fora do caminho migrado. Nenhum consumidor muda de origem nesta fatia fora dos fluxos nomeados.

---

## 7. Invariants & Property-Based Testing (PBT)

### 7.1 Invariantes de entidade / contrato

| Entidade | Propriedade (invariante) | Verificação executável |
|---|---|---|
| Domínio | `operator-auth/domain/**` importa 0 `@nestjs/*`, 0 drizzle, 0 `pg`, 0 SQL, 0 tipo Supabase | teste estático de fronteira + `rg` |
| Módulo | cada módulo importa de outro só `public/`; `public/` exportado por `exports`; 0 `@Global()` | `check-boundaries.mjs` + teste de exports |
| Contrato v1 | acréscimos `strictObject` com `version: v1`; `checkResponse` existente intacto; campo de dono/`aal`/`mfa`/`role` no request ⇒ 400 nomeando | spec de contrato + `git diff` só adições |
| Sessão | access com `sub`, `role`, `context`, `jti`, `mfa`, `aal` derivado, `kid`; 900 s; 0 PII | spec de emissão/verificação + decode do header/payload |
| Refresh | hash SHA-256 no DB; rotação atômica; reuso revoga família; logout revoga família+jti; restart preserva revogação | specs de rotação/reuso/logout/restart |
| Credencial | `sub` preservado; hash bcrypt só transitório; re-hash scrypt no 1º login; 0 hash em log/erro | spec de login legado→scrypt + varredura de log |
| MFA | segredo AES-256-GCM com `key_id`; janela ±1; replay recusado; 1 fator verificado por operador; challenge de uso único | specs de TOTP (vetores RFC), replay, cifra e unicidade |
| Papel | `super_admin` no token, sessão, `MFA_REQUIRED_ROLES`, gate e testes; 0 `superadmin` novo | varredura literal + spec do gate |
| Segurança | dono de `Principal.sub`; GUC por transação; 0 `auth.uid()` na borda nova; 0 afirmação de isolamento em produção | spec de 2 donos + `rg` + redação do handoff |

### 7.2 Invariantes de workflow

- **TDD**: todo ticket escreve e roda o teste antes da implementação; nenhum teste é removido sem substituta nomeada (`TASKS.md` §4).
- **HITL**: branch, implementação, PR e merge são eventos humanos; esta SPEC não autoriza código nem promoção de portão; `ADR.md` permanece `proposed`.
- **Interface congelada**: mudança de rota, envelope, papel, claim, chave, cifra, TTL ou destino da recuperação exige novo ADR com `superseded-by` ou adendo no índice.
- **Fail-closed**: credencial inválida ⇒ 401 uniforme; operador inativo ⇒ erro uniforme; replay TOTP ⇒ 409; `kid` desconhecido ⇒ 401; família revogada ⇒ 401; ausência de sessão Supabase na recuperação ⇒ erro nomeado, sem promover aal2.
- **Dono e E2**: `Principal.sub` no backend; prova local rotulada E1; nenhuma frase de isolamento em produção antes de E2.
- **Rollback aditivo**: desativar rotas e restaurar a fiação anterior sem deletar substituta, contrato, migration ou dado.
- **Divergências declaradas**: contagem do RESEARCH (409 vs 407), recuperação sem mecanismo de sessão definido, D-07 BLOQUEADO, E2 aberto e claims `aal`/`mfa` não são reescritas por implementação silenciosa.

### 7.3 Restrições de geração (dados de teste)

| Campo | Tipo | Restrição | Objetivo / fonte |
|---|---|---|---|
| `password` | string | `min(1)` no login do operador; scrypt exige 15..64 code points na criação/troca | D-06; `password-hasher.ts:4-5,54-57` |
| `code` TOTP | string | exatamente 6 dígitos numéricos; aceito em `step-1`, `step` ou `step+1`; mesmo passo 1 vez | RFC 6238, 2026-12-06; D-03 |
| `refreshToken` | string | opaco CSPRNG base64url; nunca JWT; DB só hash | `refresh-service.ts:28-34`; D-04 |
| `kid` | string | chave existente no mapa ativo/histórico; desconhecido ⇒ 401 | D-05 |
| `sub` | uuid | UUID de operador existente; inválido/desconhecido ⇒ erro uniforme sem eco | `0041:53-58`; OWASP 2026-12-06 |
| `key_id` MFA | string | chave existente no mapa de cifra; ausente ⇒ falha fechada sem gravar segredo | D-03 |
| Campos proibidos | — | ausentes em request; `strictObject` rejeita e nomeia | `v1/index.ts:20-24` |

---

## 8. Requisitos Funcionais e Não Funcionais (rastreáveis ao ADR/PRD/RESEARCH)

### 8.1 Requisitos Funcionais e Não Funcionais

| ID | Origem (ADR/PRD/RESEARCH) | Requisito | Evidência executável |
|---|---|---|---|
| **RF-01** | `ADR.md` §4, §8; `PRD.md:134,196`; `v1/index.ts:31-61,334-357,853-857`; `token-verifier.ts`; `internal-client.ts:145-158`; `operator-gate.ts:120-127`; RESEARCH §4.5 | Acrescentar ao v1 `controlPlaneCheckResponse`, `operatorLoginRequest` (senha `min(1)`), sessão do operador com id/role/mfa/aal, fatores e MFA enroll/challenge/verify/unenroll, todos `strictObject`, reusando `loginResponse`/`refreshResponse`/`logoutRequest`/`logoutResponse`/`authFlowAckEnvelope`/`authFlowErrorEnvelope`; `checkResponse` existente intacto; Q-01: `mfa` é autoridade e `aal` é derivado na emissão | spec de contrato: campo de dono/`aal`/`mfa`/`role` no request ⇒ 400 nomeando; `git diff` de `index.ts` só adições; teste de emissão `mfa ⇒ aal2` |
| **RF-02** | `ADR.md` §4, §8; `PRD.md:121,151,198`; `database.providers.ts:21-22`; `database.tokens.ts:6`; `001_cliente_auth.sql:7-16,47-117`; RESEARCH §3.3 | Criar `backend/migrations/012_control_plane_auth.sql` aditiva/idempotente com schema/papel, `operators`, `operator_refresh_families`, `operator_refresh_tokens`, `operator_revocations`, `operator_mfa_secrets` com `key_id` e `operator_mfa_challenges`; RLS `FORCE` por `app.control_plane_sub`, grants e funções estreitas `sub_por_email`/`sub_por_hash_refresh`; `operator_password_intents` N/A justificada; `001..011` e Supabase intocados; runner aplica só no DB do control-plane | spec de migration com `to_regclass`, `pg_constraint`, `pg_policies`, 2ª aplicação idempotente, `git diff` vazio em `001..011`; `012` ausente do runner do cliente e presente no do control-plane |
| **RF-03** | `ADR.md` §4, §8; `PRD.md:125-126,131,192`; D-02; `0041:53-58`; `password-hasher.ts:1-95`; `supabase/seed.sql:106,174,240`; RESEARCH §4.1 | Login do operador em `POST /auth/login`: resolver email por função estreita, verificar scrypt; hash legado bcrypt verificado de forma transitória e regravado scrypt no 1º login; `sub = auth.users.id` preservado; operador inativo e credencial inválida com resposta/tempo uniformes e throttle; export em staging sem hash em log; contingência convite/reset declarada | spec de login legado→scrypt→login scrypt; spec de 2 donos/inativo; varredura de log; script de export com contagem sem hash e sem DSN literal |
| **RF-04** | `ADR.md` §4, §8; `PRD.md:126-128,193`; D-04; `refresh-service.ts:28-198`; `database-session-store.ts`; `001_cliente_auth.sql:18-45` | Sessão do operador: access ES256 de 900 s com `jti`, refresh opaco hash-only com família, rotação atômica, reuso revoga família, logout revoga família+jti; `SessionStore`/`AuthGuard` assíncronos e DB-backed; access e refresh só em memória no frontend (F5 = novo login); TTL do refresh configurável sem número inventado | specs de rotação/reuso/logout/restart; `AuthGuard.canActivate` retorna `Promise<boolean>`; varredura 0 storage/cookie de access; teste de TTL lido de config |
| **RF-05** | `ADR.md` §4, §8; `PRD.md:129-130,137,194`; D-03; RFC 6238 2026-12-06; `0040_record_mfa_enrolled.sql:13,23,63`; `internal-client.ts:207-351` | MFA TOTP: listar fatores, enroll com segredo e URI otpauth (nome existente preservado), challenge de uso único, verify com RFC 6238, janela ±1 e replay guard; segredo cifrado AES-256-GCM com `key_id` e nonce único; migração híbrida do segredo quando exportável, senão re-enroll; unenroll só de fator não verificado | vetores RFC 6238 aceitos/recusados; mesmo passo reusado ⇒ 409; teste de cifra/decifra e `key_id`; spec de migração e re-enroll; `unenroll` de verificado ⇒ 409 |
| **RF-06** | `ADR.md` §4, §8; `PRD.md:168,195`; D-05; `jwt-config.ts:4-16`; `token-verifier.ts:23-43,60-66` | ES256 com mapa `kid→PEM` em env e `kid` ativo: assinar com o ativo, verificar pelo `kid` do header, `kid` desconhecido ⇒ 401, sobreposição ≥ 900 s + margem; env schema aditivo; nenhum PEM/segredo no repo | spec de rotação: token K1 verifica após ativar K2 e K2 assina novos; `kid` no header; `kid` desconhecido ⇒ 401; `grep` de PEM literal ⇒ 0 |
| **RF-07** | `ADR.md` §4, §8; `PRD.md:128,130,196`; D-04/D-06; `session-store.ts:13`; `0051_operator_gate.sql:114-122`; `verify-operator/index.ts:14` | Papel único `super_admin` em token, sessão, `MFA_REQUIRED_ROLES`, gate e testes; 0 `superadmin` novo. `GET /auth/session` devolve só id, role, mfa e aal derivado (sem e-mail/nome/sub em erro); gate preserva chave `userId:aalKey` e distingue `mfa-required` de `denied` | `rg "superadmin" backend/apps/control-plane` ⇒ 0 em código novo; spec da sessão sem PII; specs do gate `mfa-required`/`denied`/`operator` |
| **RF-08** | `ADR.md` §4, §8; `PRD.md:137,199`; brain `control-plane-arquitetura-java-ready` D1..D7; `backend/scripts/check-boundaries.mjs` | Estrutura modular do `operator-auth`: `domain/` puro (0 Nest/Drizzle/SQL/pg/Supabase), `application/`, `adapters/`, `public/` via `exports`; port só para dependência externa substituível; nenhum `@Global()`; teste de fronteira automatizado; mapa para Spring Modulith documentado | teste estático do domínio + `check-boundaries.mjs` + spec de exports do módulo; `rg "@nestjs|drizzle|from 'pg'|SQL" domain/` ⇒ 0 |
| **RF-09** | `ADR.md` §4, §8, §11 Q-02; `PRD.md:246,266`; `password-hasher.ts:1-95`; `refresh-service.ts:28-198`; `backend/scripts/check-boundaries.mjs` | Q-02: criar `backend/libs/security` com hasher movido (mesmo formato/parâmetros) e primitivas puras de refresh (geração CSPRNG, hash SHA-256, decisão de transição); `apps/cliente` passa a importar da lib com impacto mínimo declarado e testes verdes; `apps/control-plane` importa a mesma lib; 0 import cross-app e 0 formato duplicado | spec da lib com vetores do formato atual; suíte do cliente verde; `check-boundaries.mjs` verde; `rg "scrypt\\$ln=17" backend/apps/control-plane` ⇒ 0 literal duplicado (usa lib) |
| **RF-10** | `ADR.md` §4, §8; `PRD.md:132-134,197`; `internal-client.ts:139-351`; `operator-runtime.ts`; `operator-gate.ts`; `session.ts:252-273` | Frontend: `internal-http.ts` próprio (tokens em memória, 1 refresh em 401, `credentials: 'omit'`, 0 storage) e `internal-client.ts` preservando os exports `signInInternalOperator`, `signOutInternalOperator`, `readInternalSession`, `getInternalAccessToken`, `subscribeInternalAuthState`, `listInternalMfaFactors`, `enrollInternalTotp`, `challengeInternalMfa`, `verifyInternalMfa` (e helpers de limpeza); 0 `supabase.auth` no caminho migrado; `operator-runtime.ts` consome a sessão do control-plane; páginas sem mudança de contrato | `grep -rn "supabase.auth" internal-client.ts` ⇒ 0 no caminho migrado; spec de exports antes/depois; specs de 1 refresh/limpeza; `check:internal` verde |
| **RF-11** | `ADR.md` §4, §8, §11; `PRD.md:133,149,171`; D-04; `internal-client.ts:353-442`; `mfa-recovery-codes.service.ts`; `frontend/docs/debt-files.json:22`; `scripts/check-internal.mjs:13` | Fronteira da recuperação: manter o acessor Supabase isolado em arquivo próprio e o consumo de código/Edge fora do caminho migrado; nenhuma sessão aal2 do Supabase é promovida a sessão do control-plane; após consumir código, forçar re-login; G-02 atualizado para o novo accessor sem apagar `frontend/src/lib/supabase.ts`; mecanismo de sessão Supabase aal1 para o consumo fica em pergunta aberta com dono | `grep` mostra `supabase` só no arquivo de recuperação isolado; spec: aal2 Supabase não vira `operator`; after-consume ⇒ reset + login; `check:internal` verde com allowlist atualizada |
| **RF-12** | `ADR.md` §7; `PRD.md:136,198,254`; regra `checklist-fechamento-fatia-migracao` | Smoke **na tela**: login → MFA → logout e refresh na árvore interna; 0 401 em página limpa; console limpo; 375/1280; checklist de 6 itens marcado só com execução; QA reexecuta após integração; D-07 sem data inventada | browser em `http://localhost:5173` via `scripts/start-dev.sh`/`scripts/migrate-dev.sh`; Console/Network com 0 401; checklist marcado; captura/registro do smoke |
| **NFR-01** | `ADR.md` §7, §8; `PRD.md:138,200`; RESEARCH §6 | Segurança: dono só de `Principal.sub`; 0 `user_id`/`sub`/`tenant_id` em payload; segredo MFA cifrado; 0 token/hash/segredo/senha/`sub`/e-mail em log ou erro; tempo uniforme e throttle; 404/401 sem eco; scrypt inalterado e sem dependência nova de hash | spec de 2 donos + varredura de log/mensagens + `rg` de campos proibidos + revisão de diff de dependências |
| **NFR-02** | `ADR.md` §7, §8; `PRD.md:139,200`; RESEARCH §5; brain `e2-escopo-staging-local` | Limite de afirmação: E2 é staging local isolado com contas descartáveis; **0 afirmação de isolamento em produção**; golden D-07 BLOQUEADO sem baseline; 0 divergência não é afirmada; quota/tenant não são prometidos | redação do handoff/SPEC/TASKS; rótulo `BLOQUEADO` no artefato de golden; `git diff` sem policy/grant/config de produção |
| **NFR-03** | `ADR.md` §7, §8; `PRD.md:140,201`; `harness.config.json:60-79` | Qualidade e rastreabilidade: backend `test:run`/`test:gate`/`typecheck`/`build` 0; raiz `test:run`/`typecheck`/`check:internal` 0; `check-adr` 37/37; `runPrdChecks` `ok=true` com PRD-01/ADR-01/ADR-02 PASS; spec-gate 9/9; tasks-gate 9/9; nenhum resultado reivindicado sem execução; AF-8 com comentário por gate quando executado | comandos de §8.3/§9; 0 falhas **após execução**; checks 37/37 e 9/9 medidos; handoff com divergências |

### 8.2 BDD por requisito (sucesso / falha / borda)

| Req. | Sucesso | Falha | Borda |
|---|---|---|---|
| RF-01 | Envelopes do operador parseiam; `mfa=true ⇒ aal2`; `checkResponse` antigo intacto | Campo de dono/`aal`/`mfa`/`role` aceito, `version` ausente ou schema existente editado | Reexport em `frontend/src/contract/v1.ts`; erro reusa `authFlowErrorEnvelope` |
| RF-02 | `012` aplica no DB do control-plane com tabelas, RLS, grants e funções; 2ª aplicação idempotente | `012` cai no DB do cliente, edita `001..011`, cria tabela sem `sub`/policy ou `operator_password_intents` sem motivo | `to_regclass` de todas as tabelas; 0 backfill; runner separado |
| RF-03 | Operador legado loga, hash vira scrypt e o 2º login usa scrypt; `sub` igual | Credencial inválida vaza existência; hash em log; sem re-hash; `sub` trocado | bcrypt ilegível ⇒ contingência documentada; inativo ⇒ erro uniforme |
| RF-04 | Rotação devolve par novo; reuso revoga família; logout revoga; restart mantém | Reuso não revoga; logout só local; token em claro; access em storage | Refresh expirado ⇒ 401; família de outro dono intocada |
| RF-05 | Código RFC válido aceito; segredo cifrado; fator migrado ou re-enroll | Janela > ±1; replay aceito; segredo em claro/log; fator de outro operador | 1 fator verificado por operador; unenroll de verificado ⇒ 409 |
| RF-06 | K1 verifica após K2 ativo; K2 assina; header `kid` | `kid` ignorado; chave antiga removida antes da margem; PEM no repo | `kid` desconhecido ⇒ 401; token sem `kid` ⇒ 401 |
| RF-07 | `super_admin` no token/sessão/gate; sessão só id/role/mfa/aal | `superadmin` novo; e-mail/nome na sessão; gate pula MFA | `mfa-required` ≠ `denied`; cache `userId:aalKey` preservado |
| RF-08 | Domínio puro; módulo só exporta `public/`; teste verde | Import de Nest/Drizzle/SQL/Supabase no domínio; import lateral; `@Global()` | Port só externo; mapa Java documentado |
| RF-09 | Hasher e primitivas na lib; cliente e control-plane importam; suíte do cliente verde | Import cross-app; formato duplicado; parâmetro scrypt mudado | Decisão de refresh pura compartilhada; SQL de persistência por app |
| RF-10 | Exports preservados; client HTTP com 1 refresh; 0 `supabase.auth` no caminho migrado | Fachada quebrada; header manual; token em storage; 2 refreshes | 401 persistente limpa; página fora do cutover sem diff |
| RF-11 | `supabase` só no accessor isolado; aal2 Supabase não vira sessão; re-login após código | `supabase.auth` no login/refresh/sessão/MFA TOTP; aal2 promovido; G-02 quebrado | Sem sessão Supabase ⇒ erro nomeado; pergunta do mecanismo registrada |
| RF-12 | Smoke login → MFA → logout e refresh; 0 401; console limpo; 375/1280 | Fetch cru, 401 persistente, checklist marcado sem execução | D-07 sem data; 0 frase de isolamento |
| NFR-01 | A não vê B; GUC por transação; log fechado | `auth.uid()`/`tenant_id`; PII/segredo; timing distinguível | Erro uniforme; throttle; scrypt inalterado |
| NFR-02 | Handoff rotula E1, E2 aberto, golden BLOQUEADO | Frase de isolamento em produção ou 0 divergência afirmada | Contas descartáveis e limpeza |
| NFR-03 | Gates e checks verdes após execução; 9/9 e 37/37 | Resultado reivindicado sem execução; gate FAIL escondido | Divergências declaradas; nenhuma data inventada |

### 8.3 Aceite executável (comando + saída esperada)

> **Nenhum comando de RF/NFR foi executado neste batch.** Os comandos reproduzem `PRD.md:191-201` e `ADR.md` §7 como **critérios de aceite da fatia**. Arquivos ainda inexistentes são alvos planejados, não fatos.

| Req. | Comando | Saída esperada (após execução pelos agentes responsáveis) |
|---|---|---|
| RF-01 | `grep -n "controlPlaneCheckResponse\|operatorLoginRequest\|operatorSession\|version" backend/libs/shared-contracts/src/v1/index.ts frontend/src/contract/v1.ts` + spec de contrato | Só acréscimos; `strictObject`; `checkResponse` intacto; campo de dono/`aal`/`mfa`/`role` ⇒ 400 nomeando; `mfa ⇒ aal2` |
| RF-02 | `grep -n "CREATE SCHEMA\|CREATE TABLE\|POLICY\|GRANT\|key_id" backend/migrations/012_control_plane_auth.sql` + spec de migration | Tabelas de §5.2, RLS `FORCE`, funções estreitas, `key_id`; `git diff` vazio em `001..011`; `012` aplicada só no `CONTROL_PLANE_DATABASE_URL` |
| RF-03 | `grep -rn "bcrypt\|needsRehash\|verifyPassword\|auth.users\|sub_por_email" backend/apps/control-plane/src/operator-auth/ scripts/` + spec de login | Hash legado verificado 1 vez, regravado scrypt; `sub` preservado; 0 hash em log; 0 DSN literal; inativo e inválido com resposta uniforme |
| RF-04 | `grep -rn "revokeFamily\|token_hash\|family_id\|last_used_step\|Promise<boolean>" backend/apps/control-plane/src/operator-auth/` + specs | Rotação/reuso/logout/restart cobertos; guard assíncrono; 0 access em storage/cookie |
| RF-05 | `grep -rn "AES-256-GCM\|key_id\|last_used_step\|period\|digits" backend/apps/control-plane/src/operator-auth/` + specs TOTP | Vetores RFC aceitos, replay recusado, segredo cifrado, parâmetros persistidos |
| RF-06 | `grep -rn "kid\|CONTROL_PLANE_JWT_KEYS\|ACTIVE_KID" backend/apps/control-plane/src/auth/ backend/apps/control-plane/src/config/` + spec de rotação | `kid` no header, seleção por `kid`, K1 verifica após K2, `kid` desconhecido ⇒ 401, 0 PEM |
| RF-07 | `rg "superadmin" backend/apps/control-plane frontend/src/internal` + spec de sessão/gate | 0 `superadmin` novo; `super_admin` em token/sessão/`MFA_REQUIRED_ROLES`; sessão sem e-mail/nome |
| RF-08 | `rg "@nestjs\|drizzle\|from 'pg'\|SQL" backend/apps/control-plane/src/operator-auth/domain/` + `node backend/scripts/check-boundaries.mjs` + spec de fronteira | 0 no domínio; gate verde; módulo só exporta `public/`; 0 `@Global()` |
| RF-09 | `npm run test:run -- <specs de password-hash, auth-session-invariants e auth-refresh-family>` no backend + `node backend/scripts/check-boundaries.mjs` | Suíte do cliente verde sem mudança de comportamento; 0 cross-app; formato scrypt idêntico; lib com testes próprios |
| RF-10 | `grep -rn "supabase.auth\|fetchWithAuth\|internal-http" frontend/src/internal/data/internal-client.ts frontend/src/internal/data/internal-http.ts` + specs da fachada | 0 `supabase.auth` no caminho migrado; 1 refresh em 401; exports preservados; 0 storage de access |
| RF-11 | `grep -rn "supabase" frontend/src/internal/data/ frontend/docs/debt-files.json scripts/check-internal.mjs` + spec de recuperação | `supabase` só no accessor isolado de recuperação; aal2 Supabase não promovido; re-login obrigatório; G-02 com allowlist atualizada |
| RF-12 | `bash scripts/start-dev.sh` + `bash scripts/migrate-dev.sh` + browser em `http://localhost:5173`: login → MFA → logout; refresh na tela | 0 401 em página limpa; console limpo; 375/1280; checklist de 6 itens marcado com execução; QA reexecutado; D-07 sem data |
| NFR-01 | `rg "auth.uid()\|tenant_id\|user_id" backend/apps/control-plane/src/operator-auth/ frontend/src/internal/data/internal-http.ts` + spec de 2 donos + varredura de log | 0 em payload; A não vê B; 0 token/hash/segredo/PII em log; scrypt inalterado |
| NFR-02 | `git diff -- frontend/src/internal/** supabase/migrations/** backend/migrations/001*` + leitura do handoff | 0 diff fora do cutover; 0 policy/grant/config de produção; E2 aberto e golden BLOQUEADO rotulados |
| NFR-03 | `node .agents/skills/adr-authoring/scripts/check-adr.mjs .spec/prd/control-plane-auth-nest/ADRs/ADR-001-auth-borda/ADR.md` + `node -e "import('./.opencode/plugins/lib/prd-adr-pipeline/checks.mjs').then(m=>process.stdout.write(JSON.stringify(m.runPrdChecks(process.cwd()))))"` + backend/root gates | 37/37; `ok=true` com PRD-01/ADR-01/ADR-02 PASS; spec-gate 9/9; tasks-gate 9/9; 0 falhas após execução |

### 8.4 Rastreabilidade SPEC → TASKS

| Requisito da SPEC | Task ID em `TASKS.md` | Seção da task |
|---|---|---|
| RF-01 | RF-01 | `### RF-01 — Contrato v1 aditivo do operador e Q-01 (mfa autoridade, aal derivado)` |
| RF-02 | RF-02 | `### RF-02 — DDL aditiva 012 no schema control_plane e fiação do runner` |
| RF-03 | RF-03 | `### RF-03 — Login do operador e migração de hash (D-02)` |
| RF-04 | RF-04 | `### RF-04 — Sessão, refresh rotativo, família, revogação e guard assíncrono (D-04)` |
| RF-05 | RF-05 | `### RF-05 — MFA TOTP híbrido, AES-256-GCM/key_id, janela ±1 e replay guard (D-03)` |
| RF-06 | RF-06 | `### RF-06 — ES256 com mapa kid→PEM e rotação (D-05)` |
| RF-07 | RF-07 | `### RF-07 — Papel único super_admin e sessão do operador sem PII` |
| RF-08 | RF-08 | `### RF-08 — Fronteira modular domain/application/adapters e teste automatizado` |
| RF-09 | RF-09 | `### RF-09 — Q-02: libs/security compartilhada (hasher e primitivas de refresh)` |
| RF-10 | RF-10 | `### RF-10 — Frontend internal-client.ts fiado ao cliente HTTP v1` |
| RF-11 | RF-11 | `### RF-11 — Fronteira da recuperação Supabase com re-login` |
| RF-12 | RF-12 | `### RF-12 — Smoke login→MFA→logout e refresh; 0 401; 375/1280` |
| NFR-01 | NFR-01 | `### NFR-01 — Segurança: dono, segredo, PII e erros` |
| NFR-02 | NFR-02 | `### NFR-02 — Afirmação limitada: E2 aberto e golden D-07 BLOQUEADO` |
| NFR-03 | NFR-03 | `### NFR-03 — Gates, evidência e rastreabilidade` |

> **1:1 estrito**: 15 requisitos (`RF-01..RF-12` + `NFR-01..NFR-03`) ↔ 15 IDs na tabela de sprint ↔ 15 seções `### <ID> — <título>` no `TASKS.md`. Nenhum ID inventado além do rastreio do ADR/PRD.

---

## 9. Test Strategy

| Camada | O que cobre | Comando canônico | Gate |
|---|---|---|---|
| Contrato v1 | envelopes aditivos do operador, `strictObject`, campos proibidos, `mfa ⇒ aal2`, `checkResponse` intacto | `npm run test:run -- libs/shared-contracts/src/v1/__tests__/operator-auth-contract.spec.ts` | RF-01 |
| Migration/DDL | `012` com tabelas, RLS/GUC, grants, funções, `key_id`, idempotência; `001..011` byte-a-byte; runner separado | `npm run test:run -- apps/control-plane/test/operator-auth-migration.spec.ts` | RF-02, NFR-02 |
| Login/re-hash | scrypt, bcrypt transitório, re-hash, `sub`, inativo, uniformidade, throttle, export sem hash | `npm run test:run -- apps/control-plane/test/operator-login.spec.ts apps/control-plane/test/operator-credential-migration.spec.ts` | RF-03, NFR-01 |
| Sessão/refresh | rotação, reuso, família, logout, restart, guard assíncrono, TTL configurável | `npm run test:run -- apps/control-plane/test/operator-session.spec.ts apps/control-plane/test/operator-refresh-family.spec.ts` | RF-04 |
| MFA | vetores RFC 6238, janela ±1, replay, cifra/decifra `key_id`, challenge único, unenroll, migração/re-enroll | `npm run test:run -- apps/control-plane/test/operator-mfa.spec.ts` | RF-05 |
| Chaves | assinatura/verificação por `kid`, rotação, sobreposição, `kid` desconhecido | `npm run test:run -- apps/control-plane/test/operator-jwt-kid.spec.ts` | RF-06 |
| Papel/sessão | `super_admin` em token/sessão/`MFA_REQUIRED_ROLES`; sessão sem PII; gate `mfa-required`/`denied`/`operator` | `npm run test:run -- apps/control-plane/test/operator-role-session.spec.ts` | RF-07 |
| Fronteira | domínio puro (0 Nest/Drizzle/SQL/pg/Supabase), exports `public/`, 0 `@Global()`, port só externo | `npm run test:run -- apps/control-plane/test/operator-auth-boundary.spec.ts` + `node backend/scripts/check-boundaries.mjs` | RF-08 |
| Lib compartilhada | hasher com vetores atuais, primitivas de refresh, suíte do cliente sem regressão | `npm run test:run -- libs/security/src/__tests__` + suíte de auth do cliente | RF-09 |
| Frontend | client HTTP, fachada, 0 `supabase.auth` no caminho migrado, 1 refresh, 0 storage | `npm run test:run -- frontend/src/internal/data/__tests__/internal-http.spec.ts frontend/src/internal/data/__tests__/internal-auth.spec.ts` + `npm run check:internal` | RF-10, RF-11 |
| Recuperação | accessor isolado, aal2 Supabase não vira sessão, re-login, G-02 | `npm run test:run -- frontend/src/internal/data/__tests__/mfa-recovery-boundary.spec.ts` | RF-11 |
| Smoke browser | login → MFA → logout e refresh; 0 401; console limpo; 375/1280; QA reexecutado | `bash scripts/start-dev.sh` + `bash scripts/migrate-dev.sh` + browser | RF-12, NFR-03 |
| Varredura literal | 0 `supabase.auth` migrado, 0 `superadmin`, 0 PEM/DSN/segredo, 0 `auth.uid()`, 0 diff em `001..011`/`internal/**` fora do cutover | `rg`/`grep`/`git diff` nos paths de §8.3 | RF-07, RF-08, NFR-01, NFR-02 |
| Gates de código | suíte, gate, typecheck, build, `check:internal` | backend `npm run test:run`/`test:gate`/`typecheck`/`build`; raiz `npm run test:run`/`typecheck`/`check:internal` | NFR-03 |
| Estrutural PRD/ADR | 37/37, `ok=true`, 9/9 | comandos de NFR-03 em §8.3 | NFR-03 (não é RF) |

**Ordem obrigatória por ticket**: escrever o teste (falhando ou congelando o comportamento atual) → só então tocar em implementação, migration ou contrato. Nenhum resultado é reivindicado como PASS neste batch.

---

## 10. Fora desta especificação

RPCs admin (13 leitura + 4 escrita de `internal-client.ts:16-37`); Edge Functions `verify-operator`, `mfa-recovery-codes` e `admin-invite-user` (a fiação legada permanece; a recuperação é RF-11); migração completa do fluxo de recuperação ou da sessão Supabase aal1; remoção de `frontend/src/lib/supabase.ts` ou `@supabase/supabase-js` antes de 0 referências; tenant/quota/billing/PSP/asaas, assinaturas e webhooks; migrations `0001..0051+` e edição retroativa de `001..011`; redesenho de telas internas; `SPEC.md`/`TASKS.md` de feature inteira na raiz; código, migration escrita, config, estado, Jira, branch real, commit, PR ou merge; RLS/grant/config de produção e qualquer afirmação de isolamento antes de E2; D-07 golden/smoke, D-08 release e demais fatias do ciclo. Divergências do RESEARCH são **declaradas**, não corrigidas por edição de artefato alheio.

---

## 11. Delta Specs

**N/A — com motivo**: nenhum documento vivo (`.agents/rules/**`, `AGENTS.md`, `opencode.json`, `harness.config.json`) é alterado. A decisão está em `ADR.md`; esta revisão escreve exclusivamente `SPEC.md` e `TASKS.md` no diretório do ADR. Nenhuma linha de `ADR-INDEX.md` é reescrita.

| Documento | ADDED | MODIFIED | REMOVED |
|---|---|---|---|
| `AGENTS.md` | 0 | 0 | 0 |
| `.agents/rules/**` | 0 | 0 | 0 |

---

## 12. spec-gate — relatório item a item

| # | Item (`asserts/spec-gate.md`) | Veredito | Justificativa |
|---|---|---|---|
| 1.1 | ADRs | ✅ | §1 registra ADR-001 (decisão de fronteira e seis facetas), RESEARCH/parecer como insumo não aprovador, padrão interno e decisões HITL; fontes `ADR.md` §4/§8 e `RESEARCH.md` §0/§4. |
| 1.2 | DDD Modular | ✅ | §2/§3/§5 separam `public` (`v1/index.ts`, `public/` do módulo), `api` (controllers), `impl` (application/adapters) e legado congelado; domínio puro em RF-08. |
| 1.3 | Segurança/IAM | ✅ | §3/§4: `AuthGuard`+`RolesGuard`, dono de `Principal.sub`, GUC por transação, 401≠403, 404/erro sem PII, `strictObject`, 0 afirmação de isolamento, E2 aberto, golden BLOQUEADO. `@HasPermission` não existe no stack; equivalente rastreado em RF-07/NFR-01. |
| 2.1 | ERD | ✅ | §5.1 com `operators`, famílias/refresh, revogações, segredos MFA, challenges e legado Supabase como fonte; §5.2 detalha a `012`. |
| 2.2 | Event Registry | N/A — sem evento/fila/outbox/RPC nova/Edge nesta fatia | Motivo em §6; a integração é HTTP síncrona e a recuperação isolada usa RPC/Edge existentes; não entra no denominador. |
| 2.3 | Migrations (Java) | N/A — destino TypeScript/Nest + SQL versionado | DDL em `backend/migrations/012_control_plane_auth.sql` (planejada), sem Flyway/Liquibase e sem migration escrita neste batch (§5.2/§10). |
| 3.1 | Invariantes de entidade | ✅ | §7.1 tabela com invariantes de domínio, módulo, contrato, sessão, refresh, credencial, MFA, papel e segurança, cada um com verificação executável. |
| 3.2 | Invariantes de workflow | ✅ | §7.2 define TDD, HITL, interface congelada, fail-closed, dono/E2, rollback aditivo e divergências declaradas. |
| 3.3 | Test Strategy | ✅ | §9 com camadas e comandos, §8.3 com comando + saída por requisito, smoke na tela e varreduras literais; ordem TDD; nenhum resultado reivindicado. |
| 4.1 | Single File | ✅ | Especificação coesa em único `SPEC.md`; `TASKS.md` é artefato separado por contrato do compilador. |
| 4.2 | Domínio claro | ✅ | §2 identifica a auth do operador no control-plane e as telas `/internal/login`, `/internal/mfa` e shell, com Supabase e outras fatias como contexto. |

**Cálculo**: aplicáveis = 11 − 2 N/A = **9**; atendidos = **9**; `score = 9/9 × 100 = 100%`. Gaps: **nenhum** (0 🔴/🟠/🟡/🟢). Os 2 N/A têm motivo escrito no próprio item. Check estrutural `runPrdChecks` é relatado no handoff e **não** substitui prova de requisito.

---

## 13. Fontes, premissas e inferências

### 13.1 Fontes locais verificadas (2026-12-06)

| # | Fonte local | Afirmação usada |
|---|---|---|
| L1 | `ADR.md` (249 linhas) | Decisão, drivers, opções, consequências, confirmação, implicações, rastreio, desvios, perguntas, fontes, segurança, rollback e handoff. |
| L2 | `PRD.md:3,17-28,32-35,85-98,102-115,123-140,146-157,191-201,236-273,275-289,291-334` | RF/NFR, comandos, BDD, premissas, métricas, checklist, segurança, decisões e §16. |
| L3 | `RESEARCH.md` §0-§12 | Parecer, inventário, alternativas D-02..D-06, D-07 BLOQUEADO, riscos, premissas, spikes, evidência, divergências e perguntas. |
| L4 | `backend/apps/control-plane/src/**` | Rotas, guard síncrono, store em memória, verificador, config JWT, env, DB provider/tokens, contrato de health. |
| L5 | `backend/apps/cliente/src/auth/**` | Hasher scrypt, refresh opaco/família, store em DB, GUC/RLS, throttle, logger, verificador/emissor, módulo. |
| L6 | `backend/libs/shared-contracts/src/v1/index.ts:1-61,328-357,780-870`; `frontend/src/contract/v1.ts` | `strictObject`, `checkResponse`, `loginRequest`, `meResponse`, `authFlowErrorEnvelope`, reexport. |
| L7 | `backend/migrations/001_cliente_auth.sql:1-119`; `backend/scripts/check-boundaries.mjs`; `scripts/migrate-dev.sh` | Padrão de schema/role/RLS/funções; gate de fronteira cross-app; runner aplica migrations só no URL do cliente. |
| L8 | `frontend/src/internal/data/internal-client.ts:1-442`; `operator-gate.ts:1-162`; `operator-runtime.ts`; `use-internal-operator.ts`; `verify-operator.service.ts`; `mfa-recovery-codes.service.ts`; `internal-login-page.tsx`; `internal-mfa-page.tsx`; `internal-shell.tsx`; `internal-tree.tsx`; `RequireInternalOperator.tsx` | As 11 chamadas, gate, runtime, fachada, páginas, shell, árvore e guard. |
| L9 | `frontend/src/session/session.ts:1-110,160-230,240-330,410-425` | Access em memória, refresh em storage no app cliente, `fetchWithAuth` com 1 refresh, `tokenMatchesApp`. |
| L10 | `.spec/prd/budgets-nest/ADRs/ADR-001-budgets-nest/{SPEC,TASKS}.md`; `.spec/prd/auth-flows-nest/ADRs/ADR-001-auth-flows-nest/{SPEC,TASKS}.md` | Formato de gates auditados, rastreabilidade 1:1, BDD/TDD/DoD. |
| L11 | Jira `AF-8` (Development Ready) | Estado citado, sem escrita neste batch. |

### 13.2 Premissas abertas, afirmações e inferências

- **Q-01 (RESOLVIDA nesta SPEC)**: `mfa` booleano é a autoridade do backend; `aal` é derivado na emissão e no `GET /auth/session` só para a chave de cache do gate. Alternativa registrada se fonte contradizer: emitir só `mfa` e adaptar `operator-gate.ts:120-127`/`internal-client.ts:145-158`.
- **Q-02 (RESOLVIDA nesta SPEC)**: `backend/libs/security` compartilhada (hasher movido e primitivas puras de refresh); `apps/cliente` importa da lib com impacto mínimo; `apps/control-plane` idem; 0 cross-app e 0 formato duplicado. O `RefreshService` de persistência continua no app.
- **D-07 (BLOQUEADO)**: golden/smoke sem baseline dos fluxos internos; nenhuma afirmação de 0 divergência. Dono: qa-engineer + humano.
- **D-08 (ABERTA)**: release e janela; nenhuma data inventada. Dono: humano.
- **TTL do refresh e do challenge (NÃO DECIDIDO)**: configuráveis, sem número fixado; o único TTL local é 900 s do access (`token-verifier.ts:31`) e 1 h de refresh no cliente (`refresh-service.ts:54`) como precedente, não decisão.
- **Recuperação (FRONTEIRA DECIDIDA, MECANISMO ABERTO)**: permanece no Supabase nesta fatia, com re-login; como obter a sessão Supabase aal1 para o consumo depois que o login migrar é pergunta aberta (frontend-engineer + engineer), sem promover aal2 do Supabase.
- **P-R1..P-R6 (ABERTAS)**: hash de produção bcrypt/exportável; segredo TOTP legível; guard assíncrono; `kid` suportado; v1 aditivo; `sub` reutilizável. Spikes S1..S5 não executados.
- **Contagem do RESEARCH (DIVERGÊNCIA)**: o PICCO/brain registram 409 linhas; `wc -l` mede 407 em 2026-12-06. Divergência de contagem registrada; o arquivo não é editado.
- **E2 (🔴)**: não executado ⇒ nenhuma afirmação de isolamento em produção; prova local rotulada E1; E2 é staging local com contas descartáveis.
- **Fontes externas herdadas, não reconsultadas**: URLs do cabeçalho, consulta 2026-12-06. Nenhuma biblioteca/API/padrão novo é recomendado; nenhum DSN, segredo ou valor de ambiente é inventado.
- **Nenhum teste de RF/NFR executado** neste batch; nenhum PASS de requisito é reivindicado. Checks estruturais são medidos no handoff.

---

## 14. Handoff

Objetivo: SPEC/TASKS do ADR-001 do ciclo `control-plane-auth-nest`. Decisões rastreadas: fronteira modular Java-ready; D-02 export de hash com bcrypt transitório e re-hash scrypt; D-03 MFA híbrido AES-256-GCM/`key_id`/janela ±1/replay guard; D-04 sessão/refresh/família em DB, guard assíncrono, access em memória, recuperação isolada com re-login e papel `super_admin`; D-05 mapa `kid→PEM`; D-06 contrato aditivo; Q-01 `mfa` autoridade + `aal` derivado; Q-02 `libs/security` compartilhada. Origem: `PRD.md:123-140,280-284,328-334`, `RESEARCH.md`, `ADR.md`, brain e Jira `AF-8`. Divergências em §5.2/§13.2 e no ADR §10/§11. Paramos em `SPEC.md` + `TASKS.md`; sem código, branch, commit, PR ou aprovação técnica. Próximos: HITL de implementação; backend-engineer implementa contrato/DDL/login/sessão/MFA/chaves/fronteira; frontend-engineer fia o client HTTP e isola a recuperação; QA resolve o baseline D-07 e executa o smoke; `ADR.md` segue `proposed` até aprovação técnica humana.
