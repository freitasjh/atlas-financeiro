# PRD — Fluxos de auth no Nest (`auth-flows-nest`)

> **prd-id**: `auth-flows-nest` · casa em `.spec/prd/auth-flows-nest/` · **Jira**: `AF-6` (História, Backlog, criada 2026-12-06)
> **Escopo de escrita**: somente este PRD e a issue `AF-6` com 1 comentário do product-manager. RESEARCH.md, ADR-INDEX, ADR, SPEC, TASKS, código, branch, commit e PR não são escritos aqui.
> **Idioma**: pt_BR · **Data do registro**: 2026-12-06 · **§16**: aprovado em 2026-12-06 (HITL) — decisão de migrar e aprovação do PRD registradas.
> **Regras que governam a fatia**: `brain: regras/projetos/atlas-financeiro/prompt-patterns/escopo-dominio-sem-fronteira`, `brain: regras/projetos/atlas-financeiro/budgets-ciclo-escopo` (2026-12-06), `brain: regras/global/global/backend-exige-frontend-integrado`, `brain: regras/global/global/checklist-fechamento-fatia-migracao`, `brain: regras/global/global/jira-transicao-por-agente` (2026-12-05). Nota `arquitetura/projetos/atlas-financeiro/auth-sessao-cliente-auth06-08` existe apenas como snippet de `brain_search`; `brain_read` falhou nesta sessão — fonte integral não confirmada, tratada como inferência, nunca como fato.

## 1. Cabeçalho

- Status: proposto — §16 pendente; nenhum ADR aberto
- Decisor: humano — decisão de migrar signup, recovery e troca de senha para a borda Nest registrada em 2026-12-06 pelo orquestrador
- Aprovador: humano — único campo de aprovação é §16, ainda não preenchido
- Data: 2026-12-06
- Release alvo: a definir — nenhuma data inventada (D-07)
- Fontes: decisão humana 2026-12-06 (PICCO, `open_questions` vazio); `frontend/src/components/auth/SignupForm.tsx:11,24-48,100-112,151-163,218-258,279-292`; `frontend/src/pages/PublicSignupPage.tsx:6-12`; `frontend/src/components/shadcn/auth/forgot-password-form.tsx:9,50-78,82-95,106-114`; `frontend/src/lib/auth-hash-intent.ts:1-8,43-71,77-82`; `frontend/src/boot/auth-hash-bootstrap.ts:1-8,19-42`; `frontend/src/pages/SetPasswordPage.tsx:10,52-61,67-81,107-173,175-188`; `frontend/src/lib/pending-password-setup.ts:1-11`; `supabase/functions/signup-public/index.ts:97-98,118-122,130-150,159-161`; `backend/apps/cliente/src/auth/public-auth.controller.ts:94-112,172-189`; `backend/apps/cliente/src/auth/auth.controller.ts:31-74`; `backend/apps/cliente/src/auth/password-hasher.ts:1-12,44-64`; `backend/apps/cliente/src/auth/refresh-service.ts:1,29,62-93,149-181`; `backend/apps/cliente/src/auth/security-logger.ts:4,39,52`; `backend/libs/shared-contracts/src/v1/index.ts:20-24,31-36,57,334-356`; `backend/apps/cliente/src/app.module.ts:3-34`; `backend/migrations/001_cliente_auth.sql:18-21,48-62,89-117`; `frontend/src/session/session.ts:47,50,86-90,141,252-267`; PRDs `.spec/prd/budgets-nest/PRD.md` e `.spec/prd/ofx-import-nest/PRD.md` lidos como padrão de artefato; brain paths acima; Jira `AF-6`

Problema: os três fluxos de auth ainda viram o Supabase. No signup, `frontend/src/components/auth/SignupForm.tsx:11` importa `supabase` e `:100-112` chama `supabase.functions.invoke("signup-public")`; a tela pública é `frontend/src/pages/PublicSignupPage.tsx:6-12`. A validação de CPF/CNPJ é local (`SignupForm.tsx:24-48`) e entra no superRefine em `:151-163`; a senha aceita 8..72 bytes em `:156-159`, enquanto o contrato de login exige no mínimo 12 caracteres (`backend/libs/shared-contracts/src/v1/index.ts:31-34`) e o hasher nativo também (`backend/apps/cliente/src/auth/password-hasher.ts:3,55-57`) — divergência endereçada em D-09. A Edge legada cria conta com `anon.auth.signUp` (`supabase/functions/signup-public/index.ts:118-122`), provisiona tenant/profile por RPC `create_tenant_for_public_signup` com service_role (`:130-150`), registra auditoria (`:151-158`) e compensa com `admin.deleteUser` (`:159-161`).

Recovery: `frontend/src/components/shadcn/auth/forgot-password-form.tsx:9` importa `supabase`; `:50-56` chama `supabase.auth.resetPasswordForEmail` com `redirectTo` na origem da janela (`:52`); `:73-77` presume resposta uniforme para e-mail inexistente. O fragmento da URL é classificado por `frontend/src/lib/auth-hash-intent.ts:43-71` e destinado a `/definir-senha?origem=recuperacao` ou `?origem=convite` em `:77-82`; o boot `frontend/src/boot/auth-hash-bootstrap.ts:19-42` reescreve a URL e entrega o par a `supabase.auth.setSession` (`:28-31`), gravando o cookie de intenção (`:38-41`; `frontend/src/lib/pending-password-setup.ts:1-11`). `frontend/src/pages/SetPasswordPage.tsx:10,69-70,110` usa `supabase.auth.getSession` e `supabase.auth.updateUser`; `:56-61` distingue convite de recuperação e honra `?retorno=` só no convite.

Troca autenticada: não foi localizada tela fora de `frontend/src/internal/**` que troque a senha do usuário autenticado — a busca por `changePassword`/`alterar senha` em `frontend/src` retorna apenas `SetPasswordPage.tsx:110` e specs dentro de `frontend/src/internal/` (fora de escopo, §7). O critério de aceite exige re-verificação da senha atual; a superfície e a semântica ficam em D-04, sem tela nova autorizada por este PRD.

Borda Nest observada: `backend/apps/cliente/src/auth/public-auth.controller.ts:94,106,172` expõe só `POST /auth/login` e `POST /auth/refresh`; `backend/apps/cliente/src/auth/auth.controller.ts:31,40,50,64` expõe `GET /auth/check`, `GET /auth/me` e `POST /auth/logout`. O contrato v1 tem `loginRequest`, `refreshRequest`, `checkResponse`, `meResponse`, `logoutRequest` (`backend/libs/shared-contracts/src/v1/index.ts:31-36,57,334-356`) e nenhum schema de signup, recuperação ou troca. `backend/apps/cliente/src/app.module.ts:3-34` registra `AuthModule`, mas nenhuma rota dos três fluxos. Invariantes a preservar: scrypt nativo `N=2^17, r=8, p=1` com `maxmem` de 256 MiB (`password-hasher.ts:3-12,44-64`), refresh opaco com hash SHA-256, rotação atômica e revogação de família (`refresh-service.ts:29,62-93,149-181`), dono por `Principal.sub` com GUC por transação (`auth.controller.ts:52-58`; `backend/migrations/001_cliente_auth.sql:48-62`), e `fetchWithAuth` com access em memória e espelho do refresh em storage (`frontend/src/session/session.ts:47,50,86-90,252-267`). Nenhum número de throttle é reivindicado: o filtro existe em `public-auth.controller.ts:27-31,56-65,117`, mas o limiar numérico veio só de snippet de brain.

E1 — resultado desejado? Respondido pelo orquestrador em 2026-12-06: migrar os três fluxos para a borda Nest, frontend consumindo contrato v1 e os três fluxos provados na tela (§2, §6). E2 — cliente afetado? Respondido pelo orquestrador em 2026-12-06: visitante que se cadastra, usuário que esqueceu a senha, usuário autenticado que troca a senha e operador que acompanha o browser (§4, §8).

