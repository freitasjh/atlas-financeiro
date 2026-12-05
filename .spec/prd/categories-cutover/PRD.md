# PRD — Cutover de `categories`: frontend consome a borda Nest

> **prd-id**: `categories-cutover` · casa em `.spec/prd/categories-cutover/` · **Jira**: `AF-1` (Backlog)
> **Dono da aprovação**: humano (§16) · **Status do portão**: aprovado em 2026-12-05 · **Jira**: AF-1 (Backlog)
> **Escopo de escrita**: somente este PRD. RESEARCH, ADR-INDEX, ADR, SPEC, TASKS e código não são criados aqui.
> **Idioma**: pt_BR · **Data**: 2026-12-05
> **Regra que governa a fatia**: backend só conta como entregue quando o frontend consome e o fluxo é testado na tela (`brain: regras/global/global/backend-exige-frontend-integrado`, 2026-12-05; `regras/global/global/checklist-fechamento-fatia-migracao`).

## 1. Problema [obrigatória]

- Status: proposed
- Decisor: humano — direção decidida em 2026-12-05, aprovação formal pendente em §16
- Aprovador: humano — não preenchido, ver §16
- Data: 2026-12-05
- Release alvo: a definir
- Fontes: decisão humana 2026-12-05 (orquestrador); fontes locais com `arquivo:linha` abaixo; brain `regras/global/global/backend-exige-frontend-integrado` e `regras/global/global/smoke-browser-obrigatorio` (2026-12-05)

Backend `categories` pronto e verificado, frontend ainda no Supabase. Evidência: 5 rotas no `CategoriesController` (`backend/apps/cliente/src/categories/categories.controller.ts:33-89`), migration `002_cliente_categories.sql:7-30`, suíte backend 18/18 requisitos `proven` (`.spec/archive/20261204-prd-migracao-fatia-2/ADRs/ADR-001-categories-borda/VERIFY.md:3-4,25-47`). Do outro lado, `categories.service.ts:1-2,54-63` lê `supabase.from('categories')`, `categories.store.ts:8` importa esse service e `CategoriesScreen.tsx:9-14,30-41` usa as contagens legadas. Cliente HTTP `v1` existe, mas está em sombra por decisão explícita (`frontend/src/modules/categories/service/categories.http.ts:17-22`) e duas guardas proíbem a fiação (`categories-shadow.spec.ts:45-65`; `categories-consumers.spec.ts:33-84`). O VERIFY registra o corte: "Cutover não executado — store/tela e 4 consumidores no legado" (`VERIFY.md:82`).

Console 401 de categorias: afirmado pelo orquestrador em 2026-12-05; **sem artefato local de console anexado a este PRD**. Mecanismo corroborado por inferência: `categories.service.ts:30-35` obtém identidade de `supabase.auth.getUser()`, e a regra do brain registra que login Nest não cria sessão Supabase (R1), já causa de falha equivalente em `accounts` em 2026-12-05. Não reivindico medição de browser neste documento.

> E1 — resultado desejado? Tela de categorias listar, criar, editar e excluir via Nest, com zero `supabase.from('categories')` em store/tela. Respondido pelo orquestrador em 2026-12-05 (§2, §6).
> E2 — cliente afetado? Admin do tenant na tela de categorias; usuários de accounts/OFX; budgets, cards, transactions e dashboard como efeito colateral do store compartilhado. Respondido pelo orquestrador em 2026-12-05 (§4, §8).

> ❓ Validação: a dor existe hoje e dói o bastante para justificar a mudança? (sim — `VERIFY.md:82` e guardas em sombra)

## 2. Objetivo [obrigatória]

Fiar a tela de categorias ao cliente HTTP `v1` já existente, com fachada preservando a API pública, hooks de accounts migrados para a lista `GET /categories`, guardas de sombra substituídas por guardas de cutover e smoke na UI. Resultado observável: mutações da tela passam pelo Bearer do Nest; nenhum `supabase.from('categories')` em store/tela/fachada/hooks migrados; lista vazia é resultado declarado, não erro.

