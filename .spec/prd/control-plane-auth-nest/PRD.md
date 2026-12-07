# PRD — Auth do operador no control-plane Nest (`control-plane-auth-nest`)

> **prd-id**: `control-plane-auth-nest` · casa em `.spec/prd/control-plane-auth-nest/` · **Jira**: `AF-8` (História, Backlog, criada 2026-12-06)
> **Escopo de escrita**: somente este PRD e a issue `AF-8` com 1 comentário do product-manager. RESEARCH.md, ADR-INDEX, ADR, SPEC, TASKS, código, branch, commit e PR não são escritos aqui.
> **Idioma**: pt_BR · **Data do registro**: 2026-12-06 · **§16**: pending — decisão de migrar não é aprovação do PRD.
> **Regras que governam a fatia**: `brain: regras/projetos/atlas-financeiro/control-plane-auth-ciclo` e `brain: regras/projetos/atlas-financeiro/e2-escopo-staging-local` (2026-12-06); `frontend/docs/debt-files.json` para o gate G-02.

## 1. Cabeçalho

- Status: proposto — §16 pendente; nenhum ADR aberto
- Decisor: humano — decisão de migrar a auth do operador para o control-plane registrada em 2026-12-06
- Aprovador: humano — único campo de aprovação é §16, ainda não preenchido
- Data: 2026-12-06
- Release alvo: a definir — nenhuma data inventada (D-08)
- Fontes: decisão humana 2026-12-06 (PICCO); `frontend/src/internal/data/internal-client.ts:4-14,135-205,207-351,353-442`; `frontend/src/internal/data/operator-runtime.ts:5-35`; `frontend/src/internal/data/verify-operator.service.ts:8-11`; `frontend/src/internal/data/mfa-recovery-codes.service.ts:1-13`; `frontend/src/internal/pages/internal-login-page.tsx:13,36`; `frontend/src/internal/pages/internal-mfa-page.tsx:19-27,54-68,142,313-318`; `frontend/src/internal/shell/internal-shell.tsx:26,58`; `frontend/src/internal/guard/operator-gate.ts:5,27-28,36-44,116-124`; `frontend/src/lib/supabase.ts:1-21`; `frontend/src/session/session.ts:27-50,132-165,176-226,252-273,305-328,414-425`; `frontend/docs/debt-files.json:22-32`; `scripts/check-internal.mjs:13`; `backend/apps/control-plane/src/app.module.ts:8-19`; `backend/apps/control-plane/src/auth/auth.controller.ts:8-19`; `auth.guard.ts:24-43`; `auth.module.ts:1-18`; `session-store.ts:4-46`; `token-verifier.ts:4,23-43,45-88`; `jwt-config.ts:4-16`; `backend/apps/control-plane/src/contracts/contracts.controller.ts:4-9`; `backend/apps/control-plane/src/config/env.schema.ts:4-10`; `backend/apps/control-plane/src/database/database.providers.ts:15-33`; `backend/apps/control-plane/src/database/database.tokens.ts:6`; `backend/apps/control-plane/test/authz.spec.ts:26-84`; `backend/libs/shared-contracts/src/v1/index.ts:31-61,334-357`; `backend/apps/cliente/src/auth/password-hasher.ts:1-74`; `backend/apps/cliente/src/auth/refresh-service.ts`; `supabase/migrations/0041_internal_operators.sql:53-58`; `supabase/migrations/0040_record_mfa_enrolled.sql:13,23,63`; `supabase/migrations/0037_mfa_aal2.sql:28`; `harness.config.json:60-79`; brain paths acima; Jira `AF-8`

Problema: a autenticação do operador do `/internal` é hoje a do Supabase Auth (GoTrue), centralizada em `frontend/src/internal/data/internal-client.ts`, único importador de `@/lib/supabase` na árvore interna (`:4-9,135-137`; pinado em `frontend/docs/debt-files.json:22`; gate G-02 em `scripts/check-internal.mjs:13`). São 11 chamadas `supabase.auth.*` observadas: `getSession` em `:161` e `:171`; `signInWithPassword` em `:179`; `signOut` em `:184`; `onAuthStateChange` em `:201`; `mfa.listFactors` em `:214`; `mfa.unenroll` em `:241`; `mfa.enroll` em `:287`; `mfa.challenge` em `:335`; `mfa.verify` em `:345`; `refreshSession` em `:430`. O consumo de código de recuperação usa `supabase.rpc("mfa_recovery_consume")` em `:410` e confia no refresh de `:430` para confirmar a promoção a aal2 (`:400-404,429-441`); as RPCs administrativas (`:16-37,103`) e as Edge `verify-operator`/`mfa-recovery-codes` (`operator-runtime.ts:5,25-35`; `mfa-recovery-codes.service.ts:2-13`) ficam para fatias seguintes, conforme `brain: regras/projetos/atlas-financeiro/control-plane-auth-ciclo`.

A identidade do operador é ancorada em `internal_operators`, que referencia `auth.users` (`supabase/migrations/0041_internal_operators.sql:53-58`); os fatores TOTP pertencem ao GoTrue, citados como `auth.mfa_factors` (`supabase/migrations/0040_record_mfa_enrolled.sql:13,23,63`; TOTP habilitado em `0037_mfa_aal2.sql:28`). A sessão Supabase não é persistida (`frontend/src/lib/supabase.ts:10-20`) e o gate do operador deriva `aal` do payload do access token (`internal-client.ts:145-158`; `operator-gate.ts:36-44,116-124`), com veredito vindo da Edge `verify-operator` (`operator-runtime.ts:5,25-35`; `verify-operator.service.ts:11`).

A borda Nest do control-plane autentica mas não loga: `GET /auth/check` é a única rota de auth (`auth.controller.ts:8-19`) e `/contracts/validate` a única outra superfície (`contracts.controller.ts:4-9`; registro em `app.module.ts:8-19`). O `AuthGuard` só verifica o Bearer JWT (`auth.guard.ts:24-43`), o `SessionStore` é em memória (`session-store.ts:4-28`) e o verificador aceita ES256/RS256/HS256 (`token-verifier.ts:4,23-43`), com ES256 configurado (`jwt-config.ts:4-16`). O contrato v1 tem schemas de login/refresh/me/logout (`backend/libs/shared-contracts/src/v1/index.ts:31-61,334-357`), mas nenhum de MFA; `checkResponse` exige `context` literal `cliente` (`:57-61`) enquanto o teste do control-plane espera `context: control-plane` (`backend/apps/control-plane/test/authz.spec.ts:64-71`) — divergência observada que D-06 precisa resolver sem quebrar v1. O schema `control_plane` e o papel `control_plane_app_role` são referenciados pelo provider (`database.providers.ts:21-22`; `database.tokens.ts:6`), mas nenhuma DDL os cria: `backend/migrations/` só tem migrations `cliente` (001..011) e nenhum `CREATE SCHEMA control_plane` aparece em SQL do repo (observado em 2026-12-06).

O frontend interno não tem cliente HTTP próprio: nenhuma ocorrência de `fetchWithAuth` em `frontend/src/internal/**` (observado em 2026-12-06); o padrão do app cliente é `frontend/src/session/session.ts:252-273`, com access só em memória e refresh opaco em storage (`:46-50`). A migração precisa criar a sessão interna no control-plane e fiar a árvore interna a ela sem tocar `internal/**` fora do cutover necessário.

