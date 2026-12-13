# PRD — Escritas admin do control plane no Nest (`control-plane-admin-writes-nest`)

> **prd-id**: `control-plane-admin-writes-nest` · casa em `.spec/prd/control-plane-admin-writes-nest/` · **Jira**: `AF-10` (História, Backlog, criada 2026-12-13)
> **Escopo de escrita**: somente este PRD e a issue `AF-10` com 1 comentário do product-manager. RESEARCH.md, ADR-INDEX, ADR, SPEC, TASKS, código, branch, commit e PR não são escritos aqui.
> **Idioma**: pt_BR · **Data do registro**: 2026-12-13 · **§16**: pending — aprovação humana não lavrada; nenhum ADR é aberto por este artefato.
> **Regras que governam a fatia**: `brain: regras/projetos/atlas-financeiro/control-plane-admin-writes-ciclo`, `brain: regras/projetos/atlas-financeiro/control-plane-admin-reads-decisoes`, `brain: arquitetura/projetos/atlas-financeiro/control-plane-arquitetura-java-ready`, `brain: sessoes/atlas-financeiro/2026-12-13-control-plane-admin-reads-merge` (2026-12-13).

## 1. Cabeçalho

- Status: aprovado (§16) em 2026-12-13; RESEARCH entregue; ADR pendente
- Decisor: humano — decisão de continuar a migração do control plane pela fatia 3 (4 escritas admin) registrada em 2026-12-13
- Aprovador: humano — §16 aprovado em 2026-12-13
- Data: 2026-12-13
- Release alvo: a definir — nenhuma data inventada (D-07)
- Fontes: decisão humana 2026-12-13 (PICCO); `frontend/src/internal/data/internal-client.ts:10-11,77-82,105-117,158-177,202-212`; `frontend/src/internal/pages/internal-tenants-page.tsx:106-121`; `frontend/src/internal/pages/internal-tenant-detail-page.tsx:357-425`; `supabase/migrations/0060_billing_read_rpcs.sql:251-494`; `supabase/migrations/0033_plan_limits.sql:331-383`; `supabase/migrations/0078_tenant_onboarding_invite_ledger.sql:229-282`; `supabase/migrations/0081_tenant_onboarding_cancel_membership_guard.sql:44-110`; `supabase/migrations/0079_tenant_onboarding_drift_repair.sql:151-361`; `backend/apps/control-plane/src/admin-reads/admin-reads.module.ts:1-27`; `backend/apps/control-plane/src/admin-reads/domain/errors.ts:5-34`; `.spec/prd/control-plane-admin-reads-nest/PRD.md:1-333`; brain paths acima; Jira `AF-9` e `AF-10`

Problema: as 4 RPCs admin de escrita do control plane continuam no Supabase. A allowlist está em `frontend/src/internal/data/internal-client.ts:77-82` (`INTERNAL_WRITE_RPCS`: `admin_override_subscription`, `admin_register_override`, `admin_cancel_invite`, `admin_repair_tenant_onboarding`). O caminho único de escrita das telas é `writeInternalRpc` (`internal-client.ts:202-212`), que exige o gate do operador e cai em `callRpc` (`:158-177`); este exige a sessão Supabase legada via `hasSupabaseSession()` (`:162`) e executa `supabase.rpc` (`:166`). Sem essa sessão, a escrita falha nomeada com `InternalLegacySessionError` (`:110-117`). Após a fatia 1 (AF-8, login do operador pelo Nest) e a fatia 2 (AF-9, 13 leituras migradas), o login novo não cria sessão Supabase; o próprio cabeçalho do client registra que as 4 escritas seguem pinadas como dívida (`internal-client.ts:10-11`; `brain: sessoes/atlas-financeiro/2026-12-13-control-plane-admin-reads-merge`).

As 4 definições SQL vigentes têm corpos posteriores que substituem os originais em um caso: `admin_override_subscription` (`0060:251-494`), `admin_register_override` (`0033:333-374`), `admin_cancel_invite` (`0078:229-282`, redefinida em `0081:44-101` — vale o corpo de 0081), `admin_repair_tenant_onboarding` (`0079:151-346`). Os gates dessas funções dependem do JWT Supabase: `is_super_admin()` (`0060:294-296`), `is_admin()` com `auth.uid()` (`0033:344,349-351`; `0079:161,171-173`) e `is_admin()` (`0081:51,54-56`). Escritas gravam trilha ou efeito colateral nomeado: override grava auditoria via `private.billing_audit` e o espelho recebe o motivo humano via `app.tenant_reason` (`0060:440-441,472-476`); register grava 1 linha `quota_override` em `admin_audit` mais 1 token one-shot (`0033:367-372`); cancel grava `tenant_onboard_invite_cancelled` (`0081:96-97`); repair grava 1 linha `tenant_onboard_repaired:<peca>` por peça preenchida (`0079:330-337`). O adaptador da fatia 2 já provou a reserva B (adapter TS com SQL parametrizado e casts, sem função nova em `control_plane`) para leitura; escrita é território novo e a atomicidade de cada uma é premissa aberta (PRE-02, D-03).

Consumidores observados (2026-12-13): `admin_cancel_invite` em `internal-tenants-page.tsx:111`; `admin_override_subscription` em `internal-tenant-detail-page.tsx:362,406`; `admin_repair_tenant_onboarding` em `internal-tenant-detail-page.tsx:390`. `admin_register_override` não tem consumidor nas páginas no checkout observado — só allowlist (`internal-client.ts:79`), tipos gerados (`frontend/src/types/supabase.ts:621`) e testes da fachada; o endpoint entra por completeza das 4 e a prova é de contrato e banco, não de tela (D-06).

E1 — resultado desejado? Afirmado no PICCO de 2026-12-13: migrar as 4 RPCs admin de escrita para endpoints v1 no control-plane Nest, com o frontend internal fiado, mantendo contrato v1 estável e domínio independente de framework para permitir substituição futura por Java (§2, §6).
E2 — cliente afetado? Inferido das telas internas e do PICCO (não nomeado explicitamente): operador interno do control plane que usa `/internal` e times de backend/frontend que mantêm a fatia; E2 é staging local isolado, não produção (§4, §8).

> ❓ Validação: a dor existe hoje e dói o bastante para justificar a mudança? (sim — 4 escritas admin presas à sessão Supabase em `internal-client.ts:77-82,158-177`, decisão humana 2026-12-13)

## 2. Objetivo mensurável

Levar as 4 RPCs admin de escrita para o control-plane Nest com contrato v1 aditivo e `strictObject`: cada escrita vira um endpoint tipado com o mesmo efeito final e a mesma trilha da definição Supabase vigente (`0060`, `0033`, `0081`, `0079`); a autorização passa a ser a do operador (`super_admin` com MFA já verificada na sessão migrada), com `p_actor` igual a `Principal.sub` e sem campo de dono no payload; o frontend interno troca o caminho `supabase.rpc` das 4 escritas pelo client HTTP preservando `INTERNAL_WRITE_RPCS`, `writeInternalRpc` e as páginas; idempotência, concorrência e trilha são provadas por teste com PG real e 2 donos.

