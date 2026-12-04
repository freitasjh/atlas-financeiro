---
prd_id: migracao-fatia-2
tipo: analise-de-opcoes (architect)
pergunta: Q4 — role/DB/RLS de produção
autor: architect
data: 2026-12-03
status: decidida em 2026-12-03 por HITL humano (análise preservada)
escopo_de_escrita: somente .spec/prd/migracao-fatia-2/DECISAO-Q4.md
brainStore: []
---

# DECISAO-Q4 — role/DB/RLS de produção: opções, provas e recomendação

## 0. Decisão humana registrada (2026-12-03)

| Campo | Valor decidido | Origem |
|---|---|---|
| Opção | **C2** — role de login dedicada, membro de `cliente_app_role`, sem `SET ROLE` por request | HITL 2026-12-03 |
| Ambiente de validação imediata | **E1** — docker-local `55401`/`55402` | HITL 2026-12-03 |
| Pré-condição para afirmar isolamento em produção | **E2** — novos Postgres com modelo de role limpo executado e medido | HITL 2026-12-03 |
| `accounts` sob C2 | **Grants + RLS + policy** na tabela (sem pool privilegiado separado) | HITL 2026-12-03 ("3 a") |
| Limite | Sem E2 executado, nenhuma frase de isolamento em produção; dívida declarada | decisão acima |

**Nota de fidelidade**: a opção A permanece rejeitada para qualquer afirmação de isolamento; B segue como transição possível. Esta seção registra a decisão humana; as §1–§9 abaixo são a análise original preservada sem reescrita.

> **Este documento não decide.** Ele registra o problema, mede o estado atual, compara opções e apresenta uma **recomendação rotulada**. Não escolhe entre `docker-local` 55401/55402 e novos Postgres, não altera código/migration/estado/PRD, não cria ADR e não afirma isolamento que não tenha prova. A decisão é humana (HITL), conforme `prd-adr-pipeline.md` e o papel do `architect`.

## 1. Problema (fatos, com `arquivo:linha`)

A Q4 pergunta, em uma frase: **qual role/banco/RLS o runtime de produção usa, e isso permite afirmar isolamento cross-tenant?** Hoje a resposta é **não afirmação**, pela cadeia de fatos abaixo.

1. **A role de aplicação é `NOLOGIN`.** `cliente_app_role` é criada com `CREATE ROLE ... NOLOGIN` em `backend/migrations/001_cliente_auth.sql:7-13`. Ela só pode ser assumida por `SET ROLE`/`SET LOCAL ROLE` a partir de uma sessão que já tenha privilégio ou membership.
2. **A borda Drizzle de domínio não faz `SET ROLE`.** `accounts` usa `this.db.transaction(...)` direto (`backend/apps/cliente/src/accounts/accounts.service.ts:19-64`). O wrapper `withClienteAppRole` — que executa `SET LOCAL ROLE cliente_app_role` e `set_config('app.cliente_sub', ...)` — é usado **só no auth** (`backend/apps/cliente/src/auth/cliente-app-role.ts:9-30`; usos em `database-session-store.ts`, `refresh-service.ts`, `public-auth.controller.ts`). A varredura confirma que não há `SET LOCAL ROLE` no caminho de `accounts`.
3. **A conexão de produção é declarada superuser/`BYPASSRLS`, mas não provada no repo.** O estado registra: “provider de producao ainda conecta como superuser/BYPASSRLS” (`workflow-state.json:3008-3014`; ver também `:1238`) e “Q4 role/DB/RLS declarado-aberto” (`workflow-state.json:4336`). Não há artefato versionado que prove a role de **produção**; a prova local (abaixo) cobre `docker-local`, não produção.
4. **`public.categories` não tem `FORCE ROW LEVEL SECURITY`.** Há `ENABLE` (`supabase/migrations/0001_fundacao.sql:190`) e uma única policy `categories_tenant` (`:219-221`), mas **zero** `FORCE` em `supabase/migrations/**` (varredura 2026-12-03). A policy usa `auth.uid() = user_id` — função do Supabase/PostgREST que **não existe** no Postgres do Nest (medido: `auth.uid() exists=0` no `CLIENTE_DB`).
5. **O banco do Nest não tem `categories` nem `accounts` com RLS.** Medido: `public` não tem tabelas no `CLIENTE_DB`; `cliente.accounts` existe com `rls=false, force=false`; só as 4 tabelas de auth têm `rls=true, force=true`.
6. **Consequência lógica.** Superuser/`BYPASSRLS` sempre bypassa RLS; `FORCE` cobre o **dono da tabela**, não superuser/`BYPASSRLS` (fonte PostgreSQL consultada em 2026-12-03, URL na §9). Como (a) a conexão local/produção declarada é superuser/`BYPASSRLS`, (b) o caminho de domínio não faz `SET ROLE`, (c) `categories` não tem `FORCE` e (d) a policy existente não é portável (`auth.uid()` ausente), **não é possível afirmar isolamento cross-tenant no runtime do Nest hoje**. Qualquer afirmação seria 🟡 processo (disciplina de código), não 🟢 runtime (garantia do banco).

