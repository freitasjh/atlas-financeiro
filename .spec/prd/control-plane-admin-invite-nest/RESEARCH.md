# RESEARCH — `control-plane-admin-invite-nest` (parecer técnico anexo do engineer)

> **prd-id**: `control-plane-admin-invite-nest` · **Jira**: `AF-12` · **Data**: 2026-12-15 · **Dono do artefato**: engineer
> **Entrada**: `PRD.md` §16 aprovado em 2026-12-15 (`PRD.md:313-319`), D-01/D-08 decididas (`PRD.md:263,270`), D-02..D-05 abertas para parecer (`PRD.md:264-267`), D-06 golden/smoke (`PRD.md:268`).
> **Natureza**: parecer técnico anexo, insumo para ADR. **Não decide, não aprova, não assina PRD/ADR/SPEC/TASKS.** Nenhum código, migration, config, estado, branch, commit, PR ou Jira foi escrito por este artefato. Idioma pt_BR.

---

## 0. Parecer técnico anexo — síntese

| Campo | Parecer |
|---|---|
| **Status** | Emitido em 2026-12-15; md-only; 4 pareceres (D-02..D-05) com recomendação técnica **não decisória**; D-06 (golden) **BLOQUEADO** sem baseline (§6). |
| **Viabilidade** | Viável com condições. O molde já existe nas fatias 1–4: módulo com `domain` puro/`application`/`adapters`/`public` (`admin-writes.module.ts:12-27`), reserva B com SQL parametrizado sob `SET LOCAL ROLE control_plane_app_role` em transação e trilha com `p_actor=Principal.sub` (`admin-writes.repository.ts:15-23,52-75`), guards `super_admin`+MFA por sessão (`admin-writes.controller.ts:105-142`; `auth.guard.ts:44-50`), e o cancelamento da fatia 3 **já replica** o corpo vigente de `0081` (lock por alvo, recusa de vinculado, derivação de pendência) em `admin-writes.repository.ts:274-318`. **Condicionada** a: (a) um provider de Auth no backend que exponha convite por e-mail e exclusão equivalentes a `inviteUserByEmail`/`auth.admin.deleteUser` (`index.ts:179,193`) com `service_role` confinado — hoje **nenhum** cliente Auth existe no control-plane (§3.6); (b) resolução de e-mail sem claims forjadas (§4.3); (c) prova em PG/Auth real local do efeito partido convite↔registro e cancel↔delete (§5). |
| **Riscos** | Órfão no Auth sem trilha quando o registro falha após convite novo (compensação best-effort no legado, `core.ts:219-236`); cancel gravado e delete falho deixam retry **quebrado** sob paridade literal (`core.ts:252-260`); dois cancels com semânticas opostas sobre o mesmo fato — botão da fatia 3 devolve `false` em 200 (`admin-writes.controller.ts:135-142`) e a borda trata `false` como 500 (`core.ts:260`); corrida de cota declarada no legado (`0078:57-60`); claims `auth.uid()`/`is_admin()` inexistentes no token novo (§3.4); topologia/E2 com `service_role` e leitura de `auth.users` (§3.6, §7). |
| **Premissas** | 10 premissas do PRD (`PRD.md:94-105`, PRE-01..PRE-10) + 5 novas deste parecer (P-I1..P-I5, §8). Nenhuma promovida a fato. |
| **Fonte** | Código local com `arquivo:linha` (§2.1), 3 notas do brain lidas integralmente (§2.2), saída real do `runPrdChecks` (§10). Nenhuma fonte externa nova é recomendada — o stack (Nest, Zod, `pg`, throttle em memória) já está instalado no destino; o cliente Auth de convite é **premissa/spike** (§9), não recomendação com fonte. Onde não há fonte, rotulo **inferência**. |
| **Ponto de HITL** | Humano decide D-02..D-05 **antes do ADR** (incl. subdecisões nomeadas em §11); D-06 permanece bloqueado até baseline existir. Engineer não inventa DSN, URL, provedor, grant de produção, número de paridade nem resultado de teste. |

**Recomendações técnicas em uma linha** (não são decisões):

| Decisão | Recomendação técnica | Alternativa principal |
|---|---|---|
| D-02 | Só backend + contrato v1 nesta fatia, **sem UI de convidar**; o convite criado aparece na seção de pendentes existente (`internal-tenants-page.tsx:349-432`) e o smoke é de API + leitura na tela | Construir a UI de convidar já nesta fatia (§4.1/B) |
| D-03 | Endpoint **próprio** de exclusão (cancel + delete no Auth, RPC-primeiro), e o botão atual de cancelar passa a chamá-lo; `POST /admin/writes/invite-cancellations` da fatia 3 fica só-trilha e **sem segundo produtor sobre o mesmo fato** (aposentadoria do uso pelo botão é decisão HITL explícita) | Estender `invite-cancellations` para também deletar no Auth (§4.2/B) |
| D-04 | Reserva B no adapter: replicar resolve/quota/record/cancel em SQL parametrizado com `p_actor=Principal.sub` e advisory locks; Auth (invite/delete) atrás de port de domínio chamado só pelo adapter com `service_role` confinado; mapa de erros nomeado §4.3 | Chamar as RPCs `public` restantes: resolve via REST `service_role` (precedente do cliente) + resto inviável sem JWT do operador (§4.3/B) |
| D-05 | `AuthGuard`+`RolesGuard('super_admin')` por rota, sem `@AllowMfaPending`; throttle 10/min/IP em memória pré-autorização só no POST de convite, reutilizando o padrão `LoginThrottle`; cota 20/h durável na trilha, serializada por lock por ator; atalho legado `service_role`→`aal2` **não** é portado | Throttle durável em PG ou só a cota de 20/h (§4.4/B,C) |

---

## 1. Limites deste parecer

- Escopo de escrita cumprido: **somente este arquivo**. PRD, ADR-INDEX, ADR, SPEC, TASKS, código, config, migrations, estado e Jira intactos.
- Não reivindico execução de suíte, smoke, typecheck, build, E2 nem consulta a banco. O único comando executado foi o check estrutural em §10 — reportado cru.
- Spikes em §9 estão **propostos e timeboxed, não executados**. Nenhum resultado de spike é afirmado (C3).
- Onde não há fonte, rotulo **inferência**. Em especial: disponibilidade/equivalência do Auth Admin no staging, grants sobre `auth.users` para o papel da app e o disparo de `profiles` após convite são **premissas não validadas** (P-I1..P-I3).
- Nenhum segredo, DSN, URL de banco ou credencial é reproduzido neste documento.
- Divergências de leitura entre PICCO/PRD e o checkout estão em §2.3; nenhuma foi "corrigida" aqui por inferência.

---

## 2. Fontes

### 2.1 Código local (lido nesta sessão, 2026-12-15)