- Métrica de sucesso: 4 nomes na allowlist (`internal-client.ts:77-82`) → 4 endpoints v1 de escrita no control-plane; 4 caminhos de escrita passando por `supabase.rpc` → 0; smoke override/cancel/repair com efeito visível na tela e 0 401 em página limpa, console limpo, 375/1280; detalhamento, janelas e donos em §5.
- Sinal de rollback: qualquer divergência de efeito final, de retorno (`applied`/`rejected`, booleano, estado pós-reparo), de rótulo de erro ou de trilha contra a definição vigente; escrita parcial em erro de validação; 401 persistente após 1 refresh do client HTTP; `supabase.rpc` remanescente em uma das 4 escritas; 403 para `super_admin` autenticado ou 200 para não-`super_admin`; console sujo ou quebra em 375/1280 → abortar o cutover e manter a fiação anterior sem apagar a substituta; prazo: imediato, durante o smoke de fechamento, antes do PR.

> ❓ Validação: o objetivo é mensurável e não descreve a solução? (sim — limiares em §5; nenhum comando de teste ou smoke foi executado por este PRD)

## 3. Contexto e hipóteses de valor

- Hipóteses de valor (C4 — cada uma com refutação observável):

| ID | Hipótese | Refutação observável | Fonte |
|---|---|---|---|
| H1 | Migrar as 4 escritas remove a dependência da sessão Supabase legada nas telas de ação | Qualquer uma das 4 escritas ainda exige `hasSupabaseSession()` ou chama `supabase.rpc` | PICCO 2026-12-13; `internal-client.ts:110-117,158-177,202-212` |
| H2 | O contrato v1 aditivo expressa as 4 escritas sem transportar dono nem segredo | Schema aceita `user_id`, `sub` ou `tenant_id` como dono, ou perde campo do retorno legado | `0060:251-257,478-484`; `0033:333-338`; `0081:44-45`; `0079:151-155` |
| H3 | O efeito final e a trilha de cada escrita são preservados no Nest | Divergência de estado final (assinatura, fatura manual, token, cancelamento, peças reparadas), de retorno ou de linha de auditoria | `0060:345-361,440-484`; `0033:367-372`; `0081:61-99`; `0079:211-214,330-344` |
| H4 | A autorização do operador substitui os gates legados sem alargar acesso | Não-`super_admin` recebe 200, `super_admin` recebe 403/401 em sessão limpa, ou MFA pendente executa escrita | `0060:294-296`; `0033:349-351`; `0081:54-56`; `0079:171-173` |
| H5 | Repetir ou concorrer cada escrita não duplica efeito nem corrompe estado | Cancel repetido grava 2ª linha ou vira erro novo; repair concorrente duplica peça; override duplo gera 2 faturas manuais | `0081:81-99`; `0079:211-214,330-338`; `0060:306-313,408-469` |
| H6 | As páginas internas continuam sem reescrita fora da borda de dados | Alguma página exige mudança além da fachada de escrita, ou um estado de tela desaparece | `internal-tenants-page.tsx:106-121`; `internal-tenant-detail-page.tsx:357-425` |
| H7 | O escopo fica fechado: Edge, recuperação, `lib/supabase`, migrations legadas e produção intocados | Aparece diff nesses itens sem novo PICCO | §7; `internal-client.ts:10-11` |
| H8 | Nenhuma afirmação de isolamento em produção é feita | PRD, ADR ou handoff afirma isolamento em produção antes de E2 | PICCO 2026-12-13; §5/PRE-10 |

> ❓ Validação: toda hipótese de valor tem refutação observável? (sim — H1..H8; fontes com `arquivo:linha` e data)

## 4. Evidência e oportunidade-alvo

Oportunidade-alvo: "quero, com a minha sessão de operador do painel interno, aplicar override de assinatura, registrar override de cota, cancelar convite pendente e reparar o onboarding de um tenant, sem depender de uma sessão Supabase que o login novo não cria".

| Oportunidade | Fonte | Data | Sinal observado |
|---|---|---|---|
| 4 escritas admin na allowlist | `frontend/src/internal/data/internal-client.ts:77-82` | 2026-12-13 | 4 nomes em `INTERNAL_WRITE_RPCS` |
| Escrita admin exige sessão Supabase legada | `frontend/src/internal/data/internal-client.ts:110-117,158-177,202-212` | 2026-12-13 | `hasSupabaseSession()` antes do request; `supabase.rpc` no objeto |
| Consumidores das escritas | `internal-tenants-page.tsx:111`; `internal-tenant-detail-page.tsx:362,390,406` | 2026-12-13 | cancel 1x, override 2x, repair 1x; `admin_register_override` sem consumidor em página |
| Override com matriz, lock e trilha | `0060:294-313,345-361,440-484` | 2026-12-13 | gate, `FOR UPDATE`, `rejected` com 1 auditoria e 0 UPDATE, `applied` com trilha |
| Register com token one-shot | `0033:344-372` | 2026-12-13 | 1 linha `quota_override` mais 1 token em `private.plan_quota_overrides` |
| Cancel com guarda de vínculo (0081 governa) | `0081:44-110`; `0078:229-282` | 2026-12-13 | alvo vinculado recusa `invite-not-pending` com 0 escrita; repetido devolve false com 0 escrita |
| Repair idempotente com pré-validações | `0079:151-214,225-270,330-344` | 2026-12-13 | 2ª chamada `onboarding-complete` com 0 escrita; erro antes de qualquer INSERT |
| Padrão modular da fatia 2 | `backend/apps/control-plane/src/admin-reads/admin-reads.module.ts:12-26`; `domain/errors.ts:5-34` | 2026-12-13 | domain/application/adapters/public; erros nomeados v1 |
| Fatia 2 concluída; restam as 4 escritas | `brain: sessoes/atlas-financeiro/2026-12-13-control-plane-admin-reads-merge` | 2026-12-13 | PR #35 em `develop@af4833c`; AF-9 Fechada; dívida declara as 4 escritas |
| Reserva B herdada da fatia 2 | `brain: regras/projetos/atlas-financeiro/control-plane-admin-writes-ciclo` | 2026-12-13 | adapter TS com SQL parametrizado e casts; aceite inclui idempotência/concorrência/trilha provadas |
| Arquitetura ratificada | `brain: arquitetura/projetos/atlas-financeiro/control-plane-arquitetura-java-ready` | 2026-12-06 | modular monolith, domain puro, v1 como ACL |

