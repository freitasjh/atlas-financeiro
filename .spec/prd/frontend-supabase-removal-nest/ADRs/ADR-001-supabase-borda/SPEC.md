# SPEC-001 — Frontend sem autoridade Supabase: guarda por `/auth/me`, status por `GET /health`, saldo só no servidor e regras de OFX em `GET /rules`

> **Unidade**: 1 ADR = 1 diretório = 1 branch planejada = 1 PR futura = 1 revisão humana. Nenhuma branch real, commit, PR, merge ou promoção de portão foi criado.
> **Fonte da decisão**: `ADR.md` deste diretório — §1 contexto; §2 drivers; §3 opções; §4 decisão com 7 linhas (D-02 remover recalc do cliente; D-03 guard por `user.role` de `/auth/me`; D-04 Navbar por `GET /health` mais remoção do cookie-storage; D-05 `GET /rules` mais `cliente.rules` mais backfill declarado); §5 consequências; §6 prós/contras; §7 confirmação; §8 `Interface congelada`; §9 rastreabilidade; §10 desvios DV-01..DV-05; §11 perguntas Q-01..Q-08; §13 segurança/DDL; §14 rollback. Esta SPEC especifica **aquela** decisão e não reabre produto nem aprova o ADR.
> **Escopo de escrita deste batch**: exclusivamente `SPEC.md` e `TASKS.md` neste diretório do ADR. `ADR.md` permanece `proposed`; a linha de `ADR-INDEX.md` permanece `in-progress`/`unit: adr` (já correta, sem ajuste). Sem código, migration escrita, config, estado, Jira, branch, commit ou PR.
> **Estado**: pt_BR · 2026-12-16 · `status: in-progress` da unidade. **Nenhum comando de RF/NFR foi executado neste batch**; nenhum PASS de requisito é reivindicado. Só os checks estruturais são medidos e relatados no handoff.
> **Rastreio do ciclo**: PRD §16 aprovado por HITL humano em 2026-12-16 (`PRD.md:318-324`); D-02..D-05 decididas em 2026-12-16 (`PRD.md:264-277`); RF-01..RF-07 e NFR-01..NFR-05 do PRD em `PRD.md:121-134`; PRE-01..PRE-12 em `PRD.md:98-115`; M1..M10 em `PRD.md:85-96`; RESEARCH em `.spec/prd/frontend-supabase-removal-nest/RESEARCH.md` (504 linhas, parecer do engineer, insumo não aprovador); ADR neste diretório; Jira `AF-13` em Development Ready.
> **Brain**: notas lidas integralmente neste ciclo: `regras/projetos/atlas-financeiro/frontend-supabase-removal-decisoes` (D-02..D-05 por HITL; D-06 BLOQUEADO; tipos Database e topologia PG registrados), `regras/projetos/atlas-financeiro/frontend-supabase-removal-ciclo` (escopo da fatia, aceite herdado) e `arquitetura/projetos/atlas-financeiro/control-plane-arquitetura-java-ready` (fronteira modular, contrato v1 como ACL, domínio puro); handoff `sessoes/atlas-financeiro/2026-12-16-frontend-supabase-removal-research`. Nenhum achado do brain é fonte de estado de arquivo: fatos abaixo têm `arquivo:linha`.

---

## 1. Architecture Decision Records (ADRs)

| ADR | Decisão (fonte) | Porquê / consequência registrada |
|---|---|---|
| ADR-001 fatia 6 (este) | Uma decisão de borda: retirar a autoridade Supabase do frontend — D-02 remover recalc/escrita de saldo do cliente; D-03 guard por `user.role` de `/auth/me`; D-04 Navbar por `GET /health` mais cookie-storage removido; D-05 `GET /rules` no Nest mais `cliente.rules` mais backfill declarado (§4) | Zera o cliente Supabase dos 4 caminhos de produção sem segunda autoridade de saldo, sem duplicar papel/status e sem regressão de categorização; divergências e pendências declaradas, nunca escondidas como paridade. |
| ADR-001 fatia 5 (dependência de padrão) | `admin-invite-nest`: módulo por ADR, contrato v1 aditivo, reserva B adapter TS, SPEC/TASKS no diretório do ADR (`.spec/prd/control-plane-admin-invite-nest/ADRs/ADR-001-invite-borda/ADR.md`) | Formato de unidade, gates auditados e rastreabilidade 1:1 herdados. |
| ADR-001 edge-auth (dependência direta) | Sessão do operador, `AuthGuard`, `RolesGuard`, `Principal`, snapshot de `/auth/session` (`.spec/prd/control-plane-edge-auth-nest/ADRs/ADR-001-edge-auth-borda/ADR.md`) | Guards e identidade são herdados; esta fatia não os recria. |
| ADR-001 auth/reads/writes-borda (dependências) | Modular monolith Java-ready: `domain/` puro -> `application/` -> `adapters/`, `public/` por módulo, port só para externo, contrato v1 como ACL, reserva B (`.spec/prd/control-plane-auth-nest/ADRs/ADR-001-auth-borda/ADR.md`; `.../control-plane-admin-reads-nest/ADRs/ADR-001-reads-borda/ADR.md`; `.../control-plane-admin-writes-nest/ADRs/ADR-001-writes-borda/ADR.md`) | A fronteira não é redecidida: o módulo `rules` a segue dentro do possível do app cliente. |
| RESEARCH + parecer do engineer (insumo, 2026-12-16) | Recomendações **não decisórias** para D-02..D-05; D-06 golden **BLOQUEADO**; riscos R-01..R-10 e N-01..N-07; premissas P-01..P-06 e Q-01..Q-05; spikes propostos não executados (`RESEARCH.md` §0, §5-§8, §11, §12) | Parecer não aprova. O HITL decidiu D-02..D-05 em 2026-12-16; divergências são registradas, não corrigidas por edição alheia. |
| Decisões humanas D-02..D-05 (2026-12-16) | Recalc fora; guard por `/auth/me`; health mais remoção do cookie; `GET /rules` mais tabela mais backfill (`PRD.md:264-277`; brain `frontend-supabase-removal-decisoes`) | Não redecididas. D-06 (golden/smoke) e D-07 (release) seguem com dono. |

**Regras derivadas do ADR que limitam esta SPEC**: (a) dono só de `Principal.sub`, nunca do payload; (b) `strictObject` rejeita campo de dono nomeando-o; (c) saldo tem uma única autoridade, o servidor Nest transacional, sem recalc no browser; (d) papel do guard vem só de `user.role` de `/auth/me`; `super_admin` vai a `/internal`, papel ausente fica no tenant, `/internal` mantém gate próprio; (e) status da Navbar é `GET /health` público, sem `tenants`; (f) regra de OFX é lida por dono e nunca cruza dono; (g) nenhuma edição de `supabase/`, migration legada, topologia ou config de produção; (h) nenhuma afirmação de isolamento em produção antes de E2; (i) D-06 golden BLOQUEADO sem baseline; (j) substituta nomeada e testada antes de apagar a fonte legada.

---

## 2. Domain Context, Tenant Strategy & Provisioning

