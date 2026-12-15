# PRD — Bordas de auth do control plane no Nest (`control-plane-edge-auth-nest`)

> **prd-id**: `control-plane-edge-auth-nest` · casa em `.spec/prd/control-plane-edge-auth-nest/` · **Jira**: `AF-11` (História, Backlog, criada 2026-12-15)
> **Escopo de escrita**: somente este PRD e a issue `AF-11` com 1 comentário do product-manager. RESEARCH.md, ADR-INDEX, ADR, SPEC, TASKS, código, branch, commit e PR não são escritos aqui.
> **Idioma**: pt_BR · **Data do registro**: 2026-12-15 · **§16**: pending — aprovação humana não lavrada; nenhum ADR é aberto por este artefato.
> **Regras que governam a fatia**: `brain: regras/projetos/atlas-financeiro/control-plane-edge-auth-ciclo`, `brain: regras/projetos/atlas-financeiro/control-plane-admin-writes-decisoes`, `brain: arquitetura/projetos/atlas-financeiro/control-plane-arquitetura-java-ready`, `brain: arquitetura/projetos/atlas-financeiro/edge-01-mfa-recovery-codes-implementation` (2026-12-15).

## 1. Cabeçalho

- Status: proposto — §16 aprovado em 2026-12-15, aprovação humana não lavrada em 2026-12-15; nenhum ADR aberto
- Decisor: humano — decisão de migrar verify-operator + mfa-recovery-codes para o control-plane registrada em 2026-12-15
- Aprovador: humano — §16 aprovado em 2026-12-15 em 2026-12-15
- Data: 2026-12-15
- Release alvo: a definir — nenhuma data inventada (D-07)
- Fontes: decisão humana 2026-12-15 (PICCO); `supabase/functions/verify-operator/core.ts:6-15,35-37,190-215`; `supabase/functions/mfa-recovery-codes/core.ts:7-9,24,27,191,209,237,264-298`; `frontend/src/internal/data/verify-operator.service.ts:11,61-65`; `frontend/src/internal/data/mfa-recovery-codes.service.ts:13,31-33,108-112,133-136`; `frontend/src/internal/data/mfa-recovery-supabase.ts:25-34,70-78,98-109`; `frontend/src/internal/pages/internal-mfa-page.tsx:149,368-377`; `frontend/src/internal/pages/internal-home-page.tsx:78,86,221`; `frontend/src/internal/ui/mfa-recovery-challenge.tsx:15,20-35`; `backend/apps/control-plane/src/operator-auth/adapters/http/operator-auth.controller.ts:153-159`; `backend/apps/control-plane/src/admin-reads/admin-reads.module.ts:12-26`; `backend/libs/shared-contracts/src/v1/index.ts`; brain paths acima; Jira `AF-11`

Problema: duas bordas de auth do operador continuam Edge Functions Supabase. `verify-operator` decide `is_operator`/aal2 lendo `profiles` e `internal_operators` com service_role (`supabase/functions/verify-operator/core.ts:35-37`), na ordem sem JWT → 401, profile ausente/erro/timeout → 403 fail-closed, `must_change_password` diferente de false → `first-access`, role diferente de `super_admin` → 403 genérico, aal diferente de aal2 → `mfa-required`, sem linha active em `internal_operators` → `operator-inactive`, tudo OK → 200 com `is_operator: true, aal: aal2, user_id` (`core.ts:6-15,190-215`; core com 216 linhas). `mfa-recovery-codes` expõe POST generate, GET status e POST regenerate (`core.ts:7-9`) via RPCs `mfa_recovery_*`, com gate fail-closed R2 (`core.ts:264-274`), confirmação `REVOGAR_CODIGOS_ATUAIS` na borda (`core.ts:27`), whitelist de retorno (`core.ts:191,209`) e plaintext só no 200 de generate/regenerate (`core.ts:24`); core com 313 linhas. O consumo não está na Edge: `/consume` não existe ali e o browser chama a RPC `mfa_recovery_consume` (`core.ts:237`; `mfa-recovery-supabase.ts:76-78`) com token aal1 e `session_id` lido do token (`mfa-recovery-supabase.ts:71-74`), exigindo promoção a aal2 no token refrescado (`:98-102`).

Consumidores observados (2026-12-15): cliente `verify-operator.service.ts` com path `/functions/v1/verify-operator` (`:11`) e fetch com `apikey` + Bearer (`:61-65`); cliente `mfa-recovery-codes.service.ts` com path `/functions/v1/mfa-recovery-codes` (`:13`), métodos generate/status/regenerate (`:31-33,133-136`) e fetch com `apikey` + Bearer (`:108-112`); consumo em `mfa-recovery-supabase.ts:70` consumido por `internal-mfa-page.tsx:369` via `MfaRecoveryChallenge` (`:368`); generate em `internal-mfa-page.tsx:149`; status em `internal-home-page.tsx:78` e regenerate em `:86`, dialog em `:221`; challenge importa normalização e outcome em `mfa-recovery-challenge.tsx:15`. Após fatias 1-3, o login do operador já é do control-plane e o `/auth/session` da fatia 1 existe (`operator-auth.controller.ts:153-159`); absorver ou não o verify-operator ali é decisão aberta (D-02), não fato deste PRD.

E1 — resultado desejado? Afirmado no PICCO de 2026-12-15: migrar verify-operator + mfa-recovery-codes para endpoints v1 no control-plane Nest, com frontend internal fiado e 0 dependência dessas bordas do Supabase, mantendo contrato v1 estável e domínio independente de framework para permitir substituição futura por Java (§2, §6).
E2 — cliente afetado? Inferido das páginas internas e do PICCO (não nomeado explicitamente): operador interno do control plane que usa `/internal`, o gate que decide acesso e as páginas de MFA/home; E2 é staging local isolado, não produção (§4, §8).

> ❓ Validação: a dor existe hoje e dói o bastante para justificar a mudança? (sim — 2 bordas presas ao Supabase em `verify-operator.service.ts:11` e `mfa-recovery-codes.service.ts:13`, decisão humana 2026-12-15)

## 2. Objetivo mensurável

