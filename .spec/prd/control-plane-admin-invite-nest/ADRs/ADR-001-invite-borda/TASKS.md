<!-- scope: adr/ADR-001 -->
# Execution Backlog — ADR-001: convite e exclusão do usuário convidado no control-plane (backend+contrato, DELETE cancel+delete, reserva B)

## 1. Traceability Context

- **Layout vigente (por ADR)**: `Source ADR`: `.spec/prd/control-plane-admin-invite-nest/ADRs/ADR-001-invite-borda/ADR.md` · `Source SPEC`: o `SPEC.md` do mesmo diretório. Não há `PLAN.md` — o ADR já é o plano.
- **Goal**: explodir cada um dos 17 `RF`/`NFR` da SPEC em ticket TDD-ready, com metadados, BDD de sucesso/falha/borda e teste antes da implementação. **RF-01..RF-04 (spikes S-I1..S-I4) são as primeiras tasks executáveis** (PG/Auth real local): contrato, módulo e adapters (RF-06..RF-10) só nascem com os vereditos binários registrados; S-I1 sem canal concedível **para a fatia como bloqueio de ops**.
- **Escopo desta revisão (2026-12-15)**: somente este arquivo e `SPEC.md` no diretório do ADR. **Nenhuma task abaixo foi executada**; nenhum checkbox existe neste arquivo; nenhuma dependência, migration, config, estado, branch, commit ou PR foi criado.
- **Decisões fixas (D-02..D-05 + fechamentos do ADR §4)**: só backend+contrato, sem UI de convidar; DELETE próprio cancel+delete com botão migrado, rota só-trilha legada declarada e retry só completando o delete; reserva B (`p_actor`, locks ator/alvo) com port Auth `service_role` confinado ao backend; guards `super_admin`+MFA por rota e throttle em memória 10/min/IP pré-auth só no POST.
- **Rastreio**: PRD §16 aprovado (`PRD.md:313-319`); RF-01..RF-06 e NFR-01..NFR-05 do PRD em `PRD.md:113-125`; RESEARCH (377 linhas) com inventário §3, pareceres §4, prova §5 e spikes §9; Jira `AF-12` em Development Ready; divergências e premissas na SPEC §13.2.
- **Brain**: notas lidas integralmente neste ciclo: `regras/projetos/atlas-financeiro/control-plane-admin-invite-decisoes`, `regras/projetos/atlas-financeiro/control-plane-admin-invite-ciclo`. Nenhum achado do brain é fonte de estado de arquivo — os fatos vêm de `arquivo:linha` na `SPEC.md` §13.1.

## 2. Sprint Summary

| Phase | Task ID | Type | Priority | Risk | Complexity | Status |
|---|---|---|---|---|---|---|
| P0 — spike S-I1 | RF-01 | Infra | P0 | High | 3 | Todo |
| P0 — spike S-I2 | RF-02 | Test | P0 | High | 3 | Todo (depende de RF-01) |
| P0 — spike S-I3 | RF-03 | Test | P0 | Medium | 2 | Todo (depende de RF-01) |
| P0 — spike S-I4 | RF-04 | Test | P0 | High | 3 | Todo (depende de RF-02) |
| P0 — mapa Q-04 | RF-05 | Test | P0 | Medium | 1 | Todo (decisão HITL; depende de RF-01, RF-04) |
| P0 — contrato | RF-06 | API | P0 | High | 3 | Todo |
| P0 — módulo+016 | RF-07 | API | P0 | High | 5 | Todo |
| P0 — POST | RF-08 | API | P0 | High | 5 | Todo |
| P0 — cota/throttle | RF-09 | API | P0 | High | 4 | Todo |
| P0 — DELETE | RF-10 | API | P0 | High | 5 | Todo |
| P0 — authz/erros | RF-11 | API | P0 | High | 3 | Todo |
| P1 — frontend | RF-12 | API | P0 | High | 3 | Todo (texto depende de Q-05) |
| P1 — smoke | RF-13 | Test | P0 | High | 4 | Todo (D-06 sem baseline) |
| P1 — fronteira | NFR-01 | Test | P0 | Medium | 2 | Todo |
| P1 — segurança | NFR-02 | Test | P0 | High | 3 | Todo |
| P1 — E2/golden | NFR-03 | Test | P0 | Medium | 2 | Todo (E2 aberto; D-06 BLOQUEADO) |
| P2 — gates | NFR-04 | Test | P0 | Medium | 3 | Todo |

> 17 IDs na tabela ↔ 17 seções `### <ID> — <título>` na §4 ↔ 17 requisitos em `SPEC.md` §8.1/§8.2 (`RF-01..RF-13`, `NFR-01..NFR-04`). Sem órfãos e sem ID inventado. 1:1 com `SPEC.md` §8.4.

## 3. Dependency Graph

```mermaid
graph TD
    RF-01 --> RF-02
    RF-01 --> RF-03
    RF-01 --> RF-05
    RF-02 --> RF-04
    RF-04 --> RF-05
    RF-05 --> RF-06
    RF-01 --> RF-07
    RF-02 --> RF-07
    RF-03 --> RF-07
    RF-04 --> RF-07
    RF-06 --> RF-07
    RF-07 --> RF-08
    RF-07 --> RF-09
    RF-07 --> RF-10
    RF-07 --> NFR-01
    RF-08 --> RF-11
    RF-09 --> RF-11
    RF-10 --> RF-11
    RF-10 --> RF-12
    RF-11 --> RF-12
    RF-11 --> NFR-02
    RF-11 --> RF-13
    RF-12 --> RF-13
    RF-13 --> NFR-03
    RF-13 --> NFR-04
    NFR-01 --> NFR-04
    NFR-02 --> NFR-04
    NFR-03 --> NFR-04
```

Todos os 17 IDs aparecem no grafo; 0 ciclo e 0 órfão (raiz `RF-01` spike S-I1). RF-01 é a primeira task executável: sem canal concedível sob `SET LOCAL ROLE`, a fatia para como bloqueio de ops. RF-05 (mapa Q-04) é decisão HITL registrada, não código: sem ela RF-06 não congela os códigos `[Q-04]`. **D-06** mantém golden formal BLOQUEADO (RF-13/NFR-03), **E2** é pré-condição de qualquer frase de isolamento (NFR-03/NFR-04) — nenhuma é pré-condição de escrita de teste.

---

## 4. Task Backlog

### RF-01 — Spike S-I1: réplicas sob SET LOCAL ROLE e canal de auth.users

- **Source SPEC**: `SPEC.md` §8.1 RF-01 · §5.2 · §5.4 · §13.2 (P-I1/P-I5/P-E2)
- **Constraint Ref**: `ADR.md` §11 Q-01; RESEARCH §9 S-I1, §8 P-I1/P-I5, §7 R-I6; `0080:84-100`; `0078:156-225`; `0081:44-101`; `control-plane-app-role.ts:10-31`; grants atuais `014` (sem `auth.users`/`profiles`)
- **Depends on**: — (raiz do grafo; primeira task executável)
- **Dependency Type**: Hard
- **Layer**: staging local/PG real descartável + registro no artefato da task; candidato da `016` só como roteiro, sem migration aplicada em ambiente compartilhado/produção
- **Task Type**: Infra
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: veredito binário registrado (canal de `auth.users` concedível + lista final da `016`, ou relatório de bloqueio de ops) com saída crua, sem DSN/segredo
- **Framework Detail**: SQL real dentro de `BEGIN`/`SET LOCAL ROLE control_plane_app_role`/`ROLLBACK`: conceder grants candidatos mínimos (`auth.users` SELECT, `profiles` SELECT; `admin_audit`/`tenants`/`tenant_members` já na `014`), executar réplicas mínimas de resolve (de `0080`), quota/record/cancel (de `0078`/`0081`) com `p_actor` de teste, inspecionar linhas produzidas (contagem, ator, reason) e papel efetivo

#### Contexto e impacto de domínio
- **Description**: responder, com SQL real, se o papel da app enxerga/escreve o catálogo que as réplicas da reserva B exigem — em especial `auth.users`, que nenhum grant versionado cobre hoje (RESEARCH §3.6) — e se `auth.uid()` nulo sob o papel não gera trilha espúria (P-I5). O resultado fecha a lista da `016` ou **para a fatia como bloqueio de ops** — sem `BYPASSRLS`, sem superuser, sem híbrida REST fail-open por iniciativa.
- **Domain Impact**: é o gate físico da fatia; sem canal de leitura de `auth.users`, nem resolve nem a continuação do DELETE têm como nascer.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §11 Q-01, §13; SPEC §5.2; RESEARCH §9 S-I1.
- **Failure Mode**: veredito por inferência (sem SQL real); conceder `BYPASSRLS`/grant amplo para "passar"; resolver por REST com `null` silencioso; DSN/segredo no registro.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** staging/PG descartável com grants candidatos, **Quando** as 4 réplicas mínimas rodam sob `SET LOCAL ROLE` com `p_actor` de teste, **Então** as linhas conferem com o legado (ator, reason, contagens) e a lista final da `016` fica registrada.
- **Cenário 2 (Falha)**: **Dado** nenhum canal concedível para `auth.users`, **Quando** o spike roda, **Então** a task **para com relatório de bloqueio de ops** nomeando o que falta (dono ops), sem aplicar contorno algum.
- **Cenário 3 (Borda)**: **Dado** qualquer linha de trilha produzida por trigger com ator nulo, **Quando** as linhas são inspecionadas, **Então** a divergência entra no veredito como refutação (P-I5), não como ruído aceito.

