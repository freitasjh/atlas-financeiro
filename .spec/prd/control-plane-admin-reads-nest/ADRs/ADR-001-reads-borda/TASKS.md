<!-- scope: adr/ADR-001 -->
# Execution Backlog — ADR-001: leituras admin do control-plane no Nest (13 endpoints v1, fronteira Java-ready da fatia 1)

## 1. Traceability Context

- **Layout vigente (por ADR)**: `Source ADR`: `.spec/prd/control-plane-admin-reads-nest/ADRs/ADR-001-reads-borda/ADR.md` · `Source SPEC`: o `SPEC.md` do mesmo diretório. Não há `PLAN.md` — o ADR já é o plano.
- **Goal**: explodir cada um dos 15 `RF`/`NFR` da SPEC em ticket TDD-ready, com metadados, BDD de sucesso/falha/borda e teste antes da implementação. **RF-01 (spike S1) é a primeira task executável**: seu veredito binário escolhe cópias SQL (RF-03) ou reserva TS no adapter (SPEC §5.2-reserva), **sem novo HITL**.
- **Escopo desta revisão (2026-12-10)**: somente este arquivo e `SPEC.md` no diretório do ADR, mais o ajuste mínimo de fontes em `RESEARCH.md` §13 (SPEC §13.3). **Nenhuma task abaixo foi executada**; nenhum checkbox existe neste arquivo; nenhuma dependência, migration, config, estado, branch, commit ou PR foi criado.
- **Decisões fixas (D-02..D-05 + fechamentos do ADR §4)**: schema por endpoint sem PSP; SQL copiado com `p_actor`/trilha/`EXECUTE` fechado e claims forjadas proibidas; paridade literal + clamp no servidor + `p_tenant` obrigatório; guards sem MFA-pending; `plan-limits-missing`=500 nomeado; `first-access-*` sem equivalente; `admin_list_tenant_switches` com endpoint e sem consumidor de UI.
- **Rastreio**: PRD §16 aprovado (`PRD.md:327-333`); RF-01..RF-14 e NFR-01..NFR-05 do PRD em `PRD.md:115-133`; RESEARCH (363 linhas + §13) com matriz §3.1; Jira `AF-9` em Development Ready; divergências D-06 BLOQUEADO e E2 aberto (SPEC §13.2).
- **Brain**: notas lidas integralmente neste ciclo: `regras/projetos/atlas-financeiro/control-plane-admin-reads-decisoes`, `sessoes/atlas-financeiro/2026-12-10-control-plane-admin-reads-research`. Nenhum achado do brain é fonte de estado de arquivo — os fatos vêm de `arquivo:linha` na `SPEC.md` §13.1.

## 2. Sprint Summary

| Phase | Task ID | Type | Priority | Risk | Complexity | Status |
|---|---|---|---|---|---|---|
| P0 — spike S1 | RF-01 | Infra | P0 | High | 2 | Todo |
| P0 — contrato | RF-02 | API | P0 | High | 4 | Todo |
| P0 — DDL 013 | RF-03 | Infra | P0 | High | 5 | Todo (ramo depende de RF-01) |
| P0 — módulo | RF-04 | API | P0 | High | 5 | Todo |
| P0 — paridade | RF-05 | API | P0 | High | 4 | Todo |
| P0 — paridade | RF-06 | API | P0 | High | 5 | Todo |
| P0 — paridade | RF-07 | API | P0 | High | 4 | Todo |
| P0 — paridade | RF-08 | API | P0 | High | 4 | Todo |
| P0 — authz | RF-09 | API | P0 | High | 3 | Todo |
| P1 — frontend | RF-10 | API | P0 | High | 5 | Todo |
| P1 — smoke | RF-11 | Test | P0 | High | 4 | Todo (D-06 sem baseline) |
| P1 — fronteira | NFR-01 | Test | P0 | Medium | 2 | Todo |
| P1 — segurança | NFR-02 | Test | P0 | High | 3 | Todo |
| P1 — E2/golden | NFR-03 | Test | P0 | Medium | 2 | Todo (E2 aberto; D-06 BLOQUEADO) |
| P2 — gates | NFR-04 | Test | P0 | Medium | 3 | Todo |

> 15 IDs na tabela ↔ 15 seções `### <ID> — <título>` na §4 ↔ 15 requisitos em `SPEC.md` §8.1/§8.2 (`RF-01..RF-11`, `NFR-01..NFR-04`). Sem órfãos e sem ID inventado. 1:1 com `SPEC.md` §8.4.

## 3. Dependency Graph

```mermaid
graph TD
    RF-01 --> RF-03
    RF-01 --> RF-04
    RF-02 --> RF-04
    RF-03 --> RF-04
    RF-04 --> RF-05
    RF-04 --> RF-06
    RF-04 --> RF-07
    RF-04 --> RF-08
    RF-04 --> RF-09
    RF-04 --> NFR-01
    RF-04 --> NFR-02
    RF-05 --> RF-10
    RF-05 --> RF-11
    RF-06 --> RF-10
    RF-06 --> RF-11
    RF-07 --> RF-10
    RF-07 --> RF-11
    RF-08 --> RF-10
    RF-08 --> RF-11
    RF-09 --> RF-10
    RF-09 --> RF-11
    RF-09 --> NFR-02
    RF-10 --> RF-11
    RF-11 --> NFR-03
    RF-11 --> NFR-04
    NFR-01 --> NFR-04
    NFR-02 --> NFR-04
    NFR-03 --> NFR-04
```

Todos os 15 IDs aparecem no grafo; 0 ciclo e 0 órfão (raízes `RF-01` spike e `RF-02` contrato). RF-01 é a primeira task executável da sprint: RF-03/RF-04 só implementam depois do veredito (cópia ou reserva TS, sem novo HITL); RF-02 pode ser escrita em teste antes do veredito. **D-06** mantém golden formal BLOQUEADO (RF-11/NFR-03), **E2** é pré-condição de qualquer frase de isolamento (NFR-03/NFR-04) — nenhuma é pré-condição de escrita de teste.

---

## 4. Task Backlog

### RF-01 — Spike S1: catálogo do banco do control-plane e gate cópia vs reserva TS

- **Source SPEC**: `SPEC.md` §8.1 RF-01 · §5.2-reserva · §13.2 (P-R1..P-R3)
- **Constraint Ref**: `ADR.md` §4 linha 7, §11 Q-01; RESEARCH §9 S1 e §8 P-R1..P-R3; `012_control_plane_auth.sql:157-164`; `control-plane-app-role.ts:10-31`
- **Depends on**: — (raiz do grafo; primeira task executável)
- **Dependency Type**: Hard
- **Layer**: staging local (banco do control-plane) + registro no artefato da task; nenhum arquivo de produto
- **Task Type**: Infra
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: veredito binário registrado (ramo cópia ou ramo reserva TS) com saída crua do SQL de catálogo, sem DSN/segredo
- **Framework Detail**: SQL de leitura de catálogo (`pg_namespace`, `to_regclass`) dentro de transação com `SET LOCAL ROLE control_plane_app_role` + rollback; `SELECT` puro de `auth.uid()`/`is_admin()` para P-R3; sem escrita

