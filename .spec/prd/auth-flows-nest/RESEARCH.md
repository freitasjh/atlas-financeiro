# RESEARCH — `auth-flows-nest` (parecer técnico anexo do engineer)

> **prd-id**: `auth-flows-nest` · **Jira**: `AF-6` · **Data**: 2026-12-06 · **Dono do artefato**: engineer
> **Entrada**: `PRD.md` §16 aprovado em 2026-12-06 (`PRD.md:319-325`), D-01 decidida (`PRD.md:267`), D-02..D-05 e D-09 abertas para parecer (`PRD.md:268-275`, `PRD.md:324`).
> **Natureza**: parecer técnico anexo, insumo para ADR. **Não decide, não aprova, não assina PRD/ADR/SPEC/TASKS.** Nenhum código, migration, estado, branch, commit, PR ou Jira foi escrito por este artefato. Idioma pt_BR.

---

## 0. Parecer técnico anexo — síntese

| Campo | Parecer |
|---|---|
| **Status** | Emitido em 2026-12-06; md-only; 5 pareceres (D-02, D-03, D-04, D-05, D-09) com recomendação técnica **não decisória**. |
| **Viabilidade** | Viável em princípio sobre o stack existente (Nest `cliente`, contrato v1 `strictObject`, scrypt nativo, refresh opaco, `fetchWithAuth`). **Condicionada** a D-02 (canal de entrega), D-03 (origem de convite/provisionamento), D-04 (superfície de troca), D-05 (modelo de token sem sessão) e D-09 (faixa de senha). D-06 permanece **BLOQUEADO** por ausência de baseline dos três fluxos. |
| **Riscos** | Enumeração de e-mail, vazamento de token em URL/log, reuso de refresh, divergência de política de senha em 4 camadas, ausência de tela de troca fora de `internal/**`, dependência de `internal/**` dentro de `SetPasswordPage`, R-G (saldo ainda via Supabase), golden sem baseline, E2 como pré-condição de linguagem. Detalhes em §6. |
| **Premissas** | 16 premissas abertas em §7, incluindo as 12 do PRD (`PRD.md:93-107`) e 4 novas deste parecer. Nenhuma promovida a fato. |
| **Fonte** | Código local com `arquivo:linha` (§2.1), 5 notas do brain lidas integralmente (§2.2), 2 fontes externas oficiais com URL e data de consulta 2026-12-06 (§2.3), saída real do `runPrdChecks` (§9). |
| **Ponto de HITL** | Humano decide D-02, D-03, D-04, D-05 e D-09 **antes do ADR**; orquestrador resolve a divergência §16 no corpo do PRD (§10.1); QA resolve D-06; R-G e E2 seguem com dono humano/orquestrador. Engineer não inventa provedor de e-mail, URL, DSN, TTL operacional ou resultado de teste. |

**Recomendações técnicas em uma linha** (não são decisões):

| Decisão | Recomendação técnica | Alternativa principal |
|---|---|---|
| D-02 | Adaptador de entrega na borda Nest, provedor escolhido por humano | Manter GoTrue só como transporte — reintroduz `supabase.auth` |
| D-03 | Invite-only com credencial criada no `CLIENTE_DB` **se** humano confirmar origem do convite | Self-service com provisionamento de tenant — fora de `PRD.md:139-140` |
| D-04 | Tela pública mínima nova, autorizada por HITL, com rota guardada e senha atual | Reutilizar `SetPasswordPage` com `?origem=troca` — acopla a `internal/**` |
| D-05 | Token opaco de uso único, hash SHA-256, tabela aditiva, TTL curto decidido por humano | JWT sem estado — não revogável antes do `exp` |
| D-09 | 15 caracteres sem regras de composição, com plano de transição para contas 12..14 | 12 caracteres por compatibilidade — abaixo da recomendação NIST consultada |

---

## 1. Limites deste parecer

- Escopo de escrita cumprido: **somente este arquivo**. PRD, ADR-INDEX, ADR, SPEC, TASKS, código, config, migrations, `workflow-state.json`, Jira e GitHub intactos.
- Não reivindico execução de suíte, smoke, typecheck, build, E2, nem resultado de teste. O único comando executado nesta sessão foi o check estrutural de PRD/ADR em §9 — reportado cru, sem interpretação de gate de código.
- Spikes em §8 estão **propostos e timeboxed, não executados**. Nenhum resultado de spike é afirmado.
- Onde não há fonte, rotulo **inferência** (ex.: origem legada do teto de 72 bytes em §4.5).

---

## 2. Fontes

### 2.1 Código local (inventário lido nesta sessão)