#### 🛠️ Implementação (TDD — teste primeiro)
1. Escrever o roteiro de S-I1 como IT executável antes de rodar: grants candidatos, TX com rollback, SQL mínimo das 4 réplicas, saída esperada dos dois ramos (lista da `016` ou bloqueio de ops).
2. Executar em PG real descartável; registrar saída crua sem DSN/host/credencial (papel efetivo via `current_user` dentro da TX incluso).
3. Lavrar o veredito binário item a item (P-I1, P-I5, P-E2); no ramo bloqueio, nomear o dono de ops e parar — RF-02/RF-07 não nascem sobre grant inventado.

#### 🏁 DoD (binário)
1. **PASS se** o veredito cita a saída real e fecha lista de grants ou bloqueio de ops; **FAIL se** inferência sem SQL.
2. **PASS se** ramo bloqueio ⇒ 0 `BYPASSRLS`, 0 superuser, 0 híbrida REST iniciada; **FAIL se** qualquer contorno aplicado.
3. **PASS se** 0 segredo/DSN no registro e fixture descartável limpa; **FAIL se** vazamento ou resíduo.

---

### RF-02 — Spike S-I2: invite→profiles→record e delete no Auth real local

- **Source SPEC**: `SPEC.md` §8.1 RF-02 · §5.4 · §13.2 (P-I2/P-I3)
- **Constraint Ref**: `ADR.md` §11 Q-02, §4 linha 6; RESEARCH §9 S-I2, §3.1 passo 7, §7 R-I7; `index.ts:178-195`; `core.ts:196-212,262-270`; `0078:169-174`
- **Depends on**: RF-01
- **Dependency Type**: Hard
- **Layer**: PG/Auth real local de staging + registro no artefato da task
- **Task Type**: Test
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: veredito binário (convite→profiles→record fecha e delete distingue ausente, ou achado por elo) com estados antes/depois, sem DSN/segredo/e-mail real
- **Framework Detail**: pela superfície que o port usaria (`service_role` confinado ao backend, lido de env no processo do spike): convidar e-mail novo (conferir `auth.users` + `profiles` criado no mesmo catálogo), convidar existente/soft-deleted/banido, excluir pendente, excluir ausente distinguindo não-encontrado de erro

#### Contexto e impacto de domínio
- **Description**: provar a premissa central do POST — o record exige `profiles` (`0078:169-174`) e o convite novo só o tem se o provider disparar o trigger no mesmo catálogo (P-I2). Sem essa prova, todo convite novo compensaria em produção de teste. Mede também a semântica de delete de ausente que sustenta o 200 idempotente (P-I3).
- **Domain Impact**: é a prova física de PRE-02; sem ela, RF-08 nasce afirmando paridade que não existe.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §4 linha 6, §11 Q-02; SPEC §5.4; RESEARCH §9 S-I2.
- **Failure Mode**: afirmar a superfície do provider pela borda legada sem exercitá-la no ambiente novo; segredo fora de env do processo; e-mail real de pessoa na fixture; tratar "não distinguiu ausente" como sucesso.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** e-mail novo descartável, **Quando** o spike convida pela superfície do port, **Então** existe usuário no Auth **e** `profiles` no mesmo catálogo, prontos para o record da réplica; existente não duplica.
- **Cenário 2 (Falha)**: **Dado** provider que não dispara o trigger no catálogo ou não distingue ausente no delete, **Quando** o spike roda, **Então** o veredito registra o elo refutado e RF-08/RF-10 não implementam sobre ele.
- **Cenário 3 (Borda)**: **Dado** conta soft-deleted e conta banida na fixture, **Quando** convidadas, **Então** a primeira resolve como nova e a segunda como existente, sem duplicar conta.

#### 🛠️ Implementação (TDD — teste primeiro)
1. Escrever o roteiro S-I2 como IT executável antes de rodar: casos novo/existente/soft-deleted/banido/delete-ausente, asserções de estado por elo, limpeza da fixture.
2. Executar em PG/Auth real local com o segredo só via env do processo; registrar estados (ids mascarados na saída, sem e-mail).
3. Lavrar o veredito elo a elo (P-I2 invite→profiles, record subsequente, P-I3 delete) e apontar o desenho confirmado para RF-07/RF-08.

#### 🏁 DoD (binário)
1. **PASS se** cada elo (invite, profile, record viável, delete ausente distinguível) tem saída registrada; **FAIL se** qualquer elo afirmado sem execução.
2. **PASS se** elo refutado ⇒ achado registrado com dono e RF-08/RF-10 bloqueadas nesse ponto; **FAIL se** refutação ignorada.
3. **PASS se** 0 segredo/e-mail real no registro e fixture limpa; **FAIL se** vazamento ou resíduo.

---

### RF-03 — Spike S-I3: throttle pré-auth no Nest atrás do IP do staging

- **Source SPEC**: `SPEC.md` §8.1 RF-03 · §5.3 linha 1 · §13.2 (P-I4)
- **Constraint Ref**: `ADR.md` §11 Q-03, §4 linha 7; RESEARCH §9 S-I3, §3.3, §7 R-I10; `index.ts:81-101,253-262`; `runtime.adapters.ts:45-77`
- **Depends on**: RF-01
- **Dependency Type**: Hard
- **Layer**: staging local (Nest sob o IP/proxy do ambiente) + registro no artefato da task
- **Task Type**: Test
- **Priority**: P0
- **Risk Level**: Medium
- **Parallelizable**: No
- **Artifact**: veredito binário (11º POST/min/IP ⇒ 429 pré-gate; DELETE livre; fonte de IP observada) com status/headers registrados, sem segredo
- **Framework Detail**: protótipo mínimo do guard de throttle no padrão `LoginThrottle` (um contador em memória 10/min/IP, fonte `x-forwarded-for[0]`→`x-real-ip`→`unknown`) aplicado só ao POST de convite, antes do guard de sessão; rajadas com e sem token

#### Contexto e impacto de domínio
- **Description**: provar que o mecanismo volátil da borda se reproduz no Nest na topologia de staging — ordem pré-auth, janela de 60s e `Retry-After` — e que a fonte de IP observada é a esperada (P-I4). Sem proxy confiável o limite conta IPs errados: falha visível aqui, nunca em produção.
- **Domain Impact**: sem esta prova, RF-09 pode nascer com throttle atrás do gate (ordem trocada) ou contando o DELETE, divergindo da borda sem ninguém notar.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §4 linha 7; SPEC §5.3; RESEARCH §9 S-I3.
- **Failure Mode**: testar só com token válido (ordem pré-auth não provada); medir status sem ler `Retry-After`; afirmar fonte de IP sem observá-la no staging.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** rajada de 11 POSTs/min do mesmo IP (inclusive sem token), **Quando** o protótipo roda, **Então** os 10 primeiros passam ao gate e o 11º recebe 429 com `Retry-After`, 0 escrita.
- **Cenário 2 (Falha)**: **Dado** IP observado divergente do esperado (proxy), **Quando** o spike roda, **Então** o veredito registra a fonte real como achado de topologia (P-E2) antes de RF-09.
- **Cenário 3 (Borda)**: **Dado** DELETE repetido do mesmo IP, **Quando** o protótipo roda, **Então** nenhuma batida é throttled (só POST conta).

#### 🛠️ Implementação (TDD — teste primeiro)
1. Escrever o roteiro S-I3 como IT executável antes de rodar: rajadas com/sem token, DELETE de controle, asserções de status/header/ordem.
2. Executar no staging com o protótipo mínimo; registrar fonte de IP observada e headers.
3. Lavrar o veredito (ordem, janela, fonte) e apontar o desenho para RF-07/RF-09.

#### 🏁 DoD (binário)
1. **PASS se** 429 pré-gate com `Retry-After` está registrado com e sem token; **FAIL se** só pós-gate provado.
2. **PASS se** DELETE aparece livre no registro; **FAIL se** DELETE throttled ou não exercitado.
3. **PASS se** fonte de IP do staging está nomeada (ou achado P-E2 lavrado); **FAIL se** fonte suposta sem observação.

---

### RF-04 — Spike S-I4: retry pós-cancel-parcial só completando o delete

