# PRD — Leituras admin do control plane no Nest (`control-plane-admin-reads-nest`)

> **prd-id**: `control-plane-admin-reads-nest` · casa em `.spec/prd/control-plane-admin-reads-nest/` · **Jira**: `AF-9` (História, Backlog, criada 2026-12-10)
> **Escopo de escrita**: somente este PRD e a issue `AF-9` com 1 comentário do product-manager. RESEARCH.md, ADR-INDEX, ADR, SPEC, TASKS, código, branch, commit e PR não são escritos aqui.
> **Idioma**: pt_BR · **Data do registro**: 2026-12-10 · **§16**: aprovado em 2026-12-10 (HITL).
> **Regras que governam a fatia**: `brain: regras/projetos/atlas-financeiro/control-plane-auth-ciclo`, `brain: regras/projetos/atlas-financeiro/control-plane-auth-decisoes-tecnicas`, `brain: arquitetura/projetos/atlas-financeiro/control-plane-arquitetura-java-ready`, `brain: regras/global/global/backend-exige-frontend-integrado`, `brain: regras/global/global/checklist-fechamento-fatia-migracao`, `brain: regras/global/global/jira-transicao-por-agente`, `brain: regras/projetos/atlas-financeiro/e2-escopo-staging-local` (2026-12-05 a 2026-12-10).

## 1. Cabeçalho

- Status: aprovado (§16) — RESEARCH entregue; ADR pendente
- Decisor: humano — decisão de continuar a migração do control plane pela fatia 2 registrada em 2026-12-06/07
- Aprovador: humano — §16 aprovado em 2026-12-10
- Data: 2026-12-10
- Release alvo: a definir — nenhuma data inventada (D-07)
- Fontes: decisão humana 2026-12-06/07 (PICCO); `frontend/src/internal/data/internal-client.ts:14,55-76,99-110,151-189`; `frontend/src/internal/ui/use-internal-read.ts:26-66`; `frontend/src/internal/data/internal-http.ts:24-35,157-174,202-220`; `frontend/src/internal/data/internal-types.ts:9-139`; `frontend/src/internal/pages/internal-tenants-page.tsx:72-94,243-255,302-345,363-431`; `frontend/src/internal/pages/internal-tenant-detail-page.tsx:89,131,225,264,319-326,465-493,499-589`; `frontend/src/internal/pages/internal-audit-page.tsx:48-52,89-102,145-150`; `frontend/src/internal/pages/internal-home-page.tsx:63-65,113-200`; `frontend/src/internal/pages/internal-telemetry-page.tsx:32,77-148`; `frontend/src/internal/internal-tree.tsx:52-84`; `frontend/src/internal/data/mfa-recovery-supabase.ts:17,34-36`; `frontend/docs/debt-files.json:21,24`; `scripts/check-internal.mjs:59-61,268-288`; `backend/apps/control-plane/src/app.module.ts:9-21`; `backend/apps/control-plane/src/auth/auth.guard.ts:27-52`; `backend/apps/control-plane/src/auth/public/index.ts:1-22`; `backend/apps/control-plane/src/operator-auth/operator-auth.module.ts:58-132`; `backend/apps/control-plane/src/operator-auth/adapters/http/operator-auth.controller.ts:98-223`; `backend/apps/control-plane/src/operator-auth/public/operator-auth.facade.ts:33-88`; `backend/apps/control-plane/src/database/database.providers.ts:14-24`; `backend/migrations/012_control_plane_auth.sql:9-24,157-164`; `backend/libs/shared-contracts/src/v1/index.ts:872-951`; `frontend/src/contract/v1.ts:192-217`; `supabase/migrations/0031_admin_tenant_list_order.sql:33-104`; `supabase/migrations/0036_tenants_trgm.sql:51-123`; `supabase/migrations/0039_fix_gates_search_path_escape.sql:81-219`; `supabase/migrations/0042_internal_admin_reads.sql:26-109`; `supabase/migrations/0043_admin_get_tenant_volatile.sql:21-69`; `supabase/migrations/0032_admin_audit_readable.sql:107`; `supabase/migrations/0037_mfa_aal2.sql:39-99,132-190`; `supabase/migrations/0060_billing_read_rpcs.sql:159-247`; `supabase/migrations/0064_tenant_usage_rpc.sql:58-165`; `supabase/migrations/0069_tenant_active_switching.sql:216-259`; `supabase/migrations/0071_internal_read_rpcs.sql:68-207`; `supabase/migrations/0078_tenant_onboarding_invite_ledger.sql:130-152,287-352,356-370`; `supabase/migrations/0079_tenant_onboarding_drift_repair.sql:81-147`; `supabase/migrations/0035_remove_admin.sql:66-82`; brain paths acima; Jira `AF-8` e `AF-9`

Problema: as 13 RPCs admin de leitura do control plane continuam no Supabase. A allowlist está em `frontend/src/internal/data/internal-client.ts:55-69` (o PICCO cita `:16-30`; a posição observada em 2026-12-10 difere, mas os 13 nomes são os mesmos). O único caminho de leitura das telas é `useInternalRead` (`frontend/src/internal/ui/use-internal-read.ts:26-66`), que chama `readInternalRpc` (`internal-client.ts:171-177`); este cai em `callRpc` (`:151-169`), exige a sessão Supabase legada via `hasSupabaseSession()` (`:154`) e executa `supabase.rpc` (`:158`). Sem essa sessão, a chamada falha nomeada com `InternalLegacySessionError` (`:99-110`). Após a fatia 1 (AF-8), o login do operador é emitido pelo control-plane Nest e não cria sessão Supabase; o furo de 401 em RPC admin já foi registrado como R1 em `brain: regras/global/global/backend-exige-frontend-integrado` (2026-12-05).

As 13 definições SQL vivem nas migrations Supabase e têm corpos posteriores que substituem os originais: `admin_list_tenants` e `admin_count_tenants` (`0036:51-123`, redefinidas em `0039:81-219`), `admin_get_tenant` (`0042:26-66`, recriada em `0043:21-69`), `admin_list_members` (`0042:78-109`), `list_admin_audit_page` (`0032:107`, `0033:417`, `0034:446`, `0037:132-190`), `admin_get_tenant_billing` (`0060:159-247`), `get_tenant_usage` (`0064:58-165`), `admin_list_tenant_switches` (`0069:216-259`), `admin_usage_series` e `admin_mrr_summary` (`0071:68-207`), `admin_list_pending_invites` e `admin_invite_quota` (`0078:130-152,287-352`), `admin_tenant_onboarding_state` (`0079:81-147`). Os gates dessas funções dependem do JWT do Supabase: `auth.uid()` e `auth.jwt()` via `private.is_aal2()` e `is_super_admin()` (`0035:66-82`; `0037:39-99`), e várias funções gravam trilha em `public.admin_audit` com `auth.uid()` (`0042:56-57`; `0043:49-51`; `0060:179-181`; `0064:98-99`). O papel do app no control plane (`control_plane_app_role`) só tem grants no schema `control_plane` (`backend/migrations/012_control_plane_auth.sql:157-164`; `database.providers.ts:14-24`): chamar as funções `public` a partir do Nest não reproduz autorização nem trilha por si.

A borda Nest já tem o padrão modular ratificado: `operator-auth` com `domain` puro, `application`, `adapters`, `public` (`operator-auth.module.ts:58-132`; `operator-auth.facade.ts:33-88`; `operator-auth.controller.ts:98-223`), contrato v1 aditivo em `backend/libs/shared-contracts/src/v1/index.ts:872-951` e `frontend/src/contract/v1.ts:192-217`. A arquitetura modular Java-ready está ratificada em `.spec/prd/control-plane-auth-nest/ADR-INDEX.md:15` e em `brain: arquitetura/projetos/atlas-financeiro/control-plane-arquitetura-java-ready` (2026-12-06). A fatia 1 foi mergeada em `develop@7b2912e` e a `AF-8` está Fechada (observado em 2026-12-10; handoff em `brain: sessoes/atlas-financeiro/2026-12-10-control-plane-auth-merge`).

