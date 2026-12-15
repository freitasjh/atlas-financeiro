# PRD — Convite admin do control plane no Nest (`control-plane-admin-invite-nest`)

> **prd-id**: `control-plane-admin-invite-nest` · casa em `.spec/prd/control-plane-admin-invite-nest/` · **Jira**: `AF-12` (História, Backlog, criada 2026-12-15)
> **Escopo de escrita**: somente este PRD e a issue `AF-12` com 1 comentário do product-manager. RESEARCH.md, ADR-INDEX.md, ADR, SPEC, TASKS, código, branch, commit e PR não são escritos aqui.
> **Idioma**: pt_BR · **Data do registro**: 2026-12-15 · **§16**: pending — aprovação humana não lavrada; nenhum ADR é aberto por este artefato.
> **Regras que governam a fatia**: `brain: regras/projetos/atlas-financeiro/control-plane-admin-invite-ciclo`, `brain: regras/projetos/atlas-financeiro/control-plane-admin-writes-decisoes`, `brain: regras/projetos/atlas-financeiro/control-plane-admin-writes-ciclo`, `brain: arquitetura/projetos/atlas-financeiro/control-plane-arquitetura-java-ready`.

## 1. Cabeçalho

- Status: proposto — §16 aprovado em 2026-12-15 em 2026-12-15; nenhum ADR aberto por este artefato
- Decisor: humano — decisão de migrar a fatia 5 (`admin-invite-user` para o control-plane) registrada em 2026-12-15
- Aprovador: humano — §16 aprovado em 2026-12-15; aprovação não lavrada
- Data: 2026-12-15
- Release alvo: a definir — nenhuma data inventada (D-07)
- Fontes: decisão humana 2026-12-15 (PICCO); `supabase/functions/admin-invite-user/index.ts:6-18,35-39,81-101,115-117,135-156,160-197,231-272`; `supabase/functions/admin-invite-user/core.ts:44-50,92-113,127-134,136-161,167-241,243-271`; `supabase/migrations/0078_tenant_onboarding_invite_ledger.sql:13-43,57-66,99-152,154-225,229-283`; `supabase/migrations/0080_tenant_onboarding_edge_support.sql:9-36,77-100`; `supabase/migrations/0081_tenant_onboarding_cancel_membership_guard.sql:11-24,44-110`; `frontend/src/internal/pages/internal-tenants-page.tsx:1-8,89-94,106-121,349-432,434-445`; `backend/apps/control-plane/src/admin-writes/admin-writes.module.ts:12-27`; `backend/apps/control-plane/src/admin-writes/adapters/http/admin-writes.controller.ts:96-142`; `backend/apps/control-plane/src/admin-writes/domain/errors.ts:5-23`; `backend/apps/control-plane/src/operator-auth/operator-auth.module.ts:69-76`; `backend/libs/shared-contracts/src/v1/index.ts:872-896,1013-1153,1176-1227`; brain paths acima; Jira `AF-12`

A última borda Edge do control plane a migrar é `admin-invite-user`. O contrato vigente está declarado no cabeçalho da borda (`supabase/functions/admin-invite-user/index.ts:6-12`): POST com campo `email` resolve, convida e registra e devolve 200 com `user_id` e `state`; DELETE com campo `user_id` cancela e exclui no Auth e devolve 200 com `ok` verdadeiro; qualquer erro devolve o rótulo genérico `invite-failed`, sem detalhe do provedor, sem token e sem eco de e-mail; cota esgotada devolve 429 `invite-rate-limited` com `Retry-After`. A borda mantém dois clientes com privilégios distintos (`index.ts:158-166,160-197`): `service_role` confinado ao Auth (`inviteUserByEmail`, `deleteUser`) e à resolução server-side do e-mail, e o JWT do chamador para cota, registro e cancelamento (`admin_invite_quota`, `admin_record_invite`, `admin_cancel_invite`). O pipeline puro está em `supabase/functions/admin-invite-user/core.ts:167-241` (convite) e `core.ts:243-271` (exclusão), com a ordem obrigatória documentada em `core.ts:116-119`.

O gate legado é operador ativo mais `aal2`, fail-closed em qualquer erro ou timeout (`core.ts:92-113`; invocado em `index.ts:135-156`), e a resolução de `aal` trata o papel `service_role` como `aal2` (`core.ts:44-50`) — comportamento legado a reconciliar na fatia, não a copiar por inferência (R-01, D-05). O throttle pré-auth de 10 POSTs/min por IP com `Retry-After` vive em memória na borda (`index.ts:81-101,253-262`), e a cota durável de 20 convites/h por operador vive no banco (`0078:147,214-217`). Falha de registro após convite novo compensa apagando o órfão recém-criado, nunca usuário pré-existente (`core.ts:214-237`).

As definições SQL vigentes são: resolução `admin_resolve_invited_user` service_role-only com filtro de soft-delete (`0080:77-100`); cota e registro em `0078:130-225`, com registro idempotente por 60 minutos, cota de 20/h e trilha constante sem PII (`0078:19-28,189-220`); cancelamento vigente é o corpo de `0081:44-101`, que recusa alvo com qualquer vínculo (`owner_user_id` ou qualquer `tenant_members`) com o rótulo `invite-not-pending` e 0 escrita (`0081:58-70`), superando o corpo de `0078:229-280`. Todas decidem pelo JWT Supabase do chamador (`auth.uid()` e `is_admin()` em `0078:138-143,163-167` e `0081:51-56`); nenhuma dessas claims existe no token do operador do control-plane.

Sem consumidor de frontend hoje: o botão de convidar fica oculto porque depende da Edge `admin-invite-user` fora da allowlist da fatia que criou a tela (`internal-tenants-page.tsx:6-7`), e a busca em `frontend/src` por `admin-invite-user` encontra só esse comentário (observado em 2026-12-15). A seção de convites pendentes já existe e lê lista e cota (`internal-tenants-page.tsx:89-94,349-372`), e o botão de cancelar atual chama a escrita da fatia 3 `admin_cancel_invite`, que só grava trilha e não exclui usuário do Auth (`internal-tenants-page.tsx:106-121,434-445`). Por isso D-02 (construir a UI de convidar ou entregar só backend mais contrato) e D-03 (forma do DELETE e efeito sobre esse botão) são decisões humanas abertas neste PRD, não fatos presumidos.

E1 — resultado desejado? Afirmado no PICCO de 2026-12-15: migrar a Edge Function `admin-invite-user` para endpoints v1 no control-plane Nest (convite por e-mail mais exclusão do usuário convidado), fechando a última borda do control plane, mantendo contrato v1 estável e domínio independente de framework para permitir substituição futura por Java (§2, §6).
E2 — cliente afetado? Inferido das telas internas e do PICCO (não nomeado explicitamente): operador interno do control plane que usa `/internal` e times de backend/frontend que mantêm a fatia; E2 é staging local isolado, não produção (§4, §8).

> ❓ Validação: a dor existe hoje e dói o bastante para justificar a mudança? (sim — convite e exclusão presos à Edge Function `admin-invite-user` em `supabase/functions/admin-invite-user/index.ts:6-12`, decisão humana 2026-12-15)

## 2. Objetivo mensurável

