# PRD — Remoção do `@/lib/supabase` no frontend via Nest (`frontend-supabase-removal-nest`)

> **prd-id**: `frontend-supabase-removal-nest` · casa em `.spec/prd/frontend-supabase-removal-nest/` · **Jira**: `AF-13` (História, Backlog, criada 2026-12-16)
> **Escopo de escrita**: somente este PRD e a issue `AF-13` com 1 comentário do product-manager. RESEARCH.md, ADR-INDEX.md, ADR, SPEC, TASKS, código, branch, commit e PR não são escritos aqui.
> **Idioma**: pt_BR · **Data do registro**: 2026-12-16 · **§16**: pending — aprovação humana não lavrada; nenhum ADR é aberto por este artefato.
> **Regras que governam a fatia**: `brain: regras/projetos/atlas-financeiro/frontend-supabase-removal-ciclo`, `brain: regras/projetos/atlas-financeiro/control-plane-admin-reads-decisoes`, `brain: arquitetura/projetos/atlas-financeiro/control-plane-arquitetura-java-ready`.

## 1. Cabeçalho

- Status: proposto — §16 aprovado em 2026-12-16; nenhum ADR aberto por este artefato
- Decisor: humano — decisão humana de 2026-12-16 de zerar `@/lib/supabase` no frontend (PICCO Rota B confirmado)
- Aprovador: humano — §16 aprovado em 2026-12-16; aprovação não lavrada
- Data: 2026-12-16
- Release alvo: a definir — nenhuma data inventada (D-07)
- Fontes: decisão humana 2026-12-16 (PICCO); `frontend/src/routes/guards.tsx:10,30-60,74-95,174-183`; `frontend/src/components/layout/Navbar.tsx:6,12-28,60-74`; `frontend/src/modules/accounts/service/accounts.service.ts:1,213-238,240-257`; `frontend/src/modules/accounts/hooks/useOfxLegacyRules.ts:3,25-31`; `frontend/src/modules/accounts/hooks/useOfxLookups.ts:5,26,29-30`; `frontend/src/lib/supabase.ts:1-21`; `frontend/src/lib/supabase-env.ts:17-22,39-63`; `frontend/src/lib/supabase-cookie-storage.ts:13-15,54-60,107-157,159-189`; `frontend/docs/debt-files.json:1-7,21-23,25,32`; `frontend/src/session/session.ts:252-273,286-299`; `frontend/src/store/auth-store.ts:11-16,56-64`; `frontend/src/internal/data/internal-http.ts:30`; `backend/apps/cliente/src/accounts/accounts.controller.ts:40-97`; `backend/apps/cliente/src/accounts/accounts.service.ts:119-132`; `backend/apps/cliente/src/transactions/transactions.service.ts:131-176,490-492,548-557`; `backend/apps/cliente/src/ofx/ofx.service.ts:157-164`; `backend/apps/cliente/src/auth/auth.controller.ts:40-62`; `backend/apps/cliente/src/auth/token-verifier.ts:15-21`; `backend/apps/cliente/src/health/health.controller.ts:5-17`; `backend/libs/shared-contracts/src/v1/index.ts:9-18,334-343,690-703`; `scripts/seed-dev.mjs:37-40`; `supabase/migrations/0001_fundacao.sql:95-102,193,231-232`; `supabase/migrations/0003_ingestao.sql:28-29`; `package.json:31`; brain paths acima; Jira `AF-13`

A sexta fatia do ciclo de migração frontend fecha a dívida declarada do cliente Supabase no frontend. A varredura de 2026-12-16 encontra 24 ocorrências do specifier `@/lib/supabase` em `frontend/src`: 4 imports de produção (`guards.tsx:10`, `Navbar.tsx:6`, `accounts.service.ts:1`, `useOfxLegacyRules.ts:3`), 1 import em spec (`internal-client-real-client.spec.ts:9`) e 19 `vi.mock` em specs. Nenhum consumidor real restou para `lib/supabase-cookie-storage.ts` (só o manifesto `frontend/docs/debt-files.json:21` o nomeia), e `lib/supabase-env.ts` só é importado por `lib/supabase.ts:2`.

O guard lê `profiles.role` pelo cliente Supabase quando o papel do store ainda não está resolvido (`guards.tsx:30-32,39-60,74-95`) e redireciona `super_admin` para `/internal` (`guards.tsx:181-183`); a sessão do app já carrega `role` vindo de `GET /auth/me` (`auth-store.ts:56-64`), que lê `cliente.credenciais.role` (`auth.controller.ts:50-62`; contrato em `shared-contracts/src/v1/index.ts:334-343`) — os seeds criam só os papéis `admin` e `user` (`seed-dev.mjs:37-40`), então a origem do papel `super_admin` é decisão aberta (D-03), não fato.

A Navbar consulta `tenants` pelo cliente Supabase apenas para pintar o status do backend (`Navbar.tsx:6,12-28,60-74`), enquanto o backend já expõe `GET /health` público que sonda o banco (`health.controller.ts:5-17`) com schema v1 declarado (`shared-contracts/src/v1/index.ts:9-18`) embora o controller responda objeto plano sem envelope. O serviço de contas do frontend ainda usa `supabase.auth.getUser` e escreve `current_balance_cents` direto (`accounts.service.ts:213-257`); o Nest já concentra a fórmula única de saldo (`transactions.service.ts:149-176`) e a aplica dentro da transação de toda escrita que afeta saldo (`transactions.service.ts:490-492,548-557`) e após a importação OFX (`ofx.service.ts:157-164`), mas não expõe rota de recalc (`accounts.controller.ts:40-97`).

As regras de categorização do OFX vêm de `public.rules` via `useOfxLegacyRules.ts:25-31`, tabela que só existe no schema legado do Supabase (`supabase/migrations/0001_fundacao.sql:95-102`, RLS em `:193,231-232`, índice em `0003_ingestao.sql:28-29`), e não há módulo `rules` no backend do cliente. A aplicação das regras é client-side no staging (`useOfxLookups.ts:26,29-30`; `useImportStaging.ts:69-70`), enquanto o contrato de importação já aceita `category_id` por linha (`shared-contracts/src/v1/index.ts:690-703`).

E1 — resultado desejado? Afirmado no PICCO de 2026-12-16: zerar `@/lib/supabase` no frontend eliminando as 4 dependências restantes (guard de rotas, status da Navbar, recalc de saldo e regras legadas de OFX), criando os endpoints Nest que faltarem e podando a lib, mantendo o contrato v1 estável e o domínio independente de framework para permitir substituição futura por Java.
E2 — cliente afetado? Inferido do PICCO e das telas (não nomeado explicitamente): usuário do app cliente que faz login, opera transações e importa OFX, vê a Navbar e é redirecionado por papel; times de frontend e backend que mantêm a fatia. E2 é staging local isolado, não produção (§7, §8).