> ❓ Validação: a dor existe hoje e dói o bastante para justificar a mudança? (sim — 5 chamadas `supabase.auth`/functions nos fluxos em `SignupForm.tsx:102`, `forgot-password-form.tsx:54`, `auth-hash-bootstrap.ts:28`, `SetPasswordPage.tsx:69-70,110`; ausência de rotas em `public-auth.controller.ts:106,172` e `auth.controller.ts:40,50,64`; decisão humana 2026-12-06)

## 2. Objetivo mensurável

Levar signup, recovery e troca de senha para a borda Nest com contrato v1 aditivo: o backend cria conta/perfil, emite e consome a intenção de recuperação e valida a senha atual na troca; o frontend troca as chamadas `supabase.auth`/functions por um client HTTP com `fetchWithAuth`, preservando CPF/CNPJ, semântica convite/recuperação, erros nomeados e i18n; os três fluxos são verificados na tela no browser.

- Métrica de sucesso: 5 chamadas Supabase nos fluxos → 0 em signup, forgot-password, boot/deep-link e definir/trocar senha; rotas dos três fluxos ausentes em `public-auth.controller.ts:106,172` e `auth.controller.ts:40,50,64` → registradas e respondendo com envelope v1 no smoke; 0 401 em página limpa; signup cria conta/perfil e habilita login; recuperação emite link/token e `SetPasswordPage` redefine a senha; troca autenticada aceita senha atual e falha com senha errada; greps 0 `supabase.auth` e 0 token em log/erro; detalhamento, janelas e donos em §5.
- Sinal de rollback: 401 persistente após o 1 refresh de `fetchWithAuth` (`frontend/src/session/session.ts:252-267`), conta criada sem perfil, link de recuperação emitido sem forma decidida (D-02), troca com senha errada aceita, scrypt/rotação/revogação alterados, token em log/erro, ou console sujo/quebra em 375/1280 → abortar cutover e manter a fiação anterior sem apagar a substituta; prazo: imediato, durante o smoke de fechamento, antes do PR.

> ❓ Validação: o objetivo é mensurável e não descreve a solução? (sim — limiares em §5, comandos em §9; nenhum comando de teste ou smoke executado por este PRD)

## 3. Contexto e hipóteses de valor

- Hipóteses de valor (C4 — cada uma com refutação observável):

| ID | Hipótese | Refutação observável | Fonte |
|---|---|---|---|
| H1 | Migrar os três fluxos remove a dependência de sessão Supabase e o 401 | Smoke ainda registra 401 nos fluxos, ou `grep` por `supabase.auth` ainda encontra chamada | PICCO 2026-12-06; `SignupForm.tsx:11,102`; `forgot-password-form.tsx:9,54`; `auth-hash-bootstrap.ts:28`; `SetPasswordPage.tsx:10,69-70,110` |
| H2 | Signup na borda cria conta/perfil e habilita login sem perder CPF/CNPJ | Conta criada sem perfil, login falha após signup, CPF/CNPJ inválido aceito | `supabase/functions/signup-public/index.ts:118-122,130-150`; `SignupForm.tsx:24-48,151-163`; `backend/migrations/001_cliente_auth.sql:18-21` |
| H3 | Recuperação emitida pelo Nest continua redimindo senha na tela | Link/token não redime, `SetPasswordPage` não redefine, ou origem convite/recuperação trocada | `forgot-password-form.tsx:50-56`; `auth-hash-intent.ts:43-82`; `auth-hash-bootstrap.ts:19-42`; `SetPasswordPage.tsx:56-61,107-173` |
| H4 | Troca autenticada re-verifica a senha atual | Senha errada aceita, senha correta rejeitada, ou erro expõe PII | PICCO 2026-12-06; `password-hasher.ts:44-64`; `public-auth.controller.ts:140-146` |
| H5 | Invariantes de sessão sobrevivem à migração | Parâmetros scrypt mudam, refresh não é rotacionado/revogado, ou access é gravado em storage/cookie | `password-hasher.ts:3-12,44-64`; `refresh-service.ts:29,62-93,149-181`; `session.ts:47,50,86-90`; brain snippet (integral não confirmada) |
| H6 | Contrato v1 permanece aditivo e sem dono no payload | Schema existente muda de forma, ou `user_id`/`tenant_id`/`sub` entra no request | `backend/libs/shared-contracts/src/v1/index.ts:20-24,31-36,334-356`; PRDs `budgets-nest`/`ofx-import-nest` como padrão congelado |
| H7 | Erros nomeados e i18n preservam a experiência | Erro cru aparece, chave `auth.*` desaparece, ou `role="alert"` some | `forgot-password-form.tsx:57-70,106-114`; `SetPasswordPage.tsx:111-145,199-207`; `SignupForm.tsx:245-277,315-323` |
| H8 | Escopo fechado evita virar ciclo de MFA/tenant/PSP | Aparece diff em `frontend/src/internal/**`, quota/tenant/PSP ou migrations de domínios fechados | PICCO 2026-12-06; `supabase/functions/mfa-recovery-codes/index.ts`; §7 |

> ❓ Validação: toda hipótese de valor tem refutação observável? (sim — H1..H8; fontes com `arquivo:linha` e data)

## 4. Público, impacto e evidências

Público: visitante da tela pública de cadastro (`PublicSignupPage.tsx:6-12`), usuário na tela de esquecimento de senha (`forgot-password-form.tsx:24-78`), usuário autenticado na troca de senha (superfície em D-04), operador que acompanha console/rede no browser. Impacto esperado: os três fluxos passam a ser decididos pela borda Nest com contrato v1, sem sessão Supabase; nenhuma receita nova é prometida.

Oportunidade-alvo: "quero me cadastrar, recuperar o acesso e trocar minha senha sem depender do Supabase Auth, com as mesmas telas e validações de hoje".

| Oportunidade | Fonte | Data | Sinal observado |
|---|---|---|---|
| Decisão humana de migrar os três fluxos | decisão do orquestrador 2026-12-06 (PICCO, `open_questions` vazio) | 2026-12-06 | Escopo afirmado: signup, recovery, troca de senha; backend e frontend |
| Signup depende de Edge/Functions do Supabase | `frontend/src/components/auth/SignupForm.tsx:11,100-112`; `supabase/functions/signup-public/index.ts:97-98,118-150` | 2026-12-06 | `supabase.functions.invoke` no cliente; signUp + provision por RPC + compensação |
| CPF/CNPJ e senha validados no cliente | `frontend/src/components/auth/SignupForm.tsx:24-48,151-163` | 2026-12-06 | DVs idênticos às regras legadas; 8..72 bytes no form |
| Recovery depende de `supabase.auth` | `frontend/src/components/shadcn/auth/forgot-password-form.tsx:9,50-56`; `frontend/src/lib/auth-hash-intent.ts:43-82`; `frontend/src/boot/auth-hash-bootstrap.ts:28-41` | 2026-12-06 | `resetPasswordForEmail`, `setSession` no boot e cookie de intenção |
| Definição de senha depende de `supabase.auth` | `frontend/src/pages/SetPasswordPage.tsx:10,69-70,110-145` | 2026-12-06 | `getSession` + `updateUser`; convite vs recuperação em `:56-61` |
| Borda Nest cobre só login/refresh/check/me/logout | `backend/apps/cliente/src/auth/public-auth.controller.ts:106,172`; `backend/apps/cliente/src/auth/auth.controller.ts:40,50,64`; `backend/libs/shared-contracts/src/v1/index.ts:31-36,334-356` | 2026-12-06 | Nenhum schema ou rota para os três fluxos |
| Invariantes de auth já implementadas | `backend/apps/cliente/src/auth/password-hasher.ts:3-12,44-64`; `backend/apps/cliente/src/auth/refresh-service.ts:29,62-93,149-181`; `backend/migrations/001_cliente_auth.sql:18-21,48-62` | 2026-12-06 | scrypt nativo, refresh com hash/rotação/família, RLS por `app.cliente_sub` |
| Sessão do cliente: access em memória, refresh espelhado | `frontend/src/session/session.ts:47,50,86-90,252-267` | 2026-12-06 | `REFRESH_STORAGE_KEY`; `credentials: 'omit'`; 1 refresh em 401 |
| Backend sem frontend fiado não fecha fatia | brain `regras/global/global/backend-exige-frontend-integrado` e `checklist-fechamento-fatia-migracao` | 2026-12-05 | Falhas repetidas em fatias anteriores; smoke na tela obrigatório |
| Contexto de auth prévio é snippet, não fonte integral | brain `arquitetura/projetos/atlas-financeiro/auth-sessao-cliente-auth06-08` | 2026-11-24 | `brain_search` encontrou; `brain_read` falhou nesta sessão |