| Tema | Fonte com linha |
|---|---|
| PRD integral (§1..§16) | `.spec/prd/control-plane-admin-invite-nest/PRD.md:1-319` |
| Precedente fatia 3 (reserva B, pareceres D-02..D-05, locks, mapa de erros) | `.spec/prd/control-plane-admin-writes-nest/RESEARCH.md:9-27,152-161,165-288` |
| Contrato declarado da borda (POST/DELETE, erros, cota, log) | `supabase/functions/admin-invite-user/index.ts:6-18` |
| Pipeline puro POST (`handleInvite`, passos 4–10 + compensação) | `supabase/functions/admin-invite-user/core.ts:167-241` |
| Pipeline puro DELETE (`handleDelete`, RPC-primeiro fail-closed) | `core.ts:243-271` |
| Gate legado (operador ativo + `aal2`, timeout 5 s, atalho `service_role`) | `core.ts:44-50,92-113`; invocado em `index.ts:135-156,263-266` |
| Clientes e privilégios (`service_role` vs JWT do chamador) | `index.ts:158-197` |
| Throttle pré-auth 10/min/IP (memória, só POST) | `index.ts:81-101,253-262` |
| CORS fail-closed + env fail-closed | `index.ts:55-66,119-133,231-252` |
| Suíte offline da borda (gate, convite, cota, compensação, delete) | `supabase/functions/admin-invite-user/index_test.ts:45-160,208-353` (`Deno.test` nomeados por caso) |
| Ledger vigente: consumo, cota, registro idempotente, lista derivada | `supabase/migrations/0078_tenant_onboarding_invite_ledger.sql:98-225,285-370` |
| Resolução service_role-only (soft-delete fora, banido dentro) | `supabase/migrations/0080_tenant_onboarding_edge_support.sql:75-100` |
| Cancel vigente com guarda de vínculo (substitui `0078:229-283`) | `supabase/migrations/0081_tenant_onboarding_cancel_membership_guard.sql:44-110` |
| Provisionamento do convidado (fora desta fatia; só contexto da trilha) | `supabase/migrations/0077_tenant_onboarding_provisioning.sql:11-40` |
| Sem consumidor de frontend: comentário do botão oculto | `frontend/src/internal/pages/internal-tenants-page.tsx:6-7` (busca `admin-invite-user` em `frontend/src` só acha esse comentário) |
| Seção de pendentes + cota já fiadas no control-plane | `internal-tenants-page.tsx:89-94,349-432` |
| Botão de cancelar atual (fatia 3, só trilha; ignora o booleano) | `internal-tenants-page.tsx:106-121,434-445` |
| Módulo `admin-writes` (molde: controller/facade/usecases/port/repository) | `backend/apps/control-plane/src/admin-writes/admin-writes.module.ts:12-27`; `public/admin-writes.facade.ts:11-29`; `domain/ports.ts:13-26` |
| Cancel já replicado sob reserva B (lock, vinculado→409, derivação) | `admin-writes/adapters/pg/admin-writes.repository.ts:274-318`; trilha com `p_actor` em `:56-75` |
| Erros nomeados das escritas (molde do mapa v1) | `admin-writes/domain/errors.ts:5-40` |
| Guards por rota + filtro 401/403 nomeado | `admin-writes/adapters/http/admin-writes.controller.ts:66-94,105-142`; `auth/auth.guard.ts:44-52`; `auth/roles.guard.ts:15-29`; `auth/session-store.ts:17-20,44-66` |
| Papel da app: transação + `SET LOCAL ROLE` | `database/control-plane-app-role.ts:10-31` |
| Grants versionados hoje (sem `auth.users`) | `backend/migrations/014_control_plane_admin_writes.sql:30-80` (grants/policies `public.*`/`private.plan_quota_overrides`; `auth.users` ausente) |
| Precedente de grant `SELECT auth.users` só em fixture de teste | `backend/apps/control-plane/test/admin-reads-db.spec.ts:70` |
| Contrato v1: pendentes/cota existentes; cancel da fatia 3; nenhum schema invite/delete novo | `backend/libs/shared-contracts/src/v1/index.ts:1013-1016,1125-1153,1176-1227` |
| Throttle em memória reutilizável (padrão, limites próprios do login) | `operator-auth/adapters/runtime.adapters.ts:40-77`; filtro 429+`Retry-After` em `adapters/http/operator-auth.controller.ts:59-64` |
| Precedente fora do control-plane: resolver via REST `service_role` no backend do **cliente** | `backend/apps/cliente/src/auth/invite-resolver.port.ts:6-51` (port + adapter `fetch`, timeout 5 s, config ausente ⇒ `null`) |
| Registro do módulo no app | `backend/apps/control-plane/src/app.module.ts:1-27` (importa `AdminReadsModule`/`AdminWritesModule`; nenhum módulo de convite) |

### 2.2 Brain (busca + leitura integral, 2026-12-15)

Busca literal do PICCO (`top_k=10`) + variações do domínio; leitura integral dos 3 hits que sustentam decisões:

| Decisão/tema | Fonte |
|---|---|
| Ciclo fatia 5: escopo, sem consumidor, cancel da fatia 3 só-trilha, fora produção/supabase/ | `regras/projetos/atlas-financeiro/control-plane-admin-invite-ciclo` |
| Guarda de membership do cancel (0081), delete só com `canceled===true`, resolução soft-delete (0080) | `regras/projetos/atlas-financeiro/security/tenant-onboarding-delete-member-guard` |
| Fluxo 2 fases ADR-006 (convite → `create_tenant_for_invited_user`), pendente derivado, cota 20/h + 10/min | `arquitetura/projetos/atlas-financeiro/control-plane-billing/adr-006-tenant-onboarding` |

Tabela decisão → fonte: D-02 ← `internal-tenants-page.tsx:6-7` + ciclo fatia 5; D-03 ← `core.ts:243-271` + `0081:44-110` + cancel replicado `admin-writes.repository.ts:274-318`; D-04 ← `0078:98-225` + `0080:75-100` + precedente cliente `invite-resolver.port.ts:26-51`; D-05 ← `core.ts:92-113` + `auth.guard.ts:44-52`/`session-store.ts:44-66`.

### 2.3 Divergências e observações de leitura (não silenciosas)

1. **PRD cabeçalho §16 vs §16**: o cabeçalho diz "§16: pending" (`PRD.md:5`) e "aprovação não lavrada" (`PRD.md:10-12`), mas `PRD.md:313-319` registra veredito aprovado em 2026-12-15. Vale o §16 (mesma divergência já registrada na fatia 3, `control-plane-admin-writes-nest/RESEARCH.md:77`). Não corrigi — fora do escopo de escrita.
2. **"Botão oculto" não existe como elemento**: o comentário declara o botão oculto (`internal-tenants-page.tsx:6-7`), mas a página não renderiza botão de convitar em nenhum trecho — a UI nunca foi fiada, nem com `hidden`. D-02 é construir do zero ou não construir; não há "desocultar".
3. **Mesma RPC `admin_cancel_invite`, duas semânticas de `false`**: no caminho fatia 3, `false` (sem pendência) é **200 sucesso** e a tela nem inspeciona o booleano (`internal-tenants-page.tsx:111-112`); na borda, `false` é **500 `invite-failed` sem delete** (`core.ts:254-260`). Qualquer forma de D-03 herda essa bifurcação — é o núcleo da decisão, não detalhe.
4. **DELETE "idempotente" do ADR-006 não é mais o comportamento vigente**: pós-`0081`, sem convite pendente o DELETE dá 500 (`core.ts:260`), e só o `deleteUser` de usuário ausente é idempotente-200 (`core.ts:262-270`). Pior: cancelando com sucesso e falhando o delete, o **retry** encontra `false` (cancel já posterior ao pedido, `0081:85-94`) e vira 500 de novo — a exclusão parcial é irrecuperável pela borda. Paridade literal preserva o buraco; "consertar" exige decisão HITL em D-03/D-04 (§4.2, §4.3).
5. **Cota tem dois produtores de 429 com rótulos que a borda achata**: o pré-check da borda devolve 429 `invite-rate-limited` (`core.ts:181-194`), mas o `invite-rate-limited` levantado **dentro** de `admin_record_invite` (`0078:214-217`) é achatado para 500 `invite-failed` pela borda (`core.ts:216-237`). No v1, manter os dois observáveis é decisão de mapa (D-04), não paridade automática.
6. **Resolução fora do PRD já tem precedente local**: o PRD não cita, mas o app **cliente** já resolve e-mail via RPC `service_role` em backend próprio (`invite-resolver.port.ts:26-51`), com fail-**open silencioso** (`null` em erro → trataria existente como novo). A borda é fail-closed (erro de resolução ⇒ 500, `core.ts:171-179`). O precedente prova o canal REST, não a semântica de erro — ver D-04/B.
7. **Gate da borda não checa papel `super_admin`**: `isCallerOperator` exige JWT válido + `internal_operators.active` + `aal2` (`core.ts:92-113`); quem barra papel é o `is_admin()` **dentro** das RPCs (`0078:141-143,165-167`; `0081:54-56`). No Nest, o guard por rota (`RolesGuard('super_admin')`) concentra as duas camadas — equivalência de efeito, não de lugar (§4.4).

---

## 3. Inventário da Edge `admin-invite-user` (rota a rota)

### 3.0 Mapa de privilégios: dois clientes, dois papéis

| Cliente | Criação | Usado para | Fonte |
|---|---|---|---|
| `service_role` | `createClient(url, SERVICE_ROLE_KEY)` | `auth.admin.inviteUserByEmail`, `auth.admin.deleteUser`, RPC `admin_resolve_invited_user`, gate (`auth.getUser` + `internal_operators`) | `index.ts:138-155,160-166,168-172,178-182,192-195` |
| JWT do chamador (anon + `Bearer`) | `createClient(url, ANON_KEY, {Authorization})` | `admin_invite_quota`, `admin_record_invite`, `admin_cancel_invite` — todos decidem por `auth.uid()`/`is_admin()` | `index.ts:162-166,173-191` |

