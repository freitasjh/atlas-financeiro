<!-- scope: adr/ADR-001 -->
# Execution Backlog — ADR-001: escritas admin do control-plane no Nest (4 endpoints POST v1, reserva B transacional)

## 1. Traceability Context

- **Layout vigente (por ADR)**: `Source ADR`: `.spec/prd/control-plane-admin-writes-nest/ADRs/ADR-001-writes-borda/ADR.md` · `Source SPEC`: o `SPEC.md` do mesmo diretório. Não há `PLAN.md` — o ADR já é o plano.
- **Goal**: explodir cada um dos 16 `RF`/`NFR` da SPEC em ticket TDD-ready, com metadados, BDD de sucesso/falha/borda e teste antes da implementação. **RF-01..RF-03 (spikes S-W1/S-W2/S-W3) são as primeiras tasks executáveis**: backlog de escrita (RF-05..RF-09) só nasce com os três vereditos binários registrados; S-W1 com bloqueio de ops **para a fatia inteira**.
- **Escopo desta revisão (2026-12-13)**: somente este arquivo e `SPEC.md` no diretório do ADR. **Nenhuma task abaixo foi executada**; nenhum checkbox existe neste arquivo; nenhuma dependência, migration, config, estado, branch, commit ou PR foi criado.
- **Decisões fixas (D-02..D-05 + fechamentos do ADR §4)**: POST por escrita sob envelope v1 com miolo legado e `rejected`=200 com outcome; `p_competencia`/`p_contract_version` fora do v1 inicial; reserva B transacional (1 TX/escrita, `FOR UPDATE` override, advisory locks cancel/repair, GUCs legadas, trilha `p_actor`); register não-idempotente e ator nulo de trigger aceitos e declarados; paridade literal + mapa nomeado; guards `super_admin` sem `@AllowMfaPending`; `first-access-*` sem equivalente; frontend com allowlist legada vazia e substituta nomeada.
- **Rastreio**: PRD §16 aprovado (`PRD.md:310-316`); RF-01..RF-06 e NFR-01..NFR-05 do PRD em `PRD.md:110-122`; RESEARCH (390 linhas) com inventário §3 e prova §5; Jira `AF-10` em Development Ready; divergências D-06 BLOQUEADO e E2 aberto (SPEC §13.2).
- **Brain**: notas lidas integralmente neste ciclo: `regras/projetos/atlas-financeiro/control-plane-admin-writes-decisoes`, `regras/projetos/atlas-financeiro/control-plane-admin-writes-ciclo`. Nenhum achado do brain é fonte de estado de arquivo — os fatos vêm de `arquivo:linha` na `SPEC.md` §13.1.

## 2. Sprint Summary

| Phase | Task ID | Type | Priority | Risk | Complexity | Status |
|---|---|---|---|---|---|---|
| P0 — spike S-W1 | RF-01 | Infra | P0 | High | 3 | Todo |
| P0 — spike S-W2 | RF-02 | Test | P0 | High | 3 | Todo (depende de RF-01) |
| P0 — spike S-W3 | RF-03 | Test | P0 | High | 2 | Todo (depende de RF-01) |
| P0 — contrato | RF-04 | API | P0 | High | 3 | Todo |
| P0 — módulo+014 | RF-05 | API | P0 | High | 5 | Todo |
| P0 — escritas | RF-06 | API | P0 | High | 5 | Todo |
| P0 — escritas | RF-07 | API | P0 | High | 3 | Todo |
| P0 — escritas | RF-08 | API | P0 | High | 4 | Todo |
| P0 — escritas | RF-09 | API | P0 | High | 5 | Todo |
| P0 — authz | RF-10 | API | P0 | High | 3 | Todo |
| P1 — frontend | RF-11 | API | P0 | High | 4 | Todo |
| P1 — smoke | RF-12 | Test | P0 | High | 4 | Todo (D-06 sem baseline) |
| P1 — fronteira | NFR-01 | Test | P0 | Medium | 2 | Todo |
| P1 — segurança | NFR-02 | Test | P0 | High | 3 | Todo |
| P1 — E2/golden | NFR-03 | Test | P0 | Medium | 2 | Todo (E2 aberto; D-06 BLOQUEADO) |
| P2 — gates | NFR-04 | Test | P0 | Medium | 3 | Todo |

> 16 IDs na tabela ↔ 16 seções `### <ID> — <título>` na §4 ↔ 16 requisitos em `SPEC.md` §8.1/§8.2 (`RF-01..RF-12`, `NFR-01..NFR-04`). Sem órfãos e sem ID inventado. 1:1 com `SPEC.md` §8.4.

## 3. Dependency Graph

```mermaid
graph TD
    RF-01 --> RF-02
    RF-01 --> RF-03
    RF-01 --> RF-05
    RF-02 --> RF-05
    RF-03 --> RF-05
    RF-04 --> RF-05
    RF-05 --> RF-06
    RF-05 --> RF-07
    RF-05 --> RF-08
    RF-05 --> RF-09
    RF-05 --> RF-10
    RF-05 --> NFR-01
    RF-05 --> NFR-02
    RF-06 --> RF-11
    RF-06 --> RF-12
    RF-07 --> RF-11
    RF-08 --> RF-11
    RF-08 --> RF-12
    RF-09 --> RF-11
    RF-09 --> RF-12
    RF-10 --> RF-11
    RF-10 --> RF-12
    RF-10 --> NFR-02
    RF-11 --> RF-12
    RF-12 --> NFR-03
    RF-12 --> NFR-04
    NFR-01 --> NFR-04
    NFR-02 --> NFR-04
    NFR-03 --> NFR-04
```

Todos os 16 IDs aparecem no grafo; 0 ciclo e 0 órfão (raízes `RF-01` spike S-W1 e `RF-04` contrato). RF-01 é a primeira task executável: sem grants provados sob `SET LOCAL ROLE`, RF-02/RF-03/RF-05 não implementam — e se o veredito for bloqueio de ops, a fatia para ali. RF-04 pode ser escrita em teste em paralelo ao spike. **D-06** mantém golden formal BLOQUEADO (RF-12/NFR-03), **E2** é pré-condição de qualquer frase de isolamento (NFR-03/NFR-04) — nenhuma é pré-condição de escrita de teste.

---

## 4. Task Backlog

### RF-01 — Spike S-W1: grants de escrita sob SET LOCAL ROLE e fallback de ops

- **Source SPEC**: `SPEC.md` §8.1 RF-01 · §5.2 · §13.2 (P-W1/P-W2/P-W4)
- **Constraint Ref**: `ADR.md` §11 Q-01/Q-03; RESEARCH §9 S-W1, §8 P-W1/P-W2/P-W4, §7 R-W1/R-W8; `012:157-164`; `control-plane-app-role.ts:10-31`; fixture atual `admin-reads-db.spec.ts:14-21`
- **Depends on**: — (raiz do grafo; primeira task executável)
- **Dependency Type**: Hard
- **Layer**: staging local/PG real descartável + registro no artefato da task; candidato da `014` só como roteiro, sem migration aplicada em ambiente compartilhado/produção
- **Task Type**: Infra
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: veredito binário registrado (grants concedíveis + lista final da `014`, ou relatório de bloqueio de ops) com saída crua, sem DSN/segredo
- **Framework Detail**: SQL real dentro de `BEGIN`/`SET LOCAL ROLE control_plane_app_role`/`ROLLBACK`: conceder grants candidatos mínimos por tabela, setar GUCs do legado (`app.tenant_write`, `app.tenant_reason`), executar 1 override e 1 repair mínimos por SQL direto, inspecionar espelho + todas as linhas de `admin_audit` (contagem, ator, reason)