| Tema | Fonte com linha |
|---|---|
| Import e chamada de signup | `frontend/src/components/auth/SignupForm.tsx:11,100-112,102` |
| DVs CPF/CNPJ e máscara | `frontend/src/components/auth/SignupForm.tsx:24-48,50-63,151-155` |
| Faixa de senha no form | `frontend/src/components/auth/SignupForm.tsx:133,156-159` |
| Estados e injeção de submit | `frontend/src/components/auth/SignupForm.tsx:114,125-131,166` |
| Tela pública de cadastro | `frontend/src/pages/PublicSignupPage.tsx:3,6-12` |
| Solicitação de recuperação | `frontend/src/components/shadcn/auth/forgot-password-form.tsx:9,50-56,73-77,106-114` |
| Classificação do fragmento | `frontend/src/lib/auth-hash-intent.ts:1-8,43-71,77-82` |
| Boot e entrega ao Supabase | `frontend/src/boot/auth-hash-bootstrap.ts:1-4,10-13,19-42,28-31,38-41` |
| Cookie de intenção | `frontend/src/lib/pending-password-setup.ts:1-11,38-45,48-53` |
| Definição de senha | `frontend/src/pages/SetPasswordPage.tsx:10,52-61,63-81,86-90,107-145,152-169,183-188` |
| Acoplamento com `internal/**` | `frontend/src/pages/SetPasswordPage.tsx:12,42-50` |
| Consumidores de tela | `frontend/src/router.tsx:16-17,22-26,70-85`; `frontend/src/pages/LoginPage.tsx:10,24,60-63`; `frontend/src/routes/guards.tsx:138-143` |
| Borda Nest pública | `backend/apps/cliente/src/auth/public-auth.controller.ts:47-92,94-97,106-112,116-159,172-189` |
| Borda Nest autenticada | `backend/apps/cliente/src/auth/auth.controller.ts:31-32,40-48,50-62,64-74` |
| Registro dos módulos | `backend/apps/cliente/src/auth/auth.module.ts:15-34`; `backend/apps/cliente/src/app.module.ts:15-29` |
| Contrato v1 | `backend/libs/shared-contracts/src/v1/index.ts:15-24,30-38,328-357` |
| Hash de senha | `backend/apps/cliente/src/auth/password-hasher.ts:1-12,22-36,44-65,67-72` |
| Refresh opaco | `backend/apps/cliente/src/auth/refresh-service.ts:6-14,28-34,43-59,62-95,145-182` |
| Sessão no cliente | `frontend/src/session/session.ts:40-50,80-90,246-267` |
| Schema `cliente` | `backend/migrations/001_cliente_auth.sql:18-45,47-68,107-117` |
| Edge legada de signup | `supabase/functions/signup-public/index.ts:94-98,110-128,130-150,151-161` |
| RPC de provisionamento | `supabase/migrations/0101_signup_public_rpc.sql:1-21,49-69,227-237` |
| Superfície interna de troca | `frontend/src/internal/guard/password-change-reverification.spec.tsx:1-6,13-22,37-50` |
| Golden existente e escopo | `backend/apps/cliente/test/golden/auth-before.fixture.json:7-15,29-35`; `backend/apps/cliente/test/golden/auth-before.spec.ts:18-35`; `backend/apps/cliente/test/golden/auth-after.spec.ts:23-25,32-41` |
| R-G (saldo em Supabase) | `frontend/src/modules/accounts/service/accounts.service.ts:1,217,252` |
| PRD (entrada) | `.spec/prd/auth-flows-nest/PRD.md:1-6,17-24,91-108,110-143,148-169,263-275,319-325` |

### 2.2 Brain — leitura integral nesta sessão

| Nota | Uso neste parecer |
|---|---|
| `regras/projetos/atlas-financeiro/auth-flows-ciclo-escopo` (2026-12-06) | Escopo afirmado, invariantes, D-02..D-09 abertas, fora: `internal/**`, tenant/PSP, provedor inventado. |
| `arquitetura/projetos/atlas-financeiro/auth-sessao-cliente-auth06-08` (2026-11-24) | Parâmetros scrypt/throttle/RLS e verificações **históricas** daquele ciclo; não reexecutadas aqui. |
| `arquitetura/projetos/projetos/atlas-financeiro/auth-sessao-cliente-adr001` (2026-11-24) | B2 bloqueante, golden humano antes da rota, v1 aditivo. |
| `arquitetura/projetos/atlas-financeiro/security/auth-hash-bridge` (2026-11-18) | Causa raiz do fragmento, `detectSessionInUrl=false`, destinos convite/recuperação, e-mail de recovery entregue via Mailpit naquele ciclo. |
| `sessoes/atlas-financeiro/2026-12-06-auth-flows-prd` | Handoff anterior: PRD 16 seções, PRD-01 PASS, §16 pending naquele momento. |

**Limitação declarada e atualizada**: o PRD afirma que `brain_read` falhou para `auth-sessao-cliente-auth06-08` e trata o conteúdo como snippet/inferência (`PRD.md:6,72,161,292`). Nesta sessão `brain_read` **recuperou as 5 notas integralmente**. Isso não transforma números históricos em medição atual: nenhum resultado de teste de 2026-11-24/2026-11-18 é reivindicado como executado agora.

### 2.3 Fontes externas oficiais (deepsearch)

| Fonte | URL | Consulta | Afirmação usada |
|---|---|---|---|
| OWASP Cheat Sheet Series — Forgot Password | https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html | 2026-12-06 | Resposta uniforme para e-mail existente e inexistente; tempo de resposta uniforme; token aleatório criptográfico, longo, armazenado com segurança, **uso único e com expiração**; não usar `Host` header para montar URL; `Referrer-Policy: no-referrer`; não logar usuário automaticamente após reset; invalidar sessões/links pendentes após comprometimento. |
| NIST SP 800-63B-4 — Password Verifiers | https://pages.nist.gov/800-63-4/sp800-63b/authenticators/ | 2026-12-06 | Mínimo **15 caracteres** para senha como fator único; **MAY** 8 quando usada apenas em MFA; máximo **≥64 caracteres** recomendado; aceitar ASCII imprimível, espaço e Unicode (1 code point = 1 caractere); **proibir** regras de composição; usar blocklist; exigir rate limiting; não exigir troca periódica. |

Sem fonte externa para provedor de e-mail, URL de aplicação, DSN ou segredo: **nenhum é proposto**.

---

## 3. Inventário dos três fluxos — chamadas e ponte de fragmento

### 3.1 Cinco chamadas Supabase nos fluxos

