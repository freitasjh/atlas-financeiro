# SPEC-001 — Fluxos de auth na borda Nest: signup invite-only, recuperação com token opaco, troca re-verificada e senha de 15 code points

> **Unidade**: 1 ADR = 1 diretório = 1 branch planejada = 1 PR futura = 1 revisão humana. Nenhuma branch real, commit, PR, merge ou promoção de portão foi criado.
> **Fonte da decisão**: `ADR.md` — cabeçalho `:1-19`; contexto `:21-32`; drivers `:34-44`; opções `:46-54`; decisão `:56-68`; consequências `:70-82`; prós/contras `:84-116`; confirmação `:118-129`; implicações `:131-135`; rastreabilidade `:137-144`; desvios `:146-158`; perguntas `:160-174`; fontes `:176-190`; segurança `:192-196`; rollback `:198-200`; handoff `:202-204`. Esta SPEC especifica **aquela** decisão, não reabre produto e não decide os HITL em aberto.
> **Escopo de escrita desta revisão**: exclusivamente `SPEC.md` e `TASKS.md` neste diretório. `ADR.md` permanece `proposed` e intocado; a linha de `ADR-INDEX.md` permanece `in-progress`/`unit: adr`. Sem código, migration escrita, config, `workflow-state.json`, Jira, branch, commit ou PR.
> **Estado**: pt_BR · 2026-12-06 · `status: in-progress` · HITL de implementação é pré-condição de `S1→S2`. PRD §16 aprovado em 2026-12-06 não implica aprovação técnica do ADR. **Nenhum comando de RF/NFR foi executado neste batch**; nenhum PASS de requisito é reivindicado. O único check medido é o estrutural, relatado no handoff.
> **Rastreio do ciclo**: PRD aprovado em §16 por HITL humano em 2026-12-06 (`PRD.md:319-325`; D-01..D-05 e D-09 decididas em `:267-275`); RF-01..RF-12 e NFR-01..NFR-03 em `PRD.md:114-130`; comandos de aceite em `:177-190`; PRE-01..PRE-12 em `:93-107`; M1..M10 em `:78-89`; checklist de 6 itens em `:237-243`; RESEARCH entregue em `.spec/prd/auth-flows-nest/RESEARCH.md` (354 linhas, parecer técnico anexo do engineer em `:9-30`, alternativas em `:141-222`, divergências em `:318-325`); ADR em `ADR.md:1-204`; Jira `AF-6` em Development Ready. Fontes externas oficiais com URL e consulta em 2026-12-06 registradas em `RESEARCH.md:86-93` e reconsultadas neste batch.
> **HITL Q-01/Q-02 DECIDIDOS EM 2026-12-06 — DESBLOQUEIO DA IMPLEMENTAÇÃO**: **Q-01** — `DeliveryPort` com adaptador **fake/dev** que registra o link em `harness/` para o smoke; envio real de e-mail fica como **dívida explícita para ADR próprio**, sem provedor, URL ou DSN inventados. **Q-02** — signup invite-only valida convite pela RPC legada `public.admin_resolve_invited_user(p_email)` (`supabase/migrations/0080:10,77`) via `service_role` **no backend**, com 0 `supabase.auth` no cliente; a dependência é declarada no ADR. Fonte: brain `regras/projetos/atlas-financeiro/auth-flows-q01-q02` (lido integralmente nesta revisão) e `ADR.md` §11. RF-02/RF-03 deixam de estar bloqueadas; o envio real e a disponibilidade da RPC seguem como dívidas declaradas, não como decisões pendentes.
> **Brain**: `brain_search` executado com o pedido literal antes da leitura, com variações de domínio e contraponto global. Notas lidas integralmente: `regras/projetos/atlas-financeiro/auth-flows-decisoes-tecnicas`, `regras/projetos/atlas-financeiro/auth-flows-ciclo-escopo`, `arquitetura/projetos/projetos/atlas-financeiro/auth-sessao-cliente-adr001`, `arquitetura/projetos/atlas-financeiro/adr-index-adr-001-promocao-in-progress-2026-11-21`, `regras/projetos/atlas-financeiro/auth-flows-q01-q02` e `sessoes/atlas-financeiro/2026-12-06-auth-flows-adr`. Nenhum achado do brain é fonte de estado de arquivo: fatos abaixo têm `arquivo:linha`.
>
> | Decisão da SPEC | Fonte no brain (camada/escopo/caminho) |
> |---|---|
> | D-02/D-03/D-04/D-05/D-09 decididas por HITL; D-06 golden BLOQUEADO, R-G e E2 abertos | `regras/projetos/atlas-financeiro/auth-flows-decisoes-tecnicas` |
> | Q-01/Q-02 decididas em 2026-12-06: adaptador fake/dev em `harness/` e RPC legada de convite via `service_role` | `regras/projetos/atlas-financeiro/auth-flows-q01-q02` |
> | Escopo, entra/fora e invariantes scrypt/refresh/access em memória | `regras/projetos/atlas-financeiro/auth-flows-ciclo-escopo` |
> | B2 bloqueante, golden humano antes da rota, v1 aditivo | `arquitetura/projetos/projetos/atlas-financeiro/auth-sessao-cliente-adr001` |
> | `unit: adr` exige SPEC/TASKS; índice `in-progress` não é aprovação | `arquitetura/projetos/atlas-financeiro/adr-index-adr-001-promocao-in-progress-2026-11-21` |
> | ADR + índice entregues; ADR-01 FAIL só por SPEC/TASKS | `sessoes/atlas-financeiro/2026-12-06-auth-flows-adr` |
>
> **Divergências do RESEARCH incorporadas**: (1) golden **BLOQUEADO** — a fixture cobre só `GET /auth/check` e `POST /contracts/validate` (`auth-before.fixture.json:15`; `auth-before.spec.ts:26-35`); (2) R-G em `frontend/src/modules/accounts/service/accounts.service.ts:217,252` ameaça a meta M2 de 0 401 e fica **declarada, não corrigida**; (3) E2 aberto — nenhuma afirmação de isolamento em produção; (4) `brain_read` falho no PRD contra leitura integral no RESEARCH `:84,321`, sem reexecução de números históricos; (5) quatro regras de senha divergentes em `SignupForm.tsx:156-159`, `v1/index.ts:31-34`, `password-hasher.ts:4,54-57` e `SetPasswordPage.tsx:86-90`; (6) redação "§16 pendente" no corpo do PRD contra `PRD.md:321` — §16 prevalece, PRD não editado.
> **Fontes externas versionadas (herdadas do ADR/RESEARCH, reconsultadas neste batch em 2026-12-06)**: NIST SP 800-63B-4, *Authenticator and Verifier Requirements*, https://pages.nist.gov/800-63-4/sp800-63b/authenticators/ (mínimo 15 caracteres como fator único, máximo ≥64, Unicode/espaço, 1 code point por caractere, sem regras de composição); OWASP Cheat Sheet Series, *Forgot Password*, https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html (resposta e tempo uniformes, token de uso único com expiração, não usar `Host` header, `Referrer-Policy: no-referrer`, login normal após redefinição, invalidar links pendentes). Nenhuma biblioteca, API, provedor, URL de aplicação, DSN, segredo ou assinatura de memória é recomendado nesta SPEC.

---

## 1. Architecture Decision Records (ADRs)

| ADR | Decisão (fonte) | Porquê / consequência registrada |
|---|---|---|
| ADR-001 (este) | Uma decisão de fronteira com cinco facetas: borda Nest para signup/recuperação/troca, adaptador de entrega fake/dev com artefato em `harness/`, signup invite-only, tela pública mínima de troca re-verificada, token opaco com DDL aditiva e TTL de 15 minutos, e senha de 15 code points — sob v1 aditivo (`ADR.md:56-68,131-135`) | Remove 5 chamadas Supabase sem transportar dono, sem provisão de tenant e sem token em URL; alternativas B..H descartadas por custo/acoplamento/segurança e pela fonte NIST consultada (`ADR.md:46-54,70-82`). |
| RESEARCH + parecer do engineer (insumo, 2026-12-06, 354 linhas) | 5 recomendações **não decisórias** (A/B/A/A/B), riscos R-ENUM..R-DV, premissas PRE-01..PRE-12 e P-R1..P-R4, spikes S1..S5 não executados (`RESEARCH.md:9-30,141-222,244-296`) | Parecer não aprova. Divergências voltam ao dono do ADR; nenhuma é corrigida por edição alheia. |
| Padrão interno de auth (`auth-sessao-cliente`, congelado 2026-11-24) | `AuthGuard` → `Principal.sub` → `withClienteAppRole` → `set_config` por transação; scrypt `2^17/8/1`; refresh opaco hash-only com rotação/revogação de família; access só em memória; v1 `strictObject` aditivo (`public-auth.controller.ts:106-208`; `auth.controller.ts:40-74`; `password-hasher.ts:3-75`; `refresh-service.ts:28-183`; `001_cliente_auth.sql:18-117`) | Forma reaproveitada; nenhum desses mecanismos é reescrito. Nenhum store em memória como substituto de DB e nenhum `DATABASE_URL` genérico. |
| Decisões humanas D-02/D-03/D-04/D-05/D-09 e Q-01/Q-02 (2026-12-06) | Adaptador fake/dev que registra link em `harness/` com envio real como dívida de ADR próprio, convite via RPC legada `public.admin_resolve_invited_user` com `service_role` no backend e 0 `supabase.auth` no cliente, tela nova com `verifyPassword`, token SHA-256/15 min, 15 code points (`PRD.md:268-275`; brains `auth-flows-decisoes-tecnicas` e `auth-flows-q01-q02`) | Não redecididas. Q-01/Q-02 desbloqueiam RF-02/RF-03; envio real e disponibilidade da RPC seguem como dívidas declaradas. |