#### Contexto e impacto de domínio
- **Description**: responder, com comando/SQL real em staging, se a conexão do control-plane enxerga `public.*`/`auth.users`/`private` com os direitos que o owner das cópias precisa (P-R1/P-R2) e o que `auth.uid()` devolve fora do PostgREST (P-R3). O resultado decide mecanicamente o ramo de RF-03/RF-04: visível => cópias `013`; invisível/sem direito => reserva TS no adapter. **Os dois ramos já estão decididos no ADR §4 linha 7 — S1 falso NÃO pede novo HITL.**
- **Domain Impact**: é o gate físico da fatia; sem ele, a cópia SQL pode nascer inexequível no banco errado ou a reserva TS pode ser escolhida por preferência em vez de evidência.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §4 linha 7; SPEC §5.2; RESEARCH §9 S1.
- **Failure Mode**: veredito por inferência (sem SQL real); DSN/segredo no registro; escrita em staging fora da transação; reabrir decisão em vez de seguir o ramo.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** staging local com o banco do control-plane acessível, **Quando** o SQL de catálogo roda pós-`SET LOCAL ROLE`, **Então** `public`/`auth.users`/`private` aparecem visíveis e o ramo cópia fica registrado.
- **Cenário 2 (Falha)**: **Dado** o mesmo SQL, **Quando** o catálogo não aparece ou o direito falta, **Então** o ramo reserva TS fica registrado como destino — sem novo HITL e sem cópia parcial.
- **Cenário 3 (Borda)**: **Dado** `auth.uid()` levantando erro em vez de nulo, **Quando** o `SELECT` puro roda, **Então** o comportamento entra no veredito (não bloqueia o ramo TS; no ramo cópia, confirma que nenhum `auth.uid()` pode restar).

#### 🛠️ Implementação (TDD — teste primeiro)
1. Escrever o roteiro de S1 como asserção executável antes de rodar: lista de consultas, transação com rollback, saída esperada dos dois ramos; rodar e observar o estado real.
2. Executar o catálogo e o `SELECT` puro (P-R3) em staging; registrar saída crua sem DSN, host ou credencial.
3. Lavrar o veredito binário com o critério aplicado item a item (P-R1, P-R2, P-R3) e apontar o ramo de RF-03/RF-04.

#### 🏁 DoD (binário)
1. **PASS se** o veredito cita a saída real do catálogo e nomeia exatamente um ramo; **FAIL se** inferência sem SQL.
2. **PASS se** ramo falso ⇒ reserva TS registrada sem pedido de novo HITL; **FAIL se** a task termina pedindo redecisão.
3. **PASS se** 0 segredo/DSN no registro e 0 escrita fora da transação; **FAIL se** qualquer vazamento ou mutação.

---

### RF-02 — Contrato v1 aditivo: 13 schemas strictObject (D-02, PSP fora)

- **Source SPEC**: `SPEC.md` §8.1 RF-02 · §5.3 · §7.1
- **Constraint Ref**: `ADR.md` §4 linha 1; PRD RF-01..RF-13/NFR-01; RESEARCH §4.1 A, §3.2; `v1/index.ts` (acréscimos do operador); `frontend/src/contract/v1.ts`
- **Depends on**: — (raiz do grafo)
- **Dependency Type**: Hard
- **Layer**: `public` — `backend/libs/shared-contracts/src/v1/index.ts`; reexport em `frontend/src/contract/v1.ts`
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: 13 pares request/response (`adminListTenantsQuery`/`adminListTenantsResponse` … `adminInviteQuotaResponse`), envelope de erro reusado; `libs/shared-contracts/src/v1/__tests__/admin-reads-contract.spec.ts`
- **Framework Detail**: Zod `strictObject`, `version: z.literal('v1')`; `bigint` tipado `number` int (guarda de faixa no adapter, RF-04); `competencia` string `YYYY-MM-DD`; billing sem nenhuma chave PSP; nenhum schema existente editado

#### Contexto e impacto de domínio
- **Description**: acrescentar as 13 formas ao fim do v1 sem tocar schemas existentes. O envelope é o vigente (`version` + `data`); requests são query/path da rota (§5.3) validados por `strictObject`; responses preservam array/objeto/escalar atual.
- **Domain Impact**: congela a borda Nest↔frontend antes das rotas; sem isso o cutover de RF-10 fica invisível aos testes.

#### 🛡️ Enforcement técnico
- **Rule**: D-02 (`ADR.md` §4 linha 1); SPEC §5.3; acréscimo aditivo.
- **Failure Mode**: aceitar `user_id`/`sub`/`tenant_id` de dono; incluir chave PSP; editar schema antigo; envelope sem `version: v1`.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** payload válido das 13 leituras, **Quando** os schemas validam, **Então** aceitam e os envelopes exigem `version: 'v1'`.
- **Cenário 2 (Falha)**: **Dado** campo `user_id`, `sub`, `tenant_id` de dono ou chave PSP no billing, **Quando** `safeParse` roda, **Então** rejeita nomeando o campo / a chave PSP não existe no schema.
- **Cenário 3 (Borda)**: **Dado** `bigint` em contagem/centavos, **Quando** o contrato valida, **Então** `number` inteiro é o tipo do fio (a guarda de faixa segura é do adapter — RF-04).

#### 🛠️ Implementação (TDD — teste primeiro)
1. `admin-reads-contract.spec.ts`: TDD FIRST — sucesso das 13 formas, campos de dono, billing sem PSP, tipos de escalares; rodar e observar falha antes dos schemas.
2. `v1/index.ts`: acrescentar os 13 pares no fim do arquivo, exportar tipos inferidos, sem tocar nenhum schema existente.
3. `frontend/src/contract/v1.ts`: reexportar os novos nomes; nenhum import de app/service/provider.

#### 🏁 DoD (binário)
1. **PASS se** os 13 pares parseiam e 0 campo de dono é aceito; **FAIL se** qualquer campo proibido passa.
2. **PASS se** `git diff -- backend/libs/shared-contracts/src/v1/index.ts` contém só adições; **FAIL se** linha existente é modificada/removida.
3. **PASS se** a resposta de billing não tem chave PSP (spec + grep); **FAIL se** `psp_` aparece no schema.

---

### RF-03 — DDL aditiva 013: cópias SQL com cortes, trilha e EXECUTE fechado (D-03)

- **Source SPEC**: `SPEC.md` §8.1 RF-03 · §5.1 · §5.2 · §7.1
- **Constraint Ref**: `ADR.md` §4 linha 2; PRD PRE-03/M7; RESEARCH §4.2 A, §3.1/§3.2; `012_control_plane_auth.sql:157-164`; corpos vigentes `0037`..`0079`
- **Depends on**: RF-01
- **Dependency Type**: Hard (ramo cópia; no ramo reserva TS, esta task entrega o registro §5.2-reserva sem criar funções)
- **Layer**: `backend/migrations/013_control_plane_admin_reads.sql` + runner do control-plane (mesmo caminho da `012`) + IT
- **Task Type**: Infra
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: `013_control_plane_admin_reads.sql`; `apps/control-plane/test/admin-reads-migration.spec.ts`
- **Framework Detail**: `CREATE OR REPLACE FUNCTION` idempotente, `search_path` fixo, corte (i) gate fora, corte (ii) `p_actor uuid`, corte (iii) `REVOKE ALL` + `GRANT EXECUTE` só a `control_plane_app_role`; `013` confirmada livre (só existem `001..012`)