E1 — resultado desejado? Afirmado no PICCO de 2026-12-06/07: migrar as 13 RPCs admin de leitura para endpoints v1 no control-plane Nest, com o frontend internal fiado, mantendo contrato v1 estável e domínio independente de framework (§2, §6).
E2 — cliente afetado? Inferido das telas internas e do PICCO (não nomeado explicitamente): operador interno do control plane que usa `/internal` (`internal-tree.tsx:52-84`) e times de backend/frontend que mantêm a fatia; E2 é staging local isolado, não produção (§4, §8).

> ❓ Validação: a dor existe hoje e dói o bastante para justificar a mudança? (sim — 13 leituras admin presas à sessão Supabase em `internal-client.ts:55-69,151-169`, papel do app sem acesso a `public` em `012:157-164`, decisão humana 2026-12-06/07)

## 2. Objetivo mensurável

Levar as 13 RPCs admin de leitura para o control-plane Nest com contrato v1 aditivo e `strictObject`: cada leitura vira um endpoint tipado com o mesmo resultado da definição Supabase vigente; a autorização passa a ser a do operador (`super_admin` com MFA), com dono explícito e sem campo de dono no payload; o frontend interno troca o caminho `supabase.rpc` por `internalFetch`/`internalJson` preservando `INTERNAL_READ_RPCS`, `readInternalRpc` e as páginas; o fluxo real é verificado no browser.

- Métrica de sucesso: 13 nomes na allowlist (`internal-client.ts:55-69`) → 13 endpoints v1 no control-plane; 13 caminhos de leitura passando por `supabase.rpc` → 0; `admin_list_tenant_switches` sem consumidor hoje (observado) → endpoint existente e testado; 0 401 em página limpa no smoke das páginas internal (tenants, detalhe, auditoria, billing/MRR, usage, invites) com console limpo e 375/1280; detalhamento, janelas e donos em §5.
- Sinal de rollback: qualquer divergência de coluna, chave, ordem, clamp, default ou trilha de auditoria contra a definição Supabase vigente; 401 persistente após 1 refresh de `internalFetch`; `supabase.rpc` remanescente em um dos 13 caminhos; 403 para `super_admin` autenticado ou 200 para não-`super_admin`; console sujo ou quebra em 375/1280 → abortar o cutover e manter a fiação anterior sem apagar a substituta; prazo: imediato, durante o smoke de fechamento, antes do PR.

> ❓ Validação: o objetivo é mensurável e não descreve a solução? (sim — limiares em §5; nenhum comando de teste ou smoke foi executado por este PRD)

## 3. Contexto e hipóteses de valor

- Hipóteses de valor (C4 — cada uma com refutação observável):

| ID | Hipótese | Refutação observável | Fonte |
|---|---|---|---|
| H1 | Migrar as 13 leituras remove a dependência da sessão Supabase legada | Qualquer um dos 13 caminhos ainda exige `hasSupabaseSession()` ou chama `supabase.rpc` | PICCO 2026-12-06/07; `internal-client.ts:99-110,151-169` |
| H2 | O contrato v1 aditivo expressa as 13 formas sem transportar dono | Schema perde campo/coluna, aceita `user_id`/`sub`/`tenant_id`, ou enfraquece enum existente | `shared-contracts/src/v1/index.ts:872-951`; `frontend/src/contract/v1.ts:192-217` |
| H3 | A semântica SQL das 13 leituras é preservada no Nest | Divergência de linha, coluna, ordem, clamp, default, rótulo de erro ou perda da trilha `admin_audit` | `0039:81-219`; `0043:21-69`; `0037:132-190`; `0060:159-247`; `0064:58-165`; `0069:216-259`; `0071:68-207`; `0078:130-152,287-352`; `0079:81-147` |
| H4 | A autorização do operador substitui os gates legados sem alargar acesso | Não-`super_admin` recebe 200, `super_admin` recebe 403/401 em sessão limpa, ou MFA pendente acessa leitura sensível | `0035:66-82`; `0037:39-99`; `auth.guard.ts:27-52` |
| H5 | As páginas internas continuam funcionando sem reescrita fora da borda de dados | Alguma página exige mudança de contrato além de `use-internal-read`, ou um estado de tela desaparece | `internal-tenants-page.tsx:72-94`; `internal-tenant-detail-page.tsx:89-326`; `internal-audit-page.tsx:48-52`; `internal-home-page.tsx:63-65`; `internal-telemetry-page.tsx:32` |
| H6 | O escopo fica fechado e não vira ciclo de escrita, Edge, recuperação ou tenant | Aparece diff nas 4 escritas, Edge functions, recuperação, `lib/supabase` ou migrations legadas sem novo PICCO | `internal-client.ts:71-76`; `mfa-recovery-supabase.ts:17`; §7 |
| H7 | A fronteira domain/application/adapters é testável em TS puro | O domínio novo importa decorator Nest, Drizzle ou SQL, ou não existe teste de fronteira | PICCO 2026-12-06/07; `operator-auth.module.ts:58-132` |
| H8 | Nenhuma afirmação de isolamento em produção é feita | PRD, ADR ou handoff afirma isolamento em produção antes de E2 | `brain: e2-escopo-staging-local` (2026-12-06) |

> ❓ Validação: toda hipótese de valor tem refutação observável? (sim — H1..H8; fontes com `arquivo:linha` e data)

## 4. Evidência e oportunidade-alvo

Oportunidade-alvo: "quero abrir o painel interno, ver tenants, detalhe, auditoria, billing, consumo e convites com a minha sessão de operador, sem precisar de uma sessão Supabase que o login novo não cria".

| Oportunidade | Fonte | Data | Sinal observado |
|---|---|---|---|
| 13 leituras admin na allowlist | `frontend/src/internal/data/internal-client.ts:55-69` | 2026-12-10 | 13 nomes; o PICCO cita `:16-30`, posição antiga |
| RPC admin exige sessão Supabase legada | `internal-client.ts:99-110,151-169` | 2026-12-10 | `hasSupabaseSession()` antes do request; `supabase.rpc` no objeto |
| 4 escritas admin ficam fora | `internal-client.ts:71-76` | 2026-12-10 | `admin_override_subscription`, `admin_register_override`, `admin_cancel_invite`, `admin_repair_tenant_onboarding` |
| Único caminho de leitura das telas | `frontend/src/internal/ui/use-internal-read.ts:26-66` | 2026-12-10 | `readInternalRpc` em `:49` |
| Consumidores das 13 leituras | `internal-tenants-page.tsx:84-94`; `internal-tenant-detail-page.tsx:89,131,225,264,319-326`; `internal-audit-page.tsx:48`; `internal-home-page.tsx:63-65`; `internal-telemetry-page.tsx:32` | 2026-12-10 | 12 RPCs consumidas; `admin_list_tenant_switches` só na allowlist |
| Definições SQL com versões posteriores | `0039:81-219`; `0043:21-69`; `0037:132-190`; `0060:159-247`; `0064:58-165`; `0069:216-259`; `0071:68-207`; `0078:130-152,287-352`; `0079:81-147` | 2026-12-10 | A última `CREATE OR REPLACE` governa o contrato |
| Gates legados acoplados ao JWT Supabase | `0035:66-82`; `0037:39-99`; `0042:56-57`; `0043:49-51`; `0060:179-181`; `0064:70,84,98-99`; `0078:138,147` | 2026-12-10 | `auth.uid()`/`auth.jwt()` e trilha `admin_audit` |
| Papel do app control-plane só tem grants em `control_plane` | `backend/migrations/012_control_plane_auth.sql:157-164`; `database.providers.ts:14-24` | 2026-12-10 | Nenhum grant em `public` |
| Padrão modular da fatia 1 | `operator-auth.module.ts:58-132`; `operator-auth.facade.ts:33-88`; `operator-auth.controller.ts:98-223` | 2026-12-10 | domain/application/adapters/public |
| Contrato v1 aditivo do control plane | `backend/libs/shared-contracts/src/v1/index.ts:872-951`; `frontend/src/contract/v1.ts:192-217` | 2026-12-10 | Schemas de auth; nenhum schema de leitura admin |
| Gate G-02 pina a dívida Supabase | `frontend/docs/debt-files.json:21,24`; `scripts/check-internal.mjs:59-61,268-288` | 2026-12-10 | `internal-client.ts` e `mfa-recovery-supabase.ts` no inventário |
| Arquitetura ratificada | `.spec/prd/control-plane-auth-nest/ADR-INDEX.md:15`; `brain: control-plane-arquitetura-java-ready` | 2026-12-06 | modular monolith, domain puro, v1 como ACL |
| Fatia 1 concluída | `brain: sessoes/atlas-financeiro/2026-12-10-control-plane-auth-merge`; `git` develop em `7b2912e`; `AF-8` Fechada | 2026-12-10 | Dívidas declaradas incluem RPCs admin 13+4 |
| E2 é staging local | `brain: e2-escopo-staging-local` | 2026-12-06 | Contas descartáveis, limpeza, não produção |