Levar verify-operator e mfa-recovery-codes para o control-plane Nest com contrato v1 aditivo e strictObject: verify vira endpoint v1 (novo ou absorvido no `/auth/session` da fatia 1, D-02) com a mesma decisão de acesso da ordem canônica do legado; generate/status/regenerate viram endpoints v1 com o mesmo efeito, a mesma whitelist de retorno e a mesma confirmação de revogação; o consumo segue conforme D-03; a autorização é a sessão do operador do control-plane com `p_actor` igual a `Principal.sub` e sem campo de dono no payload; o frontend internal troca as chamadas às 2 Edge Functions nos caminhos migrados pelo client HTTP preservando services, páginas, dialog e challenge; paridade é provada por teste com PG real e 2 donos.

- Métrica de sucesso: 2 Edge Functions consumidas no frontend internal → 0 chamadas nos caminhos migrados; endpoints v1 de verify e de recovery-codes (generate/status/regenerate; consume conforme D-03); smoke operador entra (verify), gera/lista/regenera uma vez, consome código de recuperação, 2º operador negado; detalhamento, janelas e donos em §5.
- Sinal de rollback: qualquer divergência na ordem de decisão do gate, no retorno de generate/status/regenerate ou no consumo; sessão inválida ou ausente aceita (fail-open) ou escrita parcial; 200 para não-super_admin, first-access ou MFA pendente; plaintext, hash ou segredo em log/erro/resposta fora do 200 de exibição única; chamada remanescente às 2 Edge Functions nos caminhos migrados; 401 persistente em página limpa, console sujo ou quebra em 375/1280 → abortar o cutover e manter a fiação anterior sem apagar a substituta; prazo: imediato, durante o smoke de fechamento, antes do PR.

> ❓ Validação: o objetivo é mensurável e não descreve a solução? (sim — limiares em §5; nenhum comando de teste ou smoke foi executado por este PRD)

## 3. Contexto e hipóteses de valor

- Hipóteses de valor (C4 — cada uma com refutação observável):

| ID | Hipótese | Refutação observável | Fonte |
|---|---|---|---|
| H1 | Migrar as 2 bordas remove a dependência do frontend internal dessas Edge Functions | O path `/functions/v1/verify-operator` ou `/functions/v1/mfa-recovery-codes` ainda é chamado nos caminhos migrados | PICCO 2026-12-15; `verify-operator.service.ts:11`; `mfa-recovery-codes.service.ts:13` |
| H2 | O gate fail-closed legado é reproduzível no modelo do control-plane | Não-super_admin, first-access, MFA pendente ou operador inativo recebe acesso; ou super_admin válido é negado | `verify-operator/core.ts:6-15,190-215`; `mfa-recovery-codes/core.ts:264-274` |
| H3 | O contrato v1 expressa verify e recovery sem transportar dono nem segredo além do permitido | Schema aceita dono no payload, ou plaintext/hash aparece em status, erro ou log | `mfa-recovery-codes/core.ts:24,191,209`; PICCO 2026-12-15 |
| H4 | Generate/status/regenerate preservam efeito e whitelist legados | Contagem, códigos usados, revogação no regenerate ou retorno divergem da RPC legada | `mfa-recovery-codes/core.ts:7-9,285-298`; `mfa-recovery-codes.service.ts:31-33` |
| H5 | O consumo continua one-shot e vinculado à sessão conforme D-03 | Código reusado consome 2 vezes, ou consome sem sessão válida, ou promove sessão errada | `mfa-recovery-supabase.ts:70-78,98-109`; `core.ts:237` |
| H6 | Páginas, dialog e challenge continuam sem reescrita fora da borda de dados | Página exige mudança além dos services, ou estado de tela desaparece | `internal-mfa-page.tsx:149,368-377`; `internal-home-page.tsx:78,86,221` |
| H7 | O escopo fica fechado: admin-invite-user, senha do app cliente, `supabase/`, `lib/supabase` e produção intocados | Aparece diff nesses itens sem novo PICCO | §7; PICCO 2026-12-15 |
| H8 | Nenhuma afirmação de isolamento em produção é feita | PRD, ADR ou handoff afirma isolamento em produção antes de E2 | PICCO 2026-12-15; §5/PRE-10 |

> ❓ Validação: toda hipótese de valor tem refutação observável? (sim — H1..H8; fontes com `arquivo:linha` e data)

## 4. Evidência e oportunidade-alvo

Oportunidade-alvo: "quero, com a minha sessão de operador do painel interno, entrar pelo gate verificado, gerar, listar e regenerar meus códigos de recuperação uma única vez e consumir um código para recuperar o acesso, sem depender de Edge Functions do Supabase".

| Oportunidade | Fonte | Data | Sinal observado |
|---|---|---|---|
| Verify decide acesso na ordem canônica | `supabase/functions/verify-operator/core.ts:6-15,190-215` | 2026-12-15 | 401 sem JWT; first-access; mfa-required; operator-inactive; 200 aal2 |
| Verify lê profiles e internal_operators via service_role | `supabase/functions/verify-operator/core.ts:35-37` | 2026-12-15 | portas getProfile e operador active na borda |
| Recovery expõe 3 rotas com gate R2 | `supabase/functions/mfa-recovery-codes/core.ts:7-9,264-274,285-298` | 2026-12-15 | generate/status/regenerate; confirmação antes da RPC |
| Plaintext só no 200 de exibição única | `supabase/functions/mfa-recovery-codes/core.ts:24,191,209` | 2026-12-15 | whitelist de status e de códigos; nenhum log |
| Consumo fora da Edge, via RPC do browser | `supabase/functions/mfa-recovery-codes/core.ts:237`; `frontend/src/internal/data/mfa-recovery-supabase.ts:70-78` | 2026-12-15 | `mfa_recovery_consume` com token aal1 e session_id |
| Clientes chamam as 2 Edge Functions | `frontend/src/internal/data/verify-operator.service.ts:11,61-65`; `frontend/src/internal/data/mfa-recovery-codes.service.ts:13,108-112` | 2026-12-15 | paths `/functions/v1/...` com apikey + Bearer |
| Consumidores nas páginas | `internal-mfa-page.tsx:149,368-377`; `internal-home-page.tsx:78,86,221` | 2026-12-15 | generate na MFA; status/regenerate na home; challenge consome |
| Sessão do operador já migrada (fatia 1) | `backend/apps/control-plane/src/operator-auth/adapters/http/operator-auth.controller.ts:153-159` | 2026-12-15 | GET session com AuthGuard e AllowMfaPending |
| Padrão modular das fatias 1-3 | `backend/apps/control-plane/src/admin-reads/admin-reads.module.ts:12-26`; `backend/apps/control-plane/src/admin-writes/` | 2026-12-15 | domain/application/adapters/public |
| Arquitetura ratificada | `brain: arquitetura/projetos/atlas-financeiro/control-plane-arquitetura-java-ready` | 2026-12-06 | modular monolith, domain puro, v1 como ACL, reserva B |
| Escopo da fatia 4 confirmado | `brain: regras/projetos/atlas-financeiro/control-plane-edge-auth-ciclo` | 2026-12-15 | fatia 4 = verify + recovery; fora admin-invite-user, senha do app, remoção de supabase/, produção |