> ❓ Validação: toda oportunidade cita fonte com data; ausência vira pergunta aberta? (sim — §4; ausência de consumidor em página para `admin_register_override` registrada como observação, não como suposição)

## 5. Métricas, ledger de premissas e como medir

| Métrica ID | Métrica | Baseline | Fonte | Janela | Meta | Dono | Como medir |
|---|---|---|---|---|---|---|---|
| M1 | Endpoints v1 das 4 escritas no control-plane | 0 escritas admin no control-plane (só as 13 leituras da fatia 2) | `backend/apps/control-plane/src/admin-reads/admin-reads.module.ts:12-26`; `brain: sessoes/.../2026-12-13-control-plane-admin-reads-merge` | até o PR do cutover | 4 endpoints registrados, tipados e testados | backend-engineer | leitura do módulo registrado + chamadas autenticadas pela tela |
| M2 | `supabase.rpc` nas 4 escritas | 4 nomes na allowlist; `callRpc` em `internal-client.ts:158-177` | `frontend/src/internal/data/internal-client.ts:77-82,158-177` | até o PR do cutover | 0 nas 4 escritas; recuperação segue Supabase | frontend-engineer | `grep -rn "supabase" frontend/src/internal/` revisado + aba Network no smoke |
| M3 | Forma do contrato v1 | Nenhum schema de escrita admin em shared-contracts | PICCO 2026-12-13 | testes da fatia | 4 request/response `strictObject` sob envelope v1; campo de dono rejeitado com 400 nomeando o campo | engineer | teste com campo extra e leitura dos schemas novos |
| M4 | Paridade de efeito e trilha por escrita | Definições vigentes (efeito final, retorno, rótulos, trilha) | `0060:251-494`; `0033:331-383`; `0081:44-110`; `0079:151-361` | testes da fatia + smoke | Mesmo estado final, mesmo retorno observável, mesmos rótulos e mesma trilha; nenhuma escrita parcial em erro | backend-engineer + qa-engineer | teste contra PG real comparando estado antes/depois por escrita, nos caminhos feliz e de erro |
| M5 | Autorização equivalente | Gates legados `is_super_admin()`/`is_admin()` com `auth.uid()` (`0060:294`; `0033:349`; `0081:54`; `0079:171`) | arquivos acima | testes da fatia + smoke | `super_admin` com MFA executa; não-`super_admin` e MFA pendente recebem 403/401 nomeado, 0 escrita | backend-engineer + qa-engineer | teste com 2 donos (operador A `super_admin`, operador B sem papel) + smoke |
| M6 | Erros nomeados e sem PII | Funções legadas devolvem rótulos crus (`not-admin`, `tenant-reason-invalid`, `invite-not-pending`, `tenant-onboarding-membership-role-manual`) | migrations acima | testes da fatia + smoke | Envelope v1 nomeado por caso (mapa em D-04); nenhum e-mail, documento, token, `sub`, motivo livre ou id alheio na mensagem | backend-engineer | forçar cada rótulo legado por fixture e ler a resposta |
| M7 | Idempotência e concorrência provadas | Sem prova no caminho novo (comportamento legado é a referência) | `0081:81-99`; `0079:211-214`; `0060:306-313,466-469` | testes da fatia | Cancel repetido e repair repetido sem 2º efeito; override duplo e repair concorrente sem duplicar fatura/peça nem deixar estado parcial — provados por teste, não afirmados | backend-engineer + qa-engineer | testes com PG real disparando repetição e concorrência por escrita |
| M8 | Smoke override/cancel/repair | Não executado neste PRD | PICCO 2026-12-13 | fechamento da fatia | Efeito visível na tela (status/plano, feedback, reload, banner de drift resolvido) com 0 401 em página limpa, console limpo, 375/1280; register provado por contrato/banco (sem tela) | qa-engineer | browser real em staging local; checklist de §12 integralmente marcado |
| M9 | Gates de código | Não executados neste PRD | PICCO 2026-12-13 | antes de PR/Fechada | backend `test:run`/`test:gate`/`typecheck`/`build` 0; raiz `test:run`/`typecheck`/`check:internal` 0 | orquestrador | execução pelos agentes responsáveis + comentário por gate em `AF-10` |
| M10 | Fronteira de domínio | Nenhum módulo de escrita admin existe | `backend/apps/control-plane/src/` | testes da fatia | `domain` sem import de Nest, Drizzle ou SQL; `public/` como única superfície; teste de fronteira verde | backend-engineer | `grep -rn "@nestjs\|drizzle\|from 'pg'"` no `domain` novo + teste dedicado |

Ledger de premissas (C2) — cada premissa fica aberta, validada ou refutada; nenhuma é tratada como fato:

| ID | Premissa | Categoria | Teste | Critério de parada | Responsável | Status |
|---|---|---|---|---|---|---|
| PRE-01 | A reserva B da fatia 2 (adapter TS, SQL parametrizado com casts, `p_actor` igual a `Principal.sub`, trilha só no adapter) cobre as 4 escritas sem função SQL nova | técnica | spike/teste de adapter na fatia | escrita exigir função nova ou claim forjada para ter paridade | engineer | validada na fatia 2 para leitura; aberta para escrita |
| PRE-02 | Cada escrita roda em transação única no adapter (ou equivalente provado), sem escrita parcial em erro e sem duplicar escrita legado+novo | técnica | testes de erro e concorrência por escrita (M4/M7) | qualquer caminho deixar efeito parcial, ou exigir dupla escrita sem reconciliação provada | engineer + humano | aberta |
| PRE-03 | A definição vigente de `admin_cancel_invite` é a de `0081` (guarda de membership), não a de `0078` | técnica | comparar `0078:229-282` com `0081:44-101` | paridade feita contra o corpo de 0078 | engineer | aberta |
| PRE-04 | O frontend preserva `INTERNAL_WRITE_RPCS`, `writeInternalRpc`, tipos de retorno e estados de tela (`applied`/`rejected`, booleano, estado pós-reparo) | técnica | comparar exports antes/depois e rodar `check:internal` | export removido, tipo quebrado ou estado de tela perdido | frontend-engineer | aberta |
| PRE-05 | Parâmetros hoje não expostos pela tela (`p_competencia` do override, `p_contract_version` do repair) podem ficar fora do v1 inicial sem perda para o consumidor atual | técnica/negócio | matriz por RPC em D-02/D-04 | tela precisar de fatura manual ou de aceite versionado no repair | engineer + humano | aberta |
| PRE-06 | A autorização do control-plane (`super_admin` + MFA da sessão migrada) reproduz a decisão dos gates legados para escrita | técnica/segurança | teste com 2 donos nos 4 endpoints | não-`super_admin` executa escrita, MFA pendente executa, ou `super_admin` recebe 403 | engineer + qa-engineer | aberta |
| PRE-07 | A paridade pode ser medida com 2 donos e dados de staging local descartáveis (tenant, assinatura, convite, drift) | ética/técnica | criar operador A `super_admin`, operador B sem papel e fixtures descartáveis | dado real usado, ou paridade afirmada sem fixture | qa-engineer | aberta |
| PRE-08 | O golden continua bloqueado sem baseline e o smoke cobre override/cancel/repair sem número inventado | negócio | executar o roteiro de D-06 | golden reivindicado, ou 0 401 afirmado sem execução | qa-engineer + humano | aberta |
| PRE-09 | O escopo permanece fechado: Edge functions, recuperação, `lib/supabase` e migrations legadas intocados | negócio | `git diff` e checagem de §7 antes de cada PR | item de §7 em diff sem novo PICCO | orquestrador | aberta |
| PRE-10 | Nenhuma afirmação de isolamento em produção é feita; E2 segue staging local | ética | revisar linguagem do PRD, ADR e handoff | afirmação de isolamento em produção antes de E2 | orquestrador | aberta |

