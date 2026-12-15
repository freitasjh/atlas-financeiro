# RESEARCH — `control-plane-edge-auth-nest` (parecer técnico anexo do engineer)

> **prd-id**: `control-plane-edge-auth-nest` · **Jira**: `AF-11` · **Data**: 2026-12-15 · **Dono do artefato**: engineer
> **Entrada**: PRD integral (`PRD.md:1-309`), §16 aprovado em 2026-12-15 (`PRD.md:303-309`), D-02..D-05 abertas para parecer (`PRD.md:254-257`), D-06 golden BLOQUEADO (`PRD.md:258`).
> **Natureza**: parecer técnico anexo, insumo para ADR. **Não decide, não aprova, não assina PRD/ADR/SPEC/TASKS.** Nenhum código, migration, config, estado, branch, commit, PR ou Jira foi escrito por este artefato. Idioma pt_BR.

---

## 0. Parecer técnico anexo — síntese

| Campo | Parecer |
|---|---|
| **Status** | Emitido em 2026-12-15; md-only; 4 pareceres (D-02..D-05) com recomendação técnica **não decisória**; D-06 (golden) **BLOQUEADO** sem baseline (§6). |
| **Viabilidade** | Viável com condições. O verify **já está absorvido de fato** na fatia 1: o gate consome `GET /auth/session` (`frontend/src/internal/data/operator-runtime.ts:16-20`; `internal-client.ts:441-467`), cujo snapshot traz `{id, role, mfa, aal}` derivado da sessão (`backend/libs/shared-contracts/src/v1/index.ts:891-901`; `read-operator-session.usecase.ts:16-23`) — o service legado `verify-operator.service.ts:11` não tem consumidor em runtime (só o próprio spec o importa, §2.3.1). Generate/status/regenerate têm molde pronto nas fatias 2–3 (módulo domain/application/adapters/public, reserva B transacional sob `SET LOCAL ROLE`, guards por rota). **Condicionada** a: (a) destino do `first-access` — não existe coluna nem fluxo no modelo control_plane (§3.5/D-04); (b) destino do consume e do hook custom_access_token (D-03) — hoje o consume exige sessão Supabase aal1, cuja obtenção pós-fatia 1 é pergunta aberta declarada no código (`mfa-recovery-supabase.ts:12-14`); (c) tabelas próprias em `control_plane` para os códigos (as legadas têm FK em `auth.users`, `0082:30-35`) — código legado não consumido fica órfão por desenho, exige decisão de migração. |
| **Riscos** | Gate divergente (first-access sem equivalente; inactive colapsa em 401; papel checado no cliente no caminho absorvido); hook aal extinto quebra quem ainda consome código legado via Supabase; segredo fora do 200 se a whitelist do adapter falhar; regenerate sem revogação se a transação não fechar; claims forjadas se proxy sobre RPC legada; E2/topologia: a conexão do control-plane enxerga só `control_plane` (spike S1, `013:3-12`) — tabelas legadas em `public` não são alcançáveis sem grants/topologia nova. Detalhes em §7. |
| **Premissas** | PRE-01..PRE-10 do PRD (`PRD.md:91-100`) + 5 novas deste parecer (P-E1..P-E5, §8). Nenhuma promovida a fato. |
| **Fonte** | Código local com `arquivo:linha` (§2.1), 4 notas do brain lidas integralmente (§2.2), saída real do `runPrdChecks` (§10). Nenhuma fonte externa nova é recomendada — stack (Nest, Zod, `pg`, `node:crypto`) já instalado; o hook SQL e a RPC são legados locais lidos por inteiro. Onde não há fonte, rotulo **inferência**. |
| **Ponto de HITL** | Humano decide D-02..D-05 **antes do ADR**; D-06 bloqueado até baseline. Engineer não inventa DSN, URL, grant de produção, número de paridade nem resultado de teste. |

**Recomendações técnicas em uma linha** (não são decisões):

| Decisão | Recomendação técnica | Alternativa principal |
|---|---|---|
| D-02 | **Absorver** o verify no `/auth/session` já fiado (sem endpoint novo), formalizando o mapa de desfechos no cliente; recovery sob `auth/mfa/recovery-codes/*` com envelope v1 e plaintext só no `data` de generate/regenerate | Endpoint verify novo reproduzindo os 7 desfechos literais (inclusive `first-access`) |
| D-03 | **Endpoint Nest de consume** com token aal1 do control-plane (`@AllowMfaPending`), promoção via `markMfaVerified` da família (mesmo mecanismo do TOTP verify); hook custom_access_token **extinto no caminho novo** | Manter RPC Supabase + hook nesta fatia (exige sessão Supabase aal1 que o login migrado não cria) |
| D-04 | **Paridade por equivalência declarada**: papel=MFA da sessão+`operators.role`; active=`operators.active`+`SessionStore.isActive`; aal=derivado da família; **`first-access` extinto** (sem coluna/fluxo) — divergência nomeada ao HITL | Coluna `must_change_password` + fluxo próprio no control-plane, ou leitura dual de `profiles` legado |
| D-05 | **Adapter TS transacional (reserva B)** sobre tabelas novas em `control_plane` (espelho de `0082` sem `aal_grants`): 15 bytes `randomBytes` → 24 base32, sha256 hex, comparação sem early-exit, `UPDATE` condicional, lockout 5/15min, auditoria sem código/hash, regenerate revoga na mesma transação | Reusar tabelas/RPCs `public` legadas via grants ao papel da app |

---

## 1. Limites deste parecer

- Escopo de escrita cumprido: **somente este arquivo**. PRD, ADR-INDEX, ADR, SPEC, TASKS, código, config, migrations, estado e Jira intactos.
- Não reivindico suíte, smoke, typecheck, build, E2 nem consulta a banco. Único comando executado: o check estrutural em §10, reportado cru.
- Spikes em §9 **propostos e timeboxed, não executados** (C3).
- `first-access`, grants e topologia são **premissas não validadas** (P-E1..P-E5), não fatos.
- Nenhum segredo, DSN, URL de banco ou credencial reproduzido.
- Divergências de leitura entre PICCO/PRD/brain e o checkout estão em §2.3; nenhuma "corrigida" por inferência.

---

## 2. Fontes

### 2.1 Código local (lido nesta sessão, 2026-12-15)