| # | Fluxo | Arquivo:linha | Chamada | Efeito hoje |
|---|---|---|---|---|
| 1 | Signup | `frontend/src/components/auth/SignupForm.tsx:102` | `supabase.functions.invoke("signup-public", { body: payload })` | Cria identidade na Edge (`signup-public/index.ts:118-122`) e provisiona tenant por RPC `service_role` (`:130-150`); compensa com `admin.deleteUser` (`:159-161`). |
| 2 | Recovery (solicitação) | `frontend/src/components/shadcn/auth/forgot-password-form.tsx:54-56` | `supabase.auth.resetPasswordForEmail(values.email, { redirectTo })` | `redirectTo` derivado de `window.location.origin` (`:52`); resposta uniforme para e-mail inexistente (`:73-77`). |
| 3 | Boot / deep-link | `frontend/src/boot/auth-hash-bootstrap.ts:28-31` | `supabase.auth.setSession({ access_token, refresh_token })` | Sessão Supabase gravada a partir do fragmento; intenção gravada no cookie (`:38-41`). |
| 4 | Definir senha (checagem) | `frontend/src/pages/SetPasswordPage.tsx:69-70` | `supabase.auth.getSession()` | Decide `present | absent`; `absent` redireciona para `/link-expirado?motivo=sem-sessao` (`:179-181`). |
| 5 | Definir senha (escrita) | `frontend/src/pages/SetPasswordPage.tsx:110` | `supabase.auth.updateUser({ password })` | Atualiza `encrypted_password`; limpa cookie de intenção (`:152`), toast (`:153-155`), navega para `?retorno=` no convite (`:160-169`). |

Há ainda uma referência em comentário em `frontend/src/lib/auth-hash-intent.ts:8` (`supabase.auth.setSession`) — não é chamada, mas precisa ser reescrita no cutover para que `grep` de M1 (`PRD.md:80`) não produza falso positivo.

### 3.2 Ponte de fragmento (convite/recuperação)

1. `readAuthHashIntent(hash)` classifica `session | error | none` e extrai `access_token`/`refresh_token` (`auth-hash-intent.ts:43-71`); `error_code=otp_expired` ⇒ `expirado` (`:53-59`); sem `refresh_token` ⇒ `invalido` (`:63`).
2. `authHashDestination` devolve `/definir-senha?origem=convite` ou `?origem=recuperacao` (`:77-82`); erro ⇒ `/link-expirado?motivo=<reason>` (`:78`).
3. Boot roda antes do router, reescreve a URL com `history.replaceState` **antes** de `setSession` (`auth-hash-bootstrap.ts:1-4,10-13,23-24`) e só depois entrega o par ao Supabase (`:28-31`). Essa ordem é a defesa contra vazamento do token na barra (R-07).
4. Cookie `pendingPasswordSetup` guarda **só** `userId:origem`, TTL fixo no código, sem token (`pending-password-setup.ts:1-11,38-45,48-53`); `RequireSession` redireciona para `/definir-senha?origem=<origem>` enquanto existir (`guards.tsx:138-143`).
5. `SetPasswordPage` honra `?retorno=` **somente** no convite, passando por `sanitizeReturnTo` (`SetPasswordPage.tsx:56-61`); recuperação cai em `/` (`:58-59`).

### 3.3 Mapa de consumidores (superfície a tocar no cutover)

| Consumidor | Fonte | O que muda |
|---|---|---|
| `PublicSignupPage` → `SignupForm` | `frontend/src/pages/PublicSignupPage.tsx:3,11`; rota `/register` e `/signup` em `frontend/src/router.tsx:84-85` | `postPublicSignup` (`SignupForm.tsx:100-112`) passa a chamar client HTTP com contrato v1; manter `plano` e estado `submitting|rate-limited|...` (`:114`). |
| `LoginPage` → `ForgotPasswordForm` | `frontend/src/pages/LoginPage.tsx:10,24,60-63` | `modo=recuperar` continua selecionando o form; chamada `resetPasswordForEmail` vira rota Nest. |
| `router` → `SetPasswordPage` / `LinkExpiredPage` | `frontend/src/router.tsx:16-21,72-78` | Continua lazy; now `?origem=` e `?motivo=` devem sobreviver ao novo modelo de token. |
| `RequireSession` → cookie de intenção | `frontend/src/routes/guards.tsx:138-143` | Se D-05 não emitir sessão no consumo, este guard muda de semântica (§4.4). |
| `SetPasswordPage` → `internal/**` | `frontend/src/pages/SetPasswordPage.tsx:12,42-50` | "Fora de `internal/**`" (`PRD.md:138`) **não** significa "sem dependência de `internal/**`": a página importa `sanitizeReturnTo` e carrega `use-internal-operator` por import dinâmico para o loop de primeiro acesso. Tocar nela sem HITL pode quebrar `password-change-reverification.spec.tsx:1-6,37-50`. |
| `fetchWithAuth` | `frontend/src/session/session.ts:252-267` | Único ponto de Bearer/refresh; nenhum header `Authorization` montado à mão. |

### 3.4 Lacunas da borda Nest (confirmadas por leitura)

- `PublicAuthController` registra só `POST /auth/login` e `POST /auth/refresh` (`public-auth.controller.ts:94-97,106,172`); `AuthController` registra só `GET /auth/check`, `GET /auth/me`, `POST /auth/logout` (`auth.controller.ts:31-32,40,50,64`). Nenhuma rota de signup, solicitação/consumo de recuperação ou troca autenticada.
- Contrato v1 tem `loginRequest` (`password: z.string().min(12)`, `index.ts:31-34`), `refreshRequest` (`:36-38`), `meEnvelope`/`logoutRequest` (`:334-357`); nenhum schema dos três fluxos. `fieldErrorEnvelopeSchema` já garante `version/field/message` (`:20-24`).
- `AuthModule` registra apenas os dois controllers e providers de sessão (`auth.module.ts:15-34`); `AppModule` apenas importa o módulo (`app.module.ts:15-29`).
- `001_cliente_auth.sql` cria `credenciais`, `refresh_tokens`, `revogacoes`, `mfa` (`:18-45`) com RLS `FORCE` e policy por `app.cliente_sub` (`:47-68`). **Não há tabela de token de recuperação nem de convite/tenant** no `CLIENTE_DB`. Nenhuma referência a `tenant`/`perfil` em `backend/apps/cliente/src/**` foi localizada nesta leitura.
- Provisionamento de tenant hoje vive em RPC do Supabase com `service_role` (`0101_signup_public_rpc.sql:49-69,227-237`) e é chamada pela Edge (`signup-public/index.ts:130-150`). A transação cobre 5 INSERTs, mas **não** cobre `auth.users` (`:18-21`).
- `SecurityLogger` tem payload fechado (`security-logger.ts:4,39,52`) — padrão a reutilizar para qualquer novo evento; nenhum token/senha/PII em log.