Consequência estrutural: **nenhuma** das três RPCs do chamador funciona com o token do operador do control-plane (claims Supabase inexistentes), e a resolução é `service_role`-only por ACL (`0080:97-100`). A migração não é "trocar o cliente", é trocar o mecanismo de ator (§4.3).

### 3.1 POST `{email}` → resolve, convida, registra

Ordem de borda (`index.ts:231-272`) e pipeline puro (`core.ts:167-241`):

| Passo | Onde | Efeito/escrita | Falha → resposta |
|---|---|---|---|
| 0. CORS fail-closed: `Origin` fora de `APP_URL`/`APP_URL_ALIASES` ⇒ 403; sem `Origin` segue ao gate | `index.ts:60-79,233-245` | 0 escrita | 403 `invite-failed` |
| 1. Env fail-closed: faltar `SUPABASE_URL`/`SERVICE_ROLE_KEY`/`ANON_KEY` ⇒ 500, nunca convite parcial | `index.ts:119-133,246-252` | 0 escrita | 500 `invite-failed` |
| 2. Throttle pré-auth: 10 POSTs/min/IP em memória (`x-forwarded-for[0]` → `x-real-ip` → `unknown`) | `index.ts:81-101,253-262` | 0 escrita; conta hits (inclusive não autorizados) | 429 `invite-rate-limited` + `Retry-After` calculado da janela de 60 s |
| 3. Gate operador ativo + `aal2` (timeout 5 s; §3.3) | `core.ts:92-113`; `index.ts:263-266` | 0 escrita | 401 `invite-failed` |
| 4. Valida e-mail: string ≤254, regex `^[^\s@]+@[^\s@]+\.[^\s@]+$` | `core.ts:136,146-169` | 0 escrita | 400 `invite-failed` |
| 5. Resolve server-side: `admin_resolve_invited_user(email)` (`service_role`) | `index.ts:168-172`; `0080:84-89` | Leitura pura, 0 trilha | erro ⇒ 500 |
| 6. Cota do operador: `admin_invite_quota()` (≤0 ⇒ 429 com `Retry-After: 60` — piso conservador, `core.ts:142-144`) | `index.ts:173-177`; `0078:130-149` | Leitura pura | erro/`null` ⇒ 500; esgotada ⇒ 429 |
| 7. Se não resolveu: `inviteUserByEmail(email)` (`service_role`); se resolveu, reaproveita o id (`state: 'existing'`) | `index.ts:178-182`; `core.ts:196-212` | **Escrita no Auth**: cria `auth.users` (+ trigger `handle_new_user` ⇒ `profiles`, conforme ADR-006 no brain) | erro do provedor ⇒ 502 `invite-failed` (único 502 do pipeline) |
| 8. Registra: `admin_record_invite(user_id)` (JWT do chamador) | `index.ts:183-186`; `0078:156-225` | **Escrita de trilha** em `admin_audit` (ou no-op idempotente, §3.4) | erro ⇒ passo 9 |
| 9. Compensação: registro falhou **e** usuário foi criado neste pedido ⇒ `deleteUser(user_id)` best-effort (nunca apaga pré-existente); falha da compensação é engolida | `core.ts:214-237` | **Delete no Auth** do órfão recém-criado | 500 `invite-failed` |
| 10. Sucesso | `core.ts:239-241` | — | **200 `{user_id, state: 'invited'|'existing'}`** |

Log em todos os caminhos: só `{request_id, route, ok}` (`index.ts:115-117`), sem e-mail/token. Erro é sempre o rótulo `invite-failed` (`index.ts:52-53`; `core.ts:139-140`), exceto 429 `invite-rate-limited` (passos 2 e 6).

### 3.2 DELETE `{user_id}` → cancela, só então exclui

| Passo | Onde | Efeito/escrita | Falha → resposta |
|---|---|---|---|
| 0–3. CORS, env, gate (throttle **não** se aplica: só POST, `index.ts:253-262`) | `index.ts:231-266` | 0 escrita | 403/500/401 `invite-failed` |
| 4. Valida UUID do `user_id` | `core.ts:137,150-152,244` | 0 escrita | 400 |
| 5. `admin_cancel_invite(user_id)` (JWT do chamador) — **primeiro**, sempre | `index.ts:187-191`; `0081:44-101` | **Escrita de trilha** `tenant_onboard_invite_cancelled` ⇒ `true`; vinculado ⇒ exceção `invite-not-pending` (0 escrita); sem pendência ⇒ `false` (0 escrita) | erro/exceção ⇒ 500, **0 delete** |
| 6. `canceled !== true` ⇒ para aqui (fail-closed) | `core.ts:252-260` | 0 delete no Auth | 500 `invite-failed` |
| 7. `auth.admin.deleteUser(user_id)` (`service_role`) | `index.ts:192-195`; `core.ts:262-268` | **Escrita no Auth**: remove o usuário (cascade `profiles`→`tenant_members` é justamente o perigo que o passo 5+6 bloqueiam para alvo vinculado) | erro não-"não-encontrado" ⇒ 500 (**cancel já gravado, sem rollback**); não-encontrado ⇒ segue 200 (`core.ts:154-161,265`) |
| 8. Sucesso | `core.ts:270` | — | **200 `{ok: true}`** |

### 3.3 Gate legado, throttle e cota (três mecanismos distintos)

| Mecanismo | Vigente | Natureza |
|---|---|---|
| Gate de autorização | JWT válido (`auth.getUser`) + `internal_operators.active=true` + `aal2` derivado do payload decodificado **sem verificar assinatura além do `getUser`**; `role==='service_role'` no payload ⇒ `aal2` (`core.ts:44-50`). Timeout 5 s em cada chamada; qualquer erro ⇒ nega (`core.ts:92-113`; deps reais `index.ts:135-156`) | Autenticação+autorização da borda; fail-closed |
| Throttle 10/min/IP | Mapa em memória por isolate, janela deslizante de 60 s, chave `IP:POST:/admin-invite-user`, **pré-auth** (conta antes do gate), só POST | Volátil por instância; IP de `x-forwarded-for[0]`/`x-real-ip`/`unknown` (`index.ts:81-101`) |
| Cota 20/h/operador | `private.invite_consumption(actor)` = `count(actor, action='other', reason='tenant_onboard_invite_requested', at > now()-1h)`; cancelar **não** devolve (`0078:107-120,145-147`). Leitura `admin_invite_quota` e escrita `admin_record_invite` compartilham a definição | Durável na trilha; advisory com corrida declarada de 21 (`0078:57-60`) |

### 3.4 SQL vigente consumido pela borda

| Função | Corpo vigente | Papéis/ACL | Observável que a migração deve preservar |
|---|---|---|---|
| `admin_resolve_invited_user(p_email)` | `lower(email)=lower(btrim)` + `deleted_at IS NULL`, `ORDER BY created_at,id LIMIT 1`; `NULL`/vazio ⇒ `NULL` sem exceção | `service_role`-only (`0080:97-100`) | Só UUID sai; soft-deleted **não** resolve (convida como novo); `banned_until` **não** filtra (resolve como existente) — `0080:18-29,84-89` |
| `admin_invite_quota()` | `GREATEST(20 - invite_consumption(auth.uid()), 0)`; gate `is_admin()` senão `not-admin` | `authenticated` (`0078:356-358`) | Leitura pura; limite 20/h por ator |
| `admin_record_invite(p_target)` | Ordem: gate → alvo existe em `profiles` senão `invite-target-invalid` → tenant VIVO do alvo ⇒ **no-op sem escrita** → retry (ator,alvo)<60 min sem cancel posterior ⇒ **no-op mesmo com cota esgotada** → cota ≥20 ⇒ `invite-rate-limited` 0 escrita → INSERT `admin_audit(actor=auth.uid(), target, tenant=NULL, action='other', reason='tenant_onboard_invite_requested')` | `authenticated` (`0078:360-362`) | Trilha constante sem PII (`0078:219-220`); idempotência 60 min condicionada ao estado; cancelar e reconvidar grava de novo (`0078:189-212`) |
| `admin_cancel_invite(p_target)` (0081 substitui 0078) | Gate → alvo vinculado (owner **ou** qualquer `tenant_members`) ⇒ `invite-not-pending` 0 escrita → sem pedido ou já-cancelado ⇒ `false` → INSERT `tenant_onboard_invite_cancelled` ⇒ `true` | `authenticated` (`0081:108-110`) | Cancelar nunca apaga tenant nem desvincula membro; não devolve cota |
| `admin_list_pending_invites` (leitura, já no control-plane) | Deriva pendente: último `requested` por alvo + `profiles` presente + sem tenant VIVO + sem cancel posterior; clamp 1..100; 4 colunas sem PII | `authenticated` (`0078:368-370`) | É a lista que o convite novo deve alimentar sem tela nova (D-02) |
| `create_tenant_for_invited_user` (0077) | Provisionamento no aceite — **fora** desta fatia (§7 do PRD) | — | Só-contexto: o convite pendente deriva da ausência de tenant vivo, não de estado próprio |