> ❓ Validação: toda oportunidade cita fonte com data; ausência vira pergunta aberta? (sim — §4; 401 rotulado como exigência de verificação, não medido; brain só como snippet)

## 5. Métricas, ledger de premissas e como medir

| Métrica ID | Métrica | Baseline | Fonte | Janela | Meta | Dono | Como medir |
|---|---|---|---|---|---|---|---|
| M1 | Chamadas Supabase nos três fluxos | 5 em `SignupForm.tsx:102`, `forgot-password-form.tsx:54`, `auth-hash-bootstrap.ts:28`, `SetPasswordPage.tsx:69-70,110` | arquivos acima | até o PR do cutover | 0 em signup/forgot/boot/definir-senha/troca | frontend-engineer | `grep -rn "supabase.auth\|supabase.functions" frontend/src/components/auth frontend/src/components/shadcn/auth frontend/src/boot frontend/src/pages/SetPasswordPage.tsx frontend/src/lib/auth-hash-intent.ts` + aba Network com filtro `supabase` |
| M2 | 401 em página limpa | não medido neste PRD | critério de aceite do PICCO 2026-12-06 | smoke de fechamento | 0 ocorrências | qa-engineer | Console/Network do DevTools em página limpa, antes de qualquer fluxo |
| M3 | Rotas dos três fluxos no Nest | ausentes em `public-auth.controller.ts:106,172` e `auth.controller.ts:40,50,64` | arquivos acima + `app.module.ts:3-34` | smoke de fechamento | rotas registradas respondendo com envelope v1 | backend-engineer | leitura do registro dos módulos + chamada autenticada pela tela |
| M4 | Signup cria conta/perfil e habilita login | Edge legada faz signUp + RPC de provisionamento (`signup-public/index.ts:118-150`) | `signup-public/index.ts:118-150`; `001_cliente_auth.sql:18-21` | testes da fatia + smoke | conta e perfil criados; login seguinte com 200 v1 | backend-engineer + qa-engineer | smoke real de cadastro seguido de login; nenhum resultado reivindicado aqui |
| M5 | Recuperação emite link/token e redefine senha | `resetPasswordForEmail` + `setSession` + `updateUser` legados | `forgot-password-form.tsx:50-56`; `auth-hash-bootstrap.ts:28-41`; `SetPasswordPage.tsx:107-173` | testes da fatia + smoke | link/token emitido pela forma decidida em D-02; senha redefinida na tela | backend-engineer + qa-engineer | smoke passo a passo: solicitar → abrir link → definir senha → login com a nova senha |
| M6 | Troca autenticada re-verifica senha atual | superfície não localizada fora de `frontend/src/internal/**` | PICCO 2026-12-06; varredura em `frontend/src`; `password-hasher.ts:44-64` | testes da fatia + smoke | senha correta aceita; senha errada rejeitada com erro nomeado e sem PII | backend-engineer + qa-engineer | smoke com as duas tentativas na tela definida em D-04 |
| M7 | Invariantes de sessão preservados | scrypt `2^17/8/1`; refresh SHA-256 com rotação/família; access em memória | `password-hasher.ts:3-12`; `refresh-service.ts:29,62-93,149-181`; `session.ts:47,50,86-90` | testes da fatia + smoke | 0 mudança de parâmetro; 0 access em storage/cookie | backend-engineer | leitura dos arquivos + teste de reuso de refresh + varredura de storage |
| M8 | Erros nomeados, sem token e sem PII | `SecurityLogger` com payload fechado; filtros de campo em `public-auth.controller.ts:47-92` | `security-logger.ts:4,39,52`; `public-auth.controller.ts:47-92` | testes da fatia + smoke | 0 token, `sub`, e-mail ou senha em log/erro; 400/429 com `field`/`version: v1` | backend-engineer + qa-engineer | varredura de logs do smoke e das mensagens renderizadas |
| M9 | Smoke dos três fluxos na tela | não executado neste PRD | brain `checklist-fechamento-fatia-migracao` (2026-12-05) | fechamento da fatia | checklist de 6 itens em §12 integralmente marcado; 375/1280; console limpo | qa-engineer | signup → login → recuperação → definir senha → troca autenticada; não basta fetch cru |
| M10 | Gates de código e rastreabilidade | não executados neste PRD | PICCO 2026-12-06; `regras/global/global/jira-transicao-por-agente` | antes de PR/Fechada | backend `test:run`/gate/typecheck/build 0; raiz `test:run`/typecheck/`check:internal` 0; `AF-6` com comentário por gate | orquestrador | execução pelos agentes responsáveis e comentário de cada gate na issue; nenhum resultado é reivindicado por este PRD |

Ledger de premissas (C2) — cada premissa fica aberta, validada ou refutada; nenhuma é tratada como fato:

| ID | Premissa | Categoria | Teste | Critério de parada | Responsável | Status |
|---|---|---|---|---|---|---|
| PRE-01 | scrypt nativo `N=2^17/r=8/p=1` continua sendo a única derivação de senha | técnica | comparar `password-hasher.ts:3-12,44-64` antes/depois e testar login | parâmetro alterado, dependência nova de hash, ou `hashPassword` reimplementado | engineer | aberta |
| PRE-02 | Refresh opaco com hash SHA-256, rotação atômica e revogação de família permanece intacto | técnica | reuso de token usado e logout; comparar `refresh-service.ts:29,62-93,149-181` | família não revogada, token em claro no DB, ou rotação não atômica | engineer | aberta |
| PRE-03 | Access fica só em memória e o espelho do refresh segue o padrão atual de `session.ts` | técnica | varredura de storage/cookie após login e refresh | access persistido, mudança de `REFRESH_STORAGE_KEY`, ou `Authorization` montado à mão | frontend-engineer | aberta |
| PRE-04 | Contrato v1 é aditivo, `strictObject`, sem dono no payload | técnica | validar request com `user_id`/`sub`/`tenant_id` e conferir schemas existentes | campo extra aceito, schema antigo editado, ou dono transportado | engineer | aberta |
| PRE-05 | Validação de CPF/CNPJ e a faixa de senha do form sobrevivem na borda | técnica/negócio | submeter CPF/CNPJ inválidos e senha nos limites | DV aceito, form perde validação, ou política de senha divergente sem D-09 | engineer + frontend-engineer | aberta |
| PRE-06 | Forma de entrega do link de recuperação pode ser decidida sem inventar provedor | técnica/negócio | decidir D-02 no RESEARCH com humano + engineer | URL, DSN, provedor ou segredo inventados no PRD | orquestrador + engineer | aberta |
| PRE-07 | Semântica convite vs recuperação, `?retorno=` e cookie de intenção preservam comportamento | usabilidade | percorrer os dois fluxos na tela e conferir destinos em `auth-hash-intent.ts:77-82` | origem trocada, retorno irrestrito, ou cookie de intenção perdido | frontend-engineer | aberta |
| PRE-08 | Troca autenticada valida a senha atual com o mesmo hasher | técnica | tentativas com senha correta e errada | senha errada aceita, verificação paralela, ou erro com PII | engineer | aberta |
| PRE-09 | Frontend consome o contrato v1 via `fetchWithAuth` e os três fluxos aparecem na tela | usabilidade | `grep` no fluxo + smoke no browser | chamada Supabase restante, ou fluxo sem efeito visível | frontend-engineer | aberta |
| PRE-10 | Erros nomeados e chaves i18n `auth.*`/`tenant.*` permanecem | técnica | forçar 400/429/401 e ler toast/alerta | erro cru, chave removida, literal novo, ou `role="alert"` perdido | frontend-engineer | aberta |
| PRE-11 | Escopo permanece fechado: `internal/**`, quota/tenant/PSP e migrations de domínios fechados intocados | negócio | `git diff` e checagem de §7 antes de cada PR | item de §7 em diff sem novo PICCO | orquestrador | aberta |
| PRE-12 | Nenhuma afirmação de isolamento em produção é feita | ética | revisar linguagem do handoff e do PRD antes de fechar | afirmação de isolamento em produção antes de E2 | orquestrador | aberta |

