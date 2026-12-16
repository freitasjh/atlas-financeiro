---
prd_id: frontend-supabase-removal-nest
tipo: parecer-tecnico-anexo
autor: engineer (md-only)
data: 2026-12-16
status: parecer anexo — não decide, não aprova, não assina PRD/ADR
fase: P0 / Discovery pós-§16; insumo para D-02..D-05 e ADR
escopo_de_escrita: somente este arquivo; sem PRD, ADR, ADR-INDEX, SPEC, TASKS, código, config, estado ou Jira
---

# RESEARCH — remoção de `@/lib/supabase` no frontend (fatia 6)

> Papel: insumo verificável para o `architect` (ADR) e para os HITL de D-02..D-05. **Nada aqui decide, escolhe por aprovação ou promove fase.** Fatos usam `arquivo:linha`; deduções estão rotuladas **INFERÊNCIA**; premissas não verificadas estão em §12. Brain consultado nesta sessão: `regras/projetos/atlas-financeiro/frontend-supabase-removal-ciclo`, `regras/projetos/atlas-financeiro/auth-flows-frontend-cutover`, `regras/projetos/atlas-financeiro/budgets-implementacao-frontend` (contexto de padrão de fachada HTTP).
>
> Regra de não-afirmação: nada neste documento afirma isolamento em produção. E2 é staging local; golden permanece BLOQUEADO (§9).

## 0. Parecer técnico anexo

### 0.1 Status e viabilidade

| Item | Status | Viabilidade técnica | Base curta |
|---|---|---|---|
| D-02 (recalc de saldo) | parecer emitido — insumo, não decisão | **alta** para remover o recalc do cliente | servidor já é escritor único (`transactions.service.ts:149-176,490-492`; `ofx.service.ts:157-164`) e o cliente não tem consumidor de produção (§5) |
| D-03 (papel do guard) | parecer emitido — insumo, não decisão | **alta** para usar o papel de `/auth/me`; **média** para a origem de `super_admin` | `meEnvelope.data.role` obrigatório (`shared-contracts/src/v1/index.ts:340-346`; `auth.controller.ts:50-62`); seed só cria `admin`/`user` (`scripts/seed-dev.mjs:37-40`) |
| D-04 (Navbar + cookie-storage) | parecer emitido — insumo, não decisão | **alta** | `GET /health` público já sonda o banco (`health.controller.ts:5-17`); `supabase-cookie-storage.ts` tem 0 importadores (§7) |
| D-05 (regras de OFX) | parecer emitido — insumo, não decisão | **média** | não existe módulo/tabela `rules` no Nest (`app.module.ts:3-28`; `backend/migrations/**` sem `rules`) e o PG do Nest e o PG do Supabase são instâncias distintas no ambiente local (INFERÊNCIA com base em portas, §8) |
| D-06 (paridade/smoke/golden) | **BLOQUEADO** | não mensurável sem baseline | nenhum baseline de paridade registrado; golden BLOQUEADO por decisão do PRD (§9) |

Nenhuma decisão humana foi tomada neste documento. Cada seção D-0x termina em “recomendação técnica (insumo)” + “o que fica em aberto para HITL”.

### 0.2 Riscos principais (detalhe em §11)

- Janela sem guarda se a leitura Supabase do guard for removida antes da substituta nomeada (R-01).
- Divergência de papel entre `profiles.role` (Supabase), `cliente.credenciais.role` (Nest) e sessão do operador interno (R-02).
- Dupla autoridade de saldo se um endpoint de recalc for criado sem consumidor (R-04).
- Regras de OFX sem fonte de dados no Nest; qualquer leitura cruzada de `public.rules` tende a vazar dono ou acoplar ao schema legado (R-05, N-03).
- Mocks órfãos e spec que lê o texto-fonte do helper legado quebram na poda (R-06, N-05).
- Navbar sem site de render hoje (N-01): o status não tem superfície de smoke de tela.
- Acoplamento residual de tipos `@/types/supabase` sobrevive à métrica M1 (N-02).

### 0.3 Premissas não validadas (detalhe em §12)

P-01: o papel de `super_admin` do app cliente existe apenas em `public.profiles.role` hoje (INFERÊNCIA de grep; não auditado em dados).
P-02: `cliente.credenciais` é a fonte suficiente para o guard (não validado com dados reais).
P-03: as regras de OFX dos usuários podem ser migradas/exportadas do legado (não validado; sem credenciais lidas).
P-04: `CLIENTE_DATABASE_URL` aponta para o PG de 55432 (não validado; `.env.local` não foi lido).
P-05: nenhum consumidor depende de `recalcAccount`/`computeAccountBalance` (validado por grep; specs mockam).
P-06: a Navbar pode ser migrada (em vez de removida) sem superfície de tela (fato observado; decisão de produto em aberto).

### 0.4 Fontes

- Fontes locais: cada `arquivo:linha` citado ao longo do documento; medição em 2026-12-16.
- Brain: `regras/projetos/atlas-financeiro/frontend-supabase-removal-ciclo` (escopo da fatia, HITL 2026-12-16); `regras/projetos/atlas-financeiro/auth-flows-frontend-cutover` (padrão de fachada HTTP + `fetchWithAuth`); `arquitetura/projetos/atlas-financeiro/control-plane-arquitetura-java-ready` (referenciada pelo PRD; consultada via busca, conteúdo lido apenas em trecho).
- Fonte externa: 3 fontes oficiais consultadas em 2026-12-16 para sustentar afirmações já feitas (§13.1); nenhuma biblioteca ou padrão externo novo é recomendado, e o que é dedução continua marcado INFERÊNCIA.

### 0.5 Pontos de HITL

1. D-02: remover o recalc do cliente **e** os helpers puros órfãos, ou manter um endpoint Nest de reparo? (§5)
2. D-03: manter o branch `super_admin → /internal` sem semente (papel inexistente hoje) ou criar/migrar dado de papel? (§6)
3. D-04: Navbar migrada (órfã, sem tela) ou declarada morta e removida? Cookie-storage: remover (0 consumidores) ou reter justificado? (§7)
4. D-05: origem dos dados de regras (tabela nova no Nest + backfill do legado, ou aplicação server-side) e autorização para tocar dados legados de leitura. (§8)
5. D-06: sem baseline, o roteiro de smoke/paridade precisa ser gravado antes do código. (§9)
6. Atualização de `frontend/docs/debt-files.json` e do espelho em `frontend/tests/helpers/scan.ts:80-92` entra no escopo de escrita desta fatia? (§2.4)