**O que tornaria o isolamento afirmável:** uma role de conexão/transação comprovadamente não-superuser e não-`BYPASSRLS`, policies/grants efetivos na tabela de domínio, e uma prova de **negação** cross-tenant executada no ambiente alvo — não apenas no banco local de teste.

## 2. Fatos medidos neste batch (2026-12-03)

> Leitura somente; nenhum DDL/DML persistente. Os comandos de negação rodaram em `BEGIN ... ROLLBACK`; a contagem pós-rollback foi conferida. `.env.local:1-2` foi lido para obter a URL de conexão; **credenciais não são reproduzidas aqui**. `brainStore: []` — nenhuma ferramenta `brain` exposta nesta sessão.

### 2.1 `CLIENTE_DB` — container `atlas-cliente-db`, `127.0.0.1:55401` (docker-local)

| Prova | Comando (resumo) | Saída medida |
|---|---|---|
| Role da conexão | `SELECT current_user, session_user` | `cliente\|cliente` |
| Atributos da conexão | `SELECT rolsuper, rolbypassrls, rolcanlogin FROM pg_roles WHERE rolname=current_user` | `t\|t\|t` |
| Role de app existe | `SELECT count(*) FROM pg_roles WHERE rolname='cliente_app_role'` | `1` |
| Membership | `SELECT pg_has_role(current_user,'cliente_app_role','MEMBER')` | `t` |
| `auth.uid()` | catálogo `pg_proc`/`pg_namespace` | `0` (não existe) |
| Schemas | `pg_namespace` | `cliente, public` |
| RLS das tabelas | `pg_class.relrowsecurity/relforcerowsecurity` | `cliente.accounts: f/f`; `cliente.credenciais\|refresh_tokens\|revogacoes\|mfa: t/t` |
| Tabelas em `public` | `pg_tables` | `none` |
| ACL de `cliente.accounts` | `pg_class.relacl` | `-` (sem grant para `cliente_app_role`) |
| Grants da app role | `pg_class.relacl` | `arwd` só nas 4 tabelas de auth; `USAGE` no schema |
| `SET LOCAL ROLE` | `BEGIN; SET LOCAL ROLE cliente_app_role;` | `current_user=cliente_app_role`, `is_superuser=off`, `rolsuper=false`, `rolbypassrls=false` |
| Rollback restaura | `ROLLBACK; SELECT current_user...` | `cliente`, `is_superuser=on` |
| Accounts sob app role | `BEGIN; SET LOCAL ROLE cliente_app_role; SELECT count(*) FROM cliente.accounts;` | `ERROR: permission denied for table accounts` (SQLSTATE `42501`) |

**Leitura:** a conexão local é **superuser + `BYPASSRLS`**; `SET LOCAL ROLE cliente_app_role` efetivamente tira o bypass **daquela transação**; mas a role não tem grant em `cliente.accounts`, então ligar o wrapper no domínio **quebraria** o edge de accounts como está.

### 2.2 `CONTROL_PLANE_DB` — container `atlas-control-plane-db`, `127.0.0.1:55402`

| Prova | Saída medida |
|---|---|
| Role da conexão | `controlplane` |
| Atributos | `rolsuper=true`, `rolbypassrls=true` |
| Schemas | `control_plane, public` |

### 2.3 Supabase local — container `supabase_db_atlas-financeiro`, `127.0.0.1:55322`

| Prova | Comando (resumo) | Saída medida |
|---|---|---|
| Role da conexão | `SELECT current_user, rolsuper, rolbypassrls` | `postgres\|f\|t` (`BYPASSRLS`) |
| RLS de `public.categories` | `pg_class` | `rls=true`, `force=false`, owner=`postgres` |
| Policy | `pg_policies` | `categories_tenant`, `roles=public`, `cmd=ALL`, `qual=(auth.uid() = user_id)` |
| `auth.uid()` | catálogo | `1` (existe) |
| Role `authenticated` | `pg_roles` | `1` |
| Fixture | `count(*)`, `count(DISTINCT user_id)` | `36` categorias, `3` usuários (`...a1`, `...b1`, `...c1`, 12 cada) |
| Bypass da conexão | `SELECT count(*) FROM public.categories` como `postgres` | `36` (vê os 3 usuários) |
| Negação sob `authenticated` | `BEGIN; SET LOCAL ROLE authenticated; set_config('request.jwt.claim.sub','...a1',true);` | `count=12`, `b_rows=0`, `distinct_users=1` |
| Negação de escrita | `UPDATE ... WHERE user_id='...b1'`, `DELETE ... WHERE user_id='...b1'` | `0` linhas cada |
| Caminho feliz | `UPDATE ... WHERE user_id='...a1'` | `12` linhas |
| Rollback | `ROLLBACK; SELECT count(*)...` | `36` totais, `12` de B (nada persistiu) |