> ❓ Validação: toda oportunidade cita fonte com data; ausência vira pergunta aberta? (sim — §4; ausência de schema v1 de leitura admin e de `fetch` interno dedicado registrada como observação, não como suposição)

## 5. Métricas, ledger de premissas e como medir

| Métrica ID | Métrica | Baseline | Fonte | Janela | Meta | Dono | Como medir |
|---|---|---|---|---|---|---|---|
| M1 | Endpoints v1 das 13 leituras no control-plane | 0 leituras admin no control-plane (`app.module.ts:9-21` só auth, operator-auth, health e contracts) | `backend/apps/control-plane/src/app.module.ts:9-21` | até o PR do cutover | 13 endpoints registrados, tipados e testados | backend-engineer | leitura do módulo registrado + chamadas autenticadas pela tela |
| M2 | `supabase.rpc` nos 13 caminhos | 13 nomes na allowlist; `callRpc` em `internal-client.ts:151-169` | `frontend/src/internal/data/internal-client.ts:55-69,151-169` | até o PR do cutover | 0 nos 13 caminhos; as 4 escritas permanecem | frontend-engineer | `grep -rn "supabase" frontend/src/internal/` revisado + aba Network no smoke |
| M3 | Forma do contrato v1 | Nenhum schema de leitura admin em `shared-contracts/src/v1/index.ts:872-951` | arquivo acima; `frontend/src/contract/v1.ts:192-217` | testes da fatia | 13 respostas `strictObject`; campos de dono rejeitados com 400 nomeando o campo | engineer | `grep -n "strictObject\|version: z.literal('v1')" backend/libs/shared-contracts/src/v1/index.ts` + teste com campo extra |
| M4 | Paridade de resultado por leitura | Definições Supabase vigentes (colunas, chaves, ordem, clamps, defaults) | `0039:81-219`; `0043:21-69`; `0037:132-190`; `0060:159-247`; `0064:58-165`; `0069:216-259`; `0071:68-207`; `0078:130-152,287-352`; `0079:81-147` | testes da fatia + smoke | Mesmas colunas/chaves, mesma ordem, mesmos clamps e defaults; `bigint` sem perda de precisão no contrato | backend-engineer + qa-engineer | teste de paridade contra fixture de staging local; comparação de shape por RPC |
| M5 | Autorização equivalente | Gates legados `is_admin()`/`is_super_admin()` com `auth.uid()`/`aal2` (`0035:66-82`; `0037:39-99`) | arquivos acima; `auth.guard.ts:27-52` | testes da fatia + smoke | `super_admin` com MFA recebe 200; não-`super_admin` e MFA pendente recebem 403/401 nomeado | backend-engineer + qa-engineer | teste com 2 donos (operador A `super_admin`, operador B sem papel) + smoke |
| M6 | Erros nomeados e sem PII | RPCs legadas devolvem rótulos Postgres crus (`not-admin`, `tenant-not-found`, `usage-range-invalid`) | migrations acima | testes da fatia + smoke | Envelope v1 nomeado por caso; nenhum documento, e-mail, token, `sub` ou id de outro dono na mensagem | backend-engineer | forçar tenant inexistente, range inválido, não-admin e payload com dono; ler a resposta |
| M7 | Trilha de leitura auditada | `admin_get_tenant`, `admin_get_tenant_billing` e `get_tenant_usage` inserem `admin_audit` com `auth.uid()` | `0043:49-51`; `0060:179-181`; `0064:98-99` | testes da fatia | Decisão registrada em D-03/D-05: trilha preservada com ator explícito, ou mudança aprovada por humano; nenhuma perda silenciosa | engineer + humano | consulta à trilha após cada leitura auditada em staging local |
| M8 | Smoke das páginas internal | Não executado neste PRD | `brain: checklist-fechamento-fatia-migracao` (2026-12-05) | fechamento da fatia | tenants, detalhe (overview, usage, billing, members, trail), auditoria, home (MRR), telemetria e invites: 0 401 em página limpa, console limpo, 375/1280 | qa-engineer | browser real em staging local; checklist de §12 integralmente marcado |
| M9 | Gates de código | Não executados neste PRD | PICCO 2026-12-06/07 | antes de PR/Fechada | backend `test:run`/`test:gate`/`typecheck`/`build` 0; raiz `test:run`/`typecheck`/`check:internal` 0 | orquestrador | execução pelos agentes responsáveis + comentário por gate em `AF-9` |
| M10 | Fronteira de domínio | Nenhum módulo de leitura admin existe | `backend/apps/control-plane/src/` | testes da fatia | `domain` sem import de `@nestjs`, Drizzle ou SQL; `public/` como única superfície; teste de fronteira verde | backend-engineer | `grep -rn "@nestjs\|drizzle\|from 'pg'" <domain>` + teste dedicado |

Ledger de premissas (C2) — cada premissa fica aberta, validada ou refutada; nenhuma é tratada como fato:

| ID | Premissa | Categoria | Teste | Critério de parada | Responsável | Status |
|---|---|---|---|---|---|---|
| PRE-01 | O contrato v1 aceita 13 acréscimos de leitura sem editar schemas existentes e sem transportar dono | técnica | validar requests com `user_id`, `sub` e `tenant_id`; comparar `index.ts` antes/depois | schema existente alterado de forma incompatível, ou campo de dono aceito | engineer | aberta |
| PRE-02 | A autorização do control-plane (role `super_admin` + MFA) reproduz a decisão de `is_admin()`/`is_super_admin()` para leitura | técnica/segurança | percorrer os 4 estados de gate da 0051 com operador de teste | não-admin recebe 200, MFA pendente recebe 200, ou super_admin recebe 403 | engineer + qa-engineer | aberta |
| PRE-03 | O SQL das leituras pode executar no control-plane sem grant excessivo ou cópia silenciosa | técnica | inspecionar grants de `012:157-164` e a decisão D-03 | grant amplo em `public` sem aprovação, ou função sem paridade | engineer + humano | aberta |
| PRE-04 | A definição Supabase vigente de cada leitura é a última `CREATE OR REPLACE` (não a migration de origem) | técnica | comparar as migrations citadas em §1 por função | paridade feita contra corpo obsoleto | engineer | aberta |
| PRE-05 | Filtros, clamps, defaults e ordenação atuais podem ser preservados no contrato | técnica | matriz por RPC em D-04 | qualquer default/ordem/clamp perdido | engineer | aberta |
| PRE-06 | A fachada do frontend preserva `INTERNAL_READ_RPCS`, `readInternalRpc`, tipos e erros usados pelas páginas | técnica | comparar exports antes/depois e rodar `check:internal` | export removido, tipo da página quebrado, ou G-02 vermelho fora do inventário | frontend-engineer | aberta |
| PRE-07 | A paridade pode ser medida com 2 donos e dados de staging local descartáveis | ética/técnica | criar operador A `super_admin`, operador B sem papel e 2 tenants de teste | dado real usado, ou paridade afirmada sem fixture | qa-engineer | aberta |
| PRE-08 | O golden continua bloqueado sem baseline e o smoke pode cobrir as páginas sem número inventado | negócio | executar o roteiro de D-06 | golden reivindicado, ou 0 401 afirmado sem execução | qa-engineer + humano | aberta |
| PRE-09 | O escopo permanece fechado: 4 escritas, Edge functions, recuperação, `lib/supabase` e migrations legadas intocados | negócio | `git diff` e checagem de §7 antes de cada PR | item de §7 em diff sem novo PICCO | orquestrador | aberta |
| PRE-10 | Nenhuma afirmação de isolamento em produção é feita | ética | revisar linguagem do PRD, ADR e handoff | afirmação de isolamento em produção antes de E2 | orquestrador | aberta |