---

## 1. Método e limites

- Somente leitura: `grep`, `find`, `sed`, leitura de arquivos e `ss -ltn`. Nenhum teste, build, smoke ou gate de código foi executado; nenhum arquivo além deste foi escrito.
- Medições datadas de 2026-12-16 (dia do ambiente). Contagens sem linha de arquivo são “verificação local 2026-12-16”.
- Brain consultado por `brain_search` antes da análise (§0.4). Nenhum `brain_store` de decisão foi feito: este parecer não decide nada.
- `.env.local` **não foi aberto** (segredo). Conclusões sobre banco usam `.env.example` e configs versionadas, e estão marcadas como premissa quando dependem do valor real.
- A única evidência executada foi o check de PRD do pipeline:
  `node -e "import('./.opencode/plugins/lib/prd-adr-pipeline/checks.mjs').then(m=>process.stdout.write(JSON.stringify(m.runPrdChecks(process.cwd()))))"`
  → `{"ok":true,"results":[{"id":"PRD-01","status":"PASS","detail":"PRD.md com as 7 seções obrigatórias conformes"},{"id":"ADR-01","status":"PASS","detail":"ADR-INDEX.md 1:1 com ADRs/<dir>/ (sem órfãos)"},{"id":"ADR-02","status":"PASS","detail":"ADR-INDEX.md: sequência e branch conformes"}]}`.
  Esse check não é teste de código nem prova de paridade; ADR-01/ADR-02 reportam PASS no mecanismo, sem interpretação adicional deste parecer.

## 2. Inventário medido

### 2.1 As 24 ocorrências do specifier `@/lib/supabase`

Medição: `grep -rn "@/lib/supabase" frontend/src | wc -l` → **24 linhas em 24 arquivos**, todas com uma ocorrência:

| Grupo | Ocorrências | Arquivos | Detalhe |
|---|---|---|---|
| Import de produção | 4 | `routes/guards.tsx:10`, `components/layout/Navbar.tsx:6`, `modules/accounts/service/accounts.service.ts:1`, `modules/accounts/hooks/useOfxLegacyRules.ts:3` | os 4 alvos de RF-01..RF-04 |
| Import direto em spec | 1 | `internal/data/internal-client-real-client.spec.ts:9` | espia `supabase.auth.getSession` (`:17-20`) |
| `vi.mock("@/lib/supabase", …)` | 19 | rotas (10): `router-auth-surface.spec.tsx:8`, `router-contas.spec.tsx:30`, `router-categorias.spec.tsx:16`, `router-categorias-quality.spec.tsx:15`, `router-orcamentos.spec.tsx:17`, `guards.test.tsx:6`, `router-contas-importar.spec.tsx:15`, `router.test.tsx:10`, `guards-super-admin-redirect.spec.tsx:11`, `root-layout.spec.tsx:10`; contas (5): `accounts-recalc-guard.spec.ts:12`, `import-ofx-page-batch2.spec.tsx:33`, `import-ofx-page.spec.tsx:26`, `import-ofx-page-batch3.spec.tsx:34`, `bank-accounts-screen.spec.tsx:12`; interno (4): `password-change-reverification.spec.tsx:28`, `router-internal.spec.tsx:28`, `internal-client.spec.ts:6`, `internal-client-binding.spec.ts:12` | qualquer `vi.mock` de módulo inexistente falha na resolução |

Total conferido: 4 + 1 + 19 = 24. Nenhuma dessas ocorrências vem de outro diretório.

### 2.2 `lib/supabase*.ts` e dependência

| Arquivo | Papel | Consumidores reais | Efeito de remover |
|---|---|---|---|
| `frontend/src/lib/supabase.ts:1-21` | cria `SupabaseClient` com anon key e sem persistência de sessão | os 4 imports de produção + specs (§2.1) | some o único cliente Supabase do browser |
| `frontend/src/lib/supabase-env.ts:1-63` | resolve URL/anon key; lança em produção sem variáveis (`:39-63`) | só `supabase.ts:2` | removível junto; variáveis `VITE_SUPABASE_*` ficam sem leitor no código (§11 R-10) |
| `frontend/src/lib/supabase-cookie-storage.ts:1-189` | adapter de cookie `sb-*` para sessão | **0 importadores** (grep 2026-12-16; só o manifesto `frontend/docs/debt-files.json:21`) | removível; nenhum teste na `lib/__tests__` o cobre |
| `package.json:31` | `"@supabase/supabase-js": "^2.47.0"` | só via `lib/supabase.ts:1` | removível se 0 importadores após a poda |

### 2.3 Menções residuais fora do specifier

`grep -ril "supabase" frontend/src` → **56 arquivos**. A métrica M1 conta só o specifier; sobrevivem, por exemplo:

- `frontend/src/types/supabase.ts` (tipos gerados do banco legado) importado por 5 arquivos: `modules/accounts/service/accounts.service.ts:2`, `modules/budgets/model/budget.adapter.ts`, `modules/categories/model/category.adapter.ts`, `modules/categories/model/__tests__/category-adapter.spec.ts`, `modules/credit-cards/model/credit-card.ts`.
- Comentários/textos: `modules/accounts/pages/BankAccountsScreen.tsx:20`, `modules/transactions/service/transactions.service.ts:3`, `pages/OverviewPage.tsx:24`, `components/shadcn/auth/password-strength-meter.tsx:10`, `components/layout/Footer.tsx:16`, `store/auth-store.ts:14`.
- O spec `components/auth/__tests__/signup-form.spec.tsx:306` procura a palavra no fonte como proibição (não é acoplamento).

INFERÊNCIA: remover o cliente e a dependência não remove `types/supabase.ts` nem seus 5 importadores; isso está fora de M1/M2/M3 mas é acoplamento herdado remanescente (§11 N-02).

### 2.4 Manifesto de dívida

- `frontend/docs/debt-files.json` (242 linhas) pina o conjunto de arquivos com acoplamento e tem seções de “migrados” (`:100-160`).
- Gate G-02 (`scripts/check-internal.mjs:243-287`) reprova ocorrência de Supabase **fora** do inventário; entradas obsoletas no manifesto não reprovam por si.
- `frontend/tests/helpers/scan.ts:80-92` mantém `DEBT_MIGRATED_FROM_INVENTORY` e `DEBT_DECLARED_OUTSIDE_INVENTORY` (inclui `src/modules/accounts/hooks/useOfxLegacyRules.ts`).

## 3. Inventário por dependência

