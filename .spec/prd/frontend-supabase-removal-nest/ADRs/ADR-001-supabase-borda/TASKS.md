<!-- scope: adr/ADR-001 -->
# Execution Backlog — ADR-001: frontend sem autoridade Supabase, regras no Nest e poda da lib

## 1. Traceability Context

- **Layout vigente (por ADR)**: `Source ADR`: `.spec/prd/frontend-supabase-removal-nest/ADRs/ADR-001-supabase-borda/ADR.md` · `Source SPEC`: o `SPEC.md` do mesmo diretório. Não há `PLAN.md` — o ADR já é o plano.
- **Goal**: explodir cada um dos 15 `RF`/`NFR` da SPEC em ticket TDD-ready, com metadados, BDD de sucesso/falha/borda, teste antes da implementação e DoD binário. Cada consumidor de `@/lib/supabase` recebe substituta nomeada e teste red->green antes da deleção; a poda (RF-08) é a última remoção; o backfill (RF-09) é declarado e **bloqueado por HITL**; a topologia PG (RF-10) é confirmada por env, nunca afirmada.
- **Escopo desta revisão (2026-12-16)**: somente este arquivo e `SPEC.md` no diretório do ADR. **Nenhuma task abaixo foi executada**; nenhum checkbox existe neste arquivo; nenhuma dependência, migration, config, estado, branch, commit, PR ou escrita em Jira foi criada.
- **Decisões fixas (D-02..D-05, HITL 2026-12-16)**: recalc/escrita de saldo fora do cliente; guard por `user.role` de `/auth/me` com branch `super_admin`; Navbar por `GET /health` e cookie-storage removido; `GET /rules` com `cliente.rules` e backfill declarado do legado.
- **Rastreio**: PRD §16 aprovado (`PRD.md:318-324`); RF/NFR do PRD em `PRD.md:121-134`; RESEARCH (504 linhas) com inventário §2-§4, pareceres §5-§8, prova §10, riscos §11 e premissas §12; Jira `AF-13` em Development Ready; divergências e inferências na SPEC §13.2.
- **Brain**: notas lidas integralmente neste ciclo: `regras/projetos/atlas-financeiro/frontend-supabase-removal-decisoes`, `regras/projetos/atlas-financeiro/frontend-supabase-removal-ciclo`, `arquitetura/projetos/atlas-financeiro/control-plane-arquitetura-java-ready`; handoff `sessoes/atlas-financeiro/2026-12-16-frontend-supabase-removal-research`. Nenhum achado do brain é fonte de estado de arquivo — os fatos vêm de `arquivo:linha` na `SPEC.md` §13.1.

## 2. Sprint Summary

| Phase | Task ID | Type | Priority | Risk | Complexity | Status |
|---|---|---|---|---|---|---|
| P0 — guard | RF-01 | API | P0 | High | 3 | Todo |
| P0 — status | RF-02 | API | P0 | Medium | 2 | Todo |
| P0 — saldo | RF-03 | API | P0 | High | 3 | Todo |
| P0 — contrato | RF-04 | API | P0 | High | 2 | Todo |
| P0 — módulo rules | RF-05 | API | P0 | High | 5 | Todo (depende de RF-04, RF-06) |
| P0 — DDL rules | RF-06 | Infra | P0 | High | 3 | Todo (depende de RF-04) |
| P0 — hook OFX | RF-07 | API | P0 | High | 3 | Todo (depende de RF-02, RF-05) |
| P0 — poda | RF-08 | API | P0 | High | 4 | Todo (depende de RF-01..RF-03, RF-07) |
| P0 — backfill | RF-09 | Infra | P0 | High | 4 | **Blocked (Q-02/HITL)** |
| P0 — topologia | RF-10 | Infra | P0 | Medium | 1 | Todo (depende de RF-06) |
| P1 — smoke | RF-11 | Test | P0 | High | 4 | Todo (D-06 sem baseline) |
| P1 — fronteira | NFR-01 | Test | P0 | Medium | 2 | Todo |
| P1 — segurança | NFR-02 | Test | P0 | High | 3 | Todo |
| P1 — E2/golden | NFR-03 | Test | P0 | Medium | 2 | Todo (E2 aberto; D-06 BLOQUEADO) |
| P2 — gates | NFR-04 | Test | P0 | Medium | 3 | Todo |

> 15 IDs na tabela ↔ 15 seções `### <ID> — <título>` na §4 ↔ 15 requisitos em `SPEC.md` §8.1/§8.2 (`RF-01..RF-11`, `NFR-01..NFR-04`). Sem órfãos e sem ID inventado. 1:1 com `SPEC.md` §8.4.

## 3. Dependency Graph

```mermaid
graph TD
    RF-01 --> RF-11
    RF-01 --> NFR-04
    RF-02 --> RF-07
    RF-02 --> RF-11
    RF-03 --> RF-11
    RF-04 --> RF-06
    RF-06 --> RF-05
    RF-06 --> RF-10
    RF-06 --> RF-09
    RF-05 --> RF-07
    RF-05 --> RF-09
    RF-05 --> NFR-01
    RF-07 --> RF-08
    RF-07 --> RF-11
    RF-07 --> NFR-02
    RF-08 --> RF-11
    RF-08 --> NFR-02
    RF-10 --> RF-09
    RF-11 --> NFR-03
    RF-11 --> NFR-04
    NFR-01 --> NFR-04
    NFR-02 --> NFR-04
    NFR-03 --> NFR-04
```

Todos os 15 IDs aparecem no grafo; 0 ciclo e 0 órfão. As raízes executáveis são RF-01, RF-02, RF-03 e RF-04. RF-08 é a última remoção e depende de todas as substitutas. RF-09 é folha bloqueada: só executa após Q-02 e RF-10. **D-06** mantém golden formal BLOQUEADO (RF-11/NFR-03), **E2** é pré-condição de qualquer frase de isolamento (NFR-03/NFR-04) — nenhuma é pré-condição de escrita de teste.

---

## 4. Task Backlog

### RF-01 — Guard de rotas sem Supabase, papel de /auth/me e branch super_admin

- **Source SPEC**: `SPEC.md` §8.1 RF-01 · §3 · §5.4 · §7.1/§7.2
- **Constraint Ref**: `ADR.md` §4 linha 3, §8; PRD RF-01/M4 (`PRD.md:123,90`); RESEARCH §3.1, §6 C-1; `guards.tsx:10,30-95,174-183`; `auth-store.ts:14,56-64`; `meEnvelope` (`v1/index.ts:334-343`)
- **Depends on**: —
- **Dependency Type**: Hard
- **Layer**: `frontend/src/routes/guards.tsx` + specs `frontend/src/routes/guards.test.tsx`, `frontend/src/routes/guards-super-admin-redirect.spec.tsx` + comentário `frontend/src/store/auth-store.ts:14`
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: `guards.tsx` sem import de `@/lib/supabase`, sem `canQueryProfileRole`/`loadProfileRole`/`ResolvedRole`/estado `fetched`; decisão síncrona por `user.role`; branch `super_admin -> /internal` preservado; specs com 3 papéis e troca A/B/C
- **Framework Detail**: `useGuardRole` reduz a `role = user?.role ?? null` e `pending = false`; o skeleton de papel deixa de existir como espera assíncrona (o skeleton de init/loading permanece); papel ausente renderiza o tenant e nunca navega a `/internal`; `/internal` continua com `operator-gate` próprio; nenhuma semente ou migração de `super_admin`; nenhum `setState` de papel vindo de conta anterior