---

## 4. Alternativas por decisão

Cada alternativa traz custo, acoplamento, testabilidade, segurança e reversibilidade. "Recomendação técnica" é parecer de engineer, **não decisão humana**.

### 4.1 D-02 — Entrega do link de recuperação (`PRD.md:268`, RF-04/RF-05 em `:119-120`)

**Fato local**: entrega atual é e-mail via Supabase (`PRD.md:292`; nota brain `security/auth-hash-bridge`, 2026-11-18, registro de e-mail via Mailpit naquele ciclo). Nenhum provedor, URL ou DSN de produção aparece no repo; não serão inventados aqui. Exigência: resposta uniforme (`forgot-password-form.tsx:73-77`; OWASP 2026-12-06) e token fora da barra (`auth-hash-bootstrap.ts:10-13`).

| Alternativa | Custo | Acoplamento | Testabilidade | Segurança | Reversibilidade |
|---|---|---|---|---|---|
| **A — Adaptador de entrega na borda Nest**: a rota emite o token e delega o envio a uma porta configurável; implementação escolhida por humano no ADR | Médio: 1 rota + 1 porta + 1 implementação | Baixo: borda não conhece provedor; contrato v1 aditivo | Alta: fake de entrega em teste; resposta 202 uniforme assertível | Boa: token nunca volta no body; sem enumeração; exige throttle na solicitação (OWASP 2026-12-06) | Fácil: trocar implementação ou desligar rota sem apagar legado |
| **B — Manter GoTrue/Supabase só como transporte do e-mail** | Baixo aparente: reusa `resetPasswordForEmail` | Alto: contradiz D-01 e M1 (`PRD.md:33,80`); identidade duplicada (R-05) | Média: depende de Supabase local | Risco: mistura duas sessões e dois donos; fragmento ainda precisa de `setSession` | Difícil: volta a acoplar o fluxo que se quer migrar |
| **C — Devolver o link na resposta da API (sem e-mail)** | Baixo | Baixo | Alta | Inaceitável em produção: token em trânsito/console e oráculo de existência de conta | Fácil de desfazer, mas o vazamento já ocorreu |

**Recomendação técnica**: **A**, com canal/provedor **em branco até decisão humana**. Engineer não escolhe provedor, não escreve URL/DSN e não afirma entrega realizada. Se humano escolher B, o ADR precisa declarar explicitamente a exceção à meta "5 chamadas → 0" do `PRD.md:33`.

**HITL**: humano escolhe canal de entrega e aprova a forma; orquestrador registra a decisão antes do ADR. **Spike S1** timeboxed em §8.

### 4.2 D-03 — Signup self-service vs invite-only e provisioning (`PRD.md:269`, RF-01 em `:116`)

**Fato local**: Edge cria identidade com anon key (`signup-public/index.ts:96-98,115-128`), provisiona tenant/profile por RPC `service_role` em uma transação (`:130-150`; `0101_signup_public_rpc.sql:49-69,227-237`) e compensa falha com `admin.deleteUser` (`:159-161`). A identidade fica **fora** da transação de provisionamento (`0101:18-21`). No `CLIENTE_DB` só existem `credenciais`/`refresh_tokens`/`revogacoes`/`mfa` (`001_cliente_auth.sql:18-45`); nenhuma tabela de convite ou tenant foi localizada em `backend/apps/cliente/src/**`. `PRD.md:139-140` exclui tenant/quota e migrations de domínios fechados.

| Alternativa | Custo | Acoplamento | Testabilidade | Segurança | Reversibilidade |
|---|---|---|---|---|---|
| **A — Self-service completo na borda Nest, com provisionamento** | Alto: nova escrita de tenant/perfil ou ponte com control plane; compensação | Alto: entra em território excluído por `PRD.md:139-140`; exige novo PICCO | Média: IT real precisa dos dois DBs; corrida conta-sem-perfil é difícil de reproduzir | Risco R-01: compensação não atômica, mesma limitação legada (`0101:18-21`) | Difícil: DDL/dados de tenant não são trivialmente desfeitos |
| **B — Invite-only**: Nest cria apenas `cliente.credenciais` para e-mail pré-convidado; perfil/tenant já existe no control plane | Médio: 1 rota + validação de convite | Médio: depende de uma fonte de convite **não localizada** nesta leitura (premissa P-R2) | Alta: conta sem convite é rejeitada antes de qualquer escrita | Boa: reduz conta órfã e duplicação com a Edge | Fácil: desligar rota, manter legado |
| **C — Híbrido**: self-service cria credencial; perfil provisionado por job/outbox assíncrono | Médio-alto | Médio: nova fila/estado | Baixa: janela de corrida com login (M4) | Risco: janela sem perfil (R-01), erro de login logo após signup | Média: rollback da credencial é simples; do job, não |

**Recomendação técnica**: **B**, condicionada a P-R2 (humano confirmar onde vive o convite e qual serviço é dono do perfil). Se humano confirmar self-service sem definir fonte de perfil, a recomendação passa a ser "bloquear e abrir novo PICCO", não "improvisar tenant no `CLIENTE_DB`".