> ❓ Validação: a dor existe hoje e dói o bastante para justificar a mudança? (sim — 4 imports de produção do cliente Supabase restantes em `frontend/src`, com decisão humana registrada em 2026-12-16)

## 2. Objetivo mensurável

Zerar `@/lib/supabase` no frontend com contrato v1 aditivo: o guard resolve o papel por fonte Nest decidida em D-03 sem janela sem guarda; a Navbar pinta o status do backend real por fonte decidida em D-04; o saldo permanece consistente após escrita pela autoridade do servidor ou por endpoint recalc dedicado conforme D-02; as regras de OFX passam a vir do Nest ou são aplicadas no servidor conforme D-05; `lib/supabase*.ts` é podada (0 arquivos, ou 1 sem consumidor justificado e declarado) e `@supabase/supabase-js` sai do `package.json` se 0 importadores; nenhum caminho migrado autentica ou lê dados pelo cliente Supabase no browser.

- Métrica de sucesso: 24 ocorrências do specifier `@/lib/supabase` em `frontend/src` → 0; 3 arquivos `lib/supabase*.ts` → 0 (ou 1 justificado em D-04); `@supabase/supabase-js` em `package.json:31` → removido se 0 importadores; guard, Navbar, saldo e regras de OFX funcionando via Nest; smoke de §12 completo com 0 401 em página limpa e console limpo. Detalhamento, janelas e donos em §5.
- Sinal de rollback: qualquer regressão de guarda (janela sem guarda, usuário comum indo a `/internal` ou `super_admin` preso no tenant), status da Navbar que não reflete o backend real, saldo divergente após criar/editar/transferir/importar, OFX importado sem aplicar as regras carregadas ou com regras de outro dono, 401 em página limpa, erro de console, import remanescente de `@/lib/supabase`, quebra de typecheck/build/suíte → reverter ao estado anterior e manter a substituta nomeada; prazo: imediato, durante o smoke de fechamento, antes do PR.

> ❓ Validação: o objetivo é mensurável e não descreve a solução? (sim — limiares em §5; nenhum comando de teste ou smoke foi executado por este PRD)

## 3. Contexto e hipóteses de valor

- Hipóteses de valor (C4 — cada uma com refutação observável):

| ID | Hipótese | Refutação observável | Fonte |
|---|---|---|---|
| H1 | O guard de rotas funciona sem o cliente Supabase, com redirecionamento por papel correto | Usuário comum renderiza `/internal` ou `super_admin` fica preso no tenant, ou existe janela de render sem guarda | `guards.tsx:10,30-60,74-95,174-183` |
| H2 | O status da Navbar reflete o backend real sem consultar `tenants` pelo cliente Supabase | Badge fica sempre `connected` ou sempre `offline` independentemente do backend, ou exige endpoint novo sem D-04 | `Navbar.tsx:6,12-28,60-74`; `health.controller.ts:5-17` |
| H3 | O saldo permanece consistente após escrita sem recalc no cliente | Saldo diverge após criar, editar, transferir ou importar OFX; ou duas escritas de saldo sem transação única | `accounts.service.ts:213-257`; `transactions.service.ts:149-176,490-492` |
| H4 | As regras de OFX continuam aplicadas ao staging vindo do Nest | OFX importa categorias sem regra, ou aplica regras de outro dono, ou o contrato muda forma | `useOfxLegacyRules.ts:25-31`; `useOfxLookups.ts:26,29-30`; `shared-contracts/src/v1/index.ts:690-703` |
| H5 | A poda da lib não quebra typecheck, build nem suíte | `Cannot find module @/lib/supabase`, mock órfão falhando, ou typecheck/build com erro | `frontend/src` grep 2026-12-16; `debt-files.json:21-23` |
| H6 | O contrato v1 permanece aditivo e estrito nos endpoints novos | Schema existente editado, campo extra aceito, ou 400 sem nomear o campo | `shared-contracts/src/v1/index.ts:9-18,334-343` |
| H7 | O escopo fica fechado: `supabase/` não é removido, migrations legadas intocadas, produção fora | Diff em `supabase/`, em migration legada ou em topologia de produção sem novo PICCO | §7; decisão humana 2026-12-16 |
| H8 | Nenhuma afirmação de isolamento em produção é feita | PRD, ADR ou handoff afirma isolamento em produção antes de E2 | PICCO 2026-12-16; §5/PRE-11 |

> ❓ Validação: toda hipótese de valor tem refutação observável? (sim — H1..H8; fontes com `arquivo:linha` e data)

## 4. Evidência e oportunidade-alvo

Oportunidade-alvo: "quero usar o app (login, transações, importação OFX, saldo, navbar) sem que o browser carregue o cliente Supabase para guard, status, saldo e regras, mantendo o comportamento que já tenho e o contrato estável para a migração futura."