- **Bounded context**: remoção das 4 dependências de produção de `@/lib/supabase` no frontend do app `cliente` — guard de rotas, status da Navbar, recalc de saldo em contas e regras legadas de OFX — mais a poda da lib/dependência quando órfã. Toca a SPA (`frontend/src`) e a borda Nest `cliente` (`backend/apps/cliente`). Fora: `supabase/`, topologia de produção, MFA, recuperação/troca de senha, UI nova.
- **System type**: SPA React/Vite falando com a API Nest `cliente` por contrato v1 (`fetchWithAuth`), mais módulo de leitura `rules` no backend.
- **Persistência**: `CLIENTE_DB` (PG do Nest) para `cliente.rules`. `public.rules` do Supabase legado é fonte congelada **somente leitura** para o backfill declarado; nenhuma conexão nova do Nest ao legado, nenhum grant novo em `public.rules`, nenhuma FK cross-schema. O PG do Nest e o PG do Supabase local são instâncias distintas **por INFERÊNCIA** de `supabase/config.toml:34`, `.env.example:6` e `scripts/migrate-dev.sh:2`; `.env.local` não foi lido (P-04), e a topologia precisa ser confirmada em implementação via env (§5.5, RF-10).
- **Tenancy**: o app cliente é por dono (`user_id`/`Principal.sub`); não há tenant no caminho de regras. O guard decide UX de papel; o gate do operador interno decide acesso a `/internal`. Nenhum identificador de dono entra no payload.
- **Ciclo de vida**: `S0 baseline` (topologia confirmada por env mais estado atual medido, 0 número inventado) -> `S1 testes red` (guard, Navbar, recalc, contrato, módulo, migration, hook, poda) -> `S2 substitutas` (guard, status, recalc removido, `GET /rules` mais `cliente.rules`, hook) -> `S3 poda` (lib, cookie-storage, dependência, mocks) -> `S4 prova` (IT PG real, smoke, gates) -> `backfill` (bloqueado por Q-02/HITL) -> `rollback` aditivo (§4 do ADR). Deleção só depois de substituta verde; backfill só depois de autorização e topologia.
- **Estado vazio**: fixture de staging local descartável (PG real do Nest com migrations aplicadas, 2 donos A/B com categorias e regras próprias, conta e transações descartáveis, sessão Nest assinada, browser em 375/1280) é pré-condição das provas IT/smoke; nenhum dado real, número de linhas ou baseline golden é fabricado.

---

## 3. Identity & Access Management (IAM)

- **Autorização no destino**: `GET /rules` usa `AuthGuard` existente e dono exclusivamente de `Principal.sub` (`token-verifier.ts:15-21`). Não exige papel administrativo: qualquer usuário autenticado lê **as suas** regras. Nenhuma rota nova de escrita de regra nesta fatia. O guard de rotas do frontend não é autorização de `/internal`: o gate do operador (`operator-gate.ts:111-112`) permanece.
- **Matriz de papéis e superfícies**:

| Papel / estado | Superfície | Efeito observável | Evidência |
|---|---|---|---|
| Sessão Nest com `role: user` ou `admin` | guard de rotas do tenant | renderiza o tenant; nunca redireciona a `/internal` | RF-01 |
| Sessão Nest com `role: super_admin` | guard de rotas | redireciona a `/internal` | RF-01 |
| Sessão Nest sem `role` | guard de rotas | renderiza o tenant; **nunca** abre `/internal`; sem skeleton infinito | RF-01 |
| Operador no `/internal` | gate do operador | decisão inalterada de `/auth/session` do control-plane | fora desta fatia (herdado) |
| Autenticado dono A | `GET /rules` | 200 envelope v1 só com regras de A | RF-05 |
| Autenticado dono B | `GET /rules` | 200 envelope v1 só com regras de B; 0 regra de A | RF-05 |
| Sem Bearer válido | `GET /rules` | 401 do `AuthGuard`, 0 leitura | RF-05 |
| Payload com dono/extra | `GET /rules` (sem corpo; campo em query/body, se enviado) | 400 nomeando o campo, 0 leitura | RF-04/RF-05 |

- **Campos proibidos**: `user_id`, `userId`, `sub`, `owner`, `role`, `tenant_id` como dono e qualquer campo extra em request de rules. `strictObject` rejeita nomeando.
- **Invariante IAM**: um 200 de sessão/snapshot não é autorização de negócio; negações têm 0 escrita/0 leitura provada por contagem. Prova local é E1; **E2 permanece aberto** e esta SPEC não afirma isolamento em produção.

---

## 4. Security, Key Management & Disaster Recovery

- **Ator explícito**: o dono em `GET /rules` é `Principal.sub` do guard; nunca `auth.uid()`/`is_admin()` do SQL legado, nunca claim forjada. Nenhum `set_config` de JWT para chamar RPC `public` legada.
- **Segredo confinado**: a anon key do Supabase sai do bundle do caminho migrado com `lib/supabase*.ts`; nenhuma `service_role` no frontend, em log, retorno ou comentário. Backfill, quando autorizado, roda como operação de ops fora do runtime da app, sem expor DSN ou segredo em artefato.
- **Erros nomeados**: 401 do guard; 400 `fieldErrorEnvelopeSchema` nomeando o campo; 404 `rules-not-found` fixo para `sub`/id não-UUID sem PII; 500 genérico residual sem detalhe de banco. Nenhuma mensagem carrega e-mail, token, `sub` de terceiro, saldo alheio ou SQL.
- **PII**: nenhuma em retorno, log ou comentário. Log só do desfecho nomeado, como nas bordas existentes.
- **Papel da app e RLS**: toda leitura PG roda sob transação com `set_config('app.cliente_sub', <uuid>, true)` e filtro explícito `user_id = <dono>` em defesa em profundidade; a policy de `cliente.rules` replica o dono. Proibido: superuser da conexão para contornar, `BYPASSRLS`, grant amplo sem registro na migration, `service_role` de banco como ator de request.
- **Superfície proibida**: claims forjadas; RPC `public` legada; escrita direta no Supabase como atalho; segundo escritor de saldo; payload com dono; segredo no client/bundle; edição de `supabase/migrations/**` ou `backend/migrations/001..016`; `DROP`/`DELETE` em massa; dupla escrita contínua `public.rules` + `cliente.rules`; config, policy ou grant de produção; afirmação de isolamento antes de E2.
- **Disaster Recovery / rollback**: aditivo (§14 do ADR). Reverter a fatia devolve cada consumidor à fonte anterior **enquanto ela existir**, sem apagar a substituta antes, sem janela sem guarda; `cliente.rules` e a migration podem permanecer; nunca editar/apagar `public.rules` ou migrations legadas; backfill não é revertido por `DELETE` automático. Sinais de aborto (PRD §2): regressão de guarda, papel errado, status falso, saldo divergente, OFX sem regras ou com regras de outro dono, 401 em página limpa, console sujo, import remanescente, quebra de typecheck/build/suíte ⇒ abortar antes do PR.

---

## 5. Data Model & Concurrency

### 5.1 ERD (tabela nova `cliente.rules`; legado só leitura)

