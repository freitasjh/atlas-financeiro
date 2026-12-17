---
status: proposed
date: 2026-12-16
decision-makers: architect (P1) — proposta; aprovação técnica humana pendente
consulted: product-manager (PRD §16 aprovado 2026-12-16, Jira AF-13); orquestrador (D-02..D-05 decididas por HITL 2026-12-16); engineer (RESEARCH.md, parecer técnico anexo, 504 linhas, insumo não aprovador); qa-engineer (D-06 golden BLOQUEADO)
informed: backend-engineer; frontend-engineer; qa-engineer; code-reviewer; security-engineer; ops
confidence: alta (PRD §16 aprovado em 2026-12-16; D-02..D-05 decididas por HITL e registradas em PRD §14 e no brain regras/projetos/atlas-financeiro/frontend-supabase-removal-decisoes; arquitetura herdada ratificada nas fatias 1–5; fontes locais com arquivo:linha no RESEARCH); média (backfill de regras sem autorização, sem spike e sem topologia PG confirmada; origem de super_admin não auditada; Navbar sem site de render); baixa (D-06 golden BLOQUEADO; E2 aberto; nenhuma afirmação de isolamento em produção)
prd: .spec/prd/frontend-supabase-removal-nest/PRD.md
origin: RF-01..RF-07; NFR-01..NFR-05; §6; §7; §8; §13; §14 D-02..D-05; §16
approved-by: ""
approved-at: ""
superseded-by: ""
---

# ADR-001 — Frontend sem autoridade Supabase: guarda pelo papel de `/auth/me`, status por `GET /health`, saldo só escrito pelo servidor e regras de OFX em `GET /rules`

> Unidade: 1 ADR = 1 branch planejada = 1 PR futura = 1 revisão humana; merge humano. Branch planejada `adr/frontend-supabase-removal-nest/01-supabase-borda`; nenhuma branch real, commit, PR ou merge criado.
> Índice: linha `in-progress` e `unit: adr` por decisão de estado do ledger do orquestrador; este registro permanece `proposed`. `unit: adr` com `in-progress` exige `SPEC.md` e `TASKS.md` do `sdd-compiler` — fora do escopo deste batch; gate ADR-01 só passa com esses artefatos.
> PRD §16 aprovado por HITL humano em 2026-12-16 (`PRD.md:318-324`); D-02..D-05 decididas em 2026-12-16 (`PRD.md:264-277`; brain `regras/projetos/atlas-financeiro/frontend-supabase-removal-decisoes`). RESEARCH entregue em `.spec/prd/frontend-supabase-removal-nest/RESEARCH.md` (504 linhas; parecer técnico anexo do engineer, insumo não aprovador). Jira `AF-13` em Development Ready.
> Divergência de redação registrada: o cabeçalho do PRD (`PRD.md:5,10,12`) e a lista de abertas em §16 (`PRD.md:323`) ainda dizem pendente/abertas, enquanto §14 (`PRD.md:269-272`) e o brain registram D-02..D-05 decididas e §16 aprova a abertura deste ADR. Valem §14 mais brain mais §16 como autorização; nenhuma edição do PRD é feita por este artefato.
> Limitações declaradas: o handoff em `.agents/skills/product-discovery-prd/assets/adr-handoff.md` é o template canônico, sem instância preenchida separada; campos mapeados de PRD/RESEARCH/Brain. Nenhum DSN, número, provedor, dado de backfill ou afirmação de produção é inventado.

## 1. Context and Problem Statement

O frontend ainda carrega o cliente Supabase em quatro caminhos de produção: guard de rotas, status da Navbar, recalc de saldo e regras legadas de OFX. A varredura de 2026-12-16 conta 24 ocorrências do specifier `@/lib/supabase` em `frontend/src` — 4 imports de produção (`guards.tsx:10`, `Navbar.tsx:6`, `accounts.service.ts:1`, `useOfxLegacyRules.ts:3`), 1 import direto em spec (`internal-client-real-client.spec.ts:9`) e 19 `vi.mock` em specs (`RESEARCH.md` §2.1; `PRD.md:17`). `lib/supabase-cookie-storage.ts` não tem importador em `frontend/src`, só o manifesto `frontend/docs/debt-files.json:21`; `lib/supabase-env.ts` só é importado por `lib/supabase.ts:2`; `@supabase/supabase-js` está em `package.json:31` (`RESEARCH.md` §2.2).

Cada dependência tem um comportamento e uma lacuna próprios, medidos no RESEARCH:

- **Guard (D-03)**: quando o papel do store ainda não está resolvido, `guards.tsx:30-60,74-95` lê `profiles.role` pelo cliente Supabase e `:174-183` redireciona `super_admin` para `/internal`. A sessão do app já traz `role` de `GET /auth/me`, que lê `cliente.credenciais.role` (`auth.controller.ts:50-62`; `shared-contracts/src/v1/index.ts:334-346`; `auth-store.ts:56-64`). Os seeds só criam `admin` e `user` (`scripts/seed-dev.mjs:37-40`); a coluna aceita `super_admin` (`backend/migrations/001_cliente_auth.sql:18-22`), mas nenhuma semente o produz. O `/internal` tem gate próprio, lido de `/auth/session` do control-plane (`internal-http.ts:30`; `operator-gate.ts:111-112`).
- **Navbar (D-04)**: `Navbar.tsx:12-28` consulta `tenants` só para pintar o badge; qualquer resposta vira `connected`. `GET /health` é público, sonda o banco e responde 200 com `status`/`db`/`context` ou 503 `degraded` (`health.controller.ts:5-17`), embora o contrato v1 tenha envelope (`shared-contracts/src/v1/index.ts:9-18`) e o controller responda objeto plano. A Navbar está órfã: nenhum import/render em `frontend/src`; o layout real é `AtlasAdminLayout` com `SiteHeader` (`RESEARCH.md` §3.2).
- **Saldo (D-02)**: `accounts.service.ts:1,213-257` usa `supabase.auth.getUser`, lê conta e transações e escreve `current_balance_cents` direto no browser. O Nest já tem a fórmula única (`transactions.service.ts:131-176`), aplica-a sob lock e na mesma transação de toda escrita que afeta saldo (`:490-492,548-557`), após OFX (`ofx.service.ts:157-164`) e em cartões (`cards.service.ts:427,711`); recusa saldo negativo (`transactions.service.ts:190`; `CHECK` em `backend/migrations/005_cliente_transactions_escrita.sql:13`). Não há rota de recalc de conta (`accounts.controller.ts:40-97`) e não há consumidor de produção das funções do cliente (`RESEARCH.md` §3.3).
- **Regras (D-05)**: `useOfxLegacyRules.ts:25-31` lê `rules` (`keyword,target_category_id,priority`) de `public.rules`, tabela do schema legado com RLS por dono (`supabase/migrations/0001_fundacao.sql:95-102,193,231-232`; índice em `0003_ingestao.sql:28-29`). Não há módulo nem tabela `rules` no Nest (`app.module.ts:3-28`; `backend/migrations/*.sql`). O staging aplica as regras no browser (`useOfxLookups.ts:26,29-30`; `useImportStaging.ts:69-70`) e o contrato de import já aceita `category_id` por linha (`shared-contracts/src/v1/index.ts:690-703`), com posse validada no backend (`ofx.service.ts:187-209`).

Forças em tensão: (a) zerar o specifier sem janela sem guarda e sem papel errado por um frame; (b) manter uma única autoridade de saldo, sem segunda escrita de dinheiro no browser; (c) preservar o mesmo efeito de categorização do OFX, agora com dono no servidor, sem regra de outro dono; (d) contrato v1 aditivo `strictObject`, dono por `Principal.sub`, erro nomeado sem PII; (e) domínio independente de framework para substituição futura por Java; (f) podar a lib e a dependência de forma auditável, ajustando specs sem enfraquecer asserções; (g) D-06 BLOQUEADO e E2 aberto impedem afirmar paridade golden ou isolamento em produção. A arquitetura é a ratificada nas fatias 1–5: modular monolith por domínio, `domain/` puro para `application/` para `adapters/`, `public/` como única superfície, contrato v1 como ACL, reserva B adapter TS transacional e `fetchWithAuth` (brain `arquitetura/projetos/atlas-financeiro/control-plane-arquitetura-java-ready`; `ADR-001 auth-borda`, `reads-borda`, `writes-borda`, `edge-auth-borda`, `invite-borda`). Esta fatia não redecide essa fronteira.

## 2. Decision Drivers

- O servidor Nest já é a autoridade de saldo: escritor único, transacional, com lock determinístico, fórmula única e recusa de negativo; o recalc do cliente não tem consumidor de produção (RF-03; M6; RESEARCH §3.3, §4.3, §5).
- O papel necessário ao guard já vem de `GET /auth/me` no store; o caminho Supabase só roda quando esse campo falta, e removê-lo elimina a espera assíncrona por um dado que o contrato já exige (RF-01; M4; RESEARCH §3.1, §4.2, §6).
- `GET /health` já reflete o backend real de forma pública; um endpoint novo de status não acrescenta informação e o cookie-storage não tem consumidor (RF-02; M5; RESEARCH §3.2, §3.5, §7).
- As regras de OFX são a última dependência de dados do Supabase no fluxo; servi-las pelo Nest com dono `Principal.sub` preserva o staging e o efeito visível, enquanto o descarte é regressão funcional (RF-04; M7; RESEARCH §3.4, §8).
- O contrato v1 é a ACL TS-Java: acréscimos aditivos `strictObject`, campo de dono ou extra rejeitado com nome, erro sem PII (RF-06; NFR-01, NFR-03).
- A poda precisa ser auditável: 0 specifier, lib podada conforme decisão, dependência removida se órfã, mocks e specs reescritos sem perder asserção (RF-05, RF-07; M1..M3; PRE-09).
- A fronteira migrada não pode afirmar isolamento em produção: E2 é staging local, golden BLOQUEADO (NFR-05; PRE-11).

## 3. Considered Options

- **A — escolhida (D-02..D-05):** retirar a autoridade Supabase do browser. Guard lê `user.role` de `/auth/me` no store e mantém o branch `super_admin` para `/internal`; status da Navbar usa `GET /health`; recalc do cliente é removido sem endpoint novo; regras vêm de `GET /rules` no Nest, com tabela `cliente.rules` e backfill declarado do legado; cookie-storage é removido; `lib/supabase*.ts` é podada e `@supabase/supabase-js` sai se 0 importadores.
- **B — `POST /accounts/:id/recalc` no Nest mantendo a chamada do cliente (D-02 B-2):** descartada — cria um segundo gatilho de escrita de saldo acionável pelo browser sem consumidor real, amplia superfície contábil e mantém dois caminhos para o mesmo número; o servidor já recalcula em toda escrita.
- **C — endpoint dedicado de papel, `GET /auth/session` ou `GET /auth/role` (D-03 C-2):** descartada — duplica `GET /auth/me`, que já entrega `role` do banco sob contrato; se viesse do claim, herdaria o retrato do login com TTL curto (`token-verifier.ts:31`).
- **D — endpoint novo de status (D-04 E-2):** descartada — superfície pública nova para informação que o health já dá; badge não deve depender de login.
- **E — manter `supabase-cookie-storage.ts` justificado (D-04 F-2):** descartada — 0 consumidores reais; a única justificativa seria reuso futuro, que o PRD não declara, e o arquivo documenta cookie de sessão sem HttpOnly.
- **F — proxy Nest lendo `public.rules` legado (D-05 G-3):** descartada — acopla o Nest ao schema e à topologia legada, exige grants novos em `public.rules` e dois bancos no teste; as instâncias PG são distintas no ambiente local (INFERÊNCIA de portas) e §7 do PRD declara a topologia fora de escopo.
- **G — aplicar regras no servidor durante o import (D-05 G-2):** descartada nesta fatia — defensável a longo prazo, mas muda o que o usuário vê no staging antes de confirmar, perde a pré-visualização e altera semântica do import; o staging puro `applyRules` continua como uma implementação única.
- **H — descartar a pré-categorização por regras (D-05 G-4):** descartada — regressão funcional (H4 refutada), exigiria decisão de produto contrária ao PRD.