- Métrica de sucesso: 5 chamadas `supabase.from('categories')` em `categories.service.ts:39,57,71,94,115` → 0 em store/tela/fachada após o cutover; detalhe em §5.
- Sinal de rollback: 401 persistente de categorias na tela, 4xx/5xx em mutação ou regressão em qualquer consumidor fora do escopo → desfazer a fiação da fachada e voltar o store ao service legado, sem apagar a substituta; prazo: imediato ao smoke, antes do PR.

> ❓ Validação: o objetivo é mensurável e não descreve a solução? (sim — limiares em §5, comandos em §9)

## 3. Contexto e evidências

- PR #11 mergeou ADR-001 (`develop@5bbedae`) como **decisão e prova local**; o ADR congelou o contrato e declarou cutover fora de escopo (`.spec/archive/20261204-prd-migracao-fatia-2/ADR-INDEX.md:7`; `ADRs/ADR-001-categories-borda/ADR.md:13,107,195`).
- Delta desde PR #11: (a) borda implementada e verificada, 18/18 `proven` (`VERIFY.md:3-4,25-47`); (b) cliente HTTP em sombra com as 5 operações e mapeamento 400/401/404/409/503 (`categories.http.ts:94-157`; `categories.http.spec.ts:85-256`); (c) guardas proibindo fiação (`categories-shadow.spec.ts:6-9,45-65`; `categories-consumers.spec.ts:6-10,33-84`); (d) padrão de cutover já executado em accounts (PR #21, merge `87e6e91`, `accounts.service.ts:37-58`) e transactions (PR #23, merge `72603b1`, `transactions.service.ts:1-23`); (e) regra anti-recorrência registrada no brain em 2026-12-05, após accounts e transactions entregarem backend sem tela fiada.
- Inventário congelado: 8 chamadas em 4 arquivos; 5 em `categories.service.ts`, 1 em `useCategoryNames.ts:15`, 1 em `useOfxLookups.ts:26-27`, 1 em `credit-cards.service.ts` (`categories-consumers.spec.ts:6-10,33-84`). Consumidores do store: budgets, transactions e a própria tela (`categories-consumers.spec.ts:53-64`).
- `cliente.categories` nasce sem linhas: "0 dado migrado" e "esta migration NÃO copia linhas" (`backend/migrations/002_cliente_categories.sql:2,4`); o limite está registrado em `ADR.md:107`.
- Contrato `v1` não tem endpoint de contagem em lote; a leitura unitária é `GET /categories/:id/usage` (`categories.controller.ts:47-56`; `categories.http.ts:21-22,127-132`), e `503 usage-source-missing` é fail-closed (`VERIFY.md:76`; `categories.http.ts:53-66,110-116`).

**Hipóteses de valor (C4 — cada uma com refutação observável):**

| ID | Hipótese | Refutação observável | Fonte |
|---|---|---|---|
| H1 | Fiar no Nest remove o 401 de categorias no console | Smoke na tela ainda registra 401 de categorias após login Nest | afirmado pelo orquestrador 2026-12-05; mecanismo inferido de `categories.service.ts:30-35` |
| H2 | Tela passa a listar/criar/editar/excluir via contrato `v1` | Store/tela seguem importando Supabase, ou alguma mutação falha no smoke | `categories.http.ts:120-157`; `categories.store.ts:8` |
| H3 | Trocar a origem do store não quebra os consumidores fora do escopo | Budgets, cards, transactions ou dashboard apresentam erro de load após o cutover | `categories-consumers.spec.ts:53-84` |
| H4 | Lista vazia é aceitável como resultado declarado | Usuário recebe erro de load onde deveria ver empty state | `002_cliente_categories.sql:2,4`; `CategoriesScreen.tsx:117-118` |

> ❓ Validação: toda oportunidade cita fonte com data? (sim — §4; item de console marcado como afirmado/inferido)

## 4. Público e impacto