### 3.1 `guards.tsx` (D-03)

**Comportamento atual**

- Importa o cliente (`guards.tsx:10`).
- `canQueryProfileRole()` só verifica se `supabase.from` é função (`:30-32`).
- `loadProfileRole(userId)` lê `profiles.role` tolerando builder `.single()/.maybeSingle()/thenable`; falha devolve `null` (`:39-60`).
- `useGuardRole(user)`: papel do store tem precedência; senão usa o papel buscado, atrelado ao `userId` para não reaproveitar conta anterior; `pending` só é true se `user` existe, papel indefinido **e** `canQuery` (`:74-95`).
- `RequireSession`: skeleton durante init (`:157-159`), erro com retry (`:161-163`), redirect a `/login` sem usuário (`:165-167`), onboarding por intenção (`:169-172`), skeleton se `rolePending` (`:177-179`), redirect a `/internal` se `role === "super_admin"` (`:181-183`).

**Consumidores**: `RequireSession` envolve todas as rotas do tenant (`frontend/src/router.tsx:90-97`). `/internal` fica fora (`router.tsx:116`) e tem gate próprio (`internal/guard/operator-gate.ts:111-112`; veredito lido de `/auth/session` do control-plane, `internal-http.ts:30`).

**Fatos que decidem pouco mas importam**

- `GET /auth/me` devolve `role` obrigatório de `cliente.credenciais` (`auth.controller.ts:50-62`; `shared-contracts/src/v1/index.ts:340-346`), e o store só marca `authenticated` depois de `getMe()` (`store/auth-store.ts:56-64`). Logo o caminho Supabase do guard só roda quando `user.role` é nulo/indefinido.
- `GET /auth/check` devolve `principal.role` vindo do **claim do token** (`auth.controller.ts:40-48`), que é um retrato do login; `/auth/me` lê o **banco**. O guard hoje usa o dado do banco via `getMe`, não o claim.
- `cliente.credenciais.role` é `text NOT NULL` sem enum/check (`backend/migrations/001_cliente_auth.sql:18-22`): pode armazenar `super_admin`, mas nenhum seed o cria (`scripts/seed-dev.mjs:37-40`). Referências a `super_admin` no backend do cliente: nenhuma fora de testes do control-plane (grep 2026-12-16).
- `/auth/session` existe no control-plane (`internal-http.ts:30`), não no app cliente (`auth.controller.ts:40-74` só tem `check`, `me`, `logout`).

**Efeito de remover**: somem `canQueryProfileRole`, `loadProfileRole`, o estado `fetched`/`ResolvedRole` e o efeito; a decisão de papel passa a ser síncrona a partir de `user.role`. Não há janela assíncrona de papel; o skeleton de papel (`:177-179`) fica sem gatilho se `pending` for sempre falso.

### 3.2 `Navbar.tsx` (D-04)

**Comportamento atual**

- Importa o cliente (`Navbar.tsx:6`).
- `useEffect` consulta `tenants` com `select('count', { count: 'exact', head: true })`; qualquer resposta com `error.message`/código PGRST/42501 é tratada como “connected” (`:12-28`).
- Badge com três estados e textos “Supabase Online/Conectando/Supabase Local” (`:60-74`).

**Consumidores**: **nenhum**. `grep -rn "Navbar" frontend/src` só encontra um nome de `describe` em teste de landing; não há import/render de `Navbar` no app (2026-12-16). A `Footer.tsx` também está órfã. O layout real do tenant é `AtlasAdminLayout` com `SiteHeader` (`layouts/AtlasAdminLayout.tsx:10-12`).

**Efeito de remover**: nenhuma tela muda hoje. O componente é compilado, mas não montado. Testar o badge exige renderizá-lo isolado.

### 3.3 `accounts.service.ts` (D-02)

**Comportamento atual**

- Importa o cliente (`accounts.service.ts:1`) e o tipo `Database` (`:2`); `AccountRow` deriva do banco legado (`:21`).
- `computeAccountBalance(accountId, asOf)`: exige UUID, obtém `userId` de `supabase.auth.getUser()` (`:217-219`), lê a conta (`:220-226`) e as transações do dono (`:227-232`), mapeia para deltas e usa a fórmula pura (`:233-237`).
- `writeAccountBalance`: update direto de `current_balance_cents` por id+dono (`:240-247`).
- `recalcAccount`: calcula, recusa negativo e escreve (`:250-257`).
- `AccountNegativeBalanceError`/`assertNonNegative` só existem para esse caminho (`:139-149`).
- Os helpers puros `recalcAccountBalance`, `deltasForAccount` e `TxDeltaRow` (`model/account.ts:37-89`) só têm `accounts.service.ts` como consumidor de produção; `todayLocalISO` continua usado por `TransferModal.tsx:25`.

**Consumidores de produção**: nenhum. `grep` de `recalcAccount(`/`computeAccountBalance(` só acha definições e mocks: `import-ofx-page-batch2.spec.tsx:28`, `import-ofx-page-cutover.spec.tsx:25`, `import-ofx-page.spec.tsx:23`, `import-ofx-page-batch3.spec.tsx:29`, `bank-accounts-screen.spec.tsx:21`, `transactions-recalc.spec.ts:17,52-53`, `transfer-rollback.spec.ts:18,38-39`.

**Efeito de remover**: o browser deixa de ter um segundo escritor de saldo. Nada em produção chama essas funções hoje (§5).

### 3.4 `useOfxLegacyRules.ts` (D-05)

**Comportamento atual**

- Importa o cliente (`useOfxLegacyRules.ts:3`).
- `toLegacyRules` descarta regra sem keyword/categoria e mapeia para `RuleLike` (`:12-23`).
- `loadLegacyRules` lê `rules` (`keyword,target_category_id,priority`), ordena por prioridade e devolve `[]` em erro (`:25-31`).
- Consumidor: `useOfxLookups.ts:5,26,29-30` (junto com `listCategories`), que alimenta `ImportOfxPage.tsx:100,201`. As regras são aplicadas no staging em `useImportStaging.ts:69-70` via `applyRules` puro (`lib/rules/applyRules.ts:1-29`): primeira regra por prioridade preenche `category_id` vazio, nunca sobrescreve categoria manual.
- Não há tela de CRUD de regras em `frontend/src/modules` (grep 2026-12-16): regras são só lidas.

**Efeito de remover**: o staging deixa de pré-categorizar; o contrato de import já aceita `category_id` por linha (`shared-contracts/src/v1/index.ts:690-703`) e o backend valida posse da categoria contra o dono (`ofx.service.ts:187-209`).