Levar convite e exclusão do usuário convidado para o control-plane Nest com contrato v1 aditivo: convite por e-mail vira endpoint tipado com resolução server-side, cota preservada, registro em trilha integrante da lista derivada de pendentes e retorno equivalente ao legado (identificador do convidado e estado `invited`/`existing`); exclusão vira endpoint tipado que só apaga no Auth depois de cancelamento autorizado, nunca para alvo vinculado; a autorização passa a ser a do operador (`super_admin` com MFA já verificada na sessão migrada), com `p_actor` igual a `Principal.sub` e sem campo de dono no payload; `service_role` fica confinado ao backend; nenhum erro ou log ecoa e-mail nem detalhe do provedor; e nenhum caminho migrado chama a Edge Function.

- Métrica de sucesso: 2 operações da Edge (`index.ts:6-9`) → 2 endpoints v1 no control-plane com mesmo efeito final e mesma trilha; chamadas à Edge Function nos caminhos migrados de 1 borda → 0; smoke convidar e-mail de teste com aparição em convites pendentes e excluir com cancelado mais usuário removido do Auth, cota com 429, segundo operador negado, console limpo; detalhamento, janelas e donos em §5.
- Sinal de rollback: qualquer divergência de efeito final, de retorno (`user_id`/`state`, `ok`), de rótulo de erro ou de trilha contra a borda e as definições vigentes; convite sem registro ou registro sem convite fora da compensação legada; exclusão de alvo vinculado ou delete no Auth sem cancelamento autorizado prévio; 401/403 para `super_admin` autenticado com MFA ou 200 para não-`super_admin`; erro ou log com e-mail, token ou detalhe do provedor; `service_role` fora do backend; chamada remanescente à Edge Function em caminho migrado → abortar o cutover e manter a borda anterior sem apagar a substituta; prazo: imediato, durante o smoke de fechamento, antes do PR.

> ❓ Validação: o objetivo é mensurável e não descreve a solução? (sim — limiares em §5; nenhum comando de teste ou smoke foi executado por este PRD)

## 3. Contexto e hipóteses de valor

- Hipóteses de valor (C4 — cada uma com refutação observável):

| ID | Hipótese | Refutação observável | Fonte |
|---|---|---|---|
| H1 | Migrar convite e exclusão remove a dependência da Edge Function nos caminhos migrados | POST ou DELETE migrado ainda chama `admin-invite-user` ou depende de segredo da borda | `supabase/functions/admin-invite-user/index.ts:6-12,231-272`; decisão humana 2026-12-15 |
| H2 | O contrato v1 aditivo expressa convite e exclusão sem transportar dono nem segredo | Schema aceita `user_id` como dono no POST, `sub`, segredo ou campo extra, ou perde `user_id`/`state`/`ok` do retorno legado | `core.ts:167-169,239-241,270`; `backend/libs/shared-contracts/src/v1/index.ts:872-875` |
| H3 | Efeito final, trilha e cota são preservados no Nest | Divergência de estado (usuário no Auth, linha de registro/cancelamento, pendente derivado, restante de cota) ou de retorno nos caminhos feliz e de erro | `core.ts:181-237`; `0078:130-225`; `0081:44-101` |
| H4 | A autorização do operador substitui o gate legado sem alargar acesso | Não-`super_admin` ou MFA pendente recebe 200, operador ativo sem `aal2` executa, ou `super_admin` com MFA recebe 401/403 em sessão limpa | `core.ts:92-113`; `index.ts:135-156`; `admin-writes.controller.ts:105-108` |
| H5 | Repetir convite ou exclusão não duplica efeito nem apaga vínculo | Retry em 60 min grava 2ª trilha ou devolve 429 indevido; exclusão repetida falha de forma nova; alvo vinculado perde membership | `0078:189-212`; `core.ts:154-161,262-270`; `0081:61-70` |
| H6 | A lista de convites pendentes existente reflete o convite criado sem tela nova obrigatória | E-mail convidado não aparece em pendentes, ou aparece com e-mail/nome exposto na leitura | `internal-tenants-page.tsx:89-94,384-429`; `0078:33-36` |
| H7 | O escopo fica fechado: remoção de `supabase/`, produção, recuperação de senha e migrations legadas intocados | Aparece diff nesses itens sem novo PICCO | §7; decisão humana 2026-12-15 |
| H8 | Nenhuma afirmação de isolamento em produção é feita | PRD, ADR ou handoff afirma isolamento em produção antes de E2 | PICCO 2026-12-15; §5/PRE-10 |

> ❓ Validação: toda hipótese de valor tem refutação observável? (sim — H1..H8; fontes com `arquivo:linha` e data)

## 4. Evidência e oportunidade-alvo

Oportunidade-alvo: "quero, com a minha sessão de operador do painel interno, convidar um e-mail para entrar no produto e, se ele ainda estiver só convidado, excluir esse usuário do Auth, sem depender da Edge Function `admin-invite-user`".

| Oportunidade | Fonte | Data | Sinal observado |
|---|---|---|---|
| Contrato legado POST/DELETE com erros e cota nomeados | `supabase/functions/admin-invite-user/index.ts:6-18` | 2026-12-15 | POST devolve `user_id`/`state`; DELETE devolve `ok`; erro genérico sem eco; 429 com `Retry-After` |
| Pipeline do convite com ordem obrigatória | `supabase/functions/admin-invite-user/core.ts:167-241` | 2026-12-15 | valida e-mail, resolve, checa cota, convida só se novo, registra, compensa órfão se registro falhar |
| Exclusão RPC-primeiro fail-closed | `supabase/functions/admin-invite-user/core.ts:243-271` | 2026-12-15 | sem cancelamento autorizado nunca chega ao Auth; usuário ausente é idempotente |
| Gate operador ativo mais `aal2` | `supabase/functions/admin-invite-user/core.ts:92-113`; `index.ts:135-156` | 2026-12-15 | JWT válido mais operador ativo mais `aal2`; qualquer erro ou timeout nega |
| Throttle 10/min por IP pré-auth | `supabase/functions/admin-invite-user/index.ts:81-101,253-262` | 2026-12-15 | janela de 60s em memória por IP mais rota, 429 com `Retry-After` |
| Resolução de e-mail neutra service_role-only | `supabase/migrations/0080_tenant_onboarding_edge_support.sql:77-100` | 2026-12-15 | só UUID na saída; soft-deleted não resolve; `banned_until` não filtra |
| Cota 20/h e registro idempotente 60 min | `supabase/migrations/0078_tenant_onboarding_invite_ledger.sql:130-225` | 2026-12-15 | consumo único por ator na janela de 1h; retry sem cancelamento posterior é no-op mesmo com cota esgotada |
| Cancelamento vigente com guarda de vínculo | `supabase/migrations/0081_tenant_onboarding_cancel_membership_guard.sql:44-110` | 2026-12-15 | qualquer membership ou owner recusa `invite-not-pending` com 0 escrita; sem pendência devolve false |
| Botão de convidar oculto, sem consumidor | `frontend/src/internal/pages/internal-tenants-page.tsx:6-7` | 2026-12-15 | comentário declara dependência da Edge fora da allowlist; busca em `frontend/src` só acha esse comentário |
| Seção de pendentes e cancelamento atual só-trilha | `frontend/src/internal/pages/internal-tenants-page.tsx:89-94,106-121,349-432` | 2026-12-15 | lista e cota já leem do control-plane; cancelar atual chama a fatia 3 e não exclui do Auth |
| Padrão modular das fatias anteriores | `backend/apps/control-plane/src/admin-writes/admin-writes.module.ts:12-27`; `admin-writes.controller.ts:96-142` | 2026-12-15 | domain/application/adapters/public; envelope v1; guard `super_admin` por rota |
| Reserva B e arquitetura Java-ready ratificadas | `brain: regras/projetos/atlas-financeiro/control-plane-admin-writes-decisoes`; `brain: arquitetura/projetos/atlas-financeiro/control-plane-arquitetura-java-ready` | 2026-12-13 | adapter TS transacional com `p_actor`; domain puro; contrato v1 como ACL |

