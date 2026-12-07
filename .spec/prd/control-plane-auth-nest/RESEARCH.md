# RESEARCH — `control-plane-auth-nest` (parecer técnico anexo do engineer)

> **prd-id**: `control-plane-auth-nest` · **Jira**: `AF-8` · **Data**: 2026-12-06 · **Dono do artefato**: engineer
> **Entrada**: `PRD.md` com §16 aprovado em 2026-12-06 (`PRD.md:328-334`), D-01 decidida (`PRD.md:279`) e D-02..D-06 abertas para parecer (`PRD.md:280-284`).
> **Natureza**: parecer técnico anexo, insumo para ADR. **Não decide, não aprova, não assina PRD/ADR/SPEC/TASKS.** Nenhum código, migration, estado, branch, commit, PR ou Jira foi escrito por este artefato. Idioma pt_BR.

---

## 0. Parecer técnico anexo — síntese

| Campo | Parecer |
|---|---|
| **Status** | Emitido em 2026-12-06; md-only; 5 pareceres (D-02..D-06) com recomendação técnica **não decisória**. D-07 permanece **BLOQUEADO** por ausência de baseline (§6). |
| **Viabilidade** | Viável em princípio: já existem no monorepo o hasher scrypt (`backend/apps/cliente/src/auth/password-hasher.ts:1-95`), o refresh opaco com família (`refresh-service.ts:28-198`), o `SessionStore` em DB (`database-session-store.ts:8-56`), o contrato v1 aditivo (`backend/libs/shared-contracts/src/v1/index.ts:30-61,328-357`) e a borda Nest com guard/verificador (`auth.guard.ts:24-44`; `token-verifier.ts:45-88`). **Condicionada** a: (a) origem das credenciais existentes (D-02), (b) segredo MFA (D-03), (c) interface assíncrona do `AuthGuard`/`SessionStore` (D-04), (d) gestão de chaves ES256 (D-05) e (e) forma aditiva do contrato (D-06). |
| **Riscos** | Migração de hash bcrypt→scrypt sem dependência nova; exportação de segredo TOTP; perda de revogação em restart; rotação de chave sem `kid`; quebra do fluxo de recuperação em `internal-client.ts:430`; enumeração por tempo no login; golden sem baseline; E2 como pré-condição de linguagem. Detalhes em §7. |
| **Premissas** | 12 premissas abertas em §8, incluindo as 12 do PRD (`PRD.md:104-115`) e 6 novas deste parecer (P-R1..P-R6). Nenhuma promovida a fato. |
| **Fonte** | Código local com `arquivo:linha` (§2.1), 2 notas do brain lidas integralmente (§2.2), 2 fontes externas oficiais com URL e data de consulta 2026-12-06 (§2.3), saída real do `runPrdChecks` (§10). |
| **Ponto de HITL** | Humano decide D-02..D-06 **antes do ADR**; QA resolve D-07; orquestrador registra as decisões. Engineer não inventa DSN, credencial, formato de hash de produção, TTL operacional ou resultado de teste. |

**Recomendações técnicas em uma linha** (não são decisões):

| Decisão | Recomendação técnica | Alternativa principal |
|---|---|---|
| D-02 | Exportar `auth.users` (email + hash + id) em staging local, verificar bcrypt de forma transitória e re-hash para scrypt no 1º login; preservar `sub = auth.users.id` | Recriar credenciais via convite/reset antes do cutover |
| D-03 | Híbrido: migrar segredo TOTP quando exportável, senão re-enroll obrigatório; segredo cifrado com AES-256-GCM; janela ±1 passo com replay guard | Re-enroll obrigatório para todos |
| D-04 | Portar o padrão `cliente` (refresh em DB + família + revogação) para `control_plane`; guard assíncrono; sem persistência no frontend; recuperação permanece no Supabase e força novo login | Espelhar refresh em `localStorage` como `session.ts` |
| D-05 | Mapa de chaves por `kid` em env + `kid` ativo para assinar; sobreposição ≥ TTL do access | Chave única atual (`CONTROL_PLANE_JWT_SECRET`) |
| D-06 | Acréscimos aditivos: `controlPlaneCheckResponse`, `operatorLoginRequest` (senha `min(1)`), sessão do operador e MFA; não editar `checkResponse` | Alargar `checkResponse` para enum de contextos |

---

## 1. Limites deste parecer

- Escopo de escrita cumprido: **somente este arquivo**. PRD, ADR-INDEX, ADR, SPEC, TASKS, código, config, migrations, `workflow-state.json`, Jira e GitHub intactos.
- Não reivindico execução de suíte, smoke, typecheck, build, E2 ou resultado de teste. O único comando executado foi o check estrutural de PRD/ADR em §10 — reportado cru, sem interpretação de gate de código.
- Spikes em §9 estão **propostos e timeboxed, não executados**. Nenhum resultado de spike é afirmado.
- Onde não há fonte, rotulo **inferência**. Formato do hash de produção, conteúdo de `auth.mfa_factors` e comportamento do GoTrue fora do que o repo mostra são **premissas**, não fatos.
- Nenhum segredo, chave, DSN ou credencial é reproduzido neste documento.

---

## 2. Fontes

### 2.1 Código local (inventário lido nesta sessão)

