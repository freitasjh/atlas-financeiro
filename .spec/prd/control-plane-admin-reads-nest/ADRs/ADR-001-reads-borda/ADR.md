---
status: proposed
date: 2026-12-10
decision-makers: architect (P1) — proposta; aprovação técnica humana pendente
consulted: product-manager (PRD §16 aprovado 2026-12-10, Jira AF-9); orquestrador (D-02..D-05 decididas por HITL 2026-12-10); engineer (RESEARCH.md, parecer técnico anexo, 363 linhas); qa-engineer (D-06 golden BLOQUEADO)
informed: backend-engineer; frontend-engineer; qa-engineer; code-reviewer; security-engineer
confidence: alta (PRD §16 aprovado em 2026-12-10; D-02..D-05 decididas por HITL e registradas em PRD §14 e no brain regras/projetos/atlas-financeiro/control-plane-admin-reads-decisoes; arquitetura ratificada na fatia 1; fontes locais com arquivo:linha); média (P-R1 não validada até o spike S1; destino de reserva congelado para esse caso); baixa (D-06 golden BLOQUEADO; E2 aberto; nenhuma afirmação de isolamento em produção)
prd: .spec/prd/control-plane-admin-reads-nest/PRD.md
origin: RF-01..RF-14; NFR-01..NFR-05; §6; §7; §8; §13; §14 D-02..D-05; §16
approved-by: ""
approved-at: ""
superseded-by: ""
---

# ADR-001 — Leituras admin do control-plane no Nest: endpoints v1 das 13 leituras dentro da fronteira modular Java-ready da fatia 1

> Unidade: 1 ADR = 1 branch planejada = 1 PR futura = 1 revisão humana; merge humano. Branch planejada `adr/control-plane-admin-reads-nest/01-reads-borda`; nenhuma branch real, commit, PR ou merge criado.
> Índice: linha `in-progress` e `unit: adr` por decisão de estado do ledger do orquestrador; este registro permanece `proposed`. `unit: adr` com `in-progress` exige `SPEC.md` e `TASKS.md` do `sdd-compiler` — fora do escopo deste batch; nenhum PASS de gate ADR-01 é reivindicado por este registro.
> PRD §16 aprovado por HITL humano em 2026-12-10 (`PRD.md:327-333`); D-02..D-05 decididas em 2026-12-10 (`PRD.md:280-283`; brain `regras/projetos/atlas-financeiro/control-plane-admin-reads-decisoes`). RESEARCH entregue em `.spec/prd/control-plane-admin-reads-nest/RESEARCH.md` (363 linhas; parecer técnico anexo do engineer, insumo não aprovador). Jira `AF-9` em Development Ready.
> Limitações declaradas: o handoff em `.agents/skills/product-discovery-prd/assets/adr-handoff.md` é o template canônico, sem instância preenchida separada; campos mapeados de PRD/RESEARCH/Brain. Nenhum DSN, número de paridade, provedor ou afirmação de produção é inventado.

## 1. Context and Problem Statement

As 13 leituras admin do control plane continuam no Supabase. A allowlist viva está em `frontend/src/internal/data/internal-client.ts:55-69` (o PICCO citava `:16-30`; posição observada em 2026-12-10 difere, nomes são os mesmos — RESEARCH §2.3.1). O único caminho de leitura das telas é `useInternalRead` (`frontend/src/internal/ui/use-internal-read.ts:26-66`), que chama `readInternalRpc` (`internal-client.ts:171-177`); este exige a sessão Supabase legada via `hasSupabaseSession()` (`:154`) e executa `supabase.rpc` (`:158`). Após a fatia 1 (AF-8), o login do operador é emitido pelo control-plane Nest e não cria sessão Supabase — o furo de 401 em RPC admin já foi registrado como R1 no brain.

As 13 definições SQL vivem nas migrations Supabase e várias têm corpos posteriores que substituem os originais. A versão vigente por RPC é a última redefinição: `admin_list_tenants`/`admin_count_tenants` em `0039:81-219`; `admin_get_tenant` em `0043:21-69`; `admin_list_members` em `0042:78-109`; `list_admin_audit_page` em `0037:132-190`; `admin_get_tenant_billing` em `0060:159-247`; `get_tenant_usage` em `0064:58-165`; `admin_list_tenant_switches` em `0069:216-259`; `admin_usage_series`/`admin_mrr_summary` em `0071:68-207`; `admin_list_pending_invites`/`admin_invite_quota` em `0078:130-152,287-352`; `admin_tenant_onboarding_state` em `0079:81-147` (RESEARCH §2.1, §3; grep confirmou 0 redefinição posterior dos 13 nomes — PRE-04 confirmada por grep, RESEARCH §8).

Os gates legados dependem do JWT Supabase: `auth.uid()` e `auth.jwt()` via `private.is_aal2()` e `is_super_admin()` (`0035:66-82`; `0037:39-99`), e três leituras gravam trilha em `public.admin_audit` com `auth.uid()` — `admin_get_tenant` (`0043:49-51`), `admin_get_tenant_billing` (`0060:179-181`) e `get_tenant_usage` no modo explícito+admin (`0064:98-99`). O papel do app no control plane (`control_plane_app_role`) só tem grants no schema `control_plane` (`backend/migrations/012_control_plane_auth.sql:157-164`); chamar as funções `public` a partir do Nest não reproduz autorização nem trilha por si. `admin_list_tenant_switches` está na allowlist mas não tem consumidor confirmado nas páginas — só allowlist (`internal-client.ts:63`) e tipo gerado (`frontend/src/types/supabase.ts:602`), conferido por grep (RESEARCH §2.1, §3.2).

A arquitetura modular Java-ready já está ratificada na fatia 1: modular monolith por domínio, `domain/` puro -> `application/` -> `adapters/`, `public/` por módulo, port só para externo, contrato v1 como ACL, destino Spring Modulith 2.2.0 (`ADR-001 auth-borda` da fatia 1; brain `arquitetura/projetos/atlas-financeiro/control-plane-arquitetura-java-ready`). Esta fatia não redecide a fronteira: aplica-a às 13 leituras, com o frontend internal fiado (RF-14).