- Admin do tenant: tela de categorias; mesmos fluxos, origem de dados trocada.
- Usuários de accounts/OFX: `useCategoryNames.ts:15` e `useOfxLookups.ts:26-27` hoje leem categorias sem filtro explícito, dependentes de RLS; passam a ler a lista filtrada pelo dono do token.
- Times de budgets, credit-cards, transactions e dashboard: fora do escopo de migração, mas consomem o store compartilhado (`categories-consumers.spec.ts:53-84`) — impacto de regressão a conter.
- Negócio: 0 receita nova; risco é regressão funcional e repetir o furo de "backend pronto, tela no legado" (`brain: regras/global/global/checklist-fechamento-fatia-migracao`, 2026-12-05).

| Oportunidade | Fonte | Data | Sinal observado |
|---|---|---|---|
| Tela de categorias para de depender de sessão Supabase | `frontend/src/modules/categories/service/categories.service.ts:1,30-35` | 2026-12-05 | Service obtém usuário via `supabase.auth.getUser()` |
| Backend já serve CRUD e uso | `.spec/archive/20261204-prd-migracao-fatia-2/ADRs/ADR-001-categories-borda/VERIFY.md:3-4,25-47` | 2026-12-04 | 18/18 requisitos `proven` |
| Fiação hoje bloqueada por guarda | `frontend/src/modules/categories/service/categories-shadow.spec.ts:45-65` | 2026-12-05 | Teste falha se store/tela importarem `categories.http` |
| Padrão de cutover já existe no repo | `frontend/src/modules/accounts/service/accounts.service.ts:37-58`; `frontend/src/modules/transactions/service/transactions.service.ts:1-23` | 2026-12-05 | PRs #21 e #23 mergeados |
| Tabela Nest sem dados de origem | `backend/migrations/002_cliente_categories.sql:2,4` | 2026-12-04 | Migration não copia linhas |

## 5. Métricas de sucesso [obrigatória]

| Métrica | Baseline | Fonte | Janela | Meta | Dono | Como medir |
|---|---|---|---|---|---|---|
| `supabase.from('categories')` em store/tela/fachada | 5 chamadas em `categories.service.ts:39,57,71,94,115` | `categories.service.ts:39,57,71,94,115` | após o cutover | 0 chamadas | frontend-engineer | varrer os 3 paths com busca literal e revisar o diff do facade |
| Guardas proibindo fiação | 2 arquivos (`categories-shadow.spec.ts:45-65`; `categories-consumers.spec.ts:33-84`) | arquivos citados | até o PR do cutover | 0 proibindo; 2 substitutas de cutover | frontend-engineer | rodar `npm run test:run` e ler os dois specs |
| Operações da tela via `v1` | 0 na tela (`categories.store.ts:8`) | `categories.store.ts:8`; `categories.http.ts:120-157` | smoke na tela | 5 operações pelo client HTTP | frontend-engineer | observar rede no browser durante listar/criar/editar/excluir e uso |
| 401 de categorias no console | afirmado pelo orquestrador 2026-12-05, sem artefato local | AFIRMADO 2026-12-05 | smoke na tela | 0 ocorrências | qa-engineer | ler console e aba de rede durante o smoke da tela |
| Hooks de accounts migrados | 2 hooks no Supabase (`useCategoryNames.ts:15`; `useOfxLookups.ts:26-27`) | arquivos citados | até o PR do cutover | 2 lendo `GET /categories` | frontend-engineer | varrer os 2 hooks e conferir o mapa de nomes no smoke de OFX |
| Consumidores fora do escopo | 4 consumidores no legado (`categories-consumers.spec.ts:53-84`) | arquivo citado | smoke do cutover | 0 regressões de load | qa-engineer | abrir budgets, cards, transactions e dashboard após o cutover |
| Empty state declarado | tabela `cliente.categories` sem linhas por migration | `002_cliente_categories.sql:2,4` | primeiro carregamento | UI em empty, sem erro de load | frontend-engineer | smoke com a tabela vazia e checar `CategoriesScreen.tsx:117-118` |

> ❓ Validação: ao menos uma métrica tem a coluna "como medir" preenchida? (sim — todas)

**Ledger de premissas (C2):**