#### Contexto e impacto de domínio
- **Description**: o guard hoje consulta `profiles.role` pelo cliente Supabase só quando o papel do store falta (`guards.tsx:74-95`). A sessão Nest já carrega `role` obrigatório de `/auth/me` (`auth-store.ts:56-64`; `v1/index.ts:334-343`). Remover o fallback zera a dependência e elimina a janela assíncrona de papel, mantendo o redirect de `super_admin` e a proteção de `/internal` onde ela realmente mora.
- **Domain Impact**: é a dependência mais sensível a segurança; papel errado por um frame ou conta anterior reaproveitada abre UX indevida e pode prender `super_admin` no tenant.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §4 linha 3 e §8; SPEC §3/§5.4; RESEARCH §6 C-1.
- **Failure Mode**: janela sem guarda; papel da conta anterior; `super_admin` no tenant; usuário comum em `/internal`; skeleton infinito por papel ausente; mock Supabase mantido.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** sessão Nest com papel `super_admin`, **Quando** a rota privada renderiza, **Então** redireciona a `/internal`; **Dado** papel `user` ou `admin`, **Então** renderiza o tenant.
- **Cenário 2 (Falha)**: **Dado** duas contas sucessivas A (`super_admin`) e B (`user`) na mesma aba, **Quando** B assume, **Então** o papel de A nunca é reaproveitado e B renderiza o tenant sem frame com papel antigo.
- **Cenário 3 (Borda)**: **Dado** `user.role` ausente, **Quando** renderiza, **Então** mostra o tenant (sem skeleton infinito) e nunca navega a `/internal`; 0 chamada a `@/lib/supabase`.

#### 🛠️ Implementação (TDD — teste primeiro)
1. `guards.test.tsx` e `guards-super-admin-redirect.spec.tsx`: TDD FIRST — remover o mock de `@/lib/supabase` e escrever os casos super_admin, user, admin, ausente, troca A->B->C e 0 consulta; rodar e observar falha no comportamento atual (o mock some e a consulta real aparece).
2. `guards.tsx`: apagar `canQueryProfileRole`, `loadProfileRole`, `ResolvedRole`, o estado `fetched` e o efeito; `role` só do store; `pending` sempre falso; manter o branch de redirect e os skeletons de init/loading.
3. `auth-store.ts:14`: corrigir o comentário de `public.profiles` para a fonte `/auth/me` (`cliente.credenciais.role`); nenhuma mudança de contrato.

#### 🏁 DoD (binário)
1. **PASS se** as specs cobrem super_admin, user/admin, ausente e troca A/B/C, todas verdes; **FAIL se** qualquer papel sem caso ou teste verde sem asserção de redirect.
2. **PASS se** `grep -n "@/lib/supabase" frontend/src/routes/guards.tsx` é vazio e não resta estado de papel assíncrono; **FAIL se** qualquer consulta ou mock remanescente.
3. **PASS se** papel ausente renderiza tenant e 0 navegação a `/internal`; **FAIL se** `/internal` aberto ou skeleton infinito.

---

### RF-02 — Navbar por GET /health público, sem tenants e sem Supabase

- **Source SPEC**: `SPEC.md` §8.1 RF-02 · §3 · §5.4
- **Constraint Ref**: `ADR.md` §4 linhas 4–5, §8; PRD RF-02/M5 (`PRD.md:124,91`); RESEARCH §3.2, §4.4, §7 E-1; `Navbar.tsx:6,12-28,60-78`; `health.controller.ts:5-17`; `session.ts:33-35`
- **Depends on**: —
- **Dependency Type**: Hard
- **Layer**: `frontend/src/components/layout/Navbar.tsx`; `frontend/src/session/session.ts` (export da base); spec nova `frontend/src/components/layout/__tests__/navbar.spec.tsx`
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: Medium
- **Parallelizable**: Yes (não toca saldo nem guard)
- **Artifact**: Navbar sem `@/lib/supabase`, sem `tenants`, com `fetch` de `/health` e os 3 estados; `API_BASE` exportado de `session.ts` e reusado; spec unitária com 200/503/rejeição
- **Framework Detail**: `export const API_BASE` em `session.ts` (1 linha, sem mudar a URL); `useEffect` chama `fetch(API_BASE + '/health')`; `response.ok` => `connected`; 503/erro HTTP => `offline`; exceção => `offline`; estado inicial `checking`; manter badge, `aria-label` e variantes visuais; o componente continua órfão, então a prova é unitária

#### Contexto e impacto de domínio
- **Description**: a Navbar consulta `tenants` via Supabase só para pintar o status e trata qualquer resposta como conectada (`Navbar.tsx:16-19`). O health público já sonda o banco e distingue 200 de 503 (`health.controller.ts:5-17`). Trocar a fonte remove o cliente e passa a refletir o backend real, sem endpoint novo.
- **Domain Impact**: é indicador de UX, não autoridade; o risco é badge sempre verde e um endpoint protegido por engano.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §4 linhas 4–5; SPEC §5.4; RESEARCH §7 E-1.
- **Failure Mode**: manter `tenants`; tratar erro HTTP como conectado; exigir token para um badge público; duplicar a base de API; criar endpoint novo; afirmar smoke de tela sem site de render.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** health 200, **Quando** a Navbar monta, **Então** o badge fica `connected`; **Dado** 503, **Então** `offline`; **Dado** rejeição de rede, **Então** `offline`.
- **Cenário 2 (Falha)**: **Dado** backend down, **Quando** a Navbar monta, **Então** nunca mostra `connected`; **Dado** grep no arquivo, **Então** 0 ocorrência de `tenants` e `@/lib/supabase`.
- **Cenário 3 (Borda)**: **Dado** que Navbar e Footer não têm import/render no app, **Quando** o smoke é planejado, **Então** a task registra N-01 e prova só unitariamente, sem inventar tela.

#### 🛠️ Implementação (TDD — teste primeiro)
1. `navbar.spec.tsx`: TDD FIRST — stub de `fetch` para 200, 503 e rejeição, asserção dos 3 estados e de 0 chamada a `tenants`; rodar e observar falha contra o código atual.
2. `session.ts`: exportar `API_BASE` como const (sem alterar valor nem comportamento); ajustar imports existentes se necessário.
3. `Navbar.tsx`: remover o import Supabase e o efeito de `tenants`; implementar o fetch de health com `response.ok`; preservar badge/aria; nenhuma string literal nova sem chave i18n (se o texto “Supabase” mudar, registrar a chave como pendência de UX em vez de inventar literal).

#### 🏁 DoD (binário)
1. **PASS se** 200/503/rejeição estão mapeados em teste verde; **FAIL se** qualquer estado sem asserção.
2. **PASS se** grep de `tenants` e `@/lib/supabase` em `Navbar.tsx` é vazio e `API_BASE` tem um único dono exportado; **FAIL se** duplicação ou cliente.
3. **PASS se** N-01 está registrado e nenhuma prova de tela é afirmada; **FAIL se** smoke da Navbar inventado.

---

### RF-03 — Remover recalc e escrita de saldo do cliente, reescrevendo os specs

- **Source SPEC**: `SPEC.md` §8.1 RF-03 · §5.4 · §7.1
- **Constraint Ref**: `ADR.md` §4 linhas 1–2, §8; PRD RF-03/M6 (`PRD.md:125,92`); RESEARCH §3.3, §4.3, §5 B-1; `accounts.service.ts:1,139-149,185-257`; `model/account.ts:37-89`; `TransferModal.tsx:25`; `transactions.service.ts:131-196,490-492,548-557`
- **Depends on**: —
- **Dependency Type**: Hard
- **Layer**: `frontend/src/modules/accounts/service/accounts.service.ts`; `frontend/src/modules/accounts/model/account.ts`; specs de contas/OFX/transferência que mockam o recalc; backend IT de saldo
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: Yes (arquivo distinto do guard/regras)
- **Artifact**: funções e tipos de recalc removidos; `AccountRow` e `todayLocalISO` preservados; specs reescritos; IT de saldo verde
- **Framework Detail**: apagar `computeAccountBalance`, `writeAccountBalance`, `recalcAccount`, `assertNonNegative`, `AccountNegativeBalanceError`, `TxRow`, `toDeltaRow` e os helpers `recalcAccountBalance`/`deltasForAccount`/`TxDeltaRow`; remover imports de `@/lib/supabase` e de `../model/account` quando órfãos; manter `itemToRow`, `AccountRow` e `todayLocalISO`; specs passam a afirmar que o PATCH não contém saldo e que a linha exibida usa `currentBalanceCents` do envelope; mocks de `recalcAccount` nos 7 specs são removidos sem enfraquecer o que provam