> ❓ Validação: premissas críticas têm categoria, teste e critério de parada? (sim — PRE-01..PRE-10)

## 6. Escopo

Entra: módulo de leitura admin no control-plane Nest com domínio puro, casos de uso, adapters SQL e `public/`; 13 endpoints v1 no contrato aditivo `strictObject`; autorização do operador (`super_admin` com MFA) e erros nomeados; decisão registrada sobre a trilha `admin_audit`; client HTTP no frontend interno preservando `INTERNAL_READ_RPCS`, `readInternalRpc` e as páginas; testes de backend, frontend, fronteira e 2 donos; smoke no browser. As 4 escritas admin, Edge functions, recuperação de MFA/senha e `lib/supabase` permanecem.

| ID | História | Critério observável | Prioridade | Motivo | Origem | Risco |
|---|---|---|---|---|---|---|
| RF-01 | Operador precisa listar tenants com busca, status, ordenação e paginação sem sessão Supabase | endpoint v1 de `admin_list_tenants` com as 10 colunas de `0039:89-100`; sort em `created_at`, `name`, `plan`, `status`; busca com escape de LIKE; `p_limit` 1..100; `p_offset` >= 0; `internal-tenants-page.tsx:84` consome via HTTP | alta — decisão humana 2026-12-06/07; dado: `internal-client.ts:55-69`; `0039:81-164` | é a porta do control plane | PICCO; `0039:81-219`; `internal-tenants-page.tsx:72-94` | paridade de busca e ordenação |
| RF-02 | Operador precisa do total de tenants coerente com a lista filtrada | endpoint v1 de `admin_count_tenants`; mesmo predicado de RF-01; inteiro exato no contrato; `internal-tenants-page.tsx:85` | alta — dado: `0039:169-219`; `internal-tenants-page.tsx:340-345` | paginação sem total é falsa | PICCO; `0039:166-219` | `bigint` virar string ou arredondar |
| RF-03 | Operador precisa abrir o detalhe de um tenant | endpoint v1 de `admin_get_tenant` com as 8 colunas de `0043:22-31`; tenant inexistente 404 nomeado; comportamento de trilha decidido em D-03/D-05 | alta — dado: `0043:21-69`; `internal-tenant-detail-page.tsx:319-321` | é a raiz do detalhe e das abas | PICCO; `0042:26-66`; `0043:21-69` | perder a trilha `admin_audit`; PII de documento |
| RF-04 | Operador precisa listar membros do tenant | endpoint v1 de `admin_list_members` com `user_id`, `role`, `created_at`, ordem `created_at` ASC; `internal-tenant-detail-page.tsx:225` | alta — dado: `0042:78-109` | aba Membros | PICCO; `0042:78-109` | id de membro exposto em log |
| RF-05 | Operador precisa ler a trilha de auditoria filtrada e paginada | endpoint v1 de `list_admin_audit_page` com as 9 colunas de `0037:138-148`; whitelist de 9 ações (`0037:164-168`); ordem `at` DESC, `id` ASC; clamp; `internal-audit-page.tsx:48` e `internal-tenant-detail-page.tsx:264` | alta — dado: `0037:132-190` | auditoria é superfície de confiança | PICCO; `0037:132-190` | ação nova fora da whitelist |
| RF-06 | Operador precisa ver assinatura e faturas do tenant | endpoint v1 de `admin_get_tenant_billing` com `subscription`, `invoices.items`, `invoices.total`, `usage: null`; cap 50; tenant inexistente 404; ids de PSP nunca em log | alta — dado: `0060:159-247`; `internal-tenant-detail-page.tsx:131` | aba Faturamento | PICCO; `0060:159-247` | PII e ids de PSP |
| RF-07 | Operador precisa ver consumo e limites do tenant | endpoint v1 de `get_tenant_usage` com as 5 linhas fixas e `limit_max` nullable; semântica de `p_tenant` decidida em D-04; trilha decidida em D-03/D-05; `internal-tenant-detail-page.tsx:89` | alta — dado: `0064:58-165` | aba Uso e aviso de quota | PICCO; `0064:58-165` | dupla semântica do `p_tenant` null |
| RF-08 | Operador precisa da trilha de trocas de tenant | endpoint v1 de `admin_list_tenant_switches` com as 5 colunas de `0069:221-227`; clamp; ordem `switched_at` DESC, `id` DESC; sem trilha própria | alta — dado: `0069:216-259` | completeza das 13 leituras | PICCO; `0069:216-259` | RPC sem consumidor hoje |
| RF-09 | Operador precisa da série de telemetria por competência e tenant | endpoint v1 de `admin_usage_series` com `competencia`, `tenant_id`, `events`; default 12 competências SP; faixa máxima 24; `usage-range-invalid` nomeado; `internal-home-page.tsx:65` e `internal-telemetry-page.tsx:32` | alta — dado: `0071:68-136` | home e telemetria | PICCO; `0071:68-136` | defaults e timezone |
| RF-10 | Operador precisa do resumo de MRR e inadimplência | endpoint v1 de `admin_mrr_summary` com as 6 chaves congeladas de `0071:186-193`; competência default SP; decisão O-F4-5 preservada | alta — dado: `0071:139-207`; `internal-home-page.tsx:63` | KPI principal | PICCO; `0071:139-207` | MRR com significado divergente |
| RF-11 | Operador precisa listar convites pendentes sem PII | endpoint v1 de `admin_list_pending_invites` com 4 colunas de `0078:291-296`; clamp; ordem `requested_at` DESC, `invited_user_id` ASC; nunca e-mail/nome | alta — dado: `0078:287-352`; `internal-tenants-page.tsx:89-93` | seção de convites | PICCO; `0078:287-352` | vazar PII |
| RF-12 | Operador precisa do diagnóstico de onboarding do tenant | endpoint v1 de `admin_tenant_onboarding_state` com `tenant_id`, `state`, `missing`; tenant inexistente 404; ordem fixa `membership, acceptance, subscription` | alta — dado: `0079:81-147`; `internal-tenant-detail-page.tsx:322-326` | banner de drift e reparo | PICCO; `0079:81-147` | array `missing` perdido no contrato |
| RF-13 | Operador precisa saber a cota de convites restante | endpoint v1 de `admin_invite_quota`; inteiro 0..20; consumo por janela de 1 h preservado; `internal-tenants-page.tsx:94` | alta — dado: `0078:130-152` | evita convite recusado sem explicação | PICCO; `0078:130-152` | `auth.uid()` sem correspondência no Nest |
| RF-14 | Time precisa do frontend internal fiado ao client HTTP v1 | `use-internal-read.ts` mantém a assinatura; `readInternalRpc` roteia os 13 nomes para o client HTTP com envelope v1; 0 `supabase.rpc` nos 13 caminhos; `INTERNAL_READ_RPCS` preservado; `internal-client.ts` continua pinado só pelas 4 escritas e pela recuperação | alta — regra do brain; dado: `internal-http.ts:24-35,157-174,202-220`; `use-internal-read.ts:26-66` | backend pronto sem cutover não conta como entregue | `brain: backend-exige-frontend-integrado` (2026-12-05); PICCO | fiação bloqueada por D-02/D-04 |
| NFR-01 | Time precisa de contrato v1 aditivo e estrito | Todo request/response é `strictObject` com `version: v1`; nenhum schema existente é editado; campo de dono recebe 400 nomeando-o | alta — padrão do repo | congela a borda TS-Java | `shared-contracts/src/v1/index.ts:872-951`; D-06 da fatia 1 | schema frouxo |
| NFR-02 | Time precisa do domínio independente de framework | teste de fronteira: `domain/` sem `@nestjs`, Drizzle, `pg` ou SQL; módulo expõe só `public/` | alta — restrição do PICCO | permite substituição futura por Java | PICCO; `operator-auth.module.ts:58-132` | vazamento de framework |
| NFR-03 | Operador e dados precisam de autorização e erro sem PII | `super_admin` com MFA; dono por `Principal.sub`; nenhuma mensagem/log com documento, e-mail, token, `sub`, segredo ou id de PSP; falha fechada | alta — restrição do PICCO e de segurança | vazamento em erro é incidente | PICCO; `auth.guard.ts:27-52` | PII em log ou 200 indevido |
| NFR-04 | Time precisa de TDD, gates, review, QA e merge humano com comentário por gate | backend `test:run`/`test:gate`/`typecheck`/`build` 0; raiz `test:run`/`typecheck`/`check:internal` 0; review APPROVED; QA READY_FOR_P5; merge humano | alta — regra do harness | gate pulado não é gate | PICCO; `brain: jira-transicao-por-agente` | resultado reivindicado sem execução |
| NFR-05 | Time precisa de limite de afirmação de isolamento | nenhuma afirmação de isolamento em produção; E2 é staging local com contas descartáveis e limpeza; golden BLOQUEADO | alta — restrição do PICCO + brain | prova local não é produção | `brain: e2-escopo-staging-local` (2026-12-06) | linguagem de isolamento antecipada |