> ❓ Validação: premissas críticas têm categoria, teste e critério de parada? (sim — PRE-01..PRE-10)

## 6. Escopo

Entra: módulo (ou extensão do módulo) de escrita admin no control-plane Nest com domínio puro, casos de uso, adapters transacionais e `public/`; 4 endpoints v1 no contrato aditivo `strictObject`; autorização do operador (`super_admin` com MFA) e erros nomeados; trilha preservada onde o legado grava; client HTTP no frontend interno preservando `INTERNAL_WRITE_RPCS`, `writeInternalRpc` e as páginas; testes de backend com PG real e 2 donos cobrindo idempotência e concorrência; smoke no browser. Edge functions, recuperação de MFA/senha e `lib/supabase` permanecem.

| ID | História | Critério observável | Prioridade | Motivo | Origem | Risco |
|---|---|---|---|---|---|---|
| RF-01 | Operador precisa aplicar override de assinatura (plano/status) no detalhe do tenant | endpoint v1 de `admin_override_subscription` (`0060:251-257`): motivo com `btrim` mínimo 3, enums fechados, matriz de transição com `rejected` sem UPDATE, lock da assinatura, fatura manual só se `p_competencia` entrar no contrato (D-02); consumidor `internal-tenant-detail-page.tsx:362,406` via HTTP | alta — decisão humana 2026-12-13; dado: `0060:251-494`; `internal-client.ts:78` | é a escrita comercial central do painel | PICCO; `0060:251-494`; detalhe `:357-383,401-425` | downgrade/upgrade divergente; fatura duplicada |
| RF-02 | Operador precisa cancelar assinatura pelo mesmo override | mesmo endpoint de RF-01 com status `canceled` preservando o caminho `submitCancel`; `rejected` não fecha o modal e mostra o erro atual | alta — dado: `internal-tenant-detail-page.tsx:401-425`; `0060:345-361` | cancelar é metade do uso do override | PICCO; `0060:251-494` | retorno `rejected` virar erro HTTP e quebrar a tela |
| RF-03 | Operador precisa registrar override de cota de recurso para um tenant | endpoint v1 de `admin_register_override` (`0033:333-338`): recurso na whitelist de 4, motivo mínimo 10, 1 linha de auditoria `quota_override` mais 1 token one-shot; sem consumidor em página hoje — prova por contrato e banco | alta — decisão humana 2026-12-13; dado: `0033:331-383`; `internal-client.ts:79` | completeza das 4 escritas da allowlist | PICCO; `0033:331-374` | token sem auditoria ou auditoria sem token |
| RF-04 | Operador precisa cancelar convite pendente na lista de tenants | endpoint v1 de `admin_cancel_invite` no corpo vigente de `0081`: alvo vinculado (owner ou qualquer membership) recusa nomeada com 0 escrita; sem pendência ou já cancelado devolve false com 0 escrita; sucesso devolve true com 1 linha de trilha; consumidor `internal-tenants-page.tsx:111` | alta — dado: `0081:44-110`; `internal-tenants-page.tsx:106-121` | ação destrutiva sobre identidade alheia | PICCO; `0081:44-101` | cancelar virar apagar vínculo; repetir duplicar trilha |
| RF-05 | Operador precisa reparar drift de onboarding do tenant | endpoint v1 de `admin_repair_tenant_onboarding` (`0079:151-155`): preenche só o que falta (membership, acceptance, subscription) em ordem fixa, 1 trilha por peça, pré-validações com 0 escrita, 2ª chamada sem efeito; consumidor `internal-tenant-detail-page.tsx:390` | alta — dado: `0079:151-361`; detalhe `:385-399` | banner de drift só sai com reparo real | PICCO; `0079:151-346` | peça duplicada em concorrência; `past_due` virar `active` |
| RF-06 | Time precisa do frontend internal fiado ao client HTTP v1 nas 4 escritas | `writeInternalRpc` mantém assinatura e allowlist; os 4 nomes roteiam para o client HTTP com envelope v1; 0 `supabase.rpc` nas 4 escritas; páginas `internal-tenants-page.tsx` e `internal-tenant-detail-page.tsx` sem reescrita fora da fachada | alta — regra do brain; dado: `internal-client.ts:77-82,202-212`; consumidores de §1 | backend pronto sem cutover não conta como entregue | `brain: backend-exige-frontend-integrado`; PICCO 2026-12-13 | fiação bloqueada por D-02/D-04 |
| NFR-01 | Time precisa de contrato v1 aditivo e estrito | Todo request/response é `strictObject` com `version: v1`; nenhum schema existente é editado; campo de dono recebe 400 nomeando-o | alta — padrão do repo | congela a borda TS-Java | fatia 2 (`admin-reads`); D-02 | schema frouxo |
| NFR-02 | Time precisa do domínio independente de framework | teste de fronteira: `domain/` sem imports de Nest, Drizzle, driver PG ou SQL; módulo expõe só `public/` | alta — restrição do PICCO | permite substituição futura por Java | PICCO; `admin-reads.module.ts:12-26` | vazamento de framework |
| NFR-03 | Operador e dados precisam de autorização e erro sem PII | `super_admin` com MFA; ator por `Principal.sub` como `p_actor`; nenhuma mensagem ou log com documento, e-mail, token, `sub`, motivo livre ou id de PSP; falha fechada com 0 escrita em erro | alta — restrição do PICCO e de segurança | vazamento ou escrita parcial é incidente | PICCO; migrations de §1 | PII em erro; 200 indevido |
| NFR-04 | Time precisa de TDD, gates, review, QA e merge humano com comentário por gate | backend `test:run`/`test:gate`/`typecheck`/`build` 0; raiz `test:run`/`typecheck`/`check:internal` 0; review APPROVED; QA READY_FOR_P5; merge humano | alta — regra do harness | gate pulado não é gate | PICCO; `brain: jira-transicao-por-agente` | resultado reivindicado sem execução |
| NFR-05 | Time precisa de limite de afirmação de isolamento | nenhuma afirmação de isolamento em produção; E2 é staging local com contas descartáveis e limpeza; golden BLOQUEADO | alta — restrição do PICCO | prova local não é produção | PICCO 2026-12-13 | linguagem de isolamento antecipada |