| Tema | Fonte com linha |
|---|---|
| Auth/MFA do operador hoje | `frontend/src/internal/data/internal-client.ts:139-351,357-442` |
| `aal` lido do access token | `internal-client.ts:145-158`; `frontend/src/internal/guard/operator-gate.ts:36-44` |
| Recuperação pós-consumo | `internal-client.ts:400-442` (refresh em `:430-437`) |
| Runtime do gate | `frontend/src/internal/data/operator-runtime.ts:18-38` |
| Edge `verify-operator` (cliente) | `frontend/src/internal/data/verify-operator.service.ts:44-82` |
| Edge `mfa-recovery-codes` (cliente) | `frontend/src/internal/data/mfa-recovery-codes.service.ts:88-138` |
| Gate puro e cache | `operator-gate.ts:24-28,48-56,71-104,110-127,139-158` |
| Store do gate | `frontend/src/internal/guard/use-internal-operator.ts:27-31,37-53,73-131,178-181` |
| Páginas internas | `frontend/src/internal/pages/internal-login-page.tsx:13,31-49`; `internal-mfa-page.tsx:19-27,54-68,128-185,313-318` |
| Shell e logout | `frontend/src/internal/shell/internal-shell.tsx:26,55-65` |
| Cliente Supabase sem persistência | `frontend/src/lib/supabase.ts:10-20` |
| Padrão do app cliente | `frontend/src/session/session.ts:37-50,63-72,86-91,176-226,252-273,285-299,305-328,354-389,416-425` |
| Borda de contrato do frontend | `frontend/src/contract/v1.ts:1-3,192` (re-exporta o v1 do backend) |
| Gate G-02 e inventário | `scripts/check-internal.mjs:13,59-82,241-352`; `frontend/docs/debt-files.json:5-6,22,25` |
| Control-plane: rotas | `backend/apps/control-plane/src/auth/auth.controller.ts:8-19`; `src/contracts/contracts.controller.ts:7-12`; `src/app.module.ts:8-19` |
| Control-plane: guard | `backend/apps/control-plane/src/auth/auth.guard.ts:24-44` (síncrono) |
| Control-plane: sessão | `backend/apps/control-plane/src/auth/session-store.ts:4-10,13,15-28,30-46` |
| Control-plane: token | `token-verifier.ts:4,6-13,15-21,23-43,45-88`; `jwt-config.ts:4-16` |
| Control-plane: módulo | `auth.module.ts:8-17` |
| Control-plane: env | `src/config/env.schema.ts:4-9` |
| Control-plane: DB | `src/database/database.providers.ts:14-36`; `src/database/database.tokens.ts:3-10` |
| Control-plane: testes | `test/authz.spec.ts:26-84` (corpo exato em `:70`); `test/session.spec.ts:23-36`; `test/jwt-alg.spec.ts:5-58`; `test/support/setup.ts:13-25,27-52` |
| Contrato v1 | `backend/libs/shared-contracts/src/v1/index.ts:9-24,30-61,328-357,789-801,853-857` |
| Hasher scrypt | `backend/apps/cliente/src/auth/password-hasher.ts:1-19,29-43,45-59,70-95` |
| Refresh opaco/família | `backend/apps/cliente/src/auth/refresh-service.ts:28-34,36-60,62-141,143-167,175-198` |
| Sessão em DB (precedente) | `backend/apps/cliente/src/auth/database-session-store.ts:8-56`; `session-store.ts:4-10,15-32,34-50` |
| Borda pública do cliente | `backend/apps/cliente/src/auth/public-auth.controller.ts:94-97,106-170,172-189,191-208` |
| Borda autenticada do cliente | `backend/apps/cliente/src/auth/auth.controller.ts:31-38,50-74` |
| Módulo do cliente | `backend/apps/cliente/src/auth/auth.module.ts:21-51` |
| RLS/GUC do cliente | `backend/apps/cliente/src/auth/cliente-app-role.ts:9-30`; `backend/migrations/001_cliente_auth.sql:18-45,47-87,89-117` |
| Throttle e log | `backend/apps/cliente/src/auth/login-throttle.ts:1-5,41-91`; `security-logger.ts:4,8-26,48-60` |
| Emissão de token do cliente | `backend/apps/cliente/src/auth/token-verifier.ts:23-31,38-57` |
| Schema de intents | `backend/migrations/011_cliente_auth_flows.sql:7-26,59-74` |
| Gate do operador no banco | `supabase/migrations/0037_mfa_aal2.sql:39-50,65-99`; `0051_operator_gate.sql:86-124,132-160` |
| Identidade interna | `supabase/migrations/0041_internal_operators.sql:53-59,78-91,100-114` |
| Fatores MFA no GoTrue | `supabase/migrations/0040_record_mfa_enrolled.sql:13,23-25,62-67`; `supabase/config.toml:309-318` |
| Recuperação MFA (dados) | `supabase/migrations/0082_mfa_recovery_schema.sql:30-35,47-56,68-86,89-101,104-114`; `0084_mfa_recovery_aal_hook.sql:1-26,37-85` |
| Hook e função de recuperação | `supabase/config.toml:297-299,445-447`; `supabase/functions/mfa-recovery-codes/core.ts:89-96,264-274` |
| Edge verify-operator | `supabase/functions/verify-operator/index.ts:14,56-80` |
| Trigger em `encrypted_password` | `supabase/migrations/0050_first_access_requires_password_change.sql:22-32,89-91` |
| Seeds com bcrypt | `supabase/seed.sql:106,174,240` (`gen_salt('bf', 10)`) |
| DSN do control-plane (nome) | `.env.example:7` (valor não reproduzido) |
| Suporte a `kid` no JWT instalado | `backend/node_modules/@types/jsonwebtoken/index.d.ts:42` (`keyid`) |

### 2.2 Brain — leitura integral nesta sessão

| Nota | Uso neste parecer |
|---|---|
| `regras/projetos/atlas-financeiro/control-plane-auth-ciclo` (2026-12-06) | Escopo da fatia 1, aceite (contrato v1 + frontend fiado + smoke + suíte), direção modular monolith e itens fora (RPCs admin, Edge functions). |
| `arquitetura/projetos/atlas-financeiro/control-plane-arquitetura-java-ready` (2026-12-06) | D1..D7: domínio puro, port só para externo, v1 como ACL, strangler, destino Spring Modulith; enforcement D6 ainda não implementado. |

| Decisão deste parecer | Fonte |
|---|---|
| Escopo e aceite da fatia | brain `regras/.../control-plane-auth-ciclo` |
| Fronteira domain/application/adapters e contrato como ACL | brain `arquitetura/.../control-plane-arquitetura-java-ready` |
| `SessionStore`/refresh em DB e hasher | `database-session-store.ts`, `refresh-service.ts`, `password-hasher.ts` (código local) |

### 2.3 Fontes externas oficiais (deepsearch)