**Regras derivadas do ADR que limitam esta SPEC**: (a) nenhuma identidade de dono vem do payload — `strictObject` rejeita `user_id`/`sub`/`tenant_id` nomeando o campo (`ADR.md:132-134`; `v1/index.ts:20-24,328-347`); (b) resposta de solicitação de recuperação é 202 uniforme, sem enumeração e sem token no body (`ADR.md:56-62`; OWASP 2026-12-06); (c) token é opaco, de uso único, com hash SHA-256 em tabela aditiva, TTL de **15 minutos** e revogação no consumo (`ADR.md:64`); (d) convite/recuperação preservam `?origem=` e o `?retorno=` somente do convite (`auth-hash-intent.ts:77-82`; `SetPasswordPage.tsx:56-61`); (e) troca re-verifica com `verifyPassword` e revoga famílias de refresh após troca **e** recuperação (`ADR.md:64`); (f) senha é 15 code points, sem composição, Unicode/espaço aceitos, teto ≥64 e transição para contas 12..14 (`ADR.md:64`; NIST 2026-12-06); (g) scrypt `2^17/8/1`, refresh com rotação/revogação e access em memória não mudam (`ADR.md:132-134`); (h) golden BLOQUEADO e E2 aberto proíbem 0 divergência e isolamento em produção (`ADR.md:70-82,192-196`); (i) rollback aditivo preserva a substituta (`ADR.md:198-200`); (j) entrega é fake/dev com artefato em `harness/` e envio real como dívida de ADR próprio (Q-01), convite é validado pela RPC legada via `service_role` no backend com 0 `supabase.auth` no cliente (Q-02).

---

## 2. Domain Context, Tenant Strategy & Provisioning

- **Bounded context**: autenticação e sessão do app `cliente` — signup, recuperação e troca de senha. Fora: `apps/control-plane/**`, `frontend/src/internal/**` (MFA/recovery codes), quota/tenant/PSP/asaas, migrations `002..010`, model/adapter puros e dados financeiros (`PRD.md:136-144`; `ADR.md:134`).
- **System type**: API Nest do `cliente` (contrato v1, `AuthGuard` onde aplicável) + SPA React/Vite que troca 5 chamadas `supabase.auth`/functions por clients HTTP com `fetchWithAuth` (`session.ts:252-267`; `RESEARCH.md:99-109`). Nenhuma fila, Edge, RPC nova ou mensageria entra nesta fatia.
- **Provisionamento**: **signup invite-only**. O Nest cria **somente** `cliente.credenciais` para e-mail pré-convidado; perfil e tenant já existem no control plane. Q-02 decidida em 2026-12-06: o convite é validado pela RPC legada `public.admin_resolve_invited_user(p_email)` via `service_role` **no backend** (`supabase/migrations/0080:10,77`), com 0 `supabase.auth` no cliente; nenhuma RPC/DSN/role nova é inventada e a dependência fica declarada (`ADR.md:176`).
- **Ciclo de vida da recuperação**: `ativo → usado` (consumo atômico com a troca de senha) com `consumido_em`; expiração em 15 minutos; reuso/expiração ⇒ `/link-expirado?motivo=consumido|expirado`; revogação explícita invalida pendentes do mesmo `sub` (`RESEARCH.md:226-240`; OWASP 2026-12-06). Nenhum access ou refresh é emitido no consumo — login normal depois (`RESEARCH.md:240`).
- **Ciclo de vida do estágio de senha**: o fragmento é lido, classificado e reescrito antes de qualquer navegação (`auth-hash-bootstrap.ts:10-13,23-24`); a intenção passa a existir em **substituta nomeada** — cookie `pendingAuthIntent` com `sub:origem:intentId` (sem token cru) e estado equivalente em `cliente.auth_password_intents` — gravados no mesmo handler em que o token é validado. `pendingPasswordSetup` é removido **somente** quando a substituta estiver ativa no mesmo commit: **0 janela sem guarda** entre o fragmento, `SetPasswordPage` e `RequireSession` (`regras/projetos/atlas-financeiro/escopo`, `guards.tsx:138-144`; ADR §8).
- **Dono e RLS**: `Principal.sub` em rotas autenticadas; leitura por hash sem sessão via função `SECURITY DEFINER` estreita, análoga a `cliente.sub_por_hash_refresh` (`001_cliente_auth.sql:89-102`; premissa P-R3); toda outra operação sob `cliente_app_role` com `set_config('app.cliente_sub', ..., true)` por transação (`cliente-app-role.ts:1-25`).
- **Estado vazio e legado**: tabela aditiva nova sem backfill; Edge `signup-public`, cliente Supabase e cookie `pendingPasswordSetup` permanecem **intactos até a substituta existir** — limpeza é ciclo posterior (`PRD.md:142-144`). Nenhuma conta, e-mail ou token é fabricado nesta SPEC.
- **HITL**: Q-01/Q-02 decididas em 2026-12-06 e desbloqueiam a implementação; branch/implementação/PR/merge e as demais decisões seguem como eventos humanos. D-06 com qa-engineer; D-07 com dono humano; E2 com humano+ops. Nenhuma data de release é inventada (`PRD.md:272-275`; `ADR.md:160-176`).

---

## 3. Identity & Access Management (IAM)

- **Emissor/protocolo**: app Nest `cliente` já emite access ES256 e refresh opaco (`token-verifier.ts:20-56`; `refresh-service.ts:28-60`). A recuperação **não emite sessão**: o fragmento carrega um token opaco de recuperação, não `access_token`/`refresh_token` do Supabase; login normal acontece depois (`RESEARCH.md:240`; OWASP 2026-12-06).
- **Autorização no destino**: `AuthGuard` + `Principal.sub` validado antes de query; 401 ≠ 403; posse é 404 fixo sem PII, nunca 403; nenhum `user_id`, `sub` ou `tenant_id` em request — `strictObject` devolve 400 nomeando o campo (`auth.controller.ts:50-62`; `v1/index.ts:20-24`; `ADR.md:132-134`). `@HasPermission` não existe neste stack; equivalente é `AuthGuard` + `RolesGuard` + `assertSession` (`session-store.ts:31-45`).
- **C2 por transação**: `withClienteAppRole` com `SET LOCAL ROLE cliente_app_role` e `set_config(..., true)`; `ENABLE`+`FORCE ROW LEVEL SECURITY` nas tabelas novas no padrão de `001_cliente_auth.sql:47-87`; `auth.uid()` é mecanismo da RPC legada e fica fora da borda (`ADR.md:192-196`).
- **Sessão e intenção**: access em memória, refresh espelhado em `REFRESH_STORAGE_KEY`, `credentials: 'omit'`, 1 refresh em 401 e limpeza no persistente (`session.ts:46-105,252-267`). O token de recuperação **nunca** entra em storage/cookie; a intenção gravada no cookie `pendingAuthIntent` contém só `sub:origem:intentId`, com TTL alinhado a 15 minutos; a prova do link vive só em memória até o `POST /auth/password/set`.

| Superfície | Recurso | Permissões observáveis | Escopo | Evidência executável |
|---|---|---|---|---|
| Visitante com convite confirmado | `POST /auth/signup` | 201 v1; credencial criada só para e-mail pré-convidado; 0 perfil/tenant criado aqui | borda + control plane | RF-02 |
| Visitante sem convite ou e-mail duplicata | `POST /auth/signup` | **201 genérico idêntico**, sem PII, sem enumeração e 0 escrita em `cliente.credenciais` (adendo 2026-12-06) | borda | RF-02 |
| Qualquer e-mail | `POST /auth/recovery/request` | **202 idêntico** em corpo e tempo; token nunca no body; entrega delegada à porta | borda | RF-03 |
| Portador do link | `POST /auth/recovery/introspect`, `GET /auth/password/intent`, `POST /auth/password/set` | validade da intenção; troca de senha atômica; sem access/refresh emitidos | borda + frontend | RF-04..RF-06 |
| `authenticated` | `POST /auth/password/change` | 200 com senha atual correta; erro nomeado com senha errada; famílias revogadas | borda | RF-07/RF-08 |
| Sem token ou 401 persistente | qualquer rota guardada | 401 do `AuthGuard`; frontend traduz para `login-required` após 1 refresh | borda + frontend | RF-10 |

**Invariante IAM**: 401 ≠ 403; ownership é 404; 0 `auth.uid()` na borda; prova local é E1 e **E2 permanece aberto** — esta SPEC não afirma isolamento em produção (`ADR.md:192-196`; `PRD.md:258`).

---

## 4. Security, Key Management & Disaster Recovery