Decisões de produto que não viram requisito: forma do contrato v1 por escrita e nomes de endpoint (D-02), atomicidade, idempotência, concorrência e trilha de cada escrita (D-03), parâmetros e mapa de erros nomeados (D-04), autorização detalhada e escopo por tenant (D-05), paridade de efeitos, smoke e golden (D-06), release (D-07) e aprovação formal (D-08, §16). Nenhum número de performance, baseline de produção ou data de release foi inventado.

> ❓ Validação: o escopo é fechado o bastante para caber em um ADR? (sim — RF-01..RF-06 e NFR-01..NFR-05; BDD em §10, verificação em §9)

## 7. O que NÃO entra

- Edge functions `verify-operator`, `mfa-recovery-codes` e `admin-invite-user`: fora desta fatia (PICCO 2026-12-13); `admin-invite-user` continua consumindo o SQL legado pela sua borda própria — nenhuma ponte nova é criada aqui.
- Recuperação de senha e de MFA: `mfa-recovery-supabase.ts` continua a fronteira Supabase da recuperação; nenhum mecanismo novo é inventado.
- Remoção de `frontend/src/lib/supabase.ts`, de `@supabase/supabase-js`, de `supabase/` ou das Edge functions antes de 0 referências: substituição primeiro, limpeza em ciclo posterior.
- Dupla escrita legado+novo sobre o mesmo dado sem reconciliação provada: cada escrita tem um único produtor por vez; cutover é troca, não soma.
- `supabase/migrations` legadas (em especial `0033`, `0060`, `0078`, `0079`, `0081`) e `backend/migrations` anteriores: lidas como fontes congeladas, nunca editadas.
- Criação de convite (`admin-invite-user`), provisionamento e qualquer RPC fora das 4 nomeadas: nenhuma migração aqui; convite novo não é o cancelamento migrado.
- Tenant (módulo do produto), billing/PSP/asaas, webhooks e quota de produto: nenhuma migração aqui; `tenant_id` é alvo da escrita, nunca dono do operador.
- Redesenho das páginas `internal-tenants-page.tsx` e `internal-tenant-detail-page.tsx`: nenhuma superfície visual nova autorizada; muda só a origem das 4 escritas.
- Payload com `user_id`, `sub` ou `tenant_id` como dono, e claims forjadas de JWT Supabase no adapter: o ator é `Principal.sub` explícito.
- Afirmação de isolamento em produção, RLS nova, grant de produção ou config de produção: E2 é staging local.
- Escrita de RESEARCH.md, ADR-INDEX, ADR, SPEC, TASKS, código, branch, commit ou PR neste artefato; nenhum teste, smoke ou gate é reivindicado como executado por este PRD.

> ❓ Validação: o que não entra está declarado, não inferido? (sim — itens nomeados com `arquivo:linha` ou origem afirmada no PICCO de 2026-12-13)

## 8. Riscos e desvios

ADRs relacionados: nenhum. ADR-INDEX é criado somente após aprovação em §16.

- R-01 — Gate divergente: legados decidem por `is_super_admin()`/`is_admin()` com `auth.uid()` (`0060:294`; `0033:349`; `0081:54`; `0079:171`); o control-plane decide por `Principal.sub`, papel e MFA da própria sessão. Mitigação: D-05, M5, PRE-06.
- R-02 — Atomicidade: override mexe em assinatura, espelho (`app.tenant_reason`), fatura manual opcional e trilha (`0060:437-476`); repair insere até 3 peças com trilha por peça (`0079:276-338`). Adapter TS sem transação única provada deixa escrita parcial em erro. Mitigação: D-03, M4, PRE-02.
- R-03 — Concorrência: override duplo simultâneo, cancel repetido concorrente e repair concorrente podem duplicar fatura, trilha ou peça se a prova de M7 faltar. Mitigação: D-03, M7, PRE-02.
- R-04 — Corpo errado do cancel: usar `0078` em vez de `0081` reabre o buraco de membership sem trilha (`0081:3-24`). Mitigação: PRE-03, RF-04.
- R-05 — Parâmetros fora da tela: `p_competencia` (fatura manual) e `p_contract_version` (aceite no repair) existem no SQL mas não são enviados hoje (`internal-tenant-detail-page.tsx:362-367,390`); incluir ou excluir do v1 muda a superfície. Mitigação: D-02/D-04, PRE-05.
- R-06 — Retorno `rejected` do override é sucesso HTTP com outcome de negócio (`0060:354-361`; tela em `internal-tenant-detail-page.tsx:368-369`); mapear para erro HTTP quebra os dois modais. Mitigação: D-02/D-04, RF-01/RF-02.
- R-07 — Repair em tenant `past_due` ou `canceled` sem assinatura é runbook, nunca reparo (`0079:241-259`); adapter ingênuo recriaria acesso pago sem pagamento via espelho. Mitigação: M4, RF-05.
- R-08 — `admin_register_override` sem consumidor em página: smoke de tela não o exercita; paridade só por teste de contrato/banco pode passar despercebida. Mitigação: D-06, M8.
- R-09 — Papel do app e grants: a fatia 2 leu `public.*` via adapter sob DSN do control-plane; escrita exige privilégio maior e o modelo de grants de produção segue pendente de ops/E2. Mitigação: D-03/D-05, PRE-01/PRE-02.
- R-10 — Golden BLOQUEADO sem baseline; smoke sem fixture pode virar falso positivo. Mitigação: D-06, PRE-07/PRE-08.
- R-11 — Escopo pode escorrer para Edge functions, recuperação ou criação de convite. Mitigação: §7, PRE-09, novo PICCO para qualquer inclusão.

| ID | O que desvia do PRD | Motivo | Aprovação | Guarda |
|---|---|---|---|---|
| DV-01 | Fonte das 4 escritas admin passa de Supabase para endpoints Nest | decisão humana 2026-12-13; `brain: control-plane-admin-writes-ciclo` | pendente — humano em §14/§16 | contrato v1 validado + smoke de §12 |
| DV-02 | Autorização das escritas passa dos gates SQL do Supabase para o guard do control-plane | `auth.uid()` não existe no token do control-plane | pendente — engineer via RESEARCH + humano em §16 | M5, teste com 2 donos e negação nomeada |
| DV-03 | Escrita pode viver em adapter TS transacional (reserva B) em vez de funções SQL copiadas | reserva herdada e provada na fatia 2; escrita não foi provada | pendente — engineer + humano em §16 | D-03, M4, M7 |
| DV-04 | Trilha passa a usar `Principal.sub` como ator em vez de `auth.uid()` | dono explícito do control-plane | pendente — engineer + humano em §16 | D-03/D-05, M4 |