> ❓ Validação: premissas críticas têm categoria, teste e critério de parada? (sim — PRE-01..PRE-12)

## 6. Escopo

Entra: rotas Nest de signup (conta/perfil), solicitação e consumo da recuperação, e troca autenticada com senha atual; contrato v1 aditivo; DDL aditiva somente se D-05 decidir; client HTTP no frontend com `fetchWithAuth`; fachadas/telas fiadas mantendo CPF/CNPJ, convite/recuperação, erros nomeados e i18n; testes e smoke dos três fluxos na tela.

| ID | História | Critério observável | Prioridade | Motivo | Origem | Risco |
|---|---|---|---|---|---|---|
| RF-01 | Visitante precisa de signup na borda Nest para não depender da Edge Supabase | rota registrada em `backend/apps/cliente/src/auth/`; `PublicSignupPage` cria conta/perfil e o login seguinte responde 200 v1 | alta — humano 2026-12-06; dado: `SignupForm.tsx:102`; `signup-public/index.ts:118-150` | remove a dependência do cadastro da sessão Supabase | decisão humana 2026-12-06; `PublicSignupPage.tsx:6-12` | conta órfã sem perfil |
| RF-02 | Visitante precisa que CPF/CNPJ e limites de senha sejam validados na borda | CPF/CNPJ inválidos rejeitados com 400 nomeando o campo; validação do form preservada na tela | alta — regra legada; dado: `SignupForm.tsx:24-48,151-163` | regras legadas não podem ser relaxadas na tradução | `SignupForm.tsx:24-48,151-163`; D-09 | divergência 8..72 bytes vs 12 caracteres |
| RF-03 | Time precisa de contrato v1 aditivo para os três fluxos | schemas `strictObject` com envelope `version: v1`; payload com `user_id`, `sub` ou `tenant_id` recebe 400 nomeando o campo | alta — padrão do repo; dado: `index.ts:20-24,31-36,334-356` | congela a borda entre fatias | `backend/libs/shared-contracts/src/v1/index.ts:20-24,31-36,334-356`; PRDs vizinhos | campo extra aceito silenciosamente |
| RF-04 | Usuário precisa solicitar recuperação no Nest para receber o link/token | rota responde de forma uniforme para e-mail existente e inexistente; entrega segue D-02 sem provedor inventado | alta — humano 2026-12-06; dado: `forgot-password-form.tsx:50-56,73` | vazamento de existência de conta é inaceitável | decisão humana 2026-12-06; `forgot-password-form.tsx:50-78`; D-02 | provedor/URL inventado ou enumeração de e-mail |
| RF-05 | Usuário precisa que o link/token de recuperação seja consumido sem `supabase.auth.setSession` | boot classifica o fragmento, reescreve a URL e guarda a intenção; `0 supabase.auth` no boot | alta — humano 2026-12-06; dado: `auth-hash-intent.ts:43-82`; `auth-hash-bootstrap.ts:19-42` | token na barra de endereço e sessão Supabase são os furos atuais | `auth-hash-intent.ts:1-8,43-82`; `auth-hash-bootstrap.ts:19-42` | token vazado na URL ou sessão legada persistida |
| RF-06 | Usuário precisa redefinir a senha na tela após recuperação ou convite | `SetPasswordPage` chama a borda Nest; `?origem=recuperacao` e `?origem=convite` preservam título, texto e `?retorno=` | alta — humano 2026-12-06; dado: `SetPasswordPage.tsx:56-61,107-173` | semântica das duas origens não pode ser perdida | `SetPasswordPage.tsx:52-61,183-188`; `auth-hash-intent.ts:77-82` | origem trocada ou retorno livre aceito |
| RF-07 | Usuário autenticado precisa trocar a senha validando a senha atual | senha correta aceita; senha errada rejeitada com erro nomeado e sem PII | alta — critério de aceite humano; dado: PICCO 2026-12-06; `password-hasher.ts:44-64` | re-verificação é a condição de segurança da troca | PICCO 2026-12-06; D-04 | ausência de superfície fora de `internal/**` |
| RF-08 | Time precisa preservar scrypt, refresh opaco com rotação/revogação e access em memória | parâmetros e formato do hash inalterados; reuso revoga família; nenhum access em storage/cookie | alta — restrição humana; dado: `password-hasher.ts:3-12`; `refresh-service.ts:29,62-93,149-181`; `session.ts:47,50,86-90` | são as invariantes fechadas em auth-sessao-cliente | PICCO 2026-12-06; arquivos acima; brain snippet 2026-11-24 | regressão de segurança na sessão |
| RF-09 | Time precisa de erros nomeados, 400/429 com `field`/`version: v1` e i18n preservada | nenhum erro cru renderizado; chaves `auth.signup.*`, `auth.forgot.*`, `auth.setPassword.*` mantidas | alta — regra de UX; dado: `forgot-password-form.tsx:57-70,106-114`; `SetPasswordPage.tsx:111-145,199-207` | telas nunca mostram detalhe técnico | `SignupForm.tsx:245-277,315-323`; arquivos acima | perda de mapeamento na tradução HTTP |
| RF-10 | Usuário precisa que o frontend consuma o contrato v1 via `fetchWithAuth` | `0 supabase.auth`/`supabase.functions` no fluxo; Bearer injetado da memória; 1 refresh em 401 | alta — regra do brain; dado: `session.ts:252-267` | backend pronto sem cutover não conta como entregue | brain `backend-exige-frontend-integrado` (2026-12-05); `session.ts:252-267` | fiação bloqueada por D-02..D-05 |
| RF-11 | Usuário precisa ver os três fluxos funcionando na tela | smoke no BROWSER: signup → login → recuperação → definir senha → troca; 0 401 em página limpa; console limpo; 375/1280 | alta — regra do brain; dado: checklist de 6 itens | fetch cru não prova frontend integrado | brain `checklist-fechamento-fatia-migracao` (2026-12-05) | falso positivo de smoke de API |
| RF-12 | Time precisa de rastreabilidade por gate | backend/root gates 0; greps 0; `AF-6` com comentário do product-manager e de cada agente em seu gate | alta — critério de aceite; dado: PICCO 2026-12-06 | nenhuma fatia é concluída sem gates verdes | PICCO 2026-12-06; brain `jira-transicao-por-agente` (2026-12-05) | resultado reivindicado sem execução |
| NFR-01 | Time precisa de dono por `Principal.sub`, sem payload de dono e sem `auth.uid()` | `set_config` por transação; nenhum `user_id`/`tenant_id` no request; 0 afirmação de isolamento em produção | alta — regra de segurança; dado: `auth.controller.ts:52-58`; `001_cliente_auth.sql:48-62` | isolamento é prova local, não afirmação de produção | `auth.controller.ts:52-58`; `001_cliente_auth.sql:48-62`; E2 | linguagem de isolamento antecipada |
| NFR-02 | Time precisa não inventar provedor de e-mail, URL, DSN ou resultado de teste | forma de entrega em D-02; nenhum valor novo no PRD; nenhum teste reivindicado como executado | alta — restrição explícita; dado: PICCO 2026-12-06 | inventar valor quebra a rastreabilidade | PICCO 2026-12-06; §14 D-02, D-07 | evidência fabricada |
| NFR-03 | Time precisa de TDD/gates/review/QA/merge humano com comentário por gate | review APPROVED, QA READY_FOR_P5, merge humano; `AF-6` com 1 comentário por agente | alta — regra do harness; dado: PICCO 2026-12-06 | gate pulado não é gate | PICCO 2026-12-06; `regras/global/global/jira-transicao-por-agente` | merge sem review/QA verdes |