> ❓ Validação: toda oportunidade cita fonte com data; ausência vira pergunta aberta? (sim — §4; ausência de consumidor de frontend registrada como observada, não como suposição)

## 5. Métricas, ledger de premissas e como medir

| Métrica ID | Métrica | Baseline | Fonte | Janela | Meta | Dono | Como medir |
|---|---|---|---|---|---|---|---|
| M1 | Endpoints v1 de convite e exclusão no control-plane | 0 endpoints de convite/exclusão no control-plane; 1 borda Edge com POST e DELETE | `supabase/functions/admin-invite-user/index.ts:6-9`; `backend/apps/control-plane/src/admin-writes/admin-writes.module.ts:12-27` | até o PR do cutover | 2 endpoints registrados, tipados e testados, com forma decidida em D-02/D-03/D-04 | backend-engineer | leitura do módulo registrado mais chamadas autenticadas nos testes |
| M2 | Chamadas à Edge Function nos caminhos migrados | Borda viva em `supabase/functions/admin-invite-user/index.ts:231-272` | `supabase/functions/admin-invite-user/index.ts:231-272` | testes da fatia mais smoke | 0 chamadas à Edge nos caminhos migrados; borda legada permanece até 0 referências fora desta fatia | backend-engineer + qa-engineer | busca por `admin-invite-user` nos caminhos migrados revisada mais aba Network ou log de chamadas no smoke |
| M3 | Forma do contrato v1 | Nenhum schema de convite ou exclusão de usuário em shared-contracts (existe só o cancelamento de trilha da fatia 3) | `backend/libs/shared-contracts/src/v1/index.ts:1208-1210,1219` | testes da fatia | request/response `strictObject` sob envelope v1; campo de dono ou extra rejeitado com 400 nomeando o campo | engineer | teste com campo extra e leitura dos schemas novos |
| M4 | Paridade de efeito, trilha e cota | Borda e definições vigentes (efeito final, retorno, rótulos, trilha, cota) | `core.ts:167-271`; `0078:130-225`; `0080:77-100`; `0081:44-101` | testes da fatia mais smoke | Mesmo estado final no Auth e no banco, mesmo retorno observável, mesmos rótulos e mesma trilha; nenhuma escrita parcial fora da compensação legada provada | backend-engineer + qa-engineer | teste contra PG/Auth real local comparando estado antes/depois nos caminhos feliz, erro, retry e compensação |
| M5 | Autorização equivalente | Gate legado operador ativo mais `aal2` com JWT Supabase (`core.ts:92-113`) | `core.ts:44-50,92-113`; `index.ts:135-156` | testes da fatia mais smoke | `super_admin` com MFA executa; segundo operador sem papel, inativo ou com MFA pendente recebe 401/403 nomeado, 0 convite e 0 exclusão | backend-engineer + qa-engineer | teste com 2 donos (operador A `super_admin` com MFA, operador B sem papel ou sem MFA) mais smoke |
| M6 | Erros nomeados sem eco de e-mail ou provedor | Borda devolve só `invite-failed` e `invite-rate-limited` (`index.ts:10-12`) | `supabase/functions/admin-invite-user/index.ts:10-12,52-53`; `core.ts:139-144` | testes da fatia mais smoke | Envelope v1 nomeado por caso (mapa em D-04); nenhum e-mail, token, segredo, detalhe do provedor ou `sub` em mensagem ou log | backend-engineer | forçar cada caso por fixture e ler corpo, headers e logs |
| M7 | Cota e throttle preservados | Throttle de borda 10/min por IP em memória (`index.ts:81-101`) mais cota durável 20/h por operador (`0078:147`) | `supabase/functions/admin-invite-user/index.ts:81-101`; `0078:41-43,214-217` | testes da fatia mais smoke | 429 com `Retry-After` nos dois limites, com a distinção observável decidida em D-05; cancelar não devolve cota | backend-engineer + qa-engineer | disparar rajada por IP e esgotar cota por operador em fixture descartável e ler os 429 |
| M8 | Smoke convidar e excluir | Não executado neste PRD | PICCO 2026-12-15 | fechamento da fatia | Convidar e-mail de teste aparece em convites pendentes; excluir cancela e remove o usuário do Auth; segundo operador negado; console limpo; 375/1280 onde houver tela | qa-engineer | browser real em staging local com contas descartáveis; checklist de §12 integralmente marcado |
| M9 | Gates de código | Não executados neste PRD | PICCO 2026-12-15 | antes de PR/Fechada | backend `test:run`/`test:gate`/`typecheck`/`build` 0; raiz `test:run`/`typecheck`/`check:internal` 0 | orquestrador | execução pelos agentes responsáveis mais comentário por gate em `AF-12` |
| M10 | Fronteira de domínio | Nenhum módulo de convite admin existe | `backend/apps/control-plane/src/` | testes da fatia | `domain` sem import de Nest, Drizzle, driver PG, SQL ou tipos Supabase; `public/` como única superfície; teste de fronteira verde | backend-engineer | busca de imports proibidos no `domain` novo mais teste dedicado |

Ledger de premissas (C2) — cada premissa fica aberta, validada ou refutada, com origem afirmada, observada ou inferida; nenhuma é tratada como fato:

| ID | Premissa | Categoria | Teste | Critério de parada | Responsável | Origem | Status |
|---|---|---|---|---|---|---|---|
| PRE-01 | A reserva B das fatias anteriores (adapter TS, SQL parametrizado com casts, `p_actor` igual a `Principal.sub`, trilha só no adapter) cobre resolução, cota, registro e cancelamento sem função SQL nova e sem claims forjadas | técnica | spike/teste de adapter na fatia cubrindo os quatro efeitos sobre PG real | qualquer efeito exigir JWT Supabase forjado, claim montada ou leitura com papel cliente para ter paridade | engineer | inferido do padrão das fatias 2 e 3 | aberta |
| PRE-02 | O provedor de Auth do backend Nest expõe convite por e-mail e exclusão de usuário com `service_role` confinado ao backend, equivalentes a `inviteUserByEmail` e `deleteUser` da borda local | técnica/segurança | teste com Auth real local exercitando convite novo, convite de existente e exclusão | convite ou exclusão exigir segredo no frontend, ou o provedor local não reproduzir os estados observados | engineer + humano | afirmado no PICCO como restrição; capacidade inferida | aberta |
| PRE-03 | Entregar só backend mais contrato, sem consumidor de UI, é aceitável nesta fatia — ou a UI de convidar entra na tela de tenants | negócio | decisão humana D-02 registrada antes do RESEARCH | D-02 decidir pela UI e o escopo continuar sem tela, ou D-02 decidir só backend e a fatia inventar UI | humano | observado sem consumidor em `internal-tenants-page.tsx:6-7`; aceitabilidade inferida | aberta |
| PRE-04 | A forma do DELETE (endpoint próprio de cancelamento mais exclusão, ou extensão do cancelamento da fatia 3) preserva o efeito do botão atual ou o substitui de forma declarada, sem dupla escrita | técnica/negócio | matriz de efeitos do botão de cancelar atual contra a forma decidida em D-03 | botão passar a excluir do Auth sem decisão registrada, ou continuar só-trilha chamando-se de exclusão | engineer + humano | observado em `internal-tenants-page.tsx:106-121` | aberta |
| PRE-05 | Resolução e registro podem ser replicados via adapter com o ator explícito, sem chamar as RPCs `public` restantes com JWT do operador (claims proibidas) | técnica | spike de adapter para resolve, quota, record e cancel contra PG real, comparando com `0080` e `0078` | paridade exigir `service_role` de cliente, JWT do operador no banco ou releitura de corpo de migration divergente | engineer | afirmado no PICCO como restrição de claims | aberta |
| PRE-06 | A autorização do control-plane (`super_admin` mais MFA da sessão migrada) reproduz a decisão do gate legado (operador ativo mais `aal2`) para convite e exclusão | técnica/segurança | teste com 2 donos nos dois endpoints, incluindo MFA pendente e operador sem papel | não-`super_admin` executa, MFA pendente executa, ou `super_admin` com MFA recebe 401/403 | engineer + qa-engineer | observado em `core.ts:92-113` | aberta |
| PRE-07 | Throttle de 10/min por IP e cota de 20/h por operador podem ser preservados no Nest com `Retry-After` observável, distinguindo os dois limites | técnica | rajada por IP e esgotamento de cota em fixture descartável (M7) | 429 sem `Retry-After`, limite trocado entre IP e operador, ou cancelar devolver cota | backend-engineer | observado em `index.ts:81-101` e `0078:147,214-217` | aberta |
| PRE-08 | A compensação legada (registro falhou após convite novo ⇒ apaga só o órfão criado) e a exclusão idempotente de usuário ausente são preserváveis e prováveis | técnica | teste injetando falha de registro após convite novo e exclusão de usuário já ausente | órfão pré-existente apagado, ou exclusão repetida virar erro novo sem decisão em D-04 | engineer | observado em `core.ts:154-161,214-237,262-270` | aberta |
| PRE-09 | A paridade pode ser medida com PG/Auth real local e dados descartáveis (e-mails de teste, operador A e operador B) | ética/técnica | criar operadores e e-mails de teste descartáveis com limpeza ao final | dado real usado, ou paridade afirmada sem fixture | qa-engineer | afirmado no aceite do PICCO | aberta |
| PRE-10 | Nenhuma afirmação de isolamento em produção é feita; E2 segue staging local e o golden continua bloqueado sem baseline | ética/negócio | revisar linguagem do PRD, RESEARCH, ADR e handoff | afirmação de isolamento em produção antes de E2, ou golden reivindicado | orquestrador | afirmado no PICCO | aberta |

> ❓ Validação: premissas críticas têm categoria, teste e critério de parada? (sim — PRE-01..PRE-10, com origem e status próprios)

## 6. Escopo

Entra: módulo (ou extensão do módulo) de convite admin no control-plane Nest com domínio puro, casos de uso, adapters e `public/`; endpoints v1 no contrato aditivo `strictObject` para convite por e-mail e exclusão do usuário convidado; autorização do operador (`super_admin` com MFA) e erros nomeados; resolução server-side, cota, throttle, registro e cancelamento com a mesma trilha observada; `service_role` confinado ao backend para o provedor de Auth; testes de backend com PG/Auth real local e 2 donos; smoke no browser. UI de convidar só entra se D-02 decidir; Edge Function, recuperação de senha e `lib/supabase` permanecem.

| ID | História | Critério observável | Prioridade | Motivo | Origem | Risco |
|---|---|---|---|---|---|---|
| RF-01 | Operador precisa convidar um e-mail pelo control-plane | endpoint v1 de convite com payload só de e-mail: resolve server-side, checa cota, convida no Auth só quando o e-mail não resolve, registra a trilha e devolve 200 com identificador e estado `invited`/`existing` equivalentes a `core.ts:167-241`; retry de existente não cria segundo usuário | alta — decisão humana 2026-12-15; dado: `index.ts:6-12,160-186`; `core.ts:181-241` | é a operação principal da fatia e a última borda Edge | PICCO; `0080:77-100`; `0078:156-225` | estado `existing` errado para soft-deleted; convite sem registro |
| RF-02 | Operador precisa dos limites de convite preservados | throttle de 10/min por IP e cota de 20/h por operador devolvem 429 `invite-rate-limited` com `Retry-After`; registro repetido do mesmo ator e alvo em 60 min sem cancelamento posterior é no-op; cancelar não devolve cota | alta — restrição do PICCO; dado: `index.ts:81-101`; `0078:189-220` | sem limite, a migração vira vetor de spam de convites | PICCO; `0078:41-43,57-66` | confundir limite por IP com limite por operador; devolver cota no cancel |
| RF-03 | Operador precisa excluir o usuário convidado pendente | endpoint v1 de exclusão: cancela primeiro e só chama delete no Auth quando o cancelamento devolve verdadeiro; sucesso devolve 200 equivalente ao legado; usuário já ausente no Auth é idempotente; sem cancelamento autorizado, falha nomeada com 0 delete | alta — decisão humana 2026-12-15; dado: `core.ts:243-271`; `0081:44-101` | excluir sem a guarda apaga vínculo por cascade sem trilha | PICCO; `0081:3-24` | delete antes do cancel; cancel falso seguir para delete |
| RF-04 | Operador precisa da recusa nomeada para alvo vinculado | alvo owner de tenant ou com qualquer membership recebe a recusa nomeada decidida em D-04, com 0 escrita, 0 delete no Auth e nenhum vínculo apagado | alta — restrição de segurança; dado: `0081:58-70` | cancelar convite nunca é apagar conta nem desvincular membro | `0081:11-16`; PICCO | mapear como sucesso genérico e seguir para delete |
| RF-05 | Time precisa do consumidor coerente com D-02 | se D-02 decidir UI: botão de convidar visível e fiado na tela de tenants sem reescrever a página; se D-02 decidir só backend: prova por contrato, teste e smoke de API, com o convite visível na seção de pendentes existente, e nenhuma UI inventada | alta — decisão humana 2026-12-15 deixa a forma aberta; dado: `internal-tenants-page.tsx:6-7,349-372` | endpoint sem consumidor declarado vira órfão silencioso; UI inventada é escopo sem dono | PICCO; brain do ciclo da fatia 5 | entregar backend chamando de migração concluída sem a tela decidida |
| RF-06 | Operador precisa do efeito do botão de cancelar atual coerente com D-03 | o botão atual ou permanece só-trilha de forma declarada, ou passa a cancelar e excluir conforme D-03, com a mesma confirmação e o mesmo feedback; nunca duas escritas sobre o mesmo fato | alta — dado: `internal-tenants-page.tsx:106-121,434-445`; `admin-writes.controller.ts:135-142` | dois comportamentos para o mesmo botão quebram a confiança do operador | PICCO; fatia 3 | dupla escrita cancel-trilha mais cancel-exclusão sem reconciliação |
| NFR-01 | Time precisa de contrato v1 aditivo e estrito | todo request/response é `strictObject` com `version: v1`; nenhum schema existente é editado; campo de dono ou extra recebe 400 nomeando-o | alta — padrão do repo | congela a borda TS-Java | fatias anteriores; `shared-contracts/src/v1/index.ts:872-896` | schema frouxo aceitando dono no POST |
| NFR-02 | Time precisa do domínio independente de framework | teste de fronteira: `domain/` sem imports de Nest, Drizzle, driver PG, SQL ou tipos Supabase; módulo expõe só `public/`; adapter concentra Auth, PG e trilha | alta — restrição do PICCO | permite substituição futura por Java | PICCO; `admin-writes.module.ts:12-27` | vazamento de framework ou de cliente Supabase para o domínio |
| NFR-03 | Operador e dados precisam de autorização, segredo confinado e erro sem PII | `super_admin` com MFA; ator por `Principal.sub` como `p_actor`; `service_role` só no backend; nenhuma mensagem ou log com e-mail, token, segredo ou detalhe do provedor; falha fechada com 0 escrita indevida em erro | alta — restrição do PICCO e de segurança | vazamento de e-mail ou de segredo é incidente | PICCO; `index.ts:10-12,115-117` | eco de e-mail em erro; segredo transportado ao frontend |
| NFR-04 | Time precisa de TDD, gates, review, QA e merge humano com comentário por gate | backend `test:run`/`test:gate`/`typecheck`/`build` 0; raiz `test:run`/`typecheck`/`check:internal` 0; review APPROVED; QA READY_FOR_P5; merge humano | alta — regra do harness | gate pulado não é gate | PICCO | resultado reivindicado sem execução |
| NFR-05 | Time precisa de limite de afirmação de isolamento | nenhuma afirmação de isolamento em produção; E2 é staging local com e-mails e contas descartáveis e limpeza; golden BLOQUEADO | alta — restrição do PICCO | prova local não é produção | PICCO 2026-12-15 | linguagem de isolamento antecipada |