E1 — resultado desejado? Afirmado no PICCO de 2026-12-06: migrar login, refresh, logout, sessão e MFA TOTP do operador do Supabase Auth para o control-plane Nest, com credenciais no schema `control_plane` e frontend fiado ao contrato v1 (§2, §6).
E2 — cliente afetado? Inferido das telas e do brain (não nomeado no PICCO): operador interno que usa `/internal/login` e `/internal/mfa` (`internal-tree.tsx:21-22`; `internal-login-page.tsx:13,36`; `internal-mfa-page.tsx:19-27,54-68`), suporte que destrava operador e times que mantêm o control plane (§4, §8).

> ❓ Validação: a dor existe hoje e dói o bastante para justificar a mudança? (sim — 11 chamadas `supabase.auth.*` em `internal-client.ts:161-430`, 0 rota de login/MFA/sessão no control-plane em `auth.controller.ts:8-19`, decisão humana 2026-12-06)

## 2. Objetivo mensurável

Levar a auth do operador para o control-plane Nest com contrato v1 aditivo: login por e-mail e senha com scrypt, refresh opaco rotativo e revogável, logout, sessão consultável e MFA TOTP (enroll, challenge, verify) no backend; credenciais do operador no schema `control_plane`; o frontend interno troca `supabase.auth.*` por um cliente HTTP do contrato v1 preservando a fachada exportada por `internal-client.ts`, e o fluxo real é verificado na tela no browser.

- Métrica de sucesso: 11 chamadas `supabase.auth.*` no caminho do operador (`internal-client.ts:161,171,179,184,201,214,241,287,335,345,430`) → 0 em login, refresh, logout, sessão e MFA TOTP; 1 rota de auth no control-plane (`GET /auth/check`, `auth.controller.ts:8-19`) → login, refresh, logout, sessão e MFA registrados e cobertos por teste; 0 `fetchWithAuth` em `frontend/src/internal/**` (observado) → cliente interno fiado ao contrato v1; 401 em página limpa → 0 no smoke; login → MFA → logout e refresh na tela com console limpo e 375/1280; detalhamento, janelas e donos em §5.
- Sinal de rollback: 401 persistente após 1 refresh; MFA aceito sem segundo fator ou fator de outro operador; access token gravado em storage ou cookie; refresh reutilizado sem revogar família; segredo TOTP em claro em log ou erro; TOTP incompatível com autenticador existente; `supabase.auth` remanescente no caminho migrado; console sujo ou quebra em 375/1280 → abortar cutover e manter a fiação anterior sem apagar a substituta; prazo: imediato, durante o smoke de fechamento, antes do PR.

> ❓ Validação: o objetivo é mensurável e não descreve a solução? (sim — limiares em §5; nenhum comando de teste ou smoke foi executado por este PRD)

## 3. Contexto e hipóteses de valor

- Hipóteses de valor (C4 — cada uma com refutação observável):

| ID | Hipótese | Refutação observável | Fonte |
|---|---|---|---|
| H1 | Migrar a auth do operador remove a dependência de sessão Supabase e o 401 | `grep` por `supabase.auth` no caminho migrado ainda encontra chamada, ou smoke registra 401 em página limpa | PICCO 2026-12-06; `internal-client.ts:161-201,430` |
| H2 | O contrato v1 aditivo expressa login, refresh, logout, sessão e MFA sem transportar dono | Schema existente muda de forma, ou payload com `user_id`/`sub`/`tenant_id` é aceito | `shared-contracts/src/v1/index.ts:31-61,334-357`; `authz.spec.ts:64-71` |
| H3 | TOTP no control-plane permanece compatível com RFC 6238 e autenticadores existentes | Código válido do autenticador atual é recusado no novo backend, ou janela aceita código fora da política | `internal-client.ts:207-351`; `0040_record_mfa_enrolled.sql:63`; D-03 |
| H4 | Refresh opaco com rotação e revogação de família sobrevive ao `SessionStore` em DB | Refresh reusado não revoga família, logout não revoga, ou token em claro no DB | `session-store.ts:4-28`; `backend/apps/cliente/src/auth/refresh-service.ts`; D-04 |
| H5 | Credenciais dos operadores existentes migram ou são recriadas com caminho documentado | Operador existente fica sem login e sem caminho de recriação documentado/testado | `0041_internal_operators.sql:53-58`; D-02 |
| H6 | O frontend interno é fiado sem tocar o resto de `internal/**` | Página interna fora do cutover muda, ou gate G-02 reprova por acoplamento não pinado | `frontend/docs/debt-files.json:22-32`; `scripts/check-internal.mjs:13` |
| H7 | A fronteira domain puro → application → adapters é testável em TS puro | Domain importa decorator Nest, Drizzle ou SQL, ou teste de fronteira não existe | PICCO 2026-12-06 (direção proposta); `brain: control-plane-auth-ciclo` |
| H8 | O escopo fica fechado e não vira ciclo de RPC admin, Edge function, tenant ou billing | Aparece diff em `INTERNAL_READ_RPCS`/`INTERNAL_WRITE_RPCS`, Edge `verify-operator`/`mfa-recovery-codes` ou tenant/PSP sem novo PICCO | `internal-client.ts:16-37`; `operator-runtime.ts:25-35`; `mfa-recovery-codes.service.ts:13`; §7 |

> ❓ Validação: toda hipótese de valor tem refutação observável? (sim — H1..H8; fontes com `arquivo:linha` e data)

## 4. Público, impacto e evidências

Público: operador interno do control plane que faz login e MFA em `/internal` (`internal-login-page.tsx:13,36`; `internal-mfa-page.tsx:19-27,54-68`), suporte que destrava operador bloqueado por MFA e times de backend/frontend que mantêm a fatia. Impacto esperado: a sessão do operador passa a ser emitida e verificada pelo control-plane, com credenciais no schema `control_plane`, sem depender do Supabase Auth; nenhuma receita nova é prometida e nenhuma tela nova é autorizada.

Oportunidade-alvo: "quero entrar no `/internal`, concluir meu MFA TOTP e sair sem depender do Supabase Auth, com as mesmas telas e o mesmo gate de operador de hoje".