Decisões de produto que não viram requisito: release alvo (D-07), aprovação formal (D-08), reconciliação da política de senha (D-09). Nenhum número de performance, baseline de produção ou data de release foi inventado.

> ❓ Validação: o escopo é fechado o bastante para caber em um ADR? (sim — RF-01..RF-12 e NFR-01..03; BDD em §10, verificação em §9)

## 7. O que NÃO entra

- `frontend/src/internal/**` e fluxos internos de MFA/recovery codes: `frontend/src/internal/guard/password-change-reverification.spec.tsx`, `frontend/src/internal/__tests__/router-internal.spec.tsx` e `supabase/functions/mfa-recovery-codes/index.ts` permanecem fora; reconsiderar somente com novo PICCO e ciclo próprio.
- Quota, tenant, PSP/asaas, assinaturas e webhooks: nenhum `tenant_id`, `plan_limits` ou resolução de tenant é migrado aqui.
- Migrations de domínios fechados: `backend/migrations/002_cliente_categories.sql` a `010_cliente_budgets.sql` lidas como congeladas; `001_cliente_auth.sql` é fonte das invariantes, não é editada retroativamente. DDL nova para tokens de recuperação, se necessária, é aditiva e decidida em D-05/ADR.
- Model/adapter puros e `backend/libs/shared-contracts/src/v1/index.ts` existente: acréscimo aditivo permitido; edição incompatível de schema antigo vai para v2, nunca para v1.
- Deleção do cliente Supabase legado, das Edge Functions ou do cookie `pendingPasswordSetup` sem substituta: a substituição vem primeiro; limpeza é ciclo posterior.
- Reintrodução de `supabase.auth` nos três fluxos, persistência de access token, provedor de e-mail/URL/DSN inventados e afirmação de isolamento em produção sem E2.
- Escrita de RESEARCH.md, ADR-INDEX, ADR, SPEC, TASKS, código, branch, commit ou PR neste artefato; nenhum teste, smoke ou gate de código é reivindicado como executado por este PRD.

> ❓ Validação: o que não entra está declarado, não inferido? (sim — itens nomeados com `arquivo:linha`; origem afirmada em 2026-12-06)

## 8. Riscos e desvios

ADRs relacionados: nenhum. ADR-INDEX é criado somente após aprovação em §16.

- R-01 — Signup sem provisionamento atômico deixa conta sem perfil; a Edge legada compensa com `admin.deleteUser` (`signup-public/index.ts:130-161`). Mitigação: RF-01, PRE-05, D-03 antes do ADR.
- R-02 — Forma de entrega do link de recuperação pode ser inventada por pressa. Mitigação: D-02 com humano + engineer, NFR-02, nenhum provedor no PRD.
- R-03 — Política de senha diverge: form aceita 8..72 bytes (`SignupForm.tsx:156-159`), login e scrypt exigem ≥12 caracteres (`index.ts:31-34`; `password-hasher.ts:3,55-57`). Mitigação: D-09 antes do ADR; nenhuma faixa é inventada aqui.
- R-04 — Troca autenticada não tem superfície localizada fora de `internal/**`. Mitigação: RF-07, D-04 e §11; nenhuma tela nova é autorizada por este PRD.
- R-05 — Boot legado grava sessão Supabase a partir do fragmento (`auth-hash-bootstrap.ts:28-41`); misturar com a sessão Nest pode duplicar identidades. Mitigação: RF-05, PRE-03/PRE-07, D-06.
- R-06 — Convite e recuperação compartilham `SetPasswordPage`, mas com destinos e `?retorno=` diferentes (`auth-hash-intent.ts:77-82`; `SetPasswordPage.tsx:56-61`). Mitigação: RF-06, PRE-07 e smoke das duas origens.
- R-07 — Token de recuperação em URL, log ou erro é vazamento; o boot legado reescreve a URL por isso (`auth-hash-bootstrap.ts:10-13,22-24`). Mitigação: D-05, M8, NFR-02.
- R-08 — Escopo pode escorrer para MFA/tenant/quota. Mitigação: §7, PRE-11, novo PICCO para qualquer inclusão.
- R-09 — Jira exige transição e comentário por agente em cada gate. Mitigação: `AF-6` criada em Backlog com comentário do product-manager; próximas transições pertencem a orquestrador, engineer, code-reviewer e QA.
- R-10 — Brain de auth prévio é snippet: `brain_read` falhou; parâmetros numéricos de throttle e a afirmação "access+refresh só em memória" não são tratados como fatos. Mitigação: fontes de código em §4/§13, PRE-03 e D-06.

| ID | O que desvia do PRD | Motivo | Aprovação | Guarda |
|---|---|---|---|---|
| DV-01 | Fonte dos três fluxos passa de Supabase Auth/Edge para a borda Nest | decisão humana 2026-12-06 + R1 | pendente — humano em §14/§16 | contrato v1 validado + checklist de 6 itens em §12 |
| DV-02 | Emissão/consumo do link de recuperação e schema de token passam para o Nest | domínio migra de borda | pendente — engineer via RESEARCH/parecer + humano em §16 | D-02 e D-05 decididos antes do ADR; nenhum provedor inventado |
| DV-03 | Troca autenticada ganha re-verificação de senha atual na borda | critério de aceite do PICCO 2026-12-06 | pendente — humano + engineer em §14 | RF-07, PRE-08, D-04 e teste com senha errada |

> ❓ Validação: desvios têm aprovação registrada e guarda? (parcial — aprovação pendente por desenho; nenhum ADR aberto)

## 9. Requisitos e verificação [obrigatória]

Nenhuma pergunta aberta.

E1 e E2 foram respondidas pelo orquestrador em 2026-12-06 e registradas em §1; `open_questions` do PICCO em §15 está vazio. Decisões humanas pendentes ficam em §14, não são perguntas de re-encoding. Divergência técnica, se houver, vem no parecer anexo do engineer — não é aprovação deste PRD. Nenhum comando abaixo foi executado por este PRD e nenhuma saída é reivindicada como obtida.