#### Contexto e impacto de domínio
- **Description**: copiar as 13 funções para `control_plane` a partir da **última redefinição vigente** de cada uma, com comentário de origem, os três cortes mecânicos, auxiliares copiadas/inlinadas (`sp_month_start`, `invite_consumption`) e trilha `admin_audit` com `p_actor` nas 3 leituras. `resolve_writable_tenant` não é copiada (usage exige `p_tenant`).
- **Domain Impact**: é o corpo executável da paridade; qualquer desvio aqui vira divergência silenciosa nas 4 tasks de paridade.

#### 🛡️ Enforcement técnico
- **Rule**: D-03; SPEC §5.2; RESEARCH §3.1.
- **Failure Mode**: cópia de corpo obsoleto (não a última redefinição); `auth.uid()` residual; gate legado mantido; `EXECUTE` aberto; trilha sem ator ou ausente; edição de `001..012`/Supabase.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** banco de teste do control-plane, **Quando** a `013` é aplicada pelo runner correto, **Então** as 13 funções existem com ACL fechada e a 2ª aplicação é no-op.
- **Cenário 2 (Falha)**: **Dado** cópia com `auth.uid()`, gate legado ou `EXECUTE` aberto, **Quando** a spec roda, **Então** falha apontando a função.
- **Cenário 3 (Borda)**: **Dado** RF-01 com ramo reserva TS, **Quando** a task roda, **Então** nenhuma função nasce, o registro §5.2-reserva é entregue e a interface externa fica idêntica.

#### 🛠️ Implementação (TDD — teste primeiro)
1. `admin-reads-migration.spec.ts`: TDD FIRST — `to_regclass` das 13, `pg_proc` sem `auth.uid`/`is_admin` no `prosrc`, ACL via `has_function_privilege`, 2ª aplicação, diff vazio em `001..012`/`supabase/migrations/**`; rodar e observar falha antes da DDL.
2. `013_control_plane_admin_reads.sql`: copiar corpo vigente por função com cortes (i)(ii)(iii), trilha nas 3, auxiliares e comentário de origem por função.
3. Fiar a `013` no runner **somente** em `CONTROL_PLANE_DATABASE_URL` (mesmo caminho da `012`); nenhuma migration existente é editada.
4. No ramo reserva TS: registrar §5.2-reserva no artefato e pular os passos 2–3 (sem função, sem HITL novo).

#### 🏁 DoD (binário)
1. **PASS se** as 13 funções existem (ou 0 no ramo TS com registro) com ACL só `control_plane_app_role`; **FAIL se** qualquer alvo/ACL divergente.
2. **PASS se** `rg "auth\.uid|auth\.jwt|is_admin|is_super_admin" 013_*.sql` ⇒ 0 e a trilha usa `p_actor`; **FAIL se** resíduo.
3. **PASS se** `git diff` em `001..012` e `supabase/migrations/**` está vazio e a `013` roda só no control-plane; **FAIL se** qualquer edição/DB errado.

---

### RF-04 — Módulo admin-reads: domain/application/adapters/public e guards (D-05)

- **Source SPEC**: `SPEC.md` §8.1 RF-04 · §3 · §5.3 · §7.1
- **Constraint Ref**: `ADR.md` §4 linhas 2/4/7, §8; padrão `operator-auth.module.ts:58-132`, `operator-auth.controller.ts:98-223`, `public/operator-auth.facade.ts`; `auth.guard.ts:27-52`; `control-plane-app-role.ts:10-31`
- **Depends on**: RF-01, RF-02, RF-03
- **Dependency Type**: Hard
- **Layer**: `backend/apps/control-plane/src/admin-reads/{domain,application,adapters/http,adapters/pg,public}/**` + `app.module.ts`
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: `admin-reads.module.ts`; `admin-reads.facade.ts` (`public/`); controller das 13 rotas §5.3; adapter pg (cópia ou reserva TS conforme RF-01); filtro de erros nomeados; specs http/migration-adapter
- **Framework Detail**: ports só para o repositório de leitura; adapter único ponto de SQL sob `SET LOCAL ROLE` via `withControlPlaneAppRole`; controller fino (guards + envelope), `p_actor`/`Principal.sub` semeado no adapter a partir do `Principal` do guard; conversão `bigint`->`number` com guarda `Number.isSafeInteger` (overflow ⇒ 500 `admin-read-overflow`), `char` com `trimEnd`, `date` como `YYYY-MM-DD` (confirmar forma no spike S2 antes de fechar o adapter)

#### Contexto e impacto de domínio
- **Description**: criar a espinha do módulo espelhando `operator-auth`: domínio puro (tipos de leitura, erros nomeados, port), use cases finos por leitura, adapters HTTP/pg, `public/` como única superfície (facade). As 13 rotas usam `AuthGuard`+`RolesGuard('super_admin')` sem `@AllowMfaPending`; o filtro do módulo nomeia 401/403/404/400/500 da SPEC §4. No ramo reserva TS, só o adapter pg muda (consultas parametrizadas) — facade, rotas, erros e contrato ficam idênticos.
- **Domain Impact**: sem esta espinha as tasks de paridade nascem acopladas ao Nest/SQL e a fronteira Java-ready se perde na primeira fatia de leitura.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §8; SPEC §5.3/§5.4; padrão fatia 1.
- **Failure Mode**: SQL/regra no domínio ou no controller; import lateral; `@Global()`; ator vindo do payload; claims semeadas; overflow arredondado em silêncio.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** operador `super_admin`+MFA, **Quando** chama uma rota, **Então** 200 com envelope v1 e o adapter roda sob `SET LOCAL ROLE` com `p_actor` do token.
- **Cenário 2 (Falha)**: **Dado** payload com campo de dono, **Quando** o contrato valida, **Então** 400 nomeando o campo e o adapter não é chamado.
- **Cenário 3 (Borda)**: **Dado** `bigint` fora da faixa segura, **Quando** o adapter converte, **Então** 500 `admin-read-overflow` nomeado — nunca número arredondado.

#### 🛠️ Implementação (TDD — teste primeiro)
1. Specs de módulo/http: TDD FIRST — exports só `public/`, guards nas 13 rotas, erro nomeado sem PII, `p_actor` do `Principal`, overflow ⇒ 500; rodar e observar falha antes da espinha.
2. `domain/`: tipos/erros puros e port de leitura; zero framework/SQL.
3. `adapters/pg`: repositório sob `withControlPlaneAppRole` chamando a cópia `013` — ou, no ramo reserva TS, as consultas parametrizadas equivalentes; conversão de tipos (§5.3) num único lugar.
4. `application/` + `public/`: facade com um método por leitura; `admin-reads.module.ts` exporta só a facade; registrar o módulo no `app.module.ts`.
5. `adapters/http`: controller fino das 13 rotas GET com `AuthGuard`+`RolesGuard('super_admin')`, sem `@AllowMfaPending`, filtro de erros nomeados.

#### 🏁 DoD (binário)
1. **PASS se** o módulo está registrado, só `public/` é exportado e as 13 rotas respondem pelo contrato (specs verdes); **FAIL se** import lateral ou rota crua.
2. **PASS se** `p_actor` vem só de `Principal.sub` (grep: 0 `set_config` de claims Supabase; 0 ator do payload); **FAIL se** qualquer outra fonte.
3. **PASS se** overflow de `bigint` ⇒ 500 nomeado e faixa segura converte exato; **FAIL se** arredondamento silencioso.

---

### RF-05 — Leituras de tenants: list, count, get (trilha) e members