| Tema | Fonte com linha |
|---|---|
| PRD integral (§16 aprovado, D-02..D-08, PRE-01..10) | `.spec/prd/control-plane-edge-auth-nest/PRD.md:1-309` |
| Precedente de inventário (fatia 3) | `.spec/prd/control-plane-admin-writes-nest/RESEARCH.md:1-390` |
| verify — ordem canônica e contrato | `supabase/functions/verify-operator/core.ts:6-15,190-215`; borda com service_role `index.ts:35-39,46-64` |
| verify — aal com atalho service_role (diverge do recovery) | `verify-operator/core.ts:78-88` (`role='service_role'` ⇒ aal2) |
| recovery — rotas, gate R2, confirmação, whitelists | `supabase/functions/mfa-recovery-codes/core.ts:6-25,27,191-215,237,264-281,283-312`; RPCs `index.ts:65-84` |
| recovery — resolveAal **sem** atalho service_role | `mfa-recovery-codes/core.ts:88-98` |
| Schema legado (5 tabelas, FK `auth.users`, hash sha256 hex, audit sem código) | `supabase/migrations/0082_mfa_recovery_schema.sql:29-157` |
| RPCs legadas (issue, generate, consume, status, regenerate) | `supabase/migrations/0083_mfa_recovery_rpcs.sql:64-108,117-154,157-319,322-371,374-429` |
| Hook aal (one-shot por session_id, TTL 5min, amr recovery) | `supabase/migrations/0084_mfa_recovery_aal_hook.sql:37-93`; ativação `supabase/config.toml:297-299` |
| Cliente verify legado (morto em runtime, §2.3.1) | `frontend/src/internal/data/verify-operator.service.ts:11,61-65` |
| Gate real pós-fatia 1 | `operator-runtime.ts:16-20`; `internal-client.ts:441-479` (`requestOperatorSession`, retry 403 com 1 refresh); veredito puro `guard/operator-gate.ts:119-146` vs legado `:72-105` |
| Cliente recovery (Edge) e token Supabase | `mfa-recovery-codes.service.ts:13,31-33,108-112,133-151` (`getAccessToken: getSupabaseAccessToken`) |
| Consume no browser (RPC + refresh + relogin) | `mfa-recovery-supabase.ts:12-14,25-28,70-79,95-107` |
| Tipos/normalização do fio | `mfa-recovery-codes.ts:8,22-34` |
| Consumidores | `internal-mfa-page.tsx:149` (generate), `:368-370` (challenge consome); `internal-home-page.tsx:78` (status), `:85-93,228` (regenerate); `mfa-recovery-challenge.tsx:20-26,51-65,67-76`; dialog `mfa-recovery-codes-dialog.tsx:141` |
| Sessão fatia 1 (rota, snapshot, guards) | `operator-auth.controller.ts:153-161,163-222`; `read-operator-session.usecase.ts:16-23`; `domain/session-policy.ts:5-23`; `domain/types.ts:49-54`; contrato `shared-contracts/v1/index.ts:891-901` |
| Promoção aal2 existente (molde do consume) | `mfa.usecases.ts:189-193` (`markMfaVerified` pós-TOTP); `refresh.repository.ts:198-212` |
| Guards/sessão | `auth.guard.ts:44-49`; `roles.guard.ts:25-27`; `session-store.ts:8-14,44-66` (`isActive`, `hasMfa`, MFA por sessão) |
| Modelo control_plane (operators sem `must_change_password`) | `backend/migrations/012_control_plane_auth.sql:27-35,44-45,106-164` |
| Topologia/spike S1 e grants guardados | `backend/migrations/013_control_plane_admin_reads.sql:3-12`; `014_control_plane_admin_writes.sql:23-28` |
| Padrão de módulo fatias 2–3 | `admin-reads.module.ts:12-26`; `admin-writes.module.ts:12-26`; `admin-reads.controller.ts:101-119`; reserva B `admin-reads.repository.ts:29-35`; `control-plane-app-role.ts:10-31` |
| Geração aleatória no destino (precedente local) | `node:crypto` `randomBytes` em `mfa.usecases.ts:1,87`; `libs/security/src/refresh-token.ts:1,30` |

### 2.2 Brain (busca + leitura integral, 2026-12-15)

| Decisão/tema | Fonte |
|---|---|
| Ciclo fatia 4: escopo, aceite, fatos das 2 bordas | `regras/projetos/atlas-financeiro/control-plane-edge-auth-ciclo` |
| EDGE-01: contrato, gate R2, whitelist, CORS | `arquitetura/projetos/atlas-financeiro/edge-01-mfa-recovery-codes-implementation` |
| ADR-001 legado: R1-C, hook por session_id, TTL, lockout, rótulos | `arquitetura/projetos/atlas-financeiro/adr-001-mfa-recovery-codes-r1c-hook` |
| Ciclo fatia 1: reserva B herdada, guards, contrato v1 ACL | `regras/projetos/atlas-financeiro/control-plane-auth-ciclo` |

Snippets conferidos contra arquivo:linha — ver §2.3.

### 2.3 Divergências e observações de leitura (não silenciosas)

1. **Verify já absorvido em runtime — PRD desatualizado neste ponto.** O PRD lista `verify-operator.service.ts` como consumidor vivo (`PRD.md:19`) e D-02 como "endpoint novo vs absorver" em aberto. No checkout, o gate usa `verifyInternalOperator` → `GET /auth/session` (`operator-runtime.ts:16-20`, `internal-client.ts:441-479`); `createVerifyOperatorService` só é importado pelo próprio spec (`verify-operator.service.spec.ts:7-9`) e nenhum outro arquivo o referencia. A pergunta real de D-02 é **formalizar** a absorção (e seus 3 desvios, §3.5) ou **reverter** para endpoint dedicado — não "criar do zero".
2. **As duas Edges divergem entre si no resolveAal.** Verify aceita `role='service_role'` como aal2 (`verify-operator/core.ts:82-88`); recovery removeu o atalho explicitamente (`mfa-recovery-codes/core.ts:88-98`). Paridade literal com as duas é impossível num único resolveAal do control-plane — o token do control-plane nem tem claim `role=service_role` de usuário; tem `mfa: boolean` derivado da família.
3. **Brain vs código: sem divergência material.** Brain EDGE-01 (gate R2, confirmação na borda, whitelist, 0 RPC em erro) confere com `core.ts:264-312`. Brain ADR-001 (`claims.session_id` required, grant one-shot 5min, 5 falhas/15min) confere com `0084:8-12,62-70` e `0083:201-212,287-306`.
4. **`getAccessToken` do recovery ainda é Supabase.** `mfa-recovery-codes.service.ts:147-151` injeta `getSupabaseAccessToken` (`mfa-recovery-supabase.ts:25-28`). Pós-fatia 1 o login não cria sessão Supabase — o propio arquivo registra a pergunta aberta (`:12-14`). Ou seja: generate/status **hoje** dependem de sessão Supabase residual, não só o consume. Migrar só o consume (D-03/B) não fecha a dependência.
5. **Snapshot da sessão não distingue os desfechos legados.** `GET /auth/session` responde 200 com `{id, role, mfa, aal}` mesmo aal1 (`@AllowMfaPending`, `operator-auth.controller.ts:153-161`); quem distingue é o cliente (`operator-gate.ts:136-142`). `operators.active=false` vira **401** no use case (`read-operator-session.usecase.ts:18-20`), não o 403 `operator-inactive` legado — o gate mapeia 401 para `unauthenticated`.