| ID | Premissa | Categoria | Teste | Critério de parada | Responsável | Status |
|---|---|---|---|---|---|---|
| PRE-01 | Bordal Nest de categories está implementada e testada | técnica | ler controller, migration e VERIFY | falta de rota ou veredito ≥ 1 requisito não provado | engineer | validada — `VERIFY.md:3-4,25-47` |
| PRE-02 | Store e tela hoje consomem Supabase | observada | ler imports | qualquer import HTTP já presente | product-manager | validada — `categories.store.ts:8`; `CategoriesScreen.tsx:9-14` |
| PRE-03 | Guardas impedem a fiação | observada | rodar os 2 specs | guarda removida sem substituta | frontend-engineer | validada — `categories-shadow.spec.ts:45-65` |
| PRE-04 | `cliente.categories` nasce vazia | técnica | ler migration e ADR | backfill executado na fatia | product-manager | validada — `002_cliente_categories.sql:2,4` |
| PRE-05 | 401 no console vem da ausência de sessão Supabase após login Nest | técnica | reproduzir no browser com DevTools | outro código de erro medido | qa-engineer | aberta — inferência; sem artefato local |
| PRE-06 | Lista `GET /categories` cobre os lookups de nome dos 2 hooks | técnica | conferir projeção `id`/`name` no contrato `v1` | hook precisar de campo fora da lista | engineer | aberta — `categories.http.ts:184-192` |
| PRE-07 | Fonte de uso para exclusão existe no `CLIENTE_DB` | técnica | checar `cliente.transactions` no ambiente | 503 `usage-source-missing` no smoke | engineer | aberta — `VERIFY.md:76` |

## 6. Escopo [obrigatória]

Entra: fiar `categories.http.ts` no store e na tela via fachada `categories.service.ts` preservando assinaturas; migrar `useCategoryNames` e `useOfxLookups` para `GET /categories`; substituir as duas guardas de sombra por guardas de cutover; mapear 400/401/404/409/503 na apresentação; testar a tela no browser; declarar empty state e lista vazia como resultado esperado.

| ID | História | Critério observável | Prioridade | Motivo | Origem | Risco |
|---|---|---|---|---|---|---|
| RF-01 | Admin precisa que a tela de categorias use a borda Nest para parar de depender da sessão Supabase | Store e tela não importam Supabase; façade reexporta o client `v1` | Alta — humano 2026-12-05; dado: `VERIFY.md:82` e `categories.store.ts:8` | desfaz o furo registrado no brain | decisão humana 2026-12-05; `categories.http.ts:120-157` | store é compartilhado com 4 consumidores |
| RF-02 | Time precisa preservar a API pública da fachada para não tocar consumidores fora do escopo | Nomes, assinaturas e retornos seguem idênticos; 0 import alterado fora do módulo | Alta — humano 2026-12-05; dado: padrão PR #23 em `transactions.service.ts:1-23` | limita raio da mudança | padrão PR #23 | tipo `CategoryRow` legado pode atravessar a borda |
| RF-03 | Usuário de accounts/OFX precisa ver nomes de categoria sem sessão Supabase | 0 `supabase.from('categories')` nos 2 hooks; fallback vazio e `loaded` preservados | Média — orquestrador 2026-12-05; dado: `useCategoryNames.ts:15`, `useOfxLookups.ts:26` | remove 2 leituras sem filtro explícito | pedido do orquestrador §6 | lista não filtra por transação; conferir projeção |
| RF-04 | Time precisa que as guardas passem a provar o cutover em vez de proibi-lo | 2 specs substituídos afirmando o novo estado; 0 guarda proibindo fiação | Alta — humano 2026-12-05; dado: `categories-shadow.spec.ts:45-65` | evita guarda mentirosa | guardas atuais | exclusão sem substituta deixa o inventário desprotegido |
| RF-05 | Admin precisa ver erros 400/401/404/409/503 sem dado cru | Código legível por máquina preservado; 409 abre BlockedDialog; 401 vira `login-required`; sem PII | Alta — contrato congelado; dado: `categories.http.spec.ts:171-244` | semântica já testada no client | `categories.http.ts:94-118`; `SPEC.md:177-181` | 503 não pode virar contagem 0 |
| RF-06 | Admin precisa excluir categoria com contagem de uso honesta | Uso lido pelo contrato `v1`; 503 fail-closed; decisão sobre N+1 registrada no RESEARCH/ADR | Média — engineer a decidir; dado: `VERIFY.md:76,79` | sem endpoint de lote no contrato | `categories.controller.ts:47-56` | N+1 e `CategoryInUseError` duplicado |
| RF-07 | Time precisa de teste frontend verde do client, store e guardas | `npm run test:run` sobre o módulo categories com 0 falhas | Alta — regra do brain; dado: checklist item 4 (2026-12-05) | critério de fechamento da fatia | `brain: regras/global/global/checklist-fechamento-fatia-migracao` | suíte root pode expor dívida alheia |
| RF-08 | Admin precisa ver o efeito real na tela | Smoke browser: login → listar → criar → editar/excluir → efeito visível, sem 401 de categorias | Alta — regra do brain; dado: `smoke-browser-obrigatorio` (2026-12-05) | backend pronto não basta | `brain: regras/global/global/backend-exige-frontend-integrado` | falso positivo com fetch cru |