- **Source SPEC**: `SPEC.md` §8.1 RF-05 · §5.3 linhas 1–4
- **Constraint Ref**: `ADR.md` §4 linha 3; PRD RF-01..RF-04; RESEARCH §3.1 #1–#4; `0039:81-219`; `0043:21-69`; `0042:78-109`
- **Depends on**: RF-04
- **Dependency Type**: Hard
- **Layer**: `admin-reads/{application,adapters}` (use cases e adapter das 4 leituras) + IT
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: casos de uso `list-tenants`, `count-tenants`, `get-tenant`, `list-members`; `apps/control-plane/test/admin-reads-tenants.spec.ts`
- **Framework Detail**: `p_limit` cortado 1..100 e `p_offset>=0` no servidor; sort whitelist `created_at/name/plan/status` senão 400 `tenant-sort-invalid`; status whitelist senão 400 `tenant-status-invalid`; escape de LIKE literal; `char(11/14)` sem padding

#### Contexto e impacto de domínio
- **Description**: ligar list/count/get/members à paridade literal: mesmas colunas, ordem (`id` ASC fixo na lista; `created_at` ASC em membros), predicado único lista↔count, 404 nomeado no get e trilha `internal_admin_read` com `p_actor` no get.
- **Domain Impact**: é a porta do control plane; divergência aqui contamina detalhe, paginação e auditoria das telas.

#### 🛡️ Enforcement técnico
- **Rule**: SPEC §5.3; RESEARCH §3.1 #1–#4.
- **Failure Mode**: sort/status fora da whitelist aceito; clamp virando 400; count com predicado diferente da lista; trilha ausente no get; members paginado por invenção.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** fixture com ≥2 tenants, **Quando** lista com busca/sort/página, **Então** 10 colunas na ordem pedida e count igual ao total do mesmo predicado.
- **Cenário 2 (Falha)**: **Dado** sort ou status inválido, **Quando** consulta, **Então** 400 com o rótulo vigente; **Dado** tenant inexistente no get, **Então** 404 `tenant-not-found` sem ecoar id.
- **Cenário 3 (Borda)**: **Dado** `limit` acima de 100 ou `offset` negativo, **Quando** consulta, **Então** corta (não rejeita) e a busca trata `%`/`_` como literal.

#### 🛠️ Implementação (TDD — teste primeiro)
1. `admin-reads-tenants.spec.ts`: TDD FIRST (IT com banco real de staging) — shape/ordem/clamp/escape/count/trilha/404 contra a definição vigente; rodar e observar falha antes dos casos de uso.
2. Ligar os 4 casos de uso ao adapter (cópia ou reserva TS, conforme RF-01) reusando a conversão de RF-04.
3. Conferir a trilha do get consultando `admin_audit` na fixture (1 linha, ator = operador de teste).

#### 🏁 DoD (binário)
1. **PASS se** shape/ordem/clamp das 4 leituras iguais à definição vigente na fixture; **FAIL se** qualquer divergência.
2. **PASS se** count = total do predicado da lista e get inexistente ⇒ 404 nomeado; **FAIL se** divergência ou eco.
3. **PASS se** exatamente 1 trilha `internal_admin_read` com `p_actor` após o get; **FAIL se** 0 ou ≠1.

---

### RF-06 — Auditoria, billing sem PSP e usage com p_tenant obrigatório (D-04)

- **Source SPEC**: `SPEC.md` §8.1 RF-06 · §5.3 linhas 5–7
- **Constraint Ref**: `ADR.md` §4 linhas 2–5; PRD RF-05..RF-07/M7; RESEARCH §3.1 #5–#7, §4.3; `0037:132-190`; `0060:159-247`; `0064:58-165`
- **Depends on**: RF-04
- **Dependency Type**: Hard
- **Layer**: `admin-reads/{application,adapters}` (3 leituras) + IT
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: casos de uso `list-audit-page`, `get-tenant-billing`, `get-tenant-usage`; `apps/control-plane/test/admin-reads-audit-billing.spec.ts`
- **Framework Detail**: whitelist de 9 ações (`0037:163-170`) senão 400 `tenant-audit-action-invalid`; billing cap fixo 50 e `usage: null`; usage: `p_tenant` obrigatório (sem ele, 400 nomeado e o adapter nem é chamado), 5 linhas fixas, `limit_max` nullable, sem `plan_limits` ⇒ 500 `plan-limits-missing`

#### Contexto e impacto de domínio
- **Description**: audit page como superfície de confiança, billing sem PSP com trilha, e usage sem a dupla semântica null: o operador não é membro de tenant, então o v1 exige o tenant-alvo. As 3 leituras auditadas/billing/usage gravam trilha com `p_actor` (usage só no modo explícito, que é o único do v1).
- **Domain Impact**: fecha M7 (trilha) e o destino dos dois erros que o ADR fechou (500 nomeado; `first-access-*` fora).

#### 🛡️ Enforcement técnico
- **Rule**: D-03/D-04/D-05; SPEC §4/§5.3.
- **Failure Mode**: ação fora da whitelist aceita; chave PSP na resposta; usage sem tenant consultando algo; `plan-limits-missing` como 409 ou cru; trilha ausente/duplicada.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** fixture com trilha, assinatura e uso semeados, **Quando** lê as 3 superfícies, **Então** whitelist/ordem fiéis, billing sem PSP com cap 50, usage com 5 linhas e 1 trilha por leitura auditada.
- **Cenário 2 (Falha)**: **Dado** ação inválida, tenant inexistente ou usage sem tenant, **Quando** consulta, **Então** 400 `tenant-audit-action-invalid` / 404 / 400 nomeado, respectivamente.
- **Cenário 3 (Borda)**: **Dado** tenant sem linhas em `plan_limits`, **Quando** lê usage, **Então** 500 `plan-limits-missing` nomeado e sem PII.

#### 🛠️ Implementação (TDD — teste primeiro)
1. `admin-reads-audit-billing.spec.ts`: TDD FIRST (IT) — whitelist, jsonb sem PSP, cap, 5 linhas, `limit_max` null, `p_tenant` obrigatório, 500 nomeado, trilha ×3; rodar e observar falha.
2. Ligar os 3 casos de uso ao adapter (ramo de RF-01), com o corte de PSP no adapter/schema (dupla barreira: cópia já nasce sem PSP; contrato RF-02 rejeita).
3. Verificar a trilha das 3 consultando `admin_audit` (ator + ação) na fixture.

#### 🏁 DoD (binário)
1. **PASS se** billing responde sem nenhuma chave PSP e com cap 50; **FAIL se** PSP presente.
2. **PASS se** usage sem tenant ⇒ 400 sem chamar o adapter e sem `plan_limits` ⇒ 500 nomeado; **FAIL se** 200/409/cru.
3. **PASS se** cada leitura auditada gera exatamente 1 trilha com `p_actor`; **FAIL se** 0, duplicada ou ator nulo.

---

### RF-07 — Switches, usage series e MRR summary

- **Source SPEC**: `SPEC.md` §8.1 RF-07 · §5.3 linhas 8–10
- **Constraint Ref**: `ADR.md` §4 linha 6; PRD RF-08..RF-10; RESEARCH §3.1 #8–#10, §2.3.4; `0069:216-259`; `0071:68-207`
- **Depends on**: RF-04
- **Dependency Type**: Hard
- **Layer**: `admin-reads/{application,adapters}` (3 leituras) + IT
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: casos de uso `list-tenant-switches`, `usage-series`, `mrr-summary`; `apps/control-plane/test/admin-reads-series.spec.ts`
- **Framework Detail**: switches: clamp 1..100, ordem `switched_at` DESC/`id` DESC, 5 colunas; series: default 12 competências SP, máx. 24, `p_to<p_from` ou >24 ⇒ 400 `usage-range-invalid`; MRR: 6 chaves congeladas, MRR só de `active`, somas **sem** filtro de competência (paridade declarada)