| Oportunidade | Fonte | Data | Sinal observado |
|---|---|---|---|
| Guard ainda lê `profiles.role` pelo cliente Supabase | `frontend/src/routes/guards.tsx:10,30-32,39-60,83-92` | 2026-12-16 | papel resolvido por consulta ao Supabase quando o store não traz `role`; redirect em `:174-183` |
| Papel da sessão já vem do Nest | `frontend/src/store/auth-store.ts:56-64`; `backend/apps/cliente/src/auth/auth.controller.ts:50-62`; `backend/libs/shared-contracts/src/v1/index.ts:334-343` | 2026-12-16 | `GET /auth/me` devolve `id, email, role` de `cliente.credenciais` |
| Seeds do app só têm `admin` e `user` | `scripts/seed-dev.mjs:37-40` | 2026-12-16 | nenhum seed cria `super_admin` em `cliente.credenciais`; origem do papel é decisão (D-03) |
| Sessão do operador interno tem papel próprio | `frontend/src/internal/data/internal-http.ts:30`; `frontend/src/internal/guard/operator-gate.ts:111-112` | 2026-12-16 | `/auth/session` do control-plane é a fonte do papel `super_admin` do operador |
| Navbar consulta `tenants` só para status | `frontend/src/components/layout/Navbar.tsx:6,12-28,60-74` | 2026-12-16 | `select count head` em `tenants`; qualquer resposta vira `connected` |
| Health público já sonda o banco | `backend/apps/cliente/src/health/health.controller.ts:5-17`; `backend/libs/shared-contracts/src/v1/index.ts:9-18` | 2026-12-16 | `GET /health` sem guard devolve `status`, `db`, `context`; controller não usa o envelope v1 |
| Recalc no cliente usa sessão e escrita direta | `frontend/src/modules/accounts/service/accounts.service.ts:1,213-238,240-257` | 2026-12-16 | `supabase.auth.getUser`, leitura de `accounts`/`transactions` e update de `current_balance_cents` |
| Recalc no cliente sem consumidor de produção | `frontend/src` grep de `recalcAccount(` e `computeAccountBalance(` | 2026-12-16 | só a própria definição em `accounts.service.ts:213,250`; specs mockam o serviço |
| Nest detém a fórmula única de saldo | `backend/apps/cliente/src/transactions/transactions.service.ts:131-176` | 2026-12-16 | `initial + Σ deltas` em uma query, com locks determinísticos |
| Escritas Nest já recalculam saldo na transação | `backend/apps/cliente/src/transactions/transactions.service.ts:490-492,548-557`; `backend/apps/cliente/src/ofx/ofx.service.ts:157-164` | 2026-12-16 | recalc após update que afeta saldo e após importar OFX |
| Nenhuma rota recalc no Nest | `backend/apps/cliente/src/accounts/accounts.controller.ts:40-97` | 2026-12-16 | só list, create, update, delete e set-default |
| Regras do OFX vêm de tabela legada | `frontend/src/modules/accounts/hooks/useOfxLegacyRules.ts:3,25-31`; `frontend/src/modules/accounts/hooks/useOfxLookups.ts:5,26,29-30` | 2026-12-16 | select `keyword,target_category_id,priority` em `rules`, ordenado por prioridade |
| `public.rules` só existe no Supabase legado | `supabase/migrations/0001_fundacao.sql:95-102,193,231-232`; `supabase/migrations/0003_ingestao.sql:28-29` | 2026-12-16 | tabela com RLS por dono; sem módulo `rules` em `backend/apps/cliente/src` (grep 2026-12-16) |
| Contrato do OFX já aceita categoria por linha | `backend/libs/shared-contracts/src/v1/index.ts:690-703` | 2026-12-16 | `ofxImportRow` com `category_id` opcional e `ofxImportRequest` estrito |
| Lib Supabase e dependência ainda presentes | `frontend/src/lib/supabase.ts:1-21`; `frontend/src/lib/supabase-env.ts:39-63`; `package.json:31` | 2026-12-16 | cliente `supabase-js`; `@supabase/supabase-js` em dependencies |
| Cookie storage sem importador | `frontend/src/lib/supabase-cookie-storage.ts:159-189`; `frontend/docs/debt-files.json:21` | 2026-12-16 | grep não acha consumidor em `frontend/src`; só o manifesto de dívida o lista |
| Manifesto de dívida Supabase | `frontend/docs/debt-files.json:1-7,25,32` | 2026-12-16 | inventário auditável; ocorrência fora do conjunto reprova |
| Padrão das fatias anteriores | `brain: regras/projetos/atlas-financeiro/control-plane-admin-reads-decisoes`; `brain: arquitetura/projetos/atlas-financeiro/control-plane-arquitetura-java-ready` | 2026-12-10 | reserva B, contrato v1 como ACL, domínio puro, `fetchWithAuth` no frontend |

> ❓ Validação: toda oportunidade cita fonte com data; ausência vira pergunta aberta? (sim — §4; ausência de consumidor do cookie-storage e de rota recalc registradas como observadas, não como suposição)

## 5. Métricas, ledger de premissas e como medir

| Métrica ID | Métrica | Baseline | Fonte | Janela | Meta | Dono | Como medir |
|---|---|---|---|---|---|---|---|
| M1 | Ocorrências de `@/lib/supabase` em `frontend/src` | 24 ocorrências: 4 imports de produção, 1 import em spec, 19 `vi.mock` | `frontend/src` grep de 2026-12-16 | antes do PR | 0 ocorrências | frontend-engineer | `grep -rn "@/lib/supabase" frontend/src` vazio |
| M2 | Arquivos `lib/supabase*.ts` | 3 (`supabase.ts`, `supabase-env.ts`, `supabase-cookie-storage.ts`) | `frontend/src/lib` em 2026-12-16 | antes do PR | 0 arquivos, ou 1 sem consumidor justificado e declarado conforme D-04 | frontend-engineer | glob de `frontend/src/lib/supabase*.ts` mais justificativa registrada |
| M3 | Dependência `@supabase/supabase-js` | presente em `package.json:31` | `package.json` em 2026-12-16 | antes do PR | removida se 0 importadores | frontend-engineer | grep do pacote em `frontend/src` e leitura de `package.json` |
| M4 | Comportamento do guard | Papel por Supabase `profiles` mais `role` do store | `guards.tsx:74-95,174-183` | testes da fatia mais smoke | Redirect de papel correto pela fonte D-03, sem janela sem guarda | frontend-engineer + qa-engineer | teste do guard com papel do Nest e smoke de rota interna |
| M5 | Status da Navbar | Consulta a `tenants` pelo cliente Supabase | `Navbar.tsx:12-28` | testes da fatia mais smoke | Status do backend real pela fonte D-04, 0 consulta a `tenants` no cliente | frontend-engineer | teste da Navbar com backend up/down e inspeção de rede |
| M6 | Consistência de saldo após escrita | Autoridade do servidor na fórmula única; cliente com recalc não usado em produção | `transactions.service.ts:149-176`; `accounts.service.ts:213-257` | testes da fatia mais smoke | Saldo consistente após criar, editar, transferir e importar OFX, com uma única autoridade conforme D-02 | backend-engineer + frontend-engineer | teste de integração com PG real comparando saldo antes/depois e smoke de tela |
| M7 | Regras de OFX | Regras legadas client-side de `public.rules` | `useOfxLegacyRules.ts:25-31` | testes da fatia mais smoke | Regras servidas pelo Nest ou aplicadas no servidor conforme D-05, mesmo efeito no staging | frontend-engineer + backend-engineer | teste com regras do dono e de outro dono mais smoke de importação |
| M8 | Forma do contrato v1 | Schemas existentes congelados | `shared-contracts/src/v1/index.ts` | testes da fatia | Acréscimos `strictObject` sob envelope v1; campo extra ou dono no payload recebe 400 nomeando o campo | engineer | leitura dos schemas novos mais teste de campo extra |
| M9 | Gates de código | Não executados neste PRD | PICCO 2026-12-16 | antes de PR/Fechada | backend `test:run`/`test:gate`/`typecheck`/`build` 0; raiz `test:run`/`typecheck`/`check:internal` 0 | orquestrador | execução pelos agentes responsáveis mais comentário por gate em `AF-13` |
| M10 | Smoke de tela | Não executado neste PRD | PICCO 2026-12-16 | fechamento da fatia | login → transações/OFX com regras → saldo → navbar → rota interna conforme papel; 0 401 em página limpa; console limpo; 375/1280 | qa-engineer | browser real em staging local com contas descartáveis; checklist de §12 marcado |

Ledger de premissas (C2) — cada premissa fica aberta, validada ou refutada, com origem afirmada, observada ou inferida; nenhuma é tratada como fato:

| ID | Premissa | Categoria | Teste | Critério de parada | Responsável | Origem | Status |
|---|---|---|---|---|---|---|---|
| PRE-01 | A fonte de papel decidida em D-03 reproduz o comportamento atual do guard (super_admin ao control plane, demais no tenant) | técnica/segurança | teste do guard com cada papel e smoke de rota interna | usuário comum em `/internal`, `super_admin` no tenant, ou janela de render sem guarda | frontend-engineer + qa-engineer | observado em `guards.tsx:74-95,174-183` | aberta |
| PRE-02 | O papel necessário ao redirect existe ou pode ser exposto pela fonte decidida em D-03, sem forjar claim | técnica | leitura da resposta usada pelo guard nos dois papéis | exigir claim montada no cliente ou papel inexistente na fonte | engineer | observado em `auth.controller.ts:50-62` e `seed-dev.mjs:37-40` | aberta |
| PRE-03 | A autoridade do servidor basta para manter saldo consistente após escrita, sem recalc no cliente | técnica | teste de integração com PG real cobrindo create, update, transfer e OFX | saldo divergente após qualquer escrita, ou necessidade de segunda escrita de saldo | backend-engineer | observado em `transactions.service.ts:490-492,548-557` e `ofx.service.ts:157-164` | aberta |
| PRE-04 | Remover `recalcAccount` e `computeAccountBalance` não quebra consumidor de produção (hoje inexistente) e os specs são ajustados sem enfraquecer asserções | técnica | grep de consumidores mais revisão dos specs afetados | consumidor de produção encontrado, ou asserção removida para passar | frontend-engineer | observado no grep de 2026-12-16 | aberta |
| PRE-05 | O health existente serve ao status da Navbar sem novo endpoint, ou o endpoint novo é decidido em D-04 | usabilidade/técnica | teste da Navbar com backend up/down | status não distinguir up de down, ou exigir auth para um badge | frontend-engineer | observado em `health.controller.ts:5-17` | aberta |
| PRE-06 | `supabase-cookie-storage.ts` pode ser removido por não ter consumidor, mantendo-se só com justificativa declarada se D-04 decidir reter | técnica | grep de importadores mais decisão registrada | importador real encontrado, ou arquivo mantido sem justificativa | frontend-engineer + humano | observado no grep de 2026-12-16 | aberta |
| PRE-07 | Regras de OFX podem ser servidas pelo Nest (ou aplicadas no import) com dono de `Principal.sub` e o mesmo efeito do RLS legado | técnica/segurança | teste com dono A e dono B | regra de outro dono visível, ou efeito de categorização diferente | backend-engineer + frontend-engineer | observado em `0001_fundacao.sql:95-102,231-232` | aberta |
| PRE-08 | O staging do OFX aplica as regras da mesma forma antes e depois, com contrato v1 aditivo | usabilidade/técnica | teste do staging com regras carregadas | linha muda de categoria, ou contrato existente editado | frontend-engineer | observado em `useImportStaging.ts:69-70` | aberta |
| PRE-09 | A poda da lib mantém typecheck, build e suíte verdes com os mocks dos specs ajustados | técnica | `test:run`, `typecheck`, `build` da raiz | `Cannot find module`, mock órfão falhando, ou asserção removida | frontend-engineer | observado no grep de 2026-12-16 | aberta |
| PRE-10 | Os endpoints novos cabem em schema v1 aditivo `strictObject` sem editar os existentes | técnica | teste de contrato com campo extra | schema existente alterado, ou campo extra aceito | engineer | observado em `shared-contracts/src/v1/index.ts:9-18,334-343` | aberta |
| PRE-11 | Smoke com contas descartáveis é executável em staging local e nenhuma afirmação de isolamento em produção é feita | ética/técnica | roteiro de §12 com limpeza ao final | dado real usado, ou afirmação de produção antes de E2 | qa-engineer | afirmado no PICCO 2026-12-16 | aberta |
| PRE-12 | `supabase/`, migrations legadas e topologia de produção permanecem intocados nesta fatia | negócio/técnica | `git diff` restrito aos caminhos do PRD aprovado | qualquer diff nesses caminhos sem novo PICCO | orquestrador | afirmado no PICCO 2026-12-16 | aberta |

> ❓ Validação: premissas críticas têm categoria, teste e critério de parada? (sim — PRE-01..PRE-12, com origem e status próprios)

## 6. Escopo

Entra: substituição das 4 dependências de produção do cliente Supabase por fontes Nest (guard por papel, status da Navbar, saldo, regras de OFX); endpoints Nest que faltarem, no contrato v1 aditivo `strictObject`, com dono por `Principal.sub` e erros nomeados; poda de `lib/supabase*.ts` conforme D-04; remoção de `@supabase/supabase-js` se 0 importadores; ajuste dos specs que mockam a lib sem enfraquecer asserções; testes de backend com PG real onde houver endpoint novo; smoke de tela de §12. `supabase/`, migrations legadas, topologia de produção, MFA nova e recuperação de senha permanecem fora.