#### Contexto e impacto de domínio
- **Description**: o browser hoje tem uma segunda autoridade de escrita de `current_balance_cents` (`accounts.service.ts:240-257`), sem consumidor de produção, enquanto o servidor já recalcula dentro da transação de toda escrita (`transactions.service.ts:490-492,548-557`; `ofx.service.ts:157-164`) e recusa negativo (`:190`; `005:13`). Removê-la fecha a dupla autoridade e a dependência.
- **Domain Impact**: dinheiro; duas escritas concorrentes corrompem saldo. O risco é remover cedo e deixar algum consumidor sem substituta.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §4 linhas 1–2; SPEC §5.4; RESEARCH §5 B-1.
- **Failure Mode**: manter segundo escritor; remover asserção para passar; quebrar `todayLocalISO`; tocar `AccountRow`/tipos legados; criar endpoint de recalc.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** update de conta, **Quando** o PATCH sai, **Então** o corpo é só metadados e a linha retornada usa `currentBalanceCents` da resposta; **Dado** create/update/transfer/OFX no backend, **Então** saldo da tela igual ao do servidor.
- **Cenário 2 (Falha)**: **Dado** saldo projetado negativo, **Quando** uma escrita ocorre, **Então** o servidor responde 409 e nada é persistido; **Dado** grep no frontend, **Então** 0 `recalcAccount`/`computeAccountBalance`/`writeAccountBalance`.
- **Cenário 3 (Borda)**: **Dado** `TransferModal` usando `todayLocalISO`, **Quando** os helpers de saldo são removidos, **Então** o import continua válido e a transferência não quebra.

#### 🛠️ Implementação (TDD — teste primeiro)
1. `accounts-recalc-guard.spec.ts`: TDD FIRST — remover `vi.mock('@/lib/supabase')`, manter/expandir a asserção de PATCH sem saldo e linha da resposta; rodar e observar falha após a remoção do mock.
2. Ajustar os 7 specs que mockam `recalcAccount`/`computeAccountBalance` (`import-ofx-page*.spec.tsx`, `bank-accounts-screen.spec.tsx`, `transactions-recalc.spec.ts`, `transfer-rollback.spec.ts`) para o comportamento novo, sem perder cenário.
3. `accounts.service.ts` e `model/account.ts`: apagar as funções/tipos listados, limpar imports; manter `AccountRow`/`itemToRow`/`todayLocalISO`.
4. Rodar o IT de saldo do backend (create, update, transfer, OFX) e registrar a saída.

#### 🏁 DoD (binário)
1. **PASS se** grep das 3 funções no frontend é vazio e `AccountRow`/`todayLocalISO` continuam exportados; **FAIL se** qualquer função viva ou import quebrado.
2. **PASS se** a spec prova PATCH sem saldo e linha da resposta, e os 7 specs foram ajustados sem remover cenário; **FAIL se** asserção enfraquecida.
3. **PASS se** o IT de saldo pós-escrita está verde com 1 autoridade; **FAIL se** saldo divergente ou segundo escritor.

---

### RF-04 — Contrato v1 aditivo de regras: ruleItem e ruleListEnvelope

- **Source SPEC**: `SPEC.md` §8.1 RF-04 · §5.3 · §7.1
- **Constraint Ref**: `ADR.md` §4 linha 6, §8; PRD RF-06/NFR-01 (`PRD.md:128,130`); RESEARCH §8; `v1/index.ts:9-24,84-97`; `frontend/src/contract/v1.ts:1-60`
- **Depends on**: —
- **Dependency Type**: Hard
- **Layer**: `backend/libs/shared-contracts/src/v1/index.ts` (append); `frontend/src/contract/v1.ts` (reexport); teste `backend/libs/shared-contracts/src/v1/__tests__/rules-contract.spec.ts`
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: Yes (contrato isolado)
- **Artifact**: `ruleItem` e `ruleListEnvelope` aditivos `strictObject`; tipos inferidos; reexport no frontend; spec de contrato
- **Framework Detail**: `ruleItem = z.strictObject({ keyword: z.string().trim().min(1).max(120), targetCategoryId: z.uuid(), priority: z.number().int() })`; `ruleListEnvelope = z.strictObject({ version: z.literal('v1'), data: z.array(ruleItem) })`; nenhum schema existente editado, em especial `health*`, `me*`, `category*`, `ofx*`; campo de dono/extra rejeitado pelo `strictObject` com path do campo

#### Contexto e impacto de domínio
- **Description**: o contrato é a ACL TS-Java e a borda do hook. Acrescentar as duas formas ao fim do arquivo congela a resposta de `GET /rules` antes de qualquer implementação e permite validar o payload no frontend e no backend com o mesmo schema.
- **Domain Impact**: schema frouxo aceitaria dono ou campo extra e abriria a porta para o cliente ditar o dono.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §4 linha 6; SPEC §5.3; acréscimo aditivo.
- **Failure Mode**: editar schema existente; aceitar `userId`/`sub`/`owner`; usar `z.object` frouxo; duplicar a definição no frontend em vez de reexportar.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** payload `version: 'v1'` e `data` com `keyword`, `targetCategoryId` uuid e `priority` inteiro, **Quando** valida, **Então** aceita.
- **Cenário 2 (Falha)**: **Dado** campo `userId`, `sub`, `owner` ou extra, **Quando** `safeParse` roda, **Então** rejeita com path nomeando o campo.
- **Cenário 3 (Borda)**: **Dado** keyword vazia, só espaços, 121 caracteres, uuid inválido ou priority float, **Quando** valida, **Então** rejeita cada caso; **Dado** o diff do v1, **Então** só adições.

#### 🛠️ Implementação (TDD — teste primeiro)
1. `rules-contract.spec.ts`: TDD FIRST — parse válido, proibidos nomeados, limites de keyword/uuid/priority e snapshot dos schemas existentes; rodar e observar falha (schemas ainda não existem).
2. `v1/index.ts`: acrescentar `ruleItem`/`ruleListEnvelope` ao fim, exportar tipos inferidos, sem tocar linhas existentes.
3. `frontend/src/contract/v1.ts`: reexportar os dois nomes no bloco existente; nenhum import de app/service/provider.

#### 🏁 DoD (binário)
1. **PASS se** sucesso e todos os proibidos/limites estão cobertos e verdes; **FAIL se** qualquer campo extra aceito.
2. **PASS se** `git diff -- backend/libs/shared-contracts/src/v1/index.ts` contém só adições; **FAIL se** linha existente modificada/removida.
3. **PASS se** o frontend importa o schema reexportado (0 cópia paralela); **FAIL se** definição duplicada.

---

### RF-05 — Módulo rules: GET /rules por dono, ordem determinística e fronteira

- **Source SPEC**: `SPEC.md` §8.1 RF-05 · §3 · §5.2/§5.3 · §7.1
- **Constraint Ref**: `ADR.md` §4 linha 6, §8, §13; PRD RF-04/RF-06/M7/M8 (`PRD.md:126,128,93,94`); RESEARCH §3.4, §4.1, §8 G-1; molde `categories.controller.ts:33-45`, `categories.service.ts:72-90,198-213`, `categories.module.ts:9-28`; `accounts.service.ts:302-311`
- **Depends on**: RF-04, RF-06
- **Dependency Type**: Hard
- **Layer**: `backend/apps/cliente/src/rules/{domain,application,adapters/http,adapters/pg,public}` + `rules.module.ts` + `app.module.ts`; IT `backend/apps/cliente/test/rules.spec.ts`, `rules-boundary.spec.ts`
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: `RulesModule`; facade em `public/`; controller `GET /rules` sob `AuthGuard`; port de leitura; adapter PG com filtro de dono e ordem; filtro de erro fixo; specs de 2 donos e fronteira
- **Framework Detail**: `domain/`: tipo `RuleItem` e `RulesReadPort` puros, sem Nest/Drizzle/pg/SQL/Supabase; `application/`: caso de uso `listRules(ownerSub)` chamando o port; `adapters/pg/`: Drizzle com `db.transaction`, `set_config('app.cliente_sub', userId, true)`, `eq(rules.userId, userId)`, `orderBy(asc(priority), asc(keyword), asc(id))`; `adapters/http/`: `@Controller('rules') @UseGuards(AuthGuard)`, `@Get()` devolve `{ version: 'v1', data }`, sem corpo/query; `public/`: facade exportada; módulo registra `DrizzleModule.forRootAsync` com `CLIENTE_DB` como `categories.module.ts:14-24`; `app.module.ts` importa `RulesModule`; `sub` não-UUID => `NotFoundException('rules-not-found')` fixo