### 3.5 `lib/supabase*.ts` e dependência (D-04/RF-05)

- `supabase.ts:1-21` é o único ponto que lê `supabase-env.ts:2` e cria o client.
- `supabase-env.ts:39-63` só tem valor enquanto `supabase.ts` existir; em produção lança se faltar variável.
- `supabase-cookie-storage.ts` não tem importador (§2.2); `hasSessionCookie`, `clearAllSessionCookies` e `createSessionCookieStorage` não aparecem em `frontend/src` fora do próprio arquivo.
- `package.json:31` permanece enquanto houver importador.

## 4. Lacunas do backend (fatos)

### 4.1 Regras (`rules`)

- Não existe módulo `rules` no cliente: `backend/apps/cliente/src` tem accounts, auth, budgets, cards, categories, config, contracts, dashboard, database, health, ofx, transactions (`app.module.ts:3-28`).
- Não existe tabela `rules` nas migrations do Nest (`backend/migrations/*.sql`, grep 2026-12-16).
- `public.rules` existe no Supabase legado: `user_id uuid NOT NULL`, `keyword`, `target_category_id`, `priority int DEFAULT 0` (`supabase/migrations/0001_fundacao.sql:95-102`), RLS habilitada (`:193`) com policy por dono `auth.uid() = user_id` (`:231-232`), índice `(user_id, keyword)` (`0003_ingestao.sql:28-29`).
- O PG do Nest e o PG do Supabase local são instâncias distintas: Supabase DB em `55322` (`supabase/config.toml:34`), Nest em `55432` (`.env.example:6`; `scripts/migrate-dev.sh:2`). Verificação local: ambos escutando (`ss -ltn` 2026-12-16). INFERÊNCIA: `CLIENTE_DATABASE_URL` real não foi lido (`.env.local` é segredo) — premissa P-04.
- `cliente_app_role` não tem grants em `public.rules`: não há grant registrado nas migrations do Nest para essa tabela; os grants a `public` existentes são de `control_plane_app_role` em tabelas específicas (`backend/migrations/014_control_plane_admin_writes.sql:34-56`; `016_control_plane_admin_invites.sql:36-52`).

### 4.2 Papel

- `GET /auth/me` já entrega `role` do banco (`auth.controller.ts:50-62`), coberto pelo contrato (`shared-contracts/src/v1/index.ts:340-346`).
- `GET /auth/check` entrega `role` do claim e exige `admin` (`auth.controller.ts:40-48`).
- Não há `GET /auth/session` no app cliente; essa rota é do control-plane (`internal-http.ts:30`).
- O JWT do cliente é emitido com `role` de `cliente.credenciais` (`public-auth.controller.ts:128-158`; `token-verifier.ts:13-19`), TTL de 900 s (`token-verifier.ts:31`).

### 4.3 Recalc de saldo

- `accounts.controller.ts:40-97` expõe list/create/update/delete/set-default; **não** há rota de recalc de conta.
- A fórmula única é `recalcAccountBalances` (`transactions.service.ts:149-176`), com lock determinístico (`:131-147`) e chamada em todas as escritas que afetam saldo (`:311,381,437,464,490-492,548-557`), no OFX (`ofx.service.ts:157-164`) e em cartões (`cards.service.ts:427,711`).
- O servidor recusa saldo negativo: `transactions.service.ts:190` (409 `account-negative-balance`) e `CHECK (current_balance_cents >= 0)` (`backend/migrations/005_cliente_transactions_escrita.sql:13`).
- Precedente de recalc sob demanda: `POST /cards/:id/recalc` recalcula **total de fatura** (`cards.controller.ts:148-156`), não saldo de conta.
- `accounts.update` nunca escreve saldo; o único seed é `current = initial` no create (`accounts.service.ts:124-125,156-157`).

### 4.4 Health

- `GET /health` é público, sonda o banco e responde 503 `{status:'degraded', db:'down'}` ou 200 `{status:'ok', db:'up', context}` (`health.controller.ts:5-17`).
- O contrato v1 tem `healthStatusSchema`/`healthEnvelopeSchema` (`shared-contracts/src/v1/index.ts:9-18`), mas o controller responde objeto plano, sem envelope.

## 5. D-02 — destino do recalc de saldo

**Fatos que restringem**: §3.3 e §4.3. O servidor já é escritor único, transacional, com lock, fórmula única e recusa de negativo. O cliente tem um caminho de escrita concorrente **sem consumidor**.

### Alternativa B-1 — remover `recalcAccount`, `computeAccountBalance`, `writeAccountBalance` e o `assertNonNegative`/`AccountNegativeBalanceError`

- **Custo**: baixo; apagar as funções e tipos do caminho de recalc (`accounts.service.ts:139-149,185-257`), ajustar mocks de 7 specs e remover os testes que afirmavam “não chamado” sobre funções que deixam de existir.
- **Acoplamento**: elimina a dependência do cliente Supabase e também o tipo `TxRow`/`toDeltaRow`; resta o tipo `AccountRow` (`:2,21`) em `@/types/supabase`.
- **Testabilidade**: alta; o comportamento de saldo passa a ser provado no backend, que já tem harness de teste de integração com PG real (`backend/apps/cliente/test/support/migrate.ts`; citação em `scripts/migrate-dev.sh:56`). No frontend, o teste vira “o PATCH não carrega saldo e a linha exibida vem da resposta” (`accounts-recalc-guard.spec.ts:56-61`).
- **Segurança**: neutra ou melhor; remove uma segunda autoridade de escrita de dinheiro no browser.
- **Reversibilidade**: fácil (código versionado); nenhum dado muda.

### Alternativa B-2 — criar `POST /accounts/:id/recalc` no Nest e manter a chamada do cliente

- **Custo**: médio; rota + contrato (reusa `accountEnvelope` ou cria envelope próprio) + método no `AccountsService` chamando `lockAccountsForBalance`/`recalcAccountBalances` + testes de integração + cliente HTTP no frontend + testes.
- **Acoplamento**: cria um novo caminho de escrita de saldo acionável pelo cliente, mantendo dois gatilhos (a escrita normal e o recalc sob demanda).
- **Testabilidade**: boa no backend; no frontend exige mock novo.
- **Segurança**: idempotente em teoria, mas é uma escrita de contabilidade exposta sem consumidor; sem rate limit próprio, amplia superfície. Precisa filtrar dono e rodar na mesma transação com lock.
- **Reversibilidade**: fácil tecnicamente (apagar a rota), mas se algum operador passar a depender dela, deixa de ser.