| ID | História | Critério observável | Prioridade | Motivo | Origem | Risco |
|---|---|---|---|---|---|---|
| RF-01 | Usuário precisa do guard de rotas funcionando sem o cliente Supabase | `guards.tsx` sem import de `@/lib/supabase`; papel resolvido pela fonte decidida em D-03; `super_admin` redireciona a `/internal`; usuário comum renderiza o tenant; nenhuma janela em que a rota privada renderize sem guarda; teste cobre troca de conta sem reaproveitar papel anterior | alta — decisão humana 2026-12-16; dado: `guards.tsx:74-95,174-183` | é a primeira dependência listada e a mais sensível a segurança | PICCO; brain do ciclo | papel errado por um frame; loop de redirect |
| RF-02 | Usuário precisa do status da Navbar vindo do backend real | `Navbar.tsx` sem import de `@/lib/supabase`; status `checking`/`connected`/`offline` reflete a fonte decidida em D-04; 0 consulta a `tenants` no cliente; teste com backend up e down | média — dado: `Navbar.tsx:12-28,60-74` | é indicador de UX, não autoridade | PICCO; `health.controller.ts:5-17` | badge sempre verde; endpoint protegido por engano |
| RF-03 | Usuário precisa do saldo consistente após escrita, sem recalc no cliente | `accounts.service.ts` sem `supabase.auth.getUser` e sem update direto de `current_balance_cents`; destino do recalc conforme D-02; saldo conferido após criar, editar, transferir e importar OFX; uma única autoridade de saldo por vez | alta — dado: `accounts.service.ts:213-257`; `transactions.service.ts:149-176` | dinheiro: duas escritas concorrentes corrompem saldo | PICCO; brain do ciclo | dupla autoridade; saldo negativo persistido |
| RF-04 | Usuário precisa que o OFX aplique as regras carregadas, sem cliente Supabase | `useOfxLegacyRules.ts` sem import de `@/lib/supabase`; regras da fonte decidida em D-05 por dono `Principal.sub`; staging aplica as mesmas regras; nenhuma regra de outro dono aparece; contrato v1 documentado | alta — dado: `useOfxLegacyRules.ts:25-31`; `useOfxLookups.ts:26,29-30` | é a última dependência de dados do Supabase no fluxo OFX | PICCO; `0001_fundacao.sql:95-102` | vazamento entre donos; regra ignorada em silêncio |
| RF-05 | Time precisa da lib podada e da dependência removida quando órfã | `lib/supabase*.ts` removidos ou 1 sem consumidor justificado e declarado (D-04); `@supabase/supabase-js` removido de `package.json` se 0 importadores; 0 ocorrência do specifier em `frontend/src` | alta — aceite do PICCO | fecha a dívida de forma auditável | PICCO; `debt-files.json:21-23` | mock órfão; dependência removida com importador |
| RF-06 | Time precisa de contrato v1 aditivo e erros nomeados | todo endpoint novo tem request/response `strictObject` sob envelope v1; nenhum schema existente editado; campo de dono ou extra recebe 400 nomeando-o; erro sem PII | alta — padrão do repo | congela a borda TS-Java | fatias anteriores; `shared-contracts/src/v1/index.ts:9-18` | schema frouxo aceitando dono |
| RF-07 | Time precisa de prova de regressão e smoke | specs que mockam a lib atualizados sem enfraquecer asserções; teste de fronteira do domínio onde houver módulo novo; smoke de §12 com efeito visível, console limpo e 375/1280 | alta — regra do harness | gate pulado não é gate | PICCO | verde reivindicado sem execução |
| NFR-01 | Time precisa do contrato v1 estável | nenhum schema existente editado; acréscimos aditivos; 400 nomeando campo extra | alta — padrão do repo | ACL para o futuro Java | `shared-contracts/src/v1/index.ts` | quebra de consumidor existente |
| NFR-02 | Time precisa do domínio independente de framework | módulo novo, se houver, com `domain/` sem Nest, Drizzle, driver PG, SQL ou tipos Supabase; `public/` como superfície única | alta — restrição do PICCO | permite substituição futura por Java | brain: `control-plane-arquitetura-java-ready` | vazamento de framework no domínio |
| NFR-03 | Usuário e dados precisam de autorização, segredo confinado e erro sem PII | dono por `Principal.sub`; nenhuma chave Supabase no bundle do caminho migrado; nenhuma mensagem ou log com e-mail, token ou id de terceiro; falha fechada | alta — restrição de segurança | vazamento é incidente | PICCO; `token-verifier.ts:15-21` | chave anon exposta; eco de id |
| NFR-04 | Time precisa de TDD, gates, review, QA e merge humano | backend `test:run`/`test:gate`/`typecheck`/`build` 0; raiz `test:run`/`typecheck`/`check:internal` 0; review APPROVED; QA READY_FOR_P5; merge humano; comentário por gate | alta — regra do harness | gate pulado não é gate | PICCO | resultado reivindicado sem execução |
| NFR-05 | Time precisa de limite de afirmação de isolamento | nenhuma afirmação de isolamento em produção; E2 é staging local com contas descartáveis e limpeza; golden BLOQUEADO | alta — restrição do PICCO | prova local não é produção | PICCO 2026-12-16 | linguagem de isolamento antecipada |

Decisões de produto que não viram requisito: destino do recalc (D-02), origem do papel e redirect (D-03), fonte do status e do cookie-storage (D-04), regras de OFX (D-05), paridade, smoke e golden (D-06), release (D-07) e aprovação formal (D-08, §16). Nenhum número de performance, baseline de produção ou data de release foi inventado.

> ❓ Validação: o escopo é fechado o bastante para caber em um ADR? (sim — RF-01..RF-07 e NFR-01..NFR-05, com D-02..D-05 como forma aberta nomeada; BDD em §10, verificação em §9)

## 7. O que NÃO entra

- Remoção de `supabase/` (migrations e dados) ou de qualquer migration legada: lidas como fontes congeladas, nunca editadas ou apagadas nesta fatia.
- Topologia, grants, RLS ou deploy de produção; qualquer afirmação de isolamento em produção; E2 é staging local.
- MFA nova e qualquer mecanismo novo de recuperação de senha ou troca: recuperação e troca já foram migradas na AF-6 (afirmado no brain do ciclo) e não são reabertas aqui.
- Remoção dos remanescentes de Supabase fora de `@/lib/supabase` (por exemplo variáveis de ambiente `VITE_SUPABASE_*` e configuração de deploy) sem novo PICCO: esta fatia poda a lib e a dependência órfã, não a topologia.
- Tela, fluxo ou componente novo de UI: guard, Navbar e staging OFX mantêm a superfície atual.
- Escrita direta no Supabase como atalho para qualquer uma das 4 dependências.
- Claim forjada, `service_role` no frontend, ou leitura de `auth.users` pelo browser.
- Dupla escrita de saldo ou de regra sem autoridade única declarada.
- Edição de `.agents/rules/**`, `.agents/schemas/**`, `.agents/agents/**`, `opencode.json` ou `harness.config.json`.
- Escrita de RESEARCH.md, ADR-INDEX.md, ADR, SPEC, TASKS, código, branch, commit ou PR neste artefato; nenhum teste, smoke ou gate é reivindicado como executado por este PRD.

> ❓ Validação: o que não entra está declarado, não inferido? (sim — itens nomeados com `arquivo:linha` ou origem afirmada no PICCO de 2026-12-16)

## 8. Riscos e desvios

ADRs relacionados: nenhum. ADR-INDEX.md é criado somente após aprovação em §16.

- R-01 — Janela sem guarda: remover a leitura Supabase antes de existir a substituta nomeada deixa rota privada renderizando sem decisão de papel. Mitigação: D-03, RF-01, PRE-01.
- R-02 — Papel divergente: `profiles.role` (Supabase) pode dizer `super_admin` enquanto `cliente.credenciais.role` seedado é `admin`/`user` (`seed-dev.mjs:37-40`) e a sessão do operador interno tem outro emissor (`internal-http.ts:30`). Mitigação: D-03, M4, PRE-02.
- R-03: Health sem envelope v1 e sem auth (`health.controller.ts:5-17`) pode não ser o contrato esperado pela Navbar; endpoint novo muda superfície. Mitigação: D-04, M5, PRE-05.
- R-04 — Dupla autoridade de saldo: cliente com recalc e servidor com fórmula única disputam `current_balance_cents`; recalc concorrente fora de transação perde update. Mitigação: D-02, M6, PRE-03, PRE-04.
- R-05 — Regras entre donos: `public.rules` é RLS por `user_id` (`0001_fundacao.sql:231-232`); endpoint ingênuo sem filtro do dono vaza regra alheia; e não há módulo `rules` no Nest. Mitigação: D-05, M7, PRE-07.
- R-06 — Mocks órfãos: 19 `vi.mock` e 1 import em spec apontam para a lib (`frontend/src` grep 2026-12-16); apagar a lib sem ajustar quebra testes por module resolution. Mitigação: RF-05, RF-07, PRE-09.
- R-07 — PII em erro: traduzir erro de saldo/regra pode ecoar id de terceiro ou detalhe do banco. Mitigação: NFR-03, RF-06.
- R-08 — Escopo escorrega para remover `supabase/`, produção ou MFA. Mitigação: §7, PRE-12, novo PICCO.
- R-09 — Cookie storage morto: manter arquivo sem consumidor só se justificado e declarado; apagar sem decisão registrada desobedece o PICCO. Mitigação: D-04, PRE-06.
- R-10 — Build e env: `supabase-env.ts` lança em produção sem `VITE_SUPABASE_*` (`:39-63`); remover a lib sem tratar o uso remanescente das variáveis pode alterar build/deploy fora do escopo declarado. Mitigação: D-04, §7, M9.