---

## 3. Inventário por borda

### 3.1 `verify-operator` — contrato atual

| Aspecto | Vigente |
|---|---|
| Rota/método | `GET|POST` (cliente usa POST) em `/functions/v1/verify-operator`; gateway `verify_jwt=true` (`index.ts:21-22`) |
| Entrada | `Authorization: Bearer <JWT Supabase>` + `apikey` anon no cliente (`verify-operator.service.ts:61-65`); sem token ⇒ 401 lógico sem rede (`:53-55`) |
| Saída | 200 `{is_operator:true, aal:'aal2', user_id}`; denies `{is_operator:false[, error]}` — ver §3.2 |
| Consumidor real | **Nenhum em runtime** (§2.3.1). O gate vivo consome `/auth/session` e traduz com `verdictFromOperatorSession` (`operator-gate.ts:119-146`) |
| Deadline | Total 5s (não por etapa); cliente 8s (`core.ts:23-24,171-179`) |

### 3.2 `verify-operator` — gate passo a passo (`core.ts:6-15,190-215`)

| # | Passo | Desfecho |
|---|---|---|
| 0 | Origin desconhecida (`APP_URL`/`APP_URL_ALIASES` exatos) | 403 sem ACAO (`core.ts:143-149`) |
| 1 | Sem/inválido Bearer; `getUser` erro/nulo | 401 `{is_operator:false}` (`:168-184`) |
| 2 | `getUser` lança/timeout; profile erro/timeout/nulo | 403 genérico fail-closed, 0 escrita (`:186-197`) |
| 3 | `profiles.must_change_password !== false` | 403 `first-access` (`:198`) |
| 4 | `profiles.role !== 'super_admin'` | 403 genérico (motivo não vaza, `:200-201`) |
| 5 | aal do JWT ≠ aal2 (com atalho service_role, `:82-88`) | 403 `mfa-required` (`:204`) |
| 6 | Sem `internal_operators.active=true` | 403 `operator-inactive` (`:206-213`) |
| 7 | Tudo OK | 200 `{is_operator:true, aal:'aal2', user_id}` (`:215`) |

Leituras via service_role na borda (`index.ts:46-64`): `profiles(role, must_change_password)` e `internal_operators(active)`, sempre pelo id devolvido por `getUser`.

### 3.3 `mfa-recovery-codes` — contrato atual

| Aspecto | Vigente |
|---|---|
| Rotas | `POST /generate`, `GET /status`, `POST /regenerate` (`core.ts:7-9,100-106,237-240`); **`/consume` não existe na Edge** — browser chama a RPC direto (`core.ts:237`; `mfa-recovery-supabase.ts:76-79`) |
| Gate R2 (antes de qualquer RPC) | `getUser(JWT do chamador)` → `profiles(must_change_password, role)` → aal2 do JWT (sem atalho) → `internal_operators(active)`; erro/timeout = 403 com **0 chamada RPC** (`core.ts:255-281`) |
| Confirmação | `REVOGAR_CODIGOS_ATUAIS` validada na borda **antes** da RPC (`core.ts:27,283-291`); divergência ⇒ 409, 0 escrita. A RPC revalida (`0083:388-391`) |
| Whitelist 200 | generate/regenerate: `{set_id uuid, codes:[10× /^[a-z2-7]{24}$/]}` (`core.ts:209-215`); status: `{total:10, remaining, low: remaining<=2, codes:[{id, used_at}]}` (`:191-207`). `code_hash`/`message` nunca atravessam (`:303-312`) |
| Erros traduzidos | `mfa-recovery-active-set-conflict`/`confirmation-required`/`no-active-set` ⇒ 409; `forbidden`/`not-enrolled` ⇒ 403 (`core.ts:176-189`); resto ⇒ 500 nomeado |
| Plaintext | Só no 200 de generate/regenerate (`core.ts:24-25`); nenhum log |

### 3.4 RPCs legadas e hook — efeitos (`0083`/`0084`)

| Função | Efeito (transação única) | EXECUTE |
|---|---|---|
| `mfa_recovery_generate(p_user_id)` (`0083:117-147`) | Conflito se set ativo (`mfa-recovery-active-set-conflict`); senão emite via `private.mfa_recovery_issue_codes` (`:64-108`): 15 bytes `gen_random_bytes` → 24 chars base32 (~120 bits), grava **só sha256 hex**, 1 audit `generate`, devolve plaintext uma vez | service_role |
| `mfa_recovery_status(p_user_id)` (`:322-364`) | Set ativo mais recente; `{total:10, remaining, low, codes:[{id,used_at}]}` sem hash | service_role |
| `mfa_recovery_regenerate(p_user_id, p_confirmation)` (`:374-422`) | Confirmação exata senão 0 escrita; `FOR UPDATE` no set; revoga (`revoked_at=now()`), apaga grants pendentes, zera attempts, emite 10 novos + audit `regenerate` — tudo numa transação | service_role |
| `mfa_recovery_consume(p_code, p_session_id)` (`:157-319`) | `auth.uid()` + `session_id` do claim têm de casar senão `session-mismatch` 0 escrita (`:185-188`); `FOR UPDATE` no set (`:191-196`); lockout 5/15min **antes** do hash (`:201-212`); normaliza (lower, sem `-`/espaço) e sha256 (`:215-218`); compara **todos** os hashes XOR sem early-exit (`:224-232`, helper `:33-55`); uso único por `UPDATE ... WHERE used_at IS NULL RETURNING` (`:236-245`); grava grant one-shot 5min por `session_id` + zera attempts + audit `consume` na **mesma** transação (`:248-267`); falha esperada retorna jsonb `ok:false` e comita contador/audit (`:287-311`) | authenticated (aal1 permitido) |
| `mfa_recovery_aal_hook(event)` (`0084:37-85`) | Token já aal2 ⇒ intacto; senão `DELETE ... RETURNING` por `(claims.session_id, user_id)` vigente (`:62-70`) — perdedor não eleva; vencedor ganha `aal='aal2'` + `amr[0]={method:'recovery'}` (`:73-81`). Refresh aal1 sem grant **não** eleva | supabase_auth_admin (invoker) |

