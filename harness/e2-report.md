# QA E2 — isolamento em staging local (atlas-financeiro)

Executor: qa-engineer (verificador independente, sem correção de código). Data: 2026-12-06.
gitSha: `8b8142038b6b2cf8d38c20357ec027c3f58f9e3b`. Rótulo: **E2 em staging local isolado — não produção**.
Re-smoke AF-6: 2026-12-06, branch `bugfix/e2-auth-intent-cache` (fix working-tree, não committado), `sha256(auth-flows.http.ts)=023309467d66dcd3e8bc4ccefd50df9a246ceb9ea85b279793ffc0da95367ffe`. BugReview APPROVED, 0 must-fix; raiz 1880/1880 declarada pelo orquestrador (não reexecutada aqui). Jira AF-6 permanece **Fechada** — não reaberta.

## 1. Ambiente e comandos (exit codes observados)

| Comando | Exit | Resultado |
|---|:--:|---|
| `docker exec shared-postgres-dev psql ... CREATE DATABASE atlas_e2e` | 0 | database dedicado criado no cluster 55432 |
| migrations `backend/migrations/001..011` via `psql -v ON_ERROR_STOP=1` | 0 (cada uma) | 001..011 aplicadas |
| `node /tmp/opencode/.../seed-e2e.cjs` | 0 | contas A/B descartáveis criadas |
| `npm --prefix backend run build` | 0 | cliente + control-plane |
| `VITE_SUPABASE_URL=<host isolado> VITE_SUPABASE_ANON_KEY=<sintético> SUPABASE_PROJECT_REF=<sintético> npm run build` | 0 | `check-dist OK`, artefato de produção |
| `curl .../health` (frontend proxy) | 0 | HTTP 200 |
| `kill 1033504; kill 1031520` | 0 | processos E2E encerrados |
| `DROP DATABASE IF EXISTS atlas_e2e` | 0 | 0 databases `atlas_e2e` após |
| `DELETE FROM auth.users WHERE email='<email de teste>'` | 0 | `DELETE 1`; verificação 0 |

`durationMs` e `stdoutHash`: **NÃO MEDIDOS** (sentinelas `0` / `sha256:nao-medido` no JSON). Suítes unit/IT/frontend não executadas neste E2 (`counts` = 0/0/0 — não é falha de suíte).

**Isolamento adotado (registro explícito):** database dedicado `atlas_e2e` no cluster Postgres compartilhado `shared-postgres-dev:55432` — isolamento **lógico**, não container exclusivo. Supabase local `:55321/:55322/:55324` usado só para o convite de teste em `auth.users` e a RPC de signup no backend. Backend compilado em `:3011` (PID `1033504`), frontend de produção servido por proxy same-origin em `:5175` (PID `1031520`). `NODE_ENV=production` **não** foi setado no backend para manter CORS de localhost; portanto isto não é afirmação de config de produção.

Fingerprints (rodada 1, pré-fix): backend `main.js` `5375b74a…35a740`; `dist/index.html` `f5689ae6…53e765`; `index-9r3PjQcm.js` `1ebe37c3…bebb`; `router-DedfG6u0.js` `67d05e0e…86e4d`.
Fingerprints (rodada 2, re-smoke com fix): backend `main.js` `5375b74a…35a740`; `dist/index.html` `3c78e1d1…04bb9`; `index-Cv1iuWrI.js` `a5ff64c4…e54d5b`; `router-DOFYl_ST.js` `3f517b03…49db3fc`.

## 2. Fluxos AF-1..AF-6