IDs completos do fixture medido: A=`00000000-0000-4000-8000-0000000000a1`, B=`00000000-0000-4000-8000-0000000000b1`, C=`00000000-0000-4000-8000-0000000000c1`.

**Leitura:** no Supabase local, a policy `auth.uid()` **nega** cross-tenant sob a role `authenticated`; mas a conexão `postgres` tem `BYPASSRLS` e **não** é uma prova de isolamento de produção. É a única negação cross-tenant efetivamente medida neste batch.

### 2.4 O que **não** foi medido

- Role de **produção** (sem acesso ao ambiente de produção).
- Comportamento de `public.categories` no banco de **produção** (o Supabase local é uma cópia de teste).
- Comportamento do runtime Nest com uma tabela `cliente.categories` (a tabela **não existe**).
- Concorrência/pool sob carga, `SECURITY DEFINER` no caminho de domínio, e rotação de credencial.

## 3. Opções

> As opções abaixo são **desenhos alternativos**, não implementação. Nenhuma policy, role nova, porta ou migration é criada por este documento. Onde algo não existe no repo, está marcado como “a definir/criar pelo dono da decisão”.

### Opção A — Drizzle direto + filtro explícito de owner (sem RLS no caminho)

**Caminho de conexão.** O pool continua lendo `CLIENTE_DATABASE_URL` e conectando como a role atual (`cliente`, superuser/`BYPASSRLS`). Nenhum `SET ROLE` no request. A borda de `categories` filtra `user_id = Principal.sub` em **toda** query (inclusive nas duas leituras legadas que hoje dependem de RLS: `useCategoryNames.ts:15` e `useOfxLookups.ts:26`).

**Onde o role é criado/alterado.** Nenhum. `cliente_app_role` permanece `NOLOGIN` e não é usada pelo domínio (`001_cliente_auth.sql:7-13`).

**Prova executável (estado atual, medido).**
```sql
-- conexão como a role da URL (CLIENTE_DB)
SELECT current_user, rolsuper, rolbypassrls
  FROM pg_roles WHERE rolname = current_user;
-- esperado/medido: cliente | t | t   -> BYPASSRLS está no caminho

-- Supabase local (container supabase_db_atlas-financeiro, psql -U postgres):
-- a conexão enxerga todos os usuários
SELECT count(*) AS total, count(DISTINCT user_id) AS users
  FROM public.categories;
-- medido: 36 | 3   -> o banco NÃO nega cross-tenant
```

**Prova de negação cross-tenant.** A negação de A **não é do banco**; é da aplicação. O critério é um teste de borda: token de A pedindo/alterando uma linha de B deve devolver `0`/`404`, inclusive nas duas leituras sem filtro. A prova SQL de que o banco permitiria a leitura é a saída `36|3` acima — ela é a contraprova de que A depende só de código.

**Prova de que superuser/`BYPASSRLS` não está no caminho.** **Falha por construção**: a saída medida é `cliente|t|t`. A não satisfaz o critério; ela o contradiz.

**Impacto em `accounts`.** Nenhum: o edge atual já filtra owner explicitamente e usa a conexão privilegiada; não precisa de grant/RLS.
**Impacto em `categories`.** Exige reescrever as duas leituras legadas com filtro explícito; não cria policy; não protege contra um filtro esquecido. A tabela pode ser `cliente.categories` ou outra — a topologia continua em aberto (Q4/Q5 não a fixam).

**Riscos e custo.** Custo baixo (sem provisionamento, sem migration de role). Risco alto: qualquer query sem filtro vaza; a conexão permanece superuser; o teste de negação prova a aplicação, não o banco. **Nível: 🟡 processo** (isolamento por disciplina de código) / **🔴 aberto** para garantia de banco.

**Critério de aceite (o que teria de ser verdade).**
- [ ] Toda operação de `categories` filtra `user_id` (incluindo leituras de nome/OFX).
- [ ] Teste de negação por token: A não lê/atualiza/apaga linha de B (0/404).
- [ ] A decisão **declara explicitamente** “isolamento por aplicação; o banco não isola” e não usa a palavra RLS como garantia.
- [ ] A prova de `rolsuper/rolbypassrls` é registrada como **negativa** (`t|t`), não como aprovação.