A única combinação que zera as quatro dependências sem criar autoridade concorrente de saldo, sem duplicar papel ou status já servidos, sem manter código morto e sem regressão de categorização é A.

## 4. Decision Outcome

Adotamos A porque ela remove o cliente Supabase de cada caminho substituindo-o por uma fonte Nest já existente ou congelada neste ADR, mantém uma única autoridade de saldo, preserva o efeito visível do OFX e deixa a poda verificável por grep, typecheck, build e suíte.

| # | Decisão congelada | Fonte | Alternativa rejeitada e motivo |
|---|---|---|---|
| 1 | D-02: remover do frontend `recalcAccount`, `computeAccountBalance` e `writeAccountBalance`, mais `assertNonNegative` e `AccountNegativeBalanceError`. Nenhum endpoint de recalc é criado. O servidor Nest permanece a única autoridade: fórmula única, lock e recalc na mesma transação de create, update, transfer, OFX e cartões, com 409 em saldo negativo. | D-02 decidida 2026-12-16 (`PRD.md:269`); RESEARCH §3.3, §4.3, §5 B-1; RF-03, M6, PRE-03 | B (endpoint recalc): segunda autoridade acionável pelo browser, sem consumidor, com rate limit e posse próprios a manter |
| 2 | D-02: remover também os helpers puros órfãos `recalcAccountBalance`, `deltasForAccount` e `TxDeltaRow` de `model/account.ts`; `todayLocalISO` permanece porque `TransferModal.tsx:25` o usa. Reescrever os specs afetados sem enfraquecer asserção: afirmar que o PATCH não carrega saldo e que a linha exibida usa o `currentBalanceCents` da resposta. Não tocar em `AccountRow` nem em `types/supabase.ts` nesta fatia. | RESEARCH §5 condições 2–4; PRE-04; N-02 | Manter helpers sem consumidor: código morto de dinheiro no browser; tocar tipos legados: amplia escopo além de M1/M2/M3 |
| 3 | D-03: o guard decide o papel exclusivamente por `user.role` da sessão Nest já carregada por `GET /auth/me` no store; remover `canQueryProfileRole`, `loadProfileRole`, `ResolvedRole` e o estado/efeito `fetched`. O branch `role === "super_admin"` para `/internal` é mantido. Papel é síncrono: papel ausente é tratado como usuário comum no tenant, sem skeleton infinito e sem ganhar `/internal`, que mantém o gate próprio. Nenhuma semente nova de `super_admin`. Atualizar o comentário de `auth-store.ts:14`. | D-03 decidida 2026-12-16 (`PRD.md:270`); RESEARCH §3.1, §4.2, §6 C-1; RF-01, M4, PRE-01, PRE-02 | C (endpoint dedicado): duplica `/auth/me`; criar/migrar semente de papel: decisão de produto fora desta fatia (Q-01) |
| 4 | D-04 status: a Navbar usa o `GET /health` público existente com `response.ok` — 200 conectado, 503/erro offline, exceção de rede offline. Zero consulta a `tenants` pelo cliente Supabase. Nenhum endpoint novo. Navbar e Footer continuam órfãs, sem site de render registrado: a prova de RF-02 é unitária até decisão de produto. | D-04 decidida 2026-12-16 (`PRD.md:271`); RESEARCH §3.2, §4.4, §7 E-1; RF-02, M5, PRE-05, N-01 | D (endpoint novo): superfície sem informação nova; remover Navbar (E-3): anularia RF-02 e exige HITL de produto |
| 5 | D-04 poda: remover `supabase-cookie-storage.ts` (0 importadores) e sua entrada no manifesto; podar `supabase.ts` e `supabase-env.ts`; remover `@supabase/supabase-js` de `package.json` se 0 importadores. As variáveis `VITE_SUPABASE_*` e a configuração de deploy ficam sem leitor no código e só saem com novo PICCO. | D-04 decidida 2026-12-16 (`PRD.md:271`); RESEARCH §2.2, §3.5, §7 F-1; RF-05, M1..M3, PRE-06, PRE-09 | E (reter cookie-storage): código morto de sessão; remover variáveis de deploy nesta fatia: fora do §7 do PRD |
| 6 | D-05: criar `GET /rules` no Nest sob `AuthGuard`, dono `Principal.sub`, lendo `cliente.rules`. Contrato v1 aditivo `strictObject` sob envelope com `version: 'v1'` e `data` array: `keyword` string com trim de 1 a 120, `targetCategoryId` uuid, `priority` inteiro. Ordem determinística `priority ASC, keyword ASC, id ASC`. Campo de dono ou extra no payload recebe 400 nomeando o campo. O frontend mapeia `targetCategoryId` para `category_id` em `toLegacyRules` e mantém o fallback vazio honesto. | D-05 decidida 2026-12-16 (`PRD.md:272`); RESEARCH §3.4, §4.1, §8 G-1; RF-04, RF-06, M7, M8, PRE-07, PRE-08, PRE-10 | G (regras no import): usuário revisa sem ver o efeito; F (proxy do legado): topologia e grants fora de escopo; H (descartar): regressão |
| 7 | D-05 backfill: o legado `public.rules` é fonte congelada de leitura; a cópia para `cliente.rules` é migração de dados declarada e **não executada** por este ADR. Estratégia congelada: spike timeboxed prévio contando regras por dono e categorias alvo existentes no Nest; depois operação única e auditada, com relatório de paridade por dono e de regras órfãs, sem escrita dupla contínua e sem apagar o legado. Donos: humano e ops autorizam; engineer escreve e executa o script; qa-engineer confere paridade; security-engineer revisa PII. Autorização, FK para `cliente.categories` e destino de órfãs são Q-02. | PRD §14 D-05 (`PRD.md:272`); RESEARCH §4.1, §8, §12 P-03; HITL 2026-12-16 | Backfill automático sem autorização: opera dado legado sem plano de paridade; manter dois caminhos: dupla autoridade sem reconciliação provada |