| Fluxo | Veredito | Medição | Divergência |
|---|:--:|---|---:|
| AF-1 auth (login/logout) | **PASS** | `POST /auth/login` 200, `GET /auth/me` 200, `POST /auth/logout` 200, login B 200 | n/a |
| AF-2 contas/categorias/transações/dashboard | **PASS** | `POST /accounts` 201, `/categories` 201, `/transactions` 201, `GET /dashboard/kpis` 200; UI R$ 975,00 / gasto R$ 25,00 | **0** (UI 97500c = DB 97500c) |
| AF-3 cartões/faturas/pagamento | **PASS** | `POST /credit-cards` 201, `/purchases` 201, `POST /invoices/<id>/pay` 200; UI R$ 967,00; fatura 800/800 `paid`, quitação `is_transfer=true` | **0** (UI 96700c = DB 96700c) |
| AF-4 OFX/dedup | **PASS com ressalva** | `POST /ofx/import` ×2 → 201; 1ª `3 novos/0 duplicados`, 2ª `0 novos/3 duplicados`; UI R$ 3.227,60; 3 linhas no DB | **0** (UI 322760c = DB 322760c) |
| AF-5 budgets/progresso | **PASS** | `POST /budgets` 201; UI 50%, R$ 25,00 / R$ 50,00; DB `limit_cents=5000`, `spent_cents=2500` | **0** |
| AF-6 signup/recuperação/troca | **PASS** (re-smoke pós-fix) | signup 201, recovery/request 202, introspect 200, `GET /auth/password/intent` **200**, `POST /auth/password/set` **200**, login nova senha **200**, change errado **401** nomeado, change certo **200**, re-login final **200**, senha antiga **401** | n/a |

Rodada 1 (pré-fix) ficou BLOQUEADA: `GET /auth/password/intent` 410 em cache e `SetPasswordPage` caiu em `/link-expirado?motivo=sem-sessao`. Rodada 2 (branch `bugfix/e2-auth-intent-cache`, `cache:'no-store'`) reverteu o veredito com medição: introspect 200 com `Set-Cookie` HttpOnly válido → **intent 200, zero 410**, tela "Crie uma nova senha" renderizada. Detalhes na §7.

## 3. Rede, console, responsivo, cross-owner

- **Rede (rodada 1, pré-fix):** janela final inspecionada = 19 requests → `200:17`, `410:2`, **`401:0`, `403:0`, `500:0`**. Nas janelas anteriores (AF-1..AF-5) todos os requests listados eram 200/201/304; nenhum 401/403/500 observado. **Contagem agregada integral da sessão: NÃO MEDIDA** — não reivindico 0 global sem evidência. O 410 é resposta de probe de intent sem cookie/cached, não falha de autenticação.
- **Rede (rodada 2, pós-fix):** janela de página limpa (`/#/alterar-senha`) = 6 requests, **`200:6`, `401:0`, `403:0`, `500:0`, `410:0`**. 401s ocorreram **apenas em probes intencionais**: 2× `password/change` com senha errada, 1× troca certa após sessão invalidada pelo probe anterior, 1× login com senha antiga, 1× login com senha pré-reset. Agregado integral da rodada 2: **NÃO MEDIDO**.
- **Console:** rodada 1, páginas limpas **0 ERROR / 0 WARN** — apenas `issue` do Chrome; no fluxo AF-6 pré-fix, **1 `[error]` 410 Gone (2 ocorrências)**. Rodada 2, páginas limpas **0 ERROR / 0 WARN / 0 mensagens**; `[error]` 401 apareceu só nos probes negativos intencionais; mensagens `[verbose]` de DOM não são ERROR/WARN. Build anterior com host Supabase não-resolvível gerou `ERR_NAME_NOT_RESOLVED`; refiz o build e descartei essa evidência.
- **375/1280:** rodada 1 — 1280×900 → `scrollWidth` 1280 (overview/OFX/budgets) e 1265 (accounts/cards); 375×812 → `scrollWidth=375`, `innerWidth=375` em 5 telas. Rodada 2 — `/#/alterar-senha` e `/#/contas`: 1280×900 `scrollWidth=1265/innerWidth=1280`; 375×812 `scrollWidth=375/innerWidth=375`. **0 overflow horizontal** em todas.
- **Cross-owner A→B sem reload (rodada 1):** logout via menu **Sair** (200) → login B na mesma aba (200). Varredura de 6 rotas: **0** ocorrências de `E2A Carteira`, `E2A Mercado`, `E2A Card`, `Credito QA 4`, `E2A Compra 800`, `Quitacao de fatura`. No banco: A = 1 account / 1 category / 6 transactions / 1 card / 1 invoice / 1 budget; **B = 0 em todas as seis tabelas**. Veredito **PASS**.
- **Cross-owner A→B sem reload (rodada 2):** A com conta `E2E6 Carteira A`; logout (200) → login B na mesma aba (200); 6 rotas com **0** vazamento de `E2E6 Carteira A` ou `e2e6-a-`. No banco: A = 1 account; **B = 0** em accounts/categories/transactions/credit_cards/invoices/budgets. Veredito **PASS**.