- RF-01 — `grep -rn "signup" backend/apps/cliente/src/auth/ backend/libs/shared-contracts/src/v1/index.ts`; verificar rota registrada e conta/perfil criados no smoke de cadastro + login.
- RF-02 — `grep -n "cpfDvOk\|cnpjDvOk\|MIN_PASSWORD_LENGTH" frontend/src/components/auth/SignupForm.tsx backend/apps/cliente/src/auth/password-hasher.ts`; verificar DVs preservados e D-09 decidida antes do ADR.
- RF-03 — `grep -n "strictObject\|version: 'v1'" backend/libs/shared-contracts/src/v1/index.ts`; verificar schemas aditivos e 400 nomeando campo de dono.
- RF-04 — `grep -rn "resetPasswordForEmail\|recovery" frontend/src/components/shadcn/auth/forgot-password-form.tsx backend/apps/cliente/src/auth/`; verificar resposta uniforme e forma de entrega decidida em D-02.
- RF-05 — `grep -rn "supabase.auth\|setSession\|replaceState" frontend/src/lib/auth-hash-intent.ts frontend/src/boot/auth-hash-bootstrap.ts`; verificar 0 `supabase.auth` e URL reescrita antes de qualquer navegação.
- RF-06 — `grep -rn "origem\|retorno\|updateUser" frontend/src/pages/SetPasswordPage.tsx frontend/src/lib/pending-password-setup.ts`; verificar convite/recuperação e `?retorno=` intactos na tela.
- RF-07 — `grep -rn "verifyPassword\|currentPassword" backend/apps/cliente/src/auth/`; verificar 200 com senha atual correta e erro nomeado com senha errada.
- RF-08 — `grep -rn "scrypt\|maxmem\|sha256\|revokeFamily\|REFRESH_STORAGE_KEY" backend/apps/cliente/src/auth/ frontend/src/session/session.ts`; verificar parâmetros e rotação inalterados, 0 access persistido.
- RF-09 — `grep -rn "auth.signup\|auth.forgot\|auth.setPassword\|role=\"alert\"" frontend/src/components/auth/ frontend/src/components/shadcn/auth/forgot-password-form.tsx frontend/src/pages/SetPasswordPage.tsx`; verificar chaves i18n e ausência de erro cru.
- RF-10 — `grep -rn "supabase.auth\|supabase.functions\|fetchWithAuth" frontend/src/components/auth/ frontend/src/components/shadcn/auth/forgot-password-form.tsx frontend/src/boot/ frontend/src/pages/SetPasswordPage.tsx frontend/src/lib/auth-hash-intent.ts`; verificar 0 chamada legada e Bearer injetado por `fetchWithAuth`.
- RF-11 — seguir `scripts/start-dev.sh` e `scripts/migrate-dev.sh`, abrir `http://localhost:5173`, percorrer signup → login → recuperação → definir senha → troca autenticada; verificar 0 401 em página limpa, console limpo, 375/1280 e checklist de §12 marcado.
- RF-12 — backend `npm run test:run`, `npm run test:gate`, `npm run typecheck`, `npm run build`; raiz `npm run test:run`, `npm run typecheck`, `npm run check:internal`; verificar exits 0 somente após execução pelos agentes responsáveis e comentário por gate em `AF-6`.
- NFR-01/NFR-02 — `git diff` em `frontend/src/internal/**`, quota/tenant/PSP e migrations fechadas; `grep -rn "user_id\|tenant_id\|auth.uid()" backend/apps/cliente/src/auth/`; `grep -rni "token\|senha\|sub" backend/apps/cliente/src/auth/security-logger.ts` para conferir payload fechado.
- NFR-03 — revisão APPROVED, QA READY_FOR_P5 e merge humano antes de `Fechada`; nenhum resultado é reivindicado por este PRD.

> ❓ Validação: todo RF tem critério observável e origem com prioridade? (sim — §6; nenhum resultado de teste reivindicado)

## 10. Histórias BDD

Histórias BDD — critério de aceite testável:

- RF-01 — **Dado** visitante sem sessão Supabase, **Quando** envia o cadastro na tela pública, **Então** a rota Nest cria conta e perfil e o login seguinte responde 200 com envelope v1.
- RF-02 — **Dado** CPF ou CNPJ com DV inválido, **Quando** o cadastro é enviado, **Então** a borda rejeita com 400 nomeando o campo e o form mantém a validação legada.
- RF-03 — **Dado** contrato v1 aditivo montado, **Quando** um payload com `user_id`, `sub` ou `tenant_id` é validado, **Então** recebe 400 nomeando o campo e nada é persistido.
- RF-04 — **Dado** e-mail existente ou inexistente, **Quando** a solicitação de recuperação é feita, **Então** a resposta é uniforme, sem revelar existência de conta, e a entrega segue a forma decidida em D-02.
- RF-05 — **Dado** fragmento de URL com link de recuperação, **Quando** o boot o processa, **Então** a URL é reescrita antes da navegação, a intenção é preservada e nenhum `supabase.auth.setSession` é chamado.
- RF-06 — **Dado** link com `?origem=recuperacao` ou `?origem=convite`, **Quando** o usuário define a senha, **Então** título, texto e `?retorno=` do convite permanecem corretos e a senha é gravada pela borda Nest.
- RF-07 — **Dado** usuário autenticado, **Quando** troca a senha informando a senha atual correta, **Então** a troca é aceita; **Dado** senha atual errada, **Então** falha com erro nomeado e sem PII.
- RF-08 — **Dado** hash scrypt e refresh opaco legados, **Quando** login, refresh e troca rodam, **Então** parâmetros `2^17/8/1`, rotação e revogação de família permanecem e nenhum access é gravado em storage ou cookie.
- RF-09 — **Dado** 400, 429 ou 401 da borda, **Quando** a tela renderiza, **Então** aparece só a chave i18n `auth.*` ou `tenant.*`, com `role="alert"`, sem detalhe técnico.
- RF-10 — **Dado** token de sessão em memória, **Quando** os clients HTTP chamam a borda, **Então** `fetchWithAuth` injeta o Bearer, tenta 1 refresh em 401 e limpa a sessão no 401 persistente.
- RF-11 — **Dado** frontend fiado, **Quando** o smoke roda na tela, **Então** os três fluxos completam, a página limpa registra 0 401, o console fica limpo e 375/1280 não apresentam overflow.
- RF-12 — **Dado** um dos gates de aceite, **Quando** o agente responsável o executa, **Então** a saída é 0 falhas e o comentário correspondente aparece em `AF-6`; nenhum resultado é reivindicado por este PRD.
- NFR-01 — **Dado** usuário A autenticado, **Quando** usa os três fluxos, **Então** só a identidade de A é tocada via `Principal.sub`, nenhum dono entra no payload e nenhuma afirmação de isolamento em produção é escrita no handoff.
- NFR-02 — **Dado** a necessidade de entregar o link de recuperação, **Quando** D-02 for decidida, **Então** nenhum provedor, URL, DSN ou resultado de teste é inventado neste PRD.
- NFR-03 — **Dado** review APPROVED e QA READY_FOR_P5, **Quando** o merge humano for feito, **Então** `AF-6` recebe comentário por gate e a transição para `Fechada` acontece sem gate pulado.

Registro formal de aprovação fica no §16 (HITL humano, ainda não lavrado); os campos abaixo repetem o estado para rastreabilidade, sem reabrir decisão:

- Aprovado por: humano — **Dado** o §16 ainda pendente, **Quando** o owner aprovar, **Então** o registro canônico será preenchido no §16
- Data: 2026-12-06 — **Dado** a data deste registro, **Quando** a aprovação for lavrada, **Então** ela será datada no §16
- Reservas: ver §16 — **Dado** o §16 aprovado, **Quando** código, merge ou cutover forem propostos, **Então** dependerão dos próximos HITL

> ❓ Validação: as stories usam Dado/Quando/Então com aceite testável? (sim — RF-01..RF-12 e NFR-01..03, inclusive campos de aprovação)

## 11. UX/design