```mermaid
erDiagram
    CREDENCIAIS {
        text sub "Principal.sub do guard"
        text role "user|admin|super_admin (sem enum)"
    }
    CATEGORIES {
        uuid id "categoria alvo de regra"
        uuid user_id "dono"
    }
    RULES {
        uuid id "PK"
        uuid user_id "dono da regra"
        text keyword "1..120 apos trim"
        uuid target_category_id "categoria alvo"
        int priority "ordem asc"
        timestamptz created_at "default now"
    }
    LEGACY_PUBLIC_RULES {
        uuid user_id "RLS por dono, congelada"
        text keyword "fonte do backfill"
        uuid target_category_id "pode estar orfa"
        int priority "ordem legada"
    }
    CREDENCIAIS ||--o{ RULES : "dono"
    CATEGORIES ||--o{ RULES : "FK pendente Q-02"
    LEGACY_PUBLIC_RULES }o..o{ RULES : "backfill declarado, nao executado"
```

> O relacionamento com `CATEGORIES` é **pendente de decisão** (Q-02): nenhuma FK é criada nesta SPEC. O backfill é declarado e não executado. Nenhuma outra tabela muda.

### 5.2 Migration aditiva `017_cliente_rules.sql` (nome congelado)

**Numeração confirmada sem colisão**: `backend/migrations/` contém `001`..`016` (última: `016_control_plane_admin_invites.sql`); **`017_cliente_rules.sql` está livre** e é o nome congelado. Aditiva e idempotente no padrão das migrations cliente (`BEGIN`/`COMMIT`, `CREATE TABLE IF NOT EXISTS`, `DROP POLICY IF EXISTS` antes de `CREATE POLICY`). Contém somente a tabela, índice, RLS/policy e grant mínimo de leitura; nenhum dado, nenhuma função nova, nenhuma edição de `001..016` ou de `supabase/migrations/**`.

| Item | Conteúdo exigido | Fonte / motivo |
|---|---|---|
| Tabela | `cliente.rules`: `id uuid PK default gen_random_uuid()`, `user_id uuid NOT NULL`, `keyword text NOT NULL` com `CHECK` de 1..120 após trim, `target_category_id uuid NOT NULL`, `priority integer NOT NULL DEFAULT 0`, `created_at timestamptz NOT NULL DEFAULT now()` | ADR §4 linha 6/§8; RESEARCH §8 G-1; espelha os campos servidos |
| Índice | `(user_id, priority, keyword)` para a ordem congelada; sem índice redundante | ADR §8; RESEARCH §8 |
| RLS | `ENABLE` + `FORCE`; policy `rules_own` para `cliente_app_role` com `USING`/`WITH CHECK` `user_id = NULLIF(current_setting('app.cliente_sub', true), '')::uuid` | molde `005:18-22`; isolamento por dono |
| Grants | `SELECT` a `cliente_app_role`; nenhum verbo de escrita ao runtime nesta fatia (não há CRUD de regra); backfill usa operação de ops própria | menor privilégio; D-05 |
| FK | **Nenhuma FK cross-schema** para `public.*`; FK intra-schema para `cliente.categories` só após Q-02 | PRD §7; RESEARCH §8 HITL |
| Dados | Nenhum `INSERT`, seed ou backfill na `017` | migração de dados é task declarada e bloqueada (RF-09) |
| Guard de teste | Registrar a migration em `backend/apps/cliente/test/support/migrate.ts` (constante, `applyRulesMigration`, inclusão no caminho que a suíte usa) sem reexecutar DDL alheio | padrão `applyBudgetsMigration` |

### 5.3 Interface congelada — contrato v1 de regras

Envelope vigente (`version` mais `data`) e `strictObject`. Acréscimo **aditivo** ao fim de `backend/libs/shared-contracts/src/v1/index.ts`; nenhum schema existente editado; reexport em `frontend/src/contract/v1.ts`.

| # | Superfície | Request | `data` em 200 | Erros nomeados |
|---|---|---|---|---|
| 1 | `GET /rules` (`AuthGuard`, sem `RolesGuard`) | sem corpo; query desconhecida ⇒ 400 nomeando o campo | `ruleListEnvelope`: `version: 'v1'` e `data: RuleItem[]` — `RuleItem` com `keyword` string trim 1..120, `targetCategoryId` uuid, `priority` inteiro | 401 do guard; 400 campo/query extra; 404 `rules-not-found` para `sub` não-UUID; 500 genérico sem detalhe |

**Ordem determinística**: `priority ASC, keyword ASC, id ASC` no SQL e no contrato de teste. O frontend mapeia `targetCategoryId` para `category_id` em `toLegacyRules` e aplica as regras no staging pelo `applyRules` puro existente. Campo de dono/extra no payload (se enviado) é rejeitado com 400 nomeando o campo.

### 5.4 Fluxos e concorrência

- **Guard**: decisão síncrona no render a partir de `user.role`; sem consulta assíncrona de papel; sem estado `fetched` a reaproveitar entre contas. Troca A -> B -> C é provada por teste.
- **Saldo**: nenhuma escrita no browser. Toda escrita que afeta saldo continua dentro da transação do servidor com lock determinístico e fórmula única (`transactions.service.ts:131-196,490-492,548-557`; `ofx.service.ts:157-164`). Não há segunda autoridade nem rota de recalc.
- **Regras**: `GET /rules` é leitura; `cliente.rules` não recebe escrita do runtime nesta fatia. Backfill é operação única de ops, sem escrita dupla contínua; concorrência de backfill é serializada pela própria operação e por conferência de contagem por dono, não por trigger em runtime.
- **Navbar**: leitura pública de `/health`, sem escrita e sem token.

---

## 6. Event Model, Integrations & Messaging Isolation

**N/A — com motivo**: o ADR não registra evento de domínio, tópico, fila, outbox, broker, storage ou Edge nova (`ADR.md` §8). As integrações são HTTP síncrona v1 (`GET /rules`, `GET /health`) e remoção de cliente. `public.rules` legado e `supabase/` seguem intocados pelo período de transição.

---

## 7. Invariants & Property-Based Testing (PBT)

### 7.1 Invariantes de entidade / contrato

| Entidade | Propriedade (invariante) | Verificação executável |
|---|---|---|
| Guard | Papel vem só da sessão `/auth/me`; `super_admin` vai a `/internal`; papel ausente fica no tenant; 0 consulta Supabase | spec de guard com 3 papéis e troca A/B/C; grep de `@/lib/supabase` em `guards.tsx` = 0 (RF-01) |
| Janela de guarda | Nenhum frame de rota privada renderiza antes de uma decisão de papel; substituta entra antes da deleção | teste red->green por consumidor; ordem das tasks TASKS §3 (RF-01..RF-03) |
| Saldo | Uma única autoridade: servidor transacional; browser não calcula nem escreve `current_balance_cents` | IT PG real create/update/transfer/OFX; grep no frontend sem `recalcAccount`/`computeAccountBalance`/`writeAccountBalance` (RF-03) |
| Contrato rules | `ruleListEnvelope` aditivo `strictObject`; 0 schema existente editado; campo de dono/extra ⇒ 400 nomeando | spec de contrato mais `git diff` de `v1/index.ts` só adições (RF-04) |
| Isolamento de regra | Toda leitura filtra o dono e a policy replica; A nunca vê regra de B | IT PG real 2 donos (RF-05) |
| Ordem | `priority ASC, keyword ASC, id ASC` estável com empate | fixture com empate de prioridade (RF-05) |
| DDL | `017` idempotente, aditiva, sem dado, sem FK cross-schema, RLS forçada, grant só de leitura | aplicar 2× e inspecionar `information_schema`/`pg_policies`/ACL (RF-06) |
| Poda | 0 ocorrência do specifier; 0 `lib/supabase*.ts`; dependência fora se 0 importadores; 0 mock órfão | `grep`, glob, `package.json`, typecheck/build/suíte (RF-08) |
| Tipos residuais | `types/supabase.ts` sobrevive com 5 importadores e tem dono de fatia própria declarado | grep dos 5 importadores; registro Q-03 (RF-08/NFR-03) |
| Topologia | 55432/55322 nunca afirmados como fato antes de confirmação por env em runtime | task RF-10 com registro mascarado; redação de NFR-03 |
| Backfill | Nenhum número de linhas, DSN ou dado copiado sem autorização e relatório de paridade | task RF-09 bloqueada; registro de bloqueio com dono |
| Cookie storage | 0 importadores comprovado antes da remoção | grep 2026-12-16 (RF-08) |