- **Chaves e segredos**: nenhum segredo, DSN, URL de aplicação, role ou variável nova; `CLIENTE_DB` continua o token de injeção lido de `CLIENTE_DATABASE_URL`; nenhum valor de ambiente é fixado (`database.tokens.ts`; `ADR.md:134`; `RESEARCH.md:93`). A porta de entrega é configurável por provider Nest; Q-01 decidiu o adaptador **fake/dev**, que registra o link em `harness/` para o smoke. Envio real de e-mail é dívida explícita para ADR próprio — nenhum provedor, canal, endpoint ou credencial é escrito nesta fatia.
- **Token de recuperação**: CSPRNG (`randomBytes`, padrão de `refresh-service.ts:32-34`), hash SHA-256 em coluna única, valor cru nunca em DB/log/erro/URL persistida; TTL de 15 minutos no banco; transição atômica `ativo → usado` com `consumido_em`; reuso e expiração fechados; pendentes do mesmo `sub` revogados no sucesso (`RESEARCH.md:226-240`; OWASP 2026-12-06).
- **Erros e log**: `SecurityLogger` tem payload fechado (`security-logger.ts:4-55`); nova token/senha/PII em log, mensagem ou toast; envelopes `version: v1` com `field` nomeado nos 400/429 e 202 uniforme na solicitação. Chaves i18n `auth.signup.*`, `auth.forgot.*`, `auth.setPassword.*`, `auth.linkError.*`, `auth.email`, `auth.password`, `tenant.*` e `common.retry` permanecem (`PRD.md:124,226`; `SignupForm.tsx:315-323`).
- **Superfície proibida**: `@supabase`/`supabase.auth`/`supabase.functions` nos fluxos após o cutover; `access_token`/`refresh_token` no fragmento; token em URL persistida; `min(6)`; `DROP`/`DELETE`/`TRUNCATE`/backfill; edição de `001_cliente_auth.sql` ou `002..010`; mudança incompatível em v1; afirmação de isolamento em produção antes de E2; provedor de e-mail, URL ou DSN; RPC de convite nova ou chamada da RPC legada no cliente com `supabase.auth`.
- **RLS/C2 — níveis explícitos**: mecanismo das tabelas atuais é 🟢 em E1 (`001:47-87`); a tabela aditiva segue o mesmo padrão e sua negação cross-user é 🟠 prova local; isolamento em produção é 🔴 até E2 (`ADR.md:192-196`). A função `SECURITY DEFINER` de leitura por hash é estreita e não expõe outras colunas (P-R3 em aberto).
- **Disaster Recovery / rollback**: aditivo — desativar o registro das rotas e devolver as telas às chamadas legadas **sem apagar** módulo, contrato, client HTTP, migration nova ou dado de `cliente`; 0 `DROP`/`DELETE`/corte (`ADR.md:198-200`). Sinais de abort em `PRD.md:34`: 401 persistente após 1 refresh, conta sem perfil, link sem artefato registrado em `harness/` pelo adaptador fake/dev, troca com senha errada aceita, scrypt/rotação/revogação alterados, token em log/erro, console sujo ou quebra em 375/1280. Reverter não restaura sessão Supabase.

---

## 5. Data Model & Concurrency

### 5.1 ERD (contrato congelado; nenhuma migration é escrita nesta revisão)

```mermaid
erDiagram
    CREDENCIAIS {
        text sub PK
        text email UNIQUE
        text password_hash "scrypt ln=17 r=8 p=1"
        text role
    }
    REFRESH_TOKENS {
        text token_hash UNIQUE
        text family_id
        text estado "ativo | usado | revogado"
    }
    AUTH_PASSWORD_INTENTS {
        uuid intent_id PK "011 — substituta nomeada"
        text sub "011 — dono, sem token cru"
        text origem "convite | recuperacao"
        text estado "ativo | usado | revogado"
        timestamptz expira_em "15 minutos"
        timestamptz consumido_em
    }
    AUTH_RECOVERY_TOKENS {
        text token_hash PK "011 — SHA-256, nunca o opaco"
        uuid intent_id FK "011 — intent_id da intenção"
        text estado "ativo | usado | revogado"
        timestamptz expira_em "15 minutos"
    }
    REVOGACOES {
        text jti PK
        text sub
        text motivo
    }
    CONTROL_PLANE {
        rpc_convite "public.admin_resolve_invited_user — 0080:10,77 (service_role)"
    }
    CREDENCIAIS ||--o{ REFRESH_TOKENS : "emite"
    CREDENCIAIS ||--o{ AUTH_PASSWORD_INTENTS : "intenção de senha"
    AUTH_PASSWORD_INTENTS ||--o| AUTH_RECOVERY_TOKENS : " token opaco por hash"
    CREDENCIAIS ||--o{ REVOGACOES : "revoga família"
    CONTROL_PLANE ||--o| CREDENCIAIS : "convite via RPC legada — Q-02 decidida"
```

> As tabelas `cliente.credenciais`, `refresh_tokens`, `revogacoes` e `mfa` existem em `001_cliente_auth.sql:18-45`; a `011_cliente_auth_flows.sql` é aditiva e nunca edita `001` ou `002..010`. Nenhuma tabela de perfil/tenant é criada no `CLIENTE_DB` (D-03).

### 5.2 DDL aditiva `011_cliente_auth_flows.sql` — conteúdo exigido

| Alvo | DDL exigida | Fonte / reason |
|---|---|---|
| `cliente.auth_password_intents` | `CREATE TABLE IF NOT EXISTS` com `intent_id uuid PRIMARY KEY DEFAULT gen_random_uuid()`, `sub text NOT NULL`, `origem text NOT NULL CHECK (origem IN ('convite','recuperacao'))`, `estado text NOT NULL CHECK (estado IN ('ativo','usado','revogado'))`, `expira_em timestamptz NOT NULL`, `criado_em timestamptz NOT NULL DEFAULT now()`, `consumido_em timestamptz NULL` | substituta nomeada de `pendingPasswordSetup`; guarda contínua sem token cru no cookie (`ADR.md:131-134`; `pending-password-setup.ts:9-11`). |
| `cliente.auth_recovery_tokens` | `token_hash text PRIMARY KEY`, `intent_id uuid NOT NULL REFERENCES cliente.auth_password_intents(intent_id)`, `estado text NOT NULL CHECK (estado IN ('ativo','usado','revogado'))`, `expira_em timestamptz NOT NULL`, `consumido_em timestamptz NULL`; `expira_em <= criado_em + interval '15 minutes'` via CHECK | D-05: opaco, SHA-256, uso único, TTL de **15 minutos**, revogação no consumo (`ADR.md:64`; RESEARCH §5). |
| `cliente.auth_password_intents` | índice `(sub, estado, expira_em)`; `ENABLE`+`FORCE ROW LEVEL SECURITY` com política por `sub = current_setting('app.cliente_sub', true)` | espelha `001_cliente_auth.sql:47-87`; prova local E1, sem config de produção nova. |
| Leitura sem sessão | função `SECURITY DEFINER` estreita análoga a `cliente.sub_por_hash_refresh` (`001:89-102`), `STABLE`, `search_path` fixo, `REVOKE ALL` e `GRANT EXECUTE` só a `cliente_app_role` | P-R3 (`RESEARCH.md:197,281`) — validar por spike S3 antes de aplicar; sem `SECURITY DEFINER` ampla. |
| `001`/`002..010` | byte-a-byte; 0 `ALTER`, `DROP`, backfill, `DELETE FROM`, `TRUNCATE`, tabela de tenant/convite | D-03/D-05 (`PRD.md:140`; `ADR.md:64`); perfil/tenant no control plane. |

### 5.3 Interface congelada — contrato v1 aditivo

Nenhum schema existente é editado; toda mudança incompatível vai para v2 (`v1/index.ts:3-7`). Rotas abaixo são **forma planejada** da borda `cliente`, sujeita a HITL de implementação; nenhuma é proveniente de provedor externo.

| Operação | Rota planejada | Request (`strictObject`) | Sucesso | Erros nomeados |
|---|---|---|---|---|
| Signup invite-only | `POST /auth/signup` | `email`, `password`, `kind`, `document`, DVs validados na borda; **0** `sub`, `user_id`, `tenant_id`, `perfil` | 201 envelope `version: v1` sem token | 400 para payload inválido; convite ausente ou e-mail duplicata ⇒ **201 genérico**, sem PII, sem escrita e sem enumeração (adendo 2026-12-06, `core.ts:310-313`) |
| Solicitar recuperação | `POST /auth/recovery/request` | `email` | **202** envelope fixo, sem token e sem distinção de existência | 400 `email`; 429 com `field`/`Retry-After` |
| Introspectar intenção do fragmento | `POST /auth/recovery/introspect` | `token` opaco (via body, nunca query) | 200 `intentId`, `origem`, `expiraEm`; **sem access/refresh** | 400/401/410 nomeado; `/link-expirado?motivo=` |
| Consultar estágio de senha | `GET /auth/password/intent` | `intentId` (cookie `pendingAuthIntent`, sem token cru) | 200 `origem`, `estado`, `expiraEm` | 401/410 sem PII |
| Definir senha | `POST /auth/password/set` | `intentId`, `token`, `password` (code points) | 200 `version: v1`; consome token, troca hash, revoga famílias do `sub`, limpa intenção; **sem sessão** | 400 campo; 401/410 link inválido/consumido/expirado |
| Trocar senha autenticada | `POST /auth/password/change` | `currentPassword`, `password` | 200 `version: v1`; revoga famílias do dono | 400 campo; 401 senha atual inválida; 429 |

**Campos proibidos em todo request** (`strictObject` devolve 400 nomeando o campo, nada persistido): `user_id`, `userId`, `sub`, `tenant_id`, `role`, `accessToken`, `refreshToken` (salvo no refresh legado), `intentId` em `POST /auth/signup`, e qualquer campo de perfil/tenant. Nenhum envelope devolve token, e-mail de outro dono, `sub` em erro ou detalhe de banco. A resposta 202 de solicitação é idêntica para e-mail existente e inexistente, inclusive tempo de resposta (`RESEARCH.md:104,147`; OWASP 2026-12-06).

### 5.4 Estágio de senha — substituta nomeada, sem janela sem guarda