#### Contexto e impacto de domínio
- **Description**: switches entra como endpoint completo mesmo sem consumidor de UI (decisão do ADR) — coberto por teste de contrato direto, não por tela. Series/MRR são os KPIs da home/telemetria; defaults SP e a não-filtragem do MRR são paridade, não bug a corrigir nesta fatia.
- **Domain Impact**: fecha 13/13 no backend; MRR divergente por "correção" silenciosa quebraria a home sem teste acusar.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §4 linhas 3/6; SPEC §5.3; RESEARCH §3.1 #8–#10.
- **Failure Mode**: switches excluído do v1; default/máx. de competências divergente; filtro de competência inventado no MRR; `past_due` entrando no MRR.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** fixture com switches, séries e assinaturas, **Quando** lê as 3, **Então** shapes/ordens/defaults fiéis e MRR só com `active`.
- **Cenário 2 (Falha)**: **Dado** intervalo inválido (>24 ou `to<from`), **Quando** lê series, **Então** 400 `usage-range-invalid`.
- **Cenário 3 (Borda)**: **Dado** janela vazia em series, **Quando** consulta, **Então** array vazio (não erro); switches sem nenhuma linha ⇒ array vazio paginável.

#### 🛠️ Implementação (TDD — teste primeiro)
1. `admin-reads-series.spec.ts`: TDD FIRST (IT) — switches direto (sem tela), series defaults/limites, MRR 6 chaves e regra `active`; rodar e observar falha.
2. Ligar os 3 casos de uso ao adapter (ramo de RF-01).
3. Fixar em comentário de teste que a não-filtragem por competência do MRR é paridade vigente (`0071:165-184`), não defeito desta fatia.

#### 🏁 DoD (binário)
1. **PASS se** switches responde pelo contrato direto com clamp/ordem fiéis; **FAIL se** endpoint ausente ou divergente.
2. **PASS se** series respeita default 12/máx. 24 e 400 nomeado fora da faixa; **FAIL se** divergência.
3. **PASS se** MRR tem as 6 chaves e soma só `active` em `mrr_cents`; **FAIL se** `past_due` no MRR ou chave extra/ausente.

---

### RF-08 — Convites pendentes, onboarding state e invite quota com p_actor

- **Source SPEC**: `SPEC.md` §8.1 RF-08 · §5.3 linhas 11–13
- **Constraint Ref**: `ADR.md` §4 linhas 2–3; PRD RF-11..RF-13; RESEARCH §3.1 #11–#13; `0078:130-152,287-352`; `0079:81-147`
- **Depends on**: RF-04
- **Dependency Type**: Hard
- **Layer**: `admin-reads/{application,adapters}` (3 leituras) + IT
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: casos de uso `list-pending-invites`, `tenant-onboarding-state`, `invite-quota`; `apps/control-plane/test/admin-reads-invites.spec.ts`
- **Framework Detail**: convites: 4 colunas (`invited_user_id, requested_at, age_hours, state`), clamp, ordem `requested_at` DESC/`invited_user_id` ASC, nunca e-mail/nome; onboarding: `missing` ordem fixa `membership, acceptance, subscription`, 404 se inexistente; quota: `GREATEST(20-consumo,0)` 0..20 com consumo da janela de 1 h do `p_actor`

#### Contexto e impacto de domínio
- **Description**: convites sem PII por desenho da consulta, diagnóstico de onboarding com `missing` ordenado para o banner de drift, e quota cujo ator é o operador do token — sem `p_actor` correto a cota zera ou infla (R-R6).
- **Domain Impact**: fecha as 13 leituras no backend; erro de ator aqui é erro de negócio visível na tela de convites.

#### 🛡️ Enforcement técnico
- **Rule**: D-03 corte (ii); SPEC §5.3.
- **Failure Mode**: e-mail/nome em convites; ordem de `missing` trocada; quota com ator nulo/do payload; clamp ausente.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** fixture com convite pendente/cancelado e consumo semeado na janela, **Quando** lê as 3, **Então** shapes fiéis e quota = `20 - consumo` do operador.
- **Cenário 2 (Falha)**: **Dado** tenant inexistente no onboarding, **Quando** consulta, **Então** 404 `tenant-not-found`.
- **Cenário 3 (Borda)**: **Dado** consumo 0 na janela de 1 h, **Quando** lê a quota, **Então** 20; consumo ≥ 20 ⇒ 0 (nunca negativo).

#### 🛠️ Implementação (TDD — teste primeiro)
1. `admin-reads-invites.spec.ts`: TDD FIRST (IT) — shape sem PII, ordem de `missing`, quota com consumo semeado e ator do token; rodar e observar falha.
2. Ligar os 3 casos de uso ao adapter (ramo de RF-01), passando `p_actor` só no caminho da quota (e das leituras auditadas, RF-05/RF-06).
3. Varrer a resposta de convites por chave de PII (`email`, `name`, `document`) = 0 na spec.

#### 🏁 DoD (binário)
1. **PASS se** convites respondem sem nenhuma chave de PII e onboarding traz `missing` na ordem fixa; **FAIL se** divergência.
2. **PASS se** quota com consumo semeado confere `GREATEST(20-consumo,0)` com o ator do teste; **FAIL se** cota de outro ator/nula.
3. **PASS se** onboarding de tenant inexistente ⇒ 404 nomeado; **FAIL se** 200/500 cru.

---

### RF-09 — Autorização 2 donos e erros nomeados nas 13 rotas (D-05)

- **Source SPEC**: `SPEC.md` §8.1 RF-09 · §3 · §4
- **Constraint Ref**: `ADR.md` §4 linhas 4–5; PRD M5/M6/NFR-03; RESEARCH §4.4 A; `auth.guard.ts:27-52`; `roles.guard.ts:15-29`; `operator-auth.controller.ts:99-104`
- **Depends on**: RF-04
- **Dependency Type**: Hard
- **Layer**: `admin-reads/adapters/http/**` (guards/filtro) + `apps/control-plane/test/admin-reads-authz.spec.ts`
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: filtro de erros nomeados do módulo; matriz 2 donos nas 13 rotas
- **Framework Detail**: `@UseGuards(AuthGuard, RolesGuard)` + `@Roles('super_admin')` por rota, **sem** `@AllowMfaPending`; 401 `operator-unauthenticated`, 403 `operator-mfa-required`/`operator-not-admin`, 404/400/500 da SPEC §4 — sempre envelope de erro v1 sem stack/PII

#### Contexto e impacto de domínio
- **Description**: provar a substituição dos gates legados (`is_admin`/`is_super_admin`/`aal2` do JWT Supabase) pelos guards do control-plane, nas duas direções: `super_admin`+MFA entra, todo o resto é negado com nome — inclusive MFA pendente, que nunca alcança o adapter.
- **Domain Impact**: é a prova de segurança central da fatia; 200 indevido aqui anula o ganho da migração.