#### Contexto e impacto de domínio
- **Description**: criar a borda de leitura que substitui `public.rules` no browser. O dono vem do guard, a query filtra explicitamente o dono (defesa em profundidade além da policy), e a ordem é a mesma do contrato para o staging aplicar prioridade estável. É um CRUD simples de leitura seguindo a arquitetura modular do destino, com domínio puro.
- **Domain Impact**: vazamento entre donos é incidente de dados; ordem instável muda a categoria aplicada no OFX.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §4 linha 6 e §13; SPEC §5.2/§5.3; NFR-01.
- **Failure Mode**: SQL/regra/cliente concreto no domínio; dono do payload; query sem `user_id`; ordem só no frontend; erro com id/PII; `@Global()`; rota exigindo `admin` sem motivo.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** dono A com 3 regras e B com 2, **Quando** A chama `GET /rules`, **Então** 200 envelope v1 só com as 3 de A na ordem `priority, keyword, id`.
- **Cenário 2 (Falha)**: **Dado** request sem Bearer, **Quando** chama, **Então** 401 sem leitura; **Dado** `sub` não-UUID no token de teste, **Então** 404 `rules-not-found` fixo sem eco.
- **Cenário C (Borda)**: **Dado** duas regras com a mesma prioridade, **Quando** lista, **Então** keyword e id desempatam de forma estável; **Dado** query/body com `userId`/`sub`/extra, **Então** 400 nomeando o campo.

#### 🛠️ Implementação (TDD — teste primeiro)
1. `rules.spec.ts` e `rules-boundary.spec.ts`: TDD FIRST — A/B, ordem com empate, 401, 404 fixo, 400 de campo extra, exports só de `public/`, greps de import proibido no `domain/`; rodar e observar falha.
2. `domain/` + `application/`: tipos, port e caso de uso puros.
3. `adapters/pg/`: repositório Drizzle com `set_config`, filtro de dono e ordenação.
4. `adapters/http/` + `public/` + `rules.module.ts`: controller fino, facade, registro; `app.module.ts` importa o módulo.
5. `rules-error.filter.ts`: 404 fixo e 400 de validação sem PII.

#### 🏁 DoD (binário)
1. **PASS se** A/B estão isolados e a ordem é determinística em teste PG real; **FAIL se** qualquer regra cruzada ou ordem instável.
2. **PASS se** 401/404/400 são nomeados, sem eco, e 0 query sem filtro de dono; **FAIL se** PII ou leitura indevida.
3. **PASS se** `domain/` tem 0 import proibido e só `public/` é exportado; **FAIL se** vazamento de framework/adapter.

---

### RF-06 — DDL aditiva 017_cliente_rules.sql, schema Drizzle e guard de teste

- **Source SPEC**: `SPEC.md` §8.1 RF-06 · §5.2 · §7.1
- **Constraint Ref**: `ADR.md` §4 linha 6, §13; PRD RF-04; RESEARCH §8; `005:9-24`; `009:8-31`; `budgets-migration.spec.ts`; `test/support/migrate.ts:37-64,216-271`
- **Depends on**: RF-04
- **Dependency Type**: Hard
- **Layer**: `backend/migrations/017_cliente_rules.sql`; `backend/apps/cliente/src/rules/adapters/pg/rules.schema.ts`; `backend/apps/cliente/test/support/migrate.ts`; IT `backend/apps/cliente/test/rules-migration.spec.ts`
- **Task Type**: Infra
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: Yes (migration isolada)
- **Artifact**: migration `017` idempotente; schema Drizzle espelhando; `applyRulesMigration` registrado; IT de colunas/índice/policy/ACL/sem FK cross-schema
- **Framework Detail**: DDL congelada:
  `CREATE TABLE IF NOT EXISTS cliente.rules (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, keyword text NOT NULL CHECK (char_length(btrim(keyword)) BETWEEN 1 AND 120), target_category_id uuid NOT NULL, priority integer NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now());`
  `CREATE INDEX IF NOT EXISTS ix_rules_user_priority_keyword ON cliente.rules (user_id, priority, keyword);`
  `ALTER TABLE cliente.rules ENABLE ROW LEVEL SECURITY; ALTER TABLE cliente.rules FORCE ROW LEVEL SECURITY;`
  `DROP POLICY IF EXISTS rules_own ON cliente.rules; CREATE POLICY rules_own ON cliente.rules FOR SELECT TO cliente_app_role USING (user_id = NULLIF(current_setting('app.cliente_sub', true), '')::uuid);`
  `GRANT SELECT ON cliente.rules TO cliente_app_role;`
  Sem FK cross-schema; FK intra-schema só após Q-02; 0 `INSERT`/seed; 0 função nova

#### Contexto e impacto de domínio
- **Description**: a tabela é o destino da leitura e do backfill futuro. A DDL precisa ser aditiva, idempotente, com RLS forçada e grant mínimo, sem criar dependência do schema legado. O número `017` está livre: `backend/migrations/` vai de `001` a `016`.
- **Domain Impact**: grant amplo ou policy frouxa expõe regras entre donos; FK cross-schema acoplaria a nova borda ao Supabase legado.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §4 linha 6 e §13; SPEC §5.2.
- **Failure Mode**: FK para `public.*`; grant de escrita ao runtime; policy sem `FORCE`; seed/backfill na migration; editar `001..016`; esquecer o guard de teste.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** banco migrado, **Quando** a `017` aplica 2×, **Então** a segunda é no-op e colunas/índice/policy/ACL conferem.
- **Cenário 2 (Falha)**: **Dado** diff de `001..016` ou de `supabase/migrations/**`, **Quando** o teste lê, **Então** está vazio; **Dado** FK para `public.*`, **Então** o teste falha.
- **Cenário 3 (Borda)**: **Dado** o schema Drizzle, **Quando** comparado à DDL aplicada, **Então** nomes e tipos batem sem gerar DDL própria.

#### 🛠️ Implementação (TDD — teste primeiro)
1. `rules-migration.spec.ts`: TDD FIRST — colunas, `CHECK`, índice, RLS/`FORCE`, policy, grants, 0 FK cross-schema, 0 dado, idempotência e diff congelado; rodar e observar falha.
2. `017_cliente_rules.sql`: DDL acima, aditiva e idempotente, sem tocar migrations existentes.
3. `rules.schema.ts`: espelho Drizzle (sem gerar DDL).
4. `test/support/migrate.ts`: constante do nome, `applyRulesMigration` e inclusão no caminho da suíte.

#### 🏁 DoD (binário)
1. **PASS se** aplicar 2× é idempotente e colunas/índice/policy/ACL conferem; **FAIL se** divergência ou erro na 2ª.
2. **PASS se** 0 FK cross-schema, 0 dado, 0 grant de escrita ao runtime e diff de `001..016`/`supabase` vazio; **FAIL se** qualquer item.
3. **PASS se** o guard aplica a `017` pela suíte e o schema Drizzle espelha sem DDL própria; **FAIL se** migration fora do guard ou schema divergente.

---

### RF-07 — Hook de OFX via GET /rules e staging com as mesmas regras