### Alternativa B-3 — manter o cálculo puro no cliente, mas alimentado por leituras Nest (`GET /accounts` + `GET /transactions`)

- **Custo**: médio-alto; reimplementa a agregação no cliente e exige paginação de transações.
- **Acoplamento**: mantém duas implementações da fórmula (`model/account.ts:37-89` × `transactions.service.ts:149-176`).
- **Testabilidade**: média; divergência entre implementações só aparece em teste de paridade.
- **Segurança**: pior; o browser volta a calcular dinheiro que o servidor já calcula.
- **Reversibilidade**: fácil.

### Recomendação técnica (insumo, não decisão): **B-1**

Por que: é a única opção que remove a dependência sem criar autoridade concorrente e sem manter duas fórmulas; o servidor já cobre consistência, lock e negativo (§4.3). Condições:
1. Antes de apagar, provar por grep que não há consumidor de produção (feito em §3.3; repetir no PR).
2. Reescrever os specs sem enfraquecer asserções (PRE-04): trocar “`recalcAccount` não chamado” por “o PATCH não contém saldo” e “a linha exibida usa o `currentBalanceCents` da resposta”.
3. Decidir se os helpers puros órfãos de `model/account.ts` (`recalcAccountBalance`, `deltasForAccount`, `TxDeltaRow`) saem junto. Recomendação: sair, salvo se houver consumidor planejado declarado.
4. Não tocar em `AccountRow`/`types/supabase.ts` nesta fatia sem decisão própria (N-02).

### Em aberto para HITL

- B-1 vs B-2: existe necessidade operacional real de reparo de saldo sob demanda? Nenhuma evidência no PRD ou no código; sem isso, B-2 é YAGNI.

## 6. D-03 — papel para o guard

**Fatos que restringem**: §3.1 e §4.2. `/auth/me` já devolve `role` do banco; o guard só consulta Supabase quando esse campo falta; `super_admin` não é produzido pelo backend do cliente hoje (INFERÊNCIA por grep + seed).

### Alternativa C-1 — usar `user.role` de `/auth/me` e remover o fallback Supabase

- **Custo**: baixo; apaga `canQueryProfileRole`, `loadProfileRole`, `ResolvedRole` e o estado/efeito.
- **Acoplamento**: zero cliente Supabase; fica dependente do contrato `meEnvelope` que já existe.
- **Testabilidade**: alta; os testes passam a controlar o papel só pelo store (`guards.test.tsx`, `guards-super-admin-redirect.spec.tsx`), incluindo troca de conta A→B e papel ausente.
- **Segurança**: o eixo de autorização continua sendo a sessão (`fetchWithAuth`) e o gate do `/internal` (`operator-gate.ts:111-112`); o redirect por papel é UX. Se o papel faltar, o usuário fica no tenant (não ganha acesso a `/internal` por isso).
- **Reversibilidade**: fácil.

### Alternativa C-2 — endpoint dedicado no app cliente (`GET /auth/session` ou `GET /auth/role`) devolvendo o papel

- **Custo**: médio; nova rota + contrato + teste, mesmo dado que `/auth/me` já entrega (`auth.controller.ts:50-62`).
- **Acoplamento**: mais uma rota; se implementada no claim do token, herda o retrato do login (TTL 900 s, `token-verifier.ts:31`).
- **Testabilidade**: boa, mas duplica o teste de `/auth/me`.
- **Segurança**: nenhum ganho; superfície extra.
- **Reversibilidade**: fácil.

### Alternativa C-3 — backend calcula um “papel efetivo” juntando fontes (ex.: mapeamento operador ↔ `cliente.credenciais`)

- **Custo**: alto; exige tabela de mapeamento/migração de dados e decisão sobre precedência.
- **Acoplamento**: acopla o app cliente ao modelo de operador do control-plane, que hoje é separado (`internal-http.ts:30`).
- **Testabilidade**: média; precisa de dois bancos/contextos.
- **Segurança**: pode ficar correta se falhar fechada, mas amplia o que o guard precisa saber.
- **Reversibilidade**: difícil por causa de dados.

### Recomendação técnica (insumo, não decisão): **C-1**

Por que: é a menor mudança que zera a dependência e usa dado já contrato-validado do banco; C-2 duplica `/auth/me`; C-3 inventa modelo sem evidência. Condições:
1. Manter o branch `role === "super_admin" → /internal`; ele é inerte se o dado não existir, e é testável por unit.
2. Definir `pending` após a remoção: recomendação é `pending = false` (papel síncrono). Se `user.role` faltar, tratar como usuário comum; um skeleton infinito por campo opcional ausente seria pior disponibilidade. Alternativa conservadora: `pending = !!user && role === undefined` com teste de timeout — só se o time quiser falhar fechado no redirect.
3. Troca de conta: como não há mais estado `fetched`, não há reaproveitamento; adicionar teste explícito A (`super_admin`) → B (`user`) → C (sem papel).
4. Atualizar o comentário de `auth-store.ts:14`, que ainda diz `public.profiles`.

### Em aberto para HITL

- Origem de `super_admin` no app cliente: auditar dados legados (`profiles.role = 'super_admin'`) e decidir entre (a) manter o branch sem dado, (b) migrar/seed em `cliente.credenciais` (a coluna aceita, `001_cliente_auth.sql:18-22`), ou (c) declarar que `super_admin` no app cliente não existe mais. Nenhuma das três é decidível por código.

## 7. D-04 — status da Navbar e destino do cookie-storage

**Fatos que restringem**: §3.2, §3.5 e §4.4. A Navbar está órfã; o health é público e já distingue up/down por 200/503; o cookie-storage não tem importador.

### 7.1 Status do backend

#### Alternativa E-1 — usar o `GET /health` existente

- **Custo**: baixo; `fetch(`${API_BASE}/health`)`, `response.ok` → `connected`, 503/erro → `offline`, exceção de rede → `offline`. Não é preciso parsear envelope porque o controller responde objeto plano (`health.controller.ts:5-17`).
- **Acoplamento**: nenhum Supabase; herda a base de API já repetida em `session.ts:33-35`, `accounts.service.ts:41-44` e `ofx-import.http.ts:13-16`. Recomendação de detalhe: exportar a base existente de `session.ts` (1 linha) e importar na Navbar, em vez de uma 4ª cópia.
- **Testabilidade**: alta; mock de `fetch` com 200, 503 e rejeição.
- **Segurança**: endpoint público, sem token; não vaza dado de tenant (só `status/db/context`).
- **Reversibilidade**: fácil.