| ID | O que desvia do PRD | Motivo | Aprovação | Guarda |
|---|---|---|---|---|
| DV-01 | Papel do guard passa de `profiles.role` no Supabase para fonte Nest | cliente Supabase sai do frontend; origem fechada em D-03 | pendente — humano em §16 | M4, PRE-01, smoke de rota interna |
| DV-02 | Cálculo/escrita de saldo do cliente pode ser removido em favor da autoridade do servidor ou de endpoint recalc Nest | servidor já detém a fórmula única e o cliente não tem consumidor de produção | pendente — humano em D-02 e §16 | M6, PRE-03, PRE-04 |
| DV-03 | Regras de OFX passam de `public.rules` via cliente Supabase para GET `/rules` no Nest ou aplicação server-side | elimina a última dependência de dados do OFX | pendente — humano em D-05 e §16 | M7, PRE-07, PRE-08 |
| DV-04 | Status da Navbar passa a usar health existente ou endpoint Nest | `tenants` sai do cliente | pendente — humano em D-04 e §16 | M5, PRE-05 |
| DV-05 | `@supabase/supabase-js` sai de `package.json` e `lib/supabase*.ts` é podada | 0 importadores após RF-01..RF-04 | pendente — humano em D-04 e §16 | M1, M2, M3, PRE-06, PRE-09 |

> ❓ Validação: desvios têm aprovação registrada e guarda? (parcial — aprovação pendente por desenho; nenhum ADR aberto)

## 9. Requisitos e verificação [obrigatória]

Nenhuma pergunta aberta.

E1 foi afirmada no PICCO de 2026-12-16 e E2 é inferida das telas (§1, §4); `open_questions` do PICCO em §15 está vazio. Decisões humanas pendentes ficam em §14, não são perguntas de re-encoding. Divergência técnica, se houver, vem no parecer anexo do engineer — não é aprovação deste PRD. Nenhum comando abaixo foi executado por este PRD e nenhuma saída é reivindicada como obtida.

- RF-01 — verificar o guard contra `guards.tsx:74-95,174-183`: 0 import da lib, papel pela fonte D-03, redirect correto, usuário comum no tenant, sem reaproveitar papel de conta anterior e sem janela sem guarda.
- RF-02 — verificar a Navbar contra `Navbar.tsx:12-28,60-74`: 0 consulta a `tenants`, status refletindo a fonte D-04 com backend up e down.
- RF-03 — verificar o saldo contra `accounts.service.ts:213-257` e `transactions.service.ts:149-176,490-492`: sem `getUser`, sem update direto no cliente, autoridade conforme D-02, saldo igual após create/update/transfer/OFX em PG real.
- RF-04 — verificar as regras contra `useOfxLegacyRules.ts:25-31` e `useOfxLookups.ts:26,29-30`: solução D-05 por dono `Principal.sub`, isolamento entre dois donos, staging com o mesmo resultado.
- RF-05 — verificar a poda contra o grep de `@/lib/supabase`: 0 ocorrências em `frontend/src`, `lib/supabase*.ts` conforme D-04 e `@supabase/supabase-js` ausente de `package.json` se 0 importadores.
- RF-06/NFR-01/NFR-02/NFR-03 — revisar os schemas novos (`strictObject` sob envelope v1, campo extra rejeitado com nome), imports proibidos no `domain` de módulo novo, mensagens e logs por PII, e presença da anon key no bundle do caminho migrado.
- RF-07/NFR-04/M9/M10 — backend `test:run`, `test:gate`, `typecheck`, `build`; raiz `test:run`, `typecheck`, `check:internal`; smoke de §12 em staging local com contas descartáveis e limpeza; verificar exits 0 somente após execução pelos agentes responsáveis e comentário por gate em `AF-13`.
- NFR-05/PRE-11/PRE-12 — revisar o `git diff` por `supabase/`, migrations legadas, topologia de produção e qualquer afirmação de isolamento em produção; golden permanece BLOQUEADO.

> ❓ Validação: todo RF tem critério observável e origem com prioridade? (sim — §6; nenhum resultado de teste reivindicado)

## 10. Histórias BDD

Histórias BDD — critério de aceite testável:

- RF-01 — **Dado** um usuário autenticado cuja sessão Nest devolve determinada role, **Quando** ele navega a uma rota privada, **Então** a decisão de renderizar o tenant ou redirecionar a `/internal` usa a fonte D-03, sem consulta ao cliente Supabase e sem frame de rota privada sem guarda.
- RF-01 — **Dado** duas contas sucessivas na mesma aba, **Quando** a segunda assume a sessão, **Então** o papel da primeira nunca é reaproveitado e o redirect da segunda é correto.
- RF-02 — **Dado** backend up ou down, **Quando** a Navbar carrega, **Então** o badge mostra o estado real da fonte D-04 e nenhuma consulta a `tenants` é feita pelo cliente Supabase.
- RF-03 — **Dado** uma conta com transações, **Quando** uma transação é criada, editada, transferida ou importada por OFX, **Então** o saldo exibido bate com a autoridade única decidida em D-02, sem recalc concorrente no cliente e sem saldo negativo persistido.
- RF-03 — **Dado** o serviço de contas do frontend, **Quando** a lib é podada, **Então** não resta `supabase.auth.getUser` nem escrita direta de `current_balance_cents` no browser.
- RF-04 — **Dado** um dono com regras e outro dono com regras diferentes, **Quando** o dono A importa OFX, **Então** só as regras de A são aplicadas ao staging, com o mesmo efeito de antes e nenhuma regra de B visível.
- RF-05 — **Dado** o repositório após a implementação, **Quando** se roda o grep do specifier e o typecheck/build/suíte, **Então** há 0 ocorrências em `frontend/src`, a lib está podada conforme D-04 e a dependência foi removida se órfã, tudo verde.
- RF-06/NFR-01 — **Dado** um payload com campo de dono ou extra, **Quando** o contrato valida, **Então** recebe 400 nomeando o campo e nada é executado.
- NFR-02 — **Dado** um módulo novo de backend, **Quando** a fronteira é testada, **Então** o `domain` não importa Nest, Drizzle, SQL nem tipos Supabase e o `public/` é a única superfície exportada.
- NFR-03 — **Dado** qualquer erro de guarda, saldo, regra ou validação, **Quando** a resposta é renderizada ou logada, **Então** só há rótulo nomeado sem e-mail, token ou id de terceiro, e nenhuma chave Supabase aparece no bundle do caminho migrado.
- NFR-04 — **Dado** review APPROVED e QA READY_FOR_P5, **Quando** o merge humano ocorrer, **Então** `AF-13` recebe comentário por gate e não pula transição.
- NFR-05 — **Dado** o smoke e o handoff, **Quando** o resultado é descrito, **Então** nenhuma afirmação de isolamento em produção é feita, E2 é citado como staging local e golden continua BLOQUEADO.