> ❓ Validação: toda oportunidade cita fonte com data; ausência vira pergunta aberta? (sim — §4; destino do consume e do hook registrados como decisões abertas D-03, não como suposição)

## 5. Métricas, ledger de premissas e como medir

| Métrica ID | Métrica | Baseline | Fonte | Janela | Meta | Dono | Como medir |
|---|---|---|---|---|---|---|---|
| M1 | Endpoints v1 de verify e recovery no control-plane | 0 endpoints dessas bordas no Nest; sessão da fatia 1 em `operator-auth.controller.ts:153-159` | PICCO 2026-12-15 | até o PR do cutover | verify + generate/status/regenerate registrados, tipados e testados (consume conforme D-03) | backend-engineer | leitura do módulo registrado + chamadas autenticadas pela tela |
| M2 | Chamadas às 2 Edge Functions no frontend internal | paths em `verify-operator.service.ts:11` e `mfa-recovery-codes.service.ts:13` | arquivos acima | até o PR do cutover | 0 nos caminhos migrados; consumo só permanece Supabase se D-03 assim decidir | frontend-engineer | grep dos paths no frontend internal + aba Network no smoke |
| M3 | Forma do contrato v1 | Nenhum schema dessas bordas em shared-contracts | `backend/libs/shared-contracts/src/v1/index.ts`; PICCO 2026-12-15 | testes da fatia | request/response strictObject sob envelope v1; campo de dono rejeitado com 400 nomeando o campo | engineer | teste com campo extra e leitura dos schemas novos |
| M4 | Paridade do gate de verify | Ordem canônica legada com 7 desfechos | `verify-operator/core.ts:6-15,190-215` | testes da fatia + smoke | Mesmo desfecho observável por caso (401, first-access, genérico, mfa-required, operator-inactive, 200); erro/timeout = negado, 0 escrita | backend-engineer + qa-engineer | teste com PG real por caso + smoke com 2 operadores |
| M5 | Paridade de generate/status/regenerate | RPCs `mfa_recovery_*` via service_role (`core.ts:46-48,296-298`) | `mfa-recovery-codes/core.ts:7-9,191,209,285-298` | testes da fatia + smoke | Mesmo efeito e whitelist: 10 códigos no 200, status só total/remaining/low/códigos id+used_at, regenerate revoga anteriores após confirmação | backend-engineer + qa-engineer | teste contra PG real (generate/status/regenerate) com 2 donos |
| M6 | Consumo do código conforme D-03 | RPC `mfa_recovery_consume` do browser com token aal1 | `mfa-recovery-supabase.ts:70-78,98-109` | testes da fatia + smoke | Código one-shot consumido 1 vez e nunca reusado; sem sessão válida = negado com 0 escrita; promoção conforme D-03 | backend-engineer + qa-engineer | teste com PG real consumindo o mesmo código 2 vezes e sem sessão |
| M7 | Segredo fora de log/erro e plaintext só no 200 | Regra legada de whitelist e sem log | `mfa-recovery-codes/core.ts:24,191,209` | testes da fatia + smoke | 0 ocorrência de plaintext/hash/segredo em log, erro ou resposta fora do 200 de generate/regenerate | backend-engineer | forçar erro em cada rota e ler resposta e log |
| M8 | Smoke do ciclo completo | Não executado neste PRD | PICCO 2026-12-15 | fechamento da fatia | Operador entra (verify), gera/lista/regenera uma vez, consome um código, 2º operador negado; 0 401 em página limpa, console limpo, 375/1280 | qa-engineer | browser real em staging local; checklist de §12 integralmente marcado |
| M9 | Gates de código | Não executados neste PRD | PICCO 2026-12-15 | antes de PR/fechamento | backend test:run/gate/typecheck/build 0; raiz test:run/typecheck/check:internal 0 | orquestrador | execução pelos agentes responsáveis + comentário por gate em `AF-11` |
| M10 | Fronteira de domínio | Nenhum módulo dessas bordas existe | `backend/apps/control-plane/src/` | testes da fatia | domain sem import de Nest, Drizzle ou SQL; public/ como única superfície; teste de fronteira verde | backend-engineer | grep de imports proibidos no domain novo + teste dedicado |

Ledger de premissas (C2) — cada premissa fica aberta, validada ou refutada; nenhuma é tratada como fato:

| ID | Premissa | Categoria | Teste | Critério de parada | Responsável | Status |
|---|---|---|---|---|---|---|
| PRE-01 | A reserva B das fatias 1-3 (adapter TS, SQL parametrizado com casts, `p_actor` igual a `Principal.sub`, trilha só no adapter) cobre as 2 bordas sem função SQL nova | técnica | spike/teste de adapter na fatia | borda exigir função nova ou claim forjada para ter paridade | engineer | aberta |
| PRE-02 | Verify cabe como endpoint novo ou absorvido no `/auth/session` da fatia 1 sem perder nenhum desfecho da ordem canônica | técnica/negócio | matriz de casos de M4 contra os dois desenhos | algum desfecho (first-access, mfa-required, operator-inactive) não reproduzível | engineer + humano | aberta |
| PRE-03 | O consumo por endpoint Nest com token do control-plane OU a manutenção da RPC Supabase nesta fatia são ambos compatíveis com o smoke, cabendo a D-03 escolher | técnica/segurança | teste de consumo dos dois desenhos com PG real | consumo sem sessão válida, reuso, ou promoção divergente | engineer + humano | aberta |
| PRE-04 | Os gates legados (profiles `must_change_password`/role, `internal_operators` active, aal2) têm equivalente no modelo control_plane sem claim forjada | técnica/segurança | teste com 2 donos por gate (M4/M5) | não-super_admin ou first-access executa; super_admin válido negado | engineer + qa-engineer | aberta |
| PRE-05 | Geração, hash, armazenamento e revogação no regenerate preservam o ciclo de vida legado sem expor segredo | técnica/segurança | testes generate/status/regenerate/consume (M5-M7) | plaintext fora do 200, hash em resposta/log, ou código revogado que ainda consome | engineer | aberta |
| PRE-06 | O frontend preserva services, páginas, dialog e challenge, trocando só a origem das chamadas | técnica | comparar exports antes/depois e rodar check:internal | service ou estado de tela perdido, ou página reescrita além da borda | frontend-engineer | aberta |
| PRE-07 | A paridade pode ser medida com 2 donos e dados de staging local descartáveis | ética/técnica | criar operador A super_admin, operador B sem papel e códigos descartáveis | dado real usado, ou paridade afirmada sem fixture | qa-engineer | aberta |
| PRE-08 | O golden continua bloqueado sem baseline e o smoke cobre o ciclo sem número inventado | negócio | executar o roteiro de D-06 | golden reivindicado, ou 0 401 afirmado sem execução | qa-engineer + humano | aberta |
| PRE-09 | O escopo permanece fechado: admin-invite-user, senha do app cliente, `supabase/`, `lib/supabase` e migrations legadas intocados | negócio | git diff e checagem de §7 antes de cada PR | item de §7 em diff sem novo PICCO | orquestrador | aberta |
| PRE-10 | Nenhuma afirmação de isolamento em produção é feita; E2 segue staging local aberto | ética | revisar linguagem do PRD, ADR e handoff | afirmação de isolamento em produção antes de E2 | orquestrador | aberta |