#### Contexto e impacto de domínio
- **Description**: responder, com comando/SQL real, se o papel da app consegue escrever nas tabelas das 4 escritas com grants mínimos concedíveis no ambiente, qual o papel efetivo dentro da TX, como a guarda `tenants_write_guard` (`0028:63-95`) e os triggers se comportam sob o papel, e se espelho+trigger reproduzem as linhas do legado exceto o ator (P-W1/P-W2/P-W4). O resultado fecha a lista da `014` ou **para a fatia como bloqueio de ops** — sem `BYPASSRLS`, sem superuser no adapter, sem palpite.
- **Domain Impact**: é o gate físico da fatia; sem ele, o desenho transacional pode nascer inexequível ou "resolver" grants afrouxando segurança em silêncio.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §11 Q-01/Q-03, §13; SPEC §5.2; RESEARCH §9 S-W1.
- **Failure Mode**: veredito por inferência (sem SQL real); conceder `BYPASSRLS` ou grant amplo para "passar"; escrever fora de `SET LOCAL ROLE`; usar a conexão superuser como se fosse o papel da app; DSN/segredo no registro.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** staging/PG descartável com grants candidatos concedidos, **Quando** 1 override e 1 repair rodam sob `SET LOCAL ROLE` com as GUCs, **Então** o efeito e as linhas de auditoria (explícitas + trigger, estas com ator nulo) conferem com o legado e a lista final da `014` fica registrada.
- **Cenário 2 (Falha)**: **Dado** grants mínimos não concedíveis ao papel no ambiente, **Quando** o spike roda, **Então** a task **para com relatório de bloqueio de ops** (evidência crua + o que falta de ops), sem aplicar contorno algum.
- **Cenário 3 (Borda)**: **Dado** o ator nulo das linhas de trigger observado, **Quando** as linhas são inspecionadas, **Então** action/from/to/reason conferem e a divergência de ator entra no veredito como caso esperado (DV-04), não como falha.

#### 🛠️ Implementação (TDD — teste primeiro)
1. Escrever o roteiro de S-W1 como asserção executável antes de rodar: lista de grants candidatos, TX com rollback, SQL mínimo das 2 escritas, saída esperada dos dois ramos (lista da `014` ou bloqueio de ops).
2. Executar em staging/PG real descartável; registrar saída crua sem DSN/host/credencial (papel efetivo via `current_user` dentro da TX incluso).
3. Lavrar o veredito binário item a item (P-W1, P-W2, P-W4); no ramo bloqueio, nomear o dono de ops e parar — RF-02/RF-03/RF-05 não nascem.

#### 🏁 DoD (binário)
1. **PASS se** o veredito cita a saída real e fecha lista de grants ou bloqueio de ops; **FAIL se** inferência sem SQL.
2. **PASS se** ramo bloqueio ⇒ 0 `BYPASSRLS`, 0 superuser, 0 escrita de adapter iniciada; **FAIL se** qualquer contorno aplicado.
3. **PASS se** 0 segredo/DSN no registro e fixture descartável limpa; **FAIL se** vazamento ou resíduo.

---

### RF-02 — Spike S-W2: advisory locks serializando cancel/repair concorrentes

- **Source SPEC**: `SPEC.md` §8.1 RF-02 · §5.4 · §13.2 (P-W3)
- **Constraint Ref**: `ADR.md` §11 Q-01; RESEARCH §9 S-W2, §3.3–§3.4, §7 R-W3; `0081:75-99`; `0079:185-209`
- **Depends on**: RF-01
- **Dependency Type**: Hard
- **Layer**: PG real de staging (2 sessões) + registro no artefato da task
- **Task Type**: Test
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: veredito binário (serializa ou achado de desenho) com contagens antes/depois e ordem de término, sem DSN/segredo
- **Framework Detail**: `pg_advisory_xact_lock(hash)` por alvo (`p_target`) no cancel e por tenant (`p_tenant`) no repair, dentro da TX de cada escrita mínima; 2 sessões simultâneas por escrita, medindo efeito único e o resultado sequencial da 2ª

#### Contexto e impacto de domínio
- **Description**: provar com 2 sessões reais que a trava consultiva transacional serializa cancel e repair — o legado duplica efeito sem lock (RESEARCH §3.3–§3.4) e a fatia fecha esse furo por decisão D-03 (DV-05). Mede também a interação com o `FOR UPDATE` do override (sem deadlock entre mecanismos).
- **Domain Impact**: é a prova física de M7 para as duas escritas sem lock natural; sem ela, RF-08/RF-09 nascem no achismo.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §4 linha 2, §10 DV-05; SPEC §5.4; RESEARCH §9 S-W2.
- **Failure Mode**: concorrência simulada com pool fake/1 sessão; medir só "não estourou erro" sem contar linhas; deadlock tratado como sucesso.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** 2 sessões concorrentes no mesmo alvo/tenant, **Quando** cancel e repair mínimos rodam com o advisory lock, **Então** exatamente 1 efeito integral e o 2º resultado sequencial limpo (`false`/estado), 0 duplicação.
- **Cenário 2 (Falha)**: **Dado** lock que não serializa ou deadlocka, **Quando** o spike roda, **Então** o desenho volta como achado registrado e RF-08/RF-09 não implementam sobre ele.
- **Cenário 3 (Borda)**: **Dado** override concorrente com `FOR UPDATE` na mesma fixture, **Quando** as escritas disputam, **Então** nenhuma trava fecha a outra em deadlock.

#### 🛠️ Implementação (TDD — teste primeiro)
1. Escrever o roteiro S-W2 como IT executável antes de rodar: 2 sessões, contagens antes/depois, ordem de término esperada dos dois ramos.
2. Executar cancel e repair concorrentes em PG real; registrar contagens e término por sessão.
3. Lavrar o veredito (serializa / achado) com a chave de lock final por escrita.

#### 🏁 DoD (binário)
1. **PASS se** cada escrita mostra exatamente 1 efeito integral sob concorrência; **FAIL se** duplicação ou erro cru.
2. **PASS se** 0 deadlock observado (ou achado registrado com desenho alternativo nomeado); **FAIL se** deadlock silencioso.
3. **PASS se** contagens antes/depois estão no registro sem DSN/segredo; **FAIL se** veredito sem evidência.

---

### RF-03 — Spike S-W3: atomicidade audit↔token do register sob falha forçada

- **Source SPEC**: `SPEC.md` §8.1 RF-03 · §5.4; RESEARCH §9 S-W3, §5 cenário 7
- **Constraint Ref**: `ADR.md` §11 Q-01; PRD PRE-02; `0033:367-372`
- **Depends on**: RF-01
- **Dependency Type**: Hard
- **Layer**: PG real de staging + registro no artefato da task
- **Task Type**: Test
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: veredito binário (rollback total ou achado) com contagens nas duas tabelas, sem DSN/segredo
- **Framework Detail**: protótipo mínimo em 1 TX (INSERT `admin_audit` + INSERT token em `private.plan_quota_overrides`) com falha forçada no 2º INSERT; caminho feliz do protótipo gerando o par ligado por `audit_id`

#### Contexto e impacto de domínio
- **Description**: provar que o par audit+token do register é tudo-ou-nada na reserva B — a fatia 2 provou leitura transacional; escrita com duas tabelas e falha no meio é o caso que separa "transação de verdade" de "duas chamadas soltas".
- **Domain Impact**: sem esta prova, RF-07 pode nascer emitindo token sem auditoria (ou o contrário) em qualquer erro real.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §4 linha 2; SPEC §5.4; RESEARCH §9 S-W3.
- **Failure Mode**: falha simulada sem erro real de banco; contar só uma das tabelas; protótipo virar implementação escondida fora de task.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** falha forçada no 2º INSERT, **Quando** a TX do protótipo roda, **Então** 0 linha nas duas tabelas (rollback total).
- **Cenário 2 (Falha)**: **Dado** qualquer escrita parcial observada, **Quando** o spike roda, **Então** o desenho é refutado e volta como achado antes de RF-07.
- **Cenário 3 (Borda)**: **Dado** caminho feliz do protótipo, **Quando** a TX confirma, **Então** exatamente 1 par audit+token ligado por `audit_id`.

#### 🛠️ Implementação (TDD — teste primeiro)
1. Escrever o IT do protótipo antes de rodar: falha forçada + contagens nas duas tabelas + caminho feliz.
2. Executar em PG real; registrar contagens dos dois ramos.
3. Lavrar o veredito e apontar o desenho (1 TX) para RF-07.

#### 🏁 DoD (binário)
1. **PASS se** falha forçada ⇒ contagens idênticas ao estado inicial nas duas tabelas; **FAIL se** qualquer linha parcial.
2. **PASS se** caminho feliz ⇒ exatamente 1 par ligado; **FAIL se** 0, 2 ou desacoplados.
3. **PASS se** o protótipo não vira código de produto fora da task RF-07; **FAIL se** resíduo em `src/`.