O parecer do engineer (`RESEARCH.md`, 363 linhas) avalia D-02..D-05 com alternativas de custo, acoplamento, testabilidade, segurança e reversibilidade; recomenda tecnicamente, não decide. D-06 (golden) permanece BLOQUEADO sem baseline. O HITL humano decidiu D-02..D-05 em 2026-12-10 (PRD §14); dois destinos de erro ficaram para fechamento neste ADR (`plan-limits-missing`, `first-access-password-change-required`) e a premissa P-R1 (banco do control-plane enxerga `public`/`auth.users`) depende do spike S1 — proposta não executada (RESEARCH §9).

Forças em tensão: (a) paridade literal de forma, ordem, clamp e trilha contra a definição vigente, sem congelar corpo obsoleto; (b) remover a dependência da sessão Supabase sem forjar claims nem alargar grants; (c) manter contrato v1 aditivo `strictObject` sem campo de dono no payload; (d) manter o domínio substituível por Java; (e) não perder a trilha `admin_audit` das 3 leituras auditadas em silêncio; (f) fechar objetivo 13/13 sem inventar consumidor de UI para `admin_list_tenant_switches`; (g) D-06 BLOQUEADO e E2 aberto impedem afirmar paridade golden ou isolamento em produção. Fases distintas desta fatia (escritas, Edge, recuperação) ficam fora e viram decisões próprias.

## 2. Decision Drivers

- 13 nomes na allowlist (`internal-client.ts:55-69`) -> 13 endpoints v1 no control-plane; 13 caminhos por `supabase.rpc` -> 0 (RF-01..RF-14; M1/M2 do PRD).
- Contrato v1 aditivo e `strictObject` sob envelope com `version: 'v1'` e `data`: 0 schema existente editado; campo de dono (`user_id`, `sub`, `tenant_id`) rejeitado com 400 nomeando o campo (NFR-01; M3).
- Paridade contra a última redefinição por RPC — mesmas colunas/chaves, ordem, clamps, defaults e rótulos; `bigint` sem perda de precisão no JSON (M4; RESEARCH §3.1).
- Autorização por `Principal.sub` com papel `super_admin` e MFA verificado no guard; MFA pendente e não-`super_admin` negados com erro nomeado; nenhum 200 indevido (NFR-03; M5; PRE-02).
- Trilha `admin_audit` preservada nas 3 leituras auditadas com ator explícito; nenhuma perda silenciosa (M7; RESEARCH §4.2).
- SQL copiado com cortes mecânicos revisáveis como diff-contra-a-origem; fonte legada continua viva para as 4 escritas, com paridade contínua enquanto existir (RESEARCH §4.2 A; R-R7).
- Domínio puro sem Nest, Drizzle ou SQL; `public/` como única superfície; teste de fronteira verde (NFR-02; M10).
- PSP fora do v1 de billing: 0 consumo nas telas (grep em `frontend/src/internal/**`, RESEARCH §2.3.3/P-R6) e ids de PSP nunca em log ou erro (NFR-03).
- 0 afirmação de isolamento em produção: E2 é staging local; D-06 BLOQUEADO até baseline (NFR-05; PRE-08/PRE-10).

## 3. Considered Options