> ❓ Validação: desvios têm aprovação registrada e guarda? (parcial — aprovação pendente por desenho; nenhum ADR aberto)

## 9. Requisitos e verificação [obrigatória]

Nenhuma pergunta aberta.

E1 foi afirmada no PICCO de 2026-12-13 e E2 é inferida das telas internas (§1, §4); `open_questions` do PICCO em §15 está vazio. Decisões humanas pendentes ficam em §14, não são perguntas de re-encoding. Divergência técnica, se houver, vem no parecer anexo do engineer — não é aprovação deste PRD. Nenhum comando abaixo foi executado por este PRD e nenhuma saída é reivindicada como obtida.

- RF-01/RF-02 — `grep -rn "admin_override_subscription" frontend/src/internal backend/apps/control-plane`; verificar `applied`/`rejected`, matriz, lock, fatura manual conforme D-02 e 0 `supabase.rpc` nesses caminhos contra `0060:251-494`.
- RF-03 — `grep -rn "admin_register_override" frontend/src/internal backend/apps/control-plane`; verificar whitelist de 4 recursos, motivo mínimo 10, 1 auditoria mais 1 token contra `0033:331-383`.
- RF-04 — `grep -rn "admin_cancel_invite" frontend/src/internal backend/apps/control-plane`; verificar guarda de vínculo de `0081`, retorno booleano e repetição sem efeito contra `0081:44-110`.
- RF-05 — `grep -rn "admin_repair_tenant_onboarding" frontend/src/internal backend/apps/control-plane`; verificar ordem de peças, pré-validações com 0 escrita e 2ª chamada sem efeito contra `0079:151-361`.
- RF-06/PRE-04 — `grep -rn "supabase" frontend/src/internal/`; verificar 0 `supabase.rpc` nas 4 escritas, `INTERNAL_WRITE_RPCS` e `writeInternalRpc` preservados.
- NFR-01 — verificar os 4 acréscimos `strictObject` sob envelope v1 e o 400 nomeando campo de dono.
- NFR-02 — `grep -rn "@nestjs\|drizzle\|from 'pg'"` no `domain` novo; verificar ausência e presença do teste de fronteira.
- NFR-03/NFR-05 — revisar mensagens de erro por PII; `git diff` em config de produção, RLS e grants; verificar 0 escrita em erro e 0 afirmação de isolamento em produção.
- NFR-04/M8/M9 — backend `test:run`, `test:gate`, `typecheck`, `build`; raiz `test:run`, `typecheck`, `check:internal`; smoke override/cancel/repair em staging local com efeito visível, 0 401, console limpo e 375/1280; verificar exits 0 somente após execução pelos agentes responsáveis e comentário por gate em `AF-10`.

> ❓ Validação: todo RF tem critério observável e origem com prioridade? (sim — §6; nenhum resultado de teste reivindicado)

## 10. Histórias BDD

Histórias BDD — critério de aceite testável:

- RF-01 — **Dado** operador `super_admin` autenticado no detalhe do tenant, **Quando** aplica override de plano ou status com motivo válido, **Então** o estado final da assinatura, o retorno `applied` e a trilha conferem com `0060`, e nenhum `supabase.rpc` é chamado.
- RF-02 — **Dado** assinatura em transição inválida pela matriz, **Quando** o cancelamento ou o override é submetido, **Então** o retorno é `rejected` com trilha e 0 UPDATE, e o modal mostra o erro atual sem fechar.
- RF-03 — **Dado** tenant existente e recurso na whitelist, **Quando** o override de cota é registrado com motivo mínimo 10, **Então** existe 1 linha de auditoria `quota_override` e exatamente 1 token one-shot; recurso ou motivo inválidos gravam 0.
- RF-04 — **Dado** convite pendente sem vínculo, **Quando** o operador confirma o cancelamento na lista, **Então** o retorno é true, 1 linha de trilha é gravada e a lista recarrega; repetido, o retorno é false com 0 escrita nova.
- RF-04 — **Dado** alvo com qualquer membership ou owner de algum tenant, **Quando** o cancelamento é tentado, **Então** a recusa é nomeada (`invite-not-pending`) com 0 escrita e nenhum vínculo é apagado.
- RF-05 — **Dado** tenant com drift reparável, **Quando** o operador pede o reparo, **Então** só as peças que faltam são inseridas na ordem fixa com 1 trilha por peça, e o retorno é o estado pós-reparo sem banner.
- RF-05 — **Dado** tenant já completo ou com pré-validação falha (role-drift, `canceled`, `past_due`, aceite sem versão), **Quando** o reparo é chamado ou repetido, **Então** o resultado é o estado atual ou o erro nomeado, sempre com 0 escrita indevida.
- RF-06 — **Dado** as páginas internas consumindo `writeInternalRpc`, **Quando** o cutover é aplicado, **Então** os 4 nomes são roteados pelo client HTTP v1, a assinatura é preservada e 0 `supabase.rpc` aparece nas 4 escritas.
- NFR-01 — **Dado** um payload de escrita com `user_id`, `sub` ou `tenant_id` como dono, **Quando** o contrato valida, **Então** recebe 400 nomeando o campo e nada é executado.
- NFR-02 — **Dado** o módulo novo, **Quando** a fronteira é testada, **Então** o `domain` não importa Nest, Drizzle ou SQL e o `public/` é a única superfície exportada.
- NFR-03 — **Dado** erro de validação, gate ou negócio em qualquer escrita, **Quando** a resposta é renderizada ou logada, **Então** só há rótulo nomeado, sem PII nem motivo livre, e o banco fica sem escrita parcial.
- NFR-04 — **Dado** review APPROVED e QA READY_FOR_P5, **Quando** o merge humano ocorrer, **Então** `AF-10` recebe comentário por gate e não pula transição.
- NFR-05 — **Dado** o smoke e o handoff, **Quando** o resultado é descrito, **Então** nenhuma afirmação de isolamento em produção é feita, E2 é citado como staging local e golden continua BLOQUEADO.

Registro formal de aprovação fica no §16 (HITL humano, ainda não lavrado); os campos abaixo repetem o estado para rastreabilidade, sem reabrir decisão:

- Aprovado por: pendente — **Dado** o §16 aprovado em 2026-12-13, **Quando** o owner aprovar, **Então** o registro canônico será o de §16
- Data: pendente — **Dado** este registro, **Quando** a aprovação for lavrada, **Então** ela será datada em §16
- Reservas: ver §16 — **Dado** o §16 aprovado em 2026-12-13, **Quando** RESEARCH, ADR ou código forem propostos, **Então** dependerão dos próximos HITL

> ❓ Validação: as stories usam Dado/Quando/Então com aceite testável? (sim — RF-01..RF-06 e NFR-01..NFR-05, inclusive campos de aprovação)