Registro formal de aprovação fica no §16 (HITL humano, ainda não lavrado); os campos abaixo repetem o estado para rastreabilidade, sem reabrir decisão:

- Aprovado por: pendente — **Dado** este registro em §16 aprovado em 2026-12-16, **Quando** RESEARCH/ADR forem propostos, **Então** dependerão dos próximos HITL
- Data: pendente — **Dado** este registro ainda sem aprovação, **Quando** a aprovação for lavrada em §16, **Então** ela será datada em §16
- Reservas: ver §16 — **Dado** este registro ainda sem aprovação, **Quando** RESEARCH, ADR ou código forem propostos, **Então** dependerão dos próximos HITL

> ❓ Validação: as stories usam Dado/Quando/Então com aceite testável? (sim — RF-01..RF-05, RF-06/NFR-01 e NFR-02..NFR-05, inclusive campos de aprovação)

## 11. UX/design

Nenhuma tela nova: o guard não tem superfície própria (renderiza skeleton ou redireciona), a Navbar mantém o badge `checking`/`connected`/`offline` (`Navbar.tsx:60-74`) e o staging OFX mantém a tabela e o fluxo atuais (`useOfxLookups.ts:15-45`; `useImportStaging.ts:69-70`). A mudança é de fonte de dados e de dono da verdade, não de layout.

Estados a preservar em qualquer cenário: skeleton de resolução de papel (`RouteSkeleton` em `guards.tsx:157-179`), erro de init com retry (`guards.tsx:126-146`), badge de status com as três variantes e `aria-label` de tema existente (`Navbar.tsx:60-78`), fallback vazio honesto do OFX quando a fonte de regras falha (`useOfxLookups.ts:30-34`) e a tabela de staging com categoria editável. A11y: foco visível, alvos existentes, 375px e 1280px no smoke. i18n: manter chaves atuais; nenhuma string literal nova em componente, nenhum hex novo e nenhum desvio de `DESIGN.md`. O smoke de 375/1280 pertence a M10 e não foi executado por este PRD.

> ❓ Validação: a UX muda sem inventar tela e sem perder estados? (sim — inventário acima com `arquivo:linha`; nenhuma tela nova)

## 12. Dependências, Jira e gates de fechamento

Dependências: sessão do app cliente no Nest com `GET /auth/me` (`auth.controller.ts:50-62`) e `fetchWithAuth` no frontend (`session.ts:252-273`); backend do cliente com a fórmula única de saldo (`transactions.service.ts:149-176`); contrato v1 aditivo em `backend/libs/shared-contracts/src/v1/index.ts`; PG real local para TDD e staging local para smoke; health existente (`health.controller.ts:5-17`); tabela `public.rules` legada como fonte congelada de leitura; decisões D-02..D-05 antes do RESEARCH fechar a forma.

- Jira: `AF-13` (História, Backlog), criada em 2026-12-16 com descrição apontando este PRD e 1 comentário do product-manager registrando o gate do PRD. Projeto `AF` em `harness.config.json`; cada agente comenta e move a issue ao agir, sem pular gate.
- Checklist obrigatório — todos marcados antes de PR ou "concluída":
  - [ ] 0 ocorrências de `@/lib/supabase` em `frontend/src` e `lib/supabase*.ts` podada conforme D-04;
  - [ ] `@supabase/supabase-js` removido de `package.json` se 0 importadores;
  - [ ] guard com substituta nomeada antes de apagar a legada, redirect de papel correto e teste de troca de conta;
  - [ ] Navbar com status do backend real e 0 consulta a `tenants`;
  - [ ] saldo consistente após escrita pela autoridade única de D-02, coberto por teste com PG real;
  - [ ] regras de OFX vindas de D-05, isoladas por dono e aplicadas no staging;
  - [ ] contrato v1 aditivo publicado sem editar schema existente, com 400 nomeando campo extra;
  - [ ] backend `test:run`/`test:gate`/`typecheck`/`build` 0; raiz `test:run`/`typecheck`/`check:internal` 0;
  - [ ] review APPROVED, QA READY_FOR_P5 e merge humano, com comentário por gate em `AF-13`;
  - [ ] smoke no BROWSER: login → transações/OFX com regras → saldo → navbar → rota interna conforme papel; 0 401 em página limpa; console limpo; 375/1280; contas descartáveis removidas ao final.
- Golden BLOQUEADO sem baseline; E2 é staging local isolado com contas descartáveis e limpeza; 0 afirmação de isolamento em produção.
- RESEARCH.md e parecer técnico do engineer são insumos posteriores; nenhum ADR-INDEX.md, ADR, SPEC ou TASKS é criado por este PRD.
- E1 mede o mecanismo local; E2 é pré-condição de linguagem para qualquer afirmação de isolamento em produção.

> ❓ Validação: dependências e gates nomeados com dono? (sim — acima)

## 13. Segurança

- Dono explícito: `Principal.sub` em todo endpoint novo (`token-verifier.ts:15-21`); nenhum `user_id`, `sub` ou identificador de dono entra no payload; `strictObject` rejeita campo extra nomeando-o. Falha fechada, 0 escrita indevida em erro.
- Guarda: a substituição do papel no guard é feita com a substituta nomeada antes de apagar a legada (sem janela sem guarda); a autorização do operador interno permanece no gate do `/internal` (`operator-gate.ts:111-112`) e não é reimplementada aqui.
- Segredo: nenhuma chave Supabase no bundle do caminho migrado; a anon key atual (`supabase.ts:12-21`) sai junto com a lib quando RF-05 fechar; nenhuma `service_role` no frontend, em log ou em mensagem.
- Dados: `public.rules` é lido hoje com RLS por dono (`0001_fundacao.sql:231-232`); qualquer leitura Nest replica o filtro por dono e nunca expõe regra alheia; erros de saldo/regra não ecoam id de terceiro nem detalhe do banco.
- Trilha: nenhuma trilha nova é exigida por este PRD; se um endpoint de escrita de saldo for criado, a trilha segue o padrão das fatias anteriores (ator `Principal.sub`) e é decisão de D-02.
- **0 afirmação de isolamento em produção**: E2 é staging local isolado com contas de teste descartáveis, limpeza ao final, sem dados de usuários reais e sem segredo no chat. Prova local E1 não é afirmação de produção.
- Sem log de e-mail, token, `sub` ou segredo em arquivo de spec; nenhuma credencial de smoke registrada aqui.