Decisões de produto que não viram requisito: forma do contrato por RPC (D-02), onde vive o SQL e a trilha (D-03), parâmetros e paginação (D-04), autorização e nomes de erro (D-05), golden e smoke (D-06), release (D-07) e aprovação formal (D-08, §16). Nenhum número de performance, baseline de produção ou data de release foi inventado.

> ❓ Validação: o escopo é fechado o bastante para caber em um ADR? (sim — RF-01..RF-14 e NFR-01..NFR-05; BDD em §10, verificação em §9)

## 7. O que NÃO entra

- As 4 RPCs admin de escrita: `admin_override_subscription`, `admin_register_override`, `admin_cancel_invite` e `admin_repair_tenant_onboarding` (`internal-client.ts:71-76`) permanecem no Supabase; reconsiderar só em fatia própria.
- Edge functions `admin-invite-user`, `verify-operator` e `mfa-recovery-codes`: a fiação atual permanece; nenhuma é migrada aqui.
- Recuperação de MFA e de senha: `mfa-recovery-supabase.ts:17-110` continua a única fronteira Supabase da recuperação; nenhum mecanismo novo é inventado.
- Remoção de `frontend/src/lib/supabase.ts`, de `@supabase/supabase-js` ou das Edge functions antes de 0 referências: substituição primeiro, limpeza em ciclo posterior.
- Tenant, quota, billing, PSP/asaas, assinaturas, webhooks e provisionamento: nenhuma migração aqui; `tenant_id` não é dono do operador.
- `supabase/migrations/0001`..`0101` e `backend/migrations/001..012`: lidas como fontes congeladas, nunca editadas.
- Redesenho das páginas `internal-tenants-page.tsx`, `internal-tenant-detail-page.tsx`, `internal-audit-page.tsx`, `internal-home-page.tsx` e `internal-telemetry-page.tsx`: nenhuma superfície visual nova autorizada; muda só a origem dos dados.
- `frontend/src/internal/data/internal-types.ts` como tipos de fio das telas: permanecem como estão até D-02 decidir o mapeamento; `frontend/src/types/supabase.ts` gerado permanece enquanto houver escrita Supabase.
- `internal/**` fora do cutover necessário: login, MFA, shell, guard e recuperação permanecem.
- `auth.uid()` ou payload de dono: o control-plane usa `Principal.sub`; nenhum `user_id`, `sub` ou `tenant_id` entra no payload.
- Afirmação de isolamento em produção, RLS nova, grant de produção ou config de produção: E2 é staging local.
- Escrita de RESEARCH.md, ADR-INDEX, ADR, SPEC, TASKS, código, branch, commit ou PR neste artefato; nenhum teste, smoke ou gate é reivindicado como executado por este PRD.

> ❓ Validação: o que não entra está declarado, não inferido? (sim — itens nomeados com `arquivo:linha`; origem afirmada em 2026-12-06/07 e observações de 2026-12-10)

## 8. Riscos e desvios

ADRs relacionados: nenhum. ADR-INDEX é criado somente após aprovação em §16.

- R-01 — Divergência de gate: as funções legadas decidem por `auth.uid()`, `profiles.role` e `aal2` do JWT Supabase (`0035:66-82`; `0037:39-99`), enquanto o control-plane decide por `Principal.sub`, `role` e `mfa` do próprio token (`auth.guard.ts:27-52`). Mitigação: D-05, M5, PRE-02.
- R-02 — O papel `control_plane_app_role` não tem grant em `public` (`012:157-164`); copiar SQL para `control_plane` ou conceder acesso a `public` muda o modelo de privilégio. Mitigação: D-03, PRE-03.
- R-03 — Drift de forma: `bigint` do driver `pg` tende a string, `jsonb` aninhado, `date` e `timestamptz` podem mudar o tipo que a tela espera (`internal-types.ts:9-139`). Mitigação: D-02, M4.
- R-04 — Perda de trilha: `admin_get_tenant`, `admin_get_tenant_billing` e `get_tenant_usage` gravam `admin_audit` com o ator (`0043:49-51`; `0060:179-181`; `0064:98-99`); um endpoint que não grava muda comportamento de compliance em silêncio. Mitigação: D-03/D-05, M7.
- R-05 — `get_tenant_usage` tem dois modos: `p_tenant` null resolve o tenant gravável do chamador; explícito aceita admin ou membro (`0064:88-109`). O operador do control plane não é membro; a semântica do endpoint precisa ser decidida. Mitigação: D-04, PRE-05.
- R-06 — `admin_get_tenant_billing` devolve ids de PSP e a UI mascara documento, mas a resposta traz documento cru de `admin_get_tenant` (`0043:55`; `0060:196-197,224-225`). Mitigação: NFR-03, M6, revisão de logs.
- R-07 — Paridade de busca/ordenação: `admin_list_tenants` usa escape de LIKE e `EXISTS` em `auth.users.email` (`0039:140-153,194-206`); se o banco do control plane não tiver `auth.users`, a paridade não é trivial. Mitigação: D-03, M4, PRE-04.
- R-08 — `admin_invite_quota` consome `auth.uid()` (`0078:138,147`); sem o ator correto a cota fica errada ou nula. Mitigação: D-05, M4.
- R-09 — `admin_list_tenant_switches` está na allowlist mas não tem consumidor nas páginas (observado 2026-12-10); o endpoint será migrado mas o smoke não o exercita pela UI. Mitigação: D-06, teste de contrato dedicado.
- R-10 — Golden BLOQUEADO sem baseline; smoke sem fixture pode virar falso positivo. Mitigação: D-06, PRE-07/PRE-08.
- R-11 — Escopo pode escorrer para as 4 escritas, Edge functions, recuperação ou tenant/billing. Mitigação: §7, PRE-09, novo PICCO para qualquer inclusão.