Decisões de produto que não viram requisito: existência e forma da UI de convidar (D-02), forma do DELETE e destino do botão atual (D-03), destino da resolução e do registro e paridade de erros e cota (D-04), autorização detalhada e throttle (D-05), paridade, smoke e golden (D-06), release (D-07) e aprovação formal (D-08, §16). Nenhum número de performance, baseline de produção ou data de release foi inventado.

> ❓ Validação: o escopo é fechado o bastante para caber em um ADR? (sim — RF-01..RF-06 e NFR-01..NFR-05, com D-02..D-05 como forma aberta nomeada; BDD em §10, verificação em §9)

## 7. O que NÃO entra

- Remoção de `supabase/`, das Edge Functions ou de `frontend/src/lib/supabase.ts` antes de 0 referências: substituição primeiro, limpeza em ciclo posterior; esta fatia não remove a borda legada.
- Produção: deploy, config de produção, grant de produção, RLS nova ou qualquer afirmação de isolamento em produção; E2 é staging local.
- Recuperação de senha do app cliente e recuperação de MFA: nenhum mecanismo novo é inventado e nenhuma fronteira dessas é migrada aqui.
- Provisionamento do tenant do convidado (aceite do convite e criação de tenant): fora desta fatia; aqui entra só convidar por e-mail e excluir o convidado pendente.
- `supabase/migrations` legadas (em especial `0077`, `0078`, `0080`, `0081`) e `backend/migrations` anteriores: lidas como fontes congeladas, nunca editadas.
- Payload de convite com `user_id`, `sub` ou qualquer dono: o cliente manda só o e-mail e o ator é `Principal.sub` explícito; claims forjadas de JWT Supabase no adapter são proibidas.
- `service_role` no frontend, no bundle, em log ou em mensagem de erro: o segredo fica confinado ao backend do control-plane.
- UI de convidar sem decisão D-02 registrada: nenhuma tela, botão ou fluxo novo é autorizado por este PRD antes dessa decisão.
- Tenant (módulo do produto), billing/PSP/asaas, webhooks e quota de produto: nenhuma migração aqui; convite é trilha de onboarding, não cobrança.
- Dupla escrita legado mais novo sobre o mesmo fato sem reconciliação provada: cada convite e cada exclusão têm um único produtor por vez; cutover é troca, não soma.
- Escrita de RESEARCH.md, ADR-INDEX.md, ADR, SPEC, TASKS, código, branch, commit ou PR neste artefato; nenhum teste, smoke ou gate é reivindicado como executado por este PRD.

> ❓ Validação: o que não entra está declarado, não inferido? (sim — itens nomeados com `arquivo:linha` ou origem afirmada no PICCO de 2026-12-15)

## 8. Riscos e desvios

ADRs relacionados: nenhum. ADR-INDEX.md é criado somente após aprovação em §16.

- R-01 — Gate divergente: o legado decide por JWT Supabase mais operador ativo mais `aal2`, com o atalho que trata papel `service_role` como `aal2` (`core.ts:44-50,92-113`); o control-plane decide por `Principal.sub`, papel e MFA da própria sessão. Mitigação: D-05, M5, PRE-06.
- R-02 — Claims proibidas: cota, registro e cancelamento legados usam `auth.uid()` e `is_admin()` (`0078:138-143,163-167`; `0081:51-56`); chamar as RPCs `public` restantes com JWT do operador não existe no token novo. Mitigação: D-04, PRE-01, PRE-05.
- R-03 — Resolução service_role-only: `admin_resolve_invited_user` concede EXECUTE só a `service_role` (`0080:97-100`); o papel de conexão do adapter Nest pode não enxergar a função nem `auth.users`. Mitigação: spike em D-04, PRE-05.
- R-04 — Efeito partido: convite criado e registro falho, ou cancelamento gravado e delete no Auth falho, deixam estados intermediários; o legado compensa só o órfão recém-criado (`core.ts:214-237`) e a exclusão legado não desfaz o cancel se o delete falhar (`core.ts:262-268`). Mitigação: M4, PRE-08, mapa de erros em D-04.
- R-05 — Dois cancelamentos: o botão atual da fatia 3 só grava trilha (`internal-tenants-page.tsx:106-121`) e a exclusão desta fatia cancela e apaga no Auth; manter os dois sem decisão mistura os efeitos. Mitigação: D-03, RF-06.
- R-06 — Corrida de cota declarada: o legado admite 21 convites na janela com duas chamadas simultâneas (`0078:57-60`); o Nest pode fechar ou reproduzir a corrida, e qualquer mudança de observável precisa ser declarada. Mitigação: D-04, M7.
- R-07 — Throttle volátil: o limite por IP é em memória por isolate na borda (`index.ts:81-101`); no Nest, instância, proxy e fonte do IP mudam o observável. Mitigação: D-05, PRE-07.
- R-08 — Soft-delete e banimento: conta soft-deleted não resolve e volta a ser convidável, conta banida resolve e não duplica (`0080:18-26,84-89`); adapter ingênuo inverte um dos dois. Mitigação: M4, RF-01.
- R-09 — PII em erro e log: a borda promete erro genérico e log só com `request_id` mais `ok` (`index.ts:10-12,115-117`); o Nest não pode ecoar e-mail nem detalhe do provedor ao traduzir o contrato. Mitigação: NFR-03, M6.
- R-10 — Sem consumidor: smoke de tela para convite não existe enquanto D-02 não decidir UI; a prova pode passar despercebida se ficar só em teste unitário. Mitigação: D-02, D-06, M8.
- R-11 — Escopo pode escorrer para remoção de `supabase/`, produção ou recuperação de senha. Mitigação: §7, PRE-10, novo PICCO para qualquer inclusão.