- **Source SPEC**: `SPEC.md` §8.1 RF-04 · §5.4 · §13.2; `ADR.md` §4 linha 4
- **Constraint Ref**: `ADR.md` §11 Q-03; RESEARCH §9 S-I4, §2.3.4, §5 cenário 11; `core.ts:252-270`; `0081:72-101`
- **Depends on**: RF-02
- **Dependency Type**: Hard
- **Layer**: PG/Auth real local de staging (2 fases com falha injetada) + registro no artefato da task
- **Task Type**: Test
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: veredito binário (continuação remove o usuário sem 2ª trilha de cancel, ou achado de detecção) com contagens por passo, sem DSN/segredo/e-mail real
- **Framework Detail**: fixture com convite pendente; fase 1 = cancel gravado (true) com delete do port forçado a falhar; fase 2 = retry exercitando a detecção de §5.4 (cancel posterior ao último `requested` + alvo sem vínculo) até o delete concluir; contagens de `admin_audit` e presença no Auth após cada fase

#### Contexto e impacto de domínio
- **Description**: provar executavelmente a divergência decidida em D-03 — onde a borda trava em 500 permanente (`false` pós-cancel), o retry completa só o delete. É a prova de que a detecção "cancel posterior existe" é inequívoca na fixture, inclusive quando o alvo ganha vínculo entre as fases (recusa, nunca delete).
- **Domain Impact**: sem esta prova, RF-10 pode nascer duplicando trilha de cancelamento ou, pior, excluindo alvo que entretanto se vinculou.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §4 linha 4 (DV-06); SPEC §5.4 passo 3; RESEARCH §9 S-I4.
- **Failure Mode**: retry que re-cancela (2ª trilha); continuação sem rechecar vínculo; simular a falha sem erro real do port.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** cancel gravado e delete falho injetado, **Quando** o retry roda, **Então** o usuário sai do Auth e a trilha segue com exatamente 1 cancelamento.
- **Cenário 2 (Falha)**: **Dado** detecção de cancel posterior impossível/ambígua na fixture, **Quando** o spike roda, **Então** o desenho volta como achado ao ADR e RF-10 não implementa a continuação.
- **Cenário 3 (Borda)**: **Dado** alvo que ganhou membership após o cancel parcial, **Quando** o retry roda, **Então** recusa nomeada com 0 delete e vínculo intacto.

#### 🛠️ Implementação (TDD — teste primeiro)
1. Escrever o roteiro S-I4 como IT executável antes de rodar: fases com falha injetada, contagens por fase, caso de vínculo tardio.
2. Executar em PG/Auth real local; registrar presença no Auth e linhas de trilha após cada fase.
3. Lavrar o veredito e apontar a consulta de detecção confirmada para RF-10.

#### 🏁 DoD (binário)
1. **PASS se** retry ⇒ usuário fora do Auth com exatamente 1 trilha de cancelamento; **FAIL se** 2ª trilha ou usuário vivo.
2. **PASS se** caso de vínculo tardio ⇒ 0 delete registrado; **FAIL se** excluído ou não exercitado.
3. **PASS se** protótipo não virou código de produto fora de RF-10; **FAIL se** resíduo em `src/`.

---

### RF-05 — Mapa fino Q-04: decisão HITL registrada antes do contrato

- **Source SPEC**: `SPEC.md` §8.1 RF-05 · §4 · §5.3 células `[Q-04]` · §13.2 (Q-04)
- **Constraint Ref**: `ADR.md` §11 Q-04; RESEARCH §2.3.5, §4.3 (mapa proposto), §4.4 (dois 429), §11 item 3–4; `core.ts:181-194,207-211,226,144`; `0078:214-217`
- **Depends on**: RF-01, RF-04
- **Dependency Type**: Hard
- **Layer**: registro de decisão (PRD §14/adendo ao ADR ou artefato da task) — sem código
- **Task Type**: Test
- **Priority**: P0
- **Risk Level**: Medium
- **Parallelizable**: No
- **Artifact**: registro com os 5 itens decididos e dono nomeado, citado por RF-06
- **Framework Detail**: decisão ponto a ponto com as duas colunas (paridade literal com a borda vs proposta nomeada do RESEARCH) e o custo de cada uma: (i) cota dentro do record 429/500; (ii) provider ao convidar 502/500; (iii) código único/distinto dos 429; (iv) `Retry-After` da cota piso/calculado; (v) 409 `invite-not-pending` para vinculado

#### Contexto e impacto de domínio
- **Description**: o HITL de D-04 decidiu o mecanismo (reserva B), não os códigos HTTP finos — e a borda achata casos que o adapter passa a enxergar (RESEARCH §2.3.5). Esta task existe para que SPEC/TASKS não congelem código por palpite: cada célula `[Q-04]` vira decisão humana registrada ou bloqueia RF-06.
- **Domain Impact**: é a fronteira entre "decidir" e "implementar o que a borda fazia por acidente"; sem ela, a paridade de erros nasce por cópia silenciosa de achatamentos.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §11 Q-04; SPEC §4/§5.3; RESEARCH §11.
- **Failure Mode**: engineer implementar escolhendo código por conta própria; copiar o 500 achatado da borda sem declarar; fechar 4 itens e deixar 1 implícito.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** os 5 itens com prós/contras nomeados, **Quando** o HITL decide, **Então** o registro traz os 5 códigos/valores com dono e data, pronto para RF-06.
- **Cenário 2 (Falha)**: **Dado** item sem decisão, **Quando** a task fecha, **Então** RF-06 permanece bloqueado nesse código — nunca preenchido por inferência do implementador.
- **Cenário 3 (Borda)**: **Dado** decisão por paridade literal num item, **Quando** registrada, **Então** o registro declara o achatamento herdado (ex.: cota-do-record em 500) como escolha ciente, não como defeito descoberto depois.

#### 🛠️ Implementação (TDD — teste primeiro)
1. Escrever a pauta dos 5 itens como checklist binária antes da sessão de decisão (teste-primeiro aqui = critério de pronto antes da discussão).
2. Decidir item a item com humano (+ engineer), registrando alternativa rejeitada e motivo em cada um.
3. Lavrar o registro no destino combinado e citá-lo em RF-06; células `[Q-04]` da SPEC são substituídas pelos valores decididos via adendo, sem reescrever o ADR aceito.

#### 🏁 DoD (binário)
1. **PASS se** os 5 itens estão decididos com dono no registro; **FAIL se** qualquer item implícito ou sem dono.
2. **PASS se** RF-06 cita o registro; **FAIL se** contrato fechar código `[Q-04]` sem citação.
3. **PASS se** alternativa rejeitada e motivo constam por item; **FAIL se** só o valor escolhido, sem rastro da deliberação.

---

### RF-06 — Contrato v1 aditivo: schemas de convite e deleção (D-02/D-03)

- **Source SPEC**: `SPEC.md` §8.1 RF-06 · §5.3 · §7.1
- **Constraint Ref**: `ADR.md` §4 linhas 1–2; PRD RF-01/RF-03/NFR-01; RESEARCH §4.1–§4.3; `v1/index.ts:1208-1227`; `frontend/src/contract/v1.ts`; `admin-writes.controller.ts:51-57`
- **Depends on**: RF-05
- **Dependency Type**: Hard
- **Layer**: `public` — `backend/libs/shared-contracts/src/v1/index.ts`; reexport em `frontend/src/contract/v1.ts`
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: 2 pares request/response (`adminInviteRequest`/`adminInviteEnvelope` com `data {userId,state}`, `adminInviteDeletionEnvelope` com `data {ok:true}`), envelope de erro reusado; `libs/shared-contracts/src/v1/__tests__/admin-invite-contract.spec.ts`
- **Framework Detail**: Zod `strictObject`, `version: z.literal('v1')`; `state` como enum `invited|existing`; POST sem `userId`/`sub`/`p_actor`; DELETE sem corpo; códigos `[Q-04]` conforme o registro de RF-05; nenhum schema existente editado (em especial `adminInviteCancellation*` byte-a-byte)

#### Contexto e impacto de domínio
- **Description**: acrescentar as 2 formas ao fim do v1 sem tocar schemas existentes. O envelope é o vigente (`version` + `data`); o miolo preserva a forma legada observável (`user_id`/`state` da borda viram `userId`/`state` no fio v1; `{ok:true}`).
- **Domain Impact**: congela a borda Nest↔frontend antes das rotas; campo de dono rejeitado por construção nomeando o campo.

#### 🛡️ Enforcement técnico
- **Rule**: D-02/D-03 (`ADR.md` §4); SPEC §5.3; acréscimo aditivo.
- **Failure Mode**: aceitar `userId`/`sub`/`p_actor` como dono no POST; editar o schema do cancel só-trilha; fechar código `[Q-04]` sem o registro de RF-05.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** payload válido de convite e deleção, **Quando** os schemas validam, **Então** aceitam sob envelope `version: 'v1'` e `state` fora do enum é rejeitado.
- **Cenário 2 (Falha)**: **Dado** campo de dono ou extra, **Quando** `safeParse` roda, **Então** rejeita nomeando o campo.
- **Cenário 3 (Borda)**: **Dado** o schema existente `adminInviteCancellationRequest`, **Quando** o diff é lido, **Então** está byte-a-byte (rota legada intocada).