> ❓ Validação: premissas críticas têm categoria, teste e critério de parada? (sim — PRE-01..PRE-10)

## 6. Escopo

Entra: módulo(s) de auth de borda no control-plane Nest com domínio puro, casos de uso, adapters e `public/`; endpoints v1 strictObject para verify e para generate/status/regenerate (consume conforme D-03); autorização pela sessão do operador e erros nomeados sem PII; gate fail-closed equivalente; client HTTP no frontend internal preservando services, gate, páginas, dialog e challenge; testes de backend com PG real e 2 donos; smoke no browser. Edge Functions legadas, `admin-invite-user`, recuperação de senha do app cliente, `lib/supabase` e produção permanecem fora.

| ID | História | Critério observável | Prioridade | Motivo | Origem | Risco |
|---|---|---|---|---|---|---|
| RF-01 | Operador precisa ter o acesso ao painel decidido pelo verify no control-plane | endpoint v1 de verify (novo ou absorvido no `/auth/session`, D-02) reproduzindo os 7 desfechos de `verify-operator/core.ts:6-15,190-215`; consumidor é o gate via `verify-operator.service.ts` | alta — decisão humana 2026-12-15; dado: `core.ts:190-215` | sem verify migrado o gate continua preso à Edge | PICCO; `brain: control-plane-edge-auth-ciclo` | desfecho perdido vira tela errada ou acesso indevido |
| RF-02 | Operador precisa gerar seus códigos de recuperação uma vez | endpoint v1 de generate: 200 só com os 10 códigos em plaintext de exibição única e set_id, whitelist de `core.ts:209`; consumidor `internal-mfa-page.tsx:149` via HTTP | alta — decisão humana 2026-12-15; dado: `core.ts:7,296` | enrollment de MFA depende da geração | PICCO; `mfa-recovery-codes.service.ts:133` | plaintext fora do 200; geração dupla |
| RF-03 | Operador precisa ver quantos códigos restam e quais já foram usados | endpoint v1 de status: só total, remaining, low e códigos com id + used_at (`core.ts:191`); consumidor `internal-home-page.tsx:78` via HTTP | alta — dado: `core.ts:8,297` | indicador de restantes e marca de usado dependem do status | PICCO; `mfa-recovery-codes.service.ts:134` | hash ou plaintext no status |
| RF-04 | Operador precisa regenerar revogando os códigos atuais | endpoint v1 de regenerate com confirmação `REVOGAR_CODIGOS_ATUAIS` validada antes de qualquer escrita (`core.ts:27,285`); revogados não consomem (M5/M6); consumidor `internal-home-page.tsx:86` via HTTP | alta — dado: `core.ts:9,298` | regenerar sem revogar deixa código velho vivo | PICCO; `mfa-recovery-codes.service.ts:135-136` | revogação parcial; escrita sem confirmação |
| RF-05 | Operador precisa consumir um código de recuperação para recuperar o acesso | consumo conforme D-03: endpoint Nest com token do control-plane OU RPC Supabase mantida nesta fatia; one-shot, sem sessão válida = negado com 0 escrita, reuso negado; consumidor `internal-mfa-page.tsx:369` via challenge | alta — decisão humana 2026-12-15; dado: `mfa-recovery-supabase.ts:70-78,98-109` | sem consumo migrado ou mantido o ciclo fecha pela metade | PICCO; `core.ts:237` | reuso de código; promoção de sessão errada |
| RF-06 | Time precisa do frontend internal fiado ao client HTTP v1 nas 2 bordas | services mantêm assinatura; verify e recovery roteiam para o client HTTP com envelope v1; 0 chamada às 2 Edge Functions nos caminhos migrados; páginas, dialog e challenge sem reescrita fora da borda | alta — regra do brain; dado: `verify-operator.service.ts:11`; `mfa-recovery-codes.service.ts:13` | backend pronto sem cutover não conta como entregue | `brain: backend-exige-frontend-integrado`; PICCO 2026-12-15 | fiação bloqueada por D-02/D-03 |
| NFR-01 | Time precisa de contrato v1 aditivo e estrito | Todo request/response é strictObject com version v1; nenhum schema existente é editado; campo de dono recebe 400 nomeando-o | alta — padrão do repo | congela a borda TS-Java | fatias 1-3; D-02 | schema frouxo |
| NFR-02 | Time precisa do domínio independente de framework | teste de fronteira: domain sem imports de Nest, Drizzle, driver PG ou SQL; módulo expõe só public/ | alta — restrição do PICCO | permite substituição futura por Java | PICCO; `admin-reads.module.ts:12-26` | vazamento de framework |
| NFR-03 | Operador e códigos precisam de gate fail-closed e segredo protegido | sem sessão válida = negado com 0 escrita; ator por `Principal.sub`; segredo/código nunca em log/erro; plaintext só no 200 de generate/regenerate | alta — restrição do PICCO e de segurança | vazamento ou fail-open é incidente | PICCO; `core.ts:24,264-274` | plaintext em log; 200 indevido |
| NFR-04 | Time precisa de TDD, gates, review, QA e merge humano com comentário por gate | backend test:run/gate/typecheck/build 0; raiz test:run/typecheck/check:internal 0; TDD com PG real; review APPROVED; QA READY_FOR_P5; merge humano | alta — regra do harness | gate pulado não é gate | PICCO; `brain: jira-transicao-por-agente` | resultado reivindicado sem execução |
| NFR-05 | Time precisa de limite de afirmação de isolamento | nenhuma afirmação de isolamento em produção; E2 é staging local com contas descartáveis e limpeza; golden BLOQUEADO | alta — restrição do PICCO | prova local não é produção | PICCO 2026-12-15 | linguagem de isolamento antecipada |