Sem tela nova autorizada: `PublicSignupPage.tsx:6-12` e `SignupForm.tsx` permanecem, com estados `idle|submitting|invalid|rate-limited|failure|success` (`:114,218-258,279-292,315-323`), DVs e máscara de CPF/CNPJ (`:24-63`), medidor de força da senha (`:438-440`) e links para login/convite (`:475-482`). `forgot-password-form.tsx` mantém o estado de envio, o texto uniforme para e-mail inexistente (`:73-77,82-95`) e o alerta de erro (`:106-114`). `SetPasswordPage.tsx` mantém `SessionCheck` (`:27,63-81,175-181`), títulos por origem (`:183-188`), alerta e toast (`:199-207,152-155`) e o botão de mostrar senha (`:221-235`). O boot continua reescrevendo a URL antes de entregar o controle ao router (`auth-hash-bootstrap.ts:10-13,19-24`; `auth-hash-intent.ts:73-82`).

i18n: manter chaves `auth.signup.*`, `auth.forgot.*`, `auth.setPassword.*`, `auth.email`, `auth.password`, `tenant.*` e `common.retry`; nenhuma literal nova, nenhum hex novo e nenhum desvio de `DESIGN.md`. A11y: alvos ≥44px (`min-h-11` em `SignupForm.tsx:332,431,462`, `forgot-password-form.tsx:91,133`, `SetPasswordPage.tsx:228,243`), `role="alert"`/`aria-live` preservados, foco visível e 375px/1280px no smoke.

Superfície da troca autenticada: nenhuma tela fora de `frontend/src/internal/**` foi localizada; a decisão sobre reutilizar superfície existente ou abrir outra pertence a D-04, antes do ADR. Este PRD não cria layout, componente ou rota de UI nova.

> ❓ Validação: a UX muda sem criar tela e sem perder estados? (sim — inventário acima com `arquivo:linha`; superfície de troca autenticada pendente em D-04)

## 12. Dependências, Jira e gates de fechamento

Dependências: rotas e schemas v1 aditivos em `backend/apps/cliente/src/auth/` e `backend/libs/shared-contracts/src/v1/index.ts`; padrão de dono/envelope em `backend/apps/cliente/src/auth/auth.controller.ts:52-61`; invariantes em `password-hasher.ts:3-64`, `refresh-service.ts:29-181`, `backend/migrations/001_cliente_auth.sql:18-21,48-62`; `fetchWithAuth` e `REFRESH_STORAGE_KEY` em `frontend/src/session/session.ts:47,50,86-90,252-267`; telas e módulos em `frontend/src/components/auth/SignupForm.tsx`, `frontend/src/pages/PublicSignupPage.tsx`, `frontend/src/components/shadcn/auth/forgot-password-form.tsx`, `frontend/src/lib/auth-hash-intent.ts`, `frontend/src/boot/auth-hash-bootstrap.ts`, `frontend/src/pages/SetPasswordPage.tsx`; legado congelado em `supabase/functions/signup-public/index.ts` e `frontend/src/internal/**`.

- Jira: `AF-6` (História, Backlog), criada em 2026-12-06 com descrição apontando este PRD e 1 comentário do product-manager registrando o gate do PRD. Regra `brain: regras/global/global/jira-transicao-por-agente` (2026-12-05): cada agente muda o status e comenta ao agir; product-manager registra apenas o gate do PRD; orquestrador → Discovery/Ready/Em andamento, engineer → impl, code-reviewer → Em análise, QA → Quality, orquestrador → Fechada.
- Checklist obrigatório — `brain: regras/global/global/checklist-fechamento-fatia-migracao` (2026-12-05), todos marcados antes de PR ou "concluída":
  - [ ] rotas dos três fluxos implementadas e testadas no Nest;
  - [ ] clients HTTP no frontend usando contrato v1 e `fetchWithAuth`;
  - [ ] telas reais consomem os clients HTTP, não `supabase.auth`/functions;
  - [ ] testes frontend dos clients e das telas verdes;
  - [ ] smoke no BROWSER com as TELAS: signup → login → recuperação → definir senha → troca autenticada; 0 401 em página limpa; console limpo; 375/1280;
  - [ ] testes do QA reexecutados após integração frontend.
- Regra anti-recorrência: `brain: regras/global/global/backend-exige-frontend-integrado` (2026-12-05) — se o cutover for bloqueado por decisão em §14, declarar explicitamente e não chamar a fatia de concluída.
- Critério de aceite de código (RF-12): backend `test:run`/gate/typecheck/build 0; raiz `test:run`/typecheck/`check:internal` 0; greps 0 `supabase.auth` e 0 token em log/erro; nenhum desses comandos foi executado por este PRD.
- RESEARCH.md e parecer técnico do engineer são insumos posteriores; nenhum ADR-INDEX, ADR, SPEC ou TASKS é criado por este PRD.
- E1 mede o mecanismo local; E2 é pré-condição de linguagem para qualquer afirmação de isolamento em produção.

> ❓ Validação: dependências e gates nomeados com dono? (sim — acima)

## 13. Segurança

- Dono exclusivo: `Principal.sub` via `AuthGuard`, no padrão de `backend/apps/cliente/src/auth/auth.controller.ts:52-58`; `set_config` por transação e RLS `FORCE` em `backend/migrations/001_cliente_auth.sql:48-62`. Nenhum `user_id`, `sub` ou `tenant_id` em payload; `strictObject` rejeita campo extra nomeando-o (`backend/libs/shared-contracts/src/v1/index.ts:20-24,334-356`).
- Senha: scrypt nativo `N=2^17/r=8/p=1`, salt de 16 bytes, formato `scrypt$ln=17,r=8,p=1$...`, `maxmem` de 256 MiB e `needsRehash`/`timingSafeEqual` em `backend/apps/cliente/src/auth/password-hasher.ts:1-64`; nenhuma dependência nova de hash e nenhuma reimplementação paralela.
- Sessão: refresh opaco com SHA-256 no DB, rotação atômica ativo→usado e reuso revoga família (`refresh-service.ts:29,62-93,149-181`, `revokeFamily` em `:170-181`); logout revoga família e jti (`auth.controller.ts:64-73`). Access fica só em memória; o espelho do refresh segue `REFRESH_STORAGE_KEY` em `frontend/src/session/session.ts:47,50,86-90`, com `credentials: 'omit'` e 1 refresh em 401 (`:141,252-267`). Nenhum cabeçalho `Authorization` montado à mão.
- Recuperação: D-05 define hash, TTL e revogação do token e o schema aditivo; até lá nenhum formato, segredo ou URL é inventado. O boot reescreve a URL antes de qualquer navegação (`auth-hash-bootstrap.ts:10-13,22-24`) e o cookie de intenção guarda só id de usuário e origem, não token (`frontend/src/lib/pending-password-setup.ts:1-11`).
- Erros e logs: `SecurityLogger` tem payload fechado — nunca token, senha, corpo, URL ou PII (`backend/apps/cliente/src/auth/security-logger.ts:4,39,52`); filtros nomeiam `field` e mantêm `version: v1` (`public-auth.controller.ts:47-92`). Nenhuma mensagem devolve token, `sub`, e-mail ou senha; nenhuma credencial de smoke é registrada aqui.
- **0 afirmação de isolamento em produção**: RLS/C2 é prova local E1; E2 segue como pré-condição. Nenhuma policy, grant ou config de produção é escrita nesta fatia.
- Throttle existe em `public-auth.controller.ts:27-31,56-65,117`; o limiar numérico veio só de snippet de brain com `brain_read` falho e não é reivindicado como fato neste PRD.

> ❓ Validação: segurança trata dono, senha, sessão, token de recuperação e limite de afirmação? (sim — acima; E2 permanece como pré-condição)

## 14. Decisões humanas pendentes