#### 🛠️ Implementação (TDD — teste primeiro)
1. `admin-invite-contract.spec.ts`: TDD FIRST — sucesso das 2 formas, proibidos nomeados, enum de `state`; rodar e observar falha antes dos schemas.
2. `v1/index.ts`: acrescentar os pares no fim do arquivo, exportar tipos inferidos, sem tocar nenhum schema existente.
3. `frontend/src/contract/v1.ts`: reexportar os novos nomes; nenhum import de app/service/provider.

#### 🏁 DoD (binário)
1. **PASS se** os 2 pares parseiam e 0 campo proibido é aceito; **FAIL se** qualquer proibido passa.
2. **PASS se** `git diff -- backend/libs/shared-contracts/src/v1/index.ts` contém só adições; **FAIL se** linha existente é modificada/removida.
3. **PASS se** todo código `[Q-04]` presente nos schemas cita o registro de RF-05; **FAIL se** código escolhido sem citação.

---

### RF-07 — Módulo admin-invites: esqueleto, guards, port Auth e migration 016

- **Source SPEC**: `SPEC.md` §8.1 RF-07 · §3 · §5.2 · §5.4
- **Constraint Ref**: `ADR.md` §4 linhas 5–7, §8; padrão `admin-writes.module.ts:12-27`, `admin-writes.controller.ts:96-142`; `control-plane-app-role.ts:10-31`; `app.module.ts`; `LoginThrottle` em `runtime.adapters.ts:45-77`; `market` de env do port por RF-02
- **Depends on**: RF-01, RF-02, RF-03, RF-04, RF-06
- **Dependency Type**: Hard
- **Layer**: `backend/apps/control-plane/src/admin-invites/{domain,application,adapters/http,adapters/pg,adapters/auth,public}/**` + `app.module.ts` + `backend/migrations/016_control_plane_admin_invites.sql`
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: `admin-invites.module.ts`; `AdminInvitesFacade` (`public/`); controller `admin/writes` com POST `invites` e DELETE `invites/:userId`; guard de throttle só no POST; port Auth (interface de domínio + adapter com segredo de env no servidor); migration `016` só grants mínimos; specs http/migration
- **Framework Detail**: ports de domínio para PG (`resolve/quota/record/cancel` + existência/vínculo) e para o provider Auth (`inviteUserByEmail`/`deleteUser`, não-encontrado distinguível por RF-02); adapter PG único ponto de SQL sob `SET LOCAL ROLE`; adapter Auth único leitor do segredo (ausente ⇒ erro nomeado fail-closed, nunca convite parcial); `016` com a lista de RF-01 (só `auth.users`/`profiles` novos sobre a `014`), guardada por `to_regclass`, 0 função nova, 0 dado

#### Contexto e impacto de domínio
- **Description**: criar a espinha do módulo espelhando `admin-writes`: domínio puro (tipos, erros nomeados, ports), aplicação fina, adapters pg/auth/http, `public/` como única superfície. O controller compartilha o prefixo `admin/writes` com o controller existente sem tocar suas rotas — a rota só-trilha segue byte-a-byte.
- **Domain Impact**: sem esta espinha, convite/exclusão nascem acoplados a cliente concreto e SQL; sem a `016` contida, o papel da app ganha privilégio além do desenhado.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §8; SPEC §5.2/§5.4; padrão fatias 3–4.
- **Failure Mode**: SQL/regra/cliente concreto no domínio ou no controller; segredo lido fora de `adapters/auth`; escrita fora de `SET LOCAL ROLE` ou como superuser; `@Global()`; ator vindo do payload; grant amplo ou `BYPASSRLS` na `016`; tocar a rota/controller da fatia 3.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** operador `super_admin`+MFA, **Quando** chama uma rota (ainda sem regra completa), **Então** guards/throttle (só POST) resolvem na ordem de §3 e o envelope v1 responde; `016` aplicada 2× é no-op na 2ª.
- **Cenário 2 (Falha)**: **Dado** env do provider ausente, **Quando** o adapter Auth é acionado, **Então** falha fechada nomeada com 0 convite/delete parcial.
- **Cenário 3 (Borda)**: **Dado** payload com campo proibido, **Quando** o contrato valida, **Então** 400 nomeando o campo e nenhum adapter/port é chamado; em topologia separada a `016` é no-op guardado e a fixture do IT carrega os grants.

#### 🛠️ Implementação (TDD — teste primeiro)
1. Specs de módulo/http/migration: TDD FIRST — exports só `public/`, ordem `Throttle→Auth→Roles` só no POST e `Auth→Roles` no DELETE, sem MFA-pending, `p_actor` do `Principal`, ACL da `016`, port fail-closed sem env; rodar e observar falha antes da espinha.
2. `domain/`: tipos/erros puros e ports (PG + Auth); zero framework/SQL/cliente.
3. `adapters/pg`: repositório sob `SET LOCAL ROLE` com esqueleto de locks de §5.4 (regras completas em RF-08..RF-10); `adapters/auth`: cliente do provider lendo o segredo só de env.
4. `application/` + `public/`: facade com `invite`/`deleteInvitedUser`; módulo exporta só a facade; registrar no `app.module.ts`.
5. `adapters/http`: controller fino das 2 rotas §5.3 com throttle guard só no POST, filtro nomeado (401/403/400/429), sem tocar `AdminWritesController`.
6. `016_control_plane_admin_invites.sql`: somente os grants mínimos da lista de RF-01; `001..015` e `supabase/migrations/**` byte-a-byte.

#### 🏁 DoD (binário)
1. **PASS se** módulo registrado, só `public/` exportado, 2 rotas sob guards na ordem certa (specs verdes); **FAIL se** import lateral ou rota crua.
2. **PASS se** `p_actor` vem só de `Principal.sub`, toda escrita PG sob `SET LOCAL ROLE` e segredo só em env dentro de `adapters/auth` (grep: 0 fora); **FAIL se** outra fonte/caminho.
3. **PASS se** a `016` contém só grants mínimos da lista de RF-01, 0 `BYPASSRLS`, 2ª aplicação no-op e `git diff` em `001..015`/`supabase/migrations/**`/controller da fatia 3 vazio; **FAIL se** excesso ou edição.

---

### RF-08 — POST convite: resolve, invite via port, record e compensação

- **Source SPEC**: `SPEC.md` §8.1 RF-08 · §5.4 · §7.1
- **Constraint Ref**: `ADR.md` §4 linhas 5–6; PRD RF-01/M4; RESEARCH §3.1, §5 cenários 1–3/7; `core.ts:167-241`; `0080:84-89`; `0078:156-225`
- **Depends on**: RF-07
- **Dependency Type**: Hard
- **Layer**: `admin-invites/{application,adapters/pg,adapters/auth}` + IT em `backend/apps/control-plane/test/admin-invite-post.spec.ts`
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: caso de uso de convite completo (TX1 resolve+cota → port invite se novo → TX2 record com lock por ator → compensação do órfão); IT PG/Auth real
- **Framework Detail**: validação de e-mail no domínio (≤254 + pattern da borda); resolve replicado de `0080` com erro⇒500 (nunca fail-open); record na ordem de `0078` (profiles exigido → tenant vivo no-op → retry 60min no-op → cota `[Q-04]` → INSERT com `p_actor`); compensação `deleteUser` só do criado neste pedido; retorno `{userId, state}`

#### Contexto e impacto de domínio
- **Description**: ligar o convite à paridade contra `core.ts:167-241` usando os vereditos de RF-01/RF-02: mesmo estado final no Auth e na trilha, mesmo retorno observável, 0 chamada à Edge. A fronteira partida (Auth fora da TX PG) é herdada e declarada, com a compensação ocupando o lugar da atomicidade impossível.
- **Domain Impact**: é a operação principal da fatia; divergência aqui é convite sem trilha (invisível em pendentes) ou trilha sem convite.

#### 🛡️ Enforcement técnico
- **Rule**: D-04 (`ADR.md` §4 linhas 5–6); SPEC §5.4; RESEARCH §3.1.
- **Failure Mode**: convidar antes de resolver; tratar erro de resolução como ausente; gravar 2ª trilha no retry <60min; compensar apagando pré-existente; ecoar e-mail/detalhe do provider no erro.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** operador A e e-mail novo descartável, **Quando** convida, **Então** 200 `{userId, state:'invited'}`, usuário no Auth, 1 trilha `requested` com `p_actor`, convite em pendentes, 0 chamada à Edge.
- **Cenário 2 (Falha)**: **Dado** record forçado a falhar após convite novo, **Quando** o POST roda, **Então** o órfão criado é compensado (some do Auth), pré-existente jamais é apagado e a resposta é o erro nomeado de RF-05 sem PII.
- **Cenário 3 (Borda)**: **Dado** retry <60min, soft-deleted e banido, **Quando** convida cada um, **Então** retry ⇒ `existing` sem duplicar nem retransar; soft-deleted ⇒ novo; banido ⇒ `existing`.