Decisões de produto que não viram requisito: endpoint novo de verify vs absorção no `/auth/session` (D-02), destino do consumo e do hook de aal (D-03), paridade detalhada dos gates no modelo control_plane (D-04), segredos/hash/trilha (D-05), paridade/smoke/golden (D-06), release (D-07) e aprovação formal (D-08, §16). Nenhum número de performance, baseline de produção ou data de release foi inventado.

> ❓ Validação: o escopo é fechado o bastante para caber em um ADR? (sim — RF-01..RF-06 e NFR-01..NFR-05; BDD em §10, verificação em §9)

## 7. O que NÃO entra

- `admin-invite-user`: fora desta fatia (PICCO 2026-12-15); continua na sua borda própria — nenhuma ponte nova é criada aqui.
- Recuperação de senha do app cliente: fora por inteiro; nenhum mecanismo novo é inventado.
- Remoção de `frontend/src/lib/supabase.ts`, de `@supabase/supabase-js`, de `supabase/` ou das Edge functions antes de 0 referências: substituição primeiro, limpeza em ciclo posterior.
- Dupla escrita legado+novo sobre o mesmo dado sem reconciliação provada: cada borda tem um único produtor por vez; cutover é troca, não soma.
- `supabase/migrations` legadas e `backend/migrations` anteriores: lidas como fontes congeladas, nunca editadas; claims nunca são forjadas para `auth.uid()`.
- RPCs e tabelas fora das 2 bordas nomeadas (leituras e escritas das fatias 2-3, convite novo): nenhuma migração aqui.
- Tenant (módulo do produto), billing/PSP/asaas e webhooks: nenhuma migração aqui; os códigos são do operador, nunca de tenant.
- Redesenho das páginas, do dialog e do challenge de MFA: nenhuma superfície visual nova autorizada; muda só a origem das chamadas.
- Payload com `user_id`, `sub` ou dono do código como campo do cliente, e qualquer código de recuperação em log, erro ou resposta fora do 200 de exibição única: o ator é `Principal.sub` explícito.
- Afirmação de isolamento em produção, RLS nova, grant de produção ou config de produção: E2 é staging local.
- Escrita de RESEARCH.md, ADR-INDEX, ADR, SPEC, TASKS, código, branch, commit ou PR neste artefato; nenhum teste, smoke ou gate é reivindicado como executado por este PRD.

> ❓ Validação: o que não entra está declarado, não inferido? (sim — itens nomeados com `arquivo:linha` ou origem afirmada no PICCO de 2026-12-15)

## 8. Riscos e desvios

ADRs relacionados: nenhum. ADR-INDEX é criado somente após aprovação em §16.

- R-01 — Gate divergente: o legado decide por JWT Supabase + `profiles` + `internal_operators` (`verify-operator/core.ts:35-37,190-215`); o control-plane decide pela própria sessão. Ordem ou desfecho perdido abre acesso ou trava operador válido. Mitigação: D-02/D-04, M4, PRE-02/PRE-04.
- R-02 — Absorção no `/auth/session`: a sessão da fatia 1 usa AllowMfaPending (`operator-auth.controller.ts:153-159`); misturar verify (que exige aal2) com sessão pending pode vazar acesso ao painel. Mitigação: D-02, M4.
- R-03 — Consumo e hook: hoje o consumo promove aal2 via hook custom_access_token (`mfa-recovery-supabase.ts:98-102`); migrar o consumo sem destino claro para o hook quebra a recuperação ou mantém dependência escondida. Mitigação: D-03, M6, PRE-03.
- R-04 — Segredo em trânsito reverso: plaintext/hash em log, erro ou status é vazamento irreversível; whitelist errada no adapter é o caminho provável. Mitigação: D-05, M7, NFR-03.
- R-05 — Regenerate sem revogação completa: código antigo que ainda consome anula a garantia da confirmação `REVOGAR_CODIGOS_ATUAIS` (`core.ts:27`). Mitigação: M5/M6, RF-04/RF-05.
- R-06 — Reuso e corrida no consumo: dois consumos concorrentes do mesmo código precisam de exatamente um sucesso. Mitigação: M6, PRE-03/PRE-05.
- R-07 — Sessão Supabase residual: `mfa-recovery-supabase.ts:25-34` obtém token Supabase para generate/status; se o consumo migrar, esse resíduo precisa de destino declarado, não de remoção silenciosa. Mitigação: D-03/D-05.
- R-08 — Trilha: o legado grava auditoria de consumo sem código em claro (brain edge-01); perder essa trilha na troca é regressão silenciosa. Mitigação: D-05, M6.
- R-09 — Papel do app e grants: ler `profiles`/`internal_operators` e gravar códigos exige privilégio que o modelo de produção ainda não declara. Mitigação: D-04/D-05, PRE-01/PRE-04.
- R-10 — Golden BLOQUEADO sem baseline; smoke sem fixture pode virar falso positivo. Mitigação: D-06, PRE-07/PRE-08.
- R-11 — Escopo pode escorrer para admin-invite-user, senha do app ou remoção de `supabase/`. Mitigação: §7, PRE-09, novo PICCO para qualquer inclusão.

| ID | O que desvia do PRD | Motivo | Aprovação | Guarda |
|---|---|---|---|---|
| DV-01 | Fonte do verify e do recovery passa de Edge Functions para endpoints Nest | decisão humana 2026-12-15; `brain: control-plane-edge-auth-ciclo` | pendente — humano em §14/§16 | contrato v1 validado + smoke de §12 |
| DV-02 | Autorização das bordas passa do JWT Supabase para a sessão do control-plane | `auth.uid()`/aal do Supabase não existem no token do control-plane | pendente — engineer via RESEARCH + humano em §16 | M4/M5, teste com 2 donos e negação nomeada |
| DV-03 | Consumo pode sair do browser-RPC para endpoint Nest, ou ficar no Supabase nesta fatia | `/consume` não existe na Edge e o hook de aal é Supabase | pendente — engineer + humano em §16 | D-03, M6 |
| DV-04 | Leitura de profiles/internal_operators e escrita de códigos podem viver em adapter TS (reserva B) em vez de RPCs copiadas | reserva herdada e provada nas fatias 1-3; bordas de auth não foram provadas | pendente — engineer + humano em §16 | D-05, M5/M7 |