**HITL**: humano + orquestrador decidem self-service vs invite-only e a origem do convite; engineer não inventa DSN, role ou RPC de provisionamento. **Spike S2** timeboxed em §8.

### 4.3 D-04 — Troca autenticada com re-verificação e superfície (`PRD.md:270`, RF-07 em `:122`)

**Fato local**: nenhuma chamada de troca autenticada fora de `frontend/src/internal/**` foi localizada; o spec interno cobre o loop de primeiro acesso e mocka `getSession`/`updateUser` (`password-change-reverification.spec.tsx:1-6,13-22,37-50`). `SetPasswordPage` depende de `internal/**` (`:12,42-50`). Rota guardada existe em `auth.controller.ts:31-32`; `verifyPassword` já é a função canônica (`password-hasher.ts:67-72`). `PRD.md:228` não autoriza tela nova.

| Alternativa | Custo | Acoplamento | Testabilidade | Segurança | Reversibilidade |
|---|---|---|---|---|---|
| **A — Reutilizar `SetPasswordPage` com modo `?origem=troca` e campo de senha atual** | Médio: 1 modo + 1 rota guardada | Alto: arrasta `sanitizeReturnTo`, `use-internal-operator` e a semântica convite/recuperação (`SetPasswordPage.tsx:12,44,56-61`) | Média: precisa cobrir três origens sem confundir títulos (`:183-188`) | Boa se re-verificação estiver na borda; risco de reuso de fluxo de primeiro acesso | Média: desfazer o modo é fácil; desfazer a confusão de origens, não |
| **B — Tela pública mínima nova, fora de `internal/**`, com `fetchWithAuth` e rota guardada** | Médio: 1 rota + 1 componente + 1 schema v1 | Baixo: não toca `SetPasswordPage` nem guard de primeiro acesso | Alta: caso de senha certa/errada isolado; smoke na tela | Boa: `currentPassword` verificado por `verifyPassword`, dono por `Principal.sub`, throttle e log nomeado | Fácil: remover rota/componente sem apagar legado |
| **C — Estender `GET /auth/me` com `currentPassword`** | Baixo | Baixo | Média | Fraca: mistura leitura de perfil com mutação sensível; sem throttle/auditoria próprios | Média |

**Recomendação técnica**: **B**, com dois requisitos não negociáveis no ADR: (1) re-verificação no backend via `verifyPassword` (`password-hasher.ts:67-72`), nunca só no form; (2) payload sem `sub`/`user_id`/`tenant_id` (`index.ts:20-24,328-333`), dono por `Principal.sub` (`auth.controller.ts:52-58`). Pós-troca, humanamente decidir se as famílias de refresh são revogadas — OWASP recomendar invalidação de sessões após recuperação (URL em §2.3, 2026-12-06); **não escolho aqui**.

**HITL**: humano autoriza tela nova (contraria `PRD.md:228`) e decide política de revogação de sessões. Se preferir A, ADR deve aceitar explicitamente o acoplamento com `internal/**` e revisar `PRD.md:138`. **Spike S4** timeboxed em §8.

### 4.4 D-05 — Token de recuperação: hash, TTL, revogação, schema aditivo (`PRD.md:271`, RF-05/RF-06 em `:120-121`)

**Fato local**: hoje o fragmento carrega `access_token` + `refresh_token` do Supabase (`auth-hash-intent.ts:43-71`; `auth-hash-bootstrap.ts:28-31`), e a tela exige sessão presente (`SetPasswordPage.tsx:63-81,175-181`). R-07 (`PRD.md:158`) e `security-logger.ts:4,39,52` definem a fronteira de log.

| Alternativa | Custo | Acoplamento | Testabilidade | Segurança | Reversibilidade |
|---|---|---|---|---|---|
| **A — Token opaco de uso único, hash SHA-256 no DB, tabela aditiva em `cliente`** | Médio: 1 migration + 1 service + 2 rotas | Baixo: reusa padrão de `refresh-service.ts:28-34,62-95` e RLS de `001:47-68` | Alta: emissão, expiração, uso, reuso e revogação são casos isolados | Forte: DB guarda só hash; token fora da URL após `replaceState`; revogável | Fácil: DDL aditiva + desligar rotas; legado permanece |
| **B — JWT assinado com `exp`, sem estado no DB** | Baixo | Médio: exige chave, rotação e validação de `iss/aud` | Média | Fraca para este caso: não revogável antes do `exp`; risco de chave; divergente do padrão local | Difícil: tokens emitidos não podem ser invalidados sem nova chave |
| **C — Código curto (PIN) digitado na tela** | Médio | Médio: muda `SetPasswordPage` e a ponte de fragmento | Média | Exige throttle e armazenamento em hash (NIST 2026-12-06); UX nova | Média |

**Recomendação técnica**: **A**. Modelo proposto em §5 — não é decisão e não é DDL aplicada. Dois impactos precisam ir ao ADR: (1) se o consumo **não** emite sessão (recomendação OWASP 2026-12-06: login normal após reset), `SessionCheck` de `SetPasswordPage.tsx:63-81,175-181` e o guard de `guards.tsx:138-143` mudam — conflito com PRE-07 (`PRD.md:101`); (2) a leitura por hash precisa de uma função `SECURITY DEFINER` estreita, análoga a `cliente.sub_por_hash_refresh` (`refresh-service.ts:66-72`; `001:107-117`), porque o link é consumido sem sessão — premissa P-R3.

**HITL**: humano + engineer decidem TTL operacional, revogação e se o consumo cria sessão; D-06 (QA) fornece o baseline. **Spike S3** timeboxed em §8.

### 4.5 D-09 — Política de senha (`PRD.md:275`, R-03 em `:154`)

**Fato local — quatro regras convivendo hoje**:

| Camada | Regra | Fonte |
|---|---|---|
| Form de signup | 8..72 **bytes** UTF-8 | `SignupForm.tsx:133,156-159` |
| Contrato de login | `z.string().min(12)` | `index.ts:31-34` |
| Hasher nativo | `MIN_PASSWORD_LENGTH = 12`, medido por `password.length` (UTF-16) | `password-hasher.ts:4,54-57,60-68` |
| Tela de definir senha | `z.string().min(6)` | `SetPasswordPage.tsx:86-90` |

Consequência mecânica: cadastro aceita senha que o login rejeita (`PRD.md:154`), e a tela de recuperação aceita senha ainda mais curta. Para Unicode, bytes e `String.length` não coincidem; NIST conta 1 code point por caractere (URL em §2.3, 2026-12-06). A origem do teto de 72 bytes é **inferência** (provável herança de limite de bcrypt/GoTrue); não há fonte no repo que o comprove.

| Alternativa | Custo | Acoplamento | Testabilidade | Segurança | Reversibilidade |
|---|---|---|---|---|---|
| **A — Unificar em 12 caracteres em todas as camadas, manter teto 72 bytes** | Baixo: 3 pontos + i18n | Baixo: contrato, hasher e forms | Alta: limites testáveis nos 4 pontos | Razoável; 12 fica abaixo do mínimo NIST consultado | Fácil: desfazer ajustes de validação |
| **B — Adotar 15 caracteres, sem composição, aceitar espaço/Unicode, teto ≥64 caracteres** | Médio: muda login/signup/set-password, textos e contas existentes | Médio: exige política de migração para contas 12..14 | Alta | Alinhada à fonte NIST consultada; blocklist e throttle permanecem fora desta fatia | Difícil para usuários com senha atual de 12..14 caracteres (precisarão recuperar) |
| **C — Baixar hasher/contrato para 8 bytes e manter form** | Baixo | Baixo | Alta | Fraca: ~8 chars ASCII como fator único, contraria NIST | Fácil, mas enfraquece a base |

**Recomendação técnica**: **B como direção**, com plano de transição decidido por humano; se produto optar por compatibilidade imediata, **A** com bloqueio de novas senhas abaixo do novo mínimo. Em ambos, padronizar a **unidade** (caracteres/code points, não bytes) em form, contrato e hasher, e remover a regra `min(6)` de `SetPasswordPage.tsx:86-90`.

**HITL**: humano escolhe faixa, unidade e destino das contas com senha 12..14 caracteres. **Spike S5** timeboxed em §8.

---

## 5. Modelo de token e TTL — proposta técnica (não decidida, não aplicada)

| Elemento | Proposta | Justificativa local / fonte |
|---|---|---|
| Formato | Opaco, gerado por CSPRNG (`randomBytes`) | Padrão de `refresh-service.ts:32-34` e `password-hasher.ts:62`; JWT descartado em §4.4 |
| Armazenamento | Só `token_hash` (SHA-256); token cru nunca em DB, log, erro ou URL persistida | `refresh-service.ts:28-30`; `security-logger.ts:4,39,52` |
| Tabela aditiva (descrição, sem DDL) | `sub`, `token_hash` (único), `origem` (`recuperacao`/`convite`), `estado` (`ativo`/`usado`/`revogado`), `expira_em`, `criado_em`, `consumido_em` | Espelha `refresh_tokens` em `001_cliente_auth.sql:25-33`; migration nova, `001` intacta (`PRD.md:140`) |
| RLS | `FORCE` + policy por `sub = current_setting('app.cliente_sub')` | `001_cliente_auth.sql:47-68` |
| Lookup sem sessão | Função `SECURITY DEFINER` estreita, análoga a `cliente.sub_por_hash_refresh` | `refresh-service.ts:66-72`; `001:107-117`; premissa P-R3 |
| Consumo | Transição atômica `ativo → usado` (`UPDATE ... WHERE estado='ativo' RETURNING`); reuso revoga o token e os demais pendentes do mesmo `sub`, **sem** tocar famílias de refresh | Padrão de `refresh-service.ts:88-95`; reuso de refresh continua em `:80-95` |
| TTL | **Curto, em minutos; valor exato é decisão humana.** Nenhum número de expiração é fixado neste parecer | OWASP exige expiração (URL em §2.3, 2026-12-06); `PRD.md:271` deixa TTL em aberto |
| Renovação | Reemissão só após nova solicitação; renovação automática fora do escopo | Evita token de longa vida; spike S3 |
| Revogação | Uso único, expiração, revogação explícita e revogação de pendentes após sucesso | OWASP recomenda invalidar links pendentes (URL em §2.3, 2026-12-06) |
| Entrega ao frontend | Fragmento, lido por `readAuthHashIntent` (`:43-71`) e limpo por `replaceState` **antes** de qualquer navegação (`auth-hash-bootstrap.ts:10-13,23-24`) | Mantém R-07 sob controle; muda o payload do fragmento |
| Pós-consumo | Sem `supabase.auth.setSession`; sem access/refresh emitidos pela recuperação; login normal | OWASP recomenda login normal após reset (URL em §2.3, 2026-12-06); conflito PRE-07 em §4.4 |

---

## 6. Riscos