- **Source SPEC**: `SPEC.md` §8.1 RF-07 · §5.3 · §7.1
- **Constraint Ref**: `ADR.md` §4 linha 6; PRD RF-04/M7; RESEARCH §3.4, §8; `useOfxLegacyRules.ts:1-32`; `useOfxLookups.ts:1-46`; `useImportStaging.ts:69-70`; `applyRules.ts:1-29`; N-05
- **Depends on**: RF-02 (base de API), RF-05
- **Dependency Type**: Hard
- **Layer**: `frontend/src/modules/accounts/hooks/useOfxLegacyRules.ts`; `frontend/src/modules/accounts/hooks/useOfxLookups.ts` (semântica); specs `frontend/src/modules/accounts/hooks/__tests__/useOfxLegacyRules.spec.ts`, `useOfxLookups.spec.ts`, `useImportStaging.spec.ts`
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: hook sem Supabase chamando `GET /rules` com `fetchWithAuth` e `ruleListEnvelope`; `toLegacyRules` mapeando `targetCategoryId`; fallback vazio; staging com o mesmo efeito; spec N-05 reescrito
- **Framework Detail**: `loadLegacyRules` monta `fetchWithAuth(API_BASE + '/rules')`, valida `ruleListEnvelope.parse(await response.json())` quando ok, devolve `[]` em erro HTTP/rede; `toLegacyRules(rows: RuleItem[])` mapeia `targetCategoryId -> category_id`; manter nomes históricos para minimizar diff e trocar o comentário “LEGADO Supabase” pela fonte Nest; `useOfxLookups` continua com `Promise.all([listCategories(), loadLegacyRules()])` e fallback; nenhuma regra de outro dono (o servidor filtra)

#### Contexto e impacto de domínio
- **Description**: o staging pré-categoriza com regras vindas de `public.rules` via cliente (`useOfxLegacyRules.ts:25-31`) e aplica no browser (`useImportStaging.ts:69-70`). Trocar só a origem mantém a fórmula de matching (`applyRules`) e o efeito visível, agora com dono no servidor.
- **Domain Impact**: se o mapeamento mudar, o OFX importa sem categoria ou com categoria errada; se o hook engolir erro de dono, o staging mostra regra alheia.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §4 linha 6; SPEC §5.3; RESEARCH §8.
- **Failure Mode**: manter Supabase; inventar regra no erro; aplicar regra de outro dono; sobrescrever categoria manual; mudar `applyRules`.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** `GET /rules` com 2 itens v1, **Quando** o hook carrega, **Então** devolve `RuleLike` mapeado e o staging preenche categorias vazias.
- **Cenário 2 (Falha)**: **Dado** 401/erro de rede ou payload inválido, **Quando** o hook carrega, **Então** devolve `[]` e a página não quebra; **Dado** regra de outro dono, **Então** nunca aparece (contrato do servidor).
- **Cenário 3 (Borda)**: **Dado** categoria manual já escolhida, **Quando** as regras aplicam, **Então** não sobrescreve; **Dado** o spec N-05, **Então** ele não lê mais o fonte exigindo `supabase.from('rules')`.

#### 🛠️ Implementação (TDD — teste primeiro)
1. `useOfxLegacyRules.spec.ts`: TDD FIRST — reescrever o teste que lê o fonte para stub de `fetch` e asserção de URL/método/envelope/mapeamento/fallback; rodar e observar falha.
2. `useOfxLegacyRules.ts`: remover Supabase, chamar o v1 via `fetchWithAuth`; manter `toLegacyRules` e os nomes históricos com comentário atualizado.
3. `useOfxLookups.spec.ts`/`useImportStaging.spec.ts`: conferir que o mock de `loadLegacyRules` continua válido e que o staging aplica as mesmas regras sem sobrescrever categoria manual.

#### 🏁 DoD (binário)
1. **PASS se** grep de `@/lib/supabase` no hook é vazio e o teste HTTP cobre sucesso/erro; **FAIL se** cliente ou teste de fonte remanescente.
2. **PASS se** o mapeamento `targetCategoryId -> category_id` é provado e o staging mantém o efeito; **FAIL se** categoria divergente ou manual sobrescrita.
3. **PASS se** erro produz `[]` honesto e a página não quebra; **FAIL se** regra inventada ou exceção crua.

---

### RF-08 — Poda de lib, cookie-storage, dependência e mocks órfãos

- **Source SPEC**: `SPEC.md` §8.1 RF-08 · §7.1
- **Constraint Ref**: `ADR.md` §4 linha 5, §8; PRD RF-05/RF-07 (`PRD.md:127,129`); RESEARCH §2.1-§2.4, §3.5, §7 F-1; N-02, N-05, N-06, N-07
- **Depends on**: RF-01, RF-02, RF-03, RF-07
- **Dependency Type**: Hard
- **Layer**: `frontend/src/lib/supabase.ts`, `supabase-env.ts`, `supabase-cookie-storage.ts`; `package.json`; 19 specs com `vi.mock`; `frontend/src/internal/data/internal-client-real-client.spec.ts`; `frontend/docs/debt-files.json` e `frontend/tests/helpers/scan.ts` (se Q-07 autorizar)
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: 0 specifier, 0 `lib/supabase*.ts`, dependência fora se 0 importadores, 19 mocks e o import direto reescritos, `types/supabase.ts` declarado sobrevivente
- **Framework Detail**: ordem: remover os 19 `vi.mock` e reescrever `internal-client-real-client.spec.ts` para stub de `fetch` provando o caminho HTTP sem importar Supabase; remover `supabase-cookie-storage.ts` (0 importadores); remover `supabase.ts`/`supabase-env.ts`; remover `@supabase/supabase-js` de `package.json` só após grep 0; atualizar manifesto/espelho **somente** com Q-07 decidido, senão registrar as entradas obsoletas como pendência; não tocar em `types/supabase.ts` nem nos seus 5 importadores

#### Contexto e impacto de domínio
- **Description**: depois de todas as substitutas, a lib fica sem importador de produção, mas 19 mocks e 2 specs ainda a referenciam; apagar sem ajustar quebra a resolução de módulos. A poda é a métrica final (M1..M3), não o primeiro passo.
- **Domain Impact**: um mock órfão derruba a suíte inteira; uma dependência removida com importador quebra build; tipos legados sobreviventes não podem ser fingidos como removidos.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §4 linha 5; SPEC §7.1; RESEARCH §2.
- **Failure Mode**: apagar lib antes dos specs; remover dependência com importador; tocar `types/supabase.ts`; manter manifesto mentiroso sem registrar; reutilizar o cliente em teste.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** o repositório após as substitutas, **Quando** o grep e o glob rodam, **Então** 0 ocorrência e 0 arquivo; **Dado** typecheck/build/suíte, **Então** verdes.
- **Cenário 2 (Falha)**: **Dado** um `vi.mock` órfão, **Quando** a suíte roda, **Então** a task falha nomeando o spec e nenhum mock é mantido “para não quebrar”.
- **Cenário 3 (Borda)**: **Dado** `types/supabase.ts` com 5 importadores, **Quando** a task fecha, **Então** ele permanece e Q-03 registra a fatia própria; **Dado** o spec que espiava o cliente, **Então** prova o HTTP sem o legado.

#### 🛠️ Implementação (TDD — teste primeiro)
1. Escrever primeiro as asserções de poda: grep do specifier, glob da lib, `package.json` e suíte; rodar e observar falha.
2. Reescrever `internal-client-real-client.spec.ts` sem importar `@/lib/supabase` (stub de `fetch` para leitura/escrita v1) e remover os 19 `vi.mock` um a um, rodando a suíte a cada grupo.
3. Remover cookie-storage, depois `supabase.ts`/`supabase-env.ts`; remover a dependência; conferir importadores.
4. Registrar `types/supabase.ts` como sobrevivente (5 importadores) e o estado do manifesto (Q-07).

#### 🏁 DoD (binário)
1. **PASS se** grep/glob/package e suíte estão no estado final (0/0/fora/verde); **FAIL se** qualquer remanescente ou suíte quebrada.
2. **PASS se** os 19 mocks e o import direto foram reescritos sem enfraquecer os cenários; **FAIL se** mock mantido ou spec deletado sem substituta.
3. **PASS se** `types/supabase.ts` e seus 5 importadores permanecem com registro de fatia própria; **FAIL se** tocados ou declarados removidos.

---

### RF-09 — Backfill declarado public.rules -> cliente.rules (bloqueado por HITL)