---

### Opção B — `SET LOCAL ROLE cliente_app_role` por request/transação no Drizzle

**Caminho de conexão.** O pool continua como a role da URL (superuser/`BYPASSRLS`), mas **cada transação de domínio** executa a sequência já usada pelo auth: `BEGIN; SET LOCAL ROLE cliente_app_role; set_config('app.cliente_sub', <sub>, true); ...; COMMIT` (`cliente-app-role.ts:9-30`). A borda Drizzle passa a usar um wrapper equivalente (não basta `this.db.transaction` direto, como em `accounts.service.ts:37-63`).

**Onde o role é criado/alterado.** `cliente_app_role` já é criada em `backend/migrations/001_cliente_auth.sql:7-13`; para o domínio, uma migration nova precisa de: `GRANT` nas tabelas de domínio, `ENABLE`/`FORCE ROW LEVEL SECURITY`, e a policy correspondente. **Essa policy não existe no repo** e sua forma (predicado sobre `user_id` ou `tenant_id`, role alvo) é parte da decisão — não é inventada aqui. A membership da role de conexão em `cliente_app_role` precisa ser verdadeira no ambiente alvo (medida `true` no docker-local; **não** provada em produção).

**Prova executável (mecanismo, medido no `CLIENTE_DB`).**
```sql
BEGIN;
SELECT current_user, current_setting('is_superuser');
-- medido: cliente | on
SET LOCAL ROLE cliente_app_role;
SELECT current_user, current_setting('is_superuser');
-- medido: cliente_app_role | off
SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user;
-- medido: f | f
ROLLBACK;
-- medido pós-rollback: cliente | on
```

**Prova de negação cross-tenant (mecanismo, tabela de auth já existente).**
```sql
BEGIN;
SET LOCAL ROLE cliente_app_role;
SELECT set_config('app.cliente_sub', 'u-a', true);
SELECT count(*) FROM cliente.credenciais;          -- esperado (fixture u-a/u-b): N linhas de A
SELECT set_config('app.cliente_sub', 'u-b', true);
SELECT count(*) FROM cliente.credenciais;          -- esperado: 0 (default-deny para o sub errado)
ROLLBACK;
```
No Supabase local, a negação equivalente já foi medida com `authenticated`: A vê 12, B vê 0, `UPDATE/DELETE` de B = 0 (`§2.3`). Para `categories` no Nest, a mesma prova é o **critério** da tabela/policy a criar; hoje é **não executável** porque `cliente.categories` não existe e a policy `auth.uid()` não é portável (`auth.uid() exists=0`).

**Prova de que superuser/`BYPASSRLS` não está no caminho.** **Parcial**: dentro da transação, medido `is_superuser=off`, `rolsuper=false`, `rolbypassrls=false`. Fora dela, a conexão continua superuser; um caminho que esqueça o wrapper volta ao bypass. O critério de aceite precisa de um **teste negativo de wrapper esquecido** (ex.: a borda falha se `current_user` não for `cliente_app_role`), não só do caminho feliz.

**Impacto em `accounts`.** **Quebra como está**: medido `ERROR: permission denied for table accounts` (42501) sob `cliente_app_role`, porque `cliente.accounts` não tem grant/RLS. Para B valer no domínio inteiro, `accounts` precisa de migration de grants + `ENABLE`/`FORCE` + policy; ou `accounts` fica em um caminho privilegiado separado (dois pools), o que reabre a pergunta de isolamento para accounts.
**Impacto em `categories`.** Exige a tabela de domínio, grants, `ENABLE`/`FORCE` e policy com predicado equivalente a `user_id = current_setting('app.cliente_sub', true)`. A policy do Supabase (`auth.uid()`) **não** é reutilizável. O provisionamento das 12 categorias default (trigger `handle_new_user`, `0026_default_categories.sql:29-68`) não tem equivalente no Nest e fica fora desta opção.

**Riscos e custo.** Custo médio: uma migration de grants/policies + adoção do wrapper em todos os serviços de domínio + testes. Riscos: wrapper esquecido (vaza); `SET LOCAL` fora de transação não tem efeito; `SECURITY DEFINER`/triggers podem bypassar (auditar); a conexão continuar superuser é um risco residual permanente. **Nível: 🟢 runtime** para as 4 tabelas de auth (medido) / **🟠 parcial** para `categories` e `accounts` (tabela/policy/grants ausentes) / **🔴 aberto** para produção até a role/membership serem configuradas.