#### 🛠️ Implementação (TDD — teste primeiro)
1. `admin-invite-post.spec.ts`: TDD FIRST — novo, retry, soft-deleted, banido, falha de record (novo e existente), erro de resolução; rodar contra PG/Auth real local e observar falha antes do caso de uso.
2. `application/`: orquestrar TX1 → port (se novo) → TX2 → compensação, com `p_actor` do `Principal`.
3. `adapters/pg`: réplicas de resolve/quota/record sob `SET LOCAL ROLE` com lock por ator na TX2.
4. Conferir 0 chamada à Edge por grep no módulo e na fixture.

#### 🏁 DoD (binário)
1. **PASS se** os 6 cenários do IT passam com estado Auth+trilha+retorno conferidos; **FAIL se** paridade só por status HTTP.
2. **PASS se** falha de record ⇒ só o órfão criado some, pré-existente intacto (asserção no IT); **FAIL se** qualquer delete de pré-existente.
3. **PASS se** erro de resolução ⇒ 500 nomeado sem convite (asserção); **FAIL se** `null` disfarçado convidar como novo.

---

### RF-09 — Cota 20/h com lock por ator e throttle 10/min só no POST

- **Source SPEC**: `SPEC.md` §8.1 RF-09 · §5.3 · §5.4 passos 1/5 · §7.1
- **Constraint Ref**: `ADR.md` §4 linha 7; PRD RF-02/M7; RESEARCH §3.3, §5 cenários 4–6; `0078:57-66,107-120,214-217`; `index.ts:81-101`; `runtime.adapters.ts:45-77`
- **Depends on**: RF-07
- **Dependency Type**: Hard
- **Layer**: `admin-invites/{application,adapters/pg,adapters/http}` (guard) + IT em `backend/apps/control-plane/test/admin-invite-quota-throttle.spec.ts`
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: cota serializada por lock de ator na TX2 do record; throttle em memória parametrizado do padrão `LoginThrottle` como guard pré-auth só no POST; IT com rajada, esgotamento e corrida
- **Framework Detail**: consumo derivado da trilha (`count requested` do ator em 1h, cancelar não devolve); lock `admin-invites:record:<p_actor>` cobrindo rechecagem+INSERT; throttle antes do `AuthGuard` só no POST (§5.3), 429 + `Retry-After` com os códigos de RF-05; estado do throttle só em memória do processo

#### Contexto e impacto de domínio
- **Description**: fechar os dois limites como camadas distintas e observáveis — IP volátil pré-auth e ator durável na trilha — corrigindo por decisão (DV-06) a corrida declarada de 21 do legado. Sem serialização, o 21º convite da janela passa exatamente quando duas sessões disparam juntas.
- **Domain Impact**: é a propriedade anti-abuso da fatia; confundir os limites troca o sujeito punido (operador vs IP) e quebra M7.

#### 🛡️ Enforcement técnico
- **Rule**: D-05 (`ADR.md` §4 linha 7); SPEC §5.4; RESEARCH §3.3.
- **Failure Mode**: throttle atrás do gate ou aplicado ao DELETE; cota lida fora do lock (corrida); cancelar devolvendo cota; 429 sem `Retry-After`; gravar hit de throttle na trilha.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** ator A com 20 convites na janela, **Quando** tenta mais um novo, **Então** 429 nomeado + `Retry-After`, 0 invite no Auth e 0 trilha nova.
- **Cenário 2 (Falha)**: **Dado** 2 sessões do mesmo ator concorrendo no limite, **Quando** disparam juntas, **Então** nunca mais de 20 trilhas na janela e o perdedor recebe o 429 nomeado, sem erro cru.
- **Cenário 3 (Borda)**: **Dado** retry idempotente com cota esgotada e DELETE repetido do mesmo IP, **Quando** executam, **Então** retry 200 sem 429 e DELETE nunca throttled.

#### 🛠️ Implementação (TDD — teste primeiro)
1. `admin-invite-quota-throttle.spec.ts`: TDD FIRST — esgotamento, corrida com 2 sessões, rajada pré-auth com/sem token, DELETE livre, retry pós-cota, cancelar não devolve; observar falha antes da implementação.
2. `adapters/pg`: lock por ator + rechecagem de cota na TX2 do record (sobre o esqueleto de RF-07).
3. `adapters/http`: guard de throttle parametrizado (10/min/IP) só no POST, antes do `AuthGuard`, com filtro 429 nomeado.
4. Conferir ausência de escrita de throttle na trilha (contagens do IT).

#### 🏁 DoD (binário)
1. **PASS se** corrida com 2 sessões ⇒ ≤20 trilhas na janela com 429 nomeado ao excedente; **FAIL se** 21ª trilha ou erro cru.
2. **PASS se** rajada ⇒ 429 pré-gate com `Retry-After` correto só no POST e DELETE livre (asserções); **FAIL se** ordem/escopo trocado.
3. **PASS se** cancelar ⇒ cota seguinte inalterada (asserção de contagem); **FAIL se** qualquer devolução de cota.

---

### RF-10 — DELETE cancel+delete: RPC-primeiro, continuação e guarda de vínculo

- **Source SPEC**: `SPEC.md` §8.1 RF-10 · §5.4 · §7.1
- **Constraint Ref**: `ADR.md` §4 linhas 2–4; PRD RF-03/RF-04/M4; RESEARCH §3.2, §5 cenários 8–11; `core.ts:243-271`; `0081:44-101`; lock `admin-writes:cancel:<target>` em `admin-writes.repository.ts:276-278`
- **Depends on**: RF-07
- **Dependency Type**: Hard
- **Layer**: `admin-invites/{application,adapters/pg,adapters/auth}` + IT em `backend/apps/control-plane/test/admin-invite-delete.spec.ts`
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: caso de uso de exclusão (TX cancel com a chave de lock da fatia 3 → decisão `true`/continuação/`false` → port delete); IT PG/Auth real com falha injetada
- **Framework Detail**: réplica do corpo de `0081` (vinculado⇒409 0 escrita; pendente⇒INSERT `cancelled` com `p_actor` ⇒ `true`; sem pendência⇒`false`) reutilizando a **mesma chave de lock** da rota legada; continuação D-03 (cancel posterior ao último `requested` + sem vínculo ⇒ delete sem nova trilha); ausente no Auth ⇒ 200; delete falho não-not-found ⇒ 500 nomeado com cancel gravado

#### Contexto e impacto de domínio
- **Description**: ligar a exclusão à ordem RPC-primeiro da borda corrigindo o beco do retry (DV-06): o operador exclui de verdade, o vínculo jamais é apagado por cascade, e a falha parcial se recupera com o mesmo endpoint. A rota só-trilha existente não é tocada — a mesma chave de lock impede os dois caminhos de duplicarem o cancelamento enquanto ela viver.
- **Domain Impact**: é a operação destrutiva da fatia; erro aqui apaga conta de membro ou deixa "cancelado mas vivo" sem saída.

#### 🛡️ Enforcement técnico
- **Rule**: D-03 (`ADR.md` §4 linhas 2–4); SPEC §5.4; RESEARCH §3.2.
- **Failure Mode**: deletar antes/depois sem cancel autorizado; pular a rechecagem de vínculo na continuação; duplicar trilha no retry; usar a chave de lock do corpo superado de `0078`; tratar `false` sem cancel posterior como sucesso.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** pendente sem vínculo, **Quando** exclui, **Então** cancel gravado antes, usuário fora do Auth, sai de pendentes e 200 `{ok:true}`.
- **Cenário 2 (Falha)**: **Dado** alvo owner e alvo com membership, **Quando** exclui cada um, **Então** 409 nomeado com 0 escrita nova, 0 delete e vínculo intacto nos dois casos.
- **Cenário 3 (Borda)**: **Dado** cancel ok + delete falho injetado, **Quando** repete a exclusão, **Então** só o delete completa (sem 2ª trilha); já ausente no Auth ⇒ 200; sem pendência e sem cancel posterior ⇒ 500 nomeado, 0 delete.

#### 🛠️ Implementação (TDD — teste primeiro)
1. `admin-invite-delete.spec.ts`: TDD FIRST — feliz, vinculado owner, vinculado member, sem pendência, retry pós-parcial, já ausente, delete falho; observar falha antes do caso de uso.
2. `adapters/pg`: TX de cancel com a chave de lock literal da fatia 3 e a consulta de detecção confirmada em RF-04.
3. `application/`: decisão `true`/continuação/`false` antes de qualquer chamada ao port; port só após decisão positiva.
4. Conferir ordem cancel→delete por contagens/estado após cada fase no IT.

#### 🏁 DoD (binário)
1. **PASS se** feliz/vinculado/sem-pendência conferem estado+trilha+retorno nos 3 ramos; **FAIL se** delete preceder o cancel ou vinculado perder vínculo.
2. **PASS se** retry pós-parcial ⇒ usuário fora com exatamente 1 trilha de cancelamento; **FAIL se** 2ª trilha ou usuário vivo.
3. **PASS se** já ausente ⇒ 200 e delete falho ⇒ 500 nomeado sem rollback fictício do cancel; **FAIL se** qualquer dos dois invertido.