- **Source SPEC**: `SPEC.md` §8.1 RF-09 · §5.2 · §7.1
- **Constraint Ref**: `ADR.md` §4 linha 7, §8, §11 Q-02; PRD §14 D-05 (`PRD.md:272`); RESEARCH §4.1, §8, §12 P-03; `0001_fundacao.sql:95-102,193,231-232`
- **Depends on**: RF-05, RF-06, RF-10
- **Dependency Type**: Hard
- **Layer**: operação de ops/script de migração fora do runtime; registro de autorização e relatório de paridade em staging
- **Task Type**: Infra
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: registro de bloqueio com dono e estratégia, ou relatório de paridade quando autorizado; 0 linha copiada sem autorização
- **Framework Detail**: estratégia congelada no ADR: spike timeboxed contando regras por dono e categorias alvo existentes no Nest; export somente leitura do legado; normalização e carga idempotente a especificar na operação; relatório por dono (contagem legada = migrada, órfãs listadas); sem escrita dupla contínua; sem FK cross-schema; legado intocado. Donos: humano + ops autorizam; engineer executa; qa confere; security revisa PII. **Bloqueio**: Q-02 sem autorização e sem FK/destino de órfãs decididos; sem spike, sem número de linhas, sem DSN.

#### Contexto e impacto de domínio
- **Description**: as regras dos usuários vivem no PG do Supabase legado; sem cópia, o staging perde a pré-categorização. O backfill é migração de dados, não código de runtime: exige autorização, contagem, paridade e destino de órfãs. O ADR o declara e não o executa.
- **Domain Impact**: copiar errado duplica ou perde regras, cruza donos ou cria referências para categorias inexistentes; sem números reais, qualquer plano é hipótese.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §4 linha 7, Q-02; SPEC §5.2.
- **Failure Mode**: executar sem autorização; inventar contagem; criar FK cross-schema; escrita dupla; apagar o legado; usar DSN em artefato.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** Q-02 autorizado e spike com contagem por dono mais categorias existentes, **Quando** a carga roda em staging, **Então** cada dono tem contagem migrada igual à legada, órfãs listadas e reexecução sem duplicar.
- **Cenário 2 (Falha)**: **Dado** ausência de autorização, **Quando** a task é executada, **Então** para com registro de bloqueio, dono nomeado e 0 linha copiada; nunca preenche número por palpite.
- **Cenário 3 (Borda)**: **Dado** regra legada apontando para categoria inexistente, **Quando** a paridade roda, **Então** ela aparece no relatório como órfã com destino pendente, sem silêncio e sem FK cross-schema.

#### 🛠️ Implementação (TDD — teste primeiro)
1. Escrever primeiro o roteiro de paridade como consulta/asserção: contagem por dono, existência de categoria, órfãs, reexecução idempotente; rodar contra fixture e observar o estado atual.
2. Registrar o bloqueio Q-02 com dono, estratégia e critérios de saída; nenhuma cópia.
3. Somente com autorização: executar o spike de contagem, o export somente leitura e a carga idempotente em staging; lavrar o relatório por dono e a limpeza.
4. Revisar PII/segredo: nenhum e-mail, DSN ou token no relatório.

#### 🏁 DoD (binário)
1. **PASS se** sem autorização existe registro de bloqueio com dono e 0 linha copiada; **FAIL se** qualquer linha migrada sem autorização.
2. **PASS se** autorizado, contagem por dono legada é igual à migrada, órfãs listadas e reexecução não duplica; **FAIL se** divergência, duplicata ou órfã silenciada.
3. **PASS se** 0 FK cross-schema, 0 escrita dupla contínua, legado intocado e 0 PII/DSN; **FAIL se** qualquer item.

---

### RF-10 — Confirmar topologia PG via env, sem afirmar 55432/55322

- **Source SPEC**: `SPEC.md` §8.1 RF-10 · §2 · §13.2
- **Constraint Ref**: `ADR.md` §5/§8; PRD PRE-11/NFR-05; RESEARCH §4.1, §12 P-04; `supabase/config.toml:34`; `.env.example:6`; `scripts/migrate-dev.sh:2`
- **Depends on**: RF-06
- **Dependency Type**: Hard
- **Layer**: checagem em runtime dos env de conexão (mascarada) + registro de topologia no artefato da task
- **Task Type**: Infra
- **Priority**: P0
- **Risk Level**: Medium
- **Parallelizable**: Yes (não toca código de app)
- **Artifact**: registro mascarado do mapeamento URL -> instância/papel, confirmando ou refutando a hipótese, sem DSN/senha
- **Framework Detail**: ler as variáveis de conexão no processo (nomes preservados), imprimir só host, porta e papel efetivo; comparar com a hipótese 55432 (Nest) x 55322 (Supabase local); registrar “confirmado” ou “refutado com o valor observado”; nunca gravar a URL completa, usuário ou senha

#### Contexto e impacto de domínio
- **Description**: a diferença de instâncias é INFERÊNCIA de configs versionadas mais `ss -ltn`; `.env.local` não foi lido. O backfill e qualquer cutover dependem de saber qual banco é qual; afirmar o par como fato seria inventar topologia.
- **Domain Impact**: trocar os bancos na migração de dados copiaria para o lugar errado ou leria o legado como se fosse o Nest.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §5/§8; SPEC §13.2.
- **Failure Mode**: afirmar 55432/55322 sem env; imprimir DSN/senha; ajustar config para “bater” com a hipótese.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** os env reais do staging, **Quando** a checagem roda, **Então** o mapeamento host/porta/papel é registrado e confirma a hipótese.
- **Cenário 2 (Falha)**: **Dado** valor divergente, **Quando** a checagem roda, **Então** registra a refutação com o valor observado e a hipótese não é repetida como fato.
- **Cenário 3 (Borda)**: **Dado** qualquer saída, **Quando** o registro é revisado, **Então** 0 senha, usuário ou URL completa aparece.

#### 🛠️ Implementação (TDD — teste primeiro)
1. Escrever o script de checagem com asserção de saída mascarada (regex proibindo senha/URL completa) antes de rodar.
2. Rodar no ambiente de staging para o app Nest e para o legado, registrando host/porta/papel.
3. Lavrar o veredito confirmado/refutado e vinculá-lo ao RF-09; nenhuma edição de config.

#### 🏁 DoD (binário)
1. **PASS se** o mapeamento mascarado está registrado e confirmado ou refutado com valor; **FAIL se** repetir a hipótese sem env.
2. **PASS se** a saída não contém DSN/senha/usuário; **FAIL se** qualquer segredo.
3. **PASS se** RF-09 cita o veredito antes de qualquer backfill; **FAIL se** backfill planejado sobre topologia não confirmada.

---

### RF-11 — Smoke: login, transações, OFX, saldo, navbar paper e 2º dono

- **Source SPEC**: `SPEC.md` §8.1 RF-11 · §9; PRD §12 checklist/M10
- **Constraint Ref**: `ADR.md` §7; PRD M10 (`PRD.md:96`); RESEARCH §10; N-01; D-06 BLOQUEADO; E2 aberto
- **Depends on**: RF-01, RF-02, RF-03, RF-07, RF-08
- **Dependency Type**: Hard
- **Layer**: browser real em staging local (SPA do tenant, 375/1280), 2 donos A/B, contas e OFX descartáveis, conferência de rede/console
- **Task Type**: Test
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: registro de smoke passo a passo com Network/Console, contagens de saldo/regras, prova do 2º dono sem cruzamento e limpeza; checklist do PRD §12 marcado só com execução
- **Framework Detail**: login A -> tela de transações -> importar OFX com regras carregadas -> conferir categoria pré-preenchida no staging -> criar/editar/transferir -> saldo conferido com o servidor -> Navbar (se montada; senão registrar N-01 e provar unitário) -> rota conforme papel; repetir leitura com B e provar 0 dado de A; 0 401 em página limpa; console 0 ERROR/WARN; 375/1280; golden BLOQUEADO e E2 aberto no registro

#### Contexto e impacto de domínio
- **Description**: o smoke prova no browser o efeito que os ITs provam por partes: guard correto, status real, regras aplicadas, saldo consistente e isolamento entre donos. Navbar órfã e golden bloqueado limitam o que pode ser afirmado.
- **Domain Impact**: sem smoke, um import que não aplica regras ou uma troca de conta que vaza dado passaria despercebido.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §7; PRD §12; SPEC §9.
- **Failure Mode**: smoke só de API; saldo “conferido” pela tela sem o servidor; 401/console sujo não registrado; checklist marcado sem execução; afirmar isolamento em produção.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** sessão limpa de A, **Quando** executa o fluxo completo, **Então** OFX aplica as regras, saldo bate com o servidor e a rota de papel é correta em 375/1280.
- **Cenário 2 (Falha)**: **Dado** B na mesma aba, **Quando** B opera, **Então** nenhum dado de A aparece; **Dado** 401 em página limpa ou console sujo, **Então** o smoke falha e registra.
- **Cenário 3 (Borda)**: **Dado** Navbar sem site de render, **Quando** o smoke é escrito, **Então** registra N-01 e cobre o badge só em unitário; golden e produção rotulados bloqueados/abertos.