#### 🛡️ Enforcement técnico
- **Rule**: D-05; SPEC §3/§4.
- **Failure Mode**: `@AllowMfaPending` numa rota de leitura; 403 cru sem nome; adapter chamado antes do guard; erro vazando stack/PII.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** operador A `super_admin`+MFA, **Quando** chama as 13 rotas, **Então** 200 em todas.
- **Cenário 2 (Falha)**: **Dado** operador B sem papel ou A com MFA pendente, **Quando** chama qualquer rota, **Então** 403 `operator-not-admin`/`operator-mfa-required` e o adapter não roda (sem trilha nova).
- **Cenário 3 (Borda)**: **Dado** nenhum Bearer, **Quando** chama, **Então** 401 `operator-unauthenticated`; campo de dono no payload ⇒ 400 nomeando o campo antes de qualquer query.

#### 🛠️ Implementação (TDD — teste primeiro)
1. `admin-reads-authz.spec.ts`: TDD FIRST — matriz completa (A/B/MFA pendente/sem Bearer) × 13 rotas + corpo dos erros nomeados; rodar e observar falha antes do filtro.
2. Aplicar guards por rota no controller (RF-04) removendo qualquer `AllowMfaPending`.
3. Filtro de erros do módulo mapeando exceções/rótulos para os nomes da SPEC §4; varredura de PII/stack nas respostas.

#### 🏁 DoD (binário)
1. **PASS se** A ⇒ 200 nas 13 e B/MFA-pendente ⇒ 403 nomeado sem chamar adapter; **FAIL se** qualquer inversão.
2. **PASS se** todo erro tem `error` nomeado do §4 e 0 stack/PII; **FAIL se** 403 cru ou vazamento.
3. **PASS se** `grep AllowMfaPending` no módulo ⇒ 0; **FAIL se** presente em rota de leitura.

---

### RF-10 — Frontend: readInternalRpc via HTTP v1, 0 supabase.rpc nas leituras, G-02

- **Source SPEC**: `SPEC.md` §8.1 RF-10 · §8.4 (PRD RF-14)
- **Constraint Ref**: `ADR.md` §4 linha 1; PRD RF-14/PRE-06; `internal-client.ts:55-189`; `internal-http.ts:24-35,157-190`; `use-internal-read.ts:26-66`; `scripts/check-internal.mjs` (G-02); `frontend/docs/debt-files.json`
- **Depends on**: RF-05, RF-06, RF-07, RF-08, RF-09
- **Dependency Type**: Hard
- **Layer**: `frontend/src/internal/data/{internal-client.ts,internal-http.ts}` + `frontend/src/internal/data/__tests__/internal-reads-http.spec.ts` + `frontend/docs/debt-files.json` + `scripts/check-internal.mjs` (guarda)
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: `readInternalRpc` roteando os 13 nomes ao client HTTP v1 (desempacota `data`); teste-guarda `internal-reads-http.spec.ts`; motivo de dívida atualizado
- **Framework Detail**: reusa `INTERNAL_AUTH_ROUTES`/`internalFetch`/`internalJson` (Bearer em memória, 1 refresh em 401, `credentials: omit`); mapas nome-legado -> rota §5.3 num único lugar; escrita (4) e recuperação seguem no legado; `lib/supabase*` intocado

#### Contexto e impacto de domínio
- **Description**: trocar o caminho `supabase.rpc` + `hasSupabaseSession()` das leituras pelo HTTP v1, preservando `INTERNAL_READ_RPCS`, a assinatura de `readInternalRpc`, `internal-types.ts` (a forma do miolo não muda — só a origem) e as páginas. A **substituta nomeada de G-02** é o teste `internal-reads-http.spec.ts` (prova 13 nomes via HTTP e 0 rpc) somado à atualização do motivo de `internal-client.ts` no inventário (pinado agora só pelas 4 escritas/recuperação) — o arquivo **não** sai do inventário enquanto as escritas existirem.
- **Domain Impact**: fecha a regra anti-recorrência (backend sem fiação não é migração); `lib/supabase` só sai de cena em ciclo próprio, com 0 referências.

#### 🛡️ Enforcement técnico
- **Rule**: D-02; SPEC §5.3; G-02.
- **Failure Mode**: nome de leitura ainda via `supabase.rpc`; export/tipo de página quebrado; G-02 vermelho fora do inventário; `lib/supabase*` tocado; header montado à mão fora do client.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** operador logado no control-plane (sem sessão Supabase), **Quando** uma página lê via `useInternalRead`, **Então** a resposta vem do HTTP v1 com a mesma forma de antes.
- **Cenário 2 (Falha)**: **Dado** 401 do endpoint, **Quando** o client trata, **Então** 1 refresh e, persistindo, limpa a sessão — nunca cai para `supabase.rpc` como fallback silencioso.
- **Cenário 3 (Borda)**: **Dado** uma das 4 escritas, **Quando** chama `writeInternalRpc`, **Então** o caminho legado permanece exatamente como está (fora do escopo, sem regressão).

#### 🛠️ Implementação (TDD — teste primeiro)
1. `internal-reads-http.spec.ts`: TDD FIRST — os 13 nomes roteiam ao HTTP (mock de fetch), 0 chamada a `supabase.rpc`, exports/tipos preservados, escritas intocadas; rodar e observar falha antes da fiação.
2. `internal-client.ts`: `readInternalRpc` passa a chamar o client HTTP e desempacotar `data` (erros nomeados do envelope viram o erro da tela, sem eco de PII); `callRpc` legado fica só para as escritas.
3. Mapa nome -> rota §5.3 num lugar só (extension de `INTERNAL_AUTH_ROUTES` ou tabela irmã em `internal-http.ts`); nenhuma página muda.
4. Atualizar `debt-files.json` (motivo de `internal-client.ts`: leituras via HTTP; pinado pelas escritas/recuperação) e a guarda em `check-internal.mjs` apontando a substituta nomeada; `lib/supabase*` sem diff.

#### 🏁 DoD (binário)
1. **PASS se** `grep -rn "\.rpc(" frontend/src/internal/data/internal-client.ts` mostra `.rpc` só no caminho das escritas e os 13 nomes vão via HTTP (spec verde); **FAIL se** leitura via rpc.
2. **PASS se** exports/tipos/páginas intactos (`git diff` sem página; `check:internal` verde); **FAIL se** quebra de contrato da tela.
3. **PASS se** `git diff` em `lib/supabase*` vazio e G-02 verde com a substituta nomeada; **FAIL se** legado tocado ou guarda sem substituta.

---

### RF-11 — Smoke das páginas internal: 0 401, console limpo, 375/1280

- **Source SPEC**: `SPEC.md` §8.1 RF-11 · §9; PRD §12 checklist
- **Constraint Ref**: `ADR.md` §7; PRD M8/checklist §12; regra `checklist-fechamento-fatia-migracao`; páginas `internal-{tenants,tenant-detail,audit,home,telemetry}-page.tsx`
- **Depends on**: RF-05, RF-06, RF-07, RF-08, RF-09, RF-10
- **Dependency Type**: Hard
- **Layer**: browser real em staging local (E2) + QA
- **Task Type**: Test
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: registro do smoke (Network/Console) nas 6 superfícies + checklist do PRD §12 marcado com execução; reexecução do QA após integração
- **Framework Detail**: dev servers via scripts do repo; browser real com páginas limpas (sem sessão Supabase); console com **0 ERROR e 0 WARN**; viewports 375px e 1280px; **D-06 golden segue BLOQUEADO** (smoke não é baseline)