### 7.2 Invariantes de workflow

- **Substituta antes da deleção**: cada consumidor (guard, status, recalc, regras) ganha a fonte nova nomeada e o teste red->green **antes** de apagar a legada; nenhuma janela sem guarda.
- **TDD**: todo ticket escreve e roda o teste antes da implementação; nenhum teste é removido sem substituta nomeada que preserve a asserção.
- **HITL**: branch, implementação, PR, merge, cutover e autorização de backfill são eventos humanos; `ADR.md` segue `proposed` até aprovação observável.
- **Interface congelada**: mudança de contrato, fonte de papel, destino do recalc, fonte de status, cookie-storage, tabela/contrato/backfill de regras ou poda exige novo ADR com `superseded-by` ou adendo no índice.
- **Fail-closed**: guard sem papel não abre `/internal`; erro de leitura de regras cai no fallback vazio honesto do staging (nunca regra inventada); campo proibido ⇒ 400 sem leitura; erro cru nunca chega à UI.
- **Rollback aditivo**: desativar consumidores novos e voltar ao legado enquanto existir, sem deletar substituta antes; sem `DROP`/`DELETE` em massa; `public.rules` e `supabase/` intocados.
- **Divergências declaradas**: Navbar órfã, tipos Database residuais, PG por inferência, D-06 BLOQUEADO, E2 aberto e backfill não autorizado não são corrigidos por implementação silenciosa.

### 7.3 Restrições de geração (dados de teste)

| Campo | Tipo | Restrição | Objetivo / fonte |
|---|---|---|---|
| `keyword` | texto | trim de 1..120; casos vazio e 121 inválidos | contrato v1 (RF-04) |
| `targetCategoryId` | uuid | categoria do próprio dono na fixture | ADR §8 |
| `priority` | inteiro | aceita negativo e zero; ordem asc estável | RESEARCH §8 |
| Donos | uuid | A e B distintos, com regras e categorias próprias | isolamento (RF-05) |
| Papéis do guard | enum de teste | `user`, `super_admin`, ausente; troca A/B/C | RF-01 |
| Health | resposta | 200, 503 e rejeição de rede | RF-02 |
| Contas/transações | fixture | descartáveis, 2 donos, limpeza | RF-03/RF-11 |
| Backfill | contagem | desconhecida por desenho; nunca inventada | RF-09 |

---

## 8. Requisitos Funcionais e Não Funcionais (rastreáveis ao ADR/PRD/RESEARCH)

### 8.1 Requisitos