---

### RF-11 — Autorização 2 donos e erros nomeados sem PII

- **Source SPEC**: `SPEC.md` §8.1 RF-11 · §3 · §4 · §7.1
- **Constraint Ref**: `ADR.md` §4 linhas 5–7; PRD M5/M6/NFR-03; RESEARCH §4.3–§4.4, §5 cenários 12–14; `admin-writes.controller.ts:66-94`; `auth.guard.ts`; `roles.guard.ts`
- **Depends on**: RF-08, RF-09, RF-10
- **Dependency Type**: Hard
- **Layer**: `admin-invites/adapters/http` (filtros/guards) + IT em `backend/apps/control-plane/test/admin-invite-authz.spec.ts`
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: matriz 2 donos nas 2 rotas com contagens e spy de port; mapa de erros de §4/§5.3 (códigos `[Q-04]` de RF-05) varrido sem PII
- **Framework Detail**: operador A `super_admin`+MFA; B sem papel; B `super_admin` com MFA pendente; sem Bearer; campo proibido; cada erro forçado também do lado do provider — asserções de corpo, headers e logs (0 e-mail/token/`sub`/detalhe), 0 escrita e 0 chamada ao port nas negações

#### Contexto e impacto de domínio
- **Description**: provar a equivalência de efeito do gate legado (`core.ts:92-113` + `is_admin()` nas RPCs) pelo guard do control-plane nas duas rotas, com o mapa de erros de RF-05 integralmente nomeado. Negação sem escrita é a propriedade — status sozinho não a prova.
- **Domain Impact**: é a fronteira de segurança da fatia; um 200 para o operador errado convida/exclui como admin.

#### 🛡️ Enforcement técnico
- **Rule**: D-04/D-05 (`ADR.md` §4); SPEC §3/§4.
- **Failure Mode**: 200 para B ou MFA pendente; adapter/port chamado antes do guard; erro ecoando entrada ou detalhe do provider; código `[Q-04]` divergente do registro de RF-05.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** A `super_admin`+MFA, **Quando** convida e exclui, **Então** 200 nas duas rotas com efeito conferido.
- **Cenário 2 (Falha)**: **Dado** B sem papel, B com MFA pendente e sem Bearer, **Quando** chamam as duas rotas, **Então** 403 `operator-not-admin` / 403 `operator-mfa-required` / 401 nomeados, com contagens idênticas e port não chamado.
- **Cenário 3 (Borda)**: **Dado** cada erro forçado (400/401/403/409/429/500 e falha de provider), **Quando** respostas e logs são lidos, **Então** só rótulo nomeado (+`field`/`Retry-After` quando devidos), 0 PII/segredo.

#### 🛠️ Implementação (TDD — teste primeiro)
1. `admin-invite-authz.spec.ts`: TDD FIRST — matriz completa com contagens no banco/Auth e spy no port; observar falha antes de ajustar filtros/guards.
2. `adapters/http`: filtro de erros do módulo cobrindo 401/403 do guard, 400 de contrato, 429/409/500 de domínio (códigos de RF-05), moldes de §3.
3. Varrer corpos/logs de todos os casos forçados assertando ausência de e-mail/token/`sub`/detalhe.

#### 🏁 DoD (binário)
1. **PASS se** matriz A/B/B-pendente/sem-BearerAll confere status, rótulo e 0 escrita/0 port nas negações; **FAIL se** qualquer 200 indevido ou escrita em negação.
2. **PASS se** cada código `[Q-04]` exercitado confere com o registro de RF-05; **FAIL se** divergência silenciosa.
3. **PASS se** zero ocorrências de PII/segredo/detalhe nas varreduras; **FAIL se** qualquer vazamento.

---

### RF-12 — Frontend: botão migrado ao DELETE, rota só-trilha legada intacta

- **Source SPEC**: `SPEC.md` §8.1 RF-12 · §2 · §7.2 · §13.2 (Q-05)
- **Constraint Ref**: `ADR.md` §4 linhas 1/3, §11 Q-05; PRD RF-05/RF-06; RESEARCH §4.2 A, §3.5; `internal-tenants-page.tsx:106-121,434-445`; `internal-writes.http.ts:127-136`; `internal-http.ts` (Bearer/refresh)
- **Depends on**: RF-10, RF-11
- **Dependency Type**: Hard
- **Layer**: `frontend/src/internal/data/internal-writes.http.ts` (client DELETE) + `frontend/src/internal/pages/internal-tenants-page.tsx` (botão/diálogo) + spec em `frontend/src/internal/data/__tests__/internal-invite-http.spec.ts`
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: função de client do DELETE v1 sobre `internalJson` (envelope `adminInviteDeletionEnvelope`, erro nomeado traduzido); `handleCancelInvite` apontando para ela; texto do diálogo conforme Q-05; rota legada e seu mapeamento intocados
- **Framework Detail**: DELETE sem corpo com `userId` no path (encodeURIComponent como `tenantSegment`); sucesso preserva feedback `inviteCanceled` + reload de pendentes/cota; erro nomeado vira o estado de erro atual (`actions.failed`) sem eco; refresh único/401 do `internal-http` preservado; nenhuma UI de convidar nova, nenhuma string literal nova fora das chaves i18n existentes

#### Contexto e impacto de domínio
- **Description**: trocar o produtor do botão sem trocar a tela: o mesmo diálogo/estado/feedback passam a cancelar **e** excluir. A rota só-trilha e o mapeamento `admin_cancel_invite` ficam vivos para seus consumidores atuais, declarados legados — destino em fatia própria (Q-05).
- **Domain Impact**: é o cutover visível da fatia; botão que crê excluir sem excluir (ou vice-versa) quebra a confiança do operador no golpe único.

#### 🛡️ Enforcement técnico
- **Rule**: D-02/D-03 (`ADR.md` §4); SPEC §5.3 nota; RESEARCH §4.2.
- **Failure Mode**: página ainda chamando `invite-cancellations`; texto de consequência inventado sem HITL de Q-05; tocar a rota legada ou seu spec; criar formulário/botão de convidar; literal nova em componente.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** convite pendente na lista, **Quando** o operador confirma no botão migrado, **Então** o DELETE novo roda, a lista recarrega sem o convite, o feedback atual aparece e o usuário some do Auth (conferido em RF-13).
- **Cenário 2 (Falha)**: **Dado** erro nomeado do DELETE (409/500/403), **Quando** a tela trata, **Então** o estado de erro atual é exibido, a lista não mente sucesso e nada ecoa e-mail/detalhe.
- **Cenário 3 (Borda)**: **Dado** a rota legada viva, **Quando** seus consumidores atuais chamam `admin_cancel_invite`, **Então** o comportamento só-trilha segue byte-a-byte (specs verdes) e o botão não a invoca mais.

#### 🛠️ Implementação (TDD — teste primeiro)
1. `internal-invite-http.spec.ts`: TDD FIRST — path/método/envelope do DELETE, tradução de erro nomeado, proibidos antes da rede; observar falha antes do client.
2. Client: função do DELETE em `internal-writes.http.ts` ao lado (sem alterar) do mapeamento legado.
3. Página: `handleCancelInvite` passa a chamar o client novo; diálogo só muda com o registro de Q-05 — sem registro, este passo para e o restante conclui sem o texto.
4. Greps de prova: página sem `invite-cancellations`, diff sem rota legada/tela nova, `check:internal` verde.

#### 🏁 DoD (binário)
1. **PASS se** botão chama o DELETE novo (spec + grep) com estados/feedback preservados; **FAIL se** ainda roteia ao cancel só-trilha.
2. **PASS se** texto de exclusão no diálogo corresponde ao registro de Q-05 ou a task registra o item parado por falta dele; **FAIL se** redação inventada.
3. **PASS se** `git diff` mostra rota legada, seu mapeamento e telas byte-a-byte fora do botão/diálogo, 0 UI de convidar; **FAIL se** qualquer toque fora do escopo.

---

### RF-13 — Smoke: convidar, excluir conferindo o Auth, cota, 2º operador

- **Source SPEC**: `SPEC.md` §8.1 RF-13 · §9; PRD §12 checklist
- **Constraint Ref**: `ADR.md` §7; RESEARCH §5 cenário 15; `internal-tenants-page.tsx:349-445`
- **Depends on**: RF-11, RF-12
- **Dependency Type**: Hard
- **Layer**: browser real em staging local (tela `/internal` de tenants, 375/1280) + chamadas autenticadas de API + conferência no Auth/fixture + registro do smoke
- **Task Type**: Test
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: registro de smoke (passo a passo com Network/Console, contagens e conferência de ausência no Auth) + checklist do PRD §12 marcado só com execução
- **Framework Detail**: convite via API autenticada com e-mail descartável (D-02: sem UI nova) aparecendo na seção de pendentes existente; exclusão pelo botão migrado; leitura no provider/fixture provando o usuário fora do Auth; cota excedida por fixture ⇒ 429; operador B negado na API e na tela; limpeza da fixture ao final