Decisões de produto que não viraram requisito: backfill de linhas (§14 Q-01) e afirmação de isolamento em produção (§14 Q-04) ficam fora; nenhum número de performance foi inventado.

> ❓ Validação: o escopo é fechado o bastante para caber em um ADR? (sim — RF-01..RF-08 e §7)

## 7. NÃO entra [obrigatória]

- Mudança no backend: controller, service, schema, migration ou contrato `v1`.
- Backfill `public.categories` → `cliente.categories`, trigger de 12 defaults, signup.
- `tenant_id`, `parent_id`, `is_system`, `icon_code`, `spending_limit_cents`.
- Cutover de budgets, credit-cards, transactions, dashboard e de `credit-cards.service.ts`.
- Novo endpoint de contagem em lote; invenção de rota `GET /categories/usage` inexistente no contrato.
- Afirmação de isolamento em produção enquanto E2 não for executado.
- Escrita de RESEARCH, ADR-INDEX, ADR, SPEC, TASKS, código ou deleção de arquivo legado sem substituta neste artefato.

> ❓ Validação: o que não entra está declarado, não inferido? (sim)

## 8. Riscos e mitigação

| Risco | Mitigação | Evidência |
|---|---|---|
| Tabela `cliente.categories` nasce vazia; usuário vê lista vazia | Empty state declarado em §2/§11; 0 erro de load no smoke | `002_cliente_categories.sql:2,4`; `ADR.md:107` |
| Consumidores esperam dados do legado e quebram com o store fiado | RF-02 preserva API; RF-07/RF-08 verificam budgets, cards, transactions e dashboard | `categories-consumers.spec.ts:53-84` |
| RLS/E2 não provado em produção | 0 afirmação de isolamento; E2 segue pré-condição de linguagem | `002_cliente_categories.sql:21-24`; `DECISAO-Q4.md:20`; `VERIFY.md:75` |
| 401 de categorias | Client usa `fetchWithAuth` com refresh e limpeza; smoke na tela, não fetch cru | `categories.http.ts:73-84,94-98`; `categories.http.spec.ts:172-190` |
| Fonte de uso ausente e N+1 na contagem | 503 fail-closed, nunca 0; decisão de N+1 registrada em RESEARCH/ADR, não inventada aqui | `VERIFY.md:76,79`; `categories.http.ts:127-132` |
| Guardas de sombra falham ao fiar | Substituição no mesmo PR, sem janela sem guarda | `categories-shadow.spec.ts:45-65`; `categories-consumers.spec.ts:33-84` |

- Desvios: Nenhum desvio. Autorização de cutover em 2026-12-05 é decisão nova registrada em §14, não alteração do ADR arquivado.

## 9. Requisitos e verificação [obrigatória]

Nenhum comando abaixo foi executado neste PRD. Comandos e saídas são critérios de aceite para a fatia, não resultado reivindicado.