| ID | Origem (ADR/PRD/RESEARCH) | Requisito | Evidência executável |
|---|---|---|---|
| **RF-01** | `ADR.md` §4 linha 3; PRD RF-01/M4; RESEARCH §3.1, §6 C-1 | Guard de rotas sem cliente Supabase: remover `canQueryProfileRole`, `loadProfileRole`, `ResolvedRole` e o estado/efeito `fetched`; decidir papel só por `user.role` do store `/auth/me`; manter o branch `super_admin -> /internal`; papel ausente => tenant, nunca `/internal`, sem skeleton infinito; atualizar comentário de `auth-store.ts:14`; nenhuma semente nova | specs de guard com 3 papéis e troca A/B/C; grep `@/lib/supabase` em `guards.tsx` = 0 |
| **RF-02** | `ADR.md` §4 linhas 4–5; PRD RF-02/M5; RESEARCH §3.2, §4.4, §7 E-1 | Navbar sem Supabase: status por `GET /health` público com `response.ok` (200 connected, 503/erro offline, exceção offline), badge de 3 estados preservado, 0 consulta a `tenants`, sem endpoint novo; exportar a base de API existente de `session.ts` em vez de 4ª cópia; Navbar órfã => prova unitária apenas | spec unitária da Navbar com 200/503/rejeição; grep `tenants`/`@/lib/supabase` = 0 |
| **RF-03** | `ADR.md` §4 linhas 1–2; PRD RF-03/M6; RESEARCH §3.3, §5 B-1 | Remover do frontend `recalcAccount`, `computeAccountBalance`, `writeAccountBalance`, `assertNonNegative`, `AccountNegativeBalanceError`, `TxRow`/`toDeltaRow` e os helpers puros órfãos `recalcAccountBalance`/`deltasForAccount`/`TxDeltaRow`; `todayLocalISO` permanece; sem endpoint de recalc; specs reescritos para PATCH sem saldo e linha da resposta; `AccountRow`/`types/supabase.ts` intocados | grep de funções = 0; spec de update sem saldo; IT backend de saldo pós-create/update/transfer/OFX verde |
| **RF-04** | `ADR.md` §4 linha 6; PRD RF-06/NFR-01; RESEARCH §8 | Contrato v1 aditivo de regras em `shared-contracts/v1`: `ruleItem` (`keyword` trim 1..120, `targetCategoryId` uuid, `priority` int) e `ruleListEnvelope` (`version: 'v1'`, `data` array); nenhum schema existente editado; reexport em `frontend/src/contract/v1.ts`; campo extra/dono rejeitado nomeando | `rules-contract.spec.ts`: parse válido, proibidos nomeados, schemas existentes intocados; `git diff` só adições |
| **RF-05** | `ADR.md` §4 linha 6; PRD RF-04/RF-06/M7/M8; RESEARCH §8 G-1 | Módulo `rules` no app cliente: `GET /rules` sob `AuthGuard`, dono `Principal.sub`, leitura de `cliente.rules` com filtro explícito, ordem `priority ASC, keyword ASC, id ASC`, envelope v1, erro fixo sem PII; camada `domain/` pura (tipo e port sem Nest/Drizzle/pg/SQL/Supabase), application, adapter PG, adapter HTTP, `public/` e registro em `app.module.ts` | IT PG real 2 donos; spec de módulo/export; campo extra => 400; ordem conferida |
| **RF-06** | `ADR.md` §4 linha 6, §13; PRD RF-04; RESEARCH §8 | DDL aditiva congelada `017_cliente_rules.sql`: `cliente.rules` com id, user_id, keyword 1..120, target_category_id, priority, created_at; índice `(user_id, priority, keyword)`; RLS `ENABLE`+`FORCE` e policy `rules_own`; grant `SELECT` a `cliente_app_role`; **0 FK cross-schema**, 0 dado, 0 função; registrar no guard de teste | aplicar 2×; inspecionar colunas/índice/policy/ACL; `git diff` de `001..016` e `supabase/migrations/**` vazio |
| **RF-07** | `ADR.md` §4 linha 6; PRD RF-04/M7; RESEARCH §3.4, §8 | Frontend de regras via Nest: `useOfxLegacyRules.ts` sem Supabase, chamando `GET /rules` com `fetchWithAuth` e `ruleListEnvelope`; `toLegacyRules` mapeia `targetCategoryId` para `category_id`; `useOfxLookups` mantém contrato e fallback vazio honesto; staging aplica as mesmas regras; spec que lia o fonte reescrito | spec do hook (sucesso, erro, dono), grep Supabase = 0, staging com regras carregadas |
| **RF-08** | `ADR.md` §4 linha 5; PRD RF-05/RF-07; RESEARCH §2.1–§2.4, §7 F-1 | Poda: remover `supabase-cookie-storage.ts` (0 importadores), `supabase.ts`, `supabase-env.ts`, entrada do manifesto, `@supabase/supabase-js` de `package.json` se 0 importadores; remover os 19 `vi.mock` e reescrever `internal-client-real-client.spec.ts` para provar o caminho HTTP; `types/supabase.ts` permanece declarado como sobrevivente com 5 importadores e dono de fatia própria | `grep -rn "@/lib/supabase" frontend/src` vazio; glob de `lib/supabase*.ts` vazio; dependência ausente; typecheck/build/suíte verdes |
| **RF-09** | `ADR.md` §4 linha 7; PRD §14 D-05; RESEARCH §4.1, §8, §12 P-03 | Backfill declarado `public.rules -> cliente.rules` como migração de dados: spike timeboxed de contagem por dono e categorias alvo; operação única e auditada com relatório de paridade por dono e órfãs; legado somente leitura e intocado; sem escrita dupla contínua; autorização HITL de humano + ops; nenhum número de linha, DSN ou dado inventado | registro de bloqueio/autorização com dono; relatório de paridade e contagem; nenhuma linha copiada sem autorização |
| **RF-10** | `ADR.md` §5/§8; PRD PRE-11/NFR-05; RESEARCH §4.1, §12 P-04 | Confirmar a topologia PG **via env em runtime** antes de backfill/cutover: qual URL o app Nest usa e qual o legado, sem imprimir DSN/segredo; registrar o mapeamento. A hipótese 55432 (Nest) x 55322 (Supabase local) é INFERÊNCIA e não pode ser afirmada como fato em SPEC, ADR, handoff ou código | task com saída mascarada (host/porta/papel, nunca senha) e registro de confirmação ou refutação |
| **RF-11** | `ADR.md` §7; PRD M10/§12 checklist | Smoke em browser real (staging local): login -> transações -> OFX com regras carregadas -> saldo -> navbar -> rota conforme papel; 2º dono sem dados cruzados; 0 401 em página limpa; console limpo; 375/1280; contas descartáveis limpas; Navbar só unitária se não houver site de render; golden BLOQUEADO e E2 aberto | registro de smoke com Network/Console, contagens e conferência do 2º dono; checklist só com execução |
| **NFR-01** | `ADR.md` §8; PRD NFR-02 | Fronteira: `rules/domain/` sem Nest, Drizzle, driver `pg`, SQL, tipos/cliente Supabase; módulo expõe só `public/`; nenhum outro módulo importa adapter | `grep` no `domain/` = 0; spec de fronteira; `check-boundaries` |
| **NFR-02** | `ADR.md` §13; PRD NFR-03 | Segurança: dono só de `Principal.sub`; `strictObject`; 0 anon key/service_role no bundle do caminho migrado; 0 PII em erro/log; leitura de regra com filtro de dono mais policy; fail-closed | varredura de bundle/respostas/logs; grep de segredo; matriz 2 donos |
| **NFR-03** | `ADR.md` §5/§7; PRD NFR-05/PRE-11 | Afirmação limitada: D-06 golden BLOQUEADO; E2 staging local aberto; 0 frase de isolamento em produção; Navbar órfã, tipos Database residuais e topologia PG inferida declarados; backfill não autorizado citado | revisão de redação; `git diff` sem config/policy/grant de produção |
| **NFR-04** | `ADR.md` §7; PRD NFR-04/M9 | Gates e rastreabilidade: backend `test:run`/`test:gate`/`typecheck`/`build` 0; raiz `test:run`/`typecheck`/`check:internal` 0; `check-adr` 37/37; `runPrdChecks` `ok=true`; spec-gate 9/9; tasks-gate 9/9; comentário por gate em AF-13 quando executado | comandos de §8.3/§9 executados pelos agentes responsáveis; handoff com saídas cruas |

### 8.2 BDD por requisito (sucesso / falha / borda)

| Req. | Sucesso | Falha | Borda |
|---|---|---|---|
| RF-01 | `super_admin` redireciona a `/internal`; `user` renderiza tenant | Papel de conta anterior reaproveitado depois de troca A->B->C | Papel ausente fica no tenant e nunca abre `/internal`; 0 skeleton infinito |
| RF-02 | Health 200 => connected; 503 => offline; rejeição => offline | Badge preso em connected quando o backend está down | Navbar não montada: prova unitária registrada, sem smoke falso |
| RF-03 | PATCH sem saldo; linha exibida vem da resposta; saldo após escrita conferido no backend | Duas autoridades de saldo ou saldo negativo persistido | Remover helpers não quebra `todayLocalISO` de `TransferModal` |
| RF-04 | Itens válidos parseiam; envelope v1 exato | Campo de dono/extra aceito | Schema existente byte-a-byte no diff |
| RF-05 | A vê só A na ordem; B vê só B | Regra de B vaza para A, ou erro com id/PII | Prioridades empatadas ordenam por keyword e id; `sub` não-UUID => 404 fixo |
| RF-06 | 017 aplica 2× sem erro; colunas/índice/policy/ACL conferem | FK para `public.*`, dado semeado, policy sem `FORCE` ou grant de escrita indevido | Banco não migrado: criação é idempotente e guardada |
| RF-07 | Regras carregadas alimentam o staging como antes | Hook falha e staging inventa regra, ou aplica regra de outro dono | Erro de rede => fallback vazio honesto, sem quebrar a página |
| RF-08 | Grep do specifier vazio; lib e dependência fora; suíte verde | Mock órfão quebra resolução, ou dependência sai com importador | `types/supabase.ts` sobrevive com 5 importadores e registro de fatia própria |
| RF-09 | Bloqueio registrado com dono; 0 dado copiado | Backfill executado sem autorização, número inventado ou FK cross-schema | Autorizado: contagem legada igual à migrada e órfãs listadas; reexecução sem duplicar |
| RF-10 | Env confirma ou refuta o mapeamento, registrado mascarado | Afirmar 55432/55322 como fato sem env, ou vazar DSN | Divergência do esperado vira achado registrado, não ajuste silencioso |
| RF-11 | Fluxo completo, 0 401 em página limpa, console limpo, 2º dono sem cruzamento | Qualquer elo do fluxo falha, console sujo ou dado cruzado | Navbar sem tela: registrar N-01; 375/1280 sem quebra |
| NFR-01 | Domínio puro; só `public/` expõe | Import de Nest/Drizzle/`pg`/SQL/Supabase no domínio | Port único para PG |
| NFR-02 | Dono do token; erros só com rótulo; segredo fora do bundle | Anon key/service_role no bundle, PII em erro, regra sem filtro de dono | 400 de campo extra antes de qualquer query |
| NFR-03 | Handoff com D-06 BLOQUEADO, E2 aberto, inferências rotuladas | Frase de isolamento em produção ou golden afirmado | Fixture descartável limpa |
| NFR-04 | Suítes e checks verdes após execução real | Resultado reivindicado sem execução ou FAIL omitido | ADR-01 destravado por esta SPEC/TASKS; RESEARCH já com fontes |