---

### RF-04 — Contrato v1 aditivo: 4 schemas strictObject (D-02, params fora)

- **Source SPEC**: `SPEC.md` §8.1 RF-04 · §5.3 · §7.1
- **Constraint Ref**: `ADR.md` §4 linha 1; PRD RF-01..RF-06/NFR-01; RESEARCH §4.1 A; `v1/index.ts:1138-1153`; `frontend/src/contract/v1.ts`
- **Depends on**: — (raiz do grafo)
- **Dependency Type**: Hard
- **Layer**: `public` — `backend/libs/shared-contracts/src/v1/index.ts`; reexport em `frontend/src/contract/v1.ts`
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: 4 pares request/response (`adminSubscriptionOverrideRequest`/`...Envelope`, `adminQuotaOverrideRequest`/`...Envelope`, `adminInviteCancellationRequest`/`...Envelope`, `adminOnboardingRepairRequest`/`...Envelope`), envelope de erro reusado; `libs/shared-contracts/src/v1/__tests__/admin-writes-contract.spec.ts`
- **Framework Detail**: Zod `strictObject`, `version: z.literal('v1')`; `rejected` tipado como `data` do override (nunca no canal de erro); register com `data {registered: true}`; repair com request vazio no v1; `p_competencia`/`p_contract_version`/`p_actor`/campos de dono ausentes dos schemas; nenhum schema existente editado

#### Contexto e impacto de domínio
- **Description**: acrescentar as 4 formas ao fim do v1 sem tocar schemas existentes. O envelope é o vigente (`version` + `data`); requests são body/path da rota (§5.3) validados por `strictObject`; responses preservam a forma legada (objeto, mínimo tipado novo declarado, booleano, string de estado).
- **Domain Impact**: congela a borda Nest↔frontend antes das rotas; sem isso o cutover de RF-11 fica invisível aos testes e `p_competencia` pode entrar por inércia.

#### 🛡️ Enforcement técnico
- **Rule**: D-02 (`ADR.md` §4 linha 1); SPEC §5.3; acréscimo aditivo.
- **Failure Mode**: aceitar `user_id`/`sub`/`tenant_id` de dono ou `p_actor`; incluir `p_competencia`/`p_contract_version`; tipar `rejected` como erro; editar schema antigo.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** payload válido das 4 escritas, **Quando** os schemas validam, **Então** aceitam e os envelopes exigem `version: 'v1'`; `rejected` parseia como `data` do override.
- **Cenário 2 (Falha)**: **Dado** campo de dono, `p_actor`, `p_competencia` ou `p_contract_version`, **Quando** `safeParse` roda, **Então** rejeita nomeando o campo.
- **Cenário 3 (Borda)**: **Dado** o retorno legado `void` do register, **Quando** o contrato valida, **Então** `data {registered: true}` é a forma mínima tipada declarada.

#### 🛠️ Implementação (TDD — teste primeiro)
1. `admin-writes-contract.spec.ts`: TDD FIRST — sucesso das 4 formas, campos proibidos nomeados, `rejected` como `data`; rodar e observar falha antes dos schemas.
2. `v1/index.ts`: acrescentar os 4 pares no fim do arquivo, exportar tipos inferidos, sem tocar nenhum schema existente.
3. `frontend/src/contract/v1.ts`: reexportar os novos nomes; nenhum import de app/service/provider.

#### 🏁 DoD (binário)
1. **PASS se** os 4 pares parseiam e 0 campo proibido é aceito; **FAIL se** qualquer proibido passa.
2. **PASS se** `git diff -- backend/libs/shared-contracts/src/v1/index.ts` contém só adições; **FAIL se** linha existente é modificada/removida.
3. **PASS se** `p_competencia`/`p_contract_version` não aparecem em nenhum schema novo (grep = 0); **FAIL se** presentes.

---

### RF-05 — Módulo admin-writes: esqueleto transacional, guards e migration 014 (D-03/D-05)

- **Source SPEC**: `SPEC.md` §8.1 RF-05 · §3 · §5.2 · §5.4
- **Constraint Ref**: `ADR.md` §4 linhas 2/5, §8; padrão `admin-reads.module.ts:12-26`, `admin-reads.controller.ts:71-119`, `admin-reads.repository.ts:106`; `control-plane-app-role.ts:10-31`; `app.module.ts:15-16`
- **Depends on**: RF-01, RF-02, RF-03, RF-04
- **Dependency Type**: Hard
- **Layer**: `backend/apps/control-plane/src/admin-writes/{domain,application,adapters/http,adapters/pg,public}/**` + `app.module.ts` + `backend/migrations/014_control_plane_admin_writes.sql`
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: `admin-writes.module.ts`; `admin-writes.facade.ts` (`public/`); controller das 4 rotas §5.3; adapter pg transacional (1 TX/escrita sob `SET LOCAL ROLE`); filtro de erros nomeados; `014` só grants mínimos; specs http/grants
- **Framework Detail**: ports só para o repositório de escrita; adapter único ponto de SQL via `withControlPlaneAppRole` (BEGIN/`SET LOCAL ROLE`/COMMIT — nunca superuser); controller fino (guards + envelope); `p_actor`/`Principal.sub` semeado no adapter a partir do `Principal` do guard; GUCs de §5.4 setadas na TX certa

#### Contexto e impacto de domínio
- **Description**: criar a espinha do módulo espelhando `admin-reads`: domínio puro (tipos de escrita, erros nomeados, port), use cases finos por escrita, adapters HTTP/pg transacionais, `public/` como única superfície (facade). As 4 rotas usam `AuthGuard`+`RolesGuard('super_admin')` sem `@AllowMfaPending`; o filtro do módulo nomeia 401/403/404/409/400/500 da SPEC §4. A `014` nasce só com a lista de grants fechada por RF-01.
- **Domain Impact**: sem esta espinha as 4 escritas nascem acopladas ao Nest/SQL e a fronteira Java-ready se perde na primeira escrita; sem a `014` contida, o papel da app ganha privilégio além do desenhado.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §8; SPEC §5.2/§5.4; padrão fatias 1–2.
- **Failure Mode**: SQL/regra no domínio ou no controller; escrita fora de `SET LOCAL ROLE` ou como superuser; `@Global()`; ator vindo do payload; grant amplo ou `BYPASSRLS` na `014`.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** operador `super_admin`+MFA, **Quando** chama uma rota (ainda sem regra de negócio completa), **Então** a TX abre sob `SET LOCAL ROLE` com `p_actor` do token e o envelope v1 responde.
- **Cenário 2 (Falha)**: **Dado** payload com campo proibido, **Quando** o contrato valida, **Então** 400 nomeando o campo e nenhuma TX de escrita abre.
- **Cenário 3 (Borda)**: **Dado** RF-01 com veredito de bloqueio de ops, **Quando** a task roda, **Então** nem módulo nem `014` nascem — a fatia continua parada (grafo interrompido em RF-01).

#### 🛠️ Implementação (TDD — teste primeiro)
1. Specs de módulo/http/grants: TDD FIRST — exports só `public/`, guards sem MFA-pending nas 4 rotas, `p_actor` do `Principal`, ACL da `014` (só papel da app, só operações mínimas, 0 `BYPASSRLS`), 2ª aplicação da `014` no-op; rodar e observar falha antes da espinha.
2. `domain/`: tipos/erros puros e port de escrita; zero framework/SQL.
3. `adapters/pg`: repositório transacional sob `withControlPlaneAppRole` com o esqueleto de GUCs/locks de §5.4 (regras completas em RF-06..RF-09).
4. `application/` + `public/`: facade com um método por escrita; `admin-writes.module.ts` exporta só a facade; registrar no `app.module.ts`.
5. `adapters/http`: controller fino dos 4 POSTs §5.3 com guards, sem `@AllowMfaPending`, filtro de erros nomeados.
6. `014_control_plane_admin_writes.sql`: somente os grants mínimos da lista de RF-01; `001..013` e `supabase/migrations/**` byte-a-byte.