As sete linhas são facetas de uma única decisão arquitetural desta fatia — retirar a autoridade do cliente Supabase no frontend e podar a lib — dentro da arquitetura ratificada nas fatias 1–5; não são fases distintas. A origem do papel `super_admin`, o site de render da Navbar, os tipos `Database` remanescentes e a topologia PG são extensões ou conferências próprias, com dono em §11. Mudança em contrato, fonte de papel, destino do recalc, fonte de status, cookie-storage, tabela/contrato/backfill de regras ou poda da dependência exige novo ADR com `superseded-by`, não edição deste registro.

## 5. Consequences

- Good, because os quatro imports de produção de `@/lib/supabase` e os 19 mocks deixam de existir no caminho migrado: guard, Navbar, contas e regras de OFX passam a falar Nest, e o grep de M1 pode ser vazio.
- Good, because o browser deixa de ter uma segunda escrita de `current_balance_cents`: uma única fórmula, um único lock e uma única transação no servidor cobrem create, update, transfer, OFX e cartões, com recusa de negativo preservada.
- Good, because o guard fica síncrono e sem papel residual de outra conta: não há estado `fetched` a reaproveitar, e um papel ausente cai no tenant sem abrir `/internal`.
- Good, because o status da Navbar reflete o backend real pelo health público, sem `tenants` e sem token, e o cookie-storage morto sai junto.
- Good, because as regras de OFX passam a ter dono no servidor por `Principal.sub`, replicando o filtro do RLS legado, com contrato v1 estrito e sem regra de outro dono.
- Good, because a dívida fica auditável: 0 specifier, 0 arquivo de lib, dependência fora se órfã, manifesto e espelho atualizáveis no mesmo PR.
- Bad, because o backfill de regras é uma migração de dados sensível e ainda **não autorizada**: sem ele, usuários com regras no legado perdem a pré-categorização no staging; com ele, há que provar contagem, dono, categorias órfãs e PII antes do cutover.
- Bad, because a origem de `super_admin` no app cliente é desconhecida e não é resolvida aqui: manter o branch sem semente é inerte, mas um operador que dependa do redirect pode não ser atendido.
- Bad, because a Navbar é órfã: o smoke de tela não cobre o badge; a prova fica unitária até alguém renderizar ou remover o componente.
- Bad, because o custo de reescrever specs é real: 19 mocks, um spec que lê o fonte e outro que espia o cliente legado precisam de reescrita sem enfraquecer asserção, sob pena de verde falso.
- Bad, because `types/supabase.ts` sobrevive com 5 importadores e o PG do Nest é instância distinta do PG do Supabase local (INFERÊNCIA): a remoção do cliente não remove todo acoplamento herdado nem prova topologia.
- Bad, because D-06 golden está BLOQUEADO e E2 aberto: nenhuma paridade com baseline e nenhuma afirmação de isolamento em produção é sustentável nesta fatia.

## 6. Pros and Cons of the Options

### A escolhida — retirar a autoridade Supabase do browser (D-02..D-05)

- Good, because cada dependência é substituída por uma fonte já existente ou congelada com contrato explícito, sem criar segunda autoridade de saldo, papel, status ou regra.
- Good, because a poda é mensurável por grep, typecheck, build e suíte, e o backfill fica declarado como operação de dados separada, com dono e paridade.
- Bad, because depende de reescrita de specs, autorização de backfill, decisão futura sobre tipos legados e conferência de topologia; nenhuma delas é feita por este ADR.

### B descartada — endpoint Nest de recalc mantendo a chamada do cliente (D-02 B-2)

- Good, because daria um reparo de saldo sob demanda se existisse necessidade operacional.
- Bad, because não há consumidor nem evidência de necessidade; expõe escrita contábil pelo browser, exige posse, rate limit e teste próprios e mantém dois gatilhos para o mesmo número.

### C descartada — endpoint dedicado de papel (D-03 C-2)

- Good, because isolaria o dado do guard em uma rota pequena.
- Bad, because duplica `GET /auth/me`, que já é contrato-validado, e amplia superfície sem ganho de segurança; o gate do `/internal` não é reimplementado pelo guard.

### D descartada — endpoint novo de status (D-04 E-2) e retenção do cookie-storage (F-2)

- Good, because o endpoint novo permitiria um contrato próprio e o cookie-storage evitaria apagar um adapter de sessão.
- Bad, because o health já distingue up/down e é público, o endpoint seria superfície sem informação nova, e o cookie-storage não tem consumidor nem teste que o justifique.

### E descartada — proxy Nest do `public.rules` legado (D-05 G-3) e aplicação no import (G-2)

- Good, because o proxy reusaria a tabela existente e a aplicação no import moveria o matching para o servidor.
- Bad, because o proxy acopla dois bancos e exige grants no legado, enquanto a aplicação no import muda o que o usuário vê no staging e perde a pré-visualização; a topologia é premissa não confirmada.

### F descartada — descartar a pré-categorização (D-05 G-4)

- Good, because seria a menor mudança e sem dependência nova.
- Bad, because refuta H4 por regressão funcional: o OFX importaria sem aplicar as regras que o dono já configurou.

## 7. Confirmation