| ID | O que desvia do PRD | Motivo | Aprovação | Guarda |
|---|---|---|---|---|
| DV-01 | Fonte do convite e da exclusão passa da Edge Function para endpoints Nest | decisão humana 2026-12-15; `brain: regras/projetos/atlas-financeiro/control-plane-admin-invite-ciclo` | pendente — humano em §14/§16 | contrato v1 validado mais smoke de §12 e 0 chamada à Edge nos caminhos migrados |
| DV-02 | Autorização passa do gate JWT Supabase mais operador ativo mais `aal2` para o guard do control-plane | `auth.uid()` e `aal` do Supabase não existem no token do operador; atalho `service_role` como `aal2` não se aplica | pendente — engineer via RESEARCH mais humano em §16 | M5, teste com 2 donos e negação nomeada |
| DV-03 | Resolução, cota, registro e cancelamento podem viver em adapter TS (reserva B) em vez de RPCs `public` com JWT do chamador | claims forjadas proibidas; reserva B provada nas fatias 2 e 3 para leitura e escrita admin | pendente — engineer mais humano em §16 | D-04, M4, PRE-01, PRE-05 |
| DV-04 | Trilha passa a usar `Principal.sub` como ator em vez de `auth.uid()` | dono explícito do control-plane | pendente — engineer mais humano em §16 | D-04/D-05, M4 |
| DV-05 | O DELETE pode passar a excluir o usuário do Auth a partir do botão atual, efeito que a fatia 3 não tinha | hoje o botão só grava trilha (`internal-tenants-page.tsx:106-121`) | pendente — humano em D-03 | RF-06, M8, efeito único por fato |

> ❓ Validação: desvios têm aprovação registrada e guarda? (parcial — aprovação pendente por desenho; nenhum ADR aberto)

## 9. Requisitos e verificação [obrigatória]

Nenhuma pergunta aberta.

E1 foi afirmada no PICCO de 2026-12-15 e E2 é inferida das telas internas (§1, §4); `open_questions` do PICCO em §15 está vazio. Decisões humanas pendentes ficam em §14, não são perguntas de re-encoding. Divergência técnica, se houver, vem no parecer anexo do engineer — não é aprovação deste PRD. Nenhum comando abaixo foi executado por este PRD e nenhuma saída é reivindicada como obtida.

- RF-01 — verificar o endpoint v1 de convite contra `core.ts:167-241`: payload só de e-mail, resolução server-side, convite só de e-mail não resolvido, registro em trilha, devolução de identificador e estado, e a compensação do órfão recém-criado quando o registro falha.
- RF-02 — verificar throttle e cota contra `index.ts:81-101` e `0078:130-225`: 429 com `Retry-After` nos dois limites, retry idempotente em 60 min e cancelamento sem devolução de cota.
- RF-03/RF-04 — verificar a exclusão contra `core.ts:243-271` e `0081:44-101`: cancelamento primeiro, delete no Auth só com cancelamento autorizado, recusa nomeada de alvo vinculado com 0 delete, e ausência de usuário tratada como idempotente.
- RF-05 — verificar o consumidor contra D-02: UI fiada na tela de tenants se decidida, ou prova de contrato, teste e smoke de API sem UI inventada se só backend; em ambos os casos o convite aparece na seção de pendentes existente.
- RF-06 — verificar o botão de cancelar atual contra D-03: efeito único declarado, sem dupla escrita, preservando confirmação e feedback de `internal-tenants-page.tsx:106-121,434-445`.
- NFR-01 — verificar os acréscimos `strictObject` sob envelope v1 e o 400 nomeando campo de dono ou extra.
- NFR-02 — buscar imports de Nest, Drizzle, driver PG, SQL e tipos Supabase no `domain` novo; verificar ausência e presença do teste de fronteira.
- NFR-03/NFR-05 — revisar mensagens, logs e bundle por e-mail, token, segredo e detalhe do provedor; `git diff` em config de produção, remoção de `supabase/` e migrations legadas; verificar 0 afirmação de isolamento em produção.
- NFR-04/M8/M9 — backend `test:run`, `test:gate`, `typecheck`, `build`; raiz `test:run`, `typecheck`, `check:internal`; smoke convidar e excluir em staging local com efeito visível, 429 de cota, segundo operador negado, console limpo e 375/1280 onde houver tela; verificar exits 0 somente após execução pelos agentes responsáveis e comentário por gate em `AF-12`.

> ❓ Validação: todo RF tem critério observável e origem com prioridade? (sim — §6; nenhum resultado de teste reivindicado)

## 10. Histórias BDD

Histórias BDD — critério de aceite testável:

- RF-01 — **Dado** operador `super_admin` autenticado com MFA e e-mail ainda sem conta no Auth, **Quando** convida esse e-mail pelo endpoint v1, **Então** o usuário é criado pelo provedor de Auth, a trilha de registro é gravada, a resposta envelopada devolve o identificador com estado de convite novo e nenhuma chamada à Edge Function acontece.
- RF-01 — **Dado** e-mail que já resolve para usuário existente não soft-deleted, **Quando** o convite é repetido, **Então** nenhum segundo usuário é criado, a resposta devolve o mesmo identificador com estado de existente e a trilha segue a idempotência decidida.
- RF-02 — **Dado** cota do operador esgotada ou throttle de IP estourado em fixture descartável, **Quando** um novo convite é tentado, **Então** a resposta é 429 nomeado com `Retry-After`, sem novo convite no Auth e sem nova trilha de registro.
- RF-03 — **Dado** convite pendente sem nenhum vínculo de tenant, **Quando** a exclusão é confirmada pelo endpoint v1, **Então** o cancelamento é gravado antes, o usuário é removido do Auth, a resposta equivale ao sucesso legado e o convite sai dos pendentes.
- RF-04 — **Dado** alvo owner de algum tenant ou com qualquer membership, **Quando** a exclusão é tentada, **Então** a recusa é nomeada com 0 escrita, 0 delete no Auth e nenhum vínculo apagado.
- RF-03 — **Dado** cancelamento não autorizado para o alvo, **Quando** a exclusão é tentada, **Então** a falha é nomeada e genérica quanto a detalhe do provedor, e o usuário permanece intacto no Auth.
- RF-05 — **Dado** a decisão D-02 registrada, **Quando** a fatia fecha, **Então** ou a UI de convidar está visível e fiada na tela de tenants, ou a entrega é só backend mais contrato provada por teste e smoke, sem nenhuma UI inventada.
- RF-06 — **Dado** o botão de cancelar da lista de tenants, **Quando** a forma D-03 é aplicada, **Então** o efeito observável é exatamente o decidido, com uma única escrita por fato e a mesma confirmação e feedback atuais.
- NFR-01 — **Dado** um payload de convite com `user_id`, `sub` ou campo extra como dono, **Quando** o contrato valida, **Então** recebe 400 nomeando o campo e nada é executado.
- NFR-02 — **Dado** o módulo novo, **Quando** a fronteira é testada, **Então** o `domain` não importa Nest, Drizzle, SQL nem tipos Supabase e o `public/` é a única superfície exportada.
- NFR-03 — **Dado** qualquer erro de validação, gate, cota, registro ou provedor, **Quando** a resposta é renderizada ou logada, **Então** só há rótulo nomeado sem e-mail, token, segredo ou detalhe do provedor, e o segredo de serviço aparece apenas no backend.
- NFR-04 — **Dado** review APPROVED e QA READY_FOR_P5, **Quando** o merge humano ocorrer, **Então** `AF-12` recebe comentário por gate e não pula transição.
- NFR-05 — **Dado** o smoke e o handoff, **Quando** o resultado é descrito, **Então** nenhuma afirmação de isolamento em produção é feita, E2 é citado como staging local e golden continua BLOQUEADO.