#### Contexto e impacto de domínio
- **Description**: provar no browser real o efeito ponta a ponta que os ITs provam por partes — convidar aparece, excluir some da lista **e** do Auth — com o 2º operador negado e console limpo. É o aceite herdado do ciclo (contrato + smoke + suíte verde), com golden BLOQUEADO declarado.
- **Domain Impact**: sem smoke, um convite que não alimenta a lista derivada (ou exclusão que não sai do Auth) passaria despercebido pelos ITs de unidade de rota.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §7; PRD §12; SPEC §9.
- **Failure Mode**: smoke só por API sem olhar a tela; exclusão "conferida" pela lista sem ler o Auth; 401 em página limpa não registrado; checklist marcado sem execução.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** sessão de A limpa, **Quando** convida e-mail descartável via API e exclui pelo botão, **Então** o convite aparece em pendentes, some ao excluir e o usuário está ausente do Auth conferido na fonte; 375/1280 sem quebra.
- **Cenário 2 (Falha)**: **Dado** cota excedida na fixture e operador B na tela/API, **Quando** executam, **Então** 429 nomeado na cota e negação nomeada de B, ambos com 0 escrita nova.
- **Cenário 3 (Borda)**: **Dado** página carregada do zero, **Quando** o smoke roda inteiro, **Então** 0 401 em página limpa e console 0 ERROR/WARN.

#### 🛠️ Implementação (TDD — teste primeiro)
1. Escrever o roteiro do smoke como checklist executável antes de rodar (fixture, operadores, e-mails descartáveis, conferência no Auth, limpeza).
2. Executar em browser real (375 e 1280 na tela de tenants) registrando Network/Console e cada desfecho; QA reexecuta após a integração com o frontend.
3. Marcar o checklist do PRD §12 só nos itens executados; rotular D-06 BLOQUEADO e E2 aberto no registro.

#### 🏁 DoD (binário)
1. **PASS se** convidar⇒pendentes e excluir⇒fora da lista **e** fora do Auth estão registrados com evidência; **FAIL se** qualquer elo só afirmado.
2. **PASS se** cota⇒429 e B negado com 0 escrita estão registrados; **FAIL se** não exercitados.
3. **PASS se** 0 401 em página limpa, console limpo e 375/1280 conferidos; **FAIL se** qualquer um não medido ou sujo sem registro.

---

### NFR-01 — Fronteira de domínio e teste de fronteira

- **Source SPEC**: `SPEC.md` §8.1 NFR-01 · §7.1
- **Constraint Ref**: `ADR.md` §4/§8; PRD NFR-02/M10; molde `admin-writes-boundary.spec.ts`; `backend/scripts/check-boundaries.mjs`
- **Depends on**: RF-07
- **Dependency Type**: Hard
- **Layer**: `backend/apps/control-plane/src/admin-invites/domain/**` + `backend/apps/control-plane/test/admin-invite-boundary.spec.ts`
- **Task Type**: Test
- **Priority**: P0
- **Risk Level**: Medium
- **Parallelizable**: No
- **Artifact**: teste de fronteira verde + saída dos greps de imports proibidos
- **Framework Detail**: `domain/` importa só tipos/erros puros do próprio módulo; ports declarados no domínio, implementados nos adapters; nenhum outro módulo importa `admin-invites` fora de `public/`; nenhum `@Global()`

#### Contexto e impacto de domínio
- **Description**: manter o domínio substituível por Java (ACL do contrato v1) desde o esqueleto: Nest, Drizzle, driver PG, SQL e tipos/cliente Supabase ficam fora do `domain/`.
- **Domain Impact**: vazamento de framework na primeira tarefa vira acoplamento permanente do módulo.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §8; SPEC §7.1.
- **Failure Mode**: import proibido "só para resolver rápido"; port concreto vazando para o domínio; outro módulo importando adapter.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** o módulo completo, **Quando** o teste de fronteira e o `check-boundaries` rodam, **Então** verdes com os greps zerados.
- **Cenário 2 (Falha)**: **Dado** import proibido introduzido, **Quando** o teste roda, **Então** falha nomeando o arquivo/import.
- **Cenário 3 (Borda)**: **Dado** necessidade de tipo externo legítima, **Quando** avaliada, **Então** entra como port de domínio, nunca como import de adapter/cliente.

#### 🛠️ Implementação (TDD — teste primeiro)
1. `admin-invite-boundary.spec.ts`: TDD FIRST — greps de imports proibidos e exports só `public/`; observar falha/verde sobre o esqueleto de RF-07.
2. Corrigir vazamentos movendo tipos para o domínio e concretas para adapters.
3. Rodar `check-boundaries` e registrar as saídas.

#### 🏁 DoD (binário)
1. **PASS se** greps no `domain/` ⇒ 0 e fronteira + `check-boundaries` verdes registrados; **FAIL se** qualquer import proibido.
2. **PASS se** exports do módulo são só `public/` (spec de exports); **FAIL se** lateral exposto.

---

### NFR-02 — Segurança: segredo confinado, sem claims, sem PII

- **Source SPEC**: `SPEC.md` §8.1 NFR-02 · §4
- **Constraint Ref**: `ADR.md` §13; PRD NFR-03/M6; RESEARCH §7 R-I5/R-I9/R-I11; `index.ts:10-12,115-117`
- **Depends on**: RF-11
- **Dependency Type**: Hard
- **Layer**: módulo `admin-invites` inteiro + frontend tocado (grep) + varredura de bundle/logs nos testes de autorização
- **Task Type**: Test
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: relatórios de grep/varredura registrados (segredo só em `adapters/auth` via env; 0 claim montada; 0 PII em corpo/log/comentário)
- **Framework Detail**: padrões proibidos nomeados no relatório — `service_role` fora de `adapters/auth` (e, no frontend, qualquer ocorrência nova), `request.jwt`/`set_config` de claims, cliente Supabase no módulo, e-mail/`sub` em mensagens de erro; revisão de comentários do diff novo

#### Contexto e impacto de domínio
- **Description**: provar por varredura executável as três proibições estruturais: segredo confinado ao adapter do servidor, nenhuma identidade forjada para satisfazer o SQL legado, nenhum eco de PII ao traduzir o contrato.
- **Domain Impact**: um `service_role` no bundle ou uma claim montada no adapter anulam a fronteira que as fatias 1–4 construíram — por isso a prova é grep + comportamento, não revisão ocular.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §13; SPEC §4.
- **Failure Mode**: segredo lido no controller/domain; claim semeada "só para a réplica funcionar"; detalhe do provider vazando em mensagem de erro; e-mail em log de debug comitado.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** o diff completo da fatia, **Quando** os greps e varreduras rodam, **Então** `service_role` aparece só em env dentro de `adapters/auth`, 0 claim/cliente Supabase no módulo e 0 PII nos corpos/logs exercitados.
- **Cenário 2 (Falha)**: **Dado** qualquer ocorrência proibida, **Quando** o relatório é lavrado, **Então** a task falha nomeando arquivo:linha e a fatia não fecha.
- **Cenário 3 (Borda)**: **Dado** comentário novo citando o mecanismo (sem valor), **Quando** revisado, **Então** nenhum segredo, DSN, e-mail real ou detalhe de provedor consta.

#### 🛠️ Implementação (TDD — teste primeiro)
1. Escrever a lista de padrões proibidos como asserções executáveis (greps + asserções de corpo/log de RF-11) antes da varredura.
2. Executar sobre módulo, migration `016` e frontend tocado; registrar ocorrências por arquivo:linha.
3. Corrigir cada ocorrência na origem (mover segredo para o adapter, remover claim/PII) e reexecutar até zerar.

#### 🏁 DoD (binário)
1. **PASS se** greps registram segredo só em env de `adapters/auth` e 0 claim/cliente no módulo; **FAIL se** qualquer ocorrência fora.
2. **PASS se** corpos/logs de todos os erros exercitados estão sem PII/segredo/detalhe; **FAIL se** qualquer vazamento.
3. **PASS se** `git diff` sem segredo/DSN/e-mail real em código, teste ou comentário; **FAIL se** qualquer item.

---

### NFR-03 — Afirmação limitada: D-06 BLOQUEADO, E2 e P-E2 abertos

- **Source SPEC**: `SPEC.md` §8.1 NFR-03 · §13.2
- **Constraint Ref**: `ADR.md` §5/§7, §11 Q-06/Q-08; PRD NFR-05/PRE-10; RESEARCH §6 (D-06), §7 R-I6
- **Depends on**: RF-13
- **Dependency Type**: Hard
- **Layer**: artefatos de fechamento (registro de smoke, handoffs, comentários de PR quando houver) + `git diff` de config/policy
- **Task Type**: Test
- **Priority**: P0
- **Risk Level**: Medium
- **Parallelizable**: No
- **Artifact**: checklist de redação verificado (frases proibidas ausentes) + diff de produção vazio registrado
- **Framework Detail**: frases proibidas — isolamento em produção, paridade golden, provedor/grant/DSN de produção afirmados; frases obrigatórias — E1 staging local, D-06 BLOQUEADO sem baseline, E2/P-E2 abertos, fixture descartável com limpeza