> ❓ Validação: desvios têm aprovação registrada e guarda? (parcial — aprovação pendente por desenho; nenhum ADR aberto)

## 9. Requisitos e verificação [obrigatória]

Nenhuma pergunta aberta.

E1 foi afirmada no PICCO de 2026-12-15 e E2 é inferida das páginas internas (§1, §4); `open_questions` do PICCO em §15 está vazio. Decisões humanas pendentes ficam em §14, não são perguntas de re-encoding. Divergência técnica, se houver, vem no parecer anexo do engineer — não é aprovação deste PRD. Nenhum comando abaixo foi executado por este PRD e nenhuma saída é reivindicada como obtida.

- RF-01 — `grep -rn "verify-operator" frontend/src/internal backend/apps/control-plane`; verificar os 7 desfechos de `verify-operator/core.ts:6-15,190-215` e 0 chamada à Edge no caminho migrado.
- RF-02/RF-03/RF-04 — `grep -rn "mfa-recovery-codes" frontend/src/internal backend/apps/control-plane`; verificar generate/status/regenerate, whitelist e confirmação contra `mfa-recovery-codes/core.ts:191,209,285-298`.
- RF-05 — `grep -rn "mfa_recovery_consume" frontend/src/internal backend/apps/control-plane`; verificar conforme D-03: one-shot, sem sessão válida negado com 0 escrita, reuso negado.
- RF-06/PRE-06 — `grep -rn "functions/v1" frontend/src/internal/`; verificar 0 chamada às 2 Edge Functions nos caminhos migrados e services/páginas/dialog/challenge preservados.
- NFR-01 — verificar os acréscimos strictObject sob envelope v1 e o 400 nomeando campo de dono.
- NFR-02 — `grep -rn "@nestjs\|drizzle\|from 'pg'"` no domain novo; verificar ausência e presença do teste de fronteira.
- NFR-03/NFR-05 — revisar respostas e logs por segredo/hash; `git diff` em config de produção, RLS e grants; verificar 0 escrita em erro e 0 afirmação de isolamento em produção.
- NFR-04/M8/M9 — backend test:run, test:gate, typecheck, build; raiz test:run, typecheck, check:internal; smoke do ciclo completo em staging local com efeito visível, 0 401, console limpo e 375/1280; verificar exits 0 somente após execução pelos agentes responsáveis e comentário por gate em `AF-11`.

> ❓ Validação: todo RF tem critério observável e origem com prioridade? (sim — §6; nenhum resultado de teste reivindicado)

## 10. Histórias BDD

Histórias BDD — critério de aceite testável:

- RF-01 — **Dado** sessão válida do control-plane, **Quando** o gate chama o verify, **Então** os desfechos conferem com a ordem canônica legada (401 sem sessão, first-access, genérico, mfa-required, operator-inactive, 200 aal2) e nenhuma Edge Function é chamada.
- RF-01 — **Dado** erro ou timeout na leitura de profiles/internal_operators, **Quando** o verify decide, **Então** o acesso é negado (fail-closed) com 0 escrita e nenhum dado de outro dono é exposto.
- RF-02 — **Dado** operador super_admin com MFA no enrollment, **Quando** gera os códigos, **Então** o 200 traz os 10 códigos em exibição única e nada disso reaparece em status, log ou erro.
- RF-03 — **Dado** códigos gerados e um já usado, **Quando** o operador abre a home, **Então** o status mostra total, restantes, low e a marca de usado, sem hash nem plaintext.
- RF-04 — **Dado** regeneração sem a confirmação exigida, **Quando** é chamada, **Então** é negada com 0 escrita; **Dado** a confirmação válida, **Quando** regenera, **Então** os códigos antigos são revogados e só os novos consomem.
- RF-05 — **Dado** código válido e nunca usado, **Quando** é consumido conforme D-03, **Então** consome exatamente 1 vez e a segunda tentativa é negada; sem sessão válida, é negado com 0 escrita.
- RF-06 — **Dado** as páginas, o dialog e o challenge consumindo os services, **Quando** o cutover é aplicado, **Então** as chamadas roteiam para o client HTTP v1, a assinatura é preservada e 0 chamada às 2 Edge Functions aparece nos caminhos migrados.
- NFR-01 — **Dado** um payload com campo de dono, **Quando** o contrato valida, **Então** recebe 400 nomeando o campo e nada é executado.
- NFR-02 — **Dado** o módulo novo, **Quando** a fronteira é testada, **Então** o domain não importa Nest, Drizzle ou SQL e o public/ é a única superfície exportada.
- NFR-03 — **Dado** erro de gate, validação ou negócio em qualquer rota, **Quando** a resposta é renderizada ou logada, **Então** só há rótulo nomeado, sem segredo, hash, PII ou sub, e o banco fica sem escrita parcial.
- NFR-04 — **Dado** review APPROVED e QA READY_FOR_P5, **Quando** o merge humano ocorrer, **Então** `AF-11` recebe comentário por gate e não pula transição.
- NFR-05 — **Dado** o smoke e o handoff, **Quando** o resultado é descrito, **Então** nenhuma afirmação de isolamento em produção é feita, E2 é citado como staging local aberto e golden continua BLOQUEADO.
- Aprovado por: pendente — **Dado** o §16 ainda pending em 2026-12-15, **Quando** o owner aprovar, **Então** o registro canônico será o de §16
- Data: pendente — **Dado** este registro, **Quando** a aprovação for lavrada, **Então** ela será datada em §16
- Reservas: ver §16 — **Dado** o §16 ainda pending, **Quando** RESEARCH, ADR ou código forem propostos, **Então** dependerão dos próximos HITL

> ❓ Validação: as stories usam Dado/Quando/Então com aceite testável? (sim — RF-01..RF-06 e NFR-01..NFR-05, inclusive campos de aprovação)

## 11. UX/design

Sem tela nova: gate do operador, página MFA (`internal-mfa-page.tsx`), home (`internal-home-page.tsx`), dialog de códigos e challenge (`mfa-recovery-challenge.tsx`) permanecem; muda só a origem das chamadas. Nenhum layout, componente ou fluxo de navegação é autorizado a mudar.