### 8.3 Aceite executável (comando + saída esperada)

> **Nenhum comando de RF/NFR foi executado neste batch.** Os comandos são critérios de aceite da fatia. Arquivos ainda inexistentes são alvos planejados, não fatos.

| Req. | Comando | Saída esperada (após execução pelos agentes responsáveis) |
|---|---|---|
| RF-01 | `npm run test:run -- frontend/src/routes/guards.test.tsx frontend/src/routes/guards-super-admin-redirect.spec.tsx` (raiz) + `grep -n "@/lib/supabase" frontend/src/routes/guards.tsx` | specs verdes com 3 papéis e troca A/B/C; grep vazio |
| RF-02 | `npm run test:run -- frontend/src/components/layout/__tests__/navbar.spec.tsx` (raiz) + grep de `tenants`/`@/lib/supabase` em `Navbar.tsx` | 200/503/rejeição mapeados; grep vazio |
| RF-03 | `npm run test:run -- frontend/src/modules/accounts/service/__tests__/accounts-recalc-guard.spec.ts` (raiz) + `npm run test:run -- apps/cliente/test/accounts-recalc-source.spec.ts apps/cliente/test/transactions-write-recalc.spec.ts apps/cliente/test/ofx-recalc.spec.ts` (backend) | PATCH sem saldo; saldo idêntico após create/update/transfer/OFX; grep de recalc no frontend vazio |
| RF-04 | `npm run test:run -- libs/shared-contracts/src/v1/__tests__/rules-contract.spec.ts` (backend) + `git diff -- backend/libs/shared-contracts/src/v1/index.ts` | parse v1 ok, dono/extra rejeitado nomeando, diff só adições |
| RF-05 | `npm run test:run -- apps/cliente/test/rules.spec.ts apps/cliente/test/rules-boundary.spec.ts` (backend, PG real) | A/B isolados, ordem determinística, 400 nomeando, fronteira verde |
| RF-06 | `npm run test:run -- apps/cliente/test/rules-migration.spec.ts` (backend, PG real) + `git diff -- backend/migrations/001..016 supabase/migrations` | 017 aplicada 2× idempotente; colunas/índice/policy/ACL; diff vazio |
| RF-07 | `npm run test:run -- frontend/src/modules/accounts/hooks/__tests__/useOfxLegacyRules.spec.ts frontend/src/modules/accounts/hooks/__tests__/useOfxLookups.spec.ts` (raiz) | hook chama v1, mapeia categoria, erro => vazio; staging igual |
| RF-08 | `grep -rn "@/lib/supabase" frontend/src` + `ls frontend/src/lib/supabase*.ts 2>/dev/null` + `npm run typecheck` + `npm run test:run` (raiz) | grep e glob vazios; dependência ausente; typecheck/suíte verdes |
| RF-09 | Leitura do registro de autorização Q-02 + relatório de contagem/paridade em staging | Bloqueado sem autorização: registro com dono e 0 linha copiada; autorizado: contagem por dono igual e órfãs listadas |
| RF-10 | Checagem em runtime das variáveis de conexão, mascarada (host/porta/papel; nunca senha) | Mapeamento registrado; 55432/55322 confirmados ou refutados, nunca afirmados antes |
| RF-11 | `bash scripts/start-dev.sh` + browser real 375/1280 + 2 donos | Fluxo completo; 0 401 em página limpa; console limpo; 0 dado cruzado; Navbar unitária se órfã |
| NFR-01 | `grep -rn "@nestjs\|drizzle\|from 'pg'\|SQL\|supabase" backend/apps/cliente/src/rules/domain/` + spec de fronteira | 0 import proibido |
| NFR-02 | `grep -rni "service_role\|VITE_SUPABASE\|request.jwt\|set_config" frontend/src backend/apps/cliente/src/rules/` revisado + varredura de bundle/logs | 0 segredo/anon key no caminho migrado; 0 PII; dono só do token |
| NFR-03 | Leitura do handoff + `git diff` em config/policy de produção | D-06 BLOQUEADO, E2 aberto e inferências rotuladas; 0 afirmação de produção |
| NFR-04 | `node .agents/skills/adr-authoring/scripts/check-adr.mjs <ADR.md>` + `runPrdChecks` canônico + backend `npm run test:run`/`test:gate`/`typecheck`/`build` + raiz `npm run test:run`/`typecheck`/`check:internal` | 37/37; `ok=true` PRD-01/ADR-01/ADR-02 PASS; suítes 0 falhas **após execução** |

### 8.4 Rastreabilidade SPEC → TASKS

| Requisito da SPEC | Task ID em `TASKS.md` | Seção da task |
|---|---|---|
| RF-01 | RF-01 | `### RF-01 — Guard de rotas sem Supabase, papel de /auth/me e branch super_admin` |
| RF-02 | RF-02 | `### RF-02 — Navbar por GET /health público, sem tenants e sem Supabase` |
| RF-03 | RF-03 | `### RF-03 — Remover recalc e escrita de saldo do cliente, reescrevendo os specs` |
| RF-04 | RF-04 | `### RF-04 — Contrato v1 aditivo de regras: ruleItem e ruleListEnvelope` |
| RF-05 | RF-05 | `### RF-05 — Módulo rules: GET /rules por dono, ordem determinística e fronteira` |
| RF-06 | RF-06 | `### RF-06 — DDL aditiva 017_cliente_rules.sql, schema Drizzle e guard de teste` |
| RF-07 | RF-07 | `### RF-07 — Hook de OFX via GET /rules e staging com as mesmas regras` |
| RF-08 | RF-08 | `### RF-08 — Poda de lib, cookie-storage, dependência e mocks órfãos` |
| RF-09 | RF-09 | `### RF-09 — Backfill declarado public.rules -> cliente.rules (bloqueado por HITL)` |
| RF-10 | RF-10 | `### RF-10 — Confirmar topologia PG via env, sem afirmar 55432/55322` |
| RF-11 | RF-11 | `### RF-11 — Smoke: login, transações, OFX, saldo, navbar paper e 2º dono` |
| NFR-01 | NFR-01 | `### NFR-01 — Fronteira do módulo rules e teste de arquitetura` |
| NFR-02 | NFR-02 | `### NFR-02 — Segurança: dono, contrato estrito, segredo e PII` |
| NFR-03 | NFR-03 | `### NFR-03 — Afirmação limitada: D-06 BLOQUEADO, E2 aberto e inferências` |
| NFR-04 | NFR-04 | `### NFR-04 — Gates, evidência e rastreabilidade` |