| Fonte | URL | Consulta | Afirmação usada |
|---|---|---|---|
| RFC 6238 — TOTP | https://www.rfc-editor.org/rfc/rfc6238 | 2026-12-06 | TOTP é HOTP com passo de tempo; a Seção 5.2 recomenda aceitar no máximo **um passo** de deriva para frente/trás (janela ±1) por conta de atraso de rede e relógio. |
| OWASP ASVS 5.0.0 (autenticação) | https://owasp.org/www-project-application-security-verification-standard/ | 2026-12-06 | Como referência de requisitos de autenticação: rate limiting, resposta uniforme contra enumeração, tokens de sessão revogáveis e segredo de segundo fator protegido. O documento detalhado aplicável é consultado pelo security-engineer na fase de ADR. |

Sem fonte externa para provedor, URL de aplicação, DSN, chave ou segredo: **nenhum é proposto**.

---

## 3. Inventário

### 3.1 O que `internal-client.ts` usa hoje (auth e MFA)

| # | Superfície | Linha | Uso atual | Equivalente no control-plane |
|---|---|---|---|---|
| 1 | `supabase.auth.getSession` | `internal-client.ts:161,171` | sessão e access para o gate | nenhum |
| 2 | `signInWithPassword` | `:179` | login | nenhum |
| 3 | `signOut` | `:184` | logout | nenhum (só revogação em memória no guard) |
| 4 | `onAuthStateChange` | `:201` | eventos `SIGNED_IN/SIGNED_OUT/TOKEN_REFRESHED/USER_UPDATED` (`:188-193`) | nenhum |
| 5 | `mfa.listFactors` | `:214` | fator TOTP | nenhum |
| 6 | `mfa.unenroll` | `:241` | limpeza de `unverified` (`:249-265`) | nenhum |
| 7 | `mfa.enroll` | `:287` | segredo + URI otpauth | nenhum |
| 8 | `mfa.challenge` | `:335` | challenge id | nenhum |
| 9 | `mfa.verify` | `:345` | código de 6 dígitos | nenhum |
| 10 | `refreshSession` | `:430` | confirma promoção a aal2 após recuperação | nenhum |
| 11 | RPC `mfa_recovery_consume` | `:410` | consome código com JWT aal1 | nenhum |

Também dependem do modelo atual: `readAalFromAccessToken` (`:145-158`) e `readSessionIdFromAccessToken` (`:357-371`) decodificam claims do JWT do Supabase; `operator-runtime.ts:30-37` injeta `sessionKey`, `verify` e `subscribeAuth`; `internal-shell.tsx:55-65` chama `signOutInternalOperator`; `internal-mfa-page.tsx:159-177` gera códigos de recuperação após o primeiro enroll.

**Consequência**: migrar sem quebrar a fachada exige que o novo cliente HTTP preserve os exports usados pelas páginas (`PRD.md:132`) e que o novo access token continue alimentando a chave de cache `userId:aalKey` (`operator-gate.ts:120-127`) sem mudar a semântica do gate.

### 3.2 Lacunas da borda control-plane (confirmadas por leitura)

1. **Rotas**: só `GET /auth/check` (`auth.controller.ts:8-19`) e `POST /contracts/validate` (`contracts.controller.ts:7-12`); nenhuma rota de login, refresh, logout, sessão ou MFA.
2. **Sessão**: `SessionStore` síncrono em memória (`session-store.ts:4-10,15-28`) e `assertSession` síncrono (`:30-46`); `AuthGuard.canActivate` síncrono (`auth.guard.ts:24-44`). O precedente do cliente é assíncrono e em DB (`database-session-store.ts:8-56`; `session-store.ts:34-50`).
3. **Emissão de token**: não existe `signToken` no control-plane; o verificador deriva a chave pública da própria chave privada (`token-verifier.ts:60-66`) e não lê `kid`.
4. **Env**: só 4 nomes (`env.schema.ts:4-9`); não há TTL, chave MFA, `kid` nem throttle.
5. **DDL**: `database.providers.ts:20-22` e `database.tokens.ts:4-6` referenciam `control_plane`/`control_plane_app_role`, mas `backend/migrations/` só tem migrations `cliente` (001..011). Nenhum `CREATE SCHEMA control_plane` no repo (observado em 2026-12-06).
6. **Reuso de segurança**: hasher, refresh, throttle e logger existem apenas em `backend/apps/cliente/src/auth/**`; não há lib compartilhada de segurança no backend (só `backend/libs/shared-contracts`). Copiar duplica; importar de outro app acopla. Alternativas de extração para lib ficam para o ADR.
7. **Papéis**: `MFA_REQUIRED_ROLES = ['superadmin']` (`session-store.ts:13`) diverge do papel `super_admin` usado no banco (`0051_operator_gate.sql:114-122`) e na Edge (`verify-operator/index.ts:14`). Nomear o papel do operador no novo emissor é necessário antes de o guard decidir.
8. **Claims**: o access atual carrega `mfa` booleano (`token-verifier.ts:79-87`), mas o frontend lê `aal` (`internal-client.ts:145-158`). A compatibilidade da chave de cache é PRE-07 (`PRD.md:110`).

### 3.3 Modelo de credencial e token do operador — proposta técnica (não decidida, sem DDL)