| Oportunidade | Fonte | Data | Sinal observado |
|---|---|---|---|
| Login e sessão do operador via Supabase Auth | `frontend/src/internal/data/internal-client.ts:161-205` | 2026-12-06 | `getSession`, `signInWithPassword`, `signOut`, `onAuthStateChange` |
| MFA TOTP via GoTrue | `frontend/src/internal/data/internal-client.ts:207-351` | 2026-12-06 | `listFactors`, `unenroll`, `enroll`, `challenge`, `verify` |
| Refresh pós-recuperação via Supabase | `frontend/src/internal/data/internal-client.ts:400-442` | 2026-12-06 | RPC de consumo em `:410`; `refreshSession` em `:430` |
| Único acoplamento Supabase da árvore interna | `internal-client.ts:4-9,135-137`; `frontend/docs/debt-files.json:22`; `scripts/check-internal.mjs:13` | 2026-12-06 | Gate G-02 pina o arquivo |
| Frontend interno sem cliente HTTP próprio | busca por `fetchWithAuth` em `frontend/src/internal/**` retornou 0; padrão em `frontend/src/session/session.ts:252-273` | 2026-12-06 | Nenhum wrapper Bearer na árvore interna |
| Borda Nest só verifica token | `backend/apps/control-plane/src/auth/auth.controller.ts:8-19`; `auth.guard.ts:24-43` | 2026-12-06 | `/auth/check`; sem login/refresh/logout/MFA |
| Estado de sessão não sobrevive a restart | `backend/apps/control-plane/src/auth/session-store.ts:4-28` | 2026-12-06 | `Set` em memória para revogados e MFA |
| Algoritmo e env de JWT já definidos | `jwt-config.ts:4-16`; `token-verifier.ts:4,23-43`; `config/env.schema.ts:4-10` | 2026-12-06 | ES256; `CONTROL_PLANE_JWT_ISSUER/AUDIENCE/SECRET` |
| Schema `control_plane` referenciado sem DDL | `database.providers.ts:21-22`; `database.tokens.ts:6`; `backend/migrations/` (001..011 cliente) | 2026-12-06 | Nenhum `CREATE SCHEMA control_plane` em SQL |
| Identidade do operador ancorada em `auth.users` | `supabase/migrations/0041_internal_operators.sql:53-58` | 2026-12-06 | FK para `auth.users` |
| Fatores MFA no GoTrue | `supabase/migrations/0040_record_mfa_enrolled.sql:13,23,63` | 2026-12-06 | `auth.mfa_factors` citado |
| Contrato v1 de auth existe para o cliente | `backend/libs/shared-contracts/src/v1/index.ts:31-61,334-357` | 2026-12-06 | Login/refresh/me/logout; MFA ausente |
| Divergência do `checkResponse` | `shared-contracts/src/v1/index.ts:57-61`; `backend/apps/control-plane/test/authz.spec.ts:64-71` | 2026-12-06 | v1 exige `context` `cliente`; control-plane responde `control-plane` |
| Hasher scrypt existente no app cliente | `backend/apps/cliente/src/auth/password-hasher.ts:1-74` | 2026-12-06 | scrypt `N=2^17,r=8,p=1`, `maxmem` 256 MiB |
| Escopo e aceite da fatia | `brain: regras/projetos/atlas-financeiro/control-plane-auth-ciclo` | 2026-12-06 | Fatia 1: auth do operador; aceite por contrato v1, frontend fiado, smoke e suíte verde |
| Isolamento de staging é local | `brain: regras/projetos/atlas-financeiro/e2-escopo-staging-local` | 2026-12-06 | E2 staging local; não produção |

> ❓ Validação: toda oportunidade cita fonte com data; ausência vira pergunta aberta? (sim — §4; ausência de DDL e de `fetchWithAuth` registrada como observação, não como suposição)

## 5. Métricas, ledger de premissas e como medir

| Métrica ID | Métrica | Baseline | Fonte | Janela | Meta | Dono | Como medir |
|---|---|---|---|---|---|---|---|
| M1 | Chamadas `supabase.auth.*` no caminho do operador | 11 em `internal-client.ts:161,171,179,184,201,214,241,287,335,345,430` | `frontend/src/internal/data/internal-client.ts` | até o PR do cutover | 0 em login/refresh/logout/sessão/MFA TOTP | frontend-engineer | `grep -rn "supabase.auth" frontend/src/internal/data/internal-client.ts` + aba Network com filtro `supabase` no smoke |
| M2 | Rotas de auth do operador no control-plane | 1 (`GET /auth/check`, `auth.controller.ts:8-19`) | `backend/apps/control-plane/src/auth/auth.controller.ts`; `app.module.ts:8-19` | smoke de fechamento | login, refresh, logout, sessão e MFA TOTP registrados e testados | backend-engineer | leitura do registro dos módulos + chamadas autenticadas pela tela |
| M3 | 401 em página limpa | não medido neste PRD | critério de aceite do PICCO 2026-12-06 | smoke de fechamento | 0 ocorrências | qa-engineer | Console/Network do DevTools em página limpa, antes de qualquer fluxo |
| M4 | Contrato v1 aditivo | login/refresh/me/logout existem (`shared-contracts/src/v1/index.ts:31-61,334-357`); MFA ausente; `checkResponse` diverge do control-plane (`:57-61`; `authz.spec.ts:64-71`) | arquivos acima | testes da fatia | 0 schema existente editado de forma incompatível; MFA/sessão aditivos; campo de dono rejeitado | engineer | `grep -n "strictObject\|version" backend/libs/shared-contracts/src/v1/index.ts` + teste com campo extra |
| M5 | Credencial do operador no schema `control_plane` | 0 DDL de `control_plane` no repo; provider referencia schema/papel (`database.providers.ts:21-22`; `database.tokens.ts:6`) | repo + decisão humana 2026-12-06 | testes da fatia | credencial no schema `control_plane`; nenhuma credencial nova em `public`/`auth` | backend-engineer | inspeção da migration aditiva + busca por tabela de credencial fora de `control_plane` |
| M6 | Paridade do TOTP | fatores no GoTrue (`0040_record_mfa_enrolled.sql:13,23,63`) | arquivo + `internal-client.ts:207-351` | testes da fatia + smoke | código do autenticador atual aceito; vetores RFC cobertos; janela decidida no ADR | backend-engineer + qa-engineer | teste com vetores conhecidos + enroll/verify na tela com autenticador |
| M7 | Rotação e revogação de refresh | 0 implementação no control-plane (`session-store.ts:4-28`) | `session-store.ts`; padrão `backend/apps/cliente/src/auth/refresh-service.ts` | testes da fatia | reuso revoga família; logout revoga; 0 token em claro | backend-engineer | teste de reuso + logout + leitura do DB |
| M8 | Operadores existentes com caminho de credencial | contagem não medida; contas em Supabase Auth (`0041_internal_operators.sql:53-58`) | arquivo + D-02 | antes do cutover | 100% com caminho documentado e testado, ou decisão explícita de recriação via seed/convite | engineer + humano | inventário de operadores em staging local + teste do caminho escolhido |
| M9 | Dois operadores sem vazamento | não medido | PICCO 2026-12-06 | testes da fatia | A não lê nem revoga sessão/fator de B | qa-engineer | teste com duas contas: sessão, fatores, refresh e logout cruzados |
| M10 | Smoke na tela interna | não executado neste PRD | `brain: control-plane-auth-ciclo`; `e2-escopo-staging-local` | fechamento da fatia | login → MFA → logout e refresh na tela; 0 401; console limpo; 375/1280 | qa-engineer | staging local isolado; browser real; checklist de §12 |
| M11 | Gates de código | não executados neste PRD | PICCO 2026-12-06 | antes de PR/Fechada | backend `test:run`/`test:gate`/`typecheck`/`build` 0; raiz `test:run`/`typecheck`/`check:internal` 0 | orquestrador | execução pelos agentes responsáveis + comentário por gate em `AF-8` |
| M12 | Fronteira de domínio | módulo de auth do operador não existe no control-plane (`backend/apps/control-plane/src/auth/` só tem guard/verify/store/config) | `backend/apps/control-plane/src/auth/` | testes da fatia | domain TS puro sem decorator Nest, Drizzle ou SQL; teste de fronteira verde | backend-engineer | `grep -rn "@nestjs\|drizzle\|sql" <domain>` no módulo novo + teste dedicado |

Ledger de premissas (C2) — cada premissa fica aberta, validada ou refutada; nenhuma é tratada como fato:

| ID | Premissa | Categoria | Teste | Critério de parada | Responsável | Status |
|---|---|---|---|---|---|---|
| PRE-01 | O contrato v1 aceita acréscimos de login/refresh/logout/sessão/MFA sem editar schemas existentes e sem transportar dono | técnica | validar requests com `user_id`/`sub`/`tenant_id` e comparar `index.ts` antes/depois | schema existente alterado de forma incompatível, ou campo de dono aceito | engineer | aberta |
| PRE-02 | O hash de senha dos operadores existentes pode ser migrado ou substituído por caminho verificado (D-02) | técnica | inventariar operadores em staging local e testar login com o caminho escolhido | operador sem login nem caminho de recriação documentado | engineer + humano | aberta |
| PRE-03 | O segredo MFA pode ser migrado ou re-enrollado sem bloquear o operador (D-03) | técnica/usabilidade | enroll e verify na tela com o fator migrado ou novo | operador bloqueado sem plano de re-enroll | engineer + humano | aberta |
| PRE-04 | O `SessionStore` pode ir de memória para DB sem mudar o contrato do `AuthGuard` | técnica | reuso de refresh, logout e restart do app | sessão revogada sobrevive a restart, ou reuso não revoga família | backend-engineer | aberta |
| PRE-05 | A emissão/rotação de chaves ES256 e a configuração de env podem ser definidas sem inventar segredo (D-05) | técnica | decidir no RESEARCH com humano + engineer | chave ou segredo inventado no PRD/ADR | orquestrador + engineer | aberta |
| PRE-06 | O frontend interno pode ser fiado ao contrato v1 preservando a fachada de `internal-client.ts` (exports e erros) | técnica | comparar exports antes/depois e rodar `check:internal` | export removido, acoplamento novo fora do debt manifest, ou gate G-02 vermelho | frontend-engineer | aberta |
| PRE-07 | O gate do operador continua funcionando com o novo JWT (chave de sessão `userId:aalKey`), ou a mudança do claim é decidida sem quebrar `mfa-required` | técnica/usabilidade | percorrer login, MFA pendente e MFA concluído | gate preso em `checking`, MFA pulado, ou cache não invalidado | frontend-engineer + backend-engineer | aberta |
| PRE-08 | O fluxo de recuperação (`internal-client.ts:400-442`) fica isolado ou adaptado ao novo refresh sem regressão | técnica | consumir código de recuperação em staging local | recuperação quebrada sem decisão registrada | engineer + frontend-engineer | aberta |
| PRE-09 | A paridade/golden pode ser construída com contas de teste descartáveis, sem dados reais | ética | revisar fixture e limpeza ao final | dado real usado ou divergência reivindicada sem fixture | qa-engineer | aberta |
| PRE-10 | A fronteira domain/application/adapters é verificável por teste estático em TS puro | técnica | rodar teste de fronteira no módulo novo | domain com decorator Nest, Drizzle ou SQL | backend-engineer | aberta |
| PRE-11 | O escopo permanece fechado: RPCs admin, Edge functions, tenant/quota/PSP e migrations fechadas intocados | negócio | `git diff` e checagem de §7 antes de cada PR | item de §7 em diff sem novo PICCO | orquestrador | aberta |
| PRE-12 | Nenhuma afirmação de isolamento em produção é feita | ética | revisar linguagem do PRD/ADR/handoff | afirmação de isolamento em produção antes de E2 | orquestrador | aberta |

> ❓ Validação: premissas críticas têm categoria, teste e critério de parada? (sim — PRE-01..PRE-12)

## 6. Escopo

Entra: módulo de auth do operador no control-plane Nest com domínio puro (login, refresh, logout, sessão e MFA TOTP), credenciais no schema `control_plane`, contrato v1 aditivo, DDL aditiva do schema/papel/tabelas necessárias, cliente HTTP interno no frontend consumindo o contrato v1, fachada `internal-client.ts` preservando exports e erros usados pelas páginas internas, testes de backend/frontend e smoke na tela. O resto de `internal/**` permanece.

| ID | História | Critério observável | Prioridade | Motivo | Origem | Risco |
|---|---|---|---|---|---|---|
| RF-01 | Operador precisa logar no control-plane com e-mail e senha, sem Supabase Auth | rota de login registrada; resposta v1 com access, refresh e expiração; `/internal/login` entra sem `signInWithPassword` | alta — humano 2026-12-06; dado: `internal-client.ts:175-181` | remove a fonte Supabase do login | decisão humana 2026-12-06; `internal-login-page.tsx:13,36` | credencial existente sem caminho de migração (D-02) |
| RF-02 | Operador precisa de refresh rotativo e revogável | refresh opaco com hash, rotação atômica e revogação de família; reuso revoga; access só em memória | alta — restrição do PICCO; dado: `internal-client.ts:161-171`; `session-store.ts:4-28` | sessão longa sem token de longa duração em claro | PICCO 2026-12-06; D-04 | família não revogada ou token em claro |
| RF-03 | Operador precisa encerrar a sessão de verdade | logout revoga a família do refresh e o jti; tela volta ao login; `signOut` do Supabase não é chamado | alta — humano 2026-12-06; dado: `internal-client.ts:183-185`; `internal-shell.tsx:26,58` | logout local sem revogação é falso logout | PICCO 2026-12-06 | sessão válida após logout |
| RF-04 | Operador precisa consultar a própria sessão e o estado de MFA | endpoint de sessão devolve identidade, papel e estado de MFA/aal; nenhum campo de outro operador | alta — humano 2026-12-06; dado: `internal-client.ts:160-168`; `operator-gate.ts:36-44` | gate precisa de chave de sessão confiável | PICCO 2026-12-06; D-06 | PII de outro operador ou aal divergente |
| RF-05 | Operador precisa fazer MFA TOTP no control-plane (enroll, challenge, verify) | enroll devolve segredo e URI otpauth; challenge devolve id; verify aceita código válido e recusa inválido; código válido de autenticador existente é aceito | alta — humano 2026-12-06; dado: `internal-client.ts:207-351` | segundo fator é requisito de acesso | PICCO 2026-12-06; `0040_record_mfa_enrolled.sql:63`; D-03 | incompatibilidade com autenticador atual |
| RF-06 | Operador precisa que o gate distinga MFA pendente de MFA concluído | papel que exige MFA recebe `mfa-required` sem segundo fator; após verify, a sessão reflete aal2 e o gate libera | alta — restrição de segurança; dado: `session-store.ts:13,37-45`; `operator-gate.ts:36-44,116-124` | não pode existir bypass de MFA | PICCO 2026-12-06; `session-store.ts` | bypass por claim forjada ou cache velho |
| RF-07 | Operador existente precisa continuar entrando após a migração | caminho de credencial escolhido em D-02 documentado e testado, ou recriação explícita via seed/convite; 0 operador sem plano | alta — humano 2026-12-06; dado: `0041_internal_operators.sql:53-58` | migração sem plano de contas é bloqueio de acesso | PICCO 2026-12-06; D-02 | operador bloqueado |
| RF-08 | Telas internas precisam consumir a fachada existente sem reescrever `internal/**` | exports `signInInternalOperator`, `signOutInternalOperator`, `readInternalSession`, `getInternalAccessToken`, `subscribeInternalAuthState`, `listInternalMfaFactors`, `enrollInternalTotp`, `challengeInternalMfa`, `verifyInternalMfa` preservados; páginas de login/MFA/shell sem mudança de contrato | alta — restrição do PICCO; dado: `internal-client.ts:160-351`; `internal-login-page.tsx:13`; `internal-mfa-page.tsx:19-27` | cutover mínimo e revisável | PICCO 2026-12-06; D-04 | reescrita ampla em `internal/**` |
| RF-09 | Time precisa de 0 `supabase.auth` no caminho migrado | `grep` sem ocorrência em login/refresh/logout/sessão/MFA TOTP; fronteira do fluxo de recuperação registrada em D-04 | alta — critério do PICCO; dado: `internal-client.ts:161-430` | não se declara migração com chamada legada escondida | PICCO 2026-12-06 | dependência oculta do refresh de recuperação (`:430`) |
| RF-10 | Time precisa de contrato v1 aditivo para auth do operador | schemas `strictObject` com envelope `version` v1; payload com `user_id`, `sub` ou `tenant_id` recebe 400 nomeando o campo; nenhum schema existente quebrado | alta — padrão do repo; dado: `index.ts:31-61,334-357` | congela a borda entre fatias | PICCO 2026-12-06; D-06 | divergência `checkResponse` (`:57-61`) |
| RF-11 | Operador precisa ver o fluxo real na tela | smoke no browser: login → MFA → logout e refresh na tela interna; 0 401 em página limpa; console limpo; 375/1280 | alta — critério do PICCO; dado: `brain: control-plane-auth-ciclo` | fetch cru não prova frontend integrado | PICCO 2026-12-06; M10 | falso positivo de smoke de API |
| RF-12 | Time precisa de gates verdes e rastreabilidade | backend `test:run`/`test:gate`/`typecheck`/`build` 0; raiz `test:run`/`typecheck`/`check:internal` 0; `AF-8` com comentário por gate | alta — critério do PICCO | nenhuma fatia é concluída sem gates | PICCO 2026-12-06; `harness.config.json:60-79` | resultado reivindicado sem execução |
| NFR-01 | Time precisa do domínio independente de framework | teste de fronteira: `backend/apps/control-plane/src/auth/` (domain) sem import de `@nestjs/*`, Drizzle ou SQL | alta — restrição do PICCO | permite substituição futura por Java | PICCO 2026-12-06 | vazamento de framework no domínio |
| NFR-02 | Time precisa de erros sem PII e sem segredo | nenhuma mensagem/log devolve token, segredo TOTP, `sub`, e-mail ou senha; erro nomeado e envelope v1 | alta — restrição do PICCO | vazamento em erro é incidente | PICCO 2026-12-06; `mfa-recovery-codes` como precedente | log com token ou segredo |
| NFR-03 | Time precisa de limite de afirmação de isolamento | nenhuma afirmação de isolamento em produção; E2 é staging local isolado com contas descartáveis e limpeza | alta — restrição do PICCO + brain `e2-escopo-staging-local` | prova local não é produção | PICCO 2026-12-06; brain 2026-12-06 | linguagem de isolamento antecipada |
| NFR-04 | Time precisa de TDD, gates, review, QA e merge humano com comentário por gate | review APPROVED, QA READY_FOR_P5, merge humano; `AF-8` com 1 comentário por agente | alta — regra do harness | gate pulado não é gate | PICCO 2026-12-06; `harness.config.json:60-79` | merge sem review/QA |