| ID | Comando | Saída esperada | Dono | Status |
|---|---|---|---|---|
| RF-01 | `rg "supabase.from" frontend/src/modules/categories/store frontend/src/modules/categories/pages frontend/src/modules/categories/service/categories.service.ts` | 0 linhas nos 3 paths | frontend-engineer | a executar |
| RF-02 | `npm run test:run -- frontend/src/modules/categories` | 0 falhas; consumidores fora do módulo sem diff | frontend-engineer | a executar |
| RF-03 | `rg "supabase" frontend/src/modules/accounts/hooks/useCategoryNames.ts frontend/src/modules/accounts/hooks/useOfxLookups.ts` | 0 linhas | frontend-engineer | a executar |
| RF-04 | `npm run test:run -- frontend/src/modules/categories/service/categories-shadow.spec.ts frontend/src/modules/categories/service/categories-consumers.spec.ts` | 2 specs verdes no estado de cutover | frontend-engineer | a executar |
| RF-05 | `npm run test:run -- frontend/src/modules/categories/service/categories.http.spec.ts` | 0 falhas; casos 401/404/409/400/503 presentes | frontend-engineer | a executar |
| RF-06 | `npm run test:run -- frontend/src/modules/categories/pages` | 0 falhas; uso com 503 não renderiza 0 | frontend-engineer | a executar |
| RF-07 | `npm run test:run` | 0 falhas na suíte frontend | qa-engineer | a executar |
| RF-08 | `bash scripts/start-dev.sh` e smoke no browser na tela de categorias | login, listar, criar, editar e excluir com efeito visível; 0 401 de categorias | qa-engineer | a executar |
| NFR-01 | `npm run typecheck` e `npm run build` | exit 0 nos dois comandos | frontend-engineer | a executar |
| NFR-02 | `bash scripts/migrate-dev.sh` e smoke na UI, não fetch cru | tela carrega; empty state visível com a tabela vazia | qa-engineer | a executar |
| NFR-03 | `rg "user_id" backend/apps/cliente/src/categories frontend/src/modules/categories/service/categories.http.ts` | 0 `user_id` em payload; dono apenas por `Principal.sub`; 0 afirmação de isolamento no handoff | engineer | a executar |

- **NFR-01** — zero Supabase em store, tela, fachada e hooks migrados; build e typecheck limpos.
- **NFR-02** — smoke real no browser com a tela, seguindo `scripts/start-dev.sh` e `scripts/migrate-dev.sh`; smoke de API com fetch cru não substitui este.
- **NFR-03** — dono do token, 400/401/404/409/503 sem PII, 0 afirmação de isolamento em produção.

> ❓ Validação: todo RF tem critério observável? (sim — §6 e tabela acima)

## 10. Histórias BDD [obrigatória]

- Dado o backend `categories` pronto, Quando o store passa a usar a fachada do client `v1`, Então a tela lista, cria, edita e exclui sem `supabase.from('categories')` (`categories.store.ts:8`; `categories.http.ts:120-157`).
- Dado um admin logado via Nest, Quando a tela carrega categorias, Então a requisição leva Bearer de `fetchWithAuth` e nenhum 401 de categorias aparece no console (`categories.http.ts:73-84`).
- Dado um admin excluindo categoria com uso, Quando o servidor responde 409, Então o BlockedDialog mostra a contagem e a categoria permanece (`categories.http.ts:31-40,105-109`; `CategoriesScreen.tsx:88-105`).
- Dado um admin editando categoria, Quando o campo é rejeitado com 400, Então o campo é nomeado sem erro cru na UI (`categories.http.ts:42-51,99-103`).
- Dado um usuário de accounts/OFX, Quando os hooks carregam, Então nomes vêm de `GET /categories` e fallback vazio é mantido em caso de erro (`useCategoryNames.ts:15-29`; `useOfxLookups.ts:25-47`).
- Dado `cliente.categories` sem linhas, Quando a tela carrega, Então o empty state aparece e o status não é `error` (`002_cliente_categories.sql:2,4`; `CategoriesScreen.tsx:117-118`).
- Dado um consumidor fora do escopo, Quando o cutover acontece, Então budgets, cards, transactions e dashboard seguem carregando sem regressão (`categories-consumers.spec.ts:53-84`).