Consunto é idempotente 60 min / cota é advisory: duas chamadas simultâneas do mesmo operador podem gravar 21 convites na janela (`0078:57-60,62-66`) — paridade literal herdaria a corrida; fechá-la é divergência a declarar (§4.3).

### 3.5 Consumidor (frontend)

| Peça | Estado hoje | Fonte |
|---|---|---|
| Botão/ação de convidar | **Inexistente** (comentário declara oculto; nenhum elemento) | `internal-tenants-page.tsx:6-7` |
| Seção de convites pendentes | Existe, recolhível, lê lista + cota do control-plane, mostra id mascarado/data/idade/estado (sem e-mail) | `internal-tenants-page.tsx:58,89-94,349-432` |
| Botão "cancelar" da lista | Existe com diálogo de confirmação; chama a escrita fatia 3 `admin_cancel_invite` (**só trilha**), recarrega lista+cota, feedback `inviteCanceled`; **ignora** o booleano retornado | `internal-tenants-page.tsx:106-121,400-422,434-445` |
| Consumidor programático da borda | Nenhum em `frontend/src` além do comentário; `admin_invite_quota`/`admin_list_pending_invites` já são leituras do control-plane | grep em `frontend/src` (2026-12-15); `internal-client.ts:82`; `internal-reads.http.ts:195` |

### 3.6 Lacunas do control-plane hoje

| Lacuna | Evidência |
|---|---|
| Nenhum módulo/rota de convite ou exclusão de usuário | `app.module.ts:1-27` importa só auth/operator-auth/admin-reads/admin-writes/health/contracts; grep por `inviteUserByEmail`/`deleteUser`/`service_role` em `backend/apps/control-plane/src` = 0 |
| Nenhum port/adapter de Auth Admin (invite/delete) | O único resolver existente é do app **cliente**, via REST RPC (`invite-resolver.port.ts:26-51`) — resolve, não convida nem exclui |
| Nenhum schema v1 de convite/exclusão | `shared-contracts/src/v1/index.ts:1208-1227` tem só o cancelamento de trilha da fatia 3 (`targetUserId` → boolean) |
| Cancel-without-delete já existe (instrumento de D-03) | `admin-writes.repository.ts:274-318` replica `0081` com lock `admin-writes:cancel:<target>`; exposto em `POST /admin/writes/invite-cancellations` (`controller.ts:135-142`) |
| Grants: papel da app **sem** `auth.users` versionado | `014_control_plane_admin_writes.sql:30-80` concede `public.*`/`private.*` das 4 escritas da fatia 3; `SELECT auth.users` só na fixture do IT de leituras (`admin-reads-db.spec.ts:70`) — topologia/E2 abertos (§7) |
| Throttle genérico existe, throttle de convite não | `LoginThrottle` (5/min/IP + 2 concorrentes, em memória) em `runtime.adapters.ts:45-77` é padrão reutilizável, mas é do login, com limites e chave próprios |
| Sem conceito de "usuário do Auth" no domínio | `domain/ports.ts` do `admin-writes` só expõe as 4 escritas SQL (`ports.ts:13-26`); `auth.users`/`profiles` como alvo de escrita não aparecem |

### 3.7 Testes legados da borda (referência de paridade, não executados aqui)

`index_test.ts` cobre, com deps injetadas: gate (aal1/sem JWT/inativo/erro/timeout negam — `:45-160`), convite novo 200 `invited` + record 1× (`:208`), existente 200 `existing` sem 2º invite (`:221`), cota 429+`Retry-After` (`:238`), record falho após criar ⇒ compensa + 500 (`:256`), record falho p/ existente ⇒ **sem** delete (`:273`), 2º DELETE 200 idempotente (`:290`), delete com tenant/membro ⇒ 500 sem delete (`:312,325`), cancel não-autorizado ⇒ 500 sem delete (`:343`) e CORS por aliases (`:368-418`). Essa matriz é o roteiro mínimo da prova do Nest (§5) — com a ressalva §2.3.4 (o cenário "2º DELETE" pressupõe pendência revivida, não o retry pós-cancel-parcial).

---

## 4. Pareceres D-02..D-05

Critérios por alternativa (C2/C4): custo, acoplamento, testabilidade, segurança, aderência ao stack e reversibilidade. **Recomendação técnica ≠ decisão** — quem decide é o HITL (§11).

### 4.1 D-02 — Consumidor: UI de convidar vs só backend + contrato

|  | **A — Só backend + contrato (recomendada)** | **B — UI de convidar nesta fatia** |
|---|---|---|
| Forma | 2 endpoints v1 + contrato `strictObject`; convite verificável pela seção de pendentes existente; smoke de API (chamada autenticada) + leitura da tela | A + formulário de e-mail na seção de convites, fiado ao client HTTP v1, com estados (erro 429/400, pendente, sucesso) e i18n |
| Custo | **Baixo**: zero superfície nova; reaproveita `useInternalRead`/client existentes | **Médio**: tela + testes de componente + tratamento de 429/erro sem eco + 375/1280 |
| Acoplamento | Nenhum novo; contrato v1 é a única fronteira | Tela acoplada ao endpoint novo; qualquer redesenho do endpoint toca a página |
| Testabilidade | IT com PG/Auth real + teste de contrato; smoke de API repetível | Idem + teste de tela (matriz de estados) e revisão de UX/a11y |
| Segurança | Superfície mínima: nenhum e-mail digitado/exibido em tela nova; lista já mascara (`internal-tenants-page.tsx:400-410`) | Mesmo contrato; risco adicional é eco de e-mail em erro de campo se o desenho for descuidado — controlável, mas é superfície a auditar |
| Aderência | Total: precedente `register` da fatia 3 foi entregue **sem consumidor em página** e provado por contrato/banco (`control-plane-admin-writes-nest/RESEARCH.md:103-114`) | Também aderente (a seção já existe), mas antecipa produto sem dono nomeado hoje |
| Reversibilidade | **Fácil**: endpoint aditivo; UI entra depois como fatia própria sem retrabalho de contrato | Média: UI entregue vira compromisso; removê-la é regressão visível |

**Recomendação técnica: A.** O achado do probe é que não há consumidor nem botão (§3.5, §2.3.2) — construir a UI agora é escopo de produto sem pedido observado, e a seção de pendentes já dá o efeito visível para o smoke (convidar via API ⇒ aparece em pendentes). B não é inviável; é **desnecessária nesta fatia** e facilmente aditiva depois. Se o HITL escolher B, o desenho mínimo é formulário dentro da seção existente (`internal-tenants-page.tsx:363-372`), rótulo associado, erro anunciado via `aria-live` já usado em `:133-137`, e nenhuma string literal nova — mas isso é decisão de produto, não deste parecer. Risco residual de A: endpoint "órfão" — mitigado por ser declarado (PRD RF-05) e provado por IT+smoke de API, nunca silencioso.

### 4.2 D-03 — DELETE: endpoint próprio (cancel+delete) vs estender o cancel da fatia 3

O fato: o botão atual chama `POST /admin/writes/invite-cancellations`, que **só grava trilha** (`admin-writes.repository.ts:307-316`) e devolve boolean ignorado pela tela (`internal-tenants-page.tsx:111-112`). A borda DELETE cancela **e** exclui no Auth, só se `canceled===true` (`core.ts:252-270`). São dois efeitos para o mesmo verbo "cancelar convite".