#### Contexto e impacto de domínio
- **Description**: manter a linguagem do fechamento dentro da prova que existe: matriz IT em staging local é evidência forte, mas não é golden nem E2. Topologia/grants de staging para a `016` e o provider seguem decisão de ops declarada.
- **Domain Impact**: uma frase de isolamento antecipada vira premissa falsa para as fatias seguintes; o gate de linguagem é barato e binário.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §5/§7; SPEC §13.2.
- **Failure Mode**: "isolado em produção", "golden verde" ou provider de produção afirmados sem E2/baseline; config/policy/grant de produção no diff.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** o fechamento redigido, **Quando** a checklist roda, **Então** só as frases permitidas constam e o diff de produção está vazio.
- **Cenário 2 (Falha)**: **Dado** frase proibida encontrada, **Quando** a checklist roda, **Então** a task falha e o texto volta para revisão antes de qualquer handoff.
- **Cenário 3 (Borda)**: **Dado** fixture encerrada, **Quando** a limpeza é conferida, **Então** 0 conta/e-mail de teste residual e 0 segredo registrado.

#### 🛠️ Implementação (TDD — teste primeiro)
1. Escrever a checklist de redação (frases proibidas e permitidas) antes do fechamento; aplicar sobre PR, comentários e handoff propostos.
2. Rotular o artefato de paridade como fixture E1 (não golden) com dono qa-engineer.
3. Revisar `git diff` por config, policy ou grant de produção ⇒ vazio; registrar a limpeza da fixture.

#### 🏁 DoD (binário)
1. **PASS se** fechamento declara D-06 BLOQUEADO mais E2/P-E2 abertos mais E1 local; **FAIL se** qualquer afirmação além disso.
2. **PASS se** `git diff` sem config, policy ou grant de produção; **FAIL se** qualquer item.
3. **PASS se** fixture encerrada e limpa e handoff sem segredo ou dado real; **FAIL se** resíduo.

---

### NFR-04 — Gates, evidência e rastreabilidade

- **Source SPEC**: `SPEC.md` §8.1 NFR-04 · §8.3 · §9 · §12
- **Constraint Ref**: `ADR.md` §7; PRD NFR-04/M9; `harness.config.json` (comandos canônicos)
- **Depends on**: RF-13, NFR-01, NFR-02, NFR-03
- **Dependency Type**: Hard
- **Layer**: raiz do repo mais `backend/` mais AF-12 (comentário por gate, quando executado)
- **Task Type**: Test
- **Priority**: P0
- **Risk Level**: Medium
- **Parallelizable**: No
- **Artifact**: saídas cruas dos gates mais checks estruturais no handoff; nenhum resultado reivindicado sem execução
- **Framework Detail**: `check-adr` 37/37; `runPrdChecks` `ok=true`; backend `test:run`/`test:gate`/`typecheck`/`build`; raiz `test:run`/`typecheck`/`check:internal`; spec-gate 9/9 e tasks-gate 9/9 (§12 da SPEC e §6 deste arquivo)

#### Contexto e impacto de domínio
- **Description**: fechar a unidade ADR-001 com evidência executável: forma (37/37), ledger (`ok=true` com PRD-01/ADR-01/ADR-02 PASS — ADR-01 destravado por esta SPEC mais TASKS, fontes do RESEARCH já atendidas em §13.3 da SPEC) e suítes completas. Gate pulado ou FAIL escondido reprova o fechamento.
- **Domain Impact**: é o anti-done-sem-prova da unidade; o merge humano depende destas saídas.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §7; SPEC §9/§12.
- **Failure Mode**: resultado reivindicado sem execução; FAIL omitido do handoff; suíte parcial passada como completa; transição de AF-12 sem comentário por gate.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** a implementação completa, **Quando** todos os comandos rodam, **Então** 37/37, `ok=true`, suítes 0 falhas — saídas registradas.
- **Cenário 2 (Falha)**: **Dado** qualquer gate vermelho, **Quando** o handoff é escrito, **Então** a saída crua está no handoff e a fatia não é declarada concluída.
- **Cenário 3 (Borda)**: **Dado** `ADR-01` conferido pós-SPEC/TASKS, **Quando** o diagnóstico de §13.3 da SPEC é conferido, **Então** PASS integral sem edição no RESEARCH.

#### 🛠️ Implementação (TDD — teste primeiro)
1. Rodar primeiro os checks estruturais (baratos) e registrar a saída crua; só então as suítes completas.
2. Backend: `npm run test:run`, `npm run test:gate`, `npm run typecheck`, `npm run build` (em `backend/`).
3. Raiz: `npm run test:run`, `npm run typecheck`, `npm run check:internal`.
4. Consolidar no handoff: contagens 37/37, `runPrdChecks`, spec-gate 9/9, tasks-gate 9/9, decisões e pendências (D-06, D-07, E2, Q-04/Q-05) — sem auto-aprovação.

#### 🏁 DoD (binário)
1. **PASS se** `check-adr` 37/37 e `runPrdChecks` `ok=true` (PRD-01/ADR-01/ADR-02 PASS) com saída registrada; **FAIL se** qualquer FAIL omitido.
2. **PASS se** backend e raiz completos com exit 0 após execução real; **FAIL se** suíte parcial ou não executada reivindicada.
3. **PASS se** gates 9/9 e 9/9 conferidos item a item; **FAIL se** score sem relatório.

---

## 5. Notas de execução

- **Ordem**: RF-01 primeiro; veredito destrava RF-02/RF-03. RF-02 destrava RF-04; RF-01+RF-04 destravam RF-05 (HITL); RF-05 destrava RF-06; spikes completos + contrato destravam RF-07. POST/cota/DELETE (RF-08..RF-10) só após o esqueleto; authz (RF-11) após as 3; frontend (RF-12) após RF-10/RF-11; smoke (RF-13) por último.
- **HITL**: escrita de teste não exige HITL; código, branch, PR, cutover do botão, mapa Q-04 (RF-05), texto de Q-05 (RF-12 parcial) e qualquer grant de staging/produção exigem os eventos humanos próprios. `ADR.md` segue `proposed` até aprovação técnica humana observável — esta SPEC/TASKS não aprovam o ADR.
- **Sem checkbox**: tarefas nascem sem marcação; conclusão é evidência (saída de comando ou smoke), não edição deste arquivo.
- **Fora**: UI de convidar, destino/remoção da rota só-trilha, `admin-invite-user`/remoção de `supabase/`, recuperação de senha, provisionamento do tenant do convidado, produção, SPEC/TASKS de feature inteira, código, config, estado e Jira neste batch.

## 6. tasks-gate — relatório item a item

| # | Item (`asserts/tasks-gate.md`) | Veredito | Justificativa |
|---|---|---|---|
| 1.1 | Traceability 1:1 | ✅ | 17 requisitos da SPEC (§8.4) ↔ 17 linhas da sprint (§2) ↔ 17 seções `### <ID>` (§4); sem órfãos nem IDs inventados. |
| 1.2 | Metadata Enrichment | ✅ | Toda task tem Priority, Risk, Task Type, Depends on e Dependency Type preenchidos (§4). |
| 1.3 | Layer-to-Folder Mapping | ✅ | Paths físicos por task seguem o molde das fatias 3–4 (`admin-invites/**`, `backend/migrations/016*`, testes em `backend/apps/control-plane/test/`, frontend em `src/internal/data/`). |
| 2.1 | BDD Scenarios | ✅ | Toda task tem Cenário 1 de sucesso, Cenário 2 de falha e Cenário 3 de borda em Dado/Quando/Então (§4). |
| 2.2 | TDD Order | ✅ | Passo 1 de toda task escreve o teste/roteiro executável antes da implementação (§4); spikes escrevem o roteiro antes de rodar. |
| 2.3 | Granularidade | ✅ | Tasks atômicas executáveis em menos de 2 horas cada (complexidade 1–5 na sprint); spikes timeboxed pelo RESEARCH §9. |
| 3.1 | Mermaid Graph | ✅ | §3 com os 17 IDs, 0 ciclo e 0 órfão (raiz RF-01, spike S-I1). |
| 3.2 | Consistency Check | ✅ | Nenhuma macro-task fora da SPEC: RF-05 é requisito explícito (SPEC §8.1, fecha Q-04 do ADR) e RF-13 é o smoke do PRD §12 — nenhum ID inventado. |
| 4.1 | DoD Per Task | ✅ | Toda task fecha com DoD binário PASS/FAIL item a item (§4). |

**Cálculo**: 9 itens, 9 atendidos, 0 N/A; `score = 9/9 × 100 = 100%`. Gaps: **nenhum**.