#### Alternativa E-2 — criar endpoint novo v1 de status

- **Custo**: médio; rota + contrato + teste para informação que o health já dá.
- **Acoplamento**: mais superfície pública.
- **Testabilidade**: boa.
- **Segurança**: equivalente, se público; pior se protegido (badge não deve depender de login).
- **Reversibilidade**: fácil.

#### Alternativa E-3 — remover a Navbar (e o status) por ser código morto

- **Custo**: mínimo; apaga o componente e o teste de status.
- **Acoplamento**: nenhum.
- **Testabilidade**: deixa de existir requisito RF-02/M5.
- **Segurança**: neutro.
- **Reversibilidade**: fácil (versionado), mas **muda o escopo de produto** aprovado (RF-02) → HITL.

### Recomendação técnica (insumo, não decisão): **E-1** para o status, com ressalva

Por que: o health é a fonte real, pública e já exposta pelo backend; um endpoint novo não acrescenta informação. Ressalva honesta: como a Navbar não é montada em lugar nenhum (§3.2), o status só é verificável por teste do componente; o smoke de tela não cobre a Navbar até ela ser renderizada em algum layout. Migrar o componente (E-1) cumpre RF-02 no nível do arquivo; removê-lo (E-3) cumpriria a poda mas anularia RF-02 e exige HITL.

### 7.2 `supabase-cookie-storage.ts`

#### Alternativa F-1 — remover

- **Custo**: mínimo; apagar arquivo e entrada `frontend/docs/debt-files.json:21`.
- **Acoplamento**: nenhum consumidor (grep).
- **Testabilidade**: não há teste; nada quebra.
- **Segurança**: reduz código que documentava cookie de sessão sem HttpOnly (`supabase-cookie-storage.ts:1-12`).
- **Reversibilidade**: fácil.

#### Alternativa F-2 — manter justificado

- **Custo**: manter arquivo e dívida; M2 permite 1 arquivo justificado.
- **Acoplamento**: nenhum hoje, mas o arquivo não importa nada e exporta funções que ninguém usa.
- **Testabilidade**: exigiria teste novo para justificar.
- **Segurança**: mantém um adapter de token sem consumidor.
- **Reversibilidade**: fácil.

### Recomendação técnica (insumo, não decisão): **F-1**

Por que: zero consumidores reais; a única justificativa possível seria um plano de reuso, que não existe no PRD.

### Em aberto para HITL

- E-1 vs E-3 (migrar vs remover Navbar órfã) é decisão de produto.
- F-1 exige apenas confirmação registrada (PRE-06).

## 8. D-05 — regras de OFX

**Fatos que restringem**: §3.4 e §4.1. A regra vive em `public.rules` no PG do Supabase, com RLS por dono; o Nest não tem tabela nem módulo `rules`; o staging aplica regras no browser; o contrato de import aceita `category_id` por linha.

### Alternativa G-1 — `GET /rules` no Nest + tabela `cliente.rules` (migração) + backfill do legado

- **Custo**: médio-alto; módulo (controller/service/schema/module), migration `cliente.rules`, script de backfill, schema v1, troca do hook no frontend, testes com dois donos.
- **Acoplamento**: contrato v1 aditivo; o staging continua puro (`applyRules`).
- **Testabilidade**: alta; dono A e dono B em PG real; contrato estrito; staging com as mesmas regras.
- **Segurança**: filtro explícito por `Principal.sub` replica o RLS (`0001_fundacao.sql:231-232`); nenhum dono no payload; erro sem PII.
- **Reversibilidade**: fácil no código; o backfill de dados é o ponto sensível (dados legados).

### Alternativa G-2 — aplicar as regras no servidor durante o import (`POST /ofx/import`)

- **Custo**: médio; mesma necessidade de dados de G-1, mais a mudança de semântica no `OfxService` antes do insert (`ofx.service.ts:120-167`).
- **Acoplamento**: contrato inalterado (`category_id` opcional, `v1:690-703`), mas o staging deixa de mostrar a categoria que será aplicada; usuário revisa sem ver o efeito.
- **Testabilidade**: boa no backend; o teste de staging deixa de provar paridade visual.
- **Segurança**: boa se filtrar dono; a aplicação fica fora do browser.
- **Reversibilidade**: média (mudança de comportamento no import).

### Alternativa G-3 — endpoint Nest que lê `public.rules` do legado (proxy)

- **Custo**: médio; nova conexão ao PG do Supabase ou dblink/FDW; grants novos em `public.rules` para o papel do Nest.
- **Acoplamento**: alto; o Nest passa a depender do schema legado e da topologia de dois bancos.
- **Testabilidade**: baixa; exige dois bancos no teste.
- **Segurança**: risco de vazamento se o filtro por dono não for explícito; o RLS do Supabase não protege a conexão do Nest.
- **Reversibilidade**: difícil.
- **Fato bloqueante**: instâncias distintas (`55322` × `55432`) e sem grants (`§4.1`). INFERÊNCIA: inviável sem tocar grants do legado, que §7 do PRD declara fora de escopo.

### Alternativa G-4 — descartar a pré-categorização por regras

- **Custo**: mínimo.
- **Acoplamento**: nenhum.
- **Testabilidade**: trivial.
- **Segurança**: neutra.
- **Reversibilidade**: fácil.
- **Consequência**: regressão funcional (H4 refutada) → HITL de produto; não recomendada.

### Recomendação técnica (insumo, não decisão): **G-1**

Por que: preserva o staging e o efeito visível (requisito de UX de §11 do PRD), mantém a fórmula de matching no cliente (uma implementação, `applyRules`), e coloca o dono no servidor. G-2 é defensável a longo prazo, mas muda o que o usuário vê antes de confirmar. G-3 é bloqueada pela topologia/grants; G-4 é regressão.

Contrato v1 proposto (forma, não decisão):
```ts
export const ruleItem = z.strictObject({
  keyword: z.string().trim().min(1).max(120),
  targetCategoryId: z.uuid(),
  priority: z.number().int(),
});
export const ruleListEnvelope = z.strictObject({
  version: z.literal('v1'),
  data: z.array(ruleItem),
});
```
Ordenação determinística: `priority ASC, keyword ASC, id ASC`; o frontend mapeia `targetCategoryId → category_id` em `toLegacyRules` (`useOfxLegacyRules.ts:12-23`). Campo extra ou dono no payload → 400 nomeando o campo (padrão `categories.controller.ts:24-63`).