| Elemento | Legado | Substituta nomeada | Regra de transição |
|---|---|---|---|
| Cookie | `pendingPasswordSetup` (`sub:origem`, TTL 8 h; `pending-password-setup.ts:9-11`) | `pendingAuthIntent` (`sub:origem:intentId`, TTL ≤ 15 min, **sem token cru**) | escrito no **mesmo handler** em que `POST /auth/recovery/introspect` confirma a intenção; o legado só é limpo quando a substituta já estiver gravada e validável |
| Estado no servidor | sessão Supabase via `setSession` (`auth-hash-bootstrap.ts:28-41`) | `cliente.auth_password_intents` (estado, origem, expiração, consumo) + `auth_recovery_tokens` (hash do opaco) | autoridade é o estado do banco; cookie é apenas ponteiro de UX, nunca prova de posse |
| Guard de navegação | `RequireSession` lê `hasPendingPasswordSetupFor(document.cookie, user.id)` (`guards.tsx:138-144`) | mesmo guard lê `pendingAuthIntent` e valida `GET /auth/password/intent`; se a intenção estiver ativa, redireciona para `/definir-senha?origem=` | nenhum commit deixa os dois guardas desligados ao mesmo tempo; se a prova em memória faltar após reload, a tela mantém o guard e pede reabertura do link |
| `SetPasswordPage` | `supabase.auth.getSession()` (`SetPasswordPage.tsx:69-77`) | `GET /auth/password/intent` no mesmo efeito, com `checking|present|absent` inalterado | `absent` ⇒ `/link-expirado?motivo=sem-sessao`; `?retorno=` continua só no convite |
| Consumo | `supabase.auth.updateUser` (`:110`) | `POST /auth/password/set` atômico: hash da senha + `estado=usado` + `consumido_em` + revogação de famílias + limpeza da intenção | 0 access/refresh emitidos; login normal depois; limpeza do cookie só após 200 |

> A prova do link (token cru) fica em memória no móduto frontend `auth-intent-session` — nunca em cookie, storage ou URL persistida; `replaceState` continua acontecendo antes de qualquer navegação (`auth-hash-bootstrap.ts:10-13,23-24`). Sem prova em memória, a intenção pode estar ativa no servidor, mas `POST /auth/password/set` falha fechado e a tela orienta reabrir o link. Isso fecha a janela sem guarda sem transformar o cookie em credencial.

### 5.5 Concorrência e consistência

| Alvo | Estratégia | Fonte |
|---|---|---|
| Consumo do token | `UPDATE ... WHERE estado='ativo' AND expira_em > now() RETURNING` na mesma transação do `UPDATE cliente.credenciais`; reuso ⇒ 410 e nenhuma escrita de senha | padrão de `refresh-service.ts:88-95`; OWASP 2026-12-06 |
| Troca autenticada | `verifyPassword` antes do `hashPassword`; revogação de famílias na mesma transação da troca | `password-hasher.ts:67-75`; D-04 (`ADR.md:64`) |
| Recuperação | revogação de **todas** as famílias de refresh do `sub` após sucesso em `POST /auth/password/set` | D-04 + OWASP (invalidar sessões após comprometimento) |
| Convite | checagem de pré-convite pela RPC legada `public.admin_resolve_invited_user(p_email)` via `service_role` no backend antes de qualquer INSERT em `credenciais`; 0 `supabase.auth` no cliente; 0 compensação por `deleteUser` | D-03; Q-02 decidida 2026-12-06; `RESEARCH.md:161-171` |
| Enumeração | resposta e tempo uniformes na solicitação; throttle na rota pública sem número inventado | RF-04; OWASP 2026-12-06; `login-throttle.ts` como padrão de mecanismo |
| Paridade de golden | fixture atual cobre só `/auth/check` e `/contracts/validate`; D-06 **BLOQUEADO** até baseline dos três fluxos | `RESEARCH.md:256,324`; `ADR.md:162` |

---

## 6. Event Model, Integrations & Messaging Isolation

**N/A — com motivo**: o ADR não registra evento de domínio, tópico, fila, outbox, broker ou RPC nova (`ADR.md:134`). A entrega do link é uma **porta síncrona configurável** (`DeliveryPort`) chamada pela rota Nest; o adaptador fake/dev decidido por Q-01 registra o link em `harness/` para o smoke; envio real de e-mail é dívida de ADR próprio. RPCs e serviços Supabase legados permanecem intocados (`PRD.md:140-144`). Nenhum consumidor muda de origem nesta fatia fora dos três fluxos nomeados.

---

## 7. Invariants & Property-Based Testing (PBT)

### 7.1 Invariantes de entidade / contrato

| Entidade | Propriedade (invariante) | Verificação executável |
|---|---|---|
| Contrato v1 | envelopes `strictObject` com `version: v1`; `user_id`/`sub`/`tenant_id`/perfil rejeitados nomeando o campo; nenhum schema existente editado | spec de contrato + `git diff` sem edição de schemas existentes (RF-01) |
| Signup | só e-mail pré-convidado cria `cliente.credenciais`; 0 perfil/tenant no `CLIENTE_DB` | spec de convite ausente e presente; 0 INSERT fora de `credenciais` (RF-02) |
| Recuperação | 202 idêntico em corpo/tempo; token ausente do body; porta chamada exatamente 1 vez por solicitação | spec HTTP com fake de entrega + comparação de corpo (RF-03) |
| Token | hash SHA-256; opaco não-JWT; coluna `token_hash` sem valor cru; TTL 15 min; transição atômica e reuso fechado | spec de migration + spec de consumo/reuso (RF-04/RF-05) |
| Estágio | `pendingAuthIntent` contém `sub:origem:intentId` sem token; intenção ativa no servidor antes de o cookie ser escrito; guard contínuo | specs de `auth-hash-bootstrap`, `pending-password-setup` e `RequireSession` (RF-05) |
| Senha | 15 code points, sem composição, Unicode/espaço aceitos, teto ≥64; `min(6)` removido; unidade única em form/contrato/hasher | spec de fronteiras 14/15/64 e Unicode + varredura de `min(6)` (RF-09) |
| Sessão | scrypt `2^17/8/1`; refresh hash-only com rotação/revogação; access só em memória; 1 refresh em 401 | spec de invariantes + varredura literal (RF-10) |
| Segurança | dono de `Principal.sub`, `set_config` por transação, 0 `auth.uid()`, 0 afirmação de isolamento em produção, golden `BLOQUEADO`, R-G declarado | spec de 2 donos + handoff rotulado (NFR-01) |

### 7.2 Invariantes de workflow

- **TDD**: todo ticket escreve e roda o teste antes da implementação; nenhum teste é removido sem substituta nomeada (`TASKS.md` §4).
- **HITL**: Q-01/Q-02 decididas em 2026-12-06 desbloqueiam RF-02/RF-03; branch, PR, merge e promoção de status são eventos humanos (`ADR.md:17-19,160-176`).
- **Interface congelada**: rota, envelope, TTL, regra de senha ou provedor divergentes exigem novo ADR com `superseded-by` ou adendo no índice (`ADR.md:132-134`).
- **Fail-closed**: convite ausente ou e-mail duplicata ⇒ 201 genérico, sem PII, sem escrita e sem enumeração (adendo 2026-12-06); tamanho de senha inválido ⇒ 400 antes do scrypt; token reusado/expirado ⇒ 410 sem troca de senha; 401 persistente ⇒ limpeza da sessão.
- **Dono e E2**: `Principal.sub` no backend; prova local rotulada E1; nenhuma frase de isolamento em produção antes de E2 (`ADR.md:192-196`).
- **Rollback aditivo**: desativar rotas e reverter telas sem deletar substituta, contrato, migration ou dado (`ADR.md:198-200`).
- **Divergências declaradas**: golden BLOQUEADO, R-G, E2, `brain_read`, 4 regras de senha e redação §16 não são reescritas por implementação silenciosa.

### 7.3 Restrições de geração (dados de teste)

| Campo | Tipo | Restrição | Objetivo / fonte |
|---|---|---|---|
| `password` | string | `[...password].length` (code points) entre 15 e ≥64; Unicode/espaço aceitos; 14 e 65 na borda | NIST SP 800-63B-4, 2026-12-06; D-09 |
| `token` de recuperação | string | opaco CSPRNG, não-JWT (sem 3 segmentos); hash SHA-256 no DB | `refresh-service.ts:28-34`; D-05 |
| `intentId` | uuid | único por intenção; sem token cru no cookie | substituta nomeada §5.4 |
| `expira_em` | timestamptz | `criado_em + 15 minutos` | D-05 (`ADR.md:64`) |
| `estado` | enum | `ativo|usado|revogado`; transição só de `ativo` | padrão de `001_cliente_auth.sql:31` |
| Campos proibidos | — | ausentes em request; `strictObject` rejeita e nomeia | `v1/index.ts:20-24`; `ADR.md:132-134` |

---

## 8. Requisitos Funcionais e Não Funcionais (rastreáveis ao ADR/PRD/RESEARCH)

### 8.1 Requisitos Funcionais