#### 🏁 DoD (binário)
1. **PASS se** o módulo está registrado, só `public/` exportado, 4 rotas sob guards sem MFA-pending (specs verdes); **FAIL se** import lateral ou rota crua.
2. **PASS se** `p_actor` vem só de `Principal.sub` e toda escrita abre sob `SET LOCAL ROLE` (grep: 0 superuser/0 claims semeadas); **FAIL se** qualquer outra fonte/caminho.
3. **PASS se** a `014` contém só grants mínimos da lista de RF-01, 0 `BYPASSRLS`, e `git diff` em `001..013`/`supabase/migrations/**` vazio; **FAIL se** qualquer excesso/edição.

---

### RF-06 — Override de assinatura: matriz, FOR UPDATE, trilha e concorrência

- **Source SPEC**: `SPEC.md` §8.1 RF-06 · §5.3 linha 1 · §5.4
- **Constraint Ref**: `ADR.md` §4 linhas 2–4; PRD RF-01/RF-02/M4/M7; RESEARCH §3.1, §5 cenários 1–2; `0060:251-494`
- **Depends on**: RF-05
- **Dependency Type**: Hard
- **Layer**: `admin-writes/{application,adapters}` (caso de uso + adapter do override) + IT
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: caso de uso `override-subscription`; `apps/control-plane/test/admin-writes-override.spec.ts`
- **Framework Detail**: validações antes de escrita (`btrim` >= 3 senão 400 `tenant-reason-invalid`; tenant/plano/status senão 404/400 nomeados); `FOR UPDATE` na assinatura; matriz (`trial->active/canceled`, `active->past_due`, `past_due->active`) com `rejected` = 1 trilha explícita + 0 UPDATE em 200; upgrade imediato, downgrade diferido em `pending_*`, destino `free` zerando ciclo na mesma instrução; GUC `app.tenant_reason` = motivo; **sem fatura manual** (`p_competencia` fora — 0 INSERT em `tenant_invoices`)

#### Contexto e impacto de domínio
- **Description**: ligar o override (plano/status, incl. cancelamento de assinatura) à paridade literal contra `0060`: mesmo estado final, mesmo retorno (`applied`/`rejected` com `planSlug`/`status`/`invoiceId`), mesma trilha explícita com `p_actor` e linhas de trigger com ator nulo declaradas; 2 concorrentes serializam no lock com exatamente 1 efeito integral.
- **Domain Impact**: é a escrita comercial central do painel; divergência aqui é divergência de receita/status de tenant.

#### 🛡️ Enforcement técnico
- **Rule**: D-03/D-04; SPEC §5.4; RESEARCH §3.1.
- **Failure Mode**: `rejected` virando erro HTTP ou gravando UPDATE; matriz/preço divergente; fatura manual emitida sem `p_competencia`; trilha explícita sem ator ou dupla; espelho atualizado direto pelo adapter (não via GUC).

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** fixture com assinatura, **Quando** aplica upgrade/downgrade/cancel via status, **Então** estado final, espelho e retorno conferem com `0060` e a trilha explícita tem o ator do teste.
- **Cenário 2 (Falha)**: **Dado** transição fora da matriz, **Quando** submete, **Então** 200 `rejected`, 0 UPDATE, exatamente 1 trilha explícita nova.
- **Cenário 3 (Borda)**: **Dado** 2 sessões com payloads em conflito no mesmo tenant, **Quando** concorrem, **Então** serializa no `FOR UPDATE` com exatamente um efeito integral, sem estado rasgado nem fatura.

#### 🛠️ Implementação (TDD — teste primeiro)
1. `admin-writes-override.spec.ts`: TDD FIRST (IT PG real, 2 sessões) — matriz completa, semântica de plano, `rejected`, trilhas por classe, concorrência; rodar e observar falha antes do caso de uso.
2. Ligar o caso de uso ao adapter transacional de RF-05 (lock, GUC, trilha explícita com `p_actor`).
3. Conferir espelho/trilhas consultando `tenants`, `admin_audit` por classe de ator (explícita = teste; trigger = nulo declarado) na fixture.

#### 🏁 DoD (binário)
1. **PASS se** `applied`/`rejected`/downgrade conferem com `0060` na fixture (estado + retorno); **FAIL se** qualquer divergência.
2. **PASS se** `rejected` ⇒ 200 outcome, 0 UPDATE, 1 trilha explícita; **FAIL se** erro HTTP ou escrita.
3. **PASS se** concorrência ⇒ exatamente 1 efeito integral e 0 INSERT em `tenant_invoices`; **FAIL se** duplicação/fatura.

---

### RF-07 — Register de override: audit+token atômicos (sem tela)

- **Source SPEC**: `SPEC.md` §8.1 RF-07 · §5.3 linha 2 · §5.4
- **Constraint Ref**: `ADR.md` §4 linhas 3/7; PRD RF-03/M4; RESEARCH §3.2, §5 cenário 3; `0033:333-374`
- **Depends on**: RF-05
- **Dependency Type**: Hard
- **Layer**: `admin-writes/{application,adapters}` (caso de uso + adapter do register) + IT
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: caso de uso `register-quota-override`; `apps/control-plane/test/admin-writes-register.spec.ts`
- **Framework Detail**: whitelist de 4 recursos e motivo mínimo 10 (`btrim`) senão 400 nomeado; tenant inexistente ⇒ 404; INSERT audit (`quota_override`, `p_actor`) + INSERT token em `private.plan_quota_overrides` ligados por `audit_id` na mesma TX; repetição emite novo par (não-idempotência declarada)

#### Contexto e impacto de domínio
- **Description**: ligar o register à paridade de `0033` sem tela: a prova é contrato+banco — a cada chamada válida, exatamente 1 auditoria + 1 token; a cada inválida, 0 linhas nas duas tabelas. É o endpoint 4/4 da allowlist por decisão do ADR §4 linha 7.
- **Domain Impact**: fecha a completeza da fatia; token sem auditoria libera criação acima da cota sem rastro — o pior falso positivo possível aqui.

#### 🛡️ Enforcement técnico
- **Rule**: D-03 (trilha/locks); ADR §4 linhas 3/7; SPEC §5.4.
- **Failure Mode**: audit e token em TXs separadas; recurso fora da whitelist aceito; dedupe/idempotência inventada silenciosamente; endpoint esquecido por não ter tela.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** tenant existente e recurso na whitelist, **Quando** registra com motivo >= 10, **Então** 1 linha `quota_override` + 1 token pendente com `audit_id` correspondente.
- **Cenário 2 (Falha)**: **Dado** recurso inválido, motivo curto ou tenant inexistente, **Quando** submete, **Então** 400/400/404 nomeados e 0 linha nas duas tabelas.
- **Cenário 3 (Borda)**: **Dado** repetição do mesmo payload, **Quando** submete de novo, **Então** novo par audit+token (comportamento vigente declarado; o teste fixa a declaração, não a "corrige").

#### 🛠️ Implementação (TDD — teste primeiro)
1. `admin-writes-register.spec.ts`: TDD FIRST (IT PG real) — feliz ligado por `audit_id`, os três erros com 0 escrita, repetição declarada, falha forçada no meio com rollback (reuso do desenho de RF-03); rodar e observar falha.
2. Ligar o caso de uso ao adapter transacional de RF-05.
3. Fixar em comentário de teste que a não-idempotência é paridade vigente (`0033:367-372` por chamada), não defeito desta fatia.

#### 🏁 DoD (binário)
1. **PASS se** feliz ⇒ exatamente 1 par ligado por `audit_id` na mesma TX; **FAIL se** 0/2/desacoplados.
2. **PASS se** recurso inválido/motivo curto/tenant inexistente ⇒ nomeados com 0 linha nas duas tabelas; **FAIL se** qualquer escrita.
3. **PASS se** repetição ⇒ 2º par documentado como paridade declarada; **FAIL se** dedupe silencioso ou erro novo.

---

### RF-08 — Cancel de convite (0081): advisory lock, 409 vs false