Consumo no cliente hoje: lê `session_id` do token Supabase (`mfa-recovery-supabase.ts:71-74`), chama a RPC (`:76-79`), `refreshSession()` e exige aal2 no token renovado (`:95-103`); sucesso **descarta** a sessão do control-plane e exige re-login (`:104-107`).

### 3.5 Lacunas do control-plane hoje

| Lacuna | Evidência |
|---|---|
| Nenhum módulo/rota de recovery-codes; nenhum schema v1 dessas bordas | `app.module.ts` (fatias 1–3) e `shared-contracts/v1/index.ts` — os `recovery*` existentes (`:810-865`) são do app cliente, não do operador |
| Sem `must_change_password`/`first-access` | `012:27-35` (`operators`: sub/email/password_hash/role/active); `012:4-6` declara que recuperação de senha **não** migra nesta fatia |
| Sem tabelas de códigos em `control_plane` | As 5 tabelas vivem em `public` com FK `auth.users` (`0082:30-35,89-95`) — inalcançáveis da conexão que só enxerga `control_plane` (`013:3-12`) |
| Sem conceito de grant/hook | O emissor do control-plane deriva aal da prova de MFA **da família** (`012:44-45`; `session-policy.ts:14-23`), não de claim injetada por hook SQL |
| `verify-operator.service.ts` morto (só spec importa) | grep em `frontend/src/internal/**`: único importador é `verify-operator.service.spec.ts:7-9` (§2.3.1) |
| Token do recovery ainda Supabase | `mfa-recovery-codes.service.ts:147-151` + pergunta aberta `mfa-recovery-supabase.ts:12-14` |

Equivalências já existentes: papel (`operators.role`, `012:31` + `RolesGuard` `roles.guard.ts:25-27`), active (`operators.active` `012:32` + `SessionStore.isActive` `session-store.ts:53`), aal2 (prova na família `mfa_verified_em`, `012:44-45`; snapshot `session-policy.ts:17-22`).

---

## 4. Pareceres D-02..D-05

Critérios por alternativa (C2/C4): custo, acoplamento, testabilidade, segurança, aderência, reversibilidade. **Recomendação técnica ≠ decisão** — quem decide é o HITL (§11).

### 4.1 D-02 — Verify: endpoint novo vs absorver em `/auth/session`; rotas/envelope recovery

Fato novo (§2.3.1): a absorção **já aconteceu** na fatia 1. O gate vivo usa `verdictFromOperatorSession` (`operator-gate.ts:119-146`), que decide sobre o snapshot: 401⇒unauthenticated, 403⇒denied, papel fora da allowlist⇒denied, `mfa!==true || aal!=='aal2'`⇒mfa-required, senão operator.

**Alternativa A — Absorver formalmente no `/auth/session` (recomendada).** Nenhum endpoint novo; o trabalho da fatia é (i) declarar o mapa de desfechos absorvido vs extinto (D-04), (ii) aposentar `verify-operator.service.ts` e seu spec, (iii) manter o retry 403-com-refresh já fiado (`internal-client.ts:470-479`).

| Critério | Avaliação |
|---|---|
| Custo | **Baixo**: o caminho já está fiado e testado na fatia 1; custo residual é SPEC/teste de paridade do mapa §3.5 |
| Acoplamento | Baixo: uma fonte de verdade de sessão (snapshot), sem segunda rota com semântica sobreposta |
| Testabilidade | Alta: matriz de casos sobre `verdictFromOperatorSession` + snapshot (§5) |
| Segurança | Boa com ressalva: o snapshot sai com 200 para aal1 (`AllowMfaPending`) — necessário à página MFA; o gate decide no cliente, mas **nenhum dado** além da própria sessão volta, e as rotas de negócio rechecão MFA no guard (`auth.guard.ts:49`) |
| Aderência | Total: é o desenho da fatia 1 (`operator-auth.controller.ts:153-161`) |
| Reversibilidade | **Fácil**: endpoint dedicado continua aditivo depois, se o HITL exigir os desfechos literais |

Desvios declarados vs legado (vão ao HITL em D-04): `first-access` sem correspondente; `operator-inactive` colapsa em 401→`unauthenticated`; papel≠super_admin é decidido no cliente sobre o snapshot (o servidor devolve 200 com o papel da própria sessão).

**Alternativa B — Endpoint verify novo** (ex.: `GET /auth/verify-operator`) reproduzindo os 7 desfechos com envelope v1 de erro. Custo médio (rota+guard customizado que distingue mfa-required de not-admin sem vazar access aal1 ao painel, + schema, + refiação do gate); acoplamento médio (segunda rota de sessão); testabilidade alta; segurança equivalente **se** o filtro não vazar o snapshot aal1; aderência média (quebra o desenho “snapshot é a autoridade” da fatia 1); reversibilidade média. Só se justifica se o HITL exigir `first-access`/`operator-inactive` como desfechos de servidor — o que arrasta D-04/B.

**Rotas/envelope do recovery** (independente de A/B, nomes finais são do ADR/HITL): sob o prefixo já existente `auth/mfa/*` (`operator-auth.controller.ts:163-222`), módulo novo com envelope `{version:'v1', data}`:

| Rota proposta | Guard | `data` |
|---|---|---|
| `POST auth/mfa/recovery-codes/generate` | `AuthGuard`+`RolesGuard('super_admin')`, **sem** AllowMfaPending | `{setId, codes:[10]}` — único lugar com plaintext |
| `GET auth/mfa/recovery-codes/status` | idem | `{total:10, remaining, low, codes:[{id, usedAt}]}` — whitelist §3.3 |
| `POST auth/mfa/recovery-codes/regenerate` | idem | `{confirmation}` no request strictObject; `data` igual ao generate |
| `POST auth/mfa/recovery-codes/consume` (só D-03/A) | `AuthGuard`+`@AllowMfaPending()` (exceção aal1, como enroll/challenge `:170-190`) | `{remaining}` ou erro nomeado |

`strictObject` rejeita `sub`/`user_id`/dono no payload nomeando o campo (`p_actor = Principal.sub`, molde fatias 2–3). Erros: envelope `{version:'v1', error}` com os rótulos legados do §3.3 preservados onde existirem.

### 4.2 D-03 — Consume: endpoint Nest vs manter RPC; destino do hook