|  | **A — Endpoint próprio de exclusão (recomendada)** | **B — Estender `invite-cancellations` p/ deletar também** | **C — Manter os dois como estão (endpoint novo sem tocar o botão)** |
|---|---|---|---|
| Forma | Rota v1 nova sob `admin/writes` (nome exato é do ADR); internamente: TX cancel (reutiliza a lógica/lock de `admin-writes.repository.ts:274-318`, **mesma chave de lock por alvo**) → commit → `deleteUser` no Auth → 200. Botão atual passa a chamar esta rota; a rota só-trilha da fatia 3 **sai do caminho do botão** (mantê-la viva com outro consumidor é decisão separada) | `cancelInvite` ganha pós-passo: `true` ⇒ delete no Auth; `false` ⇒ nada. Botão não muda; `data: boolean` continua | Endpoint novo cancel+delete convive com o botão só-trilha intocado |
| Custo | Médio: 1 rota + fiação do botão + reconciliação de uma rota só-trilha sem produtor no botão | Baixo: 0 rota nova, 0 fiação | Baixo no código, **alto** em ambiguidade operacional |
| Acoplamento | Desacopla "cancelar trilha" de "excluir usuário": cada verbo, um efeito | Acopla delete (Auth, não-transacional) a uma operação que a fatia 3 definiu como pura em PG e contratualmente `boolean` (`index.ts:1219`) | Dois verbos, um nome de tela: o operador não sabe qual efeito o botão produz |
| Testabilidade | Cenários separados: cancel puro (já coberto pela fatia 3) e cancel+delete (PG+Auth) | Cenários misturados: testar cancel exige Auth; retry vira caso novo (abaixo) | Cada um testável, mas o **efeito do botão** (o que o operador vê) fica sem dono |
| Segurança | Fail-closed preservado: delete só após cancel `true` na **mesma** operação; alvo vinculado ⇒ recusa nomeada 0 escrita/0 delete (paridade `0081:61-70`) | Idem no caminho feliz/médio | O botão só-trilha **não** exclui: convite cancelado segue existindo no Auth — operador pode crer que excluiu |
| Reversibilidade | Fácil: rota aditiva; voltar o botão ao só-trilha é 1 troca de chamada | **Difícil**: contrato da fatia 3 passa a ter efeito colateral oculto; desfazer muda semântica de rota já fiada | Fácil tecnicamente, difícil operacionalmente (dois cancels conflitantes, §7 R-I2) |
| Retry pós-falha parcial | **Herdado do legado se paridade literal**: cancel ok + delete falho ⇒ retry encontra `false` ⇒ 500 (§2.3.4). Alternativa nomeada p/ HITL: endpoint próprio consulta a pendência derivada e, havendo cancel posterior mas usuário ainda presente no Auth e **sem vínculo**, prossegue ao delete idempotente — mais forte que o legado, exige prova própria | Pior: 2ª chamada ⇒ `false` ⇒ nada deleta; usuário órfão permanente até ato manual fora do sistema | Idem em B; e o botão só-trilha nem tenta |

**Recomendação técnica: A**, com duas subdecisões explícitas para o HITL (§11): (i) destino da rota só-trilha da fatia 3 — aposentar do botão é a recomendação; mantê-la sem consumidor no caminho é aceitável se declarada, nunca dois produtores sobre o mesmo fato; (ii) semântica do retry pós-cancel-parcial — paridade literal (500, igual `core.ts:260`) ou continuação idempotente ao delete. Risco estrutural de A: o cancel é PG-transacional e o delete não — entre commit e delete há janela sem rollback possível; a borda legado tem exatamente essa janela (`core.ts:260-268`), e qualquer desenho que simule atomicidade entre os dois é ficção. O que se pode garantir: ordem (cancel antes), gate (só com `true`), e idempotência do delete de usuário ausente (`core.ts:262-265`).

**Efeito no botão atual**: sob A, o botão passa a **excluir do usuário no Auth** além de cancelar — mudança de efeito sobre a mesma confirmação (`internal-tenants-page.tsx:434-445`). O texto de consequência do diálogo precisa ser revisto **pelo HITL** (hoje descreve cancelar, não excluir conta); este parecer nomeia a divergência, não redige UX. Sob B, o mesmo efeito entra pela mesma porta sem revisão — razão adicional contra B.

### 4.3 D-04 — Resolução/registro: RPCs `public` via adapter com `p_actor` vs replicar escritas

Restrição dura: `admin_invite_quota`/`admin_record_invite`/`admin_cancel_invite` decidem por `auth.uid()`+`is_admin()` e concedem EXECUTE a `authenticated` (`0078:356-370`; `0081:108-110`); `admin_resolve_invited_user` é `service_role`-only (`0080:99-100`). O token do operador Nest não carrega nenhuma dessas claims, e forjá-las é proibido pelo PRD §7.

|  | **A — Reserva B: replicar no adapter TS (recomendada)** | **B — Híbrida: resolve via RPC REST `service_role`; resto replicado** | **C — Chamar as RPCs `public` como estão** |
|---|---|---|---|
| Forma | Resolve = `SELECT id FROM auth.users WHERE lower(email)=lower(btrim($1)) AND deleted_at IS NULL ORDER BY created_at,id LIMIT 1`; quota/record/cancel = SQL parametrizado replicando `0078`/`0081` sob `SET LOCAL ROLE`, ator=`Principal.sub`; locks: advisory por alvo (cancel, já existe) e **por ator** no record (serializa quota+insert); Auth invite/delete atrás de port, só o adapter chama | Resolve idêntico semanticamente, mas via `POST /rest/v1/rpc/admin_resolve_invited_user` com `service_role` no backend (molde `invite-resolver.port.ts:29-46`); quota/record/cancel replicados como em A | Adapter chama `admin_invite_quota`/`admin_record_invite`/`admin_cancel_invite` com algum JWT |
| Custo | Médio: 4 replicações SQL pequenas e delimitadas; cancel já replicado na fatia 3 (`:274-318`) | Médio-baixo no resolve (reusa RPC vigente), mas adiciona cliente HTTP de regra de negócio ao módulo | Baixo aparente, **inviável**: sem JWT Supabase válido do operador, `auth.uid()` é nulo/`is_admin()` falso ⇒ `not-admin` em tudo |
| Acoplamento | Acopla ao **corpo** das migrations congeladas (0078/0080/0081) — que é contrato, não implementação livre; 1 corpo a manter em paridade | Acopla resolve a endpoint REST do provedor + versão da RPC; resto igual a A | Acopla ao JWT Supabase — dependência que a fatia 1 removeu do control-plane |
| Testabilidade | Alta: replicações são SQL comum sob PG real; paridade por cenário (§5) comparando estado antes/depois | Resolve testável só com o provedor REST de pé; erro de rede vira ambíguo (precedente do cliente devolve `null` em **qualquer** falha — fail-open, `invite-resolver.port.ts:32,44-49`) | Só testável forjando sessão Supabase do operador — caminho proibido |
| Segurança | Ator explícito auditável; `service_role` só no adapter de Auth; resolve distingue **erro** (500) de **não-encontrado** (`null`) como a borda (`core.ts:171-179`) | `service_role` sai do processo para HTTP interno; timeout/5xx do REST precisam virar 500, não `null` — o precedente **não** serve como está | Exige transportar/forjar JWT do operador: vazamento de claim = escalação; descartada por segurança |
| Aderência | Total: é a reserva B ratificada nas fatias 2–3 (`014:1-27`; `admin-writes.repository.ts:15-23`) | Parcial: resolve por RPC é o padrão do **cliente**, não do control-plane (que replica SQL das leituras/escritas) | Nenhuma |
| Reversibilidade | Fácil: trocar a réplica por chamada real é localizado no adapter | Fácil no resolve; resto = A | Difícil: volta a depender de sessão Supabase no caminho migrado |