Registro formal de aprovação fica no §16 (HITL humano, ainda não lavrado); os campos abaixo repetem o estado para rastreabilidade, sem reabrir decisão:

- Aprovado por: pendente — **Dado** este registro em §16 aprovado em 2026-12-15, **Quando** RESEARCH/ADR forem propostos, **Então** dependerão dos próximos HITL
- Data: pendente — **Dado** este registro ainda sem aprovação, **Quando** a aprovação for lavrada em §16, **Então** ela será datada em §16
- Reservas: ver §16 — **Dado** este registro ainda sem aprovação, **Quando** RESEARCH, ADR ou código forem propostos, **Então** dependerão dos próximos HITL

> ❓ Validação: as stories usam Dado/Quando/Então com aceite testável? (sim — RF-01..RF-06 e NFR-01..NFR-05, inclusive campos de aprovação)

## 11. UX/design

Sem tela nova presumida: a seção de convites pendentes já existe em `internal-tenants-page.tsx:349-432`, com lista (`:384-429`), cota visível (`:368-372`), estado vazio (`:377-382`) e diálogo de confirmação do cancelamento atual (`:434-445`). O botão de convidar está oculto por decisão registrada no cabeçalho da página (`:6-7`). Se D-02 decidir construir a UI de convidar, ela nasce dentro dessa seção, reutilizando o padrão visual e de estados existente; se D-02 decidir só backend mais contrato, nenhuma superfície visual muda e o smoke de tela se limita a conferir o convite criado na seção de pendentes.

Estados a preservar em qualquer cenário: seção de convites recolhível com `aria-expanded` (`:58,350-361`), carregamento e erro com nova tentativa (`:374-375`), vazio de pendentes (`:377-382`), cota exibida sem e-mail exposto (a lista mostra identificador mascarado, data, idade e estado em `:400-410`), confirmação antes de cancelar ou excluir (`:434-445`) e feedback por `aria-live` após sucesso (`:133-137`). O efeito sobre o botão de cancelar segue D-03 e não muda por inferência.

A11y: manter foco visível, alvos `min-h-11`, `role="alert"`/`aria-live` existentes e 375px/1280px no smoke; entrada de e-mail, se existir por D-02, precisa de rótulo associado e erro anunciado. i18n: manter as chaves `internalAdmin.tenants.*` e `internalAdmin.actions.*` atuais (incluindo `invitesTitle`, `invitesHint`, `invitesQuota`, `inviteCanceled`, `actions.failed`); nenhuma string literal nova em componente, nenhum hex novo e nenhum desvio de `DESIGN.md`. O smoke de 375/1280 pertence a RF-05/RF-06/M8 e não foi executado por este PRD.

> ❓ Validação: a UX muda sem inventar tela e sem perder estados? (sim — inventário acima com `arquivo:linha`; UI nova só com D-02)

## 12. Dependências, Jira e gates de fechamento

Dependências: fatias anteriores do control plane entregues (sessão do operador com MFA, módulo `admin-writes` como padrão de escrita e envelope v1, leitura de pendentes e cota já no control-plane); contrato v1 aditivo além do existente em `backend/libs/shared-contracts/src/v1/index.ts`; provedor de Auth do backend com `service_role` confinado para convite e exclusão; PG/Auth real local para TDD; fontes congeladas de §1; decisões D-02 a D-05 antes do RESEARCH fechar a forma.

- Jira: `AF-12` (História, Backlog), criada em 2026-12-15 com descrição apontando este PRD e 1 comentário do product-manager registrando o gate do PRD. Projeto `AF` em `harness.config.json`; cada agente comenta e move a issue ao agir, sem pular gate.
- Checklist obrigatório — todos marcados antes de PR ou "concluída":
  - [ ] endpoints v1 de convite e exclusão implementados e testados com PG/Auth real local e 2 donos;
  - [ ] contrato v1 aditivo publicado sem editar schema existente;
  - [ ] consumidor coerente com D-02 (UI fiada ou só backend declarado) e efeito do botão coerente com D-03;
  - [ ] testes frontend da fachada ou da tela verdes quando houver fiação;
  - [ ] smoke no BROWSER com efeito visível: convidar e-mail de teste aparece em convites pendentes; excluir cancela e remove o usuário do Auth; cota devolve 429; segundo operador negado; console limpo; 375/1280 onde houver tela;
  - [ ] testes do QA reexecutados após qualquer integração com o frontend.
- Critério de aceite de código (NFR-04): backend `test:run`/`test:gate`/`typecheck`/`build` 0; raiz `test:run`/`typecheck`/`check:internal` 0; nenhum desses comandos foi executado por este PRD.
- Golden BLOQUEADO sem baseline; E2 é staging local isolado com e-mails e contas descartáveis e limpeza; 0 afirmação de isolamento em produção.
- RESEARCH.md e parecer técnico do engineer são insumos posteriores; nenhum ADR-INDEX.md, ADR, SPEC ou TASKS é criado por este PRD.
- E1 mede o mecanismo local; E2 é pré-condição de linguagem para qualquer afirmação de isolamento em produção.

> ❓ Validação: dependências e gates nomeados com dono? (sim — acima)

## 13. Segurança

- Dono explícito: `Principal.sub` via guard da sessão do operador migrada, com papel `super_admin` e MFA verificada; o adapter recebe `p_actor` igual a `Principal.sub`; nenhum `user_id`, `sub` ou segredo como dono no payload de convite (o payload leva só o e-mail); `strictObject` rejeita campo extra nomeando-o. Falha fechada, 0 escrita indevida em erro.
- Gates legados: JWT Supabase mais operador ativo mais `aal2` (`core.ts:92-113`), com o atalho de papel `service_role` como `aal2` (`core.ts:44-50`), cota e registro por `auth.uid()` com `is_admin()` (`0078:138-143,163-167`) e cancelamento com `is_admin()` (`0081:51-56`) não existem no token do control-plane; a substituição é decisão de D-05 e não é afirmada como resolvida aqui.
- Segredo confinado: `service_role` só no backend do control-plane para convite, exclusão e eventual resolução; nunca no frontend, no bundle, em log ou em mensagem. Log de borda legado só com `request_id` mais `ok` (`index.ts:115-117`), sem e-mail nem token.
- Throttle e cota: limite pré-auth de 10/min por IP na borda (`index.ts:81-101`) e cota durável de 20/h por operador no banco (`0078:147,215-217`) são as duas camadas a preservar; cancelar não devolve cota (`0078:65-66`).
- Trilha onde o legado grava: registro `tenant_onboard_invite_requested` e cancelamento `tenant_onboard_invite_cancelled` em `admin_audit`, com razão constante e sem PII (`0078:219-220`; `0081:96-97`). Preservar a trilha com o novo ator é requisito (M4); mudá-la é decisão humana em D-04, nunca perda silenciosa.
- Resolução neutra: a leitura de e-mail devolve só UUID, sem confirmar existência a quem chama, filtra soft-deleted e não filtra banidos (`0080:9-29,84-89`); o e-mail de entrada nunca aparece em erro.
- **0 afirmação de isolamento em produção**: E2 é staging local isolado com e-mails e contas de teste descartáveis, limpeza ao final, sem dados de usuários reais e sem segredo no chat. Prova local E1 não é afirmação de produção.
- Sem log de e-mail, token, `sub` ou segredo em arquivo de spec; nenhuma credencial de smoke registrada aqui.