- **Source SPEC**: `SPEC.md` §8.1 RF-08 · §5.3 linha 3 · §5.4
- **Constraint Ref**: `ADR.md` §4 linhas 2–4; PRD RF-04/M4/M7; RESEARCH §3.3, §5 cenário 4; `0081:44-101` (governa); `0078:229-282` (superada, nunca fonte)
- **Depends on**: RF-05
- **Dependency Type**: Hard
- **Layer**: `admin-writes/{application,adapters}` (caso de uso + adapter do cancel) + IT
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: caso de uso `cancel-invite`; `apps/control-plane/test/admin-writes-cancel.spec.ts`
- **Framework Detail**: advisory lock por `p_target` antes da derivação; alvo vinculado (owner ou qualquer membership) ⇒ 409 `invite-not-pending` com 0 escrita; sem pedido ou já cancelado ⇒ `false` 200 com 0 escrita; sucesso ⇒ 1 trilha `tenant_onboard_invite_cancelled` com `p_actor` + `true`; reasons literais preservados (contrato cruzado com a derivação/Edge)

#### Contexto e impacto de domínio
- **Description**: ligar o cancel à guarda de `0081` (nunca ao corpo superado de `0078`, que reabre o furo de membership sem trilha) e fechar a corrida que o legado deixa: 2 concorrentes geram 1 cancelamento real. O `false` silencioso da tela é paridade preservada — feedback distinto seria decisão de produto nova.
- **Domain Impact**: é ação destrutiva sobre identidade alheia; cancelar vínculo por engano de corpo é o erro que `0081` nasceu para impedir.

#### 🛡️ Enforcement técnico
- **Rule**: D-03/D-04; SPEC §5.4; RESEARCH §3.3.
- **Failure Mode**: paridade contra `0078`; vinculado cancelando ou apagando vínculo; dois concorrentes gravando 2 trilhas; reason alterado quebrando a derivação de pendência.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** convite pendente sem vínculo, **Quando** cancela, **Então** `true` + 1 trilha com o ator do teste; repetido sequencial ⇒ `false`, 0 escrita nova.
- **Cenário 2 (Falha)**: **Dado** alvo com membership/owner, **Quando** tenta cancelar, **Então** 409 `invite-not-pending`, 0 escrita, vínculo intacto.
- **Cenário 3 (Borda)**: **Dado** 2 sessões concorrentes no mesmo alvo, **Quando** cancelam, **Então** exatamente 1 `true`+1 trilha; a 2ª lê `false` com 0 escrita.

#### 🛠️ Implementação (TDD — teste primeiro)
1. `admin-writes-cancel.spec.ts`: TDD FIRST (IT PG real, 2 sessões) — pendente, repetido, vinculado, sem pedido, concorrência, reason literal; rodar e observar falha.
2. Ligar o caso de uso ao adapter (lock de RF-02 + derivação de `0081` + trilha com `p_actor`).
3. Varrer a resposta por PII = 0 (sem e-mail/nome do convidado em corpo ou log).

#### 🏁 DoD (binário)
1. **PASS se** pendente ⇒ `true`+1 trilha única; repetido ⇒ `false` 0 escrita; **FAIL se** duplicação/erro novo.
2. **PASS se** vinculado ⇒ 409 nomeado, 0 escrita, vínculo intacto; **FAIL se** cancelou/apagou.
3. **PASS se** concorrentes ⇒ 1 `true` + 1 `false` serializados pelo lock; **FAIL se** 2 trilhas.

---

### RF-09 — Repair de onboarding: ordem de peças, pré-validações e lock por tenant

- **Source SPEC**: `SPEC.md` §8.1 RF-09 · §5.3 linha 4 · §5.4
- **Constraint Ref**: `ADR.md` §4 linhas 2–4; PRD RF-05/M4/M7; RESEARCH §3.4, §5 cenário 5; `0079:151-346`
- **Depends on**: RF-05
- **Dependency Type**: Hard
- **Layer**: `admin-writes/{application,adapters}` (caso de uso + adapter do repair) + IT
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: caso de uso `repair-onboarding`; `apps/control-plane/test/admin-writes-repair.spec.ts`
- **Framework Detail**: diagnóstico `missing` na ordem fixa (membership, acceptance, subscription); pré-validações com 0 escrita e rótulos vigentes antes de qualquer INSERT; advisory lock por tenant cobrindo diagnóstico->INSERTs->trilha; GUCs `app.tenant_write='on'`/`app.tenant_reason='onboarding'`; 1 trilha `tenant_onboard_repaired:<peca>` por peça com `p_actor`; request vazio no v1 (acceptance sem versão ⇒ manual, como hoje pela tela)

#### Contexto e impacto de domínio
- **Description**: ligar o repair à paridade de `0079`: só o que falta entra, na ordem, cada peça com sua trilha; nada completo ou pré-validação falha escreve. O concorrente serializa e recebe o estado pós-reparo — nunca colisão crua de PK vazando como 500 sem nome.
- **Domain Impact**: o banner de drift só sai com reparo real; peça duplicada ou `past_due` recriada como `active` é corrupção de onboarding vendida como sucesso.

#### 🛡️ Enforcement técnico
- **Rule**: D-03/D-04; SPEC §5.4; RESEARCH §3.4.
- **Failure Mode**: INSERT antes da pré-validação; ordem de peças trocada; adapter escrevendo em `tenants` direto (contornando o espelho/guarda); erro cru de constraint na concorrência; `p_contract_version` aceito no v1.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** tenant com drift reparável, **Quando** repara, **Então** só as peças faltantes inseridas na ordem, 1 trilha por peça, retorno = estado pós-reparo.
- **Cenário 2 (Falha)**: **Dado** role-drift/`canceled`/`past_due`/acceptance sem versão, **Quando** repara, **Então** erro nomeado com contagens idênticas (0 escrita).
- **Cenário 3 (Borda)**: **Dado** já completo ou 2ª chamada/concorrente, **Quando** repara, **Então** estado atual ou serializado, 0 escrita nova/duplicada, sem erro cru.

#### 🛠️ Implementação (TDD — teste primeiro)
1. `admin-writes-repair.spec.ts`: TDD FIRST (IT PG real, 2 sessões) — drift completo/parcial, completo, as 4 pré-validações, concorrência sem `23505` cru; rodar e observar falha.
2. Ligar o caso de uso ao adapter (lock de RF-02, GUCs, ordem de `0079`, trilha por peça com `p_actor`).
3. Conferir o espelho da assinatura inserida (linhas de trigger com ator nulo declarado, DV-04) na fixture.

#### 🏁 DoD (binário)
1. **PASS se** peças/trilhas conferem com `0079` (ordem, 1/peça, estado final); **FAIL se** divergência.
2. **PASS se** toda pré-validação ⇒ erro nomeado com contagens inalteradas; **FAIL se** qualquer escrita.
3. **PASS se** concorrentes serializam com efeito único e 0 erro cru; **FAIL se** duplicação/`23505` vazado.

---

### RF-10 — Autorização 2 donos e mapa de erros nomeados (D-04/D-05)

- **Source SPEC**: `SPEC.md` §8.1 RF-10 · §3 · §4 · §5.3
- **Constraint Ref**: `ADR.md` §4 linhas 4–6; PRD M5/M6/NFR-03; RESEARCH §4.3 A/§4.4 A; `auth.guard.ts:27-52`; `roles.guard.ts:15-29`; `admin-reads.controller.ts:71-119`
- **Depends on**: RF-05
- **Dependency Type**: Hard
- **Layer**: `admin-writes/adapters/http/**` (guards/filtro) + `apps/control-plane/test/admin-writes-authz.spec.ts`
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: filtro de erros nomeados do módulo (se estender o de RF-05, esta task o fecha nas 4 rotas); matriz 2 donos nas 4 rotas
- **Framework Detail**: `@UseGuards(AuthGuard, RolesGuard)` + `@Roles('super_admin')` por rota, **sem** `@AllowMfaPending`; 401 `operator-unauthenticated`, 403 `operator-mfa-required`/`operator-not-admin`, 400/404/409/500-residual da SPEC §4 — sempre envelope de erro v1 sem stack/PII; `rejected` nunca passa pelo filtro de erro

#### Contexto e impacto de domínio
- **Description**: provar a substituição dos gates legados (`is_admin`/`is_super_admin`/`aal2` do JWT Supabase) pelos guards do control-plane nas duas direções, com a prova que importa para escrita: negação com **0 escrita** conferida por contagem, não só por status.
- **Domain Impact**: é a prova de segurança central da fatia; 200 indevido — ou negação que escreve — anula o ganho da migração.