Decisões de produto que não viram requisito: origem das credenciais existentes (D-02), segredo MFA (D-03), `SessionStore` em DB e família de refresh (D-04), chaves JWT (D-05), forma exata do contrato (D-06), paridade/golden e smoke (D-07), release (D-08) e aprovação formal (D-09, §16). Nenhum número de performance, baseline de produção ou data de release foi inventado.

> ❓ Validação: o escopo é fechado o bastante para caber em um ADR? (sim — RF-01..RF-12 e NFR-01..04; BDD em §10, verificação em §9)

## 7. O que NÃO entra

- RPCs administrativas do control plane: as 13 leituras e 4 escritas de `internal-client.ts:16-37` permanecem; reconsiderar só em fatia própria, conforme `brain: control-plane-auth-ciclo`.
- Edge functions `verify-operator`, `mfa-recovery-codes` e `admin-invite-user`: a fiação em `operator-runtime.ts:25-35` e `mfa-recovery-codes.service.ts:13` permanece; o fluxo de recuperação (`internal-client.ts:353-442`) só entra na medida da decisão de sessão em D-04.
- Tenant, quota, billing, PSP/asaas, assinaturas e webhooks: nenhuma migração aqui.
- `supabase/migrations/0001`..`0051+` e `backend/migrations/001..011`: lidas como fontes congeladas, nunca editadas.
- Deleção de `frontend/src/lib/supabase.ts`, de `@supabase/supabase-js` ou das Edge Functions antes de 0 referências: substituição primeiro, limpeza em ciclo posterior.
- Redesenho das telas `internal-login-page.tsx`, `internal-mfa-page.tsx` e do shell: nenhuma superfície visual nova autorizada.
- `internal/**` fora do cutover necessário: outros fluxos internos, mocks de teste e a árvore de navegação permanecem.
- `auth.uid()` ou payload de dono: o control-plane usa `Principal.sub`; nenhum `user_id`/`tenant_id` entra no contrato.
- Afirmação de isolamento em produção, RLS nova, grant de produção ou config de produção: E2 é staging local.
- Escrita de RESEARCH.md, ADR-INDEX, ADR, SPEC, TASKS, código, branch, commit ou PR neste artefato; nenhum teste, smoke ou gate é reivindicado como executado por este PRD.

> ❓ Validação: o que não entra está declarado, não inferido? (sim — itens nomeados com `arquivo:linha`; origem afirmada em 2026-12-06)

## 8. Riscos e desvios

ADRs relacionados: nenhum. ADR-INDEX é criado somente após aprovação em §16.

- R-01 — Credenciais existentes dos operadores estão no Supabase Auth (`internal_operators` referencia `auth.users`, `0041:53-58`); extrair hash ou recriar conta envolve decisão humana e janela de transição. Mitigação: D-02, M8, PRE-02.
- R-02 — Fatores TOTP existentes podem não ser migráveis; re-enroll obrigatório bloqueia operador até concluir. Mitigação: D-03, plano de re-enroll, M6, PRE-03.
- R-03 — `SessionStore` em memória (`session-store.ts:4-28`) perde revogação e estado de MFA em restart; mover para DB exige schema `control_plane` que ainda não existe. Mitigação: D-04, M5, M7, PRE-04.
- R-04 — O control-plane hoje só verifica JWT (`auth.guard.ts:24-43`); emitir e rotacionar chaves ES256 é superfície nova, e `CONTROL_PLANE_JWT_SECRET` carrega a chave privada (`jwt-config.ts:12`). Mitigação: D-05, nenhum segredo novo no PRD.
- R-05 — `checkResponse` do v1 exige `context` `cliente` (`index.ts:57-61`) e o control-plane responde `control-plane` (`authz.spec.ts:64-71`); editar v1 quebraria o cliente. Mitigação: D-06, schema aditivo em vez de edição.
- R-06 — O gate do operador depende de `aal` e `session_id` no access token (`internal-client.ts:145-158,358-371`; `operator-gate.ts:36-44,116-124`); mudar claims pode prender o gate ou pular MFA. Mitigação: PRE-07, teste de gate nos estados.
- R-07 — O consumo de recuperação usa refresh do Supabase (`internal-client.ts:400-442`, em especial `:430`); cortar a sessão sem tratar isso quebra recuperação. Mitigação: D-04, PRE-08, §7.
- R-08 — O gate G-02 só aceita acoplamento nos arquivos pinados (`scripts/check-internal.mjs:13`; `frontend/docs/debt-files.json:22-32`); a limpeza precisa atualizar o inventário sem apagar `lib/supabase` antes de 0 referências. Mitigação: RF-09, PRE-06, §7.
- R-09 — Escopo pode escorrer para RPCs admin, Edge functions, tenant ou billing. Mitigação: §7, PRE-11, novo PICCO para qualquer inclusão.
- R-10 — Contagem de operadores existentes e hashes não são conhecidos neste PRD; usar dado real em documento ou teste seria violação. Mitigação: staging local com contas descartáveis (`brain: e2-escopo-staging-local`), M8, M9.