#### Contexto e impacto de domínio
- **Description**: provar na tela o fluxo real com a sessão do operador: tenants, detalhe (overview/usage/billing/members/trilha), auditoria, home (MRR), telemetria e convites — 0 401 em página limpa. `admin_list_tenant_switches` não tem tela: é coberto pelo teste de contrato de RF-07 e sua ausência no smoke é declarada, não escondida.
- **Domain Impact**: sem smoke a fatia é "backend pronto", exatamente o falso positivo que a regra anti-recorrência proíbe.

#### 🛡️ Enforcement técnico
- **Rule**: `ADR.md` §7; PRD §12; checklist de fechamento.
- **Failure Mode**: checklist marcado sem execução; 401 mascarado por sessão legada residual; console com WARN tratado como limpo; smoke só de API; golden reivindicado.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** página limpa sem sessão Supabase, **Quando** abre cada superfície nos dois viewports, **Então** dados carregam, 0 401 no Network e console sem ERROR/WARN.
- **Cenário 2 (Falha)**: **Dado** 401 persistente, erro no console ou quebra em 375px, **Quando** o smoke roda, **Então** a fatia não conclui e o rollback aditivo é sinalizado antes do PR.
- **Cenário 3 (Borda)**: **Dado** switches sem tela, **Quando** o smoke fecha, **Então** o registro declara a cobertura por contrato (RF-07) em vez de fingir cobertura de UI.

#### 🛠️ Implementação (TDD — teste primeiro)
1. Escrever a asserção de smoke (6 superfícies, 0 401, console 0/0, 375/1280, sem sessão legada) **antes** de executar; rodar no estado pré-cutover e observar falha.
2. Subir dev servers + migrations (staging), abrir o browser, percorrer as telas e registrar Network/Console por superfície.
3. Marcar o checklist do PRD §12 só com evidência observada; QA reexecuta os testes após a integração; declarar D-06 BLOQUEADO e E2 aberto no registro.

#### 🏁 DoD (binário)
1. **PASS se** as 6 superfícies carregam com 0 401 em página limpa nos dois viewports; **FAIL se** qualquer 401/console sujo.
2. **PASS se** o registro declara switches coberto só por contrato e D-06 BLOQUEADO; **FAIL se** cobertura fingida ou golden reivindicado.
3. **PASS se** QA reexecutou após a integração; **FAIL se** smoke só do implementador.

---

### NFR-01 — Fronteira de domínio e teste de fronteira

- **Source SPEC**: `SPEC.md` §8.1 NFR-01 · §7.1
- **Constraint Ref**: `ADR.md` §8; PRD NFR-02/M10; padrão `operator-auth-boundary.spec.ts`; `backend/scripts/check-boundaries.mjs`
- **Depends on**: RF-04
- **Dependency Type**: Hard
- **Layer**: `backend/apps/control-plane/src/admin-reads/domain/**` + `apps/control-plane/test/admin-reads-boundary.spec.ts`
- **Task Type**: Test
- **Priority**: P0
- **Risk Level**: Medium
- **Parallelizable**: No
- **Artifact**: spec de fronteira do módulo `admin-reads`
- **Framework Detail**: varredura estática de imports proibidos no domínio; exports conferidos contra o `admin-reads.module.ts`; port único para o repositório de leitura

#### Contexto e impacto de domínio
- **Description**: provar que `admin-reads/domain` não importa Nest, Drizzle, `pg`, SQL ou tipo Supabase, que o módulo só expõe `public/` e que nenhum `@Global()` foi introduzido — a mesma fronteira que sustenta o destino Java.
- **Domain Impact**: sem o teste, a pureza do domínio é convenção verbal e deriva na primeira pressa.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §8 (`Interface congelada`); SPEC §7.1.
- **Failure Mode**: import proibido no domínio; adapter vazando por export; `@Global()`; port para helper interno.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** o módulo `admin-reads`, **Quando** a varredura roda, **Então** 0 import proibido no domínio e só `public/` alcançável de fora.
- **Cenário 2 (Falha)**: **Dado** um import de `@nestjs/*` ou `pg` no domínio, **Quando** a spec roda, **Então** falha com arquivo/linha.
- **Cenário 3 (Borda)**: **Dado** o port de leitura, **Quando** revisado, **Então** é o único port e aponta para dependência externa substituível (SQL).

#### 🛠️ Implementação (TDD — teste primeiro)
1. `admin-reads-boundary.spec.ts`: TDD FIRST — padrões proibidos no domínio, exports de `public/`, 0 `@Global()`; rodar e observar falha antes de fechar a estrutura de RF-04.
2. Ajustar imports/exports do módulo até a spec ficar verde (sem afrouxar a spec).
3. Rodar `node backend/scripts/check-boundaries.mjs` no repo.

#### 🏁 DoD (binário)
1. **PASS se** `grep -rn "@nestjs\|drizzle\|from 'pg'\|SQL" admin-reads/domain/` ⇒ 0 e a spec está verde; **FAIL se** qualquer import proibido.
2. **PASS se** `check-boundaries.mjs` verde e só `public/` exportado; **FAIL se** import lateral ou `@Global()`.
3. **PASS se** existe 1 port (repositório de leitura) e ele é externo; **FAIL se** port interno ou ausente.

---

### NFR-02 — Segurança: erros nomeados sem PII

- **Source SPEC**: `SPEC.md` §8.1 NFR-02 · §4
- **Constraint Ref**: `ADR.md` §4 linhas 4–5, §13; PRD NFR-03/M6; RESEARCH §4.4/§7 (R-R4)
- **Depends on**: RF-04, RF-09
- **Dependency Type**: Hard
- **Layer**: `admin-reads/adapters/http/**` + specs de segurança + revisão de diff
- **Task Type**: Test
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: varredura de mensagens/logs + relatório da revisão (0 PII/segredo)
- **Framework Detail**: envelope de erro v1 só com rótulo nomeado (+ `field` quando for campo); logger fechado do módulo sem valores de negócio; 404 fixo sem ecoar o id/os parâmetros

#### Contexto e impacto de domínio
- **Description**: provar que nenhum documento, e-mail, token, `sub`, segredo ou id PSP aparece em erro, log ou comentário — inclusive nos caminhos de borda (404, 400 de whitelist, 500 nomeado, overflow) — e que campo de dono é rejeitado antes de qualquer query.
- **Domain Impact**: vazamento em erro é incidente, não detalhe; `admin_get_tenant` carrega documento cru por paridade, o que torna a disciplina de log parte da entrega.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §13; SPEC §4; PRD §13.
- **Failure Mode**: PII em mensagem/stack; 404 ecoando entrada; log com parâmetros da query; segredo em comentário de código.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** tenant inexistente, whitelist inválida e overflow forçados, **Quando** as respostas são lidas, **Então** só rótulo nomeado, nenhum valor de entrada ecoado.
- **Cenário 2 (Falha)**: **Dado** payload com campo de dono, **Quando** valida, **Então** 400 nomeando o campo e nenhuma consulta executada (sem trilha nova).
- **Cenário 3 (Borda)**: **Dado** busca de tenants com texto livre, **Quando** a resposta/log são revisados, **Então** o termo buscado não aparece em log nem erro.

#### 🛠️ Implementação (TDD — teste primeiro)
1. Specs de erro (em RF-09) estendidas: TDD FIRST — cada caso de §4 com corpo exato do envelope e ausência de PII/stack; rodar e observar falha antes do filtro.
2. Reforçar o filtro/logger do módulo (só rótulo + campo quando houver).
3. Varredura literal em `admin-reads/**` (documento/e-mail/token/`sub`/`psp_`) + revisão do diff de dependências (nenhuma lib nova de log/erro).