**Recomendação técnica: A**, com B registrada como alternativa **só para o resolve** se o grant de leitura sobre `auth.users` não existir na topologia provada (spike S-I1, §9): nesse caso B é aceitável desde que erro de transporte ⇒ 500 nomeado, **nunca** `null` silencioso (divergência do precedente do cliente, §2.3.6). C está descartada: não é uma alternativa de desenho, é a impossibilidade de 2026-12-15 — quota/record/cancel não têm como ser chamados pelo token novo. **Funções SQL copiadas para o schema `control_plane` com `p_actor`** (alternativa histórica da fatia 2) ficam fora da tabela principal pelo mesmo motivo do precedente: não eliminam dependência de `public`/`auth`, só duplicam o corpo para manter em paridade (`control-plane-admin-writes-nest/RESEARCH.md:229-232`).

**Mapa de paridade (proposta p/ HITL aprovar no ADR)** — rótulo v1 nomeado, sem PII, nos moldes de `errors.ts:5-40`:

| Caso legado | Borda hoje | Proposta v1 (não-decisória) |
|---|---|---|
| E-mail inválido | 400 `invite-failed` (`core.ts:169`) | 400 `admin-invite-invalid-request` campo `email` (molde `admin-writes.controller.ts:51-57`) |
| `user_id` malformado | 400 `invite-failed` (`core.ts:244`) | 400 campo `targetUserId`/param |
| Throttle 10/min/IP | 429 `invite-rate-limited` + `Retry-After` janela | 429 nomeado do módulo + `Retry-After` (distinto da cota só se o HITL decidir código distinto — §4.4) |
| Cota 20/h esgotada (pré-check) | 429 + `Retry-After: 60` (`core.ts:185-191`) | 429 + `Retry-After` (manter piso ou calcular da trilha é subdecisão) |
| Cota esgotada **dentro** do record | 500 `invite-failed` (`core.ts:226`) | **Divergência declarada**: 429 nomeado é mais fiel ao rótulo SQL `invite-rate-limited` (`0078:216`); paridade literal é 500. HITL decide |
| Alvo vinculado (owner/membro) no delete | Exceção SQL achatada ⇒ 500 (`core.ts:255`) | Sob reserva B o adapter **vê** o caso: 409 `invite-not-pending` (precedente fatia 3 já faz isso, `admin-writes.repository.ts:286-288`) — **mais forte** que a borda; declarar |
| Alvo sem `profiles` no record | Erro ⇒ compensa+500 (`core.ts:218-237`) | Mesmo: compensa (se criado) + 500 nomeado do módulo |
| Falha do provedor ao convidar | 502 `invite-failed` (`core.ts:207-211`) | 502 nomeado ou 500 nomeado — HITL; nunca detalhe do provedor |
| Delete falho (não-not-found) | 500, cancel permanece (`core.ts:265-268`) | 500 nomeado; semântica do retry em D-03 (§4.2) |
| Usuário ausente no delete | 200 idempotente (`core.ts:265,270`) | Preservar |

**Transacionalidade do POST sob A** (o Auth não entra em TX PG): TX1 resolve+quota (leitura) → invite no Auth se novo → TX2 record com lock por ator (recheca idempotência/cota, insere trilha) → falha do record com criado-neste-pedido ⇒ delete compensatório best-effort. É a mesma fronteira partida do legado (`core.ts:181-237`); a diferença é que a TX2 serializa a corrida de cota que o legado declara (`0078:57-60`) — divergência **para mais forte**, a declarar, não a esconder. Premissa crítica: o record exige `profiles` existente (`0078:169-174`) e o convite novo só tem profile porque o trigger do Auth o cria (ADR-006, brain §2.2) — se o provider do spike não disparar o mesmo trigger no mesmo catálogo, o passo 8 falha sempre e a compensação apaga todo convite novo (P-I2, §8).

### 4.4 D-05 — Autorização `super_admin`+MFA por sessão e throttle 10/min/IP

|  | **A — Guards por rota + throttle em memória no padrão `LoginThrottle` (recomendada)** | **B — Throttle durável (PG, contagem na trilha)** | **C — Sem throttle; só a cota 20/h** |
|---|---|---|---|
| Forma | `@UseGuards(AuthGuard, RolesGuard) @Roles('super_admin')` sem `@AllowMfaPending` (molde `admin-writes.controller.ts:105-142`); `AuthGuard` já exige MFA da sessão por padrão (`auth.guard.ts:44-50`) e `assertSession` checa revogada/ativa/MFA provado na sessão (`session-store.ts:44-66`); ator=`Principal.sub` ao adapter. Throttle: instância do padrão `LoginThrottle` (`runtime.adapters.ts:45-77`) com 10/min/IP, **pré-autorização**, só no POST de convite; IP de `x-forwarded-for[0]`→`x-real-ip` (mesma fonte da borda, `index.ts:87-89`) | Contador derivado de `admin_audit`/tabela própria consultada antes do gate | POST passa direto ao guard; anti-abuso só a cota de 20/h por operador |
| Custo | Baixo: guards e throttle já existem; parametriza a classe de throttle | Médio-alto: escrita pré-auth sem ator (quem grava o hit de um anônimo?), tabela/TTL próprios | Zero no código |
| Acoplamento | Baixo; throttle é adapter de borda, nunca `domain` | Alto: mistura rate-limit (volátil por desenho) com trilha durável de negócio | Nenhum |
| Testabilidade | Alta: rajada por IP em fixture prova 429+`Retry-After` sem banco (`LoginThrottle` já é testado no login) | Exige PG e prova de limpeza de janela | Trivial, porque não prova nada além da cota |
| Segurança | Equivalência de efeito com o gate legado (§2.3.7): papel+MFA+ativa na sessão substituem ativo+aal2+`is_admin()`; fail-closed herdado (guard nega sem sessão válida; throttle nega antes de qualquer escrita). Atalho `service_role`→`aal2` (`core.ts:47`) **não tem objeto** no token novo e não é portado | Hit pré-auth gravado sem ator vira vetor de poluição de trilha; inutilizável para distinguir operador de atacante | Um operador comprometido (ou loop no client) martela o POST até a cota; sem throttle pré-auth, cada batida chega ao resolve/quota no banco |
| Aderência | Total: fatias 1–3 já operam assim (`session-store.ts:17` `MFA_REQUIRED_ROLES=['super_admin']`; filtro 403 nomeado `operator-mfa-required`/`operator-not-admin` em `admin-writes.controller.ts:74-94`) | Nenhuma: nenhum rate-limit durável existe no control-plane | Parcial: a cota durável continua, mas o throttle da borda era camada declarada (`index.ts:35-39`) |
| Reversibilidade | Fácil: trocar o store do throttle (memória→externo) é localizar no adapter | Difícil: janela durável vira dado observável a migrar | Fácil de ligar depois — mas a janela de exposição fica sem prova |

**Recomendação técnica: A.** Três precisões de paridade para o ADR/HITL: (i) **ordem** — na borda o throttle conta **antes** do gate (`index.ts:253-266`); no Nest isso significa throttle como guard/interceptor anterior ao `AuthGuard` **só no POST de convite** (DELETE não é throttled hoje); (ii) **distinção dos dois 429** — throttle (IP, `Retry-After` da janela de 60 s, `index.ts:95`) vs cota (ator, piso de 60 s hoje, `core.ts:144`): manter código único `admin-invite-rate-limited` com `Retry-After` é paridade literal; códigos distintos são mais observáveis — subdecisão HITL; (iii) **fonte do IP** atrás de proxy muda com a topologia — `x-forwarded-for[0]` é spoofável fora de proxy confiável (`index.ts:87`); em staging local E2 a fonte é a do teste; em produção é premissa P-I4, **sem afirmação de isolamento**.

---

## 5. Estratégia de prova (PG/Auth real local, dados descartáveis)

Nenhum cenário abaixo foi executado; é o roteiro que a fatia deve provar. Fixture: PG com catálogo legado + control-plane (molde `admin-reads-db.spec.ts`/`admin-writes-db.spec.ts`), Auth real local, operadores A (`super_admin`+MFA) e B (sem papel **ou** MFA pendente), e-mails de teste descartáveis com limpeza.