Registro formal de aprovação fica no §16; nenhuma aprovação foi dada neste artefato.
- Aprovado por: nenhum até 2026-12-05 — Dado o §16 pendente, Quando o owner aprovar, Então este campo recebe o nome dele
- Data: 2026-12-05 — Dado o registro do PRD, Quando a ata for lavrada, Então a data da aprovação é confirmada no §16

## 11. UX / experiência

Sem tela nova. `CategoriesScreen`, `CategoriesView`, dialogs e toolbar permanecem; muda a origem dos dados. Empty state é declarado e esperado na primeira carga, porque a migration não copia linhas (`002_cliente_categories.sql:2,4`). Manter loading/erro/retry atuais e chaves i18n (`CategoriesScreen.tsx:117-121`), BlockedDialog para 409 e toasts sem erro cru (`CategoriesScreen.tsx:60-105`). Restrição de acessibilidade preservada: alvo de toque ≥44px e tokens semânticos do DESIGN.md, sem hex em componente; verificar 375px e 1280px no smoke.

## 12. Dependências

- PR #11: ADR-001 merged em `develop@5bbedae` (`.spec/archive/20261204-prd-migracao-fatia-2/ADR-INDEX.md:7`); contrato `v1` congelado, sem mudança de backend.
- Padrão de integração: PR #21 (`accounts.service.ts:37-58`) e PR #23 (`transactions.service.ts:1-23`); PR #22 fechou sessão cliente (`git log --merges`, 2026-12-05).
- Cliente HTTP e specs já no repo (`categories.http.ts:17-193`; `categories.http.spec.ts:85-256`); guardas precisam ser substituídas no mesmo PR.
- Comandos do harness: `suiteFull` = `npm run test:gate && npm run build && npm run typecheck` (`harness.config.json:14`); `unit` = `npm run test:run` (`harness.config.json:15`).
- RESEARCH e parecer técnico do engineer são insumos posteriores; este PRD não cria ADR-INDEX nem ADR.
- E1 mede o mecanismo; E2 é pré-condição de afirmação, não de código (`DECISAO-Q4.md:18-21`).

## 13. Segurança

Dono exclusivo de `Principal.sub`, mapeado para UUID com falha fechada em 404; nenhum payload aceita `user_id` ou `tenant_id` (`categories.controller.ts:29-31,58-88`; `ADR.md:12,77-79`). Auth via `fetchWithAuth`, com 401 traduzido em `login-required` e refresh gerenciado pelo wrapper (`categories.http.ts:73-84,94-98`). Erros não ecoam `sub` nem id (`SPEC.md:44-48`; `VERIFY.md:29-31`). RLS `FORCE` e policy sobre `app.cliente_sub` existem em `002_cliente_categories.sql:21-30`, mas a prova é local E1; **0 afirmação de isolamento em produção** enquanto E2 não for executada (`DECISAO-Q4.md:20`; `VERIFY.md:75,83`). Nenhum segredo, PSP ou PII de tenant nesta fatia.

## 14. Decisões humanas

Fechadas em 2026-12-05 pelo orquestrador: fiar o frontend de categories no client HTTP do backend Nest, que já existe e está pronto; migrar `useCategoryNames`/`useOfxLookups`; substituir as guardas de sombra; manter budgets/cards/transactions/dashboard e signup fora. A decisão de direção **não** equivale à aprovação formal do §16.

| ID | Pergunta / decisão pendente | Dono | Prazo | Status |
|---|---|---|---|---|
| Q-01 | Backfill P3 de `public.categories` para `cliente.categories`: executar agora ou manter lista vazia? | humano + backend-engineer | antes do ADR | aberta — lista vazia é o resultado declarado neste PRD |
| Q-02 | Confirmar que budgets, cards, transactions e dashboard permanecem no legado nesta fatia | humano | antes do ADR | aberta — recomendação: manter fora |
| Q-03 | Fonte de uso para exclusão e N+1 em `GET /categories/:id/usage`: aceitar N chamadas ou registrar dívida? | engineer + humano | no RESEARCH | aberta — sem endpoint de lote no contrato |
| Q-04 | Executar E2 para permitir qualquer afirmação de isolamento em produção | humano + ops | fora desta fatia | aberta — pré-condição de linguagem |
| Q-05 | Confirmar no browser a origem exata do 401 de categorias | qa-engineer | smoke do cutover | aberta — afirmada, não medida neste PRD |