## 11. UX/design

Sem tela nova: tenants (`internal-tenants-page.tsx`) e detalhe (`internal-tenant-detail-page.tsx`) permanecem; muda só a origem das 4 escritas. Nenhum layout, componente ou fluxo de navegação é autorizado a mudar.

Estados preservados: confirmação e pendência de cancelar convite (`internal-tenants-page.tsx:106-121`), modais de override, cancelamento e reparo com pendência, erro e feedback (`internal-tenant-detail-page.tsx:357-425`), retorno `rejected` sem fechar o modal (`:368-369,412-413`), reload de lista, cota e detalhe após sucesso (`internal-tenants-page.tsx:114-115`; detalhe `:352-355,376,393,418`) e banner de drift até o reparo concluir (`:349`). O erro `InternalLegacySessionError` deixa de aparecer nas 4 escritas, mas continua possível na recuperação.

A11y: manter foco visível, alvos `min-h-11`, `role="alert"`/`aria-live` existentes e 375px/1280px no smoke. i18n: manter as chaves `internalAdmin.*` atuais (incluindo `actions.done`, `actions.failed`, `actions.rejected`, `tenants.inviteCanceled`); nenhuma string literal nova, nenhum hex novo e nenhum desvio de `DESIGN.md`. O smoke de 375/1280 pertence a RF-06/M8 e não foi executado por este PRD.

> ❓ Validação: a UX muda sem criar tela e sem perder estados? (sim — inventário acima com `arquivo:linha`)

## 12. Dependências, Jira e gates de fechamento