| Elemento | Proposta | Justificativa |
|---|---|---|
| Schema/papel | `control_plane` + `control_plane_app_role`, GUC `app.control_plane_sub` | Nomes já referenciados (`database.providers.ts:20-22`); RLS por sub como `001_cliente_auth.sql:47-87` |
| Identidade | `operators(sub uuid PK, email unique, password_hash, role, active, created_at, updated_at)`, `sub = auth.users.id` quando exportado | `internal_operators.user_id` referencia `auth.users` (`0041:53-59`); preservar o id permite juntar recuperação/códigos depois |
| Credencial | scrypt existente, formato `scrypt$ln=17,r=8,p=1$salt$key` (`password-hasher.ts:29-43,70-75`) | Reuso do hasher local; nenhuma dependência nova |
| Refresh | `refresh_tokens(sub, token_hash sha256, family_id, jti, estado ativo/usado/revogado, expira_em)` + `revogacoes(jti PK, sub, motivo)` | Espelha `001_cliente_auth.sql:25-40` e `refresh-service.ts:28-141` |
| MFA | `mfa_factors(sub, factor_id, secret_ciphertext, iv, tag, key_id, algoritmo/digitos/periodo, verified_at, last_used_step)` + `mfa_challenges(id, sub, factor_id, expira_em, consumido_em)` | Segredo nunca em claro; replay guard por `last_used_step`; GoTrue guarda fator em `auth.mfa_factors` (`0040:62-67`) |
| Access | JWT ES256, claims `sub`, `role`, `context: control-plane`, `jti`, `mfa`, `aal` (compat), `iss`, `aud`, `kid` | `Principal` atual (`token-verifier.ts:15-21`); `aal` preserva `operator-gate.ts:120-127` |
| Logout | revoga família do refresh + `jti` do access | Requisito RF-03 (`PRD.md:127`); padrão `auth.controller.ts:64-74` |
| Lookup sem sessão | funções `SECURITY DEFINER` estreitas `sub_por_email(text)` e `sub_por_hash_refresh(text)` | Precedente `001_cliente_auth.sql:89-117` |
| TTL | **decisão humana**; o único valor local é 900 s de access (`backend/apps/cliente/src/auth/token-verifier.ts:31`) e 1 h de refresh (`refresh-service.ts:54`) | Não inventar TTL operacional |

---

## 4. Alternativas por decisão

Cada alternativa traz custo, acoplamento, testabilidade, segurança e reversibilidade. "Recomendação técnica" é parecer de engineer, **não decisão humana**.

### 4.1 D-02 — Origem das credenciais existentes (`PRD.md:280`, RF-07 em `:131`)

**Fatos locais**

- A identidade do operador está em `auth.users` (`0041_internal_operators.sql:53-59`); o hash de senha vive em `auth.users.encrypted_password` (referenciado pelo trigger de `0050_first_access_requires_password_change.sql:89-91`).
- O único formato de hash evidenciado no repo é **bcrypt cost 10**, nos seeds (`supabase/seed.sql:106,174,240`). O formato do hash de **produção** não é verificável neste repo: **premissa P-R1**.
- O control-plane usa outro database (DSN em `.env.example:7`; pool em `database.providers.ts:14-15`), então **não lê `auth.users` diretamente**: exportar exige conexão separada ao Supabase (DBA/service_role) em staging local.
- O hasher do repo é scrypt e **não verifica bcrypt** (`password-hasher.ts:77-86`); Node não traz bcrypt nativo. Verificar bcrypt de forma transitória exigiria pgcrypto no DB (`crypt()` já usado nos seeds) ou dependência nova.

| Alternativa | Custo | Acoplamento | Testabilidade | Segurança | Reversibilidade |
|---|---|---|---|---|---|
| **A — Exportar hash + rehash no 1º login**: script único em staging lê `id,email,encrypted_password`; `operators` guarda o hash antigo com prefixo de algoritmo; no login, verifica bcrypt (pgcrypto ou dependência) e regrava scrypt (`password-hasher.ts:70-75`) | Médio: 1 script + 1 caminho de verificação transitória + rehash | Médio: depende do DB Supabase e de pgcrypto (ou dep nova) durante a janela | Alta: hash antigo → login ok → hash vira scrypt → login ok; caso de hash corrompido é isolável | Boa: hash nunca sai do banco de destino em claro; janela curta; scrypt no fim | Fácil: manter coluna de algoritmo; desligar o caminho antigo após a janela |
| **B — Recriar via convite/reset**: criar linhas em `operators` e obrigar cada operador a definir senha antes do cutover (reusando o padrão de intents de `011_cliente_auth_flows.sql:7-26`) | Alto operacional: N operadores × janela de troca; precisa de entrega de link | Baixo no código de auth; alto em processo (convite/entrega) | Alta: fluxo de definição de senha já testado no cliente | Boa: nada de hash legado; senha nova scrypt; sessões antigas podem ser revogadas | Média: contas recriadas não "voltam" ao hash antigo |
| **C — Ponte transitória (dual auth)**: login no Supabase e troca do JWT por um access do control-plane | Alto: 2 sistemas ativos + endpoint de troca + validação do JWT Supabase | Alto: mantém Supabase Auth no caminho | Média: dois emissores e estados para testar | Fraca: superfície de troca é sensível; mistura sessões (risco R-07 do PRD) | Difícil: remover a ponte depois exige nova janela |
| **D — Reset global forçado**: todos redefinem senha no primeiro acesso pós-cutover | Médio: 1 flag + tela/fluxo | Baixo | Alta | Boa se o link for curto e de uso único | Fácil de desligar a flag; difícil desfazer o reset |

**Recomendação técnica**: **A** para staging local (com janela de verificação transitória e rehash no sucesso), **B** como plano de contingência se o hash não for exportável ou se o formato de produção não for bcrypt. Preservar `sub = auth.users.id`. Em qualquer alternativa, o login do contrato deve aceitar a senha legada (ver D-06) e o hash nunca deve aparecer em log/erro.

**HITL**: humano decide A/B/D e autoriza a leitura de `auth.users` em staging; engineer não assume DSN de produção. **Spike S1** (§9).

### 4.2 D-03 — Segredo MFA: migrar vs re-enroll, criptografia, janela (`PRD.md:281`, RF-05 em `:129`)

**Fatos locais**

- O fator TOTP pertence ao GoTrue (`auth.mfa_factors`, citado em `0040_record_mfa_enrolled.sql:13,23-25,62-67`); TOTP está habilitado em `supabase/config.toml:309-318`.
- A Edge de recuperação lê `aal` **somente** do claim do JWT (`supabase/functions/mfa-recovery-codes/core.ts:89-96,264-274`).
- O hook de recuperação promove aal2 por grant one-shot (`0084_mfa_recovery_aal_hook.sql:37-85`).
- O repo **não** mostra o conteúdo da coluna de segredo nem se ele é cifrado pelo GoTrue: **premissa P-R2**.
- O autenticador atual do operador espera TOTP padrão (6 dígitos, 30 s, SHA1) na prática do GoTrue; compatibilidade é premissa (H3 do PRD).