- **A — escolhida (D-02..D-05):** schema v1 por endpoint sob envelope `version: 'v1'` + `data`, miolo preservando a forma atual; funções SQL estreitas copiadas para `control_plane` com cortes (gate fora, `p_actor` = `Principal.sub`, `EXECUTE` só a `control_plane_app_role` sob `SET LOCAL ROLE`) e trilha `admin_audit` nas 3 leituras; paridade literal com clamp no servidor e `p_tenant` obrigatório em `get_tenant_usage`; `AuthGuard` + `RolesGuard('super_admin')` sem `AllowMfaPending` e erros nomeados.
- **B — envelope composto único / rota única de despacho por nome:** descartada — união discriminada das 13 formas num schema só acopla qualquer mudança às outras 12, enfraquece `strictObject` por endpoint (campo extra só após o dispatch) e espelha o acoplamento RPC dentro do v1; reversão depois de consumidores fiados vira refactor de contrato inteiro (RESEARCH §4.1 B).
- **C — reimplementação TS das 13 consultas no adapter (SQL cru/Drizzle):** descartada como caminho primário — custo alto e deriva silenciosa em escape de LIKE/trgm, CTE de convites, `jsonb_agg` ordenado e janela SP de usage; forma de fio passa a depender de conversão TS em 13 lugares (`bigint`->string, `Date`, `char`). Mantida como **reserva congelada**: se o spike S1 refutar P-R1, este ADR manda para C sem redecisão (ver §11 Q-01).
- **D — chamar a função `public` legada direto do Nest, semeando claims por `set_config`:** descartada — forjar `sub`/`aal` dentro do próprio processo apaga a fronteira que o guard Nest criou, torna o ator da trilha auto-declarado e acopla o control-plane eternamente ao schema `auth`/`public` que a migração quer deixar; custo baixo para subir, dívida ativa para sustentar (RESEARCH §4.2 C).
- **E — manter `p_tenant` null em `get_tenant_usage` com semântica nova no adapter:** descartada — o modo null legado resolve o tenant gravável do chamador (`0064:88-92`); o operador não é membro de tenant nenhum, então null preservado seria conjunto vazio eternizado em teste e ambíguo no contrato; afrouxar depois é aditivo (RESEARCH §4.3 B).
- **F — redesenhar contratos com constraints no Zod e paginação uniforme:** descartada — muda comportamento observável sem baseline (D-06 BLOQUEADO), força mudança nas telas e inventa `limit`/`offset` onde hoje não há (#4 membros sem paginação, #6 cap fixo 50) (RESEARCH §4.3 C).
- **G — autorização rechecada dentro de cada caso de uso:** descartada — repete papel+MFA em 13 use cases (ou base class nova); 1 esquecimento = 200 indevido; a matriz de negação precisa ser provada 13 vezes em vez de uma no guard (RESEARCH §4.4 B).
- **H — manter o gate legado dentro da função copiada:** descartada — `is_admin()` lê `auth.uid()`/`profiles` e falha fechado para o token do control-plane, ou abre se as claims forem forjadas; inviável sem a alternativa D (RESEARCH §4.4 C).

A única combinação que entrega paridade revisável, ator explícito não forjável e contrato v1 por endpoint sem reintroduzir sessão Supabase é A; C fica como reserva condicionada ao spike, não como preferência.

## 4. Decision Outcome

Adotamos A porque ela fecha os 13 caminhos no contrato v1 aditivo preservando a forma que as telas já consomem, com autorização decidida uma vez no guard e SQL revisável como diff-contra-a-origem — sem forjar claims, sem alargar grant para `public` e sem perder a trilha das 3 leituras auditadas.

| # | Decisão congelada | Fonte | Alternativa rejeitada e motivo |
|---|---|---|---|
| 1 | D-02: um schema `strictObject` de request e um de resposta por endpoint, sob envelope com `version: 'v1'` e `data`; o miolo de `data` preserva a forma atual (array para TABLE, objeto para jsonb de billing/MRR, escalar para contagem e cota); PSP de `admin_get_tenant_billing` **excluído** do v1; client mapeia os 13 nomes antigos para 13 rotas v1 e desempacota `data`, mantendo `readInternalRpc`/`INTERNAL_READ_RPCS` estáveis | D-02 decidida 2026-12-10 (PRD §14; RESEARCH §4.1 A); RF-01..RF-14; NFR-01 | Envelope composto único/rota de despacho: acoplamento alto, `strictObject` enfraquecido, reversão difícil (RESEARCH §4.1 B) |
| 2 | D-03: cada leitura vira função SQL estreita no schema `control_plane` com o corpo vigente e três cortes mecânicos: (i) gate legado removido da função — autoriza o guard Nest; (ii) `auth.uid()` substituído por parâmetro `p_actor` semeado pelo adapter a partir de `Principal.sub`, nunca do payload; (iii) `EXECUTE` revogado de todos e concedido só a `control_plane_app_role`, executada sob `SET LOCAL ROLE`. Auxiliares chamadas pelo corpo são copiadas junto ou substituídas por expressão equivalente com o mesmo texto. Trilha `admin_audit` preservada com `p_actor` nas 3 leituras auditadas: `admin_get_tenant`, `admin_get_tenant_billing` e `get_tenant_usage` (modo explícito) | D-03 decidida 2026-12-10 (PRD §14; RESEARCH §4.2 A); M7; `0043:49-51`; `0060:179-181`; `0064:98-99` | D (legada com claims forjadas): segurança ruim e acoplamento máximo ao `auth` legável. C (TS no adapter): reserva congelada se S1 refutar P-R1 |
| 3 | D-04: paridade literal por RPC conforme matriz RESEARCH §3.1 — parâmetros, defaults, clamps, whitelists, ordenação e caps; clamp aplicado no servidor (schema aceita inteiro, SQL/adapter corta), não rejeitado por 400; whitelists (sort, status, ação de auditoria, faixa de competências) viram 400 com o rótulo vigente; sem paginação inventada onde hoje não há; `get_tenant_usage` exige `p_tenant` no v1 (ausente = 400 nomeado) | D-04 decidida 2026-12-10 (PRD §14; RESEARCH §4.3 A); RF-07; `0064:88-109` | E (null preservado): semântica de operador vazia e enganosa. F (redesenho): quebra paridade observável sem baseline |
| 4 | D-05: por rota, `AuthGuard` + `RolesGuard('super_admin')`, sem `AllowMfaPending`; caso de uso recebe `Principal.sub` já autorizado. Erros nomeados: 401 `operator-unauthenticated`; 403 `operator-mfa-required`; 403 `operator-not-admin`; 404 `tenant-not-found` sem ecoar id/PII; 400 `tenant-sort-invalid`, `tenant-status-invalid`, `tenant-audit-action-invalid`, `usage-range-invalid`; 400 nomeando campo extra/de dono; **`plan-limits-missing` = 500 nomeado**; `tenant-not-member`/`not-authenticated` sem equivalente no v1 de operador | D-05 decidida 2026-12-10 (PRD §14; RESEARCH §4.4 A); NFR-03; M5/M6 | G (auth no use case): repetição por 13 casos. H (gate na função): inviável sem forjar claims |
| 5 | Fecha D-05: **`plan-limits-missing` é 500 nomeado** — ausência de linhas em `plan_limits` é invariante de dados do servidor quebrada, não erro nem conflito do operador; 409 sugeriria ação do cliente sobre o próprio pedido, o que não se aplica. **`first-access-password-change-required` some com o gate nesta fatia, sem equivalente novo** — não há coluna correspondente em `control_plane.operators` (`012:27-35`) e nenhum conceito novo é inventado aqui; se a regra voltar, será fatia própria com ADR próprio | RESEARCH §4.4 (tabela de erros, destino HITL); `0064:125-127`; `0037:89-91`; fecha a pendência nomeada em PRD §14 D-05 | 409 para `plan-limits-missing`: rótulo de conflito do cliente sobre falha de dados do servidor. Manter `first-access-*`: exigiria coluna/conceito novo fora do escopo aprovado |
| 6 | **Incluir o endpoint v1 de `admin_list_tenant_switches`** apesar de 0 consumidor confirmado nas páginas: fecha o objetivo 13/13 (PRD §2/M1, RF-08) com custo de uma rota fina sobre a cópia SQL dos cortes de D-03, coberto por teste de contrato direto. Nenhuma tela nova é criada para justificar o endpoint; consumidor de UI é pergunta aberta com dono (§11) | PRD RF-08; RESEARCH §2.1/§3.2/§5; objetivo §2 do PRD | Excluir switches do v1: objetivo 13/13 falso, allowlist e endpoint divergem, e um consumidor futuro pagaria migração avulsa |
| 7 | **Destino condicionado ao spike S1:** se S1 refutar P-R1 (banco do control-plane não enxerga `public`/`auth.users`/`private`), a fatia aplica a reserva C (reimplementação TS no adapter) **sem redecidir** — este ADR já é a decisão para os dois ramos; o resultado de S1 é registrado como evidência, não como nova escolha arquitetural | D-03 decidida condicionada (PRD §14); RESEARCH §4.2/§9 S1; R-R1 | Redecidir após S1: reabriria alternativa já comparada e atrasaria a fatia sem ganho de informação |

As sete linhas são facetas de uma única decisão de borda desta fatia — endpoints v1 das 13 leituras dentro da arquitetura ratificada na fatia 1 — aplicadas num único cutover; não são fases distintas. Mudança em contrato, SQL, gate ou erros nomeados exige novo ADR com `superseded-by`, não edição deste registro.

## 5. Consequences

- Good, because os 13 caminhos saem da sessão Supabase legada e passam pelo token do operador, com 0 `supabase.rpc` nos caminhos migrados e `readInternalRpc`/`INTERNAL_READ_RPCS` preservados para as páginas.
- Good, because a paridade é SQL contra SQL: mesma fixture, mesma ordem, clamp e `jsonb_agg` por construção, revisável como diff-contra-a-origem item a item.
- Good, because o ator da trilha e da cota de convites passa a ser `Principal.sub` explícito — nunca auto-declarado por claim forjada nem nulo por `auth.uid()` fora do PostgREST.
- Good, because autorização é decidida uma vez no guard (`super_admin` + MFA da sessão), com matriz 2 donos testável: `super_admin`+MFA -> 200; sem papel ou MFA pendente -> 403 nomeado.
- Good, because o contrato v1 por endpoint isola mudanças: trocar a forma de uma leitura não toca as outras 12, e PSP sai do v1 sem tocar a tela que nunca o consumiu.
- Good, because `p_tenant` obrigatório em `get_tenant_usage` elimina a dupla semântica null/explícito em vez de simulá-la no adapter.
- Bad, because manter duas cópias vivas (legada em `public` para as 4 escritas e copiada em `control_plane`) exige teste de paridade contínuo enquanto a legada existir; redefinição futura na legada diverge da cópia em silêncio se o teste não rodar (R-R7).
- Bad, because D-03/A depende de P-R1 não validada: se o banco do control-plane não enxergar `public`/`auth.users`, o custo real sobe para a reserva C, com reescrita das 13 consultas e IT com banco real para provar paridade.
- Bad, because `bigint`, `date`/`timestamptz` e `char(11/14)` mudam de forma entre PostgREST e driver `pg` (P-R4/P-R5, inferência não verificada): sem regra explícita de conversão no adapter, centavos e contagens derivam em silêncio.
- Bad, because `admin_get_tenant` devolve documento cru e a busca de tenants predicam sobre e-mail do owner em `auth.users` (`0039:147,201-205`): a paridade de SQL não resolve o risco de PII em log/erro — mitigação é disciplina de erro nomeado e mascaramento na tela, não o schema.
- Bad, because `admin_mrr_summary` ignora a competência nas somas (`0071:165-184`): preservar é paridade, mas o endpoint v1 passa a congelar uma semântica que leitores futuros podem tomar por filtro aplicado; corrigir seria mudança de regra fora desta decisão.
- Bad, because `unit: adr` com `in-progress` exige `SPEC.md` e `TASKS.md` do `sdd-compiler`; até lá o gate ADR-01 não pode ser promovido a PASS.
- Bad, because D-06 golden está BLOQUEADO e E2 aberto: nenhuma paridade com baseline e nenhuma afirmação de isolamento em produção é sustentável nesta fatia.
- Bad, because `admin_list_tenant_switches` entra sem tela: o smoke de páginas não o exercita, e sem teste de contrato direto dedicado ele vira endpoint morto com custo de manutenção.

## 6. Pros and Cons of the Options

### Schema por endpoint sob envelope v1 (A, escolhida)

- Good, because cada tela consome só o seu schema `strictObject`; campo de dono é rejeitado por construção nomeando o campo, e excluir PSP de billing é decisão de schema visível.
- Bad, because são 13 pares request/response e 13 rotas finas para manter, com mapeamento nome-antigo -> rota no client.

### Envelope composto único com despacho por nome (B, descartada)

- Good, because o número de rotas é menor e espelha a allowlist atual de uma vez.
- Bad, because acopla as 13 formas num schema só, enfraquece o `strictObject` por endpoint e torna a reversão um refactor de contrato inteiro.

### Funções SQL copiadas para control_plane com p_actor (A em D-03, escolhida)

- Good, because a paridade vira comparação SQL-contra-SQL e o diff-contra-a-origem expõe qualquer desvio de ordem, clamp ou forma.
- Bad, because depende de P-R1 e mantém duas cópias vivas enquanto a legada servir às 4 escritas; trocar para TS depois é reescrever adapters.

### Reimplementação TS no adapter (C, reserva congelada)

- Good, because depois de pronta a troca de adapter é localizada e o SQL dispensável vive só no adapter.
- Bad, because reescrever 13 corpos estáveis compra tipagem cosmética com custo alto e muitas chances de deriva silenciosa antes de validada.

### Chamar a função public legada com claims semeadas (D, descartada)

- Good, because é o caminho mais barato para subir.
- Bad, because forja identidade dentro do processo, mantém acoplamento máximo ao legado e entrega segurança pior que a do guard que o Nest acabou de criar.

### Paridade literal com p_tenant obrigatório (A em D-04, escolhida)

- Good, because a matriz §3.1 do RESEARCH já é a especificação testável e afrouxar `p_tenant` depois é aditivo.
- Bad, because quem comparar assinaturas verá um parâmetro legado virar obrigatório — divergência visível que exige registro, não silêncio.

### Guards por rota sem AllowMfaPending (A em D-05, escolhida)

- Good, because compõe peças da fatia 1, falha fechado no guard e a matriz de negação se prova uma vez, não 13.
- Bad, because o corpo do 403 da fatia 1 é cru (`roles.guard.ts:25-27`): o módulo novo precisa de filtro de erro nomeado próprio.

### Autorização dentro do caso de uso (G, descartada)

- Good, because o teste unitário por caso de uso é fino.
- Bad, because regra de borda entra no domínio/application e um esquecimento em 1 dos 13 casos vira 200 indevido.

## 7. Confirmation

Nenhum comando de teste, smoke, gate de código, spike ou consulta a banco é reivindicado como executado neste ADR. São critérios executáveis para a fatia:

- Forma: `node .agents/skills/adr-authoring/scripts/check-adr.mjs .spec/prd/control-plane-admin-reads-nest/ADRs/ADR-001-reads-borda/ADR.md` ⇒ 37/37 de presença e forma; não prova semântica.
- Ledger: `runPrdChecks` canônico (`.opencode/plugins/lib/prd-adr-pipeline/checks.mjs`) ⇒ PRD-01 PASS e ADR-02 PASS; ADR-01 só PASSA com `SPEC.md` e `TASKS.md` no diretório do ADR, artefatos do `sdd-compiler` fora deste batch.
- Contrato: `grep -n strictObject backend/libs/shared-contracts/src/v1/index.ts` mostra os 13 acréscimos aditivos sob envelope `version: 'v1'`; payload com `user_id`, `sub` ou `tenant_id` recebe 400 nomeando o campo; resposta de billing sem nenhuma chave PSP.
- Cortes SQL: cópias em `control_plane` sem ocorrências de `auth.uid()` nem `auth.jwt()` (grep de aceite = 0); gate legado ausente das cópias; `EXECUTE` apenas a `control_plane_app_role`; adapter chama sob `SET LOCAL ROLE` com `p_actor` = `Principal.sub`.
- Paridade por RPC: tabela de paridade contra a definição vigente (colunas/chaves, ordem, clamp, default, cap 50 de faturas, 5 linhas fixas de usage, 12 competências default e máximo 24 em series) executada com fixture de staging local descartável; `bigint` conferido sem perda (centavos grandes, inclusive acima de 2^31 em desenho de fixture).
- Trilha: após cada uma das 3 leituras auditadas pelo endpoint, exatamente 1 linha nova em `admin_audit` de ação `internal_admin_read` com ator = `Principal.sub` do operador de teste; nenhuma leitura não auditada grava trilha nova.
- Autorização (2 donos): operador A `super_admin` + MFA -> 200 nas 13 rotas; operador B sem papel -> 403 `operator-not-admin`; MFA pendente -> 403 `operator-mfa-required`; sem Bearer -> 401 `operator-unauthenticated`. `plan-limits-missing` exercitado com tenant sem linhas em `plan_limits` -> 500 nomeado, sem PII.
- Spike S1 executado e registrado antes da implementação de D-03/A: catálogo visível à conexão do control-plane e comportamento de `auth.uid()` fora do PostgREST em staging local. Se P-R1 refutar, a implementação segue a reserva C deste ADR sem nova decisão.
- `admin_list_tenant_switches`: teste de contrato direto (clamp 1..100, ordem `switched_at` DESC/`id` DESC) verde, ainda que nenhuma página o exercite.
- Fronteira: `grep` no `domain/` do módulo novo sem `@nestjs`, Drizzle, `pg` ou SQL = 0; módulo importa de outro só `public/`; teste de fronteira verde.
- Frontend: `grep -rn supabase frontend/src/internal/` revisado mostra 0 `supabase.rpc` nos 13 caminhos de leitura, com as 4 escritas e a recuperação ainda pinadas; smoke das páginas internal em browser real, 0 401 em página limpa, console limpo, 375/1280.
- Segurança e escopo: mensagens de erro e logs sem documento, e-mail, token, `sub` ou id PSP; `git diff` sem as 4 escritas, Edge Functions, recuperação, `lib/supabase`, migrations legadas ou config de produção; 0 afirmação de isolamento em produção.

## 8. Implicações para desenvolvimento

- depende-de: ADR-001 auth-borda da fatia 1 (`.spec/prd/control-plane-auth-nest/ADRs/ADR-001-auth-borda/ADR.md`) — fronteira modular, `AuthGuard`/`RolesGuard`/`Principal` em `backend/apps/control-plane/src/auth/`, envelope v1 e `control_plane_app_role` sob `SET LOCAL ROLE` (`database/control-plane-app-role.ts:10-31`); PRD `.spec/prd/control-plane-admin-reads-nest/PRD.md` §16 aprovado em 2026-12-10 (`PRD.md:327-333`); D-02..D-05 decididas em 2026-12-10 (`PRD.md:280-283`); RESEARCH (363 linhas) com inventário §3 e matriz §3.1; definições vigentes em migrations `0037`..`0079` citadas em §1 (sempre a última redefinição); spike S1 antes de implementar D-03/A; fixture de staging local para paridade (D-06 segue BLOQUEADO como golden formal).
- Interface congelada: as 13 leituras são endpoints v1 no control-plane sob envelope com `version: 'v1'` e `data`, cada um com schema `strictObject` próprio aditivo e miolo na forma atual (array/objeto/escalar); `admin_get_tenant_billing` sem chaves PSP no v1; `get_tenant_usage` exige `p_tenant`; clamps 1..100/`offset` >= 0 aplicados no servidor; whitelists respondem 400 com o rótulo vigente; autorização só por `AuthGuard` + `RolesGuard('super_admin')` sem `AllowMfaPending`, dono exclusivamente `Principal.sub`, nenhum campo de dono no payload; erros nomeados conforme §4 linhas 4–5, com `plan-limits-missing` em 500 nomeado e sem equivalente para `first-access-password-change-required` nesta fatia; funções copiadas em `control_plane` sem gate legado, com `p_actor` do token e `EXECUTE` só a `control_plane_app_role` — ou, se S1 refutar P-R1, reserva C (TS no adapter) com a mesma interface externa; trilha `admin_audit` com ator explícito nas 3 leituras auditadas; `domain/` puro sem Nest/Drizzle/SQL e `public/` como única superfície. Qualquer mudança de contrato, SQL, gate, erro nomeado ou destino de S1 exige novo ADR com `superseded-by`.
- Dev respeitar: copiar sempre a partir da última redefinição vigente de cada RPC, marcando a migration de origem no comentário da cópia; aplicar os três cortes de D-03 de forma mecânica e grep-limpa (`auth.uid`/`auth.jwt` = 0 nas cópias); semear `p_actor` somente de `Principal.sub` no adapter; manter paridade de clamp/default/ordem/cap sem inventar paginação onde hoje não há; validar regra de conversão de `bigint`/`date`/`char` no adapter com fixture (P-R4/P-R5, spikes S2); nunca aceitar dono do payload nem ecoar id/PII em 404; nunca logar documento, e-mail, token, `sub` ou id PSP; preservar `INTERNAL_READ_RPCS`, `readInternalRpc` e os tipos de tela, mapeando nomes no client; incluir `admin_list_tenant_switches` com teste de contrato direto; rodar S1 antes de implementar D-03/A e registrar o resultado; não afirmar paridade golden nem isolamento em produção.
- Fora desta decisão: as 4 escritas admin (`admin_override_subscription`, `admin_register_override`, `admin_cancel_invite`, `admin_repair_tenant_onboarding`); Edge Functions `admin-invite-user`, `verify-operator`, `mfa-recovery-codes`; recuperação de MFA/senha; remoção de `supabase/`, `lib/supabase` ou `@supabase/supabase-js` antes de 0 referências; tenant/quota/billing/PSP como domínio, webhooks e provisionamento; edição das migrations legadas `0001`..`0101` e `001`..`012`; redesenho das páginas internal; `SPEC.md`, `TASKS.md`, código, branch real, commit, PR, merge, config/grant de produção e escrita em Jira; D-06 golden formal, D-07 release e E2.

## 9. Rastreabilidade

- PRD: `.spec/prd/control-plane-admin-reads-nest/PRD.md` — `prd-id: control-plane-admin-reads-nest`, §16 aprovado em 2026-12-10 (`PRD.md:327-333`); RESEARCH entregue em `.spec/prd/control-plane-admin-reads-nest/RESEARCH.md` (363 linhas).
- PRD §16: aprovado por HITL humano em 2026-12-10; autoriza RESEARCH e ADR-INDEX + ADR-001, não código, merge ou cutover sem os próximos HITL (`PRD.md:329`). D-02..D-05 marcadas como decididas em `PRD.md:280-283` e registradas no brain `regras/projetos/atlas-financeiro/control-plane-admin-reads-decisoes`; D-06/D-07 seguem com dono.
- Handoff: `.agents/skills/product-discovery-prd/assets/adr-handoff.md` é o template canônico; campos mapeados de `PRD.md` §6/§7/§8/§13/§14/§16 e de `RESEARCH.md` §0/§2/§3/§4/§5/§7/§8/§9/§11/§12. Não há instância preenchida separada neste ciclo — limitação declarada, não substituída por palpite.
- Requisito ou seção de origem: RF-01..RF-14 e NFR-01..NFR-05 (`PRD.md:115-133`); PRE-01..PRE-10 (`PRD.md:94-105`); §7 (`PRD.md:141-152`); §13 (`PRD.md:264-273`); §14 D-02..D-05 (`PRD.md:280-283`); §16 (`PRD.md:327-333`); RESEARCH §4.1..§4.4 (pareceres), §3.1 (matriz de paridade), §9 (S1).
- Parecer técnico: `RESEARCH.md` §0 (síntese, viabilidade condicionada a P-R1), §3 (inventário das 13), §4 (alternativas por decisão), §5 (D-06 BLOQUEADO), §7 (riscos R-R1..R-R9), §8 (PRE/P-R), §9 (spikes propostos não executados), §12 (handoff). Parecer é insumo, não aprovação.
- Jira: `AF-9` (História; Development Ready conforme registro do ciclo); nenhuma escrita em Jira neste batch.
- Brain: `regras/projetos/atlas-financeiro/control-plane-admin-reads-decisoes` (D-02..D-05 por HITL); `arquitetura/projetos/atlas-financeiro/control-plane-arquitetura-java-ready` e `regras/projetos/atlas-financeiro/control-plane-auth-ciclo` via RESEARCH §2.2 (fronteira herdada da fatia 1).
- Branch planejada: `adr/control-plane-admin-reads-nest/01-reads-borda`; índice com `merge: —`.

## 10. Desvio do PRD

| ID | O que desvia do PRD | Motivo | Aprovação | Guarda |
|---|---|---|---|---|
| DV-01 | Fonte das 13 leituras passa de Supabase (`supabase.rpc`) para endpoints v1 no Nest | Decisão humana D-01 de 2026-12-06/07; sessão legada não criada pelo login novo (`internal-client.ts:151-169`) | D-01 decidida por humano e §16 aprovado em 2026-12-10 (`PRD.md:279,329-333`) | Contrato v1 validado, paridade §3.1 e smoke de páginas (checklist PRD §12) |
| DV-02 | Autorização passa dos gates SQL legados (`auth.uid()`/`aal2`) para guard do control-plane por `Principal.sub` | O token do control-plane não carrega claims Supabase; manter o gate exigiria forjar identidade (alternativa D descartada) | D-05 decidida por humano + engineer em 2026-12-10 (`PRD.md:283`) | Matriz 2 donos: 200 só para `super_admin`+MFA; 403 nomeado nos demais casos |
| DV-03 | SQL vive em funções copiadas no schema `control_plane` (ou reserva TS no adapter se S1 refutar P-R1) em vez de funções `public` | `control_plane_app_role` sem grants em `public` (`012:157-164`); P-R1 não validada até S1 | D-03 decidida condicionada por humano + engineer em 2026-12-10 (`PRD.md:281`) | Cortes mecânicos com grep de aceite; destino de reserva congelado em §4 linha 7 sem redecisão |
| DV-04 | Trilha `admin_audit` muda de produtor: ator passa de `auth.uid()` para `p_actor` = `Principal.sub` | Sem JWT Supabase no caminho novo, o ator legado seria nulo; perda silenciosa é proibida por M7 | D-03 decidida por humano + engineer em 2026-12-10 (`PRD.md:281`) | Fixture confere 1 linha `internal_admin_read` por leitura auditada com o ator de teste |
| DV-05 | `admin_get_tenant_billing` exclui ids PSP que a SQL legada devolve no jsonb | 0 consumo nas telas por grep (RESEARCH §2.3.3); ids de PSP são dado sensível sem uso no v1 | D-02 decidida por humano + engineer em 2026-12-10 (`PRD.md:280`) | Schema v1 de billing sem chaves PSP; grep de aceite na resposta |
| DV-06 | `get_tenant_usage` exige `p_tenant` no v1; `plan-limits-missing` vira 500 nomeado; `first-access-*` some sem equivalente | Operador não é membro de tenant (modo null sem sentido); ausência de `plan_limits` é falha de dados do servidor; sem coluna de primeiro acesso no control-plane | D-04/D-05 decididas em 2026-12-10 (`PRD.md:282-283`); destinos de erro fechados neste ADR (§4 linha 5) | Testes nomeados por caso; afrouxar `p_tenant` depois é aditivo |

A redação do §16 lista D-02..D-05 como abertas enquanto §14 e o brain as registram decididas em 2026-12-10; a divergência é registrada aqui e no ledger do índice, sem edição do PRD (vale §14 + brain + §16 como autorização de abertura).

## 11. Perguntas abertas

| ID | Pergunta | Dono | Prazo |
|---|---|---|---|
| Q-01 | Spike S1: a conexão do control-plane enxerga `public`/`auth.users`/`private` (P-R1/P-R2) e `auth.uid()` fora do PostgREST devolve nulo sem levantar (P-R3)? Critério: listagem de catálogo em staging local + `SELECT` puro pós-`SET LOCAL ROLE`, só leitura. Se P-R1 falso, aplica-se a reserva C congelada em §4 linha 7, sem redecisão | engineer | antes de implementar D-03/A (antes da SPEC fechar custo) |
| Q-02 | Spikes S2/S3: forma real de `bigint`/`date`/`timestamptz`/`char(11)` via driver `pg` (P-R4/P-R5) e custo real de copiar 13 corpos com fixture mínima de 1 tenant + 1 fatura | engineer | dentro da fatia, antes do aceite de paridade |
| Q-03 | Existe consumidor de UI futuro para `admin_list_tenant_switches`? Endpoint entra agora por decisão (§4 linha 6); quem consome, quando, e o smoke passa a exercitá-lo pela tela? | product-manager | antes do fechamento da fatia |
| Q-04 | Nomes finais dos erros nomeados v1 além dos já congelados em §4 (ex.: 400 para `p_tenant` ausente em `get_tenant_usage`)? Os rótulos legados mapeados estão congelados; qualquer nome novo exige registro aqui | backend-engineer + engineer | antes da SPEC |
| Q-05 | Fixture de paridade/golden e roteiro de smoke das páginas internal (D-06 BLOQUEADO, incl. trilha §7 e matriz 2 donos)? | qa-engineer + humano | antes do fechamento da fatia |
| Q-06 | Release alvo e janela operacional do smoke na tela, 375/1280 (D-07)? | humano | antes do fechamento |
| Q-07 | Executar E2 para permitir qualquer afirmação de isolamento em produção? | humano + ops | fora desta fatia; 0 afirmação até lá |
| Q-08 | Gerar `SPEC.md` e `TASKS.md` no diretório do ADR para `unit: adr` com `in-progress`, e reconciliar a redação do §16 com §14/brain? | sdd-compiler; redação: product-manager | antes do gate ADR-01 e do merge |
| Q-09 | Revisar este rascunho e promover `status` por aprovação técnica humana observável? | arquiteto decisor / humano | antes do merge |

## 12. More Information

Tabela decisão -> fonte (busca literal do pedido no brain + leitura integral dos hits que sustentam a decisão; snippet não é fonte):

| Decisão | Camada/escopo/caminho |
|---|---|
| D-02..D-05 decididas por HITL em 2026-12-10; D-06 BLOQUEADO; origem RESEARCH 363 linhas | `regras/projetos/atlas-financeiro/control-plane-admin-reads-decisoes` |
| Sessão de RESEARCH da fatia 2 (estado e próximos passos) | `sessoes/atlas-financeiro/2026-12-10-control-plane-admin-reads-research` |
| Fronteira modular herdada (domain puro, public, port só externo, v1 como ACL) | Fatia 1: `.spec/prd/control-plane-auth-nest/ADRs/ADR-001-auth-borda/ADR.md` e brain `arquitetura/projetos/atlas-financeiro/control-plane-arquitetura-java-ready` |
| Forma e campos do ADR | `.agents/skills/adr-authoring/assets/adr-template.md`; `.agents/skills/adr-authoring/scripts/check-adr.mjs` |
| Convenção local de 15 seções e ledger | `.spec/prd/control-plane-auth-nest/ADR-INDEX.md`; `.spec/prd/control-plane-auth-nest/ADRs/ADR-001-auth-borda/ADR.md` |

Divergências do RESEARCH registradas (não silenciosas): allowlist viva em `internal-client.ts:55-69` vs `:16-30` do PICCO; dependência permanente da versão vigente — corpos posteriores substituem os de origem, e paridade/cópia valem sempre contra a última redefinição; billing entrega ids PSP que o tipo de tela não declara e nenhuma página consome (excluídos do v1 por D-02); cabeçalho do PRD (§1) desatualizado frente ao §16 aprovado; `admin_mrr_summary` não filtra somas pela competência devolvida (preservado como paridade).

Fontes externas: nenhuma recomendação nova de biblioteca, API ou padrão é feita neste ADR — o stack (Nest, Zod, `pg`) já está instalado no destino e a direção Java (Spring Modulith 2.2.0 como destino) foi ratificada na fatia 1 com fonte oficial consultada naquele ciclo (2026-12-06, registrada no ADR-001 da fatia 1). Afirmações sem fonte local estão rotuladas inferência: comportamento de `auth.uid()` fora do PostgREST (P-R3) e tipos do driver `pg` para `bigint`/`date`/`char` (P-R4/P-R5) — alvos dos spikes S1/S2, nenhum resultado afirmado.

Limitações declaradas: handoff sem instância preenchida separada; `check-adr.mjs` verifica só forma; `runPrdChecks` é checagem estrutural, não prova de gate semântico; spikes S1..S3 propostos e não executados; nenhum teste, smoke, spike, branch, commit, PR, merge ou escrita em Jira é reivindicado.

Forma medida neste batch: `node .agents/skills/adr-authoring/scripts/check-adr.mjs` sobre este arquivo ⇒ 37/37 verificações de forma. `runPrdChecks` na cópia canônica `.opencode/plugins/lib/prd-adr-pipeline/checks.mjs` ⇒ PRD-01 PASS, ADR-02 PASS; ADR-01 FAIL por `unit=adr` sem `SPEC.md`/`TASKS.md` no diretório do ADR (artefatos do `sdd-compiler` fora deste batch) e por `RESEARCH.md` com 0 fontes no critério do checker (mínimo 2) — pré-existente ao batch, RESEARCH fora do escopo de escrita desta decisão, registrado sem correção aqui.

## 13. Segurança, dados e DDL

Dono exclusivamente de `Principal.sub` via `AuthGuard`; nenhum `user_id`, `sub` ou `tenant_id` entra no request. `strictObject` rejeita campo extra nomeando-o. Autorização só no guard (`super_admin` + MFA da sessão), sem `AllowMfaPending` nas 13 rotas; o ator passado ao SQL (`p_actor`) é semeado pelo adapter a partir do `Principal`, nunca do payload — forjar claims Supabase por `set_config` está expressamente fora (alternativa D descartada). Falha fecha em erro nomeado sem PII: nenhuma mensagem ou log devolve documento, e-mail, token, `sub`, segredo ou id PSP (NFR-03).

Dados sensíveis por construção: `admin_get_tenant` devolve documento cru (a tela mascara — paridade preservada, reforço de log proibido); busca de tenants predica sobre e-mail do owner em `auth.users` (pertence à cópia SQL, nunca a log); billing v1 sem ids PSP; convites pendentes sem e-mail/nome por desenho da consulta vigente. Trilha: as 3 leituras auditadas gravam `admin_audit` com `p_actor`; qualquer outra mudança de produtor é desvio registrado (§10), nunca perda silenciosa.

DDL: funções novas no schema `control_plane`, `EXECUTE` só a `control_plane_app_role`, chamadas sob `SET LOCAL ROLE` como hoje (`012:157-164`; `control-plane-app-role.ts:10-31`). A migration concreta, o texto das cópias e eventuais grants auxiliares sobre `public`/`auth` necessários à cópia são artefato da SPEC/implementação, condicionados ao spike S1; nenhum DSN, grant de produção ou credencial é inventado aqui. Se S1 exigir acesso mais amplo que o aprovado em D-03, isso é desvio novo — não consequência silenciosa.

E2 permanece aberto: staging local isolado, contas descartáveis, limpeza ao final. Este ADR não afirma isolamento em produção, não escreve policy, grant ou config de produção e não reivindica resultado de teste, spike ou smoke.

## 14. Rollback

Da decisão, antes do HITL: remover a linha 1 de `ADR-INDEX.md` e este diretório; nenhum código, migration, config, estado, branch, commit, PR, merge ou Jira foi tocado.

Da fatia, após implementação: rollback aditivo — desativar as rotas novas e devolver `readInternalRpc` à fiação legada `supabase.rpc` sem deletar módulo, contrato, client HTTP ou migration nova; não apagar `supabase/` antes de 0 referências; sem `DROP`, `DELETE`, backfill ou corte de dados. Sinais de aborto (PRD §2): divergência de coluna/chave/ordem/clamp/default/trilha contra a definição vigente; 401 persistente após 1 refresh de `internalFetch`; `supabase.rpc` remanescente em um dos 13 caminhos; 403 para `super_admin` autenticado ou 200 para não-`super_admin`; console sujo ou quebra em 375/1280. Prazo: imediato, durante o smoke de fechamento, antes do PR.

Se S1 refutar P-R1 no meio da implementação de D-03/A: parar a cópia SQL, aplicar a reserva C congelada (§4 linha 7) — não é rollback da decisão, é o segundo ramo dela. Reverter não restaura sessão Supabase nem trilha histórica já gravada com `p_actor`.

## 15. Handoff

Objetivo: registrar a decisão arquitetural da fatia 2 (`control-plane-admin-reads-nest`, AF-9) — endpoints v1 das 13 leituras admin dentro da arquitetura modular Java-ready ratificada na fatia 1. Decisões congeladas: D-02 schema por endpoint sob envelope `version: 'v1'` + `data` com miolo preservado e PSP de billing excluído; D-03 funções SQL copiadas para `control_plane` com cortes (`p_actor` = `Principal.sub`, `EXECUTE` só a `control_plane_app_role` sob `SET LOCAL ROLE`), trilha `admin_audit` nas 3 leituras e claims forjadas descartadas; D-04 paridade literal com clamp no servidor e `p_tenant` obrigatório em `get_tenant_usage`; D-05 guards `super_admin`+MFA sem `AllowMfaPending`, com `plan-limits-missing` fechado como 500 nomeado e `first-access-password-change-required` removido sem equivalente nesta fatia. Origem: PRD §14/§16, RESEARCH (363 linhas), brain e Jira `AF-9`.

Paramos em ADR + índice; sem `SPEC.md`, `TASKS.md`, código, migration, branch, commit, PR, merge ou escrita em Jira. Pendências: spike S1/P-R1 com destino congelado para a reserva C (Q-01), spikes S2/S3 (Q-02), consumidor de `admin_list_tenant_switches` (Q-03 — endpoint incluído por decisão), nomes finais residuais de erro (Q-04), golden/smoke D-06 (Q-05), release D-07 (Q-06), E2 (Q-07), SPEC/TASKS e redação do §16 (Q-08) e revisão humana (Q-09). Divergências registradas no ledger e em §10/§12: allowlist em `:55-69`, versão sempre vigente, PSP excluído, switches sem consumidor, D-06 BLOQUEADO, E2 aberto. Próximos passos: humano revisar e aprovar este ADR; `sdd-compiler` produzir SPEC/TASKS; engenharia executar S1 antes de D-03/A e implementar com smoke na tela. Nenhuma aprovação automática.