| ID | Origem (ADR/PRD/RESEARCH) | Requisito | Evidência executável |
|---|---|---|---|
| **RF-01** | `ADR.md:56-62,132-134`; `PRD.md:118,179`; `v1/index.ts:3-24,328-357`; `RESEARCH.md:130-137` | Acrescentar ao contrato v1 `strictObject` os schemas dos três fluxos e da intenção (signup, solicitação, introspecção, consulta, definição, troca, envelopes 202/erro), com `version: v1`, sem `user_id`/`sub`/`tenant_id`/perfil e sem edição de schema existente | spec de contrato: rejeição nomeada de campo de dono; `git diff` mostra só adições em `v1/index.ts` e reexport em `frontend/src/contract/v1.ts` |
| **RF-02** | `ADR.md:56-62,146-152`; `PRD.md:116,177`; `PRD.md:269`; `RESEARCH.md:159-171` | Registrar rota de signup **invite-only** no app `cliente`: valida convite pela RPC legada `public.admin_resolve_invited_user(p_email)` via `service_role` **no backend** (`0080:10,77`), cria só `cliente.credenciais`, perfil/tenant no control plane; convite ausente ou e-mail duplicata ⇒ **201 genérico** sem PII, sem escrita e sem enumeração; 0 `supabase.auth` no cliente; 0 RPC/DSN/role/tabela de convite inventada; desbloqueada por Q-02 e pelo adendo de 201 | `grep -rn "signup" backend/apps/cliente/src/auth/ backend/apps/cliente/src/app.module.ts`; spec com convite ausente/duplicata ⇒ 201 idêntico e 0 INSERT; RPC chamada no backend e 0 `supabase.auth` no cliente |
| **RF-03** | `ADR.md:56-62`; `PRD.md:119,180`; `RESEARCH.md:145-157`; OWASP 2026-12-06 | Solicitação de recuperação na borda: **202 uniforme** em corpo e tempo para e-mail existente/inexistente, sem token no body; envio delegado a porta configurável (`DeliveryPort`) com adaptador **fake/dev** que registra o link em `harness/` para o smoke; envio real de e-mail como dívida de ADR próprio; throttle sem número inventado | spec HTTP com e-mail existente e inexistente ⇒ corpos idênticos; fake registra 1 chamada e 1 artefato em `harness/`; nenhum provedor/URL/DSN no diff |
| **RF-04** | `ADR.md:64,131-134`; `PRD.md:120,181`; `RESEARCH.md:187-199,226-240`; `001_cliente_auth.sql:25-33,89-102` | Migration aditiva `011_cliente_auth_flows.sql` com `cliente.auth_password_intents` e `cliente.auth_recovery_tokens`: token opaco, hash SHA-256, TTL **15 minutos**, estados, índice e RLS/GUC; função estreita de leitura por hash sem sessão; `001`/`002..010` byte-a-byte, 0 backfill | spec de migration com `pg_constraint`/`pg_indexes` e `git diff -- backend/migrations/001* 002* ... 010*` vazio; `SECURITY DEFINER` com `search_path` fixo e `REVOKE ALL` |
| **RF-05** | `ADR.md:64,131-134`; `PRD.md:120-121,181-182`; `auth-hash-intent.ts:43-82`; `auth-hash-bootstrap.ts:10-41`; `pending-password-setup.ts:9-11`; `guards.tsx:138-144` | Ponte do fragmento e estágio de senha: classificar token de recuperação sem `access_token`/`refresh_token`; `replaceState` antes de navegação; `POST /auth/recovery/introspect` valida e grava intenção; substituta nomeada `pendingAuthIntent` substitui `pendingPasswordSetup` no mesmo handler, sem janela sem guarda; prova do link só em memória | specs de `auth-hash-intent`, `auth-hash-bootstrap`, `auth-intent-session` e `guards`; `grep` ⇒ 0 `supabase.auth.setSession`; 0 access em storage/cookie |
| **RF-06** | `ADR.md:64`; `PRD.md:121,182`; `SetPasswordPage.tsx:56-61,63-81,107-173`; `RESEARCH.md:239-240` | `SetPasswordPage` redimida senha via `POST /auth/password/set`, preservando `?origem=convite|recuperacao`, títulos e `?retorno=` só no convite; consumo atômico com revogação do token e limpeza da intenção; **sem emissão de sessão**, login normal depois | spec da página: `checking|present|absent` preservado, 0 `supabase.auth`, convite com `retorno` saneado e recuperação sem `retorno`; spec HTTP de consumo/reuso |
| **RF-07** | `ADR.md:64`; `PRD.md:122,183`; `RESEARCH.md:173-185`; `password-hasher.ts:67-75`; `auth.controller.ts:31-74` | Tela pública mínima **nova** fora de `frontend/src/internal/**`, com `fetchWithAuth`, rota guardada no Nest, re-verificação da senha atual por `verifyPassword` no backend, dono por `Principal.sub`, 0 diff em `internal/**` | spec da tela com senha certa/errada; `grep -rn "verifyPassword"` na borda; `git diff -- frontend/src/internal/` vazio |
| **RF-08** | `ADR.md:64`; `PRD.md:122,270`; `RESEARCH.md:183-185`; `refresh-service.ts:170-183` | Revogar famílias de refresh do `sub` após troca autenticada **e** após recuperação bem-sucedida, preservando `revokeFamily` atual, rotação atômica e detecção de reuso | spec de revogação pós-troca e pós-recuperação; teste de reuso de refresh ⇒ 401; parâmetros/formato do hash inalterados |
| **RF-09** | `ADR.md:64`; `PRD.md:154,275`; `SignupForm.tsx:156-159`; `v1/index.ts:31-34`; `password-hasher.ts:4,54-57`; `SetPasswordPage.tsx:86-90`; NIST 2026-12-06 | Unificar política em **15 caracteres (code points)**, sem composição, Unicode/espaço aceitos, máximo ≥64, transição para contas 12..14; remover `min(6)`; uma única unidade em form, contrato, hasher e tela | spec de fronteiras 14/15/64, Unicode e espaço; `grep -rn "min(6)\|byteLength" ...` ⇒ 0; contagem por code point em todas as camadas |
| **RF-10** | `ADR.md:132-134`; `PRD.md:123,184`; `password-hasher.ts:3-12`; `refresh-service.ts:28-183`; `session.ts:46-105,252-267` | Preservar scrypt `2^17/8/1` com `maxmem` 256 MiB, refresh opaco SHA-256 com rotação/revogação de família e access só em memória com espelho do refresh; `fetchWithAuth` com 1 refresh em 401 | spec de invariantes + `grep` de parâmetros; varredura de storage/cookie ⇒ 0 access; teste de reuso de refresh |
| **RF-11** | `ADR.md:64,118-129`; `PRD.md:124,185`; `SignupForm.tsx:245-277`; `forgot-password-form.tsx:57-70,106-114`; `SetPasswordPage.tsx:199-207` | Erros nomeados sem PII/token: 400/429 com `field`/`version: v1`, 202 uniforme, chaves i18n `auth.*`/`tenant.*`, `role="alert"`, alvos ≥44px, 375/1280, nenhum literal/hex novo | spec da tela com 400/429 forçados; varredura de log e mensagens; i18n sem chave nova inventada |
| **RF-12** | `ADR.md:56-68,131-134`; `PRD.md:125,186`; `RESEARCH.md:99-109`; `session.ts:252-267` | Cutover do frontend: 5 chamadas → 0 nos quatro pontos, clients HTTP via `fetchWithAuth`, fachadas/telas mantendo CPF/CNPJ e convite/recuperação; comentário em `auth-hash-intent.ts:8` reescrito; legado congelado até substituta existir | `grep -rn "supabase.auth\|supabase.functions" frontend/src/components/auth frontend/src/components/shadcn/auth frontend/src/boot frontend/src/pages/SetPasswordPage.tsx frontend/src/lib/auth-hash-intent.ts` ⇒ 0; specs dos clients |
| **RF-13** | `ADR.md:118-129`; `PRD.md:126,187,237-243`; `RESEARCH.md:255-259`; regra `checklist-fechamento-fatia-migracao` | Smoke **na tela**: signup→login, recuperação→`SetPasswordPage`→login com nova senha, troca autenticada com senha certa/errada; 0 401 em página limpa; console limpo; 375/1280; checklist de 6 itens marcado com execução; QA reexecuta após integração | browser em `http://localhost:5173` via `scripts/start-dev.sh`/`scripts/migrate-dev.sh`; checklist em `PRD.md:237-243` marcado; D-07 sem data inventada |
| **NFR-01** | `ADR.md:192-196`; `PRD.md:128,189,258`; `RESEARCH.md:244-260`; `001_cliente_auth.sql:47-87` | Dono exclusivo de `Principal.sub` com GUC por transação e RLS `FORCE`; 0 `auth.uid()`/tenant em payload; **0 afirmação de isolamento em produção** (E2 aberto); golden D-06 BLOQUEADO (fixture só `/auth/check`+`/contracts/validate`); R-G em `accounts.service.ts:217,252` declarado sem prometer M2 | spec de 2 donos; `rg "auth.uid()\|tenant_id"` ⇒ 0 em payload; handoff com rótulos E1/E2/BLOQUEADO/R-G |
| **NFR-02** | `ADR.md:134,198-200`; `PRD.md:136-144`; `RESEARCH.md:93,161` | Rollback aditivo e fronteira fechada: fora `internal/**`, quota/tenant/PSP, migrations `002..010`, provedor de e-mail, URL/DSN/RPC inventados; 0 `DROP`/`DELETE`/backfill; substituta nomeada antes de limpar legado | `git diff` nos paths proibidos vazio; handoff registra Q-01/Q-02 decididas em 2026-12-06, envio real como dívida de ADR próprio e rollback sem corte de dados |
| **NFR-03** | `ADR.md:118-129,160-174`; `PRD.md:188,190`; `harness.config.json` | Qualidade e rastreabilidade: `check-adr.mjs` 37/37; `runPrdChecks` PRD-01/ADR-01/ADR-02 PASS; spec-gate 9/9 e tasks-gate 9/9; backend `test:run`/gate/typecheck/build 0 e raiz `test:run`/typecheck/`check:internal` 0 após execução; nenhum resultado reivindicado sem execução | comandos de §8.3/§9; 0 falhas **após execução**; Q-01/Q-02 decididas e demais divergências no handoff |

### 8.2 BDD por requisito (sucesso / falha / borda)