| ID | O que desvia do PRD | Motivo | Aprovação | Guarda |
|---|---|---|---|---|
| DV-01 | Fonte das 13 leituras admin passa de Supabase para endpoints Nest | decisão humana 2026-12-06/07; `brain: control-plane-auth-ciclo` | pendente — humano em §14/§16 | contrato v1 validado + smoke de §12 |
| DV-02 | Autorização das leituras passa dos gates SQL do Supabase para o guard do control-plane | `auth.uid()`/`aal2` não existem no token do control-plane | pendente — engineer via RESEARCH + humano em §16 | M5, teste com 2 donos e 403 nomeado |
| DV-03 | SQL das leituras pode viver em funções do schema `control_plane` ou ser reimplementado no adapter | `control_plane_app_role` sem grants em `public` (`012:157-164`) | pendente — engineer + humano em §16 | D-03, M4, M7 |
| DV-04 | Trilha `admin_audit` das leituras auditadas pode mudar de produtor | ator passa de `auth.uid()` para `Principal.sub` | pendente — engineer + humano em §16 | D-03/D-05, M7 |

> ❓ Validação: desvios têm aprovação registrada e guarda? (parcial — aprovação pendente por desenho; nenhum ADR aberto)

## 9. Requisitos e verificação [obrigatória]

Nenhuma pergunta aberta.

E1 foi afirmada no PICCO de 2026-12-06/07 e E2 é inferida das telas internas (§1, §4); `open_questions` do PICCO em §15 está vazio. Decisões humanas pendentes ficam em §14, não são perguntas de re-encoding. Divergência técnica, se houver, vem no parecer anexo do engineer — não é aprovação deste PRD. Nenhum comando abaixo foi executado por este PRD e nenhuma saída é reivindicada como obtida.

- RF-01/RF-02 — `grep -rn "admin_list_tenants\|admin_count_tenants" frontend/src/internal backend/apps/control-plane`; verificar 13 endpoints e 0 `supabase.rpc` nesses caminhos; comparar shape, sort, escape e clamp com `0039:81-219`.
- RF-03/RF-04/RF-12 — `grep -rn "admin_get_tenant\|admin_list_members\|admin_tenant_onboarding_state" frontend/src/internal backend/apps/control-plane`; verificar 404 nomeado, ordem e trilha decidida.
- RF-05 — `grep -rn "list_admin_audit_page" frontend/src/internal backend/apps/control-plane`; verificar 9 ações, ordem, clamp e filtros de tenant.
- RF-06/RF-07/RF-13 — `grep -rn "admin_get_tenant_billing\|get_tenant_usage\|admin_invite_quota" frontend/src/internal backend/apps/control-plane`; verificar jsonb, 5 linhas, `limit_max` nullable, cap 50 e cota 0..20.
- RF-08/RF-09/RF-10/RF-11 — `grep -rn "admin_list_tenant_switches\|admin_usage_series\|admin_mrr_summary\|admin_list_pending_invites" frontend/src/internal backend/apps/control-plane`; verificar clamps, defaults SP, 24 competências e ausência de PII.
- RF-14/PRE-06 — `grep -rn "supabase" frontend/src/internal/`; verificar 0 `supabase.rpc` nos 13 caminhos, `INTERNAL_READ_RPCS` preservado e `internal-client.ts` ainda pinado só pelas 4 escritas e recuperação.
- NFR-01 — `grep -n "strictObject\|version: z.literal('v1')" backend/libs/shared-contracts/src/v1/index.ts`; verificar 13 acréscimos aditivos e 400 nomeando campo de dono.
- NFR-02 — `grep -rn "@nestjs\|drizzle\|from 'pg'\|SQL" backend/apps/control-plane/src/<modulo>/domain/`; verificar ausência e presença do teste de fronteira.
- NFR-03/NFR-05 — `grep -rn "token\|secret\|password\|document\|email\|psp_" backend/apps/control-plane/src/<modulo>/` revisando mensagens; `git diff` em config de produção, RLS e grants; verificar 0 PII e 0 afirmação de isolamento em produção.
- NFR-04/M8/M9 — backend `npm run test:run`, `npm run test:gate`, `npm run typecheck`, `npm run build`; raiz `npm run test:run`, `npm run typecheck`, `npm run check:internal`; smoke das páginas internal em staging local com 0 401, console limpo e 375/1280; verificar exits 0 somente após execução pelos agentes responsáveis e comentário por gate em `AF-9`.

> ❓ Validação: todo RF tem critério observável e origem com prioridade? (sim — §6; nenhum resultado de teste reivindicado)

## 10. Histórias BDD

Histórias BDD — critério de aceite testável:

- RF-01 — **Dado** operador `super_admin` autenticado no control-plane, **Quando** abre a lista de tenants com busca, status, sort e página, **Então** recebe as 10 colunas da definição vigente, na ordem pedida, com clamp 1..100, e nenhum `supabase.rpc` é chamado.
- RF-02 — **Dado** o mesmo filtro da lista, **Quando** o total é consultado, **Então** o inteiro é exato e igual à contagem de linhas do predicado, sem perda de precisão.
- RF-03 — **Dado** tenant existente, **Quando** o detalhe é aberto, **Então** as 8 colunas voltam na forma do contrato; **Dado** tenant inexistente, **Então** o erro é 404 nomeado sem id ecoado.
- RF-04 — **Dado** tenant com membros, **Quando** a aba Membros carrega, **Então** as linhas vêm ordenadas por `created_at` ASC e nenhum id vira log.
- RF-05 — **Dado** trilha de auditoria, **Quando** o operador filtra por ação e pagina, **Então** só as 9 ações da whitelist são aceitas, a ordem é `at` DESC e `id` ASC, e ação inválida vira erro nomeado.
- RF-06 — **Dado** tenant com assinatura e faturas, **Quando** a aba Faturamento carrega, **Então** o jsonb mantém `subscription`, `invoices.items`, `invoices.total` e `usage: null`, com cap 50, e nenhum id de PSP aparece em log ou erro.
- RF-07 — **Dado** tenant existente, **Quando** a aba Uso carrega, **Então** 5 linhas fixas (`transactions`, `accounts`, `credit_cards`, `budgets`, `members`) voltam com `limit_max` nullable; a semântica de `p_tenant` segue D-04.
- RF-08 — **Dado** trilha de trocas, **Quando** o endpoint é chamado com tenant e página, **Então** 5 colunas voltam com clamp e ordem `switched_at` DESC, `id` DESC, sem trilha própria.
- RF-09 — **Dado** intervalo de competências, **Quando** a série é consultada, **Então** o default é 12 meses SP, o máximo é 24 e intervalo inválido vira `usage-range-invalid` nomeado.
- RF-10 — **Dado** o resumo de MRR, **Quando** é consultado, **Então** as 6 chaves congeladas voltam com MRR só de assinaturas `active`, `past_due` fora do MRR, e nenhum número é arredondado.
- RF-11 — **Dado** convites pendentes, **Quando** a seção é aberta, **Então** 4 colunas voltam com clamp e ordem, e nenhum e-mail, nome ou documento aparece.
- RF-12 — **Dado** tenant existente, **Quando** o diagnóstico de onboarding é consultado, **Então** `state` é `onboarding-complete` ou `tenant-provision-failed` e `missing` vem na ordem fixa; tenant inexistente é 404 nomeado.
- RF-13 — **Dado** operador com consumo de convites na janela de 1 h, **Quando** a cota é consultada, **Então** o inteiro é `GREATEST(20 - consumo, 0)` no intervalo 0..20.
- RF-14 — **Dado** as páginas internas consumindo `useInternalRead`, **Quando** o cutover é aplicado, **Então** os 13 nomes são roteados pelo client HTTP v1, a assinatura de `readInternalRpc` é preservada e 0 `supabase.rpc` aparece nesses 13 caminhos.
- NFR-01 — **Dado** um payload de leitura com `user_id`, `sub` ou `tenant_id`, **Quando** o contrato valida, **Então** recebe 400 nomeando o campo e nada é consultado fora do dono do operador.
- NFR-02 — **Dado** o módulo novo, **Quando** a fronteira é testada, **Então** `domain/` não importa Nest, Drizzle ou SQL e `public/` é a única superfície exportada.
- NFR-03 — **Dado** erro de tenant inexistente, range inválido ou não-admin, **Quando** a resposta é renderizada ou logada, **Então** só há rótulo nomeado, sem documento, e-mail, token, `sub` ou id de PSP.
- NFR-04 — **Dado** review APPROVED e QA READY_FOR_P5, **Quando** o merge humano ocorrer, **Então** `AF-9` recebe comentário por gate e não pula transição.
- NFR-05 — **Dado** o smoke e o handoff, **Quando** o resultado é descrito, **Então** nenhuma afirmação de isolamento em produção é feita, E2 é citado como staging local e golden continua BLOQUEADO.