**Critério de aceite.**
- [ ] Toda transação de domínio executa `SET LOCAL ROLE cliente_app_role` e `set_config('app.cliente_sub', ...)`; teste assere `current_user` dentro da transação.
- [ ] Negação cross-tenant: A não lê/atualiza/apaga linha de B (0/404) — e a prova roda em `BEGIN...ROLLBACK`.
- [ ] `rolsuper=false` e `rolbypassrls=false` medidos **dentro** da transação.
- [ ] Teste negativo de wrapper esquecido (borda falha se `current_user` não for a app role).
- [ ] `accounts` e `categories` com grants + RLS + policy provados, ou decisão explícita de caminho separado.

---

### Opção C — Role de login dedicada / pool não-superuser (sem `SET ROLE` no request)

**Caminho de conexão.** `CLIENTE_DATABASE_URL` passa a apontar para uma role de **login** que **não** é superuser e **não** tem `BYPASSRLS`. O pool conecta diretamente nela; o request não faz `SET ROLE` (a sessão já é a role restrita). O GUC `app.cliente_sub` continua sendo definido por transação para a policy de linha (`set_config(..., true)`).

Duas variantes concretas, sem inventar nome novo:
- **C1**: `ALTER ROLE cliente_app_role LOGIN` e usar a própria `cliente_app_role` na URL. A role já existe (`001_cliente_auth.sql:7-13`); a mudança é de provisioning (LOGIN + credencial), não de código.
- **C2**: criar uma role de login **membro** de `cliente_app_role` e apontar a URL para ela. O nome e a credencial **não estão definidos no repo**; são decisão do dono da Q4. Nenhum nome é inventado aqui.

**Onde o role é criado/alterado.** No provisionamento do banco (bootstrap/ops) ou em migration de role — **não** existe no repo. `001_cliente_auth.sql` só cria a role `NOLOGIN` e grants de auth; não cria login nem grant de domínio. Em C1, `ALTER ROLE ... LOGIN` é a alteração; em C2, `CREATE ROLE ... LOGIN` + `GRANT cliente_app_role TO <login>` (nome a definir). A credencial (senha/secret) é item de ops, não versionada neste documento.

**Prova executável (gate de provisionamento).**
```sql
-- conectar com a URL da role de login (não a URL atual)
SELECT current_user, session_user;
-- esperado após provisionar: <login_role> | <login_role>
SELECT rolsuper, rolbypassrls
  FROM pg_roles WHERE rolname = current_user;
-- esperado após provisionar: f | f
```
**Hoje**, na URL atual, `current_user/session_user` retorna `cliente|cliente` e `rolsuper/rolbypassrls` retorna `t|t` (`§2.1`): C **não está em vigor**. A saída `f|f` é o critério de aceite, não um fato atual.

**Prova de negação cross-tenant.** Com a role de login `f|f`, a policy de linha morde sem `SET ROLE`:
```sql
BEGIN;
SELECT set_config('app.cliente_sub', '<sub-A>', true);
SELECT count(*) FROM <schema>.<categoria_tabela>;        -- só linhas de A
SELECT set_config('app.cliente_sub', '<sub-B>', true);
SELECT count(*) FROM <schema>.<categoria_tabela>;        -- 0
WITH upd AS (UPDATE <schema>.<categoria_tabela> SET name=name
             WHERE user_id='<B-uuid>' RETURNING 1)
SELECT count(*) FROM upd;                                 -- 0
ROLLBACK;
```
A tabela/policy de `<categoria_tabela>` **não existem** no repo; a prova é o critério a satisfazer depois da DDL/policy. No Supabase local, a negação equivalente já foi medida com `authenticated` (`§2.3`).

**Prova de que superuser/`BYPASSRLS` não está no caminho.** **No nível da conexão**, a prova é `rolsuper=f`, `rolbypassrls=f` para `current_user`/`session_user`. Diferente de B, não há uma conexão superuser por baixo. Riscos residuais: `SECURITY DEFINER`/triggers que rodam como owner; e a role não pode ter `SET` para uma role superuser. O critério deve incluir: `SELECT pg_has_role(current_user, 'cliente', 'MEMBER')` = `f` (ou equivalente) e `SET ROLE cliente` falha.

**Impacto em `accounts`.** **Quebra como está**: `cliente.accounts` não tem grant para `cliente_app_role` (medido `42501`) e não tem RLS. Para C servir accounts, é preciso migration de grants + `ENABLE`/`FORCE` + policy em `cliente.accounts`, ou manter accounts em um pool/caminho privilegiado separado — decisão em aberto.
**Impacto em `categories`.** Exige tabela de domínio, grants, `ENABLE`/`FORCE` e policy; a policy `auth.uid()` do Supabase não é portável. O default de 12 categorias no Nest continua sem caminho equivalente.