> **1:1 estrito**: 15 requisitos (`RF-01..RF-11` + `NFR-01..NFR-04`) ↔ 15 IDs na tabela de sprint ↔ 15 seções `### <ID> — <título>` no `TASKS.md`. RF-01..RF-03 são os consumidores do guard/status/saldo; RF-04..RF-07 são a regra nova; RF-08 é a poda depois das substitutas; RF-09 é bloqueada por HITL; RF-10 é a correção da inferência; RF-11 é o smoke. Mapeamento ao PRD: RF-01->RF-01/M4; RF-02->RF-02/M5; RF-03->RF-03/M6; RF-04..RF-07->RF-04/M7/M8; RF-08->RF-05/M1..M3; RF-09->D-05/§14; RF-10->PRE-11/NFR-05; RF-11->M10; NFR-01..04->NFR-01..05.

---

## 9. Test Strategy

| Camada | O que cobre | Comando canônico | Gate |
|---|---|---|---|
| Guard | 3 papéis, papel ausente, troca A/B/C, 0 Supabase | `npm run test:run -- frontend/src/routes/guards.test.tsx frontend/src/routes/guards-super-admin-redirect.spec.tsx` (raiz) | RF-01 |
| Navbar | health 200/503/rejeição, badge, 0 tenants | `npm run test:run -- frontend/src/components/layout/__tests__/navbar.spec.tsx` (raiz) | RF-02 |
| Recalc removido | PATCH sem saldo, linha da resposta, helpers ausentes | `npm run test:run -- frontend/src/modules/accounts/service/__tests__/accounts-recalc-guard.spec.ts` (raiz) | RF-03 |
| Saldo no servidor | create/update/transfer/OFX mantêm saldo igual e recusam negativo | `npm run test:run -- apps/cliente/test/accounts-recalc-source.spec.ts apps/cliente/test/transactions-write-recalc.spec.ts apps/cliente/test/ofx-recalc.spec.ts` (backend, PG real) | RF-03 |
| Contrato rules | parse v1, proibidos nomeados, imutabilidade de existentes | `npm run test:run -- libs/shared-contracts/src/v1/__tests__/rules-contract.spec.ts` (backend) | RF-04 |
| Módulo rules | A/B isolados, ordem, 400, 401, 404 fixo, fronteira | `npm run test:run -- apps/cliente/test/rules.spec.ts apps/cliente/test/rules-boundary.spec.ts` (backend, PG real) | RF-05, NFR-01 |
| Migration 017 | idempotência, colunas, índice, RLS, policy, ACL, sem FK cross-schema | `npm run test:run -- apps/cliente/test/rules-migration.spec.ts` (backend, PG real) | RF-06 |
| Hook frontend | v1 parse, mapeamento, fallback, staging | `npm run test:run -- frontend/src/modules/accounts/hooks/__tests__/useOfxLegacyRules.spec.ts frontend/src/modules/accounts/hooks/__tests__/useOfxLookups.spec.ts` (raiz) | RF-07 |
| Poda | grep/glob/package/suite/typecheck | comandos de §8.3 RF-08 | RF-05 do PRD, RF-08 |
| Backfill | bloqueio com dono; paridade quando autorizado | registro Q-02 + contagem no legado/staging | RF-09 |
| Topologia | env mascarado, mapeamento registrado | checagem em runtime, sem DSN | RF-10 |
| Smoke | fluxo completo, 375/1280, 2º dono, console, 401 | `bash scripts/start-dev.sh` + browser real | RF-11 |
| Segurança | bundle/log/erro, dono, 0 PII | varreduras de §8.3 NFR-02 | NFR-02 |
| Linguagem | D-06 BLOQUEADO, E2 aberto, inferências | revisão de handoff + diff | NFR-03 |
| Gates | suíte, gate, typecheck, build, internal, estruturais | backend `npm run test:run`/`test:gate`/`typecheck`/`build`; raiz `npm run test:run`/`typecheck`/`check:internal` | NFR-04 |

**Ordem obrigatória por ticket**: escrever o teste (falhando ou congelando o comportamento atual) -> só então tocar em implementação, contrato, migration ou deleção. Saldo e regras só se provam com PG real, 2 donos e fixtures descartáveis; fake de pool não reproduz lock, policy nem transação. Nenhum resultado é reivindicado como PASS neste batch.

---

## 10. Fora desta especificação

Remoção de `supabase/`, migrations legadas ou dados; topologia, grants, RLS, deploy ou afirmação de isolamento em produção; MFA nova e recuperação/troca de senha; remoção de `VITE_SUPABASE_*` ou config de deploy sem novo PICCO; tela/componente novo de UI; escrita direta no Supabase como atalho; claim forjada ou `service_role` no frontend; CRUD/UI de regras (só leitura nesta fatia); FK cross-schema e FK de categorias antes de Q-02; backfill executado sem autorização; tipos `Database` de Supabase (fatia própria Q-03); destino final de Navbar/Footer órfãs (Q-08); edição de `AGENTS.md`, `.agents/rules/**`, `.agents/schemas/**`, `.agents/agents/**`, `opencode.json` ou `harness.config.json`; código, config, estado, Jira, branch real, commit, PR ou merge neste batch; D-06 golden formal, D-07 release e E2. Divergências do RESEARCH são **declaradas**, não corrigidas por edição de artefato alheio.

---

## 11. Delta Specs

**N/A — com motivo**: nenhum documento vivo (`.agents/rules/**`, `AGENTS.md`, `opencode.json`, `harness.config.json`) é alterado. A decisão está em `ADR.md`; este batch escreve `SPEC.md`/`TASKS.md` no diretório do ADR.

| Documento | ADDED | MODIFIED | REMOVED |
|---|---|---|---|
| `AGENTS.md` | 0 | 0 | 0 |
| `.agents/rules/**` | 0 | 0 | 0 |

---

## 12. spec-gate — relatório item a item