| Alternativa | Custo | Acoplamento | Testabilidade | Segurança | Reversibilidade |
|---|---|---|---|---|---|
| **A — Re-enroll obrigatório**: ignorar fatores antigos; no 1º login o operador cria novo fator e novos códigos de recuperação | Baixo: 1 fluxo de enroll (já desenhado em `internal-mfa-page.tsx:54-68`) + bloqueio | Baixo: independe do GoTrue | Alta: enroll → challenge → verify → login aal2 | Boa: sem exportar segredo antigo; fator velho morre com o Supabase | Fácil: desligar o gate de re-enroll |
| **B — Migrar segredo**: exportar de `auth.mfa_factors`, cifrar e reusar; mesmo issuer/conta no otpauth | Médio-alto: export + cifra + verificação de parâmetros + compatibilidade | Alto: depende de exportar segredo do GoTrue uma vez | Média: precisa de vetores e de um autenticador real | Sensível: segredo em trânsito; exige cifra forte, log limpo e destruição da cópia | Difícil: segredo já replicado; revogar exige re-enroll |
| **C — Híbrido**: migra quando o segredo é exportável e válido; senão força re-enroll | Médio: caminho B + fallback A | Médio | Alta: dois caminhos testáveis | Boa: fallback fecha o caso ruim | Média: mesmo custo de B para quem migrou |

**Criptografia em repouso (sub-decisão)**:

| Opção | Custo | Segurança | Reversibilidade |
|---|---|---|---|
| **A — AES-256-GCM na aplicação** (chave em env, `key_id` por linha, nonce por registro) | Médio: 1 serviço de cifra + rotação de chave | Forte: DB comprometido não expõe segredo sem a chave | Fácil: `key_id` permite rotação |
| **B — `pgp_sym_encrypt` no Postgres** | Baixo: SQL puro | Média: chave trafega no SQL/sessão; depende de pgcrypto | Média |
| **C — Texto claro com RLS** | Baixo | Fraca: viola NFR-02 em caso de dump | Fácil, mas o dano é irreversível |

**Janela TOTP**: com a fonte RFC 6238 (2026-12-06), a proposta técnica é aceitar **±1 passo** (30 s) e gravar `last_used_step` para impedir replay do mesmo código. Valor final é decisão humana.

**Recomendação técnica**: **C** (híbrido) com cifra **A** e janela ±1 com replay guard; se o humano não aceitar exportar segredo, **A** é o caminho mais seguro e mais simples.

**HITL**: humano decide migrar/re-enroll e autoriza a cifra/chave. **Spike S2** (§9).

### 4.3 D-04 — `SessionStore` em DB, família de refresh, espelho no frontend e refresh pós-recuperação (`PRD.md:282`, R-03/R-07 em `:167,171`)

**Fatos locais**

- O `AuthGuard` do control-plane é síncrono (`auth.guard.ts:24`) e o `SessionStore` também (`session-store.ts:4-10`). O cliente já usa `Promise<boolean>` no guard e store assíncrono (`session-store.ts:34-50`; `database-session-store.ts:8-56`).
- O refresh do cliente já implementa rotação atômica, revogação de família e logout idempotente (`refresh-service.ts:62-167`).
- O frontend do cliente persiste **só** o refresh opaco em `localStorage` (`session.ts:46-50,63-72`) e mantém o access em memória (`:74-91`).
- A recuperação em `internal-client.ts:400-442` consome a RPC do Supabase com o JWT aal1 (`:410`) e só confirma aal2 após `refreshSession` (`:430-437`). Se o access do operador virar JWT do control-plane, `auth.uid()`/`session_id` deixam de existir para essa RPC e o hook de `0084` não dispara.

| Alternativa (store/refresh) | Custo | Acoplamento | Testabilidade | Segurança | Reversibilidade |
|---|---|---|---|---|---|
| **A — Portar o padrão do cliente para `control_plane`**: tabelas de refresh/revogações + `DatabaseSessionStore` assíncrono + guard assíncrono | Médio: DDL + 3 classes + ajuste dos testes síncronos (`test/session.spec.ts:16-40`) | Baixo-médio: reusa o padrão interno, sem serviço externo | Alta: reuso, logout e restart são casos isolados | Forte: revogação sobrevive a restart; hash do refresh | Fácil: DDL aditiva; voltar ao memory store é trocar provider |
| **B — Manter memória + access curto**: revogação por TTL curto | Baixo | Baixo | Média | Fraca: restart perde revogação/MFA; contraria M7 (`PRD.md:93`) | Fácil |
| **C — Cache em memória + DB como fonte** | Alto: invalidação e corrida entre cache/DB | Médio | Média | Média: janela de cache pode aceitar revogado | Média |

| Alternativa (espelho no frontend) | Custo | Acoplamento | Testabilidade | Segurança | Reversibilidade |
|---|---|---|---|---|---|
| **A — Sem persistência** (F5 = novo login; paridade com `supabase.ts:10-20`) | Baixo | Baixo | Alta | Melhor: nada em storage | Fácil |
| **B — `localStorage` só do refresh** (padrão `session.ts:46-50`) | Baixo-médio | Médio: nova chave e evento de storage | Alta: storage mockável | Média: XSS alcança refresh; access nunca persiste | Fácil |
| **C — `sessionStorage`/cookie** | Médio | Médio | Média | Média; cookie exigiria `Set-Cookie` no backend | Média |

| Alternativa (recuperação `:430`) | Custo | Acoplamento | Testabilidade | Segurança | Reversibilidade |
|---|---|---|---|---|---|
| **A — Manter a recuperação no Supabase nesta fatia** e, após o consumo, exigir novo login no control-plane; acessor Supabase separado e explicitamente fora do M1 | Baixo | Alto declarado: `supabase.auth` permanece **só** no fluxo de recuperação | Alta: fluxo atual continua testável; novo login é determinístico | Boa: não mistura aal2 do Supabase com sessão do control-plane | Fácil: próxima fatia substitui |
| **B — Migrar o consumo para o control-plane agora** | Alto: mover dados de `0082` + RPC/hook | Alto: cruza os dois bancos | Média | Boa no fim, arriscado no meio | Difícil |
| **C — Ponte control-plane → Supabase RPC** | Alto: serviço com conexão ao Supabase | Alto | Baixa | Sensível | Difícil |