> ❓ Validação: segurança trata dono, autorização, segredo confinado, trilha, erro nomeado e limite de afirmação? (sim — acima; E2 permanece como pré-condição)

## 14. Decisões humanas pendentes

| ID | Decisão | Dono | Prazo | Impacto se não decidida | Status |
|---|---|---|---|---|---|
| D-01 | Escopo e aceite da fatia 5: `admin-invite-user` para endpoints v1 no control-plane (convite por e-mail mais exclusão do convidado), contrato v1 estável, domínio independente de framework; fora remoção de `supabase/`, produção e recuperação de senha | humano | decidida 2026-12-15 | — | decidida |
| D-02 | Entrega **só backend+contrato** (sem UI de convidar nesta fatia); pendentes existentes provam efeito na tela que já lista convites | humano + engineer | decidida 2026-12-15 | — | decidida |
| D-03 | DELETE em endpoint próprio cancel+delete (trilha `p_actor` + exclusão do usuário no Auth); botão atual da tela migrado para ele; rota só-trilha da fatia 3 fica legada e declarada; retry pós-cancel-parcial completa só o delete, sem duplicar trilha | humano + engineer | decidida 2026-12-15 | — | decidida |
| D-04 | Resolução/registro na reserva B (adapter TS com `p_actor` e locks; port Auth com `service_role` confinado ao backend para invite/delete); híbrida REST e RPCs public com claims descartadas | humano + engineer | decidida 2026-12-15 | — | decidida |
| D-05 | Autorização `super_admin`+MFA por rota (guards, sem MFA-pending); throttle em **memória 10/min/IP pré-auth só no POST** (paridade com a borda); durável em PG descartado nesta fatia | humano + engineer | decidida 2026-12-15 | — | decidida |
| D-06 | Paridade de efeitos contra a borda vigente, roteiro de smoke convidar/excluir e golden | humano + qa-engineer | antes do fechamento | smoke sem roteiro; golden BLOQUEADO sem baseline | aberta — golden BLOQUEADO |
| D-07 | Release alvo e janela de execução | humano | antes do fechamento | métricas sem janela operacional | aberta |
| D-08 | Aprovação formal de §16 e autorização para abrir ADR | humano | decidida 2026-12-15 | — | decidida |

> ❓ Validação: campo sem resposta tem dono e não foi preenchido por inferência? (sim — D-02..D-08 nomeadas com dono e impacto)

## 15. PICCO (Rota B) e gates G1..G7

E1 afirmada no PICCO de 2026-12-15 e registrada em §1; E2 inferida das telas internas e registrada em §1/§4. Contexto, restrições, aceite e intenção de migração também vêm do PICCO. `open_questions` vazio. Decisões em §14 são HITL de produto, não perguntas de re-encoding.

<role>
Migrar uma fatia mantendo o contrato v1 estável e o domínio independente de framework, para permitir substituição futura por Java.
</role>

<task>
Migrar a Edge Function admin-invite-user para endpoints v1 no control-plane Nest (convite por e-mail + exclusão do usuário convidado), fechando a última borda do control plane.
</task>

<context>
Escopo afirmado: fatia 5 = admin-invite-user para o control-plane Nest. Fatos do probe: POST com campo email resolve e convida com service_role, registra a trilha e aplica a cota, devolvendo 200 com identificador e estado, 429 com Retry-After e erro genérico invite-failed sem eco (supabase/functions/admin-invite-user/index.ts:8-17,179-193); DELETE com campo user_id cancela e exclui o usuário no Auth, devolvendo 200 de sucesso. Sem consumidor de frontend hoje: a UI de convidar nunca foi fiada (só comentário em internal-tenants-page.tsx:7); o cancelamento atual da fatia 3 só grava trilha, não exclui usuário do Auth. Fora: remoção de supabase/, produção, recuperação de senha. Arquitetura ratificada (fatias 1-4): adapter TS reserva B, domain puro, public/, contrato v1 ACL, guards super_admin+MFA por sessão (exceto onde SPEC dispuser).
</context>

<constraints>
Sempre: gate fail-closed (operador ativo + MFA); service_role confinado ao backend; contrato v1 strictObject aditivo; erros nomeados sem eco de e-mail nem detalhe do provedor; cota e throttle preservados; trilha com p_actor; TDD com PG/Auth real local; TDD, gates, review APPROVED, QA READY_FOR_P5, merge humano e comentário por gate. Nunca: expor service_role nem e-mail em log ou erro; inventar consumidor de UI sem decisão registrada; tocar migrations legadas; remover lib/supabase; inventar resultado; afirmar isolamento em produção.
</constraints>

<acceptance>
Backend test:run/gate/typecheck/build 0; raiz test:run/typecheck/check:internal 0; endpoints v1 de convite e exclusão com contrato e erros equivalentes; 0 chamada à Edge Function nos caminhos migrados; smoke: convidar e-mail de teste e ver em convites pendentes; excluir com cancelamento mais usuário removido do Auth; cota 429; segundo operador negado; console limpo; golden BLOQUEADO; E2 aberto.
</acceptance>

<open_questions>
</open_questions>

| Gate | Veredito | Base |
|---|---|---|
| G1 — Afirmação | PASS | RF-01..RF-06 e NFR-01..NFR-05 com origem e prioridade em §6; E2 rotulada como inferida em §1 |
| G2 — Evidência | PASS | §4 com fonte e data; ausência de consumidor de frontend declarada como observada |
| G3 — Premissa | PASS | PRE-01..PRE-10 com categoria, teste, critério de parada, origem e status em §5 |
| G4 — Sucesso | PASS | §2 com sinal de rollback mais M1..M10 com baseline, fonte, janela, meta, dono e como medir |
| G5 — Fronteira | PASS | §7 nomeia remoção de `supabase/`, produção, recuperação, `lib/supabase`, migrations, UI sem D-02 e retomada |
| G6 — ADR | parcial — aguarda §16 | DV-01..DV-05 em §8 com guarda; nenhum ADR aberto |
| G7 — Retomada | PASS | diretório `.spec/prd/control-plane-admin-invite-nest/` é novo; PRDs das fatias anteriores e fontes lidos como congelados, não reescritos |

> ❓ Validação: os gates G1..G7 foram percorridos com veredito e base? (sim — tabela acima; G6 fechado por §16 aprovado em 2026-12-15)

## 16. Aprovação [obrigatória]

- **Veredito**: aprovado (HITL humano, 2026-12-15). Autoriza RESEARCH e ADR-INDEX + ADR-001; não autoriza código, merge ou cutover sem os próximos HITL.
- **Data**: 2026-12-15.
- **Decisão aplicada**: D-01 escopo/aceite da fatia 5 (admin-invite-user → control-plane, contrato v1, frontend fiado ou backend+contrato conforme D-02, smoke, suíte verde; fora remoção de `supabase/` e produção).
- **Abertas**: D-02 UI vs só backend, D-03 forma do DELETE/botão, D-04 resolução/registro, D-05 authz+throttle (dependem do RESEARCH); D-06 paridade/smoke/golden BLOQUEADO, D-07 release.
> ❓ Validação: o owner aprovou antes de qualquer ADR? (sim — 2026-12-15)