| Req. | Sucesso | Falha | Borda |
|---|---|---|---|
| RF-01 | Envelopes v1 aditivos parseiam; campo extra de dono ⇒ 400 nomeando | Schema existente editado ou `version` ausente ⇒ falha | Reexport em `frontend/src/contract/v1.ts` sem duplicata; v2 não aberto |
| RF-02 | Convite confirmado ⇒ 201 e só `cliente.credenciais` escrita | Sem convite ou duplicata ⇒ **201 genérico idêntico**, sem PII e 0 escrita; RPC chamada no cliente com `supabase.auth` ⇒ falha | Nenhuma tabela/RPC/DSN de convite nova no diff; RPC legada via `service_role` no backend; perfil/tenant intocados |
| RF-03 | E-mails existente e inexistente ⇒ 202 idêntico; fake recebe 1 chamada | Token no body, corpo divergente ou provedor/URL/DSN no diff ⇒ falha; artefato ausente em `harness/` ⇒ falha | 429 com `field`/`Retry-After`; tempo uniforme; 0 `Host` header na URL |
| RF-04 | Migration aplica com TTL 15 min, hash único, RLS e índice | `001`/`002..010` alterados, token em claro ou TTL divergente ⇒ falha | 2ª aplicação idempotente; leitura por hash sem sessão via função estreita (P-R3) |
| RF-05 | Fragmento lido, URL reescrita, intenção ativa e cookie substituto gravados no mesmo handler | `setSession`, access em storage ou janela sem guarda ⇒ falha | Reload sem prova em memória mantém guard e pede reabertura do link |
| RF-06 | `SetPasswordPage` redefine senha, consome token e limpa intenção; login normal depois | `supabase.auth`, sessão emitida no consumo ou `?retorno=` na recuperação ⇒ falha | Convite com `retorno` saneado; recuperação cai em `/` |
| RF-07 | Tela nova fora de `internal/**`; senha certa ⇒ 200; errada ⇒ erro nomeado | `verifyPassword` ausente ou diff em `internal/**` ⇒ falha | Dono de `Principal.sub`; 401 persistente limpa sessão |
| RF-08 | Famílias revogadas após troca e recuperação | Família sobrevive ou parâmetros scrypt/refresh mudam ⇒ falha | Reuso de refresh ⇒ 401 e família revogada; logout segue idempotente |
| RF-09 | 15/64 code points aceitos, Unicode/espaço OK, 14/65 rejeitados | `min(6)`, bytes ou UTF-16 como unidade ⇒ falha | Contas 12..14 entram na transição; 0 regras de composição inventadas |
| RF-10 | Parâmetros e formato inalterados; access só em memória; 1 refresh em 401 | scrypt mudado, token em storage ou 2 refresh ⇒ falha | 401 transitório preserva sessão; persistente limpa |
| RF-11 | Toast mostra chave `auth.*`; 0 PII/token em log e mensagem | Erro cru, chave ausente ou literal novo ⇒ falha | 375/1280 e `role="alert"` preservados |
| RF-12 | 0 `supabase.auth`/functions nos fluxos; clients com `fetchWithAuth` | Chamada legada restante ou header manual ⇒ falha | Comentário em `auth-hash-intent.ts:8` reescrito; legado preservado até substituta |
| RF-13 | 3 fluxos completam na tela, 0 401, checklist marcado, QA reexecuta | Fetch cru, 401 persistente ou checklist marcado sem execução ⇒ falha | 375/1280; D-07 sem data; 0 afirmação de isolamento |
| NFR-01 | A não vê dados de B; GUC na transação; handoff rotula E1/E2/golden/R-G | `auth.uid()`, frase de isolamento ou 0 divergência afirmada ⇒ falha | ownership é 404; golden segue BLOQUEADO |
| NFR-02 | Diff só nos paths da ADR; rollback preserva substituta e dados | Toque em `internal/**`, quota/tenant/PSP ou `002..010` ⇒ falha | 0 provedor/URL/DSN/RPC inventado; nenhum `DROP`/DELETE |
| NFR-03 | Checks 37/37, 9/9 e gates verdes **após execução** | Resultado reivindicado sem execução ou gate FAIL ⇒ falha | Q-01/Q-02 decididas; dívida de envio real com dono de ADR próprio; nenhuma data de release inventada |

### 8.3 Aceite executável (comando + saída esperada)

> **Nenhum comando de RF/NFR foi executado neste batch.** Os comandos reproduzem `PRD.md:177-190` e `ADR.md:118-129` como **critérios de aceite da fatia**. Arquivos ainda inexistentes são alvos planejados, não fatos.

| Req. | Comando | Saída esperada (após execução pelos agentes responsáveis) |
|---|---|---|
| RF-01 | `grep -n "strictObject\|version: 'v1'\|user_id\|tenant_id" backend/libs/shared-contracts/src/v1/index.ts frontend/src/contract/v1.ts` + spec de contrato | Só adições; `version: v1`; `user_id`/`sub`/`tenant_id` no request ⇒ 400 nomeando o campo; 0 schema existente editado |
| RF-02 | `grep -rn "signup" backend/apps/cliente/src/auth/ backend/apps/cliente/src/app.module.ts` + spec de convite | Rota registrada; sem convite/duplicata ⇒ 201 idêntico e 0 INSERT; RPC legada via `service_role` no backend e 0 `supabase.auth` no cliente; handoff registra Q-02 decidida 2026-12-06 e o adendo 201 |
| RF-03 | `grep -rn "resetPasswordForEmail\|DeliveryPort" frontend/src/components/shadcn/auth/forgot-password-form.tsx backend/apps/cliente/src/auth/` + spec HTTP | 0 `resetPasswordForEmail`; 202 idêntico; token ausente do body; 1 chamada ao fake e 1 artefato em `harness/`; 0 provedor/URL/DSN escrito (Q-01 decidida) |
| RF-04 | `grep -n "auth_password_intents\|auth_recovery_tokens\|interval '15 minutes'\|SHA256" backend/migrations/011_cliente_auth_flows.sql` + spec de migration | Tabelas com TTL de 15 min, hash único, RLS/GUC, função estreita; `git diff` vazio em `001`/`002..010`; 0 backfill |
| RF-05 | `grep -rn "supabase.auth\|setSession\|replaceState\|pendingAuthIntent\|pendingPasswordSetup" frontend/src/boot/ frontend/src/lib/auth-hash-intent.ts frontend/src/lib/auth-intent-session.ts frontend/src/lib/pending-password-setup.ts frontend/src/routes/guards.tsx` + specs | 0 `supabase.auth`/`setSession`; `replaceState` antes de navegar; substituta gravada no mesmo handler; 0 janela sem guarda |
| RF-06 | `grep -rn "supabase.auth\|updateUser\|origem\|retorno" frontend/src/pages/SetPasswordPage.tsx` + spec HTTP | 0 `supabase.auth`; convite/recuperação e `?retorno=` intactos; consumo atômico; sem sessão emitida |
| RF-07 | `grep -rn "verifyPassword\|currentPassword\|fetchWithAuth" backend/apps/cliente/src/auth/ frontend/src/pages/` + spec da tela | Rota guardada; senha certa ⇒ 200, errada ⇒ erro nomeado; `git diff -- frontend/src/internal/` vazio |
| RF-08 | `grep -rn "revokeFamil" backend/apps/cliente/src/auth/` + spec de revogação | Revogação após troca e recuperação; reuso ⇒ 401; scrypt/rotação/formato inalterados |
| RF-09 | `grep -rn "min(6)\|byteLength\|MIN_PASSWORD_LENGTH" frontend/src/components/auth/SignupForm.tsx frontend/src/pages/SetPasswordPage.tsx backend/apps/cliente/src/auth/password-hasher.ts backend/libs/shared-contracts/src/v1/index.ts` + spec de limites | 0 `min(6)`; contagem por code point nos 4 pontos; 14/15/64/65 nos limites; Unicode/espaço aceitos |
| RF-10 | `grep -rn "scrypt\|maxmem\|sha256\|revokeFamily\|REFRESH_STORAGE_KEY" backend/apps/cliente/src/auth/ frontend/src/session/session.ts` + specs | Parâmetros inalterados; 0 access em storage/cookie; 1 refresh em 401 |
| RF-11 | `grep -rn "auth.signup\|auth.forgot\|auth.setPassword\|auth.linkError\|role=\"alert\"" frontend/src/components/auth/ frontend/src/components/shadcn/auth/ frontend/src/pages/SetPasswordPage.tsx` + spec da tela | Chaves mantidas, 0 literal/hex novo, 0 PII/token em log ou toast, alvos ≥44px |
| RF-12 | `grep -rn "supabase.auth\|supabase.functions\|fetchWithAuth" frontend/src/components/auth/ frontend/src/components/shadcn/auth/ frontend/src/boot/ frontend/src/pages/SetPasswordPage.tsx frontend/src/lib/auth-hash-intent.ts` | 0 chamada legada nos fluxos; `fetchWithAuth` presente; comentário em `auth-hash-intent.ts:8` reescrito |
| RF-13 | `bash scripts/start-dev.sh` + `bash scripts/migrate-dev.sh` + browser em `http://localhost:5173`: signup→login, recuperação→definir senha→login, troca certa/errada | 0 401 em página limpa; console limpo; 375/1280; checklist de 6 itens em `PRD.md:237-243` marcado com execução; QA reexecutado |
| NFR-01 | `rg "auth.uid()\|tenant_id" backend/apps/cliente/src/auth/ frontend/src/components/auth/ frontend/src/pages/SetPasswordPage.tsx` + spec de 2 donos | 0 em payload; A não vê dados de B; handoff rotula E1, E2 aberto, golden `BLOQUEADO`, R-G em `accounts.service.ts:217,252` |
| NFR-02 | `git diff -- frontend/src/internal/ backend/migrations/002* backend/migrations/003* ... backend/migrations/010*` + varredura de provedor/DSN | 0 diff nos paths proibidos; 0 provedor/URL/DSN/RPC inventado; rollback aditivo documentado |
| NFR-03 | `node .agents/skills/adr-authoring/scripts/check-adr.mjs .spec/prd/auth-flows-nest/ADRs/ADR-001-auth-flows-nest/ADR.md` + `node -e "import('./.opencode/plugins/lib/prd-adr-pipeline/checks.mjs').then(m=>process.stdout.write(JSON.stringify(m.runPrdChecks(process.cwd()))))"` + backend `npm run test:run`/`test:gate`/`typecheck`/`build` + raiz `npm run test:run`/`typecheck`/`check:internal` | 37/37; `ok=true` com PRD-01/ADR-01/ADR-02 PASS; spec-gate 9/9 e tasks-gate 9/9; 0 falhas após execução; Q-01/Q-02 decididas e demais divergências no handoff |