| ID | Risco | Evidência | Guarda / dono |
|---|---|---|---|
| R-ENUM | Enumeração de e-mail na solicitação de recuperação | `forgot-password-form.tsx:73-77`; OWASP 2026-12-06 | Resposta **e tempo** uniformes; throttle;RF-04 (`PRD.md:119`) |
| R-TOKEN | Token em URL, log ou erro | `auth-hash-intent.ts:43-71`; `auth-hash-bootstrap.ts:10-13`; `PRD.md:158` | Hash no DB, `replaceState` antes da navegação, `SecurityLogger` fechado; D-05 |
| R-REFRESH | Reuso de refresh / duplicação de família ao misturar sessões legada e Nova | `refresh-service.ts:80-95,149-182`; `auth-hash-bootstrap.ts:28-31`; `PRD.md:156` | Não emitir refresh no consumo da recuperação; D-05/D-06; PRE-02 |
| R-SENHA | Política divergente em quatro camadas | `SignupForm.tsx:156-159`; `index.ts:31-34`; `password-hasher.ts:4,54-57`; `SetPasswordPage.tsx:86-90` | D-09 antes do ADR; RF-02/RF-08 |
| R-SURFACE | Ausência de tela de troca fora de `internal/**` | varredura em `frontend/src`; `password-change-reverification.spec.tsx:1-6`; `PRD.md:21,155` | D-04 com HITL; nenhuma tela autorizada por este parecer |
| R-INTERNAL | `SetPasswordPage` depende de `internal/**` apesar de "fora de `internal/**`" | `SetPasswordPage.tsx:12,42-50` | Declarar no ADR; não editar `internal/**` sem novo PICCO |
| R-PROV | Conta criada sem perfil/tenant; compensação não transacional | `signup-public/index.ts:130-161`; `0101_signup_public_rpc.sql:18-21`; `PRD.md:152` | D-03 antes do ADR; M4 |
| R-G | 401 remanescente por saldo ainda via Supabase fora das telas migradas | `frontend/src/modules/accounts/service/accounts.service.ts:217,252`; `PRD.md:81,88` | **Declarado, não corrigido aqui**; ameaça M2 (0 401 em página limpa); dono humano + orquestrador; precedente em `.spec/prd/cards-invoices-nest/RESEARCH.md:151` |
| R-GOLDEN | Golden **BLOQUEADO** para os três fluxos | Existe `auth-before.fixture.json`, mas o escopo é `GET /auth/check` e `POST /contracts/validate` (`auth-before.fixture.json:15`; `auth-before.spec.ts:26-35`; `auth-after.spec.ts:32-41`); nenhum baseline de signup/recovery/troca localizado | D-06 com QA; 0 divergência **não** pode ser reivindicada; não confundir "sem fixture alguma" com "sem fixture destes fluxos" |
| R-E2 | Isolamento em produção não provado | `PRD.md:258`; brain `auth-sessao-cliente-adr001` (B2 bloqueante) | Pré-condição de linguagem; 0 afirmação de isolamento antes de E2 |
| R-BRAIN | Contexto prévio tratado como snippet no PRD | `PRD.md:6,72,161` | Nesta sessão `brain_read` recuperou as notas; números históricos não reexecutados (§2.2) |
| R-DV | Divergência §16 no corpo do PRD | `PRD.md:5,10,12,296,301,314` vs `:321` | Orquestrador resolve; não editei PRD (§10.1) |

---

## 7. Premissas não validadas

| ID | Premissa | Origem | Teste que a valida |
|---|---|---|---|
| PRE-01 | scrypt nativo `2^17/8/1` permanece a única derivação | `PRD.md:95`; `password-hasher.ts:3-12` | Comparar parâmetros antes/depois e login |
| PRE-02 | Refresh opaco, SHA-256, rotação e família intactos | `PRD.md:96`; `refresh-service.ts:28-95` | Teste de reuso e logout |
| PRE-03 | Access em memória e espelho do refresh inalterados | `PRD.md:97`; `session.ts:47-50,86-90` | Varredura de storage/cookie |
| PRE-04 | v1 aditivo, `strictObject`, sem dono no payload | `PRD.md:98`; `index.ts:20-24` | Payload com `sub` ⇒ 400 com `field` |
| PRE-05 | CPF/CNPJ e faixa de senha sobrevivem na borda | `PRD.md:99`; `SignupForm.tsx:24-48,156-159` | DVs e limites nos dois lados |
| PRE-06 | D-02 decidida sem provedor inventado | `PRD.md:100` | HITL + ADR sem URL/DSN novos |
| PRE-07 | Convite/recuperação, `?retorno=` e cookie preservados | `PRD.md:101`; `auth-hash-intent.ts:77-82` | Percorrer as duas origens na tela |
| PRE-08 | Troca verifica senha atual com o mesmo hasher | `PRD.md:102`; `password-hasher.ts:67-72` | Senha errada rejeitada |
| PRE-09 | Frontend consome v1 via `fetchWithAuth` | `PRD.md:103`; `session.ts:252-267` | Grep + smoke |
| PRE-10 | Erros nomeados e i18n `auth.*`/`tenant.*` permanecem | `PRD.md:104`; `forgot-password-form.tsx:106-114` | Forçar 400/429/401 na tela |
| PRE-11 | Escopo fechado (`internal/**`, tenant/quota/PSP, migrations 002..010) | `PRD.md:105` | `git diff` antes de cada PR |
| PRE-12 | Nenhuma afirmação de isolamento em produção | `PRD.md:106` | Revisão de linguagem do handoff |
| P-R1 | Há adaptador/transporte configurável no repo para entrega de e-mail sem escolher provedor | não localizado; varredura limitada nesta sessão | S1 |
| P-R2 | Existe fonte de convite e serviço dono do perfil/tenant acessível à borda | não localizado em `backend/apps/cliente/src/**`; RPC legada em `0101:49-69` | S2 |
| P-R3 | Leitura por hash sem sessão é possível sob RLS com função estreita | analogia em `refresh-service.ts:66-72`; `001:107-117` | S3 |
| P-R4 | Consumir recuperação sem criar sessão não quebra a semântica de `SetPasswordPage`/`RequireSession` | `SetPasswordPage.tsx:63-81,175-181`; `guards.tsx:138-143` | S3 + HITL D-05 |

---

## 8. Spikes propostos — timeboxed, **não executados**