| ID | O que desvia do PRD | Motivo | Aprovação | Guarda |
|---|---|---|---|---|
| DV-01 | Fonte da auth do operador passa de Supabase Auth/GoTrue para o control-plane Nest | decisão humana 2026-12-06; `brain: control-plane-auth-ciclo` | pendente — humano em §14/§16 | contrato v1 validado + smoke de §12 |
| DV-02 | Credenciais do operador passam a viver no schema `control_plane` que ainda não tem DDL no repo | decisão humana 2026-12-06; `database.providers.ts:21-22` | pendente — engineer via RESEARCH + humano em §16 | D-02/D-04 no RESEARCH; nenhuma coluna inventada neste PRD |
| DV-03 | MFA TOTP deixa de ser do GoTrue e passa a ser implementado no control-plane | decisão humana 2026-12-06 | pendente — engineer + humano em §16 | D-03, M6, vetores RFC e teste com autenticador |
| DV-04 | `SessionStore` deixa de ser em memória | `session-store.ts:4-28` + requisito de revogação | pendente — humano + engineer em §16 | D-04, teste de restart, reuso e logout |

> ❓ Validação: desvios têm aprovação registrada e guarda? (parcial — aprovação pendente por desenho; nenhum ADR aberto)

## 9. Requisitos e verificação [obrigatória]

Nenhuma pergunta aberta.

E1 foi afirmada no PICCO de 2026-12-06 e E2 é inferida das telas internas (§1, §4); `open_questions` do PICCO em §15 está vazio. Decisões humanas pendentes ficam em §14, não são perguntas de re-encoding. Divergência técnica, se houver, vem no parecer anexo do engineer — não é aprovação deste PRD. Nenhum comando abaixo foi executado por este PRD e nenhuma saída é reivindicada como obtida.

- RF-01 — `grep -rn "signInWithPassword\|supabase.auth" frontend/src/internal/data/internal-client.ts`; verificar rota de login no control-plane e 0 chamada legada; no smoke, login da tela interna com 200 v1.
- RF-02/RF-03 — `grep -rn "refreshSession\|onAuthStateChange\|getSession\|signOut" frontend/src/internal/data/internal-client.ts`; verificar reuso de refresh revogando família e logout revogando jti/família no DB.
- RF-04/RF-06 — `grep -rn "aal\|mfa" backend/apps/control-plane/src/auth/`; verificar estado de MFA na sessão e gate `mfa-required` sem bypass.
- RF-05 — `grep -rn "mfa\.\(enroll\|challenge\|verify\|listFactors\|unenroll\)" frontend/src/internal/data/internal-client.ts`; verificar enroll idempotente (conflito de nome tratado como em `:224-229,299-314`), fator verificado preservado (`:246-265`) e TOTP aceito por autenticador.
- RF-07/RF-08/RF-09 — `grep -rn "supabase.auth" frontend/src/internal/` e `grep -rn "export \(async \)\?function" frontend/src/internal/data/internal-client.ts`; verificar 0 no caminho migrado e exports da fachada preservados.
- RF-10 — `grep -n "strictObject\|version: z.literal('v1')" backend/libs/shared-contracts/src/v1/index.ts`; verificar acréscimos aditivos e 400 nomeando campo de dono.
- RF-11 — seguir `scripts/start-dev.sh` e `scripts/migrate-dev.sh`, abrir a tela interna, percorrer login → MFA → logout e refresh; verificar 0 401 em página limpa, console limpo, 375/1280 e checklist de §12 marcado.
- RF-12/NFR-04 — backend `npm run test:run`, `npm run test:gate`, `npm run typecheck`, `npm run build`; raiz `npm run test:run`, `npm run typecheck`, `npm run check:internal`; verificar exits 0 somente após execução pelos agentes responsáveis e comentário por gate em `AF-8`.
- NFR-01 — `grep -rn "@nestjs\|drizzle\|from 'pg'\|SQL" backend/apps/control-plane/src/auth/`; verificar ausência no diretório de domínio e presença do teste de fronteira.
- NFR-02/NFR-03 — `grep -rn "token\|secret\|password\|sub" backend/apps/control-plane/src/auth/*.ts` revisando mensagens; `git diff` em config de produção, RLS e grants; verificar 0 PII e 0 afirmação de isolamento em produção.
- PRE-06/PRE-11 — `npm run check:internal` e `git diff` em `frontend/docs/debt-files.json`, `internal/**` fora do cutover, RPCs, Edge functions e migrations fechadas.

> ❓ Validação: todo RF tem critério observável e origem com prioridade? (sim — §6; nenhum resultado de teste reivindicado)

## 10. Histórias BDD

Histórias BDD — critério de aceite testável:

- RF-01 — **Dado** operador sem sessão Supabase, **Quando** envia e-mail e senha em `/internal/login`, **Então** o control-plane valida com scrypt, devolve envelope v1 com access, refresh e expiração, e nenhum `signInWithPassword` é chamado.
- RF-02 — **Dado** refresh opaco válido, **Quando** a tela renova a sessão, **Então** o par é rotacionado, o antigo é marcado usado e o access novo fica só em memória.
- RF-03 — **Dado** operador autenticado, **Quando** clica em sair, **Então** a família de refresh e o jti são revogados, o storage local é limpo e a tela volta ao login.
- RF-04 — **Dado** access válido do operador, **Quando** a tela consulta a sessão, **Então** recebe a própria identidade, papel e estado de MFA, sem campo de outro operador.
- RF-05 — **Dado** operador sem fator verificado, **Quando** abre `/internal/mfa`, **Então** recebe segredo e URI otpauth, um challenge é criado e o código de 6 dígitos do autenticador é aceito; código inválido é recusado.
- RF-06 — **Dado** papel que exige MFA em aal1, **Quando** tenta acessar `/internal`, **Então** o gate responde `mfa-required`; após verify, **Então** a sessão reflete aal2 e o gate libera.
- RF-07 — **Dado** operador existente do Supabase, **Quando** o cutover acontece, **Então** existe caminho documentado e testado para ele entrar (hash migrado ou recriação via seed/convite) e nenhum fica sem plano.
- RF-08 — **Dado** as páginas internas de login, MFA e shell, **Quando** o cutover é aplicado, **Então** os exports e erros da fachada `internal-client.ts` continuam os mesmos e nenhuma página fora do cutover muda.
- RF-09 — **Dado** o caminho migrado, **Quando** se busca `supabase.auth` em `frontend/src/internal/`, **Então** o resultado é 0 ocorrência e o fluxo de recuperação tem fronteira registrada em D-04.
- RF-10 — **Dado** o contrato v1 aditivo, **Quando** um payload com `user_id`, `sub` ou `tenant_id` é validado, **Então** recebe 400 nomeando o campo e nada é persistido.
- RF-11 — **Dado** frontend fiado, **Quando** o smoke roda no browser com staging local, **Então** login → MFA → logout e refresh completam sem 401 em página limpa, com console limpo e 375/1280.
- RF-12 — **Dado** um dos gates de aceite, **Quando** o agente responsável o executa, **Então** a saída é 0 falhas e o comentário correspondente aparece em `AF-8`; nenhum resultado é reivindicado por este PRD.
- NFR-01 — **Dado** o módulo novo de auth, **Quando** a fronteira de domínio é testada, **Então** o domínio não importa Nest, Drizzle ou SQL e o teste passa.
- NFR-02 — **Dado** um erro de login, MFA ou refresh, **Quando** a resposta é renderizada ou logada, **Então** não há token, segredo TOTP, `sub`, e-mail ou senha, só rótulo nomeado.
- NFR-03 — **Dado** o handoff e o smoke, **Quando** o resultado é descrito, **Então** nenhuma afirmação de isolamento em produção é feita e E2 é citado como staging local com contas descartáveis.
- NFR-04 — **Dado** review APPROVED e QA READY_FOR_P5, **Quando** o merge humano for feito, **Então** `AF-8` recebe comentário por gate e a transição para `Fechada` não pula gate.