**Alternativa A — Endpoint Nest com token aal1 do control-plane (recomendada).** O adapter consome na mesma transação (lock no set, lockout, hash, UPDATE condicional — §3.4) e, no sucesso, chama o mecanismo que já promove o TOTP: `markMfaVerified(sub, jti)` grava a prova na família (`mfa.usecases.ts:189-193`; `refresh.repository.ts:198-212`); o cliente rotaciona (`refresh`) para receber access aal2, espelhando o `refreshSession()` legado (`mfa-recovery-supabase.ts:96-103`) **sem** descartar a sessão do control-plane. O hook custom_access_token fica **extinto no caminho novo**: não há grant `session_id` porque a promoção vive na família do refresh (`012:44-45`), e o aal é derivado na emissão (`session-policy.ts:22`).

| Critério | Avaliação |
|---|---|
| Custo | Médio-alto: adapter transacional do consume (§5) + fiação rotate; recompõe tabelas/lockout/audit (D-05/A) |
| Acoplamento | Baixo no destino (consume e generate/status na mesma autoridade); **quebra** quem ainda consome código legado via Supabase — códigos emitidos pela RPC legada não existem nas tabelas novas (P-E4) |
| Testabilidade | Alta: PG real com reuso, lockout, concorrência (§5) |
| Segurança | Boa: sessão aal1 do control-plane é a mesma prova de identidade do TOTP; sem claim forjada; grant one-shot desnecessário (a prova mora na família, revogável por `revokeJti`/família) |
| Aderência | Total: reutiliza a promoção da fatia 1 em vez de manter segunda autoridade de aal |
| Reversibilidade | **Difícil** depois de cortado: religar o hook exige reativar `config.toml:297-299` e a RPC; durante a transição, manter os dois caminhos consome legado — decisão de cutover é do HITL |

Divergência declarada: o legado exige **re-login** após consumir (`mfa-recovery-supabase.ts:104-107`, RF-11). Na A, o operador rotaciona e segue aal2 na mesma sessão — **mais forte** que o legado em conveniência, mais fraco em “sessão nova limpa”. HITL confirma ou exige o re-login.

**Alternativa B — Manter RPC Supabase + hook nesta fatia.** Custo baixo imediato (nada muda no consume), mas: (i) exige sessão Supabase aal1 que o login migrado não cria — a pergunta aberta de `mfa-recovery-supabase.ts:12-14` continua aberta e o smoke do ciclo (PRD M8) precisaria de login Supabase paralelo só para o consume; (ii) generate/status migrados gravariam códigos para `operators.sub` enquanto o consume busca por `auth.uid()` — a identidade teria de ser a mesma (P-E1) **e** as tabelas teriam de ser as mesmas, o que reintroduz a dependência de topologia/grants de `public` que o spike S1 refutou (D-05/B); (iii) mantém `getSupabaseAccessToken` vivo em runtime (M2 do PRD só fecha com D-03/A). Reversibilidade fácil. **Não recomendada** — registrada porque o PRD a nomeia como comparável.

**Alternativa C — Endpoint Nest como proxy para a RPC legada: descartada.** `mfa_recovery_consume` exige `auth.uid()` e `session_id` do claim casando (`0083:185-188`); um proxy com service_role não tem `auth.uid()` e forjar o claim dentro do processo apaga a fronteira do guard (mesma razão da alternativa descartada nas fatias 2–3).

**Recomendação técnica**: A, com o destino do hook declarado “extinto no caminho novo, intocado no legado até 0 referências”. **Spike S-E2** (§9) prova promote+rotate antes do ADR fechar custo.

### 4.3 D-04 — Paridade dos gates legados no modelo control_plane

Mapa de equivalência (legado → control-plane):

| Passo legado | Equivalente control-plane | Paridade |
|---|---|---|
| sem/inválido JWT → 401 | `AuthGuard` sem Bearer/token inválido → 401 (`auth.guard.ts:33-42`) | ✅ |
| profile ausente/erro/timeout → 403 | sessão revogada/inativa → 403 do guard (`session-store.ts:50-55`); snapshot 401 se identidade some (`read-operator-session.usecase.ts:18-20`) | ⚠️ status diverge (401 vs 403) — veredito do cliente preservado (`unauthenticated` vs `denied`) |
| `must_change_password !== false` → `first-access` | **inexistente** — sem coluna (`012:27-35`), sem fluxo definir-senha do operador (`012:4-6`) | ❌ extinto ou B abaixo |
| `role !== super_admin` → 403 genérico | `RolesGuard('super_admin')` → 403 `operator-not-admin` nomeado nas rotas de negócio (`admin-reads.controller.ts:92-97`); no snapshot absorvido, decidido no cliente (`operator-gate.ts:136-138`) | ✅ observável; no verify absorvido, cliente-side |
| aal ≠ aal2 → `mfa-required` | MFA da **sessão** (família): guard exige `principal.mfa` p/ super_admin (`session-store.ts:60-65`); snapshot deriva aal (`session-policy.ts:22`) | ✅ mais forte (prova na família, não claim crua do token) |
| sem `internal_operators.active` → `operator-inactive` | `operators.active=false` → session 401 + `isActive` no guard | ⚠️ colapsa em 401/`unauthenticated` no verify; 403 no guard das rotas de negócio |
| erro/timeout em qualquer leitura → nega, 0 escrita | exceções sobem como 500 nomeado/deny do filtro; nenhuma escrita antes do gate | ✅ por construção (guard antes do use case) |

Nota: o atalho `service_role⇒aal2` do verify legado (§2.3.2) **não tem nem deve ter** equivalente — o recovery já o havia removido; o token do control-plane não carrega esse claim de usuário.

**Alternativa A — Equivalência declarada, `first-access` extinto (recomendada).** Premissa: todo operador migrado para `control_plane.operators` já concluiu a troca de senha no legado (a migração da fatia 1 importou credenciais; **inferência** — P-E2). Custo baixo; acoplamento zero com `profiles`; testabilidade alta (matriz §5); segurança igual ou melhor (aal da família é revogável por sessão); reversibilidade fácil (reintroduzir a coluna depois é aditivo). Risco: operador migrado que **ainda** devia trocar a senha entra direto no painel — só o spike P-E2 (conferir a população migrada) fecha isso.

**Alternativa B — Coluna `must_change_password` + fluxo definir-senha no control-plane.** Reproduz `first-access` literalmente. Custo alto (migration nova + tela/fluxo de troca + verdicts), acoplamento médio (nova superfície de auth), e colide com `012:4-6` (recuperação/troca de senha deliberadamente fora da fatia 1) e com §7 do PRD. Só se o HITL declarar que first-access do operador é requisito vivo — não é decisão técnica, é de produto.