**Recomendação técnica**: store/refresh **A**; espelho **A** (sem persistência; se o humano exigir sobreviver a F5, **B**); recuperação **A** nesta fatia, com fronteira registrada e re-login obrigatório após o código. A interface assíncrona deve ser decidida junto (o guard pode retornar `Promise<boolean>`), e o papel do operador precisa de nome único (hoje `superadmin` em `session-store.ts:13` vs `super_admin` no banco).

**HITL**: humano decide persistência do refresh e o destino da recuperação; backend-engineer implementa a interface assíncrona se a decisão for A. **Spike S3** (§9).

### 4.4 D-05 — Chaves ES256: env, `kid`, rotação (`PRD.md:283`, R-04 em `:168`)

**Fatos locais**

- `CONTROL_PLANE_JWT_SECRET` carrega a chave privada PEM (`jwt-config.ts:12`); o verificador deriva a pública dela (`token-verifier.ts:60-66`).
- `env.schema.ts:4-9` congela só 4 nomes; não há `kid` nem TTL.
- `validateJwtConfig` aceita ES256/RS256/HS256 e exige chave para assimétrico (`token-verifier.ts:23-43`).
- O teste gera par efêmero (`test/support/setup.ts:13-25`); `jsonwebtoken` instalado tem `keyid` na tipagem (`backend/node_modules/@types/jsonwebtoken/index.d.ts:42`).
- `clockTolerance: 0` na verificação (`token-verifier.ts:57`) e access de 900 s no cliente (`backend/apps/cliente/src/auth/token-verifier.ts:31`).

| Alternativa | Custo | Acoplamento | Testabilidade | Segurança | Reversibilidade |
|---|---|---|---|---|---|
| **A — Chave única atual + `kid` fixo** | Baixo | Baixo | Alta | Média: rotação exige downtime ou rejeição de tokens antigos | Fácil, mas rotação é manual |
| **B — Mapa de chaves em env**: `CONTROL_PLANE_JWT_KEYS` (JSON `kid→PEM`) + `CONTROL_PLANE_JWT_ACTIVE_KID`; assina com o ativo, verifica pelo `kid` do header | Médio: 2 envs + seleção por `kid` + teste de rotação | Baixo: só config | Alta: emitir com K1, girar para K2, verificar K1 durante a janela | Forte: sobreposição sem invalidar sessões; chave antiga removível | Fácil: manter K1/K2 no mapa; rollback troca o ativo |
| **C — Chaves em tabela do DB** | Alto: DDL + cache + rotação | Médio | Média | Média-alta: DB comprometido expõe chaves | Média |
| **D — HS256 com segredo compartilhado** | Baixo | Baixo | Alta | Fraca: simétrico; `validateJwtConfig` aceita, mas não é o padrão ES256 do repo | Fácil |

**Recomendação técnica**: **B**, com sobreposição ≥ TTL do access + margem (o único TTL local é 900 s em `backend/apps/cliente/src/auth/token-verifier.ts:31`) e `kid` presente no header. Nomes de env propostos são **proposta**, não fatos; valores são fornecidos por humano/ops e nunca entram no repo. Uma futura borda Java precisará de JWKS público — fora desta fatia.

**HITL**: humano define nomes finais, `kid`, janela e custódia das chaves. **Spike S4** (§9).

### 4.5 D-06 — Contrato v1 e divergência `checkResponse` (`PRD.md:284`, R-05 em `:169`)

**Fatos locais**

- `checkResponse` exige `context: z.literal('cliente')` (`shared-contracts/src/v1/index.ts:57-61`), mas o control-plane responde `context: 'control-plane'` (`auth.controller.ts:16`; `authz.spec.ts:70`). O `/auth/check` do control-plane **não** valida a resposta pelo schema hoje; a divergência é de contrato, não de runtime.
- O frontend do cliente usa `checkResponse` + `tokenMatchesApp` (`session.ts:354-389,416-425`); o contrato do frontend re-exporta o v1 do backend (`frontend/src/contract/v1.ts:192`), então acréscimos aditivos propagam sem edição manual.
- `loginRequest` exige `password: z.string().min(12)` (`index.ts:31-34`); o fluxo de auth-flows criou `authPasswordSchema` 15..64 (`:793-801`) e `meResponse` sem MFA (`:334-338`). Não há schema de MFA.
- `authFlowErrorEnvelope` já expressa `{version, error, field?}` (`:853-857`).

| Alternativa (`checkResponse`) | Custo | Acoplamento | Testabilidade | Segurança | Reversibilidade |
|---|---|---|---|---|---|
| **A — Novo `controlPlaneCheckResponse`** com `context: z.literal('control-plane')` | Baixo: 1 schema aditivo | Baixo: não toca o schema do cliente | Alta: parse do corpo atual em teste | Boa: cada app valida seu contexto | Fácil: remover o schema novo |
| **B — Alargar `checkResponse` para `z.enum(['cliente','control-plane'])`** | Baixo código, alto risco semântico | Alto: altera schema congelado usado pelo cliente | Média: precisa revalidar golden do cliente | Média: afrouxa a validação do app cliente | Difícil: consumidores já importaram |
| **C — v2** | Alto | Alto | Alta | Boa | Difícil |
| **D — Control-plane responder `'cliente'`** | Baixo | Alto | Alta | Fraca: identidade de contexto falsa | Fácil, mas incorreto |