Registro formal de aprovação fica no §16 (HITL humano, ainda não lavrado); os campos abaixo repetem o estado para rastreabilidade, sem reabrir decisão:

- Aprovado por: humano — **Dado** o §16 pending, **Quando** o owner aprovar, **Então** o registro canônico será o de §16
- Data: 2026-12-06 — **Dado** este registro, **Quando** a aprovação for lavrada, **Então** ela será datada em §16
- Reservas: ver §16 — **Dado** o §16 pending, **Quando** RESEARCH, ADR ou código forem propostos, **Então** dependerão dos próximos HITL

> ❓ Validação: as stories usam Dado/Quando/Então com aceite testável? (sim — RF-01..RF-12 e NFR-01..04, inclusive campos de aprovação)

## 11. UX/design

Sem tela nova: `/internal/login` (`internal-login-page.tsx:18-108`), `/internal/mfa` (`internal-mfa-page.tsx:70-335`) e o shell interno (`internal-shell.tsx:44-80`) permanecem. Muda só a origem da sessão e da verdade de MFA.

Estados preservados: erro de credencial com `role="alert"` (`internal-login-page.tsx:95-99`), pending do botão (`:101-103`), fases `loading|ready|failed` do MFA (`internal-mfa-page.tsx:46,202-225`), QR e chave manual (`:229-266`), `InputOtp` de 6 dígitos (`:274-285`), lockout de cliente com contagem (`operator-gate.ts:27-28`; `internal-mfa-page.tsx:122-126,187-188,288-298`), diálogo de códigos de recuperação (`:322-331`) e retry explícito (`:211-224`). O gate mantém `mfa-required` como estado distinto de `denied` (`operator-gate.ts:8-18,94-99`).

i18n: manter as chaves `internalAdmin.*` existentes; nenhuma string literal nova, nenhum hex novo e nenhum desvio de `DESIGN.md`. A11y: alvos ≥44px (`min-h-11` em `internal-login-page.tsx:101` e `internal-mfa-page.tsx:214,303`), foco visível, `aria-live` do status e 375px/1280px no smoke. O smoke de 375/1280 pertence a RF-11/M10 e não foi executado por este PRD.

> ❓ Validação: a UX muda sem criar tela e sem perder estados? (sim — inventário acima com `arquivo:linha`)

## 12. Dependências, Jira e gates de fechamento

Dependências: DDL aditiva do schema `control_plane` (hoje inexistente no repo apesar de `database.providers.ts:21-22`); contrato v1 aditivo em `backend/libs/shared-contracts/src/v1/index.ts:31-61,334-357`; padrão de dono/envelope em `backend/apps/cliente/src/auth/auth.controller.ts`; scrypt em `backend/apps/cliente/src/auth/password-hasher.ts:1-74`; refresh em `backend/apps/cliente/src/auth/refresh-service.ts`; sessão e storage em `frontend/src/session/session.ts:46-50,252-273`; fachada em `frontend/src/internal/data/internal-client.ts`; páginas em `frontend/src/internal/pages/internal-login-page.tsx` e `internal-mfa-page.tsx`; gate em `frontend/src/internal/guard/operator-gate.ts`; inventário G-02 em `frontend/docs/debt-files.json:22-32`.

- Jira: `AF-8` (História, Backlog), criada em 2026-12-06 com descrição apontando este PRD e 1 comentário do product-manager registrando o gate do PRD. Projeto `AF` em `harness.config.json:60-79`; cada agente comenta e move a issue ao agir, sem pular gate.
- Checklist obrigatório — fechamento da fatia, todos marcados antes de PR ou "concluída":
  - [ ] módulo de auth do operador implementado e testado no control-plane (login, refresh, logout, sessão, MFA TOTP);
  - [ ] cliente HTTP interno no frontend usando contrato v1;
  - [ ] páginas internas consomem o cliente, não `supabase.auth`;
  - [ ] testes frontend do cliente e da fachada/store verdes;
  - [ ] smoke no BROWSER com a TELA: login → MFA → logout e refresh; 0 401 em página limpa; console limpo; 375/1280;
  - [ ] testes do QA reexecutados após integração frontend.
- Regra anti-recorrência: backend pronto sem frontend fiado significa "backend pronto", não "migração concluída".
- Critério de aceite de código (RF-12): backend `test:run`/`test:gate`/`typecheck`/`build` 0; raiz `test:run`/`typecheck`/`check:internal` 0; greps 0 `supabase.auth` no caminho migrado; nenhum desses comandos foi executado por este PRD.
- RESEARCH.md e parecer técnico do engineer são insumos posteriores; nenhum ADR-INDEX, ADR, SPEC ou TASKS é criado por este PRD.
- E1 mede o mecanismo local; E2 é pré-condição de linguagem para qualquer afirmação de isolamento em produção.

> ❓ Validação: dependências e gates nomeados com dono? (sim — acima)

## 13. Segurança

- Dono exclusivo: `Principal.sub` via `AuthGuard` (`auth.guard.ts:24-43`); nenhum `user_id`, `sub` ou `tenant_id` em payload; `strictObject` rejeita campo extra nomeando-o (`shared-contracts/src/v1/index.ts:20-24,31-61`). Falha fechada, erro sem PII.
- Senha: scrypt existente `N=2^17, r=8, p=1`, salt de 16 bytes, `maxmem` de 256 MiB, `timingSafeEqual` (`backend/apps/cliente/src/auth/password-hasher.ts:1-74`); nenhuma dependência nova de hash e nenhuma reimplementação paralela. Nenhum hash, senha ou segredo é registrado neste PRD.
- Sessão: access só em memória; refresh opaco com hash em DB, rotação atômica e revogação de família (padrão `backend/apps/cliente/src/auth/refresh-service.ts`); o espelho do refresh no frontend segue o padrão decidido em D-04 e nunca grava access (`frontend/src/session/session.ts:46-50`). Nenhum `Authorization` montado à mão nas páginas.
- MFA: TOTP compatível com RFC 6238 e autenticadores existentes; segredo nunca aparece em log, erro ou resposta fora do enroll; criptografia em repouso decidida em D-03. Código inválido não revela qual campo falhou.
- `SessionStore` em memória hoje (`session-store.ts:4-28`) não sobrevive a restart; a decisão de persistência é D-04 e nenhuma tabela é inventada aqui.
- **0 afirmação de isolamento em produção**: E2 é staging local isolado com contas de teste descartáveis, limpeza ao final, sem dados de usuários reais e sem segredo no chat (`brain: e2-escopo-staging-local`, 2026-12-06). Nenhuma policy, grant ou config de produção é escrita nesta fatia.
- JWT: verificação ES256/RS256/HS256 já existe (`token-verifier.ts:4,23-43`); emissão e rotação de chaves são D-05. `CONTROL_PLANE_JWT_SECRET` é o nome da chave privada (`jwt-config.ts:12`) e não é reproduzido aqui.