#### 🛠️ Implementação (TDD — teste primeiro)
1. Escrever o roteiro do smoke como checklist executável antes de rodar: donos, contas, OFX, saldo esperado, rota por papel, 375/1280, limpeza.
2. Executar em browser real registrando Network/Console e cada desfecho; QA reexecuta após a integração.
3. Marcar o checklist do PRD §12 só nos itens executados; rotular D-06 BLOQUEADO e E2 aberto.

#### 🏁 DoD (binário)
1. **PASS se** OFX com regras, saldo e rota por papel estão registrados com evidência; **FAIL se** qualquer elo só afirmado.
2. **PASS se** 2º dono sem dado cruzado, 0 401 em página limpa e console limpo; **FAIL se** qualquer um não medido ou sujo sem registro.
3. **PASS se** 375/1280 conferidos, contas limpas e Navbar coberta só como possível; **FAIL se** smoke inventado para tela inexistente.

---

### NFR-01 — Fronteira do módulo rules e teste de arquitetura

- **Source SPEC**: `SPEC.md` §8.1 NFR-01 · §7.1
- **Constraint Ref**: `ADR.md` §8; PRD NFR-02 (`PRD.md:131`); RESEARCH §8; molde `admin-writes-boundary.spec.ts`; `backend/scripts/check-boundaries.mjs`
- **Depends on**: RF-05
- **Dependency Type**: Hard
- **Layer**: `backend/apps/cliente/src/rules/domain/**` + `backend/apps/cliente/test/rules-boundary.spec.ts`
- **Task Type**: Test
- **Priority**: P0
- **Risk Level**: Medium
- **Parallelizable**: Yes (após RF-05)
- **Artifact**: teste de fronteira verde + saída dos greps de imports proibidos
- **Framework Detail**: `domain/` importa só tipos/erros puros do próprio módulo; port declarado no domínio, implementado no adapter; nenhum outro módulo importa `rules` fora de `public/`; nenhum `@Global()`; `check-boundaries` verde

#### Contexto e impacto de domínio
- **Description**: manter o domínio substituível por Java desde o esqueleto: Nest, Drizzle, driver PG, SQL e tipos/cliente Supabase ficam fora do `domain/`.
- **Domain Impact**: vazamento de framework na primeira task vira acoplamento permanente do módulo.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §8; SPEC §7.1.
- **Failure Mode**: import proibido “para resolver rápido”; port concreto vazando; outro módulo importando adapter.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** o módulo completo, **Quando** o teste de fronteira e o `check-boundaries` rodam, **Então** verdes com os greps zerados.
- **Cenário 2 (Falha)**: **Dado** import proibido introduzido, **Quando** o teste roda, **Então** falha nomeando o arquivo/import.
- **Cenário 3 (Borda)**: **Dado** necessidade de tipo externo legítima, **Quando** avaliada, **Então** entra como port de domínio, nunca como import de adapter/cliente.

#### 🛠️ Implementação (TDD — teste primeiro)
1. `rules-boundary.spec.ts`: TDD FIRST — greps de imports proibidos e exports só de `public/`; observar falha/verde sobre o esqueleto de RF-05.
2. Corrigir vazamentos movendo tipos para o domínio e concretas para adapters.
3. Rodar `check-boundaries` e registrar a saída.

#### 🏁 DoD (binário)
1. **PASS se** greps no `domain/` são 0 e fronteira + `check-boundaries` estão verdes; **FAIL se** qualquer import proibido.
2. **PASS se** exports do módulo são só de `public/`; **FAIL se** lateral exposto.

---

### NFR-02 — Segurança: dono, contrato estrito, segredo e PII

- **Source SPEC**: `SPEC.md` §8.1 NFR-02 · §4
- **Constraint Ref**: `ADR.md` §13; PRD NFR-03/M6 (`PRD.md:132,92`); RESEARCH §11 R-07; `token-verifier.ts:15-21`; `categories.controller.ts:24-63`
- **Depends on**: RF-07, RF-08
- **Dependency Type**: Hard
- **Layer**: módulo `rules` inteiro + frontend tocado (guard, Navbar, contas, hook, lib) + varredura de bundle/logs nos testes de autorização
- **Task Type**: Test
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: relatórios de grep/varredura registrados: dono só do token, 0 anon key/service_role no caminho migrado, 0 PII em corpo/log/comentário
- **Framework Detail**: padrões proibidos nomeados no relatório — `service_role` no frontend, `VITE_SUPABASE_*` lido no caminho migrado, `request.jwt`/`set_config` de claim, cliente Supabase no módulo, e-mail/`sub`/id de terceiro em mensagem de erro; revisão de comentários do diff novo

#### Contexto e impacto de domínio
- **Description**: provar por varredura as três proibições estruturais: segredo fora do caminho migrado, nenhuma identidade forjada e nenhum eco de PII ao traduzir o contrato.
- **Domain Impact**: uma anon key no bundle ou um dono vindo do payload anulam a fronteira que as fatias 1–5 construíram.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §13; SPEC §4.
- **Failure Mode**: dono do payload; segredo no bundle; claim semeada “só para a réplica”; detalhe do banco em erro; e-mail em log.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** o diff completo, **Quando** os greps e varreduras rodam, **Então** dono só de `Principal.sub`, 0 anon key/service_role no caminho migrado e 0 PII nos corpos/logs exercitados.
- **Cenário 2 (Falha)**: **Dado** qualquer ocorrência proibida, **Quando** o relatório é lavrado, **Então** a task falha nomeando arquivo:linha e a fatia não fecha.
- **Cenário 3 (Borda)**: **Dado** comentário novo citando o mecanismo, **Quando** revisado, **Então** nenhum segredo, DSN, e-mail real ou detalhe consta.

#### 🛠️ Implementação (TDD — teste primeiro)
1. Escrever a lista de padrões proibidos como asserções executáveis (greps + asserções de corpo/log) antes da varredura.
2. Executar sobre módulo, frontend tocado e bundle; registrar ocorrências por arquivo:linha.
3. Corrigir na origem e reexecutar até zerar.

#### 🏁 DoD (binário)
1. **PASS se** os greps registram 0 segredo no caminho migrado e 0 cliente Supabase no módulo; **FAIL se** qualquer ocorrência.
2. **PASS se** corpos/logs de todos os erros exercitados estão sem PII/segredo/detalhe; **FAIL se** vazamento.
3. **PASS se** o dono vem só do token em todos os caminhos; **FAIL se** qualquer campo de dono aceito.

---

### NFR-03 — Afirmação limitada: D-06 BLOQUEADO, E2 aberto e inferências

- **Source SPEC**: `SPEC.md` §8.1 NFR-03 · §13.2
- **Constraint Ref**: `ADR.md` §5/§7, §11 Q-01/Q-02/Q-03/Q-04/Q-05/Q-08; PRD NFR-05/PRE-11 (`PRD.md:134,112`); RESEARCH §9, §12
- **Depends on**: RF-11
- **Dependency Type**: Hard
- **Layer**: artefatos de fechamento (registro de smoke, handoffs, comentários de PR quando houver) + `git diff` de config/policy
- **Task Type**: Test
- **Priority**: P0
- **Risk Level**: Medium
- **Parallelizable**: No
- **Artifact**: checklist de redação verificada (frases proibidas ausentes) + diff de produção vazio registrado
- **Framework Detail**: frases proibidas — isolamento em produção, paridade golden, topologia 55432/55322 como fato, `types/supabase.ts` removido, Navbar com smoke de tela; frases obrigatórias — E1 staging local, D-06 BLOQUEADO sem baseline, E2 aberto, Navbar órfã, tipos Database com 5 importadores e dono de fatia própria, backfill bloqueado por Q-02