Estados preservados: vereditos do gate (checking, operator, first-access, mfa-required, unauthenticated, denied, error), enrollment com geração e exibição única (`internal-mfa-page.tsx:149`), copiar/baixar a lista no dialog, indicador de restantes e banner de poucos códigos na home (`internal-home-page.tsx:78`), confirmação de revogação no regenerate (`:86`) e o desafio de consumo com erro nomeado (`mfa-recovery-challenge.tsx:15`). A exibição única dos códigos continua sendo o único momento do plaintext, como no legado.

A11y: manter foco visível, alvos `min-h-11`, `role="alert"`/`aria-live` existentes e 375px/1280px no smoke. i18n: manter as chaves `internalAdmin.*` atuais; nenhuma string literal nova, nenhum hex novo e nenhum desvio de `DESIGN.md`. O smoke de 375/1280 pertence a RF-06/M8 e não foi executado por este PRD.

> ❓ Validação: a UX muda sem criar tela e sem perder estados? (sim — inventário acima com `arquivo:linha`)

## 12. Dependências, Jira e gates de fechamento

Dependências: fatias 1-3 entregues (sessão do operador em `operator-auth.controller.ts:153-159`, módulos `admin-reads`/`admin-writes` como padrão, contrato v1 aditivo além do existente); padrão de dono e envelope do control-plane; guards super_admin+MFA por sessão; client HTTP interno; services `verify-operator.service.ts` e `mfa-recovery-codes.service.ts`; fontes legadas de §1; destino do consumo e do hook decidido em D-03.

- Jira: `AF-11` (História, Backlog), criada em 2026-12-15 com descrição apontando este PRD e 1 comentário do product-manager registrando o gate do PRD. Projeto `AF` em `harness.config.json`; `brain: jira-transicao-por-agente`: cada agente comenta e move a issue ao agir, sem pular gate.
- Checklist obrigatório — `brain: checklist-fechamento-fatia-migracao`, todos marcados antes de PR ou "concluída":
  - [ ] endpoints de verify e recovery-codes (generate/status/regenerate; consume conforme D-03) no Nest implementados e testados;
  - [ ] client HTTP no frontend usando contrato v1 e a sessão do operador nas 2 bordas;
  - [ ] páginas reais consomem o client HTTP, não as Edge Functions legadas, nos caminhos migrados;
  - [ ] testes frontend dos services, gate, páginas, dialog e challenge verdes;
  - [ ] smoke no BROWSER com efeito visível: operador entra (verify), gera/lista/regenera uma vez, consome um código, 2º operador negado; 0 401 em página limpa; console limpo; 375/1280;
  - [ ] testes do QA reexecutados após a integração frontend, com PG real, 2 donos e trilha onde o legado grava.
- Regra anti-recorrência: `brain: backend-exige-frontend-integrado` — frontend não fiado significa "backend pronto", não "migração concluída".
- Critério de aceite de código (NFR-04): backend test:run/gate/typecheck/build 0; raiz test:run/typecheck/check:internal 0; nenhum desses comandos foi executado por este PRD.
- Golden BLOQUEADO sem baseline; E2 é staging local isolado com contas descartáveis e limpeza; 0 afirmação de isolamento em produção.
- RESEARCH.md e parecer técnico do engineer são insumos posteriores; nenhum ADR-INDEX, ADR, SPEC ou TASKS é criado por este PRD.
- E1 mede o mecanismo local; E2 é pré-condição de linguagem para qualquer afirmação de isolamento em produção.

> ❓ Validação: dependências e gates nomeados com dono? (sim — acima)

## 13. Segurança

- Dono explícito: `Principal.sub` via guard da sessão do operador já migrada; nenhum campo de dono no payload; `strictObject` rejeita campo extra nomeando-o. Falha fechada, 0 escrita em erro, sem sessão válida = negado.
- Gates legados: verify lê `profiles(must_change_password, role)` e `internal_operators(active)` e exige aal2 do JWT (`verify-operator/core.ts:35-37,190-215`); recovery repete o gate R2 antes de qualquer RPC (`mfa-recovery-codes/core.ts:264-274`). A equivalência no modelo control_plane é decisão de D-04 e não é afirmada como resolvida aqui.
- Segredos: plaintext só no 200 de generate/regenerate, exibição única (`core.ts:24`); hash nunca atravessa a borda (`core.ts:191,209`; brain edge-01). Nenhuma resposta, log ou erro carrega código, hash, segredo TOTP, e-mail, `sub` ou token.
- Ciclo de vida: regenerate exige confirmação antes de escrever (`core.ts:27,285`) e revoga os anteriores; consumo é one-shot vinculado à sessão conforme D-03, com destino do hook custom_access_token/aal decidido ali — nunca claim forjada para `auth.uid()`.
- Trilha onde o legado grava: auditoria de consumo sem código em claro (brain edge-01); preservar a trilha com o novo ator é requisito (M6); mudá-la é decisão humana em D-05, nunca perda silenciosa.
- Sessão no cliente: o client HTTP injeta o Bearer da sessão do control-plane; nenhum `apikey` nem `Authorization` montado à mão nas páginas nos caminhos migrados.
- **0 afirmação de isolamento em produção**: E2 é staging local isolado com contas de teste descartáveis, limpeza ao final, sem dados de usuários reais e sem segredo no chat. Prova local E1 não é afirmação de produção.
- Sem log de código, hash, token ou `sub` em arquivo de spec; nenhuma credencial de smoke registrada aqui.

> ❓ Validação: segurança trata dono, autorização, trilha, erro nomeado e limite de afirmação? (sim — acima; E2 permanece como pré-condição)

## 14. Decisões humanas pendentes