### 8.4 Rastreabilidade SPEC → TASKS

| Requisito da SPEC | Task ID em `TASKS.md` | Seção da task |
|---|---|---|
| RF-01 | RF-01 | `### RF-01 — Contrato v1 aditivo dos três fluxos e da intenção` |
| RF-02 | RF-02 | `### RF-02 — Signup invite-only na borda Nest` |
| RF-03 | RF-03 | `### RF-03 — Solicitação 202 uniforme e porta de entrega` |
| RF-04 | RF-04 | `### RF-04 — Token opaco, DDL aditiva 011 e TTL de 15 minutos` |
| RF-05 | RF-05 | `### RF-05 — Ponte do fragmento e substituta pendingAuthIntent` |
| RF-06 | RF-06 | `### RF-06 — SetPasswordPage via borda Nest sem sessão` |
| RF-07 | RF-07 | `### RF-07 — Tela pública de troca com verifyPassword` |
| RF-08 | RF-08 | `### RF-08 — Revogação de famílias após troca e recuperação` |
| RF-09 | RF-09 | `### RF-09 — Política de 15 code points em quatro camadas` |
| RF-10 | RF-10 | `### RF-10 — Invariantes de scrypt, refresh e access em memória` |
| RF-11 | RF-11 | `### RF-11 — Erros nomeados, i18n e a11y` |
| RF-12 | RF-12 | `### RF-12 — Cutover do frontend para clients HTTP` |
| RF-13 | RF-13 | `### RF-13 — Smoke dos três fluxos na tela e QA` |
| NFR-01 | NFR-01 | `### NFR-01 — Dono, C2, E2 aberto, golden e R-G` |
| NFR-02 | NFR-02 | `### NFR-02 — Rollback aditivo e fronteira fechada` |
| NFR-03 | NFR-03 | `### NFR-03 — Gates, checks e HITL bloqueantes` |

> **1:1 estrito**: 16 requisitos (`RF-01..RF-13` + `NFR-01..NFR-03`) ↔ 16 IDs na tabela de sprint ↔ 16 seções `### <ID> — <título>` no `TASKS.md`. Nenhum ID inventado além do rastreio do ADR.

---

## 9. Test Strategy

| Camada | O que cobre | Comando canônico | Gate |
|---|---|---|---|
| Contrato v1 | envelopes aditivos, `strictObject`, campos proibidos, 202 uniforme | `npm run test:run -- libs/shared-contracts/src/v1/__tests__/auth-flows-contract.spec.ts` | RF-01 |
| Signup/convite | RPC legada de convite via `service_role` no backend (Q-02 decidida), só `credenciais`, 0 `supabase.auth` no cliente, 0 perfil/tenant | `npm run test:run -- apps/cliente/test/auth-signup-invite.spec.ts` | RF-02 |
| Solicitação/entrega | 202 idêntico, token fora do body, fake da porta, throttle | `npm run test:run -- apps/cliente/test/auth-recovery-request.spec.ts` | RF-03 |
| Migration/DDL | `011` com TTL 15 min, hash, RLS, índice; `001`/`002..010` byte-a-byte | `npm run test:run -- apps/cliente/test/auth-recovery-token.spec.ts` | RF-04, NFR-02 |
| Ponte/estágio | fragmento, `replaceState`, intenção ativa antes do cookie, guard contínuo | `npm run test:run -- frontend/src/boot/auth-hash-bootstrap.spec.ts frontend/src/lib/auth-intent-session.spec.ts frontend/src/lib/pending-password-setup.spec.ts` | RF-05 |
| Definir senha | `SetPasswordPage` sem Supabase, convite/recuperação, consumo atômico | `npm run test:run -- frontend/src/pages/set-password-page.spec.tsx apps/cliente/test/auth-password-set.spec.ts` | RF-06 |
| Troca/revogação | `verifyPassword`, senha certa/errada, famílias após troca e recuperação | `npm run test:run -- apps/cliente/test/auth-password-change.spec.ts apps/cliente/test/auth-refresh-family.spec.ts` | RF-07, RF-08 |
| Política de senha | 15 code points, 14/15/64/65, Unicode/espaço, 0 `min(6)` | `npm run test:run -- apps/cliente/test/auth-password-policy.spec.ts frontend/src/components/auth/signup-form.spec.tsx` | RF-09 |
| Invariantes de sessão | scrypt `2^17/8/1`, refresh hash-only, access em memória, 1 refresh em 401 | `npm run test:run -- apps/cliente/test/auth-session-invariants.spec.ts` | RF-10 |
| Frontend/cutover/i18n | clients com `fetchWithAuth`, 0 Supabase nos fluxos, chaves e a11y | `npm run test:run -- frontend/src/components/shadcn/auth/forgot-password-form.test.tsx frontend/src/pages/` | RF-11, RF-12 |
| Smoke browser | 3 fluxos na tela, 0 401, console limpo, 375/1280, QA reexecutado | `bash scripts/start-dev.sh` + `bash scripts/migrate-dev.sh` + browser | RF-13, NFR-03 |
| Varredura literal | 0 `supabase.auth`, 0 token em log, 0 `auth.uid()`, 0 diff em `internal/**`/migrations fechadas | `rg`/`grep`/`git diff` nos paths de §8.3 | RF-05, RF-10, NFR-01, NFR-02 |
| Estrutural PRD/ADR | presença, 1:1, `unit: adr`, marcador de escopo, 37/37, gates 9/9 | comandos de NFR-03 em §8.3 | NFR-03 (não é RF) |

**Ordem obrigatória por ticket**: escrever o teste (falhando ou congelando o comportamento atual) → só então tocar em implementação, migration ou contrato. Nenhum resultado é reivindicado como PASS neste batch. Golden D-06 segue BLOQUEADO; R-G e E2 seguem declarados e sem promessa de M2/isolamento (`RESEARCH.md:255-259`; `ADR.md:162,192-196`).

---

## 10. Fora desta especificação

`frontend/src/internal/**` e fluxos internos de MFA/recovery codes; quota, tenant, PSP/asaas, assinaturas e webhooks; migrations `002..010` e edição retroativa de `001_cliente_auth.sql`; model/adapter puros; provedor de e-mail concreto, URL de aplicação, DSN, segredo, RPC de convite ou role de provisionamento; envio real de e-mail (dívida de ADR próprio, Q-01 decidida) e RPC de convite nova ou chamada no cliente (Q-02 decidida com RPC legada via `service_role`); golden R1 sem baseline dos três fluxos (D-06), release alvo (D-07) e aprovação técnica do ADR; execução de E2 ou afirmação de isolamento em produção; limpeza do cliente Supabase/Edge/cookie legado sem substituta; inclusão de `supabase.auth` nos fluxos; persistência de access; v2 do contrato; escrita em código, config, estado, Jira, branch real, commit, PR ou merge; números de throttle Performance ou datas inventados. Divergências do RESEARCH são **declaradas**, não corrigidas por edição de artefato alheio (`ADR.md:146-158`).

---

## 11. Delta Specs

**N/A — com motivo**: nenhum documento vivo (`.agents/rules/**`, `AGENTS.md`, `opencode.json`, `harness.config.json`) é alterado. A decisão está em `ADR.md`; esta revisão escreve exclusivamente `SPEC.md` e `TASKS.md` no diretório do ADR. Nenhuma linha de `ADR-INDEX.md` é reescrita; Q-01/Q-02 decididas em 2026-12-06 e registradas no ADR §11/§13, D-06, R-G e E2 seguem abertos.

| Documento | ADDED | MODIFIED | REMOVED |
|---|---|---|---|
| `AGENTS.md` | 0 | 0 | 0 |
| `.agents/rules/**` | 0 | 0 | 0 |

---

## 12. spec-gate — relatório item a item

| # | Item (`asserts/spec-gate.md`) | Veredito | Justificativa |
|---|---|---|---|
| 1.1 | ADRs | ✅ | §1 registra ADR-001 (decisão de fronteira e cinco facetas), RESEARCH/parecer como insumo não aprovador, padrões internos e decisões HITL; fontes `ADR.md:56-68`, `RESEARCH.md:9-30`. |
| 1.2 | DDD Modular | ✅ | §2/§3/§5 separam `public` (`v1/index.ts`), `api` (controllers planejados), `impl` (services/DDL/client) e legado congelado; nenhum objeto de infraestrutura atravessa a borda (`v1/index.ts:3-7`). |
| 1.3 | Segurança/IAM | ✅ | §3/§4: `AuthGuard`, dono de `Principal.sub`, GUC por transação, 401≠403, 404 sem PII, `strictObject`, 202 uniforme, 0 afirmação de isolamento, E2 aberto, golden BLOQUEADO, R-G declarado. `@HasPermission` não existe no stack; equivalente rastreado em RF-01/NFR-01. |
| 2.1 | ERD | ✅ | §5.1 com `credenciais`, `refresh_tokens`, `auth_password_intents`, `auth_recovery_tokens`, `revogacoes` e RPC legada de convite via `service_role` no backend (Q-02 decidida); §5.2 detalha a `011`. |
| 2.2 | Event Registry | N/A — sem evento/fila/outbox/RPC nova/Edge nesta fatia | Motivo em §6 (`ADR.md:134`); a entrega é porta síncrona configurável, não evento; não entra no denominador. |
| 2.3 | Migrations (Java) | N/A — destino TypeScript/Nest + SQL versionado | DDL em `backend/migrations/011_cliente_auth_flows.sql` (planejada), sem Flyway/Liquibase e sem migration escrita neste batch (§5.2/§10). |
| 3.1 | Invariantes de entidade | ✅ | §7.1 tabela com invariantes de contrato, signup, recuperação, token, estágio, senha, sessão e segurança, cada um com verificação executável. |
| 3.2 | Invariantes de workflow | ✅ | §7.2 define TDD, Q-01/Q-02 decididas com desbloqueio, demais HITL, contrato congelado, fail-closed, dono/E2, golden BLOQUEADO, substituta sem janela e rollback aditivo. |
| 3.3 | Test Strategy | ✅ | §9 com comandos por camada, §8.3 com comando + saída por requisito, smoke na tela e varreduras literais; ordem TDD; nenhum resultado reivindicado. |
| 4.1 | Single File | ✅ | Especificação coesa em único `SPEC.md`; `TASKS.md` é artefato separado por contrato do compilador. |
| 4.2 | Domínio claro | ✅ | §2 identifica borda `cliente` (auth) e as telas de signup, recuperação, definição e troca, com control plane e legado Supabase como contexto, não como alvo de reescrita. |