**Riscos e custo.** Custo médio-alto: provisionar role/credencial, grants, policies, `FORCE`, e adaptar accounts; operação de rotação de credencial. Risco menor de vazamento por wrapper esquecido (não há wrapper), mas risco de configuração incompleta (grant faltando → 42501; policy faltando → default-deny ou bypass se a role for owner). Se a tabela for criada pela própria role de login, o owner bypassa RLS sem `FORCE`; por isso `FORCE` deve ser exigido. **Nível: 🔴 aberto hoje** (role/grants/policies ausentes) / **🟢 runtime** após provisionamento e prova no ambiente alvo.

**Critério de aceite.**
- [ ] `SELECT current_user, session_user` = role de login dedicada; `rolsuper=f`, `rolbypassrls=f`.
- [ ] Negação cross-tenant medida na conexão da role (SELECT/UPDATE/DELETE de B = 0), em `BEGIN...ROLLBACK`.
- [ ] `accounts` e `categories` com grants + RLS + `FORCE`/policy provados, ou separação explícita de caminho.
- [ ] `SET ROLE` para a role superuser falha; nenhum `SECURITY DEFINER` não auditado no caminho.
- [ ] Prova executada no **ambiente alvo** (não só docker-local).

---

### Opção D (baseline) — manter `public.categories` no Supabase com `authenticated`

**Caminho de conexão.** A escrita/leitura de `categories` continua via PostgREST/Supabase client, sob a role `authenticated` e a policy `auth.uid() = user_id` (`0001_fundacao.sql:219-221`). Não usa o pool Drizzle do Nest.

**Onde o role é criado/alterado.** Nenhum: `authenticated` e `auth.uid()` já existem no Supabase (`§2.3`). Não há mudança de role.

**Prova executável (medida no Supabase local).**
```sql
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-0000000000a1', true);
SELECT count(*) AS a_rows,
       count(*) FILTER (WHERE user_id='00000000-0000-4000-8000-0000000000b1') AS b_rows,
       count(DISTINCT user_id) AS users
  FROM public.categories;
-- medido: 12 | 0 | 1
WITH upd AS (UPDATE public.categories SET name=name
             WHERE user_id='00000000-0000-4000-8000-0000000000b1' RETURNING 1)
SELECT count(*) FROM upd;      -- medido: 0
ROLLBACK;
-- medido pós-rollback: total=36, b_rows=12
```

**Prova de negação cross-tenant.** A acima: A vê 12, B 0; `UPDATE`/`DELETE` de B = 0. É a **única negação cross-tenant efetivamente medida** neste batch.
**Prova de que superuser/`BYPASSRLS` não está no caminho.** **Parcial**: a conexão `postgres` do Supabase local tem `rolbypassrls=true` e vê 36 (`§2.3`); a negação só vale sob `SET LOCAL ROLE authenticated`. Em produção, a role do PostgREST precisa ser `authenticated` (ou equivalente não-bypass) e isso não está provado no repo. `FORCE` é `false`; o owner `postgres` é bypass.

**Impacto em `accounts`.** Nenhum (accounts já está no Nest; D não o toca).
**Impacto em `categories`.** Nenhuma mudança de DDL; mantém a dívida do legado, o `auth.uid()` e a ausência de `FORCE`. Não avança a fatia 2 (o alvo é migrar a borda para o Nest); mantém duas superfícies de auth.

**Riscos e custo.** Custo baixo no curto prazo; não cumpre o objetivo da fatia. Risco de produção: a prova local não é transportável; `FORCE` ausente; `BYPASSRLS` do owner; e a policy não serve no Nest. **Nível: 🟢 runtime** no Supabase local / **🔴 aberto** para produção e para o alvo Nest / **🟡 processo** como decisão de adiamento.

**Critério de aceite (se D for a escolha).**
- [ ] A borda de `categories` continua no Supabase; nenhuma chamada nova ao pool Drizzle.
- [ ] Negação cross-tenant medida no ambiente alvo (não só local).
- [ ] Role do PostgREST em produção é `authenticated` (ou não-bypass) — provado, não presumido.
- [ ] A decisão declara que a fatia 2 não migra `categories` e que Q4 continua aberta para o Nest.

## 4. Eixo de ambiente (não escolhido)

| Alternativa | Fatos | O que exige | Nível |
|---|---|---|---|
| **E1 — `docker-local` 55401/55402 (existente)** | Containers `atlas-cliente-db`/`atlas-control-plane-db` medidos; conexões `cliente` e `controlplane` superuser/`BYPASSRLS`; B2 `provisioned`, `probe 2/2`, `status PASS` em 2026-11-24 (`workflow-state.json:4281-4291`); portas só em `.env.local`/estado, sem compose no repo | Trocar/limitar a role de conexão; provisionar grants/policies; a prova local não é transportável para produção | 🟠 parcial |
| **E2 — novos Postgres** | Nenhum artefato no repo; portas, roles e credenciais **não definidas** | Provisionar do zero com role não-superuser, grants, RLS/`FORCE`, e prova no próprio ambiente | 🔴 aberto |
| **E3 — Supabase local 55322 (fonte de prova, não alvo)** | `public.categories` com `auth.uid()`, `force=false`, `postgres` `BYPASSRLS`; negação 12/0 medida | Só serve como prova de semântica da policy; não é o banco do Nest nem produção | 🟢 runtime local |