#### 🛡️ Enforcement técnico
- **Rule**: D-05; SPEC §3/§4.
- **Failure Mode**: `@AllowMfaPending` numa escrita; 403 cru sem nome; adapter chamado antes do guard; erro vazando stack/PII; `rejected` convertido em erro HTTP pelo filtro.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** operador A `super_admin`+MFA, **Quando** chama as 4 rotas, **Então** 200 em todas (com os efeitos das tasks de escrita).
- **Cenário 2 (Falha)**: **Dado** operador B sem papel ou A com MFA pendente, **Quando** chama qualquer rota, **Então** 403 nomeado, adapter não roda e contagens ficam idênticas.
- **Cenário 3 (Borda)**: **Dado** nenhum Bearer ou payload com campo proibido, **Quando** chama, **Então** 401 nomeado / 400 nomeando o campo — sempre com 0 escrita.

#### 🛠️ Implementação (TDD — teste primeiro)
1. `admin-writes-authz.spec.ts`: TDD FIRST — matriz completa (A/B/MFA pendente/sem Bearer) × 4 rotas + corpo exato de cada erro nomeado + contagens; rodar e observar falha antes do filtro final.
2. Fechar guards/filtro do módulo (RF-05) removendo qualquer `AllowMfaPending` residual.
3. Varredura de PII/stack nas respostas exercitadas (incl. 404/409/500-residual).

#### 🏁 DoD (binário)
1. **PASS se** A ⇒ 200 nas 4 e B/MFA-pendente ⇒ 403 nomeado com 0 escrita (contagens); **FAIL se** qualquer inversão ou escrita na negação.
2. **PASS se** todo erro tem `error` nomeado da SPEC §4 e 0 stack/PII; **FAIL se** 403 cru ou vazamento.
3. **PASS se** `grep AllowMfaPending` no módulo ⇒ 0 e `rejected` nunca vira erro HTTP; **FAIL se** presente/convertido.

---

### RF-11 — Frontend: writeInternalRpc via HTTP v1, allowlist legada vazia, G-02

- **Source SPEC**: `SPEC.md` §8.1 RF-11 · §13.2 (divergência RF-06 do PRD)
- **Constraint Ref**: `ADR.md` §4 linha 1; PRD RF-06/PRE-04; `internal-client.ts:77-82,110-117,158-177,202-212`; molde `internal-reads.http.ts`; `scripts/check-internal.mjs` (G-02); `frontend/docs/debt-files.json:225`
- **Depends on**: RF-06, RF-07, RF-08, RF-09, RF-10
- **Dependency Type**: Hard
- **Layer**: `frontend/src/internal/data/{internal-client.ts,internal-writes.http.ts}` + `frontend/src/internal/data/__tests__/internal-writes-http.spec.ts` + `frontend/docs/debt-files.json` + `scripts/check-internal.mjs` (guarda)
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: `writeInternalRpc` roteando os 4 nomes ao client HTTP v1 (novo `internal-writes.http.ts`, desempacota `data`, traduz erro nomeado sem corpo cru); allowlist legada `INTERNAL_WRITE_RPCS` vazia; teste-guarda; motivo de dívida atualizado
- **Framework Detail**: reusa `internalFetch`/`internalJson` (Bearer em memória, 1 refresh em 401, `credentials: omit`); mapa nome-legado -> rota §5.3 num único lugar, rejeitando campo fora da lista **antes** da rede (molde `internal-reads.http.ts`); união pública de nomes da fachada derivada do mapa; **substituta nomeada de G-02 = spec `internal-writes-http.spec.ts`** (0 rpc + allowlist legada vazia), com o motivo de `internal-client.ts` em `debt-files.json` reescrito (pinado agora só pela recuperação); `lib/supabase*` intocado; `callRpc`/`InternalLegacySessionError` removidos se o grep de consumidores zerar

#### Contexto e impacto de domínio
- **Description**: trocar o caminho `supabase.rpc` + `hasSupabaseSession()` das 4 escritas pelo HTTP v1, preservando a assinatura pública de `writeInternalRpc`, os tipos de tela (`SubscriptionOverrideResult`, booleano, string de estado) e as páginas — `rejected` continua sem fechar o modal, o `false` do cancel continua invisível (paridade), o repair continua devolvendo o estado. A **allowlist legada que roteava p/ `supabase.rpc` fica vazia**; quem decide a lista de nomes aceitos passa a ser o mapa HTTP (substituta nomeada, guardada pelo teste).
- **Domain Impact**: fecha a regra anti-recorrência (backend sem fiação não é migração) e retira a sessão Supabase do caminho de escrita sem tocar `lib/supabase` (recuperação segue lá).

#### 🛡️ Enforcement técnico
- **Rule**: D-02; SPEC §5.3/§13.2; G-02.
- **Failure Mode**: nome de escrita ainda via `supabase.rpc`; allowlist legada não vazia; export/tipo de página quebrado; G-02 vermelho fora do inventário; `lib/supabase*` tocado; header montado à mão fora do client.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** operador logado no control-plane (sem sessão Supabase), **Quando** uma página dispara override/cancel/repair, **Então** a resposta vem do HTTP v1 com a mesma forma/estados de antes.
- **Cenário 2 (Falha)**: **Dado** erro nomeado do endpoint (ex.: 403/409), **Quando** o client trata, **Então** a tela recebe o erro nomeado atual, sem corpo cru/PII e sem fallback silencioso para `supabase.rpc`.
- **Cenário 3 (Borda)**: **Dado** 401 do endpoint, **Quando** o client trata, **Então** 1 refresh e, persistindo, limpa a sessão — nunca cai para o legado.

#### 🛠️ Implementação (TDD — teste primeiro)
1. `internal-writes-http.spec.ts`: TDD FIRST — os 4 nomes roteiam ao HTTP (mock de fetch), traduções `p_*`->rota/corpo fiéis, campo fora da lista rejeitado antes da rede nomeando o campo, 0 chamada a `supabase.rpc`, exports/tipos preservados; rodar e observar falha antes da fiação.
2. `internal-writes.http.ts`: mapa nome -> rota §5.3 num lugar só; desempacota `data`; traduz erro nomeado em erro tipado do client (molde `InternalAdminReadError`).
3. `internal-client.ts`: `writeInternalRpc` passa ao client HTTP (gate do operador preservado); allowlist legada `INTERNAL_WRITE_RPCS` esvaziada; `callRpc` removido se o grep zerar consumidores; nenhuma página muda.
4. Atualizar `debt-files.json` (motivo de `internal-client.ts`: escritas via HTTP; pinado pela recuperação) e a guarda em `check-internal.mjs` apontando a substituta nomeada; `lib/supabase*` sem diff.

#### 🏁 DoD (binário)
1. **PASS se** `grep -rn "\.rpc(" frontend/src/internal/` ⇒ 0 nas 4 escritas e a allowlist legada está vazia (spec verde); **FAIL se** rpc remanescente ou allowlist não vazia.
2. **PASS se** exports/tipos/páginas intactos (`git diff` sem página; `check:internal` verde); **FAIL se** quebra de contrato da tela.
3. **PASS se** `git diff` em `lib/supabase*` vazio e G-02 verde com a substituta nomeada; **FAIL se** legado tocado ou guarda sem substituta.

---

### RF-12 — Smoke: override/rejected, cancel, repair visíveis; B negado; 375/1280

- **Source SPEC**: `SPEC.md` §8.1 RF-12 · §9; PRD §12 checklist/M8
- **Constraint Ref**: `ADR.md` §7; PRD M8/checklist §12; regra `checklist-fechamento-fatia-migracao`; telas `internal-tenants-page.tsx`, `internal-tenant-detail-page.tsx`
- **Depends on**: RF-06, RF-08, RF-09, RF-10, RF-11
- **Dependency Type**: Hard
- **Layer**: browser real em staging local (E2) + QA
- **Task Type**: Test
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: registro do smoke (Network/Console + contagens) nas telas afetadas + checklist do PRD §12 marcado com execução; reexecução do QA após integração
- **Framework Detail**: dev servers via scripts do repo; browser real com páginas limpas (sem sessão Supabase); console com **0 ERROR e 0 WARN**; viewports 375px e 1280px; register coberto só pela matriz de RF-07 (declarado); **D-06 golden segue BLOQUEADO** (smoke não é baseline)