Nenhum comando de teste, smoke, gate de código, spike ou consulta a banco é reivindicado como executado neste ADR. São critérios executáveis para a fatia:

- Forma: `node .agents/skills/adr-authoring/scripts/check-adr.mjs .spec/prd/frontend-supabase-removal-nest/ADRs/ADR-001-supabase-borda/ADR.md` passa nas 37 verificações de presença e forma; não prova semântica.
- Ledger: `runPrdChecks` canônico (`.opencode/plugins/lib/prd-adr-pipeline/checks.mjs`) devolve PRD-01 PASS e ADR-02 PASS; ADR-01 só passa quando `SPEC.md` e `TASKS.md` existirem no diretório do ADR, artefatos do `sdd-compiler` fora deste batch.
- Poda: `grep -rn "@/lib/supabase" frontend/src` vazio; glob de `frontend/src/lib/supabase*.ts` vazio; `@supabase/supabase-js` ausente de `package.json` se 0 importadores; typecheck, build e suíte da raiz verdes; 19 `vi.mock` e o import direto do spec removidos ou reescritos.
- Guard (teste com store controlado): `user` renderiza o tenant; `super_admin` redireciona a `/internal`; papel ausente renderiza o tenant e nunca `/internal`; troca de conta A para B para C não reaproveita papel; 0 chamada a `@/lib/supabase`; nenhum frame de rota privada sem decisão de guarda.
- Saldo (integração com PG real): após create, update, transfer e import OFX, o saldo da tela bate com o servidor; o PATCH do frontend não carrega saldo; não resta `supabase.auth.getUser` nem update de `current_balance_cents` no browser; um caso de saldo negativo recebe 409 do servidor e nada é persistido.
- Navbar (unitário): `fetch` 200 vira `connected`; 503 vira `offline`; rejeição de rede vira `offline`; 0 consulta a `tenants`; health é público. Sem smoke de tela enquanto a Navbar não tiver site de render.
- Regras (PG real, 2 donos): `GET /rules` de A devolve só regras de A na ordem congelada; B não vê regra de A; payload com campo de dono ou extra recebe 400 nomeando o campo; envelope v1 com `version` e `data`; staging de A aplica as mesmas regras e não sobrescreve categoria manual.
- Backfill (quando autorizado, staging, contas descartáveis): relatório por dono com contagem legada igual à migrada; 0 regra de outro dono; regras órfãs listadas, não silenciadas; reexecução sem duplicar; legado permanece somente leitura e intocado.
- Escopo: `git diff` sem `supabase/`, migrations legadas, topologia ou config de produção; 0 afirmação de isolamento em produção; E2 citado como staging local; golden BLOQUEADO.

## 8. Implicações para desenvolvimento

- depende-de: PRD `.spec/prd/frontend-supabase-removal-nest/PRD.md` §16 aprovado 2026-12-16 (`PRD.md:318-324`); D-02..D-05 decididas (`PRD.md:264-277`); RESEARCH `.spec/prd/frontend-supabase-removal-nest/RESEARCH.md` 504 linhas (§0 pareceres, §3 inventário, §5 D-02, §6 D-03, §7 D-04, §8 D-05, §11 riscos, §12 premissas); sessão Nest em `GET /auth/me` (`auth.controller.ts:50-62`; `shared-contracts/src/v1/index.ts:334-346`) e `fetchWithAuth` (`session.ts:252-273`); fórmula única e recalc transacional (`transactions.service.ts:131-176,490-492,548-557`; `ofx.service.ts:157-164`); health público (`health.controller.ts:5-17`); contrato v1 (`shared-contracts/src/v1/index.ts`); `public.rules` legado como fonte congelada de leitura (`0001_fundacao.sql:95-102,193,231-232`; `0003_ingestao.sql:28-29`); arquitetura herdada `ADR-001 auth-borda`, `reads-borda`, `writes-borda`, `edge-auth-borda`, `invite-borda`; brain `frontend-supabase-removal-ciclo`, `frontend-supabase-removal-decisoes`, `control-plane-arquitetura-java-ready`; Jira `AF-13`.
- Interface congelada: guard sem cliente Supabase, papel exclusivamente de `user.role` da sessão `/auth/me`, branch `super_admin` para `/internal` mantido, papel ausente tratado como usuário comum no tenant, `/internal` com gate próprio inalterado, nenhuma semente nova; Navbar com status por `GET /health` público e `response.ok`, sem `tenants` e sem endpoint novo; nenhuma escrita de saldo no browser, recalc e helpers órfãos removidos, servidor único e transacional, sem rota de recalc; `GET /rules` sob `AuthGuard`, dono `Principal.sub`, envelope v1 com `version: 'v1'` e `data`, itens `strictObject` com `keyword` de 1 a 120 após trim, `targetCategoryId` uuid e `priority` inteiro, ordem `priority ASC, keyword ASC, id ASC`, 400 nomeando campo extra ou de dono; tabela `cliente.rules` com dono, keyword, categoria alvo e prioridade, DDL literal e nomes de coluna na SPEC; backfill do legado declarado, não executado, condicionado a autorização HITL, spike de paridade e topologia confirmada; `lib/supabase*.ts` podada, cookie-storage removido, `@supabase/supabase-js` fora se 0 importadores; nenhuma edição de `supabase/`, migration legada ou topologia de produção. Qualquer mudança nesses pontos exige novo ADR com `superseded-by`.
- Dev respeitar: substituir a fonte legada pela substituta nomeada antes de apagar a última referência, sem janela sem guarda; nunca forjar claim, montar Bearer Supabase à mão nem usar `service_role` no frontend; filtrar regra explicitamente por dono mesmo com RLS, porque o RLS do legado não protege a conexão do Nest; não aceitar dono no payload; não logar ou ecoar e-mail, token, `sub`, id de terceiro, saldo alheio ou detalhe de banco; não tocar em `AccountRow`/`types/supabase.ts` nesta fatia; atualizar manifesto e espelho de dívida se o escopo permitir (Q-07); reescrever specs removendo mock sem remover asserção; provar saldo no backend com PG real; manter o staging aplicando regras puras e nunca sobrescrever categoria manual.
- Fora desta decisão: remoção de `supabase/`, migrations legadas ou dados; topologia, grants, RLS, deploy de produção e qualquer afirmação de isolamento em produção; MFA nova, recuperação e troca de senha; remoção de `VITE_SUPABASE_*` ou config de deploy sem novo PICCO; tela/componente novo de UI; escrita direta no Supabase como atalho; claim forjada ou `service_role`; `admin-invite-user`; tenant, billing, PSP e webhooks; edição de `.agents/rules/**`, `.agents/schemas/**`, `.agents/agents/**`, `opencode.json` ou `harness.config.json`; `SPEC.md`, `TASKS.md`, código, migration além do desenho aqui congelado, config, estado, branch real, commit, PR, merge e Jira; D-06 golden formal, D-07 release e E2.