| # | Item (`asserts/spec-gate.md`) | Veredito | Justificativa |
|---|---|---|---|
| 1.1 | ADRs | ✅ | §1 registra ADR-001 desta fatia (7 linhas), ADR-001 invite/edge-auth/auth/reads/writes como dependências, RESEARCH como insumo não aprovador e decisões HITL D-02..D-05; fontes `ADR.md` §4/§8 e `RESEARCH.md` §0/§5-§8. |
| 1.2 | DDD Modular | ✅ | §2/§5 separam contrato v1, controller HTTP, aplicação, domínio puro e adapter PG do módulo `rules`; legado congelado; fronteira em NFR-01. |
| 1.3 | Segurança/IAM | ✅ | §3/§4: dono de `Principal.sub`, `AuthGuard`, `strictObject`, RLS mais filtro explícito, 0 claim forjada, 0 segredo no bundle, erro sem PII, E2 aberto, D-06 BLOQUEADO. `@HasPermission` não existe no stack; equivalente rastreado em RF-05/NFR-02. |
| 2.1 | ERD | ✅ | §5.1 com `credenciais`, `categories`, `rules`, `public.rules` legado e relação de categoria pendente de Q-02. |
| 2.2 | Event Registry | N/A — sem evento/fila/outbox/Edge nova nesta fatia | Motivo em §6; integração é HTTP síncrona e remoção de cliente. |
| 2.3 | Migrations (Java) | N/A — destino TypeScript/Nest + SQL versionado | DDL em `backend/migrations/017_cliente_rules.sql` (planejada, §5.2), sem Flyway/Liquibase e sem migration escrita neste batch. |
| 3.1 | Invariantes de entidade | ✅ | §7.1 traz guard, janela, saldo, contrato, isolamento, ordem, DDL, poda, tipos, topologia, backfill e cookie, cada um com verificação executável. |
| 3.2 | Invariantes de workflow | ✅ | §7.2 define substituta antes da deleção, TDD, HITL, interface congelada, fail-closed, rollback aditivo e divergências declaradas. |
| 3.3 | Test Strategy | ✅ | §9 com camadas e comandos; §8.3 com comando mais saída por requisito; smoke e varreduras; ordem TDD; nenhum resultado reivindicado. |
| 4.1 | Single File | ✅ | Especificação coesa em `SPEC.md`; `TASKS.md` é artefato separado por contrato do compilador. |
| 4.2 | Domínio claro | ✅ | §2 identifica remoção do cliente Supabase no app `cliente` e a borda Nest `rules`, com `supabase/`, produção, MFA e UI fora. |

**Cálculo**: aplicáveis = 11 − 2 N/A = **9**; atendidos = **9**; `score = 9/9 × 100 = 100%`. Gaps: **nenhum** (0 🔴/🟠/🟡/🟢). Os 2 N/A têm motivo escrito no próprio item. O check estrutural `runPrdChecks` é relatado no handoff e **não** substitui prova de requisito.

---

## 13. Fontes, premissas e inferências

### 13.1 Fontes locais verificadas (2026-12-16)

| # | Fonte local | Afirmação usada |
|---|---|---|
| L1 | `ADR.md` deste diretório (§1–§15) | Decisão D-02..D-05, interface congelada, desvios, perguntas e confirmação executável. |
| L2 | `PRD.md:17-35,85-115,121-136,140-153,252-277,318-324` | Contexto, M1..M10, PRE-01..PRE-12, RF/NFR, fora de escopo, segurança, decisões e §16. |
| L3 | `RESEARCH.md` §0–§15 (504 linhas) | Pareceres, inventário, lacunas, alternativas, riscos, premissas e handoff. |
| L4 | `frontend/src/routes/guards.tsx:1-186`; `store/auth-store.ts:1-142`; `session/session.ts:1-80` | Consumo Supabase do guard, papel do store e base de API. |
| L5 | `frontend/src/components/layout/Navbar.tsx:1-88`; `backend/apps/cliente/src/health/health.controller.ts:5-17` | Consulta a `tenants` e health público real. |
| L6 | `frontend/src/modules/accounts/service/accounts.service.ts:1-257`; `model/account.ts:37-89`; `TransferModal.tsx:25` | Recalc, helpers órfãos e única função ainda usada. |
| L7 | `frontend/src/modules/accounts/hooks/useOfxLegacyRules.ts:1-32`; `useOfxLookups.ts:1-46`; `useImportStaging.ts:69-70`; `lib/rules/applyRules.ts:1-29` | Fonte legada de regras, consumidores e aplicação pura no staging. |
| L8 | `frontend/src/lib/supabase.ts:1-21`; `supabase-env.ts:1-63`; `supabase-cookie-storage.ts:1-189`; `package.json:31`; `frontend/docs/debt-files.json:21` | Libs, dependência e cookie-storage sem importador. |
| L9 | `backend/apps/cliente/src/accounts/{accounts.controller,accounts.service,accounts.schema,accounts.module}.ts`; `transactions/transactions.service.ts:119-196,490-557`; `auth/{auth.controller,auth.guard,token-verifier}.ts`; `categories/{categories.controller,categories.service,categories.schema,categories.module}.ts` | Molde de módulo do app cliente, autoridade de saldo, guard e dono. |
| L10 | `backend/migrations/001_cliente_auth.sql:18-23`; `005_cliente_transactions_escrita.sql:9-24`; `009_cliente_ofx.sql:8-31`; listagem `001..016` | DDL aditiva, RLS/policy, grants e numeração livre da `017`. |
| L11 | `backend/libs/shared-contracts/src/v1/index.ts:9-24,84-97,334-343,690-722`; `frontend/src/contract/v1.ts:1-60` | Envelope, `me`, categorias, OFX e reexport do contrato. |
| L12 | `backend/apps/cliente/test/support/migrate.ts:37-64,172-271`; `accounts-recalc-source.spec.ts`; `budgets-migration.spec.ts` | Guard de migration por hash, IT com PG real e asserções de DDL. |
| L13 | `frontend/src/modules/accounts/service/__tests__/accounts-recalc-guard.spec.ts`; `modules/accounts/hooks/__tests__/useOfxLegacyRules.spec.ts`; `routes/guards.test.tsx`; `routes/guards-super-admin-redirect.spec.tsx`; `internal/data/internal-client-real-client.spec.ts:9-20` | Specs a reescrever e o que eles afirmam hoje. |
| L14 | `.spec/prd/control-plane-admin-invite-nest/ADRs/ADR-001-invite-borda/{SPEC,TASKS}.md` | Formato de gates auditados, rastreabilidade 1:1, BDD/TDD/DoD. |
| L15 | Jira `AF-13` (Development Ready) | Estado citado, sem escrita neste batch. |

### 13.2 Premissas abertas, afirmações e inferências

- **P-04 (topologia PG)**: `CLIENTE_DATABASE_URL` aponta para 55432 e o Supabase local escuta 55322 é **INFERÊNCIA** de configs versionadas mais `ss -ltn`; `.env.local` não foi lido. RF-10 confirma em runtime; nenhuma frase desta SPEC afirma o par como fato.
- **P-01/Q-01 (super_admin)**: o papel do app cliente só existe hoje em `profiles.role` é INFERÊNCIA por grep/seed; não auditado em dados. O branch é mantido inerte; nenhuma semente nova.
- **P-02 (papel suficiente)**: `cliente.credenciais.role` basta para o guard não foi validado com dados; o contrato `/auth/me` é a fonte.
- **P-03/Q-02 (backfill)**: as regras legadas podem ser exportadas e casadas com categorias do Nest não foi validado; sem autorização, contagem e paridade, o backfill não executa.
- **P-05 (recalc)**: nenhum consumidor de produção do recalc do cliente foi validado por grep em 2026-12-16; repetir no PR.
- **P-06/N-01 (Navbar)**: Navbar e Footer são órfãs, observado por grep; a prova de RF-02 fica unitária até Q-08.
- **N-02 (tipos)**: `types/supabase.ts` sobrevive com 5 importadores; sai em fatia própria (Q-03), não nesta.
- **D-06**: golden BLOQUEADO sem baseline; **E2** aberto. Nenhuma paridade formal ou isolamento em produção é afirmado.