#### Contexto e impacto de domínio
- **Description**: provar na tela o fluxo real com a sessão do operador: override aplicado (status/plano visíveis + reload), override rejeitado (modal aberto com o erro atual), cancel de convite (feedback + reload da lista), repair (banner de drift resolvido após o reparo) — e a negação do segundo operador sem papel com 0 escrita. Sem smoke a fatia é "backend pronto", o falso positivo que a regra anti-recorrência proíbe.
- **Domain Impact**: é o critério de aceite humano da fatia; qualquer 401 em página limpa reabre o furo que a fatia existe para fechar.

#### 🛡️ Enforcement técnico
- **Rule**: `ADR.md` §7; PRD §12; checklist de fechamento.
- **Failure Mode**: checklist marcado sem execução; 401 mascarado por sessão legada residual; console com WARN tratado como limpo; smoke só de API; golden reivindicado; negação do operador B sem conferência de contagens.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** página limpa sem sessão Supabase, **Quando** executa override aplicado/rejeitado, cancel e repair nos dois viewports, **Então** efeitos visíveis + reloads corretos, 0 401 no Network e console sem ERROR/WARN.
- **Cenário 2 (Falha)**: **Dado** 401 persistente, console sujo, quebra em 375px ou modal fechando no `rejected`, **Quando** o smoke roda, **Então** a fatia não conclui e o rollback aditivo é sinalizado antes do PR.
- **Cenário 3 (Borda)**: **Dado** operador B sem papel tentando uma escrita (sessão trocada no browser ou token B na mesma staging), **Quando** submete, **Então** 403 nomeado e contagens de trilha/efeito idênticas; register sem tela é declarado coberto só por RF-07.

#### 🛠️ Implementação (TDD — teste primeiro)
1. Escrever a asserção de smoke (telas, 0 401, console 0/0, 375/1280, sem sessão legada, negação de B com contagens) **antes** de executar; rodar no estado pré-cutover e observar falha.
2. Subir dev servers + grants/migrations de staging, abrir o browser, percorrer os fluxos e registrar Network/Console por tela.
3. Marcar o checklist do PRD §12 só com evidência observada; QA reexecuta os testes após a integração; declarar D-06 BLOQUEADO e E2 aberto no registro.

#### 🏁 DoD (binário)
1. **PASS se** os fluxos carregam/executam com 0 401 em página limpa nos dois viewports; **FAIL se** qualquer 401/console sujo.
2. **PASS se** `rejected` mantém o modal aberto com o erro atual e o repair resolve o banner com efeito real; **FAIL se** fecha sem aplicar ou some sem reparar.
3. **PASS se** operador B negado com contagens idênticas e QA reexecutou após a integração; **FAIL se** escrita na negação ou smoke só do implementador.

---

### NFR-01 — Fronteira de domínio e teste de fronteira

- **Source SPEC**: `SPEC.md` §8.1 NFR-01 · §7.1
- **Constraint Ref**: `ADR.md` §8; PRD NFR-02/M10; molde `admin-reads-boundary.spec.ts`; `backend/scripts/check-boundaries.mjs`
- **Depends on**: RF-05
- **Dependency Type**: Hard
- **Layer**: `backend/apps/control-plane/src/admin-writes/domain/**` + `apps/control-plane/test/admin-writes-boundary.spec.ts`
- **Task Type**: Test
- **Priority**: P0
- **Risk Level**: Medium
- **Parallelizable**: No
- **Artifact**: spec de fronteira do módulo `admin-writes`
- **Framework Detail**: varredura estática de imports proibidos no domínio; exports conferidos contra o `admin-writes.module.ts`; port único para o repositório de escrita

#### Contexto e impacto de domínio
- **Description**: provar que `admin-writes/domain` não importa Nest, Drizzle, `pg`, SQL ou tipo Supabase, que o módulo só expõe `public/` e que nenhum `@Global()` foi introduzido — a mesma fronteira que sustenta o destino Java.
- **Domain Impact**: sem o teste, a pureza do domínio é convenção verbal e deriva na primeira pressa.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §8 (`Interface congelada`); SPEC §7.1.
- **Failure Mode**: import proibido no domínio; adapter vazando por export; `@Global()`; port para helper interno.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** o módulo `admin-writes`, **Quando** a varredura roda, **Então** 0 import proibido no domínio e só `public/` alcançável de fora.
- **Cenário 2 (Falha)**: **Dado** um import de `@nestjs/*` ou `pg` no domínio, **Quando** a spec roda, **Então** falha com arquivo/linha.
- **Cenário 3 (Borda)**: **Dado** o port de escrita, **Quando** revisado, **Então** é o único port e aponta para dependência externa substituível (PG transacional).

#### 🛠️ Implementação (TDD — teste primeiro)
1. `admin-writes-boundary.spec.ts`: TDD FIRST — padrões proibidos no domínio, exports de `public/`, 0 `@Global()`; rodar e observar falha antes de fechar a estrutura de RF-05.
2. Ajustar imports/exports do módulo até a spec ficar verde (sem afrouxar a spec).
3. Rodar `node backend/scripts/check-boundaries.mjs` no repo.

#### 🏁 DoD (binário)
1. **PASS se** `grep -rn "@nestjs\|drizzle\|from 'pg'\|SQL" admin-writes/domain/` ⇒ 0 e a spec está verde; **FAIL se** qualquer import proibido.
2. **PASS se** `check-boundaries.mjs` verde e só `public/` exportado; **FAIL se** import lateral ou `@Global()`.
3. **PASS se** existe 1 port (repositório de escrita) e ele é externo; **FAIL se** port interno ou ausente.

---

### NFR-02 — Segurança: erros sem PII, sem claims, sem BYPASSRLS/superuser

- **Source SPEC**: `SPEC.md` §8.1 NFR-02 · §4
- **Constraint Ref**: `ADR.md` §4 linhas 4–6, §13; PRD NFR-03/M6; RESEARCH §4.4/§7 (R-W2/R-W8)
- **Depends on**: RF-05, RF-10
- **Dependency Type**: Hard
- **Layer**: `admin-writes/adapters/http/**` + `014` + specs de segurança + revisão de diff
- **Task Type**: Test
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: varredura de mensagens/logs/código + relatório da revisão (0 PII/segredo, 0 claim forjada, 0 `BYPASSRLS`, 0 superuser)
- **Framework Detail**: envelope de erro v1 só com rótulo nomeado (+ `field` quando for campo); logger fechado do módulo sem valores de negócio (motivo livre nunca logado); 404 fixo sem ecoar o id; adapter sempre via `withControlPlaneAppRole`

#### Contexto e impacto de domínio
- **Description**: provar que nenhum documento, e-mail, token one-shot, `sub`, segredo ou id PSP aparece em erro, log ou comentário — inclusive nos caminhos de borda (404, 409 de guarda, 500 residual, `rejected`) — e que nenhum atalho de papel (`BYPASSRLS`, superuser, claim semeada) foi usado para fazer a escrita passar.
- **Domain Impact**: vazamento em erro é incidente, não detalhe; contorno de papel/aprovação silencioso destrói a prova de quem escreveu, que é o valor da trilha.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §13; SPEC §4; PRD §13.
- **Failure Mode**: PII/motivo livre em mensagem ou stack; 404 ecoando entrada; claim Supabase semeada; `BYPASSRLS` na `014`; escrita fora de `SET LOCAL ROLE`.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** tenant inexistente, alvo vinculado e resíduo forçado, **Quando** as respostas são lidas, **Então** só rótulo nomeado, nenhum valor de entrada ecoado.
- **Cenário 2 (Falha)**: **Dado** payload com campo proibido, **Quando** valida, **Então** 400 nomeando o campo e nenhuma TX de escrita abre (0 escrita conferida).
- **Cenário 3 (Borda)**: **Dado** motivo livre válido no override/register, **Quando** a resposta e o log são revisados, **Então** o motivo aparece só na trilha prevista — nunca em corpo/log.