## 9. Rastreabilidade

- PRD: `.spec/prd/frontend-supabase-removal-nest/PRD.md` — `prd-id: frontend-supabase-removal-nest`; §16 aprovado em 2026-12-16 (`PRD.md:318-324`); RESEARCH em `.spec/prd/frontend-supabase-removal-nest/RESEARCH.md` (504 linhas).
- PRD §16: aprovado por HITL humano em 2026-12-16; autoriza RESEARCH e ADR-INDEX mais ADR-001, não código, merge ou cutover sem os próximos HITL (`PRD.md:320`). D-02..D-05 decididas em `PRD.md:264-277` e no brain `regras/projetos/atlas-financeiro/frontend-supabase-removal-decisoes`; D-06 e D-07 seguem com dono.
- Handoff: `.agents/skills/product-discovery-prd/assets/adr-handoff.md` é o template canônico; campos mapeados de `PRD.md` §6, §7, §8, §13, §14, §16 e de `RESEARCH.md` §0, §2, §3, §5, §6, §7, §8, §10, §11, §12, §15. Não há instância preenchida separada neste ciclo — limitação declarada, não substituída por palpite.
- Requisito ou seção de origem: RF-01..RF-07 e NFR-01..NFR-05 (`PRD.md:121-134`); PRE-01..PRE-12 (`PRD.md:98-115`); §7 (`PRD.md:140-153`); §13 (`PRD.md:252-262`); §14 D-02..D-05 (`PRD.md:264-277`); §16 (`PRD.md:318-324`); RESEARCH §5 (D-02), §6 (D-03), §7 (D-04), §8 (D-05), §9 (D-06), §10 (estratégia de prova), §11 (riscos), §12 (premissas).
- Parecer técnico: `RESEARCH.md` §0 (síntese e viabilidade), §3 (inventário por dependência), §4 (lacunas do backend), §5..§8 (alternativas por decisão), §9 (D-06 BLOQUEADO), §10 (prova proposta, nada executado), §11 (riscos), §12 (premissas P-01..P-06, Q-01..Q-05). Parecer é insumo, não aprovação.
- Jira: `AF-13` (História; Development Ready conforme registro do ciclo); nenhuma escrita em Jira neste batch.
- Brain: `regras/projetos/atlas-financeiro/frontend-supabase-removal-decisoes` (D-02..D-05 por HITL 2026-12-16; D-06 BLOQUEADO; tipos Database e topologia PG registrados), lido integralmente nesta sessão; `regras/projetos/atlas-financeiro/frontend-supabase-removal-ciclo` (escopo da fatia, aceite herdado) e `arquitetura/projetos/atlas-financeiro/control-plane-arquitetura-java-ready` (fronteira modular, contrato v1 como ACL, domínio puro) também lidos integralmente; `sessoes/atlas-financeiro/2026-12-16-frontend-supabase-removal-research` lido como handoff.
- Branch planejada: `adr/frontend-supabase-removal-nest/01-supabase-borda`; índice com `merge: —`.

## 10. Desvio do PRD

| ID | O que desvia do PRD | Motivo | Aprovação | Guarda |
|---|---|---|---|---|
| DV-01 | Papel do guard passa de `profiles.role` no Supabase para `user.role` de `/auth/me` no store | O cliente Supabase sai do frontend; o contrato já entrega o papel do banco | D-03 decidida por HITL humano em 2026-12-16 (`PRD.md:270`; brain `frontend-supabase-removal-decisoes`) | Teste de guard por papel e troca de conta A, B, C; smoke de rota interna |
| DV-02 | Recalc e escrita de saldo do cliente removidos em favor da autoridade do servidor, sem endpoint de recalc | Servidor já detém fórmula única, lock, transação e recusa de negativo; cliente sem consumidor de produção | D-02 decidida por HITL humano em 2026-12-16 (`PRD.md:269`; RESEARCH §5) | Integração com PG real após create, update, transfer e OFX; grep sem escrita de saldo no browser |
| DV-03 | Regras de OFX passam de `public.rules` via cliente Supabase para `GET /rules` no Nest com `cliente.rules` e backfill declarado | Elimina a última dependência de dados do OFX; dono no servidor | D-05 decidida por HITL humano em 2026-12-16 (`PRD.md:272`; RESEARCH §8) | Teste de 2 donos, contrato estrito e staging com o mesmo efeito |
| DV-04 | Status da Navbar passa a usar `GET /health` público | `tenants` sai do cliente; health já sonda o banco | D-04 decidida por HITL humano em 2026-12-16 (`PRD.md:271`; RESEARCH §7) | Teste unitário com 200, 503 e rejeição; 0 consulta a `tenants` |
| DV-05 | `@supabase/supabase-js` sai de `package.json` e `lib/supabase*.ts` é podada | 0 importadores após DV-01..DV-03 | D-04 decidida por HITL humano em 2026-12-16 (`PRD.md:271`) | Grep de M1 vazio; typecheck, build e suíte verdes; manifesto conferido |