**Este documento não escolhe E1, E2 ou E3.** A escolha de ambiente é parte da Q4 e continua humana.

## 5. Tabela comparativa

| Opção | Isolamento no banco | Superuser/`BYPASSRLS` fora do caminho | Custo | Compatibilidade `accounts` | Compatibilidade `categories` | Risco principal | Nível |
|---|---|---|---|---|---|---|---|
| **A** — Drizzle direto + filtro explícito | Não (só aplicação) | **Não** (`cliente\|t\|t`) | Baixo | Alta (não muda) | Média (exige filtro em todas as leituras) | Filtro esquecido vaza; banco privilegiado | 🟡 / 🔴 |
| **B** — `SET LOCAL ROLE` por transação | Sim, por transação | Parcial (só dentro da transação) | Médio | **Baixa** hoje (42501 sem grants/RLS) | Média (tabela/policy/grants a criar) | Wrapper esquecido; conexão superuser por baixo | 🟢 auth / 🟠 domínio / 🔴 prod |
| **C** — Role de login dedicada | Sim, na conexão | **Sim** (`f\|f` após provisionar) | Médio-alto | **Baixa** hoje (42501 sem grants/RLS) | Média (tabela/policy/grants a criar) | Provisionamento incompleto; credencial; `SECURITY DEFINER` | 🔴 hoje / 🟢 após |
| **D** — Manter no Supabase (`authenticated`) | Sim, sob `authenticated` | Parcial (conexão `postgres` é `BYPASSRLS`) | Baixo | Alta (não toca) | Alta no legado; não migra | Não avança a fatia; prova local não transportável | 🟢 local / 🔴 prod |

## 6. Recomendação (rotulada; **não** é decisão)

> **Recomendação do `architect` (não decisão):** adotar **C como alvo de runtime de produção**, com **B como transição aceitável** e **A explicitamente rejeitada para qualquer afirmação de isolamento**. D serve apenas como baseline de curto prazo e não como alvo da migração.

**Justificativa.**
- **C** é a única opção em que o `BYPASSRLS` sai do caminho **no nível da conexão**: a prova `rolsuper=f, rolbypassrls=f` é do `session_user`, não de uma transação que pode ser esquecida. Isso transforma a negação cross-tenant em propriedade do banco, que é o que a Q4 precisa poder afirmar.
- **B** já está implementada e provada no auth (`cliente-app-role.ts:9-30`; `rls-denial.spec.ts`), então é o caminho de menor atrito para a fatia 2 **se** C não puder ser provisionada antes. Mas B mantém uma conexão superuser por baixo; um único caminho sem o wrapper volta ao bypass. Por isso B é transição, não alvo.
- **A** não sustenta a frase “isolamento cross-tenant”: o banco medido vê 36 linhas de 3 usuários. Ela só é aceitável se o dono do produto declarar, por escrito, “isolamento por aplicação, sem RLS no caminho” e corrigir as duas leituras legadas sem filtro.
- **D** preserva a única negação medida, mas não migra a fatia e mantém o legado; é baseline, não destino.

**Custo/benefício resumido.** C tem o maior custo de provisionamento (role/credencial/grants/policies/`FORCE`) e o maior benefício de garantia. B tem custo menor e garantia por transação. A tem custo mínimo e garantia nenhuma no banco. A escolha de ambiente (E1/E2) e a compatibilização de `accounts` são pré-requisitos de qualquer uma.

**O que fica em aberto (não decidido aqui).**
1. **E1 vs E2**: `docker-local` 55401/55402 ou novos Postgres; a role de produção e a credencial.
2. **C1 vs C2**: `ALTER ROLE cliente_app_role LOGIN` ou criar role de login membro (nome/credencial a definir).
3. **Accounts**: recebe grants + RLS + policy, ou fica em pool privilegiado separado? Hoje `cliente.accounts` não tem grant nem RLS e quebra sob B/C (`42501`).
4. **Categories**: qual schema/tabela (`cliente.categories` ou outro), qual predicado de policy (`user_id` como hoje, ou `tenant_id` como `0061_tenant_quota_correlation.sql:79-82` nas 4 tabelas vizinhas), e se `FORCE` será exigido.
5. **Policy**: a tradução de `auth.uid()` para `app.cliente_sub` precisa ser authored/assinada (não é inventada aqui).
6. **Default categories**: o trigger `handle_new_user` (`0026_default_categories.sql:29-68`) não existe no Nest; o bootstrap das 12 categorias fica fora desta decisão.
7. **Prova de produção**: nenhum artefato do repo prova a role de produção; o critério deve incluir um gate no ambiente alvo.
8. **P1 do RESEARCH**: a fatia 2 pode ser entregue com prova explicitamente local e **sem** afirmação de isolamento? Isso é decisão de produto/arquitetura, não deduzida aqui.