Screenshots: `harness/e2-{overview,accounts,cards,ofx,budgets}-{1280,375}.png`, `harness/e2-ownerB-contas-1280.png` e `harness/e2e6-{change,contas}-{1280,375}.png`.

## 4. Limpeza

Rodada 1: encerramento por PID identificado via `lsof -ti :PORTA`, nunca `pkill -f` — backend `1033504` (:3011) e proxy `1031520` (:5175) mortos; **nenhum listener em 3011/5175**. Rodada 2 (re-smoke): backend `1193760` (:3015) e proxy `1193761` (:5177) mortos por PID via `lsof -ti :PORTA`; **nenhum listener em 3015/5177**. `DROP DATABASE atlas_e2e` confirmado (`db_count=0`); convite de teste removido de `auth.users` (`DELETE 1`, `convite_count=0`); `/tmp/opencode/atlas-financeiro/e2e6` removido. PID `1196470` (Chrome network service do MCP) preservado — não pertence ao E2E6. PID `948008` (Chrome network service do MCP) e backend dev preexistente `:3001` (PID `884751`) não pertencem ao E2E e foram preservados. Postgres compartilhado 55432 e stack Supabase local permanecem rodando — não pertencem a esta demanda.

## 5. Dívidas que seguem abertas

Golden R1 BLOQUEADO sem baseline; R-G em `accounts.service.ts:217,252`; envio real de e-mail pendente (adapter fake/dev); allowlist de produção ainda localhost; `sub` no cookie `pendingAuthIntent`; BAIXA troca de senha com 2 POSTs e necessidade de re-login após senha errada (**reconfirmada na rodada 2**: 2×401 + 1×401 genérico na tentativa certa, re-login 200, nova tentativa 200); BAIXA pre-check de OFX; BAIXA `BudgetDialog` em centímetros rotulado reais; BAIXA WARN dev-only do TanStack não reobservado neste build. **Dívida `getPasswordIntent()` sem `cache:'no-store'` REMOVIDA** — runtime da rodada 2 confirmou `GET /auth/password/intent` 200 sem 410 em cache após introspecção 200.

**Nada aqui afirma isolamento em produção.** Nenhum código, config, `.spec`, `workflow-state.json` ou Jira foi alterado.

## 6. Veredito consolidado

AF-1 PASS · AF-2 PASS · AF-3 PASS · AF-4 PASS (com ressalva) · AF-5 PASS · AF-6 **PASS** (re-smoke pós-fix) · cross-owner **PASS**. Critério "todos os fluxos AF-1..AF-6 medidos" **atendido**: AF-6 medido na rodada 2 com o fix, sem reabrir Jira. Nada aqui afirma isolamento em produção.

## 7. Re-smoke AF-6 — branch `bugfix/e2-auth-intent-cache`