Lacuna de dados que precisa de HITL: sem backfill, usuários com regras no legado perdem a pré-categorização no staging. O PRD declara `supabase/` congelado, não removido; copiar dados é uma operação nova que precisa de autorização e plano de paridade (dono + contagem + categorias órfãs). Spike proposto (timebox 1 h, **não executado**): contar regras por dono no legado e quantas apontam para categorias existentes no Nest. Bloqueio: credenciais não lidas nesta sessão.

### Em aberto para HITL

- Autoriza o backfill de regras do legado? Se não, H4/PRE-07/PRE-08 não têm como fechar com paridade.
- `cliente.rules` ganha FK para `cliente.categories`? Uma regra órfã no legado quebraria o backfill.
- G-1 vs G-2: manter a pré-visualização no staging é requisito?

## 9. D-06 — paridade, smoke e golden

**BLOQUEADO.** Não existe baseline de paridade registrado neste PRD e golden está BLOQUEADO por decisão do próprio PRD (§12). Sem baseline, qualquer “paridade” seria afirmação sem prova. O que desbloqueia, em ordem:
1. Gravar o estado atual do smoke (login → transações/OFX → saldo → navbar → rota interna) em staging local com contas descartáveis, antes de codar.
2. Fixar os números do baseline por decisão D-02..D-05 (o que conta como mesmo efeito em saldo e regras).
3. Só então escrever o golden. Nada disso foi executado aqui.

## 10. Estratégia de prova (proposta; nada executado)

| Alvo | Unit/integração | Smoke de tela |
|---|---|---|
| D-02 | frontend: `accounts-recalc-guard.spec.ts` sem mock Supabase, afirmando PATCH sem saldo e linha da resposta; ajustar mocks de recalc nos 7 specs; backend: estender teste de integração com PG real para saldo pós-create/update/transfer/OFX | saldo após criar/editar/transferir/importar OFX (M6) |
| D-03 | guards: papel do store (`user`, `super_admin`, ausente), troca A→B→C, sem flash de tenant; remover mock Supabase | rota interna conforme papel (M4) |
| D-04 | Navbar: `fetch` 200 → connected, 503 → offline, rejeição → offline; health público; nenhum teste de cookie (arquivo removido) | Navbar não é montada hoje (N-01): não há superfície de smoke até decisão E-1/E-3 |
| D-05 | backend: `GET /rules` dono A vs B em PG real, campo extra 400, envelope v1; frontend: hook mapeia contrato e staging aplica as mesmas regras; `useOfxLegacyRules.spec.ts` reescrito/deletado | OFX com regras do dono e de outro dono (M7) |
| Poda | `grep -rn "@/lib/supabase" frontend/src` vazio; typecheck/build; `@supabase/supabase-js` fora do `package.json` | console limpo, 0 401 em página limpa |

Nenhum desses testes foi executado nesta sessão; a tabela é plano, não resultado.

## 11. Riscos

| ID | Risco | Mitigação proposta (insumo) |
|---|---|---|
| R-01 | Janela sem guarda ao remover a leitura Supabase | substituta nomeada e testada antes de apagar; manter branch de redirect |
| R-02 | Papel divergente (`profiles` × `credenciais` × operador) | C-1 + auditoria de dados de `super_admin` antes do cutover |
| R-03 | Health sem envelope v1 | Navbar usa `response.ok`; adotar `healthEnvelopeSchema` no controller é opcional e fora das 4 dependências |
| R-04 | Dupla autoridade de saldo | B-1 (remover) ou B-2 só com consumidor real |
| R-05 | Regras entre donos | G-1 com `Principal.sub` explícito + teste A/B |
| R-06 | Mocks órfãos | remover os 19 `vi.mock` e reescrever o spec de import direto junto com a poda |
| R-07 | PII em erro | manter códigos nomeados; nunca ecoar id/DB |
| R-08 | Escopo escorrega para `supabase/`, produção, MFA | §7 do PRD; nenhum diff fora dos caminhos aprovados |
| R-09 | Cookie storage morto | F-1 (remover) |
| R-10 | Variáveis `VITE_SUPABASE_*` e build | após a poda elas ficam sem leitor; remover do deploy é fora de escopo (§7) → registrar |
| N-01 | Navbar órfã: status sem tela | decisão E-1/E-3; até lá, prova só unitária |
| N-02 | `types/supabase.ts` sobrevive a M1/M2/M3 com 5 importadores | fora desta fatia; registrar para fatia futura |
| N-03 | Regras legadas em outro PG sem grants | G-3 bloqueada; backfill exige HITL |
| N-04 | Claim do token × banco | usar `/auth/me` (banco) no guard, não `/auth/check` (claim) |
| N-05 | `useOfxLegacyRules.spec.ts:10-31` lê o fonte e exige `supabase.from('rules')` | reescrever o teste junto com o helper |
| N-06 | `internal-client-real-client.spec.ts:9-20` espia `supabase.auth.getSession` | reescrever para provar o caminho HTTP sem o cliente legado |
| N-07 | Manifesto `debt-files.json` e espelho `scan.ts:80-92` ficam obsoletos | atualizar no mesmo PR; G-02 não reprova sozinho, mas a dívida declarada fica mentirosa |

## 12. Premissas e perguntas abertas

| ID | Premissa/pergunta | Status |
|---|---|---|
| P-01 | `super_admin` do app cliente só existe em `public.profiles.role` | **não validada** (INFERÊNCIA por grep/seed) |
| P-02 | `cliente.credenciais.role` basta para o guard | **não validada** com dados |
| P-03 | Regras de OFX podem ser exportadas do legado | **não validada**; spike de 1 h pendente |
| P-04 | `CLIENTE_DATABASE_URL` aponta para 55432 | **não validada** (`.env.local` não lido) |
| P-05 | Nenhum consumidor de produção do recalc do cliente | validada por grep 2026-12-16 |
| P-06 | Navbar é órfã | observada por grep 2026-12-16 |
| Q-01 | Existe operador/usuário com `profiles.role='super_admin'` dependendo do redirect? | aberta (HITL) |
| Q-02 | Autoriza backfill de regras do legado? | aberta (HITL) |
| Q-03 | Navbar órfã: migrar ou remover? | aberta (HITL) |
| Q-04 | Atualizar manifesto de dívida nesta fatia? | aberta |
| Q-05 | `types/supabase.ts` sai em fatia própria? | aberta |