| ID | Decisão | Timebox | Pergunta | Critério de parada |
|---|---|---|---|---|
| S1 | D-02 | 30 min | Quais adaptadores/configurações de entrega existem no repo sem escolher provedor? | Achado → constatar em RESEARCH/ADR; não achado → HITL obrigatório |
| S2 | D-03 | 45 min | Onde vive o convite e quem é dono do perfil/tenant accessível ao app `cliente`? | Sem fonte → bloquear self-service e pedir novo PICCO |
| S3 | D-05 | 45 min | Função `SECURITY DEFINER` estreita + RLS permitem consumir token sem sessão; DDL aditiva aplica em Postgres local? | Falha de RLS ou DDL → rever modelo antes do ADR |
| S4 | D-04 | 30 min | Existe superfície de troca fora de `internal/**` em outro módulo não localizada na varredura? | Nenhuma → HITL autoriza tela nova |
| S5 | D-09 | 20 min | Quais textos i18n e fixtures dependem de `min(6)`/`min(12)`/8..72 bytes? | Inventário de chaves; nenhuma faixa é escolhida no spike |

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

É um **check estrutural** de PRD/ADR. Não é `test:run`, `test:gate`, typecheck, build, smoke, E2 nem prova de comportamento. Nenhum outro comando de verificação de código foi executado; nenhum resultado de teste é reivindicado.

---

## 10. Divergências para o orquestrador (engineer não corrige)

1. **§16 aprovado vs corpo pendente**: `PRD.md:321` registra aprovação HITL em 2026-12-06, mas `:5,10,12,296,301,314` ainda dizem "pending"/"parcial — aguarda §16". Tratei §16 como canônico, conforme o PICCO. PRD não foi editado.
2. **Brain `auth06-08`**: PRD `:6,72,161,292` declara `brain_read` falho e snippet-only; nesta sessão a nota foi lida integralmente (§2.2). Números históricos continuam rotulados como históricos, não como medição atual.
3. **Numeração do PICCO**: contexto do PICCO cita `SignupForm.tsx:9,20-45`, `forgot-password-form.tsx:9,50-56`, `SetPasswordPage.tsx:52-61`; a leitura integral confirma as linhas oficiais do PRD (`:11,24-48,100-112`, `:54-56`, `:69-70,110`). Usei as linhas verificadas.
4. **Superfície de troca**: PRD `:21` diz "nenhuma tela fora de `internal/**`"; confirmado. Mas `SetPasswordPage.tsx:12,44` **depende** de `internal/**` — fronteira mais fina do que o PRD descreve.
5. **Golden**: PRD `:272` fala em "sem baseline" para D-06; existe `auth-before.fixture.json`, porém com escopo de `/auth/check` e `/contracts/validate` (`auth-before.fixture.json:15`; `auth-before.spec.ts:26-35`). Formulação correta: **sem baseline dos três fluxos**, não "sem fixture alguma".
6. **Entrega do link**: PRD `:292` afirma e-mail via Supabase, coerente com a nota brain `security/auth-hash-bridge`; nenhum código de provedor de e-mail foi localizado no repo. Nenhum provedor foi inventado.

---

## 11. Perguntas abertas e pontos de HITL

| ID | Pergunta | Dono | Bloqueia |
|---|---|---|---|
| Q-01 | Qual canal/provedor entrega o link de recuperação? | humano + orquestrador | D-02, ADR, RF-04/RF-05 |
| Q-02 | Signup self-service ou invite-only? Onde vive o convite e quem é dono do perfil/tenant? | humano + orquestrador | D-03, RF-01, M4 |
| Q-03 | Autoriza tela pública nova de troca? Revogar sessões após a troca? | humano | D-04, RF-07 |
| Q-04 | TTL do token, revogação e se o consumo cria sessão? | humano + engineer | D-05, RF-05/RF-06 |
| Q-05 | Faixa/unidade de senha e destino das contas 12..14 caracteres? | humano | D-09, RF-02/RF-08 |
| Q-06 | Como congelar baseline golden dos três fluxos? | qa-engineer | D-06, M5/M7 |
| Q-07 | Como declarar R-G sem prometer M2 antes do smoke? | humano + orquestrador | M2 |
| Q-08 | Corrigir divergência §16 no corpo do PRD? | orquestrador | rastreabilidade do ADR |
| Q-09 | Release alvo e janela do smoke (375/1280)? | humano | D-07 (`PRD.md:273`) |

**Engineer não aprova nenhuma destas. Nenhuma resposta foi preenchida por inferência neste parecer.**

---

## 12. Handoff

- **Arquivo**: `.spec/prd/auth-flows-nest/RESEARCH.md` (criado agora; único arquivo escrito).
- **Pareceres**: D-02 §4.1 (adaptador, provedor em branco), D-03 §4.2 (invite-only condicionado a P-R2), D-04 §4.3 (tela mínima nova com HITL), D-05 §4.4 + modelo em §5 (opaco/hash/TTL curto), D-09 §4.5 (15 caracteres com transição) — todos recomendação técnica, nenhuma decisão.
- **Divergências**: §10 (8 itens); R-G e golden BLOQUEADO em §6; E2 em §6.
- **Fontes**: §2.1 (`arquivo:linha`), §2.2 (5 notas brain lidas integralmente), §2.3 (OWASP e NIST, URL + 2026-12-06); evidência crua em §9.
- **Riscos**: §6 (R-ENUM, R-TOKEN, R-REFRESH, R-SENHA, R-SURFACE, R-INTERNAL, R-PROV, R-G, R-GOLDEN, R-E2, R-BRAIN, R-DV).
- **HITL**: Q-01..Q-09 em §11, antes do ADR. Spikes S1..S5 timeboxed e **não executados** (§8). Nenhum teste, smoke, código, ADR, SPEC, TASKS, estado ou Jira produzido aqui.