| ID | Decisão | Dono | Prazo | Impacto se não decidida | Status |
|---|---|---|---|---|---|
| D-01 | Migrar signup, recovery e troca de senha para o Nest; backend e frontend, os três fluxos testados na tela | humano | decidida 2026-12-06 | — | decidida |
| D-02 | Entrega do link: adaptador na borda Nest (rota emite token + porta de envio configurável); provedor/canal definido no ADR, sem inventar; resposta 202 uniforme sem enumeração | humano + engineer | decidida 2026-12-06 | — | decidida |
| D-03 | Signup **invite-only**: Nest cria só credencial para e-mail pré-convidado; perfil/tenant já no control plane; origem do convite (P-R2) confirmada no ADR ou bloqueia | humano + engineer | decidida 2026-12-06 | — | decidida |
| D-04 | Troca autenticada: tela pública mínima nova fora de `internal/**`, re-verificação no backend via `verifyPassword`; revogação de famílias de refresh após troca **e** recuperação | humano + engineer | decidida 2026-12-06 | — | decidida |
| D-05 | Token de recuperação opaco de uso único, hash SHA-256, tabela aditiva, **TTL 15 minutos**, revogação no consumo | humano + engineer | decidida 2026-12-06 | — | decidida |
| D-06 | Paridade de sessão e golden: fixture e comparação com o legado, incluindo espelho do refresh | humano + qa-engineer | antes do fechamento | M5/M7 sem baseline; não reivindicar 0 divergência | aberta |
| D-07 | Release alvo e janela do smoke na tela (375/1280) | humano | antes do fechamento | M2/M9/M10 sem janela operacional | aberta |
| D-08 | Aprovação formal de §16 e autorização para abrir ADR | humano | antes de qualquer ADR | bloqueia RESEARCH/ADR/SPEC/TASKS e código | aberta — decisão de migrar registrada, aprovação do PRD não dada |
| D-09 | Política de senha: **15 caracteres** (code points), sem regras de composição, aceita Unicode/espaço, máximo ≥64, com transição para contas 12..14 | humano + engineer | decidida 2026-12-06 | — | decidida |

> ❓ Validação: campo sem resposta tem dono e não foi preenchido por inferência? (sim — D-02..D-09)

## 15. PICCO (Rota B) e gates G1..G7

E1 (resultado desejado) e E2 (cliente afetado) afirmados pelo orquestrador em 2026-12-06 e registrados em §1; contexto, restrições, critério de aceite e intenção de migração também afirmados. Score 6/6 → Rota B; zero perguntas de clarification; `open_questions` vazio. Decisões em §14 são HITL de produto, não perguntas de re-encoding.

<role>
product-manager — escrever PRD rastreável; toda afirmação cita `arquivo:linha` ou fonte datada; valor sem fonte fica pendente em §14; não aprova e não escreve ADR.
</role>

<task>
Escrever `.spec/prd/auth-flows-nest/PRD.md` com 16 seções para migrar signup, recovery e troca de senha para a borda Nest, preservando scrypt nativo, refresh opaco com rotação/revogação de família e access só em memória, com frontend integrado e smoke dos três fluxos na tela; criar `AF-6` (História, Backlog) com 1 comentário do product-manager.
</task>

<context>
Projeto atlas-financeiro; AF-1..AF-5 fechadas. Decisão humana 2026-12-06: migrar os três fluxos. Escopo afirmado: signup, recovery e troca de senha, backend e frontend; fora: `frontend/src/internal/**` (MFA/recovery internos), quota/tenant/PSP, migrations de domínios fechados, model/adapter puros. `SignupForm.tsx:9,20-45` usa Supabase e valida CPF/CNPJ (fonte integral: `:11,24-48,100-112`); `PublicSignupPage.tsx:6-12` é a tela pública; `forgot-password-form.tsx:9,50-54` chama `resetPasswordForEmail` com `redirectTo`; `auth-hash-intent.ts:6-10` e `boot/auth-hash-bootstrap.ts:19-42` entregam o fragmento a `supabase.auth.setSession`; `SetPasswordPage.tsx:8-12,52-58` trata convite e `?origem=recuperacao` (fonte integral: `:10,52-61,107-173`). Borda Nest expõe só login/refresh/check/me/logout (`public-auth.controller.ts:106,172`; `auth.controller.ts:40,50,64`). Entrega do link hoje é e-mail via Supabase; forma na borda fica para D-02/ADR, sem provedor inventado. Fluxo Jira PRD → RESEARCH → ADR → SPEC/TASKS → impl → review → QA → merge → Fechada, com comentário por agente.
</context>

<constraints>
Sempre: scrypt nativo `2^17/r=8/p=1`; refresh opaco com rotação/revogação de família; access só em memória; contrato v1 aditivo/`strictObject` sem dono no payload; `fetchWithAuth`; dono por `Principal.sub`; erros nomeados sem PII; CPF/CNPJ e semântica convite/recuperação com i18n; TDD/gates/review APPROVED/QA READY_FOR_P5/merge humano/comentário por gate; §16 aprovado 2026-12-06.
Nunca: reintroduzir `supabase.auth` nos três fluxos; tocar `internal/**`, quota, tenant, PSP ou migrations fechadas; persistir access token; inventar provedor de e-mail, URL, DSN ou resultado de teste; mergear sem review/QA verdes; afirmar isolamento em produção antes de E2; reivindicar execução de comando que este PRD não executou.
</constraints>

<acceptance>
PRD com 16 seções, ledger afirmado/observado/inferido, RF-01..RF-12 + NFR-01..03, BDD canônico, PRE-01..PRE-12, M1..M10; `node .agents/skills/product-discovery-prd/scripts/check-prd.mjs .spec/prd/auth-flows-nest/PRD.md` executado e contagens reais reportadas; PRD-01 PASS; §16 aprovado 2026-12-06; nenhum ADR/RESEARCH/SPEC/TASKS/código/branch/commit/PR; `AF-6` com comentário do product-manager.
</acceptance>

<open_questions>
</open_questions>

| Gate | Veredito | Base |
|---|---|---|
| G1 — Afirmação | PASS | RF-01..RF-12 e NFR-01..03 com origem e prioridade em §6; inferências e snippet de brain rotulados em §1 e §4 |
| G2 — Evidência | PASS | §4 com fonte e data; 401 rotulado como verificação exigida, não medido; brain_read falho declarado |
| G3 — Premissa | PASS | PRE-01..PRE-12 com categoria, teste e critério de parada em §5 |
| G4 — Sucesso | PASS | §2 sinal de rollback + M1..M10 com baseline, fonte, janela, meta, dono e como medir |
| G5 — Fronteira | PASS | §7 nomeia `internal/**`, quota, tenant/PSP, migrations fechadas e quando reconsiderar |
| G6 — ADR | parcial — aguarda §16 | DV-01..DV-03 em §8 com guarda; nenhum ADR aberto |
| G7 — Retomada | PASS | diretório `.spec/prd/auth-flows-nest/` estava ausente; PRDs vizinhos e fontes lidos como congelados, não reescritos |

> ❓ Validação: PICCO e gates G1..G7 estão registrados sem reabrir E1/E2? (sim — acima)

## 16. Aprovação [obrigatória]

- **Veredito**: aprovado (HITL humano, 2026-12-06). Autoriza RESEARCH e ADR-INDEX + ADR-001; não autoriza código, merge ou cutover sem os próximos HITL.
- **Data**: 2026-12-06.
- **Decisão aplicada**: D-01 migrar os três fluxos (signup, recovery, troca de senha), backend e frontend, smoke na tela.
- **Abertas para decisão técnica**: D-02 entrega do link, D-03 signup/provisioning, D-04 troca autenticada, D-05 token/hash/TTL, D-06 paridade/golden, D-07 release/smoke, D-09 política de senha — D-02..D-05 e D-09 dependem do RESEARCH do engineer.
> ❓ Validação: o owner aprovou antes de qualquer ADR? (sim — 2026-12-06)