Registro formal de aprovação fica no §16 (HITL humano, ainda não lavrado); os campos abaixo repetem o estado para rastreabilidade, sem reabrir decisão:

- Aprovado por: pendente — **Dado** o §16 pending, **Quando** o owner aprovar, **Então** o registro canônico será o de §16
- Data: pendente — **Dado** este registro, **Quando** a aprovação for lavrada, **Então** ela será datada em §16
- Reservas: ver §16 — **Dado** o §16 pending, **Quando** RESEARCH, ADR ou código forem propostos, **Então** dependerão dos próximos HITL

> ❓ Validação: as stories usam Dado/Quando/Então com aceite testável? (sim — RF-01..RF-14 e NFR-01..NFR-05, inclusive campos de aprovação)

## 11. UX/design

Sem tela nova: as 8 superfícies de `internal-tree.tsx:52-84` permanecem, em especial tenants (`internal-tenants-page.tsx`), detalhe (`internal-tenant-detail-page.tsx`), auditoria (`internal-audit-page.tsx`), home (`internal-home-page.tsx`) e telemetria (`internal-telemetry-page.tsx`). Muda só a origem dos dados; nenhum layout, componente ou fluxo de navegação é autorizado a mudar.

Estados preservados: loading, erro e vazio das listas (`internal-tenants-page.tsx:243-255`; `internal-audit-page.tsx:89-102`; `internal-tenant-detail-page.tsx:495-496`), paginadores (`internal-tenants-page.tsx:340-345`; `internal-audit-page.tsx:145-150`; `internal-tenant-detail-page.tsx:304-309`), abas do detalhe (`:499-589`), banners de `past_due`, `canceled` e drift (`:465-493`), gauges de uso (`:87-127`), tabela de billing (`:129-221`), membros (`:223-258`), trilha (`:261-312`), KPIs da home (`:113-158`) e séries da telemetria (`internal-telemetry-page.tsx:77-148`). O erro `InternalLegacySessionError` deixa de aparecer nos 13 caminhos de leitura, mas continua possível nas 4 escritas.

A11y: manter `aria-sort` das colunas (`internal-tenants-page.tsx:262-298`), alvos `min-h-11`, foco visível, `role="alert"`/`aria-live` existentes e 375px/1280px no smoke. i18n: manter as chaves `internalAdmin.*`; nenhuma string literal nova, nenhum hex novo e nenhum desvio de `DESIGN.md`. O smoke de 375/1280 pertence a RF-14/M8 e não foi executado por este PRD.

> ❓ Validação: a UX muda sem criar tela e sem perder estados? (sim — inventário acima com `arquivo:linha`)

## 12. Dependências, Jira e gates de fechamento

Dependências: módulo de leitura admin no control-plane decidido em D-02/D-03; contrato v1 aditivo em `backend/libs/shared-contracts/src/v1/index.ts:872-951`; padrão de dono/envelope em `backend/apps/control-plane/src/operator-auth/adapters/http/operator-auth.controller.ts:98-223`; `AuthGuard`/`Principal` em `backend/apps/control-plane/src/auth/auth.guard.ts:27-52` e `auth/public/index.ts:1-22`; DB do control plane em `backend/migrations/012_control_plane_auth.sql:9-24,157-164`; client HTTP interno em `frontend/src/internal/data/internal-http.ts:24-35,157-174,202-220`; fachada em `frontend/src/internal/data/internal-client.ts:55-76,151-189`; hook único em `frontend/src/internal/ui/use-internal-read.ts:26-66`; páginas de §11; tipos de fio em `frontend/src/internal/data/internal-types.ts:9-139`; fontes SQL congeladas de §1.

- Jira: `AF-9` (História, Backlog), criada em 2026-12-10 com descrição apontando este PRD e 1 comentário do product-manager registrando o gate do PRD. Projeto `AF` em `harness.config.json:59-99`; `brain: jira-transicao-por-agente` (2026-12-05): cada agente comenta e move a issue ao agir, sem pular gate.
- Checklist obrigatório — `brain: checklist-fechamento-fatia-migracao` (2026-12-05), todos marcados antes de PR ou "concluída":
  - [ ] endpoints das 13 leituras no Nest implementados e testados;
  - [ ] client HTTP no frontend usando contrato v1 e a sessão do operador;
  - [ ] `use-internal-read`/páginas reais consomem o client HTTP, não o `supabase.rpc` legado;
  - [ ] testes frontend do client, da fachada e das páginas verdes;
  - [ ] smoke no BROWSER com as TELAS: tenants, detalhe (overview, usage, billing, members, trail), auditoria, home (MRR), telemetria e invites; 0 401 em página limpa; console limpo; 375/1280;
  - [ ] testes do QA reexecutados após a integração frontend.
- Regra anti-recorrência: `brain: backend-exige-frontend-integrado` (2026-12-05) — frontend não fiado significa "backend pronto", não "migração concluída".
- Critério de aceite de código (NFR-04): backend `test:run`/`test:gate`/`typecheck`/`build` 0; raiz `test:run`/`typecheck`/`check:internal` 0; nenhum desses comandos foi executado por este PRD.
- Golden BLOQUEADO sem baseline; E2 é staging local isolado com contas descartáveis e limpeza (`brain: e2-escopo-staging-local`, 2026-12-06); 0 afirmação de isolamento em produção.
- RESEARCH.md e parecer técnico do engineer são insumos posteriores; nenhum ADR-INDEX, ADR, SPEC ou TASKS é criado por este PRD.
- E1 mede o mecanismo local; E2 é pré-condição de linguagem para qualquer afirmação de isolamento em produção.

> ❓ Validação: dependências e gates nomeados com dono? (sim — acima)

## 13. Segurança

- Dono explícito: `Principal.sub` via `AuthGuard` (`auth.guard.ts:27-52`), com papel `super_admin` e MFA verificada pelo guard; nenhum `user_id`, `sub` ou `tenant_id` em payload; `strictObject` rejeita campo extra nomeando-o. Falha fechada, 404 fixo sem PII.
- Gates legados: `is_admin()` é alias de `is_super_admin()` (`0035:66-82`), que lê `auth.uid()`, `profiles` e `auth.jwt()` via `private.is_aal2()` (`0037:39-99`). O token do control-plane não carrega essas claims; a substituição é decisão de D-03/D-05 e não é afirmada como resolvida aqui.
- Escopo por tenant: o operador admin é cross-tenant por desenho; filtros `p_tenant` são de consulta, não de posse. Nenhuma policy, grant ou config de produção é escrita nesta fatia.
- Trilha de leitura: `admin_get_tenant`, `admin_get_tenant_billing` e `get_tenant_usage` gravam `admin_audit` com o ator (`0043:49-51`; `0060:179-181`; `0064:98-99`). Preservar a trilha ou mudá-la é decisão humana registrada em D-03/D-05, nunca perda silenciosa.
- Dados sensíveis: `admin_get_tenant` devolve documento cru (`0043:55`) e a UI mascara (`internal-tenant-detail-page.tsx:531-533`); `admin_get_tenant_billing` devolve ids de PSP (`0060:196-197,224-225`). Nenhum documento, e-mail, token, `sub`, segredo TOTP ou id de PSP vai para log, erro ou comentário de issue.
- Sessão no cliente: `internalFetch` injeta Bearer da memória, `credentials: omit`, tenta 1 refresh em 401 e limpa a sessão no 401 persistente (`internal-http.ts:157-174`); nenhum `Authorization` é montado à mão nas páginas.
- **0 afirmação de isolamento em produção**: E2 é staging local isolado com contas de teste descartáveis, limpeza ao final, sem dados de usuários reais e sem segredo no chat (`brain: e2-escopo-staging-local`, 2026-12-06). RLS/C2 é prova local E1, não afirmação de produção.
- Sem log de valores monetários, token ou `sub` em arquivo de spec; nenhuma credencial de smoke registrada aqui.