Ambiente reproduzido: database `atlas_e2e` no cluster `shared-postgres-dev:55432` (isolamento lógico), migrations 001..011 exit 0, seed A/B descartáveis, convite em `auth.users`, build de produção do backend (`npm --prefix backend run build` exit 0) em `:3015` PID `1193760`, build de produção do frontend (`npm run build` exit 0, `check-dist OK`) servido por proxy same-origin em `:5177` PID `1193761`. Credenciais apenas em `/tmp/opencode/atlas-financeiro/e2e6/credentials.json`; senhas/token não reproduzidos neste relatório.

| Comando do re-smoke | Exit | Resultado |
|---|:--:|---|
| `CREATE DATABASE atlas_e2e` + migrations 001..011 | 0 | ambiente recriado |
| `npm --prefix backend run build` | 0 | backend compilado |
| `VITE_SUPABASE_URL=<host isolado> ... npm run build` | 0 | `check-dist OK`; fix no bundle |
| `curl .../health` | 0 | 200 |
| `kill 1193760; kill 1193761` | 0 | 0 listeners em 3015/5177 |
| `DROP DATABASE IF EXISTS atlas_e2e` | 0 | 0 databases |
| `DELETE FROM auth.users WHERE email=<teste>` | 0 | `DELETE 1`; 0 restantes |

Medições (números reais):

1. **Intent:** `POST /auth/recovery/introspect` **200** com `Set-Cookie pendingAuthIntent` HttpOnly/`SameSite=Lax`/`Max-Age=900`; `GET /auth/password/intent` **200** — **0 410 em cache**; `SetPasswordPage` renderizou "Crie uma nova senha" e **não** caiu em `/link-expirado?motivo=sem-sessao`. Uma tentativa anterior com o token colocado no **hash** (forma não canônica) não foi reconhecida pelo bootstrap (0 introspect, 1×410) — reexecução com o link emitido pela borda (`/definir-senha?...&token=` na search) corrigiu o procedimento; não é falha do fix.
2. **Reset:** `POST /auth/password/set` **200**; login com a nova senha **200**; login com a senha inicial **401**; `cliente.auth_recovery_tokens.estado='usado'` e `consumido_em` preenchido (uso único confirmado no banco).
3. **Troca:** senha errada → **2× `POST /auth/password/change` 401** (401 → refresh → 401), envelope `{"version":"v1","error":"password-invalid"}`, sem PII; UI mostrou "A senha atual está incorreta." e não o literal do código. Tentativa certa imediata → **401 genérico** (sessão invalidada pelo probe anterior, dívida BAIXA prévia); re-login com a senha vigente **200**; `POST /auth/password/change` com senha certa **200**, UI "Senha alterada". Re-login com a senha final **200**; login com a senha anterior **401** (família revogada).
4. **Rede/console/responsivo/cross-owner:** página limpa 6 requests, `200:6`, **`401:0/403:0/500:0/410:0`**, console **0 ERROR/WARN**. 375/1280 em `/#/alterar-senha` e `/#/contas`: `scrollWidth=1265/innerWidth=1280` e `scrollWidth=375/innerWidth=375` — 0 overflow. A (`E2E6 Carteira A`) → logout → B na mesma aba: 0 vazamento em 6 rotas, DB A=1 account / B=0 em todas as tabelas.

O único 410 medido na rodada 2 veio da tentativa com link em hash (bootstrap não reconheceu); canonical link pós-fix teve **0 410**. Os 401s medidos foram **todos probes intencionais** de senha inválida/revogação; página limpa 0 401/403/500. Veredito AF-6: **PASS**. Dívida `getPasswordIntent()` sem `cache:'no-store'` removida; nenhuma outra dívida alterada.

Limpeza da rodada 2: PIDs `1193760`/`1193761` encerrados via `lsof -ti :PORTA` (nunca `pkill -f`), 0 listeners em 3015/5177; `atlas_e2e` dropado; convite removido; tmpdir removido. Chrome network service `1196470` preservado. Jira AF-6 não reaberto; nenhum código, config, `.spec`, `workflow-state.json` ou Jira alterado por este verificador.