## 7. Limites deste artefato

- Escrito **somente** `.spec/prd/migracao-fatia-2/DECISAO-Q4.md`.
- **0** decisão; **0** escolha entre E1/E2; **0** escolha de role/porta/policy; **0** alteração de código, migration, estado, PRD, ADR ou ADR-INDEX.
- **0** comando mutante persistente. As provas de negação rodaram em `BEGIN ... ROLLBACK`; a contagem pós-rollback foi conferida (`§2.3`). Nenhum DDL/DML ficou gravado.
- **0** credencial reproduzida. `.env.local` foi lido apenas para a conexão local; a senha não aparece neste documento.
- `brainStore: []` — MCP `brain` sem ferramenta exposta nesta sessão.
- Nível de evidência declarado por afirmação. Nenhuma linha deste documento promete isolamento onde só há prova local ou disciplina de código.

## 8. Handoff (para o HITL)

- **Arquivo**: `.spec/prd/migracao-fatia-2/DECISAO-Q4.md`.
- **Opções**: A (Drizzle direto + filtro explícito), B (`SET LOCAL ROLE` por transação), C (role de login dedicada / pool não-superuser), D (baseline no Supabase `authenticated`).
- **Recomendação (não decisão)**: C como alvo; B como transição; A rejeitada para afirmação de isolamento; D baseline.
- **Exige HITL**: escolha de ambiente (E1/E2), variante de role (C1/C2), caminho de `accounts`, schema/policy de `categories`, tradução de `auth.uid()`, e aceitação ou não de entrega com prova apenas local.
- **Próximo passo possível (não executado)**: se o humano escolher uma opção, o `architect` registra a decisão no ADR da fatia com `depende-de` e interface congelada; a migration/policy/provisionamento só entram depois, em unidade própria.

## 9. Referências

### 9.1 Locais (lidas neste batch)
- `backend/migrations/001_cliente_auth.sql:7-13,15-16,47-55,82-87`
- `backend/apps/cliente/src/database/database.providers.ts:10-37`
- `backend/apps/cliente/src/database/database.tokens.ts`
- `backend/apps/cliente/src/auth/cliente-app-role.ts:9-30`
- `backend/apps/cliente/src/accounts/accounts.service.ts:19-64`
- `backend/apps/cliente/src/accounts/accounts.schema.ts:7-25`
- `backend/apps/cliente/src/config/env.schema.ts:4-23`
- `backend/apps/cliente/test/rls-denial.spec.ts:7-14,22-35,82-127`
- `backend/apps/cliente/test/support/accounts-schema.ts:7-28`
- `backend/apps/cliente/test/support/b2-gate.ts:40-63`
- `supabase/migrations/0001_fundacao.sql:56-63,186-193,219-221`
- `supabase/migrations/0026_default_categories.sql:29-68`
- `supabase/migrations/0061_tenant_quota_correlation.sql:79-82`
- `supabase/tests/default-categories.spec.sql:87-116`
- `supabase/config.toml:11-13`; `supabase/tests/rf03-category-guard.spec.sql:1-13`
- `frontend/src/modules/accounts/hooks/useCategoryNames.ts:15`
- `frontend/src/modules/accounts/hooks/useOfxLookups.ts:25-28`
- `frontend/src/modules/categories/service/categories.service.ts:12,30-145`
- `workflow-state.json:1238,3008-3014,4281-4291,4336`
- `.spec/archive/20261203-prd-migracao-supabase-nestjs/PRD.md:101-102`
- `.spec/archive/20261203-prd-migracao-supabase-nestjs/RESEARCH.md:150`
- `.spec/prd/migracao-fatia-2/RESEARCH.md` (§4-§5, insumo Q4)
- `.env.local:1-2` (URL local; credenciais não reproduzidas)

### 9.2 Externa
| URL | Data | Afirmação usada |
|---|---|---|
| `https://www.postgresql.org/docs/current/ddl-rowsecurity.html` | 2026-12-03 | Superusers/`BYPASSRLS` sempre bypassam RLS; o dono da tabela bypassa salvo `FORCE ROW LEVEL SECURITY`; habilitar RLS/criar policy é privilégio do dono |