**Alternativa C — Leitura dual das tabelas legadas** (`profiles`/`internal_operators` via adapter reserva B sobre `public`): reintroduz a topologia que o spike S1 refutou (`013:3-12`), mantém duas fontes de verdade para papel/active e exige grants novos. Descartada nos mesmos termos das fatias 2–3.

**Recomendação técnica**: A, com as três divergências da tabela (401-vs-403, papel cliente-side no verify absorvido, extinção do first-access) **escritas no ADR** e aprovadas no HITL — não escondidas como “paridade”.

### 4.4 D-05 — Segredos/hash dos códigos, revogação no regenerate, trilha

Ciclo de vida legado a preservar (§3.4): geração 15B→24 base32; só sha256 hex gravado; comparação XOR de todos os hashes sem early-exit; uso único por UPDATE condicional; lockout 5 falhas/15min com contador commitado em falha esperada; auditoria append-only sem código/hash (`generate|consume|invalid|reuse-denied|locked|regenerate`, `0082:111-113`); regenerate confirma→revoga set+grants+zera tentativas→emite, numa transação.

**Alternativa A — Adapter TS transacional sobre tabelas novas em `control_plane` (recomendada).** Espelho de `0082` sem `mfa_recovery_aal_grants` (D-03/A dispensa o grant): `code_sets` (FK `operators.sub`), `codes` (hash check `^[0-9a-f]{64}$`), `attempts`, `audit`; RLS FORCE por GUC de sub (molde `012:106-155`) sob `withControlPlaneAppRole` (`control-plane-app-role.ts:10-31`); grants só ao papel da app. No adapter: `randomBytes(15)` (`node:crypto`, precedente `mfa.usecases.ts:87`) → base32 minúsculo; `createHash('sha256')`; comparação com `timingSafeEqual` acumulando sem early-exit sobre os 10 hashes (equivalente prático do XOR de `0083:33-55` — inferência de desenho, spike S-E3); confirmação validada no domínio **antes** do repositório (0 escrita se divergir, molde `core.ts:283-291`); regenerate = 1 transação (lock no set → `revoked_at` → zera attempts → insere 10 → audit).

| Critério | Avaliação |
|---|---|
| Custo | Médio: 4 tabelas + adapter transacional; sem depender de grants em `public` (a conexão já enxerga `control_plane`, `013:3-12`) |
| Acoplamento | Baixo: SQL só no adapter; domínio puro não conhece hash nem lock. Acoplamento residual: códigos legados não consumidos morrem no cutover (P-E4) |
| Testabilidade | Alta: PG real prova generate→status→regenerate→consume, lockout e concorrência (§5) |
| Segurança | Boa: plaintext só no retorno do use case (nunca em log/erro/response de erro); sessão promovida **não** é revogada no regenerate — paridade com o legado (que só apaga grants pendentes, `0083:412-413`); trilha sem código/hash por CHECK de ação + whitelist |
| Aderência | Total: reserva B transacional ratificada (014) |
| Reversibilidade | **Média**: trocar o adapter depois é reescrever SQL; voltar ao legado durante a transição é religar o client HTTP |

**Alternativa B — Reusar tabelas/RPCs `public` legadas** via grants ao papel da app apontando à conexão Supabase local. Resolve a migração de códigos vivos, mas: topologia nova (a conexão do control-plane não enxerga `public` no staging provado, `013:3-12`); consume **inviável** pela RPC (exige `auth.uid()`/claim, §4.2/C) — ou seja B só serve se D-03=B, e aí importa as duas dependências. Custo médio-alto contínuo de topologia/grants (E2). Não recomendada salvo decisão conjunta D-03=B.

**Alternativa C — Funções SQL copiadas para `control_plane` com `p_actor`.** Refutada para leitura pelo spike S1 (`013:3-12`) e desnecessária: o adapter A já roda SQL parametrizado na mesma transação. Cópia só adiciona um segundo corpo para manter em paridade com o legado vivo. Não recomendada.

**Recomendação técnica**: A. **HITL**: destino dos códigos legados não consumidos (migrar hashes para as tabelas novas num backfill ops, ou declarar órfãos e exigir regenerate no primeiro acesso) e a semântica “sessão já promovida não é revogada pelo regenerate” herdada do legado.

---

## 5. Estratégia de prova (PG real: generate/status/regenerate/consume, 2 donos, replay/revogação)

Desenho proposto para implementação/QA (não executado aqui). Molde fatias 2–3: IT contra PG real, fixture descartável, 2 operadores (A `super_admin`+MFA verificado, B sem papel ou MFA pendente), limpeza ao final. Nenhuma afirmação de produção.

| # | Cenário | Prova observável |
|---|---|---|
| 1 | Verify absorvido: sem sessão → 401; aal1 → `mfa-required`; papel≠super_admin → `denied`; inativo → 401/`unauthenticated`; super+MFA → `operator` | Matriz contra `verdictFromOperatorSession` + snapshot (§3.5/D-04); desvios declarados conferem, não somem |
| 2 | generate (A com MFA) | 200 com 10 códigos base32/24 uma única vez; no banco só sha256 hex (64) ×10, 0 plaintext; 2º generate ⇒ 409 `active-set-conflict`, 0 escrita nova além da auditoria? (legado: conflito sem emitir — conferir contagem) |
| 3 | status após generate e após 1 consumo | `{total:10, remaining:9, low:false, codes:[{id, used_at}]}`; 0 hash/plaintext em qualquer campo |
| 4 | regenerate sem confirmação / confirmação errada | 409 `confirmation-required`; contagens e `revoked_at` inalterados (0 escrita) |
| 5 | regenerate com confirmação | Set antigo `revoked_at` preenchido, attempts zerado, 10 novos no 200; **código antigo não consome** (`code-invalid`/`code-used` conforme §3.4), código novo consome |
| 6 | consume válido (sessão aal1 do dono) | 1 sucesso; `used_at` preenchido; snapshot/refresh seguinte ⇒ aal2 (`markMfaVerified`); auditoria `consume` sem código/hash |
| 7 | consume replay: mesmo código 2× (sequencial e 2 sessões concorrentes) | Exatamente 1 sucesso; 2ª ⇒ `code-used`/`reuse-denied` auditado; contagens íntegras |
| 8 | consume sem sessão válida / sessão de outro dono / código de outro dono | Negado nomeado (`session-mismatch` ou `forbidden`), 0 escrita de uso, **0 vazamento** do dono alheio |
| 9 | lockout: 5 falhas ⇒ travado 15min | 5ª falha ⇒ `locked` + `retry_after_seconds`; tentativa seguinte (mesmo código certo) negada até expirar; contador/audit commitados por tentativa |
| 10 | autorização nas rotas generate/status/regenerate | B (sem papel) e MFA-pendente ⇒ 403 nomeado (`operator-not-admin`/`operator-mfa-required`) com 0 escrita; campo de dono no payload ⇒ 400 nomeando o campo |
| 11 | erro forçado no meio (ex.: falha no INSERT do regenerate) | Rollback total: set anterior continua ativo, nenhum código órfão |
| 12 | smoke de tela (mfa page generate; home status/regenerate; challenge consume) | Efeito visível + dialog de exibição única; 0 chamada às 2 Edges nos caminhos migrados |