## 15. PICCO (prompt da demanda)

<role>product-manager</role>
<task>Escrever o PRD do ciclo categories-cutover para fiar o frontend de categories ao client HTTP do backend Nest, com 16 seções, ledger de premissas, evidência com arquivo:linha e aprovação pendente.</task>
<context>Decisão humana 2026-12-05: fiar o frontend de categories no client HTTP do backend Nest, que já existe e está pronto. Fontes: ADR/SPEC/TASKS/VERIFY de `.spec/archive/20261204-prd-migracao-fatia-2/ADRs/ADR-001-categories-borda/`; controllers em `backend/apps/cliente/src/categories/`; `backend/migrations/002_cliente_categories.sql:2,4,21-30`; cliente em sombra `frontend/src/modules/categories/service/categories.http.ts:17-193`; guardas `categories-shadow.spec.ts:45-65` e `categories-consumers.spec.ts:33-84`; legado em `categories.service.ts:1,30-35,54-63`, `categories.store.ts:8`, `CategoriesScreen.tsx:9-14`, `useCategoryNames.ts:15`, `useOfxLookups.ts:26-27`; padrões PR #21 (`accounts.service.ts:37-58`) e PR #23 (`transactions.service.ts:1-23`). Regra do brain (2026-12-05): backend só conta como entregue quando o frontend consome e o teste é feito na tela; accounts e transactions já falharam nisso. Console 401 de categorias afirmado pelo orquestrador, sem artefato local. PR #11 = decisão e prova local; cutover ficou de fora (`ADR.md:13`).</context>
<constraints>Sempre: 16 seções; §16 pendente; evidência local com `arquivo:linha`, fonte externa com URL e data, otherwise inferência rotulada; premissas com teste e critério de parada; métricas com baseline, fonte, janela, meta, dono e como medir; hipóteses com refutação; stories Dado/Quando/Então; prioridade com origem; 0 ADR aberto; pt_BR. Nunca: inventar valor, reivindicar teste executado, aprovar o PRD, escrever RESEARCH/ADR/SPEC/TASKS ou código, afirmar isolamento sem E2.</constraints>
<acceptance>PRD.md com 16 seções; premissas, evidências e hipóteses rastreáveis; `check-prd` executado e resultado reportado; veredito §16 = pending; nenhum ADR criado.</acceptance>
<open_questions></open_questions>

**Gates de saída (G1..G7):**

| Gate | Resultado | Prova |
|---|---|---|
| G1 — Afirmação | pass | RF-01..RF-08 em §6 com origem e prioridade declaradas |
| G2 — Evidência | pass | §4 com fonte e data; console 401 rotulado como afirmado/inferido |
| G3 — Premissa | pass | §5 ledger PRE-01..PRE-07 com categoria, teste e parada |
| G4 — Sucesso | pass | §5 com como medir e sinal de rollback em §2 |
| G5 — Fronteira | pass | §7 nomeia o que fica fora e por quê |
| G6 — ADR | n/a | nenhum ADR aberto; nenhum desvio neste PRD (§8) |
| G7 — Retomada | pass | ADR-001 arquivado verificado, não reescrito (§3) |

## 16. Aprovação [obrigatória]

- **Veredito**: aprovado (HITL humano, 2026-12-05). Autoriza `ADR-INDEX.md` + ADR-001 do cutover; não autoriza código, merge ou promoção de portão.
- **Data**: 2026-12-05.
- **Jira**: `AF-1` criada em 2026-12-05, status `Backlog`, com link para este PRD.
- **Portão**: PRD-01 → RESEARCH (já existente, via fatia 2) → ADR-INDEX → ADR → SPEC/TASKS sob HITL próprio.

> ❓ Validação: o owner aprovou antes de qualquer ADR? (sim — 2026-12-05)