> ❓ Validação: segurança trata dono, autorização, trilha, erro nomeado e limite de afirmação? (sim — acima; E2 permanece como pré-condição)

## 14. Decisões humanas pendentes

| ID | Decisão | Dono | Prazo | Impacto se não decidida | Status |
|---|---|---|---|---|---|
| D-01 | Escopo e aceite da fatia: 13 leituras admin, contrato v1, frontend fiado, smoke e suíte verde; fora as 4 escritas, Edge, recuperação, `lib/supabase` e produção | humano | decidida 2026-12-06/07 | — | decidida |
| D-02 | Contrato v1: schema por endpoint sob envelope `{version:'v1',data}`; miolo preserva forma atual (array/objeto/escalar); PSP do jsonb de `admin_get_tenant_billing` **excluído** do v1 (sem consumo na tela, `0060:196-197,224-225`) | humano + engineer | decidida 2026-12-10 | — | decidida |
| D-03 | SQL: funções estreitas copiadas para `control_plane` com cortes (gate fora da função, `auth.uid()`→`p_actor=Principal.sub`, `EXECUTE` só a `control_plane_app_role`); trilha `admin_audit` preservada nas 3 leituras auditadas; depende de P-R1 (spike S1 no ADR); reserva = TS no adapter | humano + engineer | decidida 2026-12-10 | — | decidida |
| D-04 | Parâmetros: paridade §3.1 do RESEARCH + clamp no servidor; `p_tenant` **obrigatório** em `get_tenant_usage` (operador não é membro de tenant; nenhuma tela usa null) | humano + engineer | decidida 2026-12-10 | — | decidida |
| D-05 | Autorização: `AuthGuard` + `RolesGuard('super_admin')` por rota, sem `@AllowMfaPending`; erros nomeados v1 (`plan-limits-missing`, `first-access-password-change-required` a fechar no ADR) | humano + engineer | decidida 2026-12-10 | — | decidida |
| D-06 | Golden e smoke das páginas internal; golden BLOQUEADO sem baseline | humano + qa-engineer | antes do fechamento | smoke sem roteiro e sem prova | aberta |
| D-07 | Release alvo e janela de execução | humano | antes do fechamento | métricas sem janela operacional | aberta |
| D-08 | Aprovação formal de §16 e autorização para abrir ADR | humano | antes de qualquer ADR | bloqueia RESEARCH/ADR/SPEC/TASKS e código | aberta — §16 pending; aprovação do PRD não dada |

> ❓ Validação: campo sem resposta tem dono e não foi preenchido por inferência? (sim — D-02..D-08)

## 15. PICCO (Rota B) e gates G1..G7

E1 afirmada no PICCO de 2026-12-06/07 e registrada em §1; E2 inferida das telas internas e registrada em §1/§4. Contexto, restrições, critério de aceite e intenção de migração também vêm do PICCO. `open_questions` vazio. Decisões em §14 são HITL de produto, não perguntas de re-encoding.

<role>
Migrar uma fatia mantendo o contrato v1 estável e o domínio independente de framework, para permitir substituição futura por Java.
</role>

<task>
Migrar as 13 RPCs admin de leitura do control plane para endpoints v1 no control-plane Nest, com o frontend internal fiado.
</task>

<context>
Escopo afirmado: fatia 2 = 13 RPCs de leitura (lista em frontend/src/internal/data/internal-client.ts:16-30 no PICCO; observado em :55-69 neste checkout) -> endpoints v1; frontend use-internal-read fiado. Fora: 4 RPCs de escrita, invite admin, verify-operator, mfa-recovery-codes, recuperação de senha, remoção de supabase/, produção. Fatos: definições em supabase/migrations/0036 (admin_list_tenants, admin_count_tenants), 0042 (admin_get_tenant, admin_list_members), 0032 (list_admin_audit_page), 0060 (admin_get_tenant_billing), 0064 (get_tenant_usage), 0069 (admin_list_tenant_switches), 0071 (admin_usage_series, admin_mrr_summary), 0078 (admin_list_pending_invites, admin_invite_quota), 0079 (admin_tenant_onboarding_state); corpos posteriores em 0037/0039/0043. Arquitetura ratificada no ADR-001 auth-borda (modular monolith Java-ready, domain puro -> application -> adapters, public/ por módulo, port só externo, v1 como ACL); AF-8 Fechada; develop@7b2912e.
</context>

<constraints>
Sempre: seguir a arquitetura ratificada; contrato v1 strictObject aditivo; dono/principal explícito; erros nomeados sem PII; TDD/gates/review APPROVED/QA READY_FOR_P5/merge humano/comentário por gate. Sempre: SQL no adapter do control-plane, funções estreitas se necessário, testes com 2 donos. Nunca: migrar as 4 escritas, edge functions ou recuperação nesta fatia; tocar migrations legadas; remover lib/supabase; inventar resultado de teste; afirmar isolamento em produção.
</constraints>

<acceptance>
backend test:run/gate/typecheck/build 0; raiz test:run/typecheck/check:internal 0; 13 endpoints v1 strictObject; frontend use-internal-read via client HTTP com 0 supabase.rpc nos 13 caminhos; smoke das páginas internal (tenants, detalhe, auditoria, billing/MRR, usage, invites) com dados reais, 0 401 em página limpa, console limpo, 375/1280; teste de fronteira e 2 donos; golden BLOQUEADO; E2 aberto.
</acceptance>

<open_questions>
</open_questions>

| Gate | Veredito | Base |
|---|---|---|
| G1 — Afirmação | PASS | RF-01..RF-14 e NFR-01..NFR-05 com origem e prioridade em §6; E2 rotulada como inferida em §1 |
| G2 — Evidência | PASS | §4 com fonte e data; ausências (schema v1 de leitura, consumidor de switches, grants em public) declaradas como observadas |
| G3 — Premissa | PASS | PRE-01..PRE-10 com categoria, teste e critério de parada em §5 |
| G4 — Sucesso | PASS | §2 com sinal de rollback + M1..M10 com baseline, fonte, janela, meta, dono e como medir |
| G5 — Fronteira | PASS | §7 nomeia as 4 escritas, Edge, recuperação, `lib/supabase`, tenant/billing, migrations e retomada |
| G6 — ADR | parcial — aguarda §16 | DV-01..DV-04 em §8 com guarda; nenhum ADR aberto |
| G7 — Retomada | PASS | diretório `.spec/prd/control-plane-admin-reads-nest/` não existia; PRDs vizinhos e fontes lidos como congelados, não reescritos |

## 16. Aprovação [obrigatória]

- **Veredito**: aprovado (HITL humano, 2026-12-10). Autoriza RESEARCH e ADR-INDEX + ADR-001; não autoriza código, merge ou cutover sem os próximos HITL.
- **Data**: 2026-12-10.
- **Decisão aplicada**: D-01 escopo/aceite da fatia 2 (13 leituras admin, contrato v1, frontend fiado, smoke, suíte verde; fora as 4 escritas, Edge, recuperação, `lib/supabase` e produção).
- **Abertas**: D-02 contrato por RPC, D-03 SQL/trilha, D-04 parâmetros/paginação, D-05 autorização/erros (humano + engineer, dependem do RESEARCH); D-06 golden/smoke (BLOQUEADO), D-07 release.
> ❓ Validação: o owner aprovou antes de qualquer ADR? (sim — 2026-12-10)