---

## 6. D-06 — Golden e paridade (BLOQUEADO sem baseline)

Golden continua **BLOQUEADO**: não existe baseline registrada das 2 bordas (entrada→estado final+trilha) e este parecer não executou nenhuma chamada — nenhum número de paridade é afirmado. A matriz §5 é o substituto executável: compara efeito final contra o comportamento **lido** nos corpos vigentes (§3). Quando o baseline existir (fixture versionada de operador/códigos), a comparação canônica é: mesmo input contra a Edge+RPC legadas (sessão Supabase local) e contra os endpoints v1, conferindo estado final das tabelas de códigos, retorno observável (incl. whitelists e rótulos) e a auditoria — **com os desvios de D-04 declarados** (first-access extinto, 401-vs-403, re-login vs rotate em D-03/A).

---

## 7. Riscos

| ID | Risco | Evidência | Mitigação proposta |
|---|---|---|---|
| R-E1 | Gate divergente silencioso: `first-access` some sem HITL e operador que devia trocar senha entra | `012:27-35` sem coluna; `0083`/`core.ts:198` | D-04/A declara a extinção; P-E2 confere a população migrada antes do ADR |
| R-E2 | Verify absorvido decide papel no cliente; servidor devolve 200 aal1 com papel — quem chamar a sessão direto pode confundir “200” com acesso | `operator-gate.ts:136-142`; `operator-auth.controller.ts:153-161` | Rotas de negócio já rechecam no guard; documentar no ADR que snapshot ≠ autorização |
| R-E3 | Hook extinto quebra consume de código legado via Supabase em janela de transição | `0084:62-81`; `config.toml:297-299` | Cutover único por borda (sem dupla escrita, PRD §7); códigos legados com destino declarado (D-05/HITL) |
| R-E4 | Segredo fora do 200: adapter sem whitelist deixa `code_hash`/plaintext escapar em status/erro/log | molde do risco em `core.ts:191,209,303-312` | Whitelist no adapter + schema strictObject de resposta; cenário §5.3/§5.10 com grep de hash no corpo |
| R-E5 | Regenerate sem revogação completa (set novo sem revogar o anterior, ou grants/sessões pendentes) | `0083:397-421` (lock+revoke+issue numa transação) | Transação única com `FOR UPDATE` (D-05/A); cenário §5.5 prova código antigo morto |
| R-E6 | Claims forjadas se alguém implementar proxy Nest→RPC legada para “aproveitar” o consume | `0083:185-188` exige auth.uid/claim | Alternativa C descartada (§4.2); nunca `set_config` de claims |
| R-E7 | Corrida no consume/regenerate (2 sessões, mesmo código) | lock do set em `0083:191-196` | `FOR UPDATE`/UPDATE condicional no adapter; cenários §5.5/§5.7 com 2 sessões |
| R-E8 | Sessão promovida sobrevive ao regenerate — código revogado não derruba sessão aal2 já emitida | legado só apaga grants pendentes (`0083:412-413`) | Paridade declarada; revogar sessão é capacidade nova (fora do escopo, HITL se quiser) |
| R-E9 | E2/topologia: provar em fixture local e afirmar isolamento de produção; ou grants de `public` assumidos sem ops | `013:3-12`; `014:23-28` | Tabelas novas em `control_plane` (D-05/A) contornam a topologia; 0 afirmação de produção |
| R-E10 | `verify-operator.service.ts` morto continua importado por spec e mascara o M2 (“0 chamadas”) | §2.3.1 | Aposentar service+spec na implementação; grep de `/functions/v1` nos caminhos migrados |

## 8. Premissas não validadas

Do PRD (`PRD.md:91-100`): PRE-01 (reserva B cobre as bordas) — §4.4/A, **aberta**; PRE-02 (verify absorvível sem perder desfecho) — **refutada em parte**: perde `first-access` e distingue inactive por 401 (§4.3), absorção só fecha com HITL; PRE-03 (consume Nest OU RPC compatíveis) — §4.2, **aberta** (RPC exige sessão que o login migrado não cria); PRE-04 (gates com equivalente sem claim forjada) — §4.3, **aberta** salvo first-access; PRE-05 (ciclo de vida preservado) — §4.4, **aberta**; PRE-06 (frontend preserva superfícies) — §5.12, **aberta**; PRE-07 (2 donos descartáveis) — §5, **aberta**; PRE-08 (golden bloqueado) — §6, **aberta**; PRE-09 (escopo fechado) — **aberta** por natureza; PRE-10 (0 produção) — linguagem vigiada, **aberta**.

Novas (P-E*):

| ID | Premissa | Como validar |
|---|---|---|
| P-E1 | `operators.sub` (control_plane) é o mesmo uuid do `auth.users.id`/`profiles.id` legado da população migrada | Conferir fixture de migração da fatia 1 / spike S-E1 com 1 operador real de staging |
| P-E2 | Nenhum operador migrado está com `must_change_password=true` pendente (extinção do first-access é segura) | Consulta à população migrada em staging (ops); se houver pendente ⇒ D-04/B |
| P-E3 | `markMfaVerified`+rotate produz sessão indistinguível do verify TOTP (aal2 no snapshot e nos guards) | Spike S-E2 (§9) |
| P-E4 | Códigos legados não consumidos em `public` podem ser declarados órfãos (ou migrados por backfill ops) sem bloquear o regenerate dos operadores | Decisão HITL em D-05 + contagem em staging |
| P-E5 | Comparação `timingSafeEqual` acumulativa sobre os 10 hashes preserva a propriedade do XOR legado (sem vazamento por posição) | Spike S-E3 / revisão de segurança na fase de implementação |

## 9. Spikes propostos (timeboxed, **não executados**)