| Alternativa (login do operador) | Custo | Acoplamento | Testabilidade | Segurança | Reversibilidade |
|---|---|---|---|---|---|
| **A — Reusar `loginRequest` (senha `min(12)`)** | Baixo | Baixo | Alta | Média: pode recusar senha legada curta antes de verificar | Fácil |
| **B — Novo `operatorLoginRequest` com `password: z.string().min(1)`** e política só na criação/troca | Baixo | Baixo | Alta | Boa: verificação é do hasher; política no fluxo de troca | Fácil |
| **C — Reusar `loginAuthRequest` (15..64)** | Baixo | Baixo | Alta | Média: rejeita senha legada < 15 | Fácil |

**Recomendação técnica**: **A** para `checkResponse` (schema novo, sem editar o existente), **B** para login (senha legada não pode ser barrada pelo schema), schema novo de sessão do operador com `{id, role, mfa, aal}` (sem e-mail/PII; alternativa rejeitada: estender `meResponse`, que é schema existente) e schemas aditivos de MFA (`enroll/challenge/verify`) com `strictObject`, reusando `authFlowErrorEnvelope`. Nenhum schema existente é editado.

**HITL**: humano aprova a forma aditiva final antes do ADR. **Spike S5** (§9).

---

## 5. D-07 — golden/smoke **BLOQUEADO** sem baseline

- Não existe baseline gravado dos fluxos internos: os testes atuais são unitários com mocks (`frontend/src/internal/data/__tests__/internal-auth.spec.ts:2,61-234`; `internal-client.spec.ts`, `internal-client-binding.spec.ts`, `internal-client-real-client.spec.ts`), não uma fixture de fio.
- O único golden do repo é do app cliente para `/auth/check` e `/contracts/validate` (referenciado em `.spec/prd/auth-flows-nest/RESEARCH.md:256`), fora do escopo desta fatia.
- Sem baseline, "0 divergência" não pode ser reivindicado; o roteiro de smoke (login → MFA → logout, refresh, 375/1280) depende de staging local e de contas descartáveis (E2). Dono: qa-engineer + humano (`PRD.md:285`).

---

## 6. Riscos

| ID | Risco | Evidência | Guarda / dono |
|---|---|---|---|
| R-HASH | Hash legado não é bcrypt, é ilegível ou a janela de verificação transitória falha | `supabase/seed.sql:106,174,240`; `password-hasher.ts:77-86`; `PRD.md:165` | D-02; spike S1; plano B (reset) |
| R-MFA | Segredo TOTP não é exportável ou não é compatível; operador bloqueado | `0040_record_mfa_enrolled.sql:62-67`; `PRD.md:166` | D-03; re-enroll; códigos de recuperação |
| R-SESSION | Revogação/MFA perdidos em restart; família não revogada | `session-store.ts:4-28`; `PRD.md:167` | D-04; teste de reuso/restart/logout |
| R-KEY | Chave única sem `kid`; rotação derruba sessões | `jwt-config.ts:12`; `token-verifier.ts:60-66` | D-05; janela de sobreposição |
| R-CONTRACT | Editar `checkResponse` quebra o cliente; login barra senha legada | `index.ts:31-34,57-61`; `authz.spec.ts:70` | D-06; schemas aditivos |
| R-RECOVERY | `internal-client.ts:430` deixa de promover aal2 quando o access deixa de ser Supabase | `internal-client.ts:400-442`; `0084_mfa_recovery_aal_hook.sql:37-85` | D-04; fronteira explícita; novo login |
| R-ENUM | Enumeração de e-mail/operador por erro ou tempo no login | `public-auth.controller.ts:119-146` (lookup antes do scrypt) | Resposta e tempo uniformes; dummy hash; throttle |
| R-ROLE | `superadmin` vs `super_admin` e semântica de `mfa` divergentes | `session-store.ts:13`; `0051_operator_gate.sql:114-122` | Nomear papel no ADR; teste do gate |
| R-GOLDEN | D-07 sem baseline | §5 | QA; não reivindicar paridade |
| R-E2 | Isolamento em produção não provado | `PRD.md:139,270`; brain `e2-escopo-staging-local` | Pré-condição de linguagem; 0 afirmação antes de E2 |
| R-SECRET | Segredo MFA/chave em log ou documento | NFR-02 (`PRD.md:138`); `security-logger.ts:4` | Cifra, logger fechado, revisão de diff |
| R-DUALDB | Export exige cruzar Supabase e control-plane | `database.providers.ts:14-15`; `.env.example:7` | Script único de staging; sem DSN de produção |

---

## 7. Premissas não validadas

| ID | Premissa | Origem | Teste que a valida |
|---|---|---|---|
| PRE-01..PRE-12 | As do PRD | `PRD.md:104-115` | Ver PRD |
| P-R1 | O hash de produção em `auth.users.encrypted_password` é bcrypt e é exportável em staging | `seed.sql:106,174,240` (bcrypt local) | S1 |
| P-R2 | O segredo TOTP é legível em `auth.mfa_factors` e utilizável como TOTP padrão | `0040:62-67` | S2 |
| P-R3 | `AuthGuard` pode virar assíncrono sem quebrar os testes/consumidores atuais | `auth.guard.ts:24`; `test/session.spec.ts:16-40` | S3 |
| P-R4 | `@nestjs/jwt` assina com `keyid` e o verificador consegue selecionar a chave pelo header | `@types/jsonwebtoken/index.d.ts:42` | S4 |
| P-R5 | O v1 aceita os acréscimos sem editar schemas existentes e o frontend os recebe pelo re-export | `frontend/src/contract/v1.ts:192`; `index.ts:30-61` | S5 |
| P-R6 | O `sub` do operador pode ser o mesmo `auth.users.id` sem colisão com o schema `control_plane` | `0041:53-59` | S1 + teste de unicidade |

---

## 8. Spikes propostos — timeboxed, **não executados**