## 13. Referências locais

- Guard/store/router: `frontend/src/routes/guards.tsx:10,30-60,74-95,157-183`; `frontend/src/store/auth-store.ts:11-16,56-64,120-128`; `frontend/src/router.tsx:90-97,116`; `frontend/src/session/session.ts:33-44,252-273,275-299`.
- Contrato/papel: `backend/libs/shared-contracts/src/v1/index.ts:9-27,340-355`; `backend/apps/cliente/src/auth/auth.controller.ts:40-74`; `backend/apps/cliente/src/auth/token-verifier.ts:13-19,31`; `backend/apps/cliente/src/auth/public-auth.controller.ts:128-158`; `backend/migrations/001_cliente_auth.sql:18-22`; `scripts/seed-dev.mjs:37-40`.
- Control-plane/operador: `frontend/src/internal/data/internal-http.ts:25-31`; `frontend/src/internal/guard/operator-gate.ts:111-112`.
- Saldo: `frontend/src/modules/accounts/service/accounts.service.ts:1-21,97,139-149,213-257`; `frontend/src/modules/accounts/model/account.ts:37-89`; `frontend/src/modules/accounts/pages/TransferModal.tsx:25`; `backend/apps/cliente/src/transactions/transactions.service.ts:131-190,490-492,548-557`; `backend/apps/cliente/src/ofx/ofx.service.ts:157-164`; `backend/apps/cliente/src/cards/cards.service.ts:427,711`; `backend/apps/cliente/src/cards/cards.controller.ts:148-156`; `backend/apps/cliente/src/accounts/accounts.service.ts:124-125,147-175`; `backend/migrations/005_cliente_transactions_escrita.sql:13`.
- Navbar/health/lib: `frontend/src/components/layout/Navbar.tsx:6,12-28,60-78`; `backend/apps/cliente/src/health/health.controller.ts:5-17`; `frontend/src/lib/supabase.ts:1-21`; `frontend/src/lib/supabase-env.ts:1-63`; `frontend/src/lib/supabase-cookie-storage.ts:1-189`; `package.json:31`.
- Regras/OFX: `frontend/src/modules/accounts/hooks/useOfxLegacyRules.ts:3,12-31`; `frontend/src/modules/accounts/hooks/useOfxLookups.ts:5,26,29-34`; `frontend/src/modules/accounts/hooks/useImportStaging.ts:69-70`; `frontend/src/modules/accounts/pages/ImportOfxPage.tsx:100,201`; `frontend/src/lib/rules/applyRules.ts:1-29`; `backend/libs/shared-contracts/src/v1/index.ts:690-720`; `supabase/migrations/0001_fundacao.sql:95-102,193,231-232`; `supabase/migrations/0003_ingestao.sql:28-29`.
- Topologia: `supabase/config.toml:34`; `.env.example:2-7`; `scripts/migrate-dev.sh:2`; verificação local `ss -ltn` 2026-12-16.
- Dívida: `frontend/docs/debt-files.json:12,21-25,32,56,65,100-160`; `frontend/tests/helpers/scan.ts:56-92`; `scripts/check-internal.mjs:243-287`.
- Specs/mocks: lista da §2.1.

### 13.1 Fontes externas consultadas (deepsearch 2026-12-16)

- Health check como mecanismo de status por código HTTP (D-04, E-1) — https://docs.nestjs.com/reliability/terminus — consulta 2026-12-16 (docs NestJS atuais, página “Health checks”: liveness/readiness em endereço dedicado, `200` quando saudável e `503` quando unhealthy; implicação: o badge pode derivar de `response.ok` do `/health` existente, sem endpoint novo).
- RLS filtra linhas por política e por usuário (D-05, §4.1) — https://www.postgresql.org/docs/current/ddl-rowsecurity.html — consulta 2026-12-16 (PostgreSQL 19.0 Documentation §5.10; implicação: o RLS de `public.rules` não protege uma conexão do Nest fora da mesma política/role, então o filtro por `Principal.sub` precisa ser explícito).
- CHECK constraint é barreira do banco (D-02, B-1) — https://www.postgresql.org/docs/current/ddl-constraints.html — consulta 2026-12-16 (PostgreSQL 19.0 Documentation §5.5.1; implicação: remover `assertNonNegative` do cliente não remove a recusa de saldo negativo, que permanece no CHECK de `backend/migrations/005_cliente_transactions_escrita.sql:13`).

## 14. Limites deste artefato

- Não decide D-02..D-05, não aprova PRD/ADR, não assina nada.
- Não escreve ADR, SPEC, TASKS, código, config, estado ou Jira.
- Não reivindica teste, build, smoke ou gate de código; só o check de PRD foi executado (§1).
- Não afirma isolamento em produção; E2 é staging local e golden permanece BLOQUEADO.

## 15. Handoff

- **Arquivo**: `.spec/prd/frontend-supabase-removal-nest/RESEARCH.md` (este documento; seções 0, 5, 6, 7, 8 são os pareceres).
- **4 pareceres**: D-02 recomenda B-1 (remover recalc do cliente) contra B-2 (endpoint Nest) e B-3 (cálculo puro sobre leituras Nest); D-03 recomenda C-1 (`/auth/me` já no store) contra C-2 (endpoint dedicado) e C-3 (papel efetivo no backend); D-04 recomenda E-1 (health existente) contra E-2 (endpoint novo) e E-3 (remover Navbar órfã), e F-1 (remover cookie-storage) contra F-2 (reter justificado); D-05 recomenda G-1 (`GET /rules` + `cliente.rules` + backfill) contra G-2 (server-side no import), G-3 (proxy do legado, bloqueada) e G-4 (descartar regras, regressão).
- **Divergências/fatos novos**: Navbar órfã (N-01); `types/supabase.ts` residual (N-02); PG do Nest ≠ PG do Supabase local (premissa P-04, INFERÊNCIA); `super_admin` sem semente (P-01); `useOfxLegacyRules.spec.ts` lê o fonte (N-05); `internal-client-real-client.spec.ts` espia o cliente (N-06).
- **Fontes**: locais `arquivo:linha` (medição 2026-12-16) + brain `frontend-supabase-removal-ciclo`/`auth-flows-frontend-cutover` + 3 fontes oficiais em §13.1 (consulta 2026-12-16).
- **Riscos**: §11 (R-01..R-10 do PRD + N-01..N-07).
- **HITL**: §0.5 e §12 (Q-01..Q-05); D-06 BLOQUEADO.