A tabela de desvios do PRD (`PRD.md:170-176`) ainda diz aprovação pendente em §16; a decisão posterior de D-02..D-05 em §14 e no brain é a aprovação registrada, sem edição do PRD por este artefato. Divergência de redação declarada, não silenciada.

## 11. Perguntas abertas

| ID | Pergunta | Dono | Prazo |
|---|---|---|---|
| Q-01 | Quem é `super_admin` no app cliente? Auditar dados legados de `profiles.role` e decidir entre manter o branch sem dado, migrar/semear em `cliente.credenciais` (a coluna aceita) ou declarar que o papel não existe mais no app cliente. Sem decisão, nenhuma semente é criada e o branch fica inerte | humano | antes do cutover |
| Q-02 | Backfill de regras: autorizado? Com qual FK para `cliente.categories` e qual destino para regras órfãs? Qual o resultado do spike de contagem por dono e paridade? Sem autorização e sem prova, H4/PRE-07/PRE-08 não fecham com paridade | humano + ops, com engineer | antes do cutover |
| Q-03 | Os tipos `Database` de Supabase (`types/supabase.ts`, 5 importadores) saem em fatia própria? Nesta fatia só `AccountRow` é preservado | arquiteto + frontend-engineer | próxima fatia |
| Q-04 | A topologia PG real confirma `CLIENTE_DATABASE_URL` no PG do Nest em 55432 e o legado Supabase em 55322? `.env.local` não foi lido; nenhum DSN é registrado aqui | engineer + ops | antes de qualquer backfill |
| Q-05 | D-06: qual baseline de paridade, roteiro de smoke e golden? Sem baseline versionada, golden permanece BLOQUEADO | qa-engineer + humano | antes do fechamento |
| Q-06 | D-07: release alvo, janela operacional e limite de linguagem sobre E2 (staging local, 0 afirmação de produção) | humano + ops | antes do fechamento |
| Q-07 | **Decidida em 2026-12-16 pelo orquestrador**: o manifesto `frontend/docs/debt-files.json` segue a realidade com 43 entradas, sem reverter; a entrada de `useOfxLegacyRules` foi movida para `DEBT_MIGRATED_FROM_INVENTORY`; a regra G-02 órfã de `@/lib/supabase` foi removida. Fonte: brain `regras/projetos/atlas-financeiro/frontend-supabase-removal-q07` | orquestrador (decidida) | 2026-12-16 |
| Q-08 | Navbar e Footer órfãs: renderizar em algum layout ou remover em decisão futura? A fatia migra o status, mas não há tela para provar | product-manager + humano | antes do fechamento |

## 12. More Information

Tabela decisão para fonte (busca literal do pedido no brain mais leitura integral dos hits que sustentam a decisão; snippet não é fonte):

| Decisão | Camada, escopo e caminho |
|---|---|
| D-02..D-05 decididas por HITL em 2026-12-16; D-06 BLOQUEADO; tipos Database e topologia PG | `regras/projetos/atlas-financeiro/frontend-supabase-removal-decisoes` |
| Escopo da fatia 6, fora declarado, aceite e padrão herdado | `regras/projetos/atlas-financeiro/frontend-supabase-removal-ciclo` |
| Fronteira modular Java-ready, contrato v1 como ACL e domínio puro | `arquitetura/projetos/atlas-financeiro/control-plane-arquitetura-java-ready` |
| Handoff do RESEARCH | `sessoes/atlas-financeiro/2026-12-16-frontend-supabase-removal-research` |
| Forma e campos do ADR | `.agents/skills/adr-authoring/assets/adr-template.md`; `.agents/skills/adr-authoring/scripts/check-adr.mjs` |
| Convenção local de 15 seções e ledger | `.spec/prd/control-plane-edge-auth-nest/ADR-INDEX.md`; `.spec/prd/control-plane-edge-auth-nest/ADRs/ADR-001-edge-auth-borda/ADR.md` |

Divergências do RESEARCH registradas (não silenciosas): `types/supabase.ts` sobrevive a M1/M2/M3 com 5 importadores (§2.3, N-02); PG do Nest em 55432 diferente do PG do Supabase local em 55322 é INFERÊNCIA de `supabase/config.toml:34`, `.env.example:6` e `scripts/migrate-dev.sh:2`, com P-04 não validada porque `.env.local` não foi lido (§4.1, §12); `useOfxLegacyRules.spec.ts` lê o fonte e exige `supabase.from('rules')` (N-05); `internal-client-real-client.spec.ts` espia `supabase.auth.getSession` (N-06); 19 mocks órfãos (R-06); Navbar e Footer órfãs sem site de render (N-01); manifesto e espelho de dívida obsoletos (N-07); D-06 golden BLOQUEADO (§9); E2 aberto; spikes propostos e não executados (§10); nenhuma fonte externa consultada pelo RESEARCH (§0.4).

Fontes externas: nenhuma consultada por este ADR. Nenhuma biblioteca, API ou padrão externo novo é recomendado: o stack já está instalado no destino e a direção modular foi ratificada nas fatias 1–5. Fontes herdadas são locais (`ADR-001 auth-borda`, `reads-borda`, `writes-borda`, `edge-auth-borda`, `invite-borda`) e o brain. Onde não há fonte local, está rotulado premissa: origem de `super_admin` (P-01), suficiência de `cliente.credenciais.role` para o guard (P-02), exportabilidade das regras legadas (P-03), DSN real do Nest (P-04), consumidor do recalc (P-05, validada por grep) e Navbar órfã (P-06, observada).

Limitações declaradas: handoff sem instância preenchida separada; `check-adr.mjs` verifica só forma; `runPrdChecks` é checagem estrutural, não prova de gate semântico; nenhum teste, smoke, spike, branch, commit, PR, merge ou escrita em Jira é reivindicado; nenhum dado de backfill, DSN ou número de regras é conhecido.