#### 🏁 DoD (binário)
1. **PASS se** toda resposta de erro exercitada tem só o rótulo nomeado da SPEC §4; **FAIL se** qualquer valor/PII/stack.
2. **PASS se** campo de dono ⇒ 400 sem consulta/trilha; **FAIL se** query executada.
3. **PASS se** a varredura não encontra PII/segredo no módulo novo nem dependência nova injustificada; **FAIL se** qualquer ocorrência.

---

### NFR-03 — Afirmação limitada: D-06 BLOQUEADO e E2 aberto

- **Source SPEC**: `SPEC.md` §8.1 NFR-03 · §13.2
- **Constraint Ref**: `ADR.md` §5/§7; PRD NFR-05/PRE-08/PRE-10; RESEARCH §5; brain `e2-escopo-staging-local`
- **Depends on**: RF-11
- **Dependency Type**: Soft
- **Layer**: artefatos do fechamento (handoff, registro de smoke, comentários) + revisão de redação
- **Task Type**: Test
- **Priority**: P0
- **Risk Level**: Medium
- **Parallelizable**: No
- **Artifact**: declaração explícita D-06 BLOQUEADO + E2 aberto no handoff de fechamento
- **Framework Detail**: E1 = prova local em staging com contas descartáveis e limpeza; E2 permanece pré-condição de qualquer frase de isolamento em produção

#### Contexto e impacto de domínio
- **Description**: impedir que a paridade por fixture (RF-05..RF-08) seja lida como golden formal e que a prova local seja lida como produção. Sem baseline, golden continua BLOQUEADO — o smoke cobre as telas, não substitui baseline.
- **Domain Impact**: protege o fechamento de falso positivo e a linguagem pública do ciclo.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §5; SPEC §13.2.
- **Failure Mode**: frase de isolamento em produção; "0 divergências" sem baseline; fixture com dado real; conta de teste sem limpeza.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** o handoff de fechamento, **Quando** lido, **Então** declara D-06 BLOQUEADO, E2 aberto e escopo E1/staging.
- **Cenário 2 (Falha)**: **Dado** qualquer artefato do ciclo, **Quando** revisado, **Então** nenhuma afirmação de isolamento em produção nem de golden existente.
- **Cenário 3 (Borda)**: **Dado** o fim do smoke, **Quando** a fixture é encerrada, **Então** contas/dados descartáveis são removidos e o registro não guarda segredo.

#### 🛠️ Implementação (TDD — teste primeiro)
1. Escrever a checklist de redação (frases proibidas/permitidas) antes do fechamento; aplicar sobre PR/comentários/handoff propostos.
2. Rotular o artefato de paridade como fixture E1 (não golden) com dono qa-engineer.
3. Revisar `git diff` por config/policy/grant de produção ⇒ vazio; registrar a limpeza da fixture.

#### 🏁 DoD (binário)
1. **PASS se** fechamento declara D-06 BLOQUEADO + E2 aberto + E1 local; **FAIL se** qualquer afirmação além disso.
2. **PASS se** `git diff` sem config/policy/grant de produção; **FAIL se** qualquer item.
3. **PASS se** fixture encerrada/limpa e handoff sem segredo/dado real; **FAIL se** resíduo.

---

### NFR-04 — Gates, evidência e rastreabilidade

- **Source SPEC**: `SPEC.md` §8.1 NFR-04 · §8.3 · §9 · §12
- **Constraint Ref**: `ADR.md` §7; PRD NFR-04/M9; `harness.config.json` (comandos canônicos)
- **Depends on**: RF-11, NFR-01, NFR-02, NFR-03
- **Dependency Type**: Hard
- **Layer**: raiz do repo + `backend/` + AF-9 (comentário por gate, quando executado)
- **Task Type**: Test
- **Priority**: P0
- **Risk Level**: Medium
- **Parallelizable**: No
- **Artifact**: saídas cruas dos gates + checks estruturais no handoff; nenhum resultado reivindicado sem execução
- **Framework Detail**: `check-adr` 37/37; `runPrdChecks` `ok=true`; backend `test:run`/`test:gate`/`typecheck`/`build`; raiz `test:run`/`typecheck`/`check:internal`; spec-gate 9/9 e tasks-gate 9/9 (§12 da SPEC)

#### Contexto e impacto de domínio
- **Description**: fechar a unidade ADR-001 com evidência executável: forma (37/37), ledger (`ok=true` com PRD-01/ADR-01/ADR-02 PASS — ADR-01 destrava com SPEC+TASKS e o mínimo de fontes do RESEARCH §13) e suites completas. Gate pulado ou FAIL escondido reprova o fechamento.
- **Domain Impact**: é o anti-done-sem-prova da unidade; o merge humano depende destas saídas.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §7; SPEC §9/§12.
- **Failure Mode**: resultado reivindicado sem execução; FAIL omitido do handoff; suite parcial passada como completa; transição de AF-9 sem comentário por gate.

#### ✅ Critérios de aceite (BDD)
- **Cenário 1 (Sucesso)**: **Dado** a implementação completa, **Quando** todos os comandos rodam, **Então** 37/37, `ok=true`, suites 0 falhas — saídas registradas.
- **Cenário 2 (Falha)**: **Dado** qualquer gate vermelho, **Quando** o handoff é escrito, **Então** a saída crua está no handoff e a fatia não é declarada concluída.
- **Cenário 3 (Borda)**: **Dado** `ADR-01` citando fontes do RESEARCH, **Quando** o diagnóstico de SPEC §13.3 é conferido, **Então** a causa está documentada (mínimo de URLs atendido pelo §13 do RESEARCH).

#### 🛠️ Implementação (TDD — teste primeiro)
1. Rodar primeiro os checks estruturais (baratos) e registrar a saída crua; só então as suites completas.
2. Backend: `npm run test:run`, `npm run test:gate`, `npm run typecheck`, `npm run build` (em `backend/`).
3. Raiz: `npm run test:run`, `npm run typecheck`, `npm run check:internal`.
4. Consolidar no handoff: contagens 37/37, `runPrdChecks`, spec-gate 9/9, tasks-gate 9/9, decisões e pendências (D-06/D-07/E2) — sem auto-aprovação.

#### 🏁 DoD (binário)
1. **PASS se** `check-adr` 37/37 e `runPrdChecks` `ok=true` (PRD-01/ADR-01/ADR-02 PASS) com saída registrada; **FAIL se** qualquer FAIL omitido.
2. **PASS se** backend e raiz completos com exit 0 após execução real; **FAIL se** suite parcial ou não executada reivindicada.
3. **PASS se** gates 9/9 e 9/9 conferidos item a item; **FAIL se** score sem relatório.

---

## 5. Notas de execução

- **Ordem**: RF-01 (spike) primeiro; veredito registrado destrava RF-03/RF-04 no ramo correspondente. RF-02 (contrato) pode nascer em teste em paralelo ao spike.
- **HITL**: escrita de teste não exige HITL; código/branch/PR exigem os eventos humanos próprios. `ADR.md` segue `proposed` até aprovação técnica humana observável — esta SPEC/TASKS não aprovam o ADR.
- **Sem checkbox**: tarefas nascem sem marcação; conclusão é evidência (saída de comando/smoke), não edição deste arquivo.
- **Fora**: 4 escritas, Edge Functions, recuperação, `lib/supabase*`, produção, SPEC/TASKS de feature inteira, código/config/estado/Jira neste batch.