| # | Cenário | Prova observável |
|---|---|---|
| 1 | Convite de e-mail novo | 200 `{user_id, state:'invited'}`; usuário no Auth; 1 linha `tenant_onboard_invite_requested` (ator=Principal.sub de A); aparece em `admin_list_pending_invites`; 0 chamada à Edge |
| 2 | Convite do mesmo e-mail (retry <60 min) | 200 `state:'existing'`, mesmo id; **0** usuário novo; 0 trilha nova (idempotência `0078:193-212`) |
| 3 | E-mail soft-deleted / banido | Soft-deleted ⇒ convida como novo; banido ⇒ `existing` sem duplicar (`0080:84-89`) |
| 4 | Cota: 20 convites do ator A na janela | 21º ⇒ 429 + `Retry-After`, 0 invite, 0 trilha; retry idempotente com cota esgotada **não** vira 429 (cenário 2 pós-cota); cancelar **não** devolve cota |
| 5 | Corrida de cota (2 sessões, mesmo ator) | Sob lock por ator: nunca >20 trilhas na janela (divergência declarada vs legado `0078:57-60` — ou o HITL aceitar 21) |
| 6 | Throttle: 11º POST/min pelo mesmo IP (incl. sem auth) | 429 + `Retry-After` antes do gate; DELETE do mesmo IP não é throttled |
| 7 | Falha de registro após convite novo (fixture quebra o INSERT) | Usuário criado é compensado (some do Auth); pré-existente **nunca** é apagado; resposta 500 nomeada sem PII (`core.ts:214-237`) |
| 8 | Exclusão de pendente sem vínculo | Cancel gravado **antes**; usuário some do Auth; sai de pendentes; 200 equivalente |
| 9 | Exclusão de alvo vinculado (owner e member, 2 casos) | Recusa nomeada; 0 escrita nova; 0 delete; vínculo intacto (`0081:61-70`) |
| 10 | Delete com usuário já ausente no Auth | 200 idempotente (`core.ts:262-270`) |
| 11 | Cancel ok + delete falho (injetado) + retry | Comportamento = subdecisão D-03 (§4.2): paridade ⇒ 500 no retry com cancel gravado; continuação ⇒ delete concluído no retry. Um dos dois, provado, nunca os dois |
| 12 | Segundo dono: B sem papel; B `super_admin` com MFA pendente; B inativo/revogado | 401/403 nomeado por caso (`operator-unauthenticated`/`operator-not-admin`/`operator-mfa-required`, molde `controller.ts:80-93`); 0 invite, 0 delete, 0 trilha |
| 13 | Payload com dono/extra (`user_id`, `sub`, `p_actor`) | 400 `strictObject` nomeando o campo; nada executa (molde `controller.ts:51-57`; precedente fatias 2–3) |
| 14 | Erro/log sem eco | Forçar 400/401/403/429/500/502 e ler corpo+log: nenhum e-mail, token, `sub`, detalhe do provedor; `service_role` só no backend |
| 15 | Smoke (se D-02=A) | Convidar e-mail de teste via API ⇒ aparece na seção de pendentes (tela existente, 375/1280); excluir ⇒ sai da lista + usuário removido do Auth; console limpo. Se D-02=B, somam-se estados do formulário |

## 6. D-06 — Paridade, smoke e golden (**BLOQUEADO** sem baseline)

Golden segue **BLOQUEADO**: não existe baseline gravado de efeito/retorno/trilha da borda contra o qual comparar (nenhum foi produzido nesta sessão, e inventar um agora seria fabricar evidência). A paridade desta fatia se prova pela matriz §5 (estado antes/depois em PG/Auth real local, retorno, rótulo, trilha, cota) — que é **mais forte** que um golden de HTTP, mas não o substitui nem o desbloqueia. Desbloquear D-06 exige: fixture de baseline (sequência de chamadas legadas com estado final capturado) produzida e aprovada pelo dono nomeado em D-06 (`PRD.md:268`: humano + qa-engineer) — fora do escopo deste parecer. Smoke sem baseline numérico: roteiro §5/15, E2 = staging local isolado, 0 afirmação de produção.

## 7. Riscos

| ID | Risco | Fonte | Mitigação (proposta) |
|---|---|---|---|
| R-I1 | **Órfão no Auth sem trilha**: convite criado, registro falha, compensação best-effort falha e é engolida (`core.ts:220-224`) — usuário existe sem linha em `admin_audit`, invisível na lista derivada | `core.ts:214-237`; `0078:8-11` | Paridade com compensação; prova §5.7; órfão residual é observável por reconcile fora desta fatia (não inventar mecanismo aqui). Nunca compensar pré-existente |
| R-I2 | **Dois cancels conflitantes**: botão só-trilha (fatia 3) grava cancel e o endpoint de exclusão depois encontra `false`; ou vice-versa, duas trilhas de cancel sobre o mesmo fato | `internal-tenants-page.tsx:111`; `core.ts:254-260`; `0081:85-94` | D-03/A: um produtor por fato; mesma chave de advisory lock por alvo nos dois caminhos (`admin-writes.repository.ts:276-278`) enquanto a rota só-trilha viver |
| R-I3 | **Cancel sem delete + retry quebrado**: delete falho após cancel deixa convite "cancelado mas usuário vivo", e o retry pela borda é 500 permanente (§2.3.4) | `core.ts:260-268`; `0081:85-99` | Subdecisão D-03 (§4.2) provada em §5.11; sem decisão, escolher paridade literal conscientemente |
| R-I4 | **Corrida de cota**: check+insert não-atômicos gravam 21 na janela | `0078:57-60,214-217` | Lock advisory por ator na TX do record (§4.3) — divergência para mais forte, declarada ao HITL |
| R-I5 | **Claims proibidas**: chamar RPCs `public` com JWT forjado/inventado para satisfazer `auth.uid()`/`is_admin()` | `0078:138-167`; `0081:51-56`; PRD §7 | Descartada (§4.3/C); ator é `Principal.sub` explícito no adapter |
| R-I6 | **E2/topologia com `service_role`**: resolve exige `SELECT auth.users` (ou REST `service_role`); invite/delete exigem Auth Admin alcançável do backend; grants versionados hoje não cobrem `auth.users` (`014:30-80`) | `0080:97-100`; `index.ts:178-195`; fixture `admin-reads-db.spec.ts:70` | Spike S-I1/S-I2 (§9) em staging local; concessão em staging/produção é ato de ops (E2 aberto) — **nenhum isolamento em produção afirmado** |
| R-I7 | **Profile dependente de trigger**: record exige `profiles` (`0078:169-174`); convite novo só o tem se o Auth local disparar `handle_new_user` no mesmo catálogo | `0078:19-21`; ADR-006 (brain) | P-I2/S-I2: provar no spike que invite ⇒ profile; se não, todo convite novo compensaria (falha visível, nunca silenciosa) |
| R-I8 | **Soft-delete/ban invertidos** por adapter ingênuo: filtrar banido duplicaria conta; não filtrar soft-deleted repetiria o bug corrigido em 0080 | `0080:18-29,84-89` | Réplica literal da cláusula (§5.3) |
| R-I9 | **PII em erro/log** ao traduzir o contrato: e-mail do payload, detalhe do provedor, `sub` do ator | `index.ts:10-12,115-117`; `core.ts:139-144` | Rótulos nomeados do módulo sem mensagem livre (molde `errors.ts:35-39`); prova §5.14 |
| R-I10 | **Throttle por IP falsificável/volátil**: `x-forwarded-for[0]` sem proxy confiável; memória por processo fragmenta o limite em N instâncias | `index.ts:81-101` | Paridade declarada do mecanismo; fonte do IP é premissa de ops (P-I4). Não é controle de segurança, é anti-abuso |
| R-I11 | **Gate mais fraco por engano**: portar o atalho `service_role`→`aal2` ou aceitar MFA só-por-claim (sem prova na sessão) alargaria acesso vs legado | `core.ts:44-50`; `session-store.ts:44-66` | D-05/A: sessão DB-backed decide; prova §5.12 com 2 donos |

## 8. Premissas não validadas

Do PRD (`PRD.md:94-105`): PRE-01 (reserva B cobre resolve/quota/record/cancel sem SQL novo) — §4.3, **aberta** (cancel já provado na fatia 3; resolve/quota/record não); PRE-02 (provedor de Auth expõe invite/delete equivalentes) — §9 S-I2, **aberta**; PRE-03 (backend-only aceitável) — §4.1, **aberta** (HITL D-02); PRE-04 (forma do DELETE preserva/substitui o botão declaradamente) — §4.2, **aberta**; PRE-05 (réplica via adapter com ator explícito, sem claims) — §4.3, **aberta**; PRE-06 (guards reproduzem o gate) — §4.4, **aberta**; PRE-07 (throttle+cota com `Retry-After` distinguíveis) — §4.4, **aberta**; PRE-08 (compensação e delete idempotente prováveis) — §5.7/§5.10, **aberta**; PRE-09 (PG/Auth local descartável) — §5, **aberta**; PRE-10 (0 produção, golden bloqueado) — linguagem vigiada, **aberta**.