> ❓ Validação: segurança trata dono, senha, sessão, MFA e limite de afirmação? (sim — acima; E2 permanece como pré-condição)

## 14. Decisões humanas pendentes

| ID | Decisão | Dono | Prazo | Impacto se não decidida | Status |
|---|---|---|---|---|---|
| D-01 | Escopo e aceite da fatia: auth do operador (login/refresh/logout/sessão/MFA TOTP), credenciais em `control_plane`, contrato v1 + frontend fiado + smoke + suíte verde | humano | decidida 2026-12-06 | — | decidida |
| D-02 | Credenciais existentes: exportar hash de `auth.users` em staging, verificar bcrypt transitório e re-hash scrypt no 1º login; preservar `sub = auth.users.id`; recriar via convite/reset só como contingência | humano + engineer | decidida 2026-12-06 | — | decidida |
| D-03 | MFA híbrido: migrar segredo se exportável, senão re-enroll; cifra AES-256-GCM com `key_id`; janela ±1 passo com replay guard | humano + engineer | decidida 2026-12-06 | — | decidida |
| D-04 | `SessionStore`/refresh/família/revogações em DB portando o padrão `cliente`; guard assíncrono; sem persistência no frontend (access só em memória); recuperação permanece no Supabase nesta fatia com re-login obrigatório; nome único do papel (`superadmin` vs `super_admin`) resolvido no ADR | humano + engineer | decidida 2026-12-06 | — | decidida |
| D-05 | Chaves ES256: mapa `kid→PEM` em env + `kid` ativo; sobreposição ≥ TTL do access (900 s) + margem; `kid` no header; valores fornecidos por ops, nunca no repo | humano + engineer | decidida 2026-12-06 | — | decidida |
| D-06 | Contrato v1 aditivo: `controlPlaneCheckResponse` novo sem editar `checkResponse`; login aceita senha legada (`min(1)`); sessão `{id,role,mfa,aal}` sem PII; MFA enroll/challenge/verify aditivos `strictObject`; reusa `authFlowErrorEnvelope` | humano + engineer | decidida 2026-12-06 | — | decidida |
| D-07 | Paridade/golden e roteiro do smoke (login → MFA → logout, refresh, 375/1280) | humano + qa-engineer | antes do fechamento | M3/M9/M10 sem baseline operacional | aberta |
| D-08 | Release alvo e janela de execução | humano | antes do fechamento | métricas sem janela | aberta |
| D-09 | Aprovação formal de §16 e autorização para abrir ADR | humano | antes de qualquer ADR | bloqueia RESEARCH/ADR/SPEC/TASKS e código | aberta — decisão de migrar registrada, aprovação do PRD não dada |

> ❓ Validação: campo sem resposta tem dono e não foi preenchido por inferência? (sim — D-02..D-09)

## 15. PICCO (Rota B) e gates G1..G7

E1 afirmada no PICCO de 2026-12-06 e registrada em §1; E2 inferida das telas internas e registrada em §1/§4. Contexto, restrições, critério de aceite e intenção de migração também vêm do PICCO. `open_questions` vazio. Decisões em §14 são HITL de produto, não perguntas de re-encoding.

<role>
Migrar uma fatia mantendo o contrato v1 estável e o domínio independente de framework, para permitir substituição futura por Java.
</role>

<task>
Migrar a autenticação do operador (login, refresh, logout, sessão e MFA TOTP) do Supabase Auth para o control-plane Nest, com credenciais no schema control_plane e o frontend internal fiado ao contrato v1.
</task>

<context>
Escopo afirmado: fatia 1 = auth do operador; credenciais em control_plane; aceite = contrato v1 + frontend fiado + smoke + suíte verde. Fatos do probe: internal-client.ts usa supabase.auth em :161-201,430 e mfa em :214-345; é o único importador de @/lib/supabase em internal (gate G-02). Backend control-plane expõe só /auth/check e /contracts/validate; AuthGuard verifica JWT; SessionStore em memória (session-store.ts); token-verifier ES256/RS256/HS256. Login/MFA atuais são do Supabase auth.users. Direção arquitetural proposta: modular monolith por domínio, domain puro -> application -> adapters, public/ por módulo, port só para externo substituível, contrato v1 como ACL. Destino futuro mapeado: Spring Modulith 2.2.0.
</context>

<constraints>
Sempre: domínio TS puro (sem decorators Nest, Drizzle ou SQL no domain); módulo expõe public/ via exports; contrato v1 strictObject aditivo; port só para externo substituível; principal/dono explícito; erros sem PII; preservar MFA TOTP compatível com standards, rotação/revogação de refresh e access só em memória; scrypt existente; TDD/gates/review/QA/merge humano/comentário por gate. Nunca: tocar internal/** fora do cutover necessário; apagar lib/supabase antes de 0 referências; reivindicar isolamento em produção; inventar provedor/email/URL/DSN/número; decorators do Nest no domínio.
</constraints>

<acceptance>
backend test:run/gate/typecheck/build 0; raiz test:run/typecheck/check:internal 0; contrato v1 login/refresh/logout/sessão/MFA; 0 supabase.auth nos caminhos migrados; smoke login→MFA→logout e refresh na tela interna, 0 401 em página limpa, console limpo, 375/1280; teste de fronteira de domínio; dois operadores sem vazamento; migração de operadores existentes documentada/testada ou decisão explícita de recriação via seed.
</acceptance>

<open_questions>
</open_questions>

| Gate | Veredito | Base |
|---|---|---|
| G1 — Afirmação | PASS | RF-01..RF-12 e NFR-01..04 com origem e prioridade em §6; E2 rotulada como inferida em §1 |
| G2 — Evidência | PASS | §4 com fonte e data; ausências (DDL, fetchWithAuth) declaradas como observadas, não como fato inventado |
| G3 — Premissa | PASS | PRE-01..PRE-12 com categoria, teste e critério de parada em §5 |
| G4 — Sucesso | PASS | §2 com sinal de rollback + M1..M12 com baseline, fonte, janela, meta, dono e como medir |
| G5 — Fronteira | PASS | §7 nomeia RPCs admin, Edge functions, tenant/billing, migrations fechadas, deleção de legado e retomada |
| G6 — ADR | parcial — aguarda §16 | DV-01..DV-04 em §8 com guarda; nenhum ADR aberto |
| G7 — Retomada | PASS | diretório `.spec/prd/control-plane-auth-nest/` não existia; PRDs vizinhos e fontes lidos como congelados, não reescritos |

## 16. Aprovação [obrigatória]

- **Veredito**: aprovado (HITL humano, 2026-12-06). Autoriza RESEARCH e ADR-INDEX + ADR-001; não autoriza código, merge ou cutover sem os próximos HITL.
- **Data**: 2026-12-06.
- **Decisão aplicada**: D-01 escopo e aceite da fatia (auth do operador, credenciais em `control_plane`, contrato v1 + frontend fiado + smoke + suíte verde).
- **Decididas no RESEARCH/HITL 2026-12-06**: D-02 credenciais existentes (exportar hash + rehash no 1º login), D-03 MFA híbrido (AES-GCM, janela ±1), D-04 sessão/refresh em DB sem persistência no frontend, D-05 chaves ES256 com rotação por `kid`, D-06 contrato v1 aditivo.
- **Abertas**: D-07 paridade/golden e roteiro do smoke (qa-engineer), D-08 release e janela (humano).
> ❓ Validação: o owner aprovou antes de qualquer ADR? (sim — 2026-12-06)