> ❓ Validação: segurança trata dono, autorização, segredo confinado, trilha, erro nomeado e limite de afirmação? (sim — acima; E2 permanece como pré-condição)

## 14. Decisões humanas pendentes

| ID | Decisão | Dono | Prazo | Impacto se não decidida | Status |
|---|---|---|---|---|---|
| D-01 | Escopo e aceite da fatia 6: zerar `@/lib/supabase` no frontend (guard, Navbar, saldo, regras de OFX), criar endpoints Nest que faltarem, podar a lib; contrato v1 estável e domínio independente de framework; fora `supabase/`, produção e MFA nova | humano | decidida 2026-12-16 | — | decidida |
| D-02 | Recalc: **remover do cliente** (`recalcAccount`/`computeAccountBalance`/`writeAccountBalance`) — servidor é escritor único e transacional, sem consumidor de produção; endpoint dedicado e cálculo puro descartados | humano + engineer | decidida 2026-12-16 | — | decidida |
| D-03 | Papel do guard: **`user.role` do `/auth/me`** já no store, mantendo o branch `super_admin → /internal`; endpoint dedicado e veredito por navegação descartados | humano + engineer | decidida 2026-12-16 | — | decidida |
| D-04 | Navbar: **`GET /health` público** como status; **remover** `supabase-cookie-storage.ts` (0 importadores) | humano + engineer | decidida 2026-12-16 | — | decidida |
| D-05 | Regras de OFX: **`GET /rules` + tabela `cliente.rules` + backfill do legado** `public.rules`; aplicação server-side e descarte descartados. Backfill é migração de dados com dono a definir no ADR | humano + engineer | decidida 2026-12-16 | — | decidida |
| D-06 | Paridade, roteiro de smoke e golden | humano + qa-engineer | antes do fechamento | smoke sem roteiro; golden BLOQUEADO sem baseline | aberta — golden BLOQUEADO |
| D-07 | Release alvo e janela de execução | humano | antes do fechamento | métricas sem janela operacional | aberta |
| D-08 | Aprovação formal de §16 e autorização para abrir ADR | humano | decidida 2026-12-16 | — | decidida |

> ❓ Validação: campo sem resposta tem dono e não foi preenchido por inferência? (sim — D-02..D-08 nomeadas com dono e impacto)

## 15. PICCO (Rota B) e gates G1..G7

E1 afirmada no PICCO de 2026-12-16 e registrada em §1; E2 inferida das telas e registrada em §1/§4. Contexto, restrições, aceite e intenção de remoção também vêm do PICCO. `open_questions` vazio. Decisões em §14 são HITL de produto, não perguntas de re-encoding.

<role>
Migrar uma fatia mantendo o contrato v1 estável e o domínio independente de framework, para permitir substituição futura por Java.
</role>

<task>
Eliminar as 4 dependências restantes de @/lib/supabase no frontend (guard de rotas, status da Navbar, recalc de saldo e regras legadas de OFX), criando os endpoints Nest que faltarem e podando a lib.
</task>

<context>
Escopo afirmado: as 4 juntas, uma fatia. Fatos do probe: guards.tsx:10,31,41 lê profiles.role via Supabase; Navbar.tsx:6,16 consulta tenants só para status; accounts.service.ts:217,252 usa supabase.auth.getUser e recalcAccountBalance (:234,250) sem rota recalc no backend; useOfxLegacyRules.ts:3,26 consulta rules e não há módulo rules no backend; lib/supabase-cookie-storage.ts sem importador; recuperação de senha/troca já no Nest (AF-6). Fora: remover supabase/ (migrations/dados), topologia/E2 de produção, MFA nova. Padrão: fatias 1-5 (reserva B, contrato v1, guards, fetchWithAuth).
</context>

<constraints>
Sempre: contrato v1 aditivo; fetchWithAuth; dono por Principal.sub; erros nomeados sem PII; TDD com PG real; smoke na tela; TDD/gates/review APPROVED/QA READY_FOR_P5/merge humano/comentário por gate. Sempre: substituir guarda por substituta nomeada antes de apagar lib/supabase (sem janela sem guarda); manter supabase-cookie-storage só se tiver consumidor real. Nunca: remover supabase/ nesta fatia; tocar migrations legadas; inventar resultado; afirmar isolamento em produção.
</constraints>

<acceptance>
Backend test:run/gate/typecheck/build 0; raiz test:run/typecheck/check:internal 0; 0 import de @/lib/supabase em frontend/src (grep) e lib/supabase*.ts removidos (ou único arquivo sem consumidor justificado e declarado); guards/Navbar/recalc/regras funcionando via Nest (redirect de papel correto, status de backend real, saldo consistente após escrita, OFX aplica regras carregadas); smoke login → transações/OFX com regras → saldo → navbar → rota interna conforme papel, 0 401 em página limpa, console limpo, 375/1280; @supabase/supabase-js removido do package.json se 0 importadores.
</acceptance>

<open_questions>
</open_questions>

| Gate | Veredito | Base |
|---|---|---|
| G1 — Afirmação | PASS | RF-01..RF-07 e NFR-01..NFR-05 com origem e prioridade em §6; E2 rotulada como inferida em §1 |
| G2 — Evidência | PASS | §4 com fonte e data; ausência de consumidor do cookie-storage e de rota recalc declaradas como observadas |
| G3 — Premissa | PASS | PRE-01..PRE-12 com categoria, teste, critério de parada, origem e status em §5 |
| G4 — Sucesso | PASS | §2 com sinal de rollback mais M1..M10 com baseline, fonte, janela, meta, dono e como medir |
| G5 — Fronteira | PASS | §7 nomeia `supabase/`, produção, MFA, recuperação, topologia, UI nova e retomada |
| G6 — ADR | parcial — aguarda §16 | DV-01..DV-05 em §8 com guarda; nenhum ADR aberto |
| G7 — Retomada | PASS | diretório `.spec/prd/frontend-supabase-removal-nest/` é novo; PRDs das fatias anteriores e fontes lidos como congelados, não reescritos |

> ❓ Validação: os gates G1..G7 foram percorridos com veredito e base? (sim — tabela acima; G6 fechado só por §16 aprovado)

## 16. Aprovação [obrigatória]

- **Veredito**: aprovado (HITL humano, 2026-12-16). Autoriza RESEARCH e ADR-INDEX + ADR-001; não autoriza código, merge ou cutover sem os próximos HITL.
- **Data**: 2026-12-16.
- **Decisão aplicada**: D-01 escopo/aceite (as 4 dependências restantes de `@/lib/supabase` em uma fatia; fora `supabase/`, produção e MFA nova).
- **Abertas**: D-02 recalc/saldo, D-03 papel do guard, D-04 Navbar + cookie-storage, D-05 regras de OFX (dependem do RESEARCH); D-06 paridade/smoke/golden BLOQUEADO, D-07 release.
> ❓ Validação: o owner aprovou antes de qualquer ADR? (sim — 2026-12-16)