Novas deste parecer:

| ID | Premissa | Categoria | Teste / critério de parada |
|---|---|---|---|
| P-I1 | O papel da app alcança `auth.users` (SELECT) **e** `public.admin_audit`/`profiles`/`tenants`/`tenant_members` na topologia provada, ou o resolve-via-REST (§4.3/B) é alcançável — um dos dois canais existe | técnica | Spike S-I1; se nenhum canal lê `auth.users`, D-04/A está refutada e o ADR precisa redesenhar a resolução |
| P-I2 | Convite novo pelo provider escolhido cria `profiles` via trigger no mesmo catálogo onde o record roda | técnica | Spike S-I2; se não cria, record falha sempre ⇒ compensação apaga todo convite novo ⇒ redesenho do passo 8 |
| P-I3 | O provider expõe invite-por-e-mail **sem senha** e delete de usuário com semântica de não-encontrado distinguível (para o 200 idempotente de `core.ts:262-265`) | técnica | Spike S-I2; se delete não distingue ausente, o caso §5.10 vira 500 — paridade quebrada, HITL decide |
| P-I4 | A fonte de IP vista pelo Nest em staging reproduz o `x-forwarded-for[0]` da borda | técnica/ops | Spike S-I3; sem proxy confiável o throttle conta IPs errados (falha visível no cenário §5.6) |
| P-I5 | `auth.uid()` nulo sob `SET LOCAL ROLE` não quebra triggers tocados pelo record/cancel replicados (nenhum produtor de trilha por trigger nesses caminhos além do INSERT explícito) | técnica | Spike S-I1 inspeciona linhas de `admin_audit` produzidas; trilha extra com ator nulo = paridade refutada no ponto |

## 9. Spikes propostos (timeboxed, **não executados**)

| ID | Spike | Timebox | Resolve | Registra em |
|---|---|---|---|---|
| S-I1 | Em staging local descartável: sob `SET LOCAL ROLE control_plane_app_role`, executar réplicas de resolve/quota/record/cancel (§4.3/A) e listar linhas produzidas em `auth.users`/`admin_audit`/`profiles` (contagem, ator, reason) + grants mínimos necessários | ≤2h, só fixture local | P-I1, P-I5, PRE-01/PRE-05 | RESEARCH (adição) ou ADR |
| S-I2 | Com o Auth real local: convidar e-mail novo e existente, conferir `profiles` criado, excluir pendente e ausente — pela superfície que o adapter usaria (`service_role` confinado ao backend) | ≤2h após S-I1 | P-I2, P-I3, PRE-02 | ADR (seção de consequências) |
| S-I3 | Throttle 10/min no Nest atrás do proxy/IP do staging: rajada pré-auth (sem token) e pós-gate, conferindo `Retry-After` e a não-contagem do DELETE | ≤1h | P-I4, PRE-07 | SPEC (caso de teste) |
| S-I4 | Retry pós-cancel-parcial sob as duas semânticas de D-03 (§5.11) em fixture: estado final do Auth + da trilha em cada variante | ≤1h após S-I2 | PRE-08, R-I3 | ADR (decisão D-03) |

Nenhuma credencial, URL real ou segredo entra em spike algum; só fixture local descartável com limpeza.

## 10. Evidência executada nesta sessão

Único comando executado (check estrutural do pipeline PRD/ADR), saída crua:

```json
{"ok":true,"results":[{"id":"PRD-01","status":"PASS","detail":"PRD.md com as 7 seções obrigatórias conformes"},{"id":"ADR-01","status":"PASS","detail":"ADR-INDEX.md 1:1 com ADRs/<dir>/ (sem órfãos)"},{"id":"ADR-02","status":"PASS","detail":"ADR-INDEX.md: sequência e branch conformes"}]}
```

PRD-01 PASS confere com o §16 aprovado. Nenhum outro comando (teste, build, smoke, banco, Deno) foi executado ou é reivindicado — em particular, a suíte `index_test.ts` foi **lida**, não rodada.

## 11. Perguntas abertas e pontos de HITL

1. **D-02**: entrega só backend+contrato (A, sem UI de convidar) nesta fatia? Se B, quem é o dono do desenho/estados do formulário?
2. **D-03**: endpoint próprio de exclusão (A) com o botão atual migrado para ele? A rota só-trilha `invite-cancellations` sai do botão (fica sem consumidor, é aposentada, ou ganha outro)? Retry pós-cancel-parcial: paridade 500 ou continuação idempotente ao delete? O texto de consequência do diálogo atual é revisto para dizer "excluir a conta"?
3. **D-04**: reserva B integral (A) — incluindo lock por ator que **fecha** a corrida de cota declarada do legado? Resolve por SQL direto ou pelo canal REST (§4.3/B) conforme o spike S-I1? Mapa §4.3: cota-do-record vira 429 ou 500? Alvo vinculado vira 409 (mais forte que o 500 achatado da borda)? Falha de convite vira 502 ou 500?
4. **D-05**: guards por rota sem MFA-pending (A) e throttle em memória 10/min/IP só no POST? Os dois 429 (throttle vs cota) têm código distinto ou único? `Retry-After` da cota: piso de 60 s (legado, `core.ts:144`) ou calculado da janela?
5. **D-06**: golden segue BLOQUEADO até a fixture de baseline existir — quem a produz e quando? A matriz §5 é aceite suficiente para esta fatia?
6. **D-07** (fora do parecer, registrado): release alvo e janela — nenhuma data é proposta aqui.

## 12. Handoff

- **Artefato**: `.spec/prd/control-plane-admin-invite-nest/RESEARCH.md` (este arquivo; único escrito).
- **Pareceres**: D-02 backend-only (§4.1/A vs UI/B); D-03 endpoint próprio cancel+delete com botão migrado (§4.2/A vs estender/B vs conviver/C); D-04 reserva B com `p_actor` + port de Auth (§4.3/A vs híbrida REST/B; C descartada); D-05 guards `super_admin`+MFA + throttle em memória (§4.4/A vs durável/B vs só-cota/C). D-06 BLOQUEADO (§6).
- **Divergências nomeadas**: `false` com duas semânticas (§2.3.3); DELETE "idempotente" quebrado pós-0081 + retry parcial (§2.3.4); cota com dois rótulos achatados (§2.3.5); fail-open do precedente cliente (§2.3.6); cabeçalho §16 do PRD (§2.3.1).
- **Riscos centrais**: órfão Auth sem trilha (R-I1), dois cancels (R-I2), corrida de cota (R-I4), claims proibidas (R-I5), E2/`service_role` (R-I6).
- **Próximo passo**: HITL sobre §11; só então ADR, com spikes S-I1/S-I2 executados ou expressamente adiados com as premissas P-I1..P-I3 assumidas no ADR.

## 13. Fontes externas (formato URL + data)

Nenhuma fonte externa nova é recomendada por este parecer — nenhum provedor, biblioteca ou endpoint novo é indicado sem evidência local, conforme a regra de deepsearch (documento oficial/RFC/changelog com URL+data, ou rótulo de inferência). Registros de contexto, **não** recomendações desta fatia:

| Fonte (URL + data) | Uso aqui |
|---|---|
| Supabase Data REST API — `https://supabase.com/docs/guides/api` e API keys/`service_role` — `https://supabase.com/docs/guides/getting-started/api-keys` (consultado em 2026-12-06, conforme citado em `backend/apps/cliente/src/auth/invite-resolver.port.ts:21-23`) | Só como proveniência do precedente local do resolve via REST (§4.3/B, §2.3.6); a superfície definitiva invite/delete do adapter é objeto do spike S-I2, não afirmou aqui |
| `supabase-js` via ESM da borda legada (`index.ts:42`) | Só registro do cliente que a borda usa hoje para `inviteUserByEmail`/`deleteUser` (`index.ts:179,193`); nenhuma adoção no Nest é recomendada sem spike |