| ID | Decisão | Dono | Prazo | Impacto se não decidida | Status |
|---|---|---|---|---|---|
| D-01 | Escopo e aceite da fatia 4: verify-operator + mfa-recovery-codes para endpoints v1 no Nest, frontend internal fiado, 0 dependência dessas bordas do Supabase; fora admin-invite-user, recuperação de senha do app cliente, remoção de `supabase/` e produção | humano | decidida 2026-12-15 | — | decidida |
| D-02 | Verify absorvido no `/auth/session` já fiado (sem endpoint novo; `verify-operator.service.ts` sem consumidor em produção); recovery-codes sob `auth/mfa/recovery-codes/*` com envelope v1 | humano + engineer | decidida 2026-12-15 | — | decidida |
| D-03 | Consume no Nest com token aal1 (`@AllowMfaPending`) + `markMfaVerified` e rotate; hook `custom_access_token` extinto no caminho novo; RPC Supabase e proxy descartados | humano + engineer | decidida 2026-12-15 | — | decidida |
| D-04 | Paridade de gates por equivalência declarada (papel `super_admin` + active + MFA por sessão); `first-access` **extinto** (sem coluna/fluxo no control_plane) | humano + engineer | decidida 2026-12-15 | — | decidida |
| D-05 | Códigos em tabelas novas `control_plane` (espelho `0082` sem `aal_grants`); sha256/XOR/lockout/audit preservados; reserva B transacional | humano + engineer | decidida 2026-12-15 | — | decidida |
| D-06 | Paridade de efeitos, roteiro de smoke do ciclo completo e golden | humano + qa-engineer | antes do fechamento | smoke sem roteiro e sem prova | aberta — golden BLOQUEADO |
| D-07 | Release alvo e janela de execução | humano | antes do fechamento | métricas sem janela operacional | aberta |
| D-08 | Aprovação formal de §16 e autorização para abrir ADR | humano | decidida 2026-12-15 | — | decidida |

> ❓ Validação: campo sem resposta tem dono e não foi preenchido por inferência? (sim — D-02..D-08)

## 15. PICCO (Rota B) e gates G1..G7

E1 afirmada no PICCO de 2026-12-15 e registrada em §1; E2 inferida das páginas internas e registrada em §1/§4. Contexto, restrições, aceite e intenção de migração também vêm do PICCO. `open_questions` vazio. Decisões em §14 são HITL de produto, não perguntas de re-encoding.

<role>
Migrar uma fatia mantendo o contrato v1 estável e o domínio independente de framework, para permitir substituição futura por Java.
</role>

<task>
Migrar as Edge Functions verify-operator e mfa-recovery-codes para endpoints v1 no control-plane Nest, com o frontend internal fiado e 0 dependência dessas bordas do Supabase.
</task>

<context>
Escopo afirmado: fatia 4 = verify-operator + mfa-recovery-codes para endpoints v1 no control-plane Nest; frontend fiado. Fora: admin-invite-user, recuperação de senha do app cliente, remoção de supabase/, produção. Fatos do probe: verify-operator (supabase/functions/verify-operator/index.ts, core.ts:216) decide is_operator/aal2 via profiles+internal_operators com service_role; mfa-recovery-codes (index.ts, core.ts:313) expõe POST /generate, GET /status, POST /regenerate via RPCs mfa_recovery_* com gate fail-closed R2; consumo mfa_recovery_consume chamado pelo browser com token aal1 (frontend/src/internal/data/mfa-recovery-supabase.ts). Consumidores: verify-operator.service.ts, mfa-recovery-codes.service.ts, internal-mfa-page.tsx, internal-home-page.tsx, dialog/challenge. Arquitetura ratificada (fatias 1-3): adapter TS reserva B, domain puro, public/, contrato v1 ACL, guards super_admin+MFA por sessão. Aceite herdado: contrato v1 + frontend fiado + smoke + suíte verde.
</context>

<constraints>
Sempre: gate fail-closed equivalente (sem sessão válida = negado, 0 escrita); contrato v1 strictObject aditivo; segredo/código de recuperação nunca em log/erro; plaintext só no 200 de generate/regenerate (exibição única); p_actor=Principal.sub; TDD/gates/review/QA/merge humano/comentário por gate. Sempre: TDD com PG real (generate/status/regenerate/consume, 2 donos), trilha quando o legado grava. Nunca: claims forjadas para auth.uid(); tocar migrations legadas; migrar admin-invite-user nesta fatia; remover lib/supabase; inventar resultado; afirmar isolamento em produção.
</constraints>

<acceptance>
backend test:run/gate/typecheck/build 0; raiz test:run/typecheck/check:internal 0; endpoints v1 de verify-operator e recovery-codes (generate/status/regenerate; consume conforme decisão do ciclo); frontend internal via client HTTP com 0 chamada às 2 Edge Functions nos caminhos migrados; smoke operador entra (verify), gera/lista/regenera códigos uma vez, consome código de recuperação, 2º operador negado; 0 401 em página limpa, console limpo, 375/1280; golden BLOQUEADO; E2 aberto.
</acceptance>

<open_questions>
</open_questions>

| Gate | Veredito | Base |
|---|---|---|
| G1 — Afirmação | PASS | RF-01..RF-06 e NFR-01..NFR-05 com origem e prioridade em §6; E2 rotulada como inferida em §1 |
| G2 — Evidência | PASS | §4 com fonte e data; ausências (destino do consume e do hook, schemas v1 das bordas) declaradas como decisões abertas |
| G3 — Premissa | PASS | PRE-01..PRE-10 com categoria, teste e critério de parada em §5 |
| G4 — Sucesso | PASS | §2 com sinal de rollback + M1..M10 com baseline, fonte, janela, meta, dono e como medir |
| G5 — Fronteira | PASS | §7 nomeia admin-invite-user, senha do app, `supabase/`, `lib/supabase`, migrations, dupla escrita e produção |
| G6 — ADR | parcial — aguarda §16 | DV-01..DV-04 em §8 com guarda; nenhum ADR aberto |
| G7 — Retomada | PASS | diretório `.spec/prd/control-plane-edge-auth-nest/` é novo; PRDs das fatias 1-3 e fontes lidos como congelados, não reescritos |

> ❓ Validação: os gates G1..G7 foram percorridos com veredito e base? (sim — tabela acima; G6 fechado por §16 aprovado em 2026-12-15)

## 16. Aprovação [obrigatória]

- **Veredito**: aprovado (HITL humano, 2026-12-15). Autoriza RESEARCH e ADR-INDEX + ADR-001; não autoriza código, merge ou cutover sem os próximos HITL.
- **Data**: 2026-12-15.
- **Decisão aplicada**: D-01 escopo/aceite da fatia 4 (verify-operator + mfa-recovery-codes → control-plane, frontend fiado, smoke, suíte verde; fora invite, recuperação de senha, `lib/supabase` e produção).
- **Abertas**: D-02 contrato v1 (verify novo vs `/auth/session`; rotas recovery), D-03 consumo/hook aal, D-04 paridade de gates, D-05 segredos/hash/trilha (dependem do RESEARCH); D-06 paridade/smoke/golden BLOQUEADO, D-07 release.
> ❓ Validação: o owner aprovou antes de qualquer ADR? (sim — 2026-12-15)