## 13. Segurança, dados e DDL

Dono exclusivamente de `Principal.sub` em `GET /rules`; nenhum `user_id`, `sub` ou identificador de dono entra no request. `strictObject` rejeita campo extra nomeando-o. O guard não é autorização: papel decide UX de redirect, `/internal` continua protegido pelo gate do operador, e um papel ausente nunca abre o painel interno. A Navbar consome health público, que não devolve dado de tenant. Falha fecha em erro nomeado sem PII: nenhuma resposta ou log carrega e-mail, token, `sub`, id de terceiro, saldo alheio ou detalhe de banco.

Segredo: a anon key sai com a lib quando RF-05 fechar; nenhuma `service_role` no frontend, em log ou em mensagem; as variáveis `VITE_SUPABASE_*` ficam sem leitor no código e só saem do deploy com novo PICCO. Dados: `public.rules` é lido hoje sob RLS por dono (`0001_fundacao.sql:231-232`); a leitura Nest replica o filtro por dono explicitamente, porque o RLS do legado não protege a conexão do Nest, e nunca expõe regra alheia. O backfill lê o legado em modo somente leitura, não apaga nem edita a origem, exige relatório de paridade e autorização; nenhum dado é copiado por este ADR.

DDL: a tabela `cliente.rules` é desenhada na SPEC a partir da forma congelada no §8, com dono obrigatório, keyword, categoria alvo e prioridade, grants só ao papel da app sob reserva B e nenhuma migration legada editada. FK para `cliente.categories` é Q-02: uma regra legada apontando para categoria inexistente quebraria o backfill e precisa de destino declarado. Nomes literais de coluna, tipos e índice pertencem à SPEC; nenhum DSN ou segredo é inventado aqui.

E2 permanece aberto: staging local isolado, contas descartáveis, limpeza ao final. Este ADR não afirma isolamento em produção, não escreve policy, grant ou config de produção e não reivindica resultado de teste, spike ou smoke.

## 14. Rollback

Da decisão, antes do HITL: remover a linha 1 de `ADR-INDEX.md` e este diretório; nenhum código, migration, config, estado, branch, commit, PR, merge ou Jira foi tocado.

Da fatia, após implementação: rollback por dependência, mantendo o legado congelado até 0 referências. Guard: refiar o papel ao caminho anterior enquanto a lib existir, sem apagar a substituta antes de a legada voltar, e sem nunca criar janela sem guarda. Saldo: restaurar a chamada anterior só se o servidor não cobrir o caso, o que o RESEARCH não encontrou; não recriar segunda autoridade. Navbar: voltar a consultar a fonte anterior só com a lib presente; health não tem escrita, então reverter o badge é trocar a fonte. Regras: voltar ao leitor legado enquanto `public.rules` existir; a tabela `cliente.rules` é aditiva e pode permanecer. Poda: reintroduzir `lib/supabase*.ts` e a dependência apenas se houver importador, pelo mesmo PR de reversão. Backfill: não apagar dados migrados automaticamente; reverter exige decisão de ops com export/backup, e o legado permanece intacto como fonte. Nunca no rollback: editar ou apagar `public.rules`, migrations legadas, policies ou services do Supabase; `DROP`/`DELETE` em massa; reescrever este ADR.

Sinais de aborto (PRD §2): regressão de guarda, usuário comum em `/internal`, `super_admin` preso no tenant, status que não reflete o backend, saldo divergente após escrita, OFX sem regras ou com regras de outro dono, 401 em página limpa, erro de console, import remanescente de `@/lib/supabase`, quebra de typecheck/build/suíte. Prazo: imediato, durante o smoke de fechamento, antes do PR.

## 15. Handoff

Objetivo: registrar a decisão arquitetural da fatia 6 (`frontend-supabase-removal-nest`, AF-13) — retirar a autoridade Supabase do frontend, substituindo guard, status, saldo e regras de OFX por fontes Nest e podando a lib, dentro da arquitetura ratificada nas fatias 1–5. Decisões congeladas: D-02 remover recalc e helpers órfãos do cliente sem endpoint, servidor único e transacional; D-03 guard por `user.role` de `/auth/me`, branch `super_admin` mantido, sem semente nova; D-04 Navbar por `GET /health`, cookie-storage removido, lib podada e dependência fora se órfã; D-05 `GET /rules` com `cliente.rules`, contrato v1 `keyword`/`targetCategoryId`/`priority` e backfill declarado do legado, não executado. Origem: PRD §14 e §16, RESEARCH de 504 linhas, brain e Jira `AF-13`.

Paramos em ADR mais índice; sem `SPEC.md`, `TASKS.md`, código, migration, branch, commit, PR, merge ou escrita em Jira. Pendências: Q-01 origem de `super_admin` (humano), Q-02 autorização e desenho do backfill (humano + ops + engineer), Q-03 tipos Database em fatia própria (arquiteto + frontend-engineer), Q-04 topologia PG real (engineer + ops), Q-05 D-06 paridade/smoke/golden (qa-engineer + humano), Q-06 release e E2 (humano + ops), Q-07 manifesto de dívida (frontend-engineer + orquestrador), Q-08 Navbar/Footer órfãs (product-manager + humano). Divergências registradas no ledger e em §10/§12: tipos Database com 5 importadores, PG do Nest diferente do PG do Supabase local por inferência, spec que lê o fonte, spec que espia o cliente legado, 19 mocks órfãos, Navbar órfã, manifesto obsoleto, D-06 BLOQUEADO e E2 aberto. Próximos passos: humano revisar e aprovar este ADR; `sdd-compiler` produzir SPEC e TASKS; engenharia executar a matriz de prova em PG real, o smoke na tela e o backfill somente após autorização. Nenhuma aprovação automática.