#### 🛠️ Implementação (TDD — teste primeiro)
1. Specs de erro (RF-10) estendidas: TDD FIRST — cada caso de §4 com corpo exato do envelope, ausência de PII/stack e contagens; rodar e observar falha antes do filtro final.
2. Reforçar o filtro/logger do módulo (só rótulo + campo quando houver); motivo livre fora de log por construção.
3. Varredura literal em `admin-writes/**` + `014` (`request.jwt.claims`, `set_config` de JWT, `BYPASSRLS`, `SUPERUSER`, `password`, `token`) + revisão do diff de dependências (nenhuma lib nova de log/erro).

#### 🏁 DoD (binário)
1. **PASS se** toda resposta de erro exercitada tem só o rótulo nomeado da SPEC §4; **FAIL se** qualquer valor/PII/stack.
2. **PASS se** campo proibido ⇒ 400 com 0 escrita; **FAIL se** TX aberta/escrita.
3. **PASS se** varreduras ⇒ 0 claim forjada, 0 `BYPASSRLS`, 0 caminho superuser no módulo/`014`; **FAIL se** qualquer ocorrência.

---

### NFR-03 — Afirmação limitada: D-06 BLOQUEADO, E2 e grants de ops abertos

- **Source SPEC**: `SPEC.md` §8.1 NFR-03 · §13.2
- **Constraint Ref**: `ADR.md` §5/§7; PRD NFR-05/PRE-08/PRE-10; RESEARCH §6/§7 R-W9; ADR §11 Q-03
- **Depends on**: RF-12
- **Dependency Type**: Soft
- **Layer**: artefatos do fechamento (handoff, registro de smoke, comentários) + revisão de redação
- **Task Type**: Test
- **Priority**: P0
- **Risk Level**: Medium
- **Parallelizable**: No
- **Artifact**: declaração explícita D-06 BLOQUEADO + E2 aberto + topologia/grants pendentes de ops no handoff de fechamento
- **Framework Detail**: E1 = prova local em staging com contas descartáveis e limpeza; E2 (incl. quem concede grants de escrita em qual ambiente) permanece pré-condição de qualquer frase de isolamento em produção

#### Contexto e impacto de domínio
- **Description**: impedir que a matriz IT por escrita seja lida como golden formal, que a prova local seja lida como produção e que os grants de staging sejam lidos como grants de produção aprovados. Sem baseline, golden continua BLOQUEADO — o smoke cobre as telas, não substitui baseline.
- **Domain Impact**: protege o fechamento de falso positivo e a linguagem pública do ciclo.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §5; SPEC §13.2.
- **Failure Mode**: frase de isolamento em produção; "0 divergências" sem baseline; grants de produção afirmados; fixture com dado real; conta de teste sem limpeza.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** o handoff de fechamento, **Quando** lido, **Então** declara D-06 BLOQUEADO, E2 aberto, grants/topologia de escrita pendentes de ops e escopo E1/staging.
- **Cenário 2 (Falha)**: **Dado** qualquer artefato do ciclo, **Quando** revisado, **Então** nenhuma afirmação de isolamento em produção, de golden existente ou de grant de produção aprovado.
- **Cenário 3 (Borda)**: **Dado** o fim do smoke, **Quando** a fixture é encerrada, **Então** contas/dados descartáveis são removidos e o registro não guarda segredo.

#### 🛠️ Implementação (TDD — teste primeiro)
1. Escrever a checklist de redação (frases proibidas/permitidas) antes do fechamento; aplicar sobre PR/comentários/handoff propostos.
2. Rotular o artefato de paridade como fixture E1 (não golden) com dono qa-engineer.
3. Revisar `git diff` por config/policy/grant de produção ⇒ vazio; registrar a limpeza da fixture.

#### 🏁 DoD (binário)
1. **PASS se** fechamento declara D-06 BLOQUEADO + E2 aberto + grants de ops pendentes + E1 local; **FAIL se** qualquer afirmação além disso.
2. **PASS se** `git diff` sem config/policy/grant de produção; **FAIL se** qualquer item.
3. **PASS se** fixture encerrada/limpa e handoff sem segredo/dado real; **FAIL se** resíduo.

---

### NFR-04 — Gates, evidência e rastreabilidade

- **Source SPEC**: `SPEC.md` §8.1 NFR-04 · §8.3 · §9 · §12
- **Constraint Ref**: `ADR.md` §7; PRD NFR-04/M9; `harness.config.json` (comandos canônicos)
- **Depends on**: RF-12, NFR-01, NFR-02, NFR-03
- **Dependency Type**: Hard
- **Layer**: raiz do repo + `backend/` + AF-10 (comentário por gate, quando executado)
- **Task Type**: Test
- **Priority**: P0
- **Risk Level**: Medium
- **Parallelizable**: No
- **Artifact**: saídas cruas dos gates + checks estruturais no handoff; nenhum resultado reivindicado sem execução
- **Framework Detail**: `check-adr` 37/37; `runPrdChecks` `ok=true`; backend `test:run`/`test:gate`/`typecheck`/`build`; raiz `test:run`/`typecheck`/`check:internal`; spec-gate 9/9 e tasks-gate 9/9 (§12 da SPEC)

#### Contexto e impacto de domínio
- **Description**: fechar a unidade ADR-001 com evidência executável: forma (37/37), ledger (`ok=true` com PRD-01/ADR-01/ADR-02 PASS — ADR-01 destravado por esta SPEC+TASKS, fontes do RESEARCH já atendidas em §13.3 da SPEC) e suites completas. Gate pulado ou FAIL escondido reprova o fechamento.
- **Domain Impact**: é o anti-done-sem-prova da unidade; o merge humano depende destas saídas.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §7; SPEC §9/§12.
- **Failure Mode**: resultado reivindicado sem execução; FAIL omitido do handoff; suite parcial passada como completa; transição de AF-10 sem comentário por gate.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** a implementação completa, **Quando** todos os comandos rodam, **Então** 37/37, `ok=true`, suites 0 falhas — saídas registradas.
- **Cenário 2 (Falha)**: **Dado** qualquer gate vermelho, **Quando** o handoff é escrito, **Então** a saída crua está no handoff e a fatia não é declarada concluída.
- **Cenário 3 (Borda)**: **Dado** `ADR-01` conferido pós-SPEC/TASKS, **Quando** o diagnóstico de SPEC §13.3 é conferido, **Então** PASS integral sem edição no RESEARCH.

#### 🛠️ Implementação (TDD — teste primeiro)
1. Rodar primeiro os checks estruturais (baratos) e registrar a saída crua; só então as suites completas.
2. Backend: `npm run test:run`, `npm run test:gate`, `npm run typecheck`, `npm run build` (em `backend/`).
3. Raiz: `npm run test:run`, `npm run typecheck`, `npm run check:internal`.
4. Consolidar no handoff: contagens 37/37, `runPrdChecks`, spec-gate 9/9, tasks-gate 9/9, decisões e pendências (D-06/D-07/E2/grants) — sem auto-aprovação.

#### 🏁 DoD (binário)
1. **PASS se** `check-adr` 37/37 e `runPrdChecks` `ok=true` (PRD-01/ADR-01/ADR-02 PASS) com saída registrada; **FAIL se** qualquer FAIL omitido.
2. **PASS se** backend e raiz completos com exit 0 após execução real; **FAIL se** suite parcial ou não executada reivindicada.
3. **PASS se** gates 9/9 e 9/9 conferidos item a item; **FAIL se** score sem relatório.

---

## 5. Notas de execução

- **Ordem**: RF-01 primeiro; veredito destrava ou para a fatia. RF-02/RF-03 em seguida (dependem de RF-01); RF-04 pode nascer em teste em paralelo aos spikes. Escritas (RF-06..RF-09) só após RF-05.
- **HITL**: escrita de teste não exige HITL; código/branch/PR exigem os eventos humanos próprios. `ADR.md` segue `proposed` até aprovação técnica humana observável — esta SPEC/TASKS não aprovam o ADR.
- **Sem checkbox**: tarefas nascem sem marcação; conclusão é evidência (saída de comando/smoke), não edição deste arquivo.
- **Fora**: `p_competencia`/`p_contract_version`, Edge Functions, recuperação, `lib/supabase*`, fatura manual, produção, SPEC/TASKS de feature inteira, código/config/estado/Jira neste batch.