| ID | Decisão | Timebox | Pergunta | Critério de parada |
|---|---|---|---|---|
| S1 | D-02 | 30 min | Qual o prefixo/formato real de `encrypted_password` em staging local e o hash é verificável (pgcrypto/dep)? | Formato desconhecido → decidir reset (D-02 B/D) antes do ADR |
| S2 | D-03 | 30 min | `auth.mfa_factors` expõe segredo utilizável? Parâmetros do fator (algoritmo/dígitos/período)? | Sem segredo exportável → re-enroll obrigatório |
| S3 | D-04 | 45 min | Guard/Store assíncronos quebram alguma suíte atual? Reuso/restart/logout passam com o schema proposto? | Falha de interface → redesenhar antes do ADR |
| S4 | D-05 | 20 min | `sign({keyid})` e verificação por `kid` funcionam na versão instalada? | Não suportado → alternativa A ou C |
| S5 | D-06 | 20 min | Os schemas aditivos compilam e o frontend os importa sem edição? | Conflito de nome → renomear antes do ADR |

**Nenhum spike foi executado. Nenhum resultado é reivindicado.**

---

## 9. Evidência executada nesta sessão

Comando solicitado no delivery, executado na raiz do repo:

```sh
node -e "import('./.opencode/plugins/lib/prd-adr-pipeline/checks.mjs').then(m=>process.stdout.write(JSON.stringify(m.runPrdChecks(process.cwd()))))"
```

Saída exata:

```json
{"ok":true,"results":[{"id":"PRD-01","status":"PASS","detail":"PRD.md com as 7 seções obrigatórias conformes"},{"id":"ADR-01","status":"PASS","detail":"ADR-INDEX.md 1:1 com ADRs/<dir>/ (sem órfãos)"},{"id":"ADR-02","status":"PASS","detail":"ADR-INDEX.md: sequência e branch conformes"}]}
```

É um **check estrutural** de PRD/ADR sobre `.spec/prd/**` (agregado de todos os PRDs; o ADR-INDEX existente hoje é o de `auth-flows-nest`). Não é `test:run`, `test:gate`, typecheck, build, smoke, E2 nem prova de comportamento. Nenhum outro comando de verificação de código foi executado; nenhum resultado de teste é reivindicado.

---

## 10. Divergências para o orquestrador (engineer não corrige)

1. **Papel do operador**: `MFA_REQUIRED_ROLES = ['superadmin']` (`session-store.ts:13`) vs `super_admin` (`0051_operator_gate.sql:114-122`; `verify-operator/index.ts:14`). O ADR precisa nomear o papel do token do operador.
2. **`aal` vs `mfa`**: o backend lê `mfa` (`token-verifier.ts:79-87`), o frontend lê `aal` (`internal-client.ts:145-158`). Decidir se o novo token emite ambos (recomendado) ou se o frontend muda (toca `operator-gate.ts:120-127`).
3. **`checkResponse`**: o schema v1 do cliente não descreve a resposta real do control-plane (`index.ts:57-61` vs `authz.spec.ts:70`). Resolver por acréscimo, não por edição.
4. **Recuperação**: `internal-client.ts:430` depende do refresh do Supabase; o PRD a mantém parcialmente em §7 (`PRD.md:149`). A fronteira precisa de decisão explícita em D-04.
5. **Reuso de código**: hasher/refresh/throttle/logger vivem em `backend/apps/cliente/src/auth/**`; não há lib de segurança. Extrair para lib compartilhada ou duplicar no control-plane é decisão estrutural do ADR.
6. **`control_plane` sem DDL**: provider e tokens referenciam schema/papel (`database.providers.ts:20-22`), mas nenhuma migration os cria. A DDL aditiva é dependência de D-04/D-02.

---

## 11. Perguntas abertas e pontos de HITL

| ID | Pergunta | Dono | Bloqueia |
|---|---|---|---|
| Q-01 | Credenciais: exportar hash e rehash, ou recriar? Quem autoriza ler `auth.users`? | humano + engineer | D-02, ADR, RF-07 |
| Q-02 | Segredo MFA: migrar ou re-enroll? Qual cifra e qual chave? Janela TOTP? | humano + engineer | D-03, RF-05/RF-06 |
| Q-03 | Refresh persiste no browser? Recuperação fica no Supabase ou migra agora? | humano + engineer | D-04, RF-02/RF-03/RF-09 |
| Q-04 | Nomes de env, `kid`, janela de sobreposição e custódia das chaves | humano + engineer | D-05, RF-01 |
| Q-05 | Forma final dos schemas v1 (check, login, sessão, MFA) | humano + engineer | D-06, RF-10 |
| Q-06 | Como congelar baseline golden/smoke dos fluxos internos? | qa-engineer | D-07, M3/M9/M10 |
| Q-07 | Nome único do papel do operador e claims (`aal` + `mfa`) | humano + engineer | PRE-07, R-ROLE |
| Q-08 | Extrair segurança para lib compartilhada ou duplicar no control-plane? | orquestrador + engineer | ADR, NFR-01 |

**Engineer não aprova nenhuma destas. Nenhuma resposta foi preenchida por inferência.**

---

## 12. Handoff

- **Arquivo**: `.spec/prd/control-plane-auth-nest/RESEARCH.md` (criado agora; único arquivo escrito).
- **Pareceres**: D-02 §4.1 (export + rehash; senão reset), D-03 §4.2 (híbrido; AES-GCM; ±1 passo), D-04 §4.3 (store em DB; sem persistência; recuperação no Supabase + re-login), D-05 §4.4 (mapa `kid` + ativo), D-06 §4.5 (acréscimos aditivos; login `min(1)`); D-07 **BLOQUEADO** (§5). Todos recomendação técnica, nenhuma decisão.
- **Divergências**: §10 (6 itens).
- **Fontes**: §2.1 (`arquivo:linha`), §2.2 (2 notas brain lidas integralmente), §2.3 (RFC 6238 e OWASP ASVS, URL + 2026-12-06); evidência crua em §9.
- **Riscos**: §6 (R-HASH, R-MFA, R-SESSION, R-KEY, R-CONTRACT, R-RECOVERY, R-ENUM, R-ROLE, R-GOLDEN, R-E2, R-SECRET, R-DUALDB).
- **HITL**: Q-01..Q-08 em §11, antes do ADR. Spikes S1..S5 timeboxed e **não executados** (§8). Nenhum teste, smoke, código, ADR, SPEC, TASKS, estado ou Jira produzido aqui.