#### Contexto e impacto de domínio
- **Description**: manter a linguagem do fechamento dentro da prova que existe: IT e smoke em staging local são evidência, mas não golden nem E2. A topologia e os tipos residuais são inferências/estados declarados.
- **Domain Impact**: uma frase de isolamento antecipada vira premissa falsa para as próximas fatias.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §5/§7; SPEC §13.2.
- **Failure Mode**: “isolado em produção”, “golden verde”, topologia afirmada sem env, tipos declarados removidos, Navbar com smoke inventado.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** o fechamento redigido, **Quando** a checklist roda, **Então** só as frases permitidas constam e o diff de produção está vazio.
- **Cenário 2 (Falha)**: **Dado** frase proibida encontrada, **Quando** a checklist roda, **Então** a task falha e o texto volta para revisão.
- **Cenário 3 (Borda)**: **Dado** fixture encerrada, **Quando** a limpeza é conferida, **Então** 0 conta/e-mail residual e 0 segredo registrado.

#### 🛠️ Implementação (TDD — teste primeiro)
1. Escrever a checklist de redação (frases proibidas/permitidas) antes do fechamento e aplicar sobre PR, comentários e handoff propostos.
2. Rotular o artefato de paridade como E1 local (não golden) com dono qa-engineer.
3. Revisar `git diff` por config/policy/grant de produção e registrar a limpeza da fixture.

#### 🏁 DoD (binário)
1. **PASS se** o fechamento declara D-06 BLOQUEADO, E2 aberto, Navbar órfã, tipos residuais, topologia a confirmar e backfill bloqueado; **FAIL se** qualquer afirmação além.
2. **PASS se** `git diff` sem config/policy/grant de produção; **FAIL se** qualquer item.
3. **PASS se** fixture encerrada/limpa e handoff sem segredo ou dado real; **FAIL se** resíduo.

---

### NFR-04 — Gates, evidência e rastreabilidade

- **Source SPEC**: `SPEC.md` §8.1 NFR-04 · §8.3 · §9 · §12
- **Constraint Ref**: `ADR.md` §7; PRD NFR-04/M9 (`PRD.md:133,95`); `harness.config.json` (comandos canônicos)
- **Depends on**: RF-01, RF-11, NFR-01, NFR-02, NFR-03
- **Dependency Type**: Hard
- **Layer**: raiz do repo mais `backend/` mais AF-13 (comentário por gate, quando executado)
- **Task Type**: Test
- **Priority**: P0
- **Risk Level**: Medium
- **Parallelizable**: No
- **Artifact**: saídas cruas dos gates mais checks estruturais no handoff; nenhum resultado reivindicado sem execução
- **Framework Detail**: `check-adr` 37/37; `runPrdChecks` `ok=true`; backend `test:run`/`test:gate`/`typecheck`/`build`; raiz `test:run`/`typecheck`/`check:internal`; spec-gate 9/9 e tasks-gate 9/9

#### Contexto e impacto de domínio
- **Description**: fechar a unidade ADR-001 com evidência executável: forma (37/37), ledger (`ok=true` com PRD-01/ADR-01/ADR-02 PASS — ADR-01 destravado por esta SPEC/TASKS e pelas fontes do RESEARCH) e suítes completas.
- **Domain Impact**: é o anti-done-sem-prova da unidade; o merge humano depende destas saídas.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §7; SPEC §9/§12.
- **Failure Mode**: resultado reivindicado sem execução; FAIL omitido do handoff; suíte parcial passada como completa; transição de AF-13 sem comentário por gate.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** a implementação completa, **Quando** todos os comandos rodam, **Então** 37/37, `ok=true`, suítes 0 falhas — saídas registradas.
- **Cenário 2 (Falha)**: **Dado** qualquer gate vermelho, **Quando** o handoff é escrito, **Então** a saída crua está no handoff e a fatia não é declarada concluída.
- **Cenário 3 (Borda)**: **Dado** `ADR-01` conferido pós-SPEC/TASKS, **Quando** o ledger roda, **Então** PASS integral sem edição no RESEARCH.

#### 🛠️ Implementação (TDD — teste primeiro)
1. Rodar primeiro os checks estruturais (baratos) e registrar a saída crua; só então as suítes completas.
2. Backend: `npm run test:run`, `npm run test:gate`, `npm run typecheck`, `npm run build`.
3. Raiz: `npm run test:run`, `npm run typecheck`, `npm run check:internal`.
4. Consolidar no handoff: 37/37, `runPrdChecks`, spec-gate 9/9, tasks-gate 9/9, decisões e pendências (D-06, D-07, E2, Q-02/Q-03/Q-04/Q-08) — sem autoaprovação.

#### 🏁 DoD (binário)
1. **PASS se** `check-adr` 37/37 e `runPrdChecks` `ok=true` (PRD-01/ADR-01/ADR-02 PASS) com saída registrada; **FAIL se** qualquer FAIL omitido.
2. **PASS se** backend e raiz completos com exit 0 após execução real; **FAIL se** suíte parcial ou não executada reivindicada.
3. **PASS se** gates 9/9 e 9/9 conferidos item a item; **FAIL se** score sem relatório.

---

## 5. Notas de execução

- **Ordem**: RF-01, RF-02, RF-03 e RF-04 podem começar em paralelo; RF-06 depende do contrato; RF-05 depende da DDL; RF-07 depende de RF-02/RF-05; RF-08 só depois de todas as substitutas; RF-10 antes de RF-09; RF-11 depois da poda; NFRs ao final.
- **Substituta antes da deleção**: nenhuma task de remoção (RF-08) começa antes do teste red->green da fonte nova de guard, status, saldo e regras.
- **HITL**: escrita de teste não exige HITL; código, branch, PR, cutover, autorização de backfill (Q-02) e qualquer grant de staging/produção exigem os eventos humanos próprios. `ADR.md` segue `proposed` até aprovação técnica humana observável — esta SPEC/TASKS não aprovam o ADR.
- **Sem checkbox**: tarefas nascem sem marcação; conclusão é evidência (saída de comando ou smoke), não edição deste arquivo.
- **Fora**: remoção de `supabase/`, topologia/produção, MFA, senha, UI nova, CRUD de regras, FK cross-schema, backfill sem autorização, tipos Database, destino de Navbar/Footer, SPEC/TASKS de feature inteira, código, config, estado e Jira neste batch.

## 6. tasks-gate — relatório item a item

| # | Item (`asserts/tasks-gate.md`) | Veredito | Justificativa |
|---|---|---|---|
| 1.1 | Traceability 1:1 | ✅ | 15 IDs na sprint (§2) ↔ 15 seções (§4) ↔ 15 requisitos da `SPEC.md` §8.1/§8.4; 0 órfão. |
| 1.2 | Metadata Enrichment | ✅ | Cada task traz Priority, Risk, Task Type, Depends on, Dependency Type, Layer, Parallelizable, Artifact e Framework Detail. |
| 1.3 | Layer-to-Folder Mapping | ✅ | Paths físicos reais (`frontend/src/...`, `backend/apps/cliente/src/rules/...`, `backend/migrations/017...`) e convenções do stack. |
| 2.1 | BDD Scenarios | ✅ | Cada task tem 3 cenários: Sucesso, Falha e Borda/Idempotência. |
| 2.2 | TDD Order | ✅ | O passo 1 de cada task cria/roda o teste antes da implementação. |
| 2.3 | Granularidade | ✅ | Tickets atômicos por requisito; complexidade 1–5 registrada; RF-09 explicitamente bloqueada, não inchada. |
| 3.1 | Mermaid Graph | ✅ | §3 referencia só os 15 IDs, sem ciclo e sem órfão. |
| 3.2 | Consistency Check | ✅ | Nenhuma macro-tarefa ausente da SPEC: os 15 IDs derivam de RF-01..RF-11/NFR-01..NFR-04. |
| 4.1 | DoD Per Task | ✅ | Cada task tem 3 critérios binários PASS/FAIL. |

**Cálculo**: aplicáveis = **9**; atendidos = **9**; `score = 9/9 × 100 = 100%`. Gaps: **nenhum**.