Dependências: fatia 2 entregue (módulo `admin-reads` como padrão, PR #35 em `develop@af4833c`, AF-9 Fechada — `brain: sessoes/atlas-financeiro/2026-12-13-control-plane-admin-reads-merge`); contrato v1 aditivo além do existente; padrão de dono e envelope do control-plane; `AuthGuard`/`Principal` da sessão do operador já migrada (fatia 1); client HTTP interno; fachada `internal-client.ts:77-82,202-212`; páginas de §11; fontes SQL congeladas de §1.

- Jira: `AF-10` (História, Backlog), criada em 2026-12-13 com descrição apontando este PRD e 1 comentário do product-manager registrando o gate do PRD. Projeto `AF` em `harness.config.json`; `brain: jira-transicao-por-agente`: cada agente comenta e move a issue ao agir, sem pular gate.
- Checklist obrigatório — `brain: checklist-fechamento-fatia-migracao`, todos marcados antes de PR ou "concluída":
  - [ ] endpoints das 4 escritas no Nest implementados e testados (inclui `admin_register_override` por contrato/banco, sem tela);
  - [ ] client HTTP no frontend usando contrato v1 e a sessão do operador nas 4 escritas;
  - [ ] páginas reais consomem o client HTTP, não o `supabase.rpc` legado, nas 4 escritas;
  - [ ] testes frontend da fachada e das páginas verdes;
  - [ ] smoke no BROWSER com efeito visível: override de plano/status, cancelamento de assinatura, cancel de convite e reparo de drift; 0 401 em página limpa; console limpo; 375/1280;
  - [ ] testes do QA reexecutados após a integração frontend, com repetição/concorrência de M7.
- Regra anti-recorrência: `brain: backend-exige-frontend-integrado` — frontend não fiado significa "backend pronto", não "migração concluída".
- Critério de aceite de código (NFR-04): backend `test:run`/`test:gate`/`typecheck`/`build` 0; raiz `test:run`/`typecheck`/`check:internal` 0; nenhum desses comandos foi executado por este PRD.
- Golden BLOQUEADO sem baseline; E2 é staging local isolado com contas descartáveis e limpeza; 0 afirmação de isolamento em produção.
- RESEARCH.md e parecer técnico do engineer são insumos posteriores; nenhum ADR-INDEX, ADR, SPEC ou TASKS é criado por este PRD.
- E1 mede o mecanismo local; E2 é pré-condição de linguagem para qualquer afirmação de isolamento em produção.

> ❓ Validação: dependências e gates nomeados com dono? (sim — acima)

## 13. Segurança

- Dono explícito: `Principal.sub` via guard da sessão do operador já migrada, com papel `super_admin` e MFA verificada; o adapter recebe `p_actor` igual a `Principal.sub`; nenhum `user_id`, `sub` ou `tenant_id` como dono em payload; `strictObject` rejeita campo extra nomeando-o. Falha fechada, 0 escrita em erro.
- Gates legados: `is_super_admin()` no override (`0060:294-296`) e `is_admin()` com `auth.uid()` nas demais (`0033:349-351`; `0081:54-56`; `0079:171-173`) não existem no token do control-plane; a substituição é decisão de D-05 e não é afirmada como resolvida aqui.
- Escopo por tenant: o operador admin é cross-tenant por desenho; o tenant é alvo da escrita, nunca dono do ator. Nenhuma policy, grant ou config de produção é escrita nesta fatia.
- Trilha onde o legado grava: override via auditoria de billing mais espelho com motivo (`0060:440-441,472-476`), register em `admin_audit` mais token (`0033:367-372`), cancel (`0081:96-97`) e repair por peça (`0079:330-337`). Preservar a trilha com o novo ator é requisito (M4); mudá-la é decisão humana em D-03, nunca perda silenciosa.
- Dados sensíveis: motivo humano livre existe no override e no register (`0060:265`; `0033:346`) e só viaja para a trilha prevista; nenhuma resposta ou log carrega documento, e-mail, token, `sub`, segredo TOTP ou id de PSP. O retorno do override não inclui ids de PSP além do `invoice_id` já devolvido hoje (`0060:478-484`) — D-02 decide a forma.
- Sessão no cliente: o client HTTP injeta o Bearer da memória, `credentials: omit`, tenta 1 refresh em 401 e limpa a sessão no 401 persistente (padrão da fatia 2); nenhum `Authorization` é montado à mão nas páginas.
- **0 afirmação de isolamento em produção**: E2 é staging local isolado com contas de teste descartáveis, limpeza ao final, sem dados de usuários reais e sem segredo no chat. Prova local E1 não é afirmação de produção.
- Sem log de valores monetários, token, `sub` ou motivo livre em arquivo de spec; nenhuma credencial de smoke registrada aqui.

> ❓ Validação: segurança trata dono, autorização, trilha, erro nomeado e limite de afirmação? (sim — acima; E2 permanece como pré-condição)

## 14. Decisões humanas pendentes

| ID | Decisão | Dono | Prazo | Impacto se não decidida | Status |
|---|---|---|---|---|---|
| D-01 | Escopo e aceite da fatia 3: 4 escritas admin, contrato v1, frontend fiado, smoke override/cancel/repair e suíte verde; fora Edge functions, recuperação, remoção de `supabase/` e produção | humano | decidida 2026-12-13 | — | decidida |
| D-02 | Contrato v1: `POST /admin/writes/*` por escrita sob envelope `{version:'v1',data}`; miolo preserva forma legada (`rejected` = sucesso HTTP com outcome); `p_competencia`/`p_contract_version` **fora** do v1 inicial (sem consumidor) | humano + engineer | decidida 2026-12-13 | — | decidida |
| D-03 | Atomicidade: reserva B transacional (1 TX/escrita), `FOR UPDATE` no override + advisory locks em cancel/repair (fecha duplicação concorrente do legado — mudança de observável declarada); GUCs legadas replicadas; trilha do adapter com `p_actor`; register segue **não-idempotente** (paridade declarada); linhas do trigger espelho com ator nulo **aceitas e declaradas** | humano + engineer | decidida 2026-12-13 | — | decidida |
| D-04 | Parâmetros/erros: paridade literal de parâmetros/rótulos com mapa nomeado v1 sem PII; `rejected` do override = sucesso HTTP com outcome, nunca erro | humano + engineer | decidida 2026-12-13 | — | decidida |
| D-05 | Autorização: `AuthGuard`+`RolesGuard('super_admin')` por rota, sem `@AllowMfaPending`; tenant = alvo cross-tenant, nunca escopo do ator | humano + engineer | decidida 2026-12-13 | — | decidida |
| D-06 | Paridade de efeitos (estado final vs legado), roteiro de smoke override/cancel/repair, prova de `admin_register_override` sem tela e golden | humano + qa-engineer | antes do fechamento | smoke sem roteiro e sem prova | aberta — golden BLOQUEADO |
| D-07 | Release alvo e janela de execução | humano | antes do fechamento | métricas sem janela operacional | aberta |
| D-08 | Aprovação formal de §16 e autorização para abrir ADR | humano | decidida 2026-12-13 | — | decidida |

> ❓ Validação: campo sem resposta tem dono e não foi preenchido por inferência? (sim — D-02..D-08)

## 15. PICCO (Rota B) e gates G1..G7

E1 afirmada no PICCO de 2026-12-13 e registrada em §1; E2 inferida das telas internas e registrada em §1/§4. Contexto, restrições, aceite e intenção de migração também vêm do PICCO. `open_questions` vazio. Decisões em §14 são HITL de produto, não perguntas de re-encoding.

<role>
Migrar uma fatia mantendo o contrato v1 estável e o domínio independente de framework, para permitir substituição futura por Java.
</role>

<task>
Migrar as 4 RPCs admin de escrita do control plane para endpoints v1 no control-plane Nest, com o frontend internal fiado.
</task>

<context>
Escopo afirmado: fatia 3 = 4 escritas (INTERNAL_WRITE_RPCS em frontend/src/internal/data/internal-client.ts:78-81) para endpoints v1; frontend fiado. Definições vigentes: admin_override_subscription (supabase/migrations/0060), admin_register_override (0033), admin_cancel_invite (0078 redefinida em 0081), admin_repair_tenant_onboarding (0079). Consumidores: internal-tenants-page.tsx:111, internal-tenant-detail-page.tsx:362,390,406. Fora: Edge Functions (verify-operator, mfa-recovery-codes, admin-invite-user), recuperação de senha/MFA, remoção de supabase/, produção. Arquitetura ratificada (ADR auth-borda + reads-borda/reserva B): adapter TS, domain puro, public/, contrato v1 ACL. Aceite herdado: contrato v1 + frontend fiado + smoke + suíte verde.
</context>

<constraints>
Sempre: reserva B (adapter TS com SQL parametrizado/casts); contrato v1 strictObject aditivo; guards super_admin sem MFA-pending; p_actor=Principal.sub; idempotência/concorrência provadas por teste; erros nomeados sem PII; TDD/gates/review APPROVED/QA READY_FOR_P5/merge humano/comentário por gate. Sempre: trilha de auditoria preservada onde o legado grava; testes com 2 donos e PG real. Nunca: migrar Edge Functions nem recuperação nesta fatia; duplicar escrita (legacy+new) sem reconciliação provada; tocar migrations legadas; remover lib/supabase; inventar resultado; afirmar isolamento em produção.
</constraints>

<acceptance>
backend test:run/gate/typecheck/build 0; raiz test:run/typecheck/check:internal 0; 4 endpoints v1 de escrita; frontend pages fiadas via client HTTP com 0 supabase.rpc nas 4 escritas; smoke override/cancel/repair com efeito visível, 0 401 em página limpa, console limpo, 375/1280; concorrência/idempotência/trilha provadas; golden BLOQUEADO; E2 aberto.
</acceptance>

<open_questions>
</open_questions>

| Gate | Veredito | Base |
|---|---|---|
| G1 — Afirmação | PASS | RF-01..RF-06 e NFR-01..NFR-05 com origem e prioridade em §6; E2 rotulada como inferida em §1 |
| G2 — Evidência | PASS | §4 com fonte e data; ausências (consumidor de `admin_register_override`, schemas v1 de escrita) declaradas como observadas |
| G3 — Premissa | PASS | PRE-01..PRE-10 com categoria, teste e critério de parada em §5 |
| G4 — Sucesso | PASS | §2 com sinal de rollback + M1..M10 com baseline, fonte, janela, meta, dono e como medir |
| G5 — Fronteira | PASS | §7 nomeia Edge, recuperação, `lib/supabase`, migrations, dupla escrita, tenant/billing e retomada |
| G6 — ADR | parcial — aguarda §16 | DV-01..DV-04 em §8 com guarda; nenhum ADR aberto |
| G7 — Retomada | PASS | diretório `.spec/prd/control-plane-admin-writes-nest/` é novo; PRD da fatia 2 e fontes lidos como congelados, não reescritos |

> ❓ Validação: os gates G1..G7 foram percorridos com veredito e base? (sim — tabela acima; G6 parcial por §16 pending)

## 16. Aprovação [obrigatória]

- **Veredito**: aprovado (HITL humano, 2026-12-13). Autoriza RESEARCH e ADR-INDEX + ADR-001; não autoriza código, merge ou cutover sem os próximos HITL.
- **Data**: 2026-12-13.
- **Decisão aplicada**: D-01 escopo/aceite da fatia 3 (4 escritas admin, contrato v1, frontend fiado, smoke, suíte verde; fora Edge, recuperação, `lib/supabase` e produção).
- **Abertas**: D-02 contrato v1/rotas, D-03 atomicidade/idempotência/concorrência/trilha, D-04 parâmetros/erros nomeados, D-05 autorização (humano + engineer, dependem do RESEARCH); D-06 paridade/smoke/golden BLOQUEADO, D-07 release.
> ❓ Validação: o owner aprovou antes de qualquer ADR? (sim — 2026-12-13)