| ID | Spike | Timebox | Pergunta que responde | Registra em |
|---|---|---|---|---|
| S-E1 | Matriz do verify absorvido: montar fixture com os 6 casos de §3.5 (sem sessão, aal1, papel errado, inativo, erro de leitura, super+MFA) contra `/auth/session`+`verdictFromOperatorSession` e diffar contra a tabela §3.2 | ≤1h, só fixture local | PRE-02/P-E1 → lista exata de desvios para o ADR (D-02/D-04) | RESEARCH (adição) ou ADR |
| S-E2 | Protótipo do consume: adapter mínimo consumindo 1 código e chamando `markMfaVerified(sub, jti)`, depois `refresh` — conferir snapshot aal2 e guard das rotas de negócio | ≤2h após S-E1 | P-E3 → custo real de D-03/A e destino do re-login | ADR |
| S-E3 | Protótipo generate+regenerate transacional (tabela temporária em staging) com falha forçada no meio e concorrência de 2 consumes | ≤1h | P-E5, PRE-01/PRE-05 → desenho de lock/comparação de D-05/A | ADR |

Nenhum spike foi rodado para este parecer; resultados acima não existem ainda.

## 10. Evidência executada nesta sessão

Comando: `node -e "import('./.opencode/plugins/lib/prd-adr-pipeline/checks.mjs').then(m=>process.stdout.write(JSON.stringify(m.runPrdChecks(process.cwd()))))"`

Saída crua (2026-12-15):

```json
{"ok":true,"results":[{"id":"PRD-01","status":"PASS","detail":"PRD.md com as 7 seções obrigatórias conformes"},{"id":"ADR-01","status":"PASS","detail":"ADR-INDEX.md 1:1 com ADRs/<dir>/ (sem órfãos)"},{"id":"ADR-02","status":"PASS","detail":"ADR-INDEX.md: sequência e branch conformes"}]}
```

PRD-01 PASS confere com o §16 aprovado. Nenhum outro comando (teste, build, smoke, banco) foi executado ou é reivindicado.

## 11. Perguntas abertas e pontos de HITL

1. **D-02**: aprova absorver o verify no `/auth/session` já fiado (A), aposentar `verify-operator.service.ts`, e as rotas/envelope do recovery sob `auth/mfa/recovery-codes/*`? Ou exige endpoint verify dedicado com os 7 desfechos literais (B)?
2. **D-03**: aprova o consume como endpoint Nest com promoção via `markMfaVerified`+rotate (A) — extinguindo o hook no caminho novo e **trocando o re-login obrigatório por rotate na mesma sessão**? Se não, aceita manter RPC+hook com login Supabase paralelo só para o consume (B)?
3. **D-04**: aprova a equivalência declarada com `first-access` **extinto** e os desvios 401-vs-403/papel-cliente-side escritos no ADR (A)? Quem confere P-E2 (população migrada sem pendência de troca de senha)?
4. **D-05**: aprova tabelas novas em `control_plane` com adapter transacional (A)? Destino dos códigos legados não consumidos: backfill ops ou órfãos com regenerate obrigatório no primeiro uso?
5. **D-06**: golden segue BLOQUEADO até a fixture da §6 existir — quem produz a fixture e quando? A matriz §5 é aceite suficiente para esta fatia?
6. **E2/topologia**: qual listener/DSN serve o control-plane em staging para as tabelas novas (nenhum grant em `public` é necessário na A) — decisão de ops fora deste parecer; nenhuma afirmação de produção.

## 12. Handoff

- **Arquivo**: `.spec/prd/control-plane-edge-auth-nest/RESEARCH.md` (este; md-only, parecer anexo, sem decisão).
- **Li**: PRD integral (`PRD.md:1-309`); edges `verify-operator/{core,index}.ts` e `mfa-recovery-codes/{core,index}.ts` integrais; migrations `0082`/`0083`/`0084` integrais; consumidores `verify-operator.service.ts`, `mfa-recovery-codes.service.ts`, `mfa-recovery-supabase.ts`, `mfa-recovery-codes.ts`, páginas mfa/home, challenge e dialog; padrão fatias 1–3 (`operator-auth.controller.ts`, `read-operator-session.usecase.ts`, `session-policy.ts`, `session-store.ts`, guards, `admin-reads/writes.module.ts`, `013`/`014`, `control-plane-app-role.ts`); precedente `control-plane-admin-writes-nest/RESEARCH.md`; brain `control-plane-edge-auth-ciclo`, `edge-01-mfa-recovery-codes-implementation`, `adr-001-mfa-recovery-codes-r1c-hook`, `control-plane-auth-ciclo` (leitura integral).
- **Pareceres**: D-02 absorver no `/auth/session` + rotas recovery sob `auth/mfa/recovery-codes/*` (§4.1/A vs endpoint novo); D-03 consume Nest com `markMfaVerified`, hook extinto no caminho novo (§4.2/A vs manter RPC vs proxy descartado); D-04 equivalência declarada com first-access extinto (§4.3/A vs coluna+fluxo vs leitura dual); D-05 reserva B sobre tabelas novas em `control_plane` (§4.4/A vs reuso de `public` vs funções copiadas). D-06 BLOQUEADO (§6).
- **Divergências registradas**: verify já absorvido em runtime (`verify-operator.service.ts` sem consumidor — PRD o lista como vivo); Edges divergem no atalho service_role do resolveAal; token do recovery ainda é Supabase (pergunta aberta no código); snapshot não distingue os desfechos legados e inactive colapsa em 401; brain confere com o código nos dois temas.
- **Fontes**: locais com `arquivo:linha` (§2.1); brain com paths (§2.2); nenhuma externa nova (§0).
- **Riscos**: R-E1..R-E10 (§7). **Premissas**: PRE-01..PRE-10 + P-E1..P-E5 (§8), nenhuma promovida a fato (PRE-02 refutada em parte).
- **HITL**: §11, antes do ADR. Spikes S-E1..S-E3 propostos e **não executados** (§9). Nenhum ADR, SPEC, TASKS, código, estado ou Jira produzido aqui.

---

## 13. Fontes externas (formato URL + data)

> Nenhuma recomendação nova nasce destas URLs — registram apenas a direção já ratificada nas fatias 1–3. As fontes substantivas deste parecer são locais (`arquivo:linha`, §2.1/§2.2). A única URL substantiva é a do hook legado, já citada no corpo que a implementa.

- Custom access token hook (reivindicado por `0084:8-12` como fonte da claim `session_id`): https://supabase.com/docs/guides/auth/auth-hooks/custom-access-token-hook — citada no código legado, consulta original 2026-11-21 (brain `adr-001-mfa-recovery-codes-r1c-hook`).
- NestJS — Modules: https://docs.nestjs.com/modules — direção ratificada nas fatias 1–3 (brain `control-plane-auth-ciclo`, 2026-12-06).