**Cálculo**: aplicáveis = 11 − 2 N/A = **9**; atendidos = **9**; `score = 9/9 × 100 = 100%`. Gaps: **nenhum** (0 🔴/🟠/🟡/🟢). Os 2 N/A têm motivo escrito no próprio item. Check estrutural `runPrdChecks` é relatado no handoff e **não** substitui prova de requisito.

---

## 13. Fontes, premissas e inferências

### 13.1 Locais verificadas (2026-12-06)

| # | Fonte local | Afirmação usada |
|---|---|---|
| L1 | `ADR.md:1-204` | Decisão, drivers, opções, consequências, confirmação, implicações, rastreio, desvios, perguntas, fontes, segurança e rollback. |
| L2 | `PRD.md:17-24,78-89,93-107,114-130,136-144,177-190,237-243,251-275,319-325` | RF/NFR, comandos, BDD, premissas, checklist, segurança, decisões e aprovação §16. |
| L3 | `RESEARCH.md:9-30,43-95,99-137,141-222,226-240,244-296,318-354` | Parecer, 5 chamadas, contrato, DDL, alternativas, modelo de token, riscos, divergências e HITLs. |
| L4 | `frontend/src/components/auth/SignupForm.tsx:11,24-63,100-112,133-164,218-258,279-323` | `supabase.functions.invoke`, DVs, 8..72 bytes, estados e payload. |
| L5 | `frontend/src/components/shadcn/auth/forgot-password-form.tsx:9,50-78,106-114`; `frontend/src/pages/SetPasswordPage.tsx:10,12,42-90,107-173,183-188` | `resetPasswordForEmail`, `getSession`/`updateUser`, `min(6)`, dependência de `internal/**`, `?origem=`/`?retorno=`. |
| L6 | `frontend/src/lib/auth-hash-intent.ts:1-8,43-82`; `frontend/src/boot/auth-hash-bootstrap.ts:1-43`; `frontend/src/lib/pending-password-setup.ts:1-109`; `frontend/src/routes/guards.tsx:138-144` | Ponte do fragmento, ordem `replaceState`, cookie `userId:origem` com TTL 8 h e guard de onboarding. |
| L7 | `backend/apps/cliente/src/auth/public-auth.controller.ts:47-209`; `auth.controller.ts:31-74`; `password-hasher.ts:1-85`; `refresh-service.ts:1-183`; `security-logger.ts:1-55`; `login-throttle.ts:1-95`; `auth.module.ts:1-37`; `cliente-app-role.ts:1-25`; `001_cliente_auth.sql:18-117` | Padrões de envelope, erro nomeado, scrypt, refresh, GUC, RLS, throttle e log fechado. |
| L8 | `backend/libs/shared-contracts/src/v1/index.ts:3-61,328-357,724-787`; `frontend/src/contract/v1.ts`; `frontend/src/session/session.ts:37-105,228-267,324-383` | `strictObject` aditivo, envelopes de sessão, reexport e `fetchWithAuth`. |
| L9 | `backend/apps/cliente/test/golden/auth-before.fixture.json:7-15`; `auth-before.spec.ts:26-35`; `backend/apps/cliente/test/golden/auth-after.spec.ts:32-41` | Golden existente cobre só `/auth/check` e `/contracts/validate` — D-06 BLOQUEADO. |
| L10 | `.spec/prd/budgets-nest/ADRs/ADR-001-budgets-nest/{SPEC,TASKS}.md`; `.spec/archive/20261125-prd-auth-sessao-cliente/ADRs/ADR-001-emissao-sessao-cliente/{SPEC,TASKS}.md` | Formato de gates auditados, rastreabilidade 1:1, convenção de BDD/TDD/DoD e legado de auth. |
| L11 | Jira `AF-6` em Development Ready (citado em `PRD.md:3`, `ADR.md:139`) | Estado do Jira citado, sem escrita neste batch. |
| L12 | `supabase/functions/signup-public/core.ts:310-313`; brain `regras/projetos/atlas-financeiro/auth-flows-signup-201-adendo`; `ADR.md` §16 | 201 genérico para convite pendente/duplicata, nunca 409; adendo do orquestrador em 2026-12-06. |

### 13.2 Premissas abertas, afirmações e inferências

- **Q-01 (DECIDIDA 2026-12-06)**: `DeliveryPort` com adaptador **fake/dev** que registra o link em `harness/` para o smoke; envio real de e-mail é dívida explícita para ADR próprio, sem provedor/URL/DSN inventados (`ADR.md:175`; brain `auth-flows-q01-q02`).
- **Q-02 (DECIDIDA 2026-12-06)**: convite validado pela RPC legada `public.admin_resolve_invited_user(p_email)` via `service_role` **no backend** (`supabase/migrations/0080:10,77`); 0 `supabase.auth` no cliente; dependência declarada (`ADR.md:176`; brain `auth-flows-q01-q02`).
- **D-06 (BLOQUEADO)**: golden sem baseline dos três fluxos; nenhuma afirmação de 0 divergência (`RESEARCH.md:256,324`).
- **D-07 (ABERTA)** e aprovação técnica do ADR: nenhuma data ou promoção inventada (`PRD.md:273-275`; `ADR.md:17-19`).
- **R-G (DECLARADO)**: `accounts.service.ts:217,252` ainda usa Supabase para saldo; ameaça M2 e não é corrigido aqui (`RESEARCH.md:255`).
- **E2 (🔴 ABERTO)**: produção sem afirmação de isolamento; prova local rotulada E1 (`ADR.md:192-196`).
- **P-R1/P-R3/P-R4 (ABERTAS)**: adaptador de entrega no repo não localizado; leitura por hash sem sessão sob RLS; consumo sem sessão versus `SetPasswordPage`/`RequireSession` (`RESEARCH.md:279-282`). Spikes S1..S5 não executados (`:286-296`).
- **I-01 (INFERÊNCIA)**: mecanismo do 401 em página limpa é inferido de chamadas legadas e da regra de frontend integrado, não medido neste batch.
- **I-02 (INFERÊNCIA)**: os nomes `pendingAuthIntent`, `auth_password_intents`, `auth_recovery_tokens`, `DeliveryPort` e as rotas planejadas em §5.3 são **forma de projeto interno**, não fato externo versionado; nenhum é provedor, DSN, RPC de convite ou URL de aplicação.
- **Adendo 201 (DECIDIDO 2026-12-06)**: `POST /auth/signup` responde 201 genérico para convite ausente ou duplicata, sem PII/escrita/enumeração; decisão do orquestrador registrada no ADR §16 e no brain `auth-flows-signup-201-adendo`, originada do review `CHANGES_REQUIRED` must-fix 1 — não é uma nova decisão de produto.
- **Fontes externas herdadas, reconsultadas em 2026-12-06**: NIST SP 800-63B-4 e OWASP Forgot Password (URLs no cabeçalho). Nenhuma biblioteca/API/padrão externo **novo** é recomendado nesta SPEC; nenhum resultado de teste é reivindicado sem execução.

---

## 14. Handoff

Objetivo: SPEC/TASKS do ADR-001 do ciclo `auth-flows-nest`. Decisões rastreadas: D-02 adaptador fake/dev que registra o link em `harness/` para o smoke, envio real como dívida de ADR próprio e 202 uniforme sem token no body; D-03 signup invite-only com perfil/tenant no control plane e convite validado pela RPC legada via `service_role` no backend; D-04 tela pública mínima fora de `internal/**` com `verifyPassword`, dono por `Principal.sub` e revogação de famílias após troca e recuperação; D-05 token opaco SHA-256, tabela aditiva, TTL de 15 minutos e revogação no consumo, com substituta nomeada `pendingAuthIntent` sem janela sem guarda; D-09 15 code points sem composição, máximo ≥64 e transição de contas 12..14, mais adendo de 201 genérico no signup (sem convite/duplicata, sem PII/escrita/enumeração) — origem `PRD.md:114-130,267-275,319-325`, `RESEARCH.md` (354 linhas), `ADR.md:21-204`, Jira `AF-6`. Divergências em §5.2/§13.2 e no ADR §10. Paramos em `SPEC.md` + `TASKS.md`; sem código, branch, commit, PR ou aprovação técnica. Próximos: Q-01/Q-02 respondidas em 2026-12-06 e implementação de RF-02/RF-03 desbloqueada; adendo 201 registrado no ADR §16; envio real de e-mail segue como dívida de ADR próprio; `backend-engineer` entregar contrato, DDL e rotas com testes primeiro; `frontend-engineer` fiar clients e substituta do estágio sem `supabase.auth`; `qa-engineer` resolver D-06 e executar o smoke RF-13; `ADR.md` segue `proposed` até aprovação técnica humana.
