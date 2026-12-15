<!-- scope: adr/ADR-001 -->
# Execution Backlog — ADR-001: bordas de auth do operador no Nest (verify absorvido na sessão, recovery-codes no control-plane)

## 1. Traceability Context

- **Layout vigente (por ADR)**: `Source ADR`: `.spec/prd/control-plane-edge-auth-nest/ADRs/ADR-001-edge-auth-borda/ADR.md` · `Source SPEC`: o `SPEC.md` do mesmo diretório. Não há `PLAN.md` — o ADR já é o plano.
- **Goal**: explodir cada um dos 17 `RF`/`NFR` da SPEC em ticket TDD-ready, com metadados, BDD de sucesso/falha/borda e teste antes da implementação. **RF-01..RF-03 (spikes S-E1/S-E2/S-E3) são as primeiras tasks executáveis**: o subcontexto novo (RF-05..RF-09) só nasce com os três vereditos binários registrados; spike que refuta o desenho volta como achado ao ADR em vez de virar implementação.
- **Escopo desta revisão (2026-12-15)**: somente este arquivo e `SPEC.md` no diretório do ADR. **Nenhuma task abaixo foi executada**; nenhuma dependência, migration, config, estado, branch, commit ou PR foi criado.
- **Decisões fixas (D-02..D-05 + fechamentos do ADR §4)**: verify absorvido no `/auth/session` sem endpoint novo e snapshot inalterado; recovery-codes sob `auth/mfa/recovery-codes/*` com envelope v1 e plaintext só no 200 de generate ou regenerate; consume aal1 sob `@AllowMfaPending` com promoção na família mais rotate na mesma TX, hook extinto no caminho novo; equivalência declarada com `first-access` extinto, inactive em 401 colapsado no snapshot e atalho `service_role` não portado; migration `015` com tabelas espelho da `0082` sem grants de aal, reserva B transacional, códigos legados órfãos por padrão e backfill **bloqueado** em RF-13/Q-01.
- **Rastreio**: PRD §16 aprovado (`PRD.md:303-309`); RF-01..RF-06 e NFR-01..NFR-05 do PRD em `PRD.md:110-122`; RESEARCH (363 linhas) com divergências §2.3, inventário §3 e prova §5; Jira `AF-11` em Development Ready; divergências D-06 BLOQUEADO e E2 aberto (SPEC §13.2).
- **Brain**: notas lidas integralmente neste ciclo: `regras/projetos/atlas-financeiro/control-plane-edge-auth-decisoes`, `regras/projetos/atlas-financeiro/control-plane-edge-auth-ciclo`. Nenhum achado do brain é fonte de estado de arquivo — os fatos vêm de `arquivo:linha` na `SPEC.md` §13.1.

## 2. Sprint Summary

| Phase | Task ID | Type | Priority | Risk | Complexity | Status |
|---|---|---|---|---|---|---|
| P0 — spike S-E1 | RF-01 | Test | P0 | High | 2 | Todo |
| P0 — spike S-E2 | RF-02 | Test | P0 | High | 3 | Todo (depende de RF-01) |
| P0 — spike S-E3 | RF-03 | Test | P0 | High | 3 | Todo (depende de RF-01) |
| P0 — contrato | RF-04 | API | P0 | High | 3 | Todo |
| P0 — migration+módulo | RF-05 | API | P0 | High | 5 | Todo |
| P0 — códigos | RF-06 | API | P0 | High | 3 | Todo |
| P0 — códigos | RF-07 | API | P0 | Medium | 2 | Todo |
| P0 — códigos | RF-08 | API | P0 | High | 4 | Todo |
| P0 — consume | RF-09 | API | P0 | High | 5 | Todo |
| P0 — authz | RF-10 | API | P0 | High | 3 | Todo |
| P1 — frontend | RF-11 | API | P0 | High | 5 | Todo |
| P1 — smoke | RF-12 | Test | P0 | High | 4 | Todo (D-06 sem baseline) |
| P1 — backfill | RF-13 | Infra | P2 | High | 3 | Bloqueada por Q-01 (humano+ops) |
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
    RF-02 --> RF-05
    RF-03 --> RF-05
    RF-04 --> RF-05
    RF-05 --> RF-06
    RF-05 --> RF-13
    RF-06 --> RF-07
    RF-07 --> RF-08
    RF-08 --> RF-09
    RF-06 --> RF-10
    RF-07 --> RF-10
    RF-08 --> RF-10
    RF-09 --> RF-10
    RF-05 --> NFR-01
    RF-10 --> RF-11
    RF-10 --> NFR-02
    RF-11 --> RF-12
    RF-12 --> NFR-03
    RF-12 --> NFR-04
    NFR-01 --> NFR-04
    NFR-02 --> NFR-04
    NFR-03 --> NFR-04
```

Todos os 17 IDs aparecem no grafo; 0 ciclo e 0 órfão (raízes `RF-01` spike S-E1 e `RF-04` contrato). RF-01 é a primeira task executável: sem a matriz do verify absorvido registrada, RF-02/RF-03/RF-05 não implementam sobre o mapa de vereditos. RF-04 pode ser escrita em teste em paralelo aos spikes. **RF-13** nasce bloqueada por Q-01: aparece no grafo como especialista dependente de RF-05, mas não destrava nenhuma outra task e não executa sem HITL de humano mais ops. **D-06** mantém golden formal BLOQUEADO (RF-12/NFR-03) e **E2** é pré-condição de qualquer frase de isolamento (NFR-03/NFR-04) — nenhuma é pré-condição de escrita de teste.

---

## 4. Task Backlog

### RF-01 — Spike S-E1: matriz do verify absorvido contra snapshot e gate

- **Source SPEC**: `SPEC.md` §8.1 RF-01 · §5.3 · §13.2 (P-E1)
- **Constraint Ref**: `ADR.md` §11 Q-02; RESEARCH §9 S-E1, §2.3.1, §3.5; `operator-gate.ts:119-146`; `internal-client.ts:441-479`; `read-operator-session.usecase.ts:18-20`; `verify-operator/core.ts:190-215`
- **Depends on**: — (raiz do grafo; primeira task executável)
- **Dependency Type**: Hard
- **Layer**: PG real de staging local + cliente de teste (gate puro) + registro no artefato da task; nenhum arquivo de produto novo
- **Task Type**: Test
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: veredito binário registrado (matriz caso a caso confere com §5.3 ou lista de desvios novos ao ADR) com saída crua, sem DSN/segredo; inclui a prova por grep do consumidor morto
- **Framework Detail**: fixture com os 6 casos (sem sessão, sessão aal1, papel diferente de `super_admin`, operador inactive, erro de leitura simulado no use case de sessão, `super_admin` com MFA) exercitados contra `GET /auth/session` e `verdictFromOperatorSession`; diff contra a ordem de `verify-operator/core.ts:190-215`

#### Contexto e impacto de domínio

- **Description**: responder, com execução real, quais desfechos legados o verify absorvido reproduz, quais divergem por desenho e se aparece desvio novo não mapeado. É também a prova que aposenta o service morto sem janela sem guarda: grep mostrando que só `verify-operator.service.spec.ts:7-9` importa `createVerifyOperatorService` em runtime.
- **Domain Impact**: é o gate de desenho da absorção; sem a matriz, RF-11 removeria um arquivo às cegas e RF-10 provaria o mapa errado.

#### 🛡️ Enforcement técnico

- **Rule**: ADR §4 linhas 1/5/6, §11 Q-02; SPEC §5.3.
- **Failure Mode**: matriz montada só lendo código (sem executar snapshot e gate); desvio tratado como "paridade" sem nomeá-lo; grep de consumidor feito sobre spec em vez de runtime.

#### ✅ Critérios de aceite (BDD)

- **Cenário 1 (Sucesso)**: **Dado** a fixture com os 6 casos, **Quando** snapshot e gate executam, **Então** cada veredito confere com a tabela de §5.3 e a lista de desvios fica registrada item a item.
- **Cenário 2 (Falha)**: **Dado** qualquer caso divergindo fora do mapa congelado, **Quando** o diff roda, **Então** o spike para com achado nomeado ao ADR e RF-05/RF-11 não implementam sobre ele.
- **Cenário 3 (Borda)**: **Dado** operador inactive, **Quando** o snapshot responde, **Então** o veredito é 401 seguido de `unauthenticated` no cliente — caso esperado fechado no ADR, não falha do spike.

#### 🛠️ Implementação (TDD — teste primeiro)

1. Escrever a matriz como spec executável antes de rodar: 6 casos com veredito esperado dos dois ramos (confere com §5.3 ou achado).
2. Executar contra PG real de staging mais o gate puro; registrar vereditos por caso e o grep de consumidores.
3. Lavrar o veredito binário item a item; no ramo achado, nomear o desvio e parar — RF-02/RF-03/RF-05 não nascem sobre mapa errado.

#### 🏁 DoD (binário)

1. **PASS se** os 6 casos têm veredito executado registrado e conferem com §5.3; **FAIL se** inferência sem execução.
2. **PASS se** todo desvio novo está nomeado como achado ao ADR; **FAIL se** desvio silencioso ou rotulado paridade.
3. **PASS se** o grep prova 0 consumidor em runtime fora do spec do service morto; **FAIL se** consumidor vivo aparecer sem substituta nomeada.

---

### RF-02 — Spike S-E2: consume protótipo com markMfaVerified e rotate

- **Source SPEC**: `SPEC.md` §8.1 RF-02 · §5.4 · §13.2 (P-E3)
- **Constraint Ref**: `ADR.md` §11 Q-03; RESEARCH §9 S-E2, §4.2 A; `mfa.usecases.ts:189-193`; `refresh.repository.ts:198-212`; `session-policy.ts:14-23`
- **Depends on**: RF-01
- **Dependency Type**: Hard
- **Layer**: PG real de staging (fixture descartável) + registro no artefato da task; protótipo não vira código de produto
- **Task Type**: Test
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: veredito binário (promoção indistinguível do TOTP ou achado de atomicidade) com snapshot antes/depois, sem token no registro
- **Framework Detail**: adapter mínimo consumindo 1 código em fixture e executando o `UPDATE` de promoção da família na mesma TX; em seguida refresh real emitindo access novo e leitura do snapshot e dos guards

#### Contexto e impacto de domínio

- **Description**: provar o coração de D-03: consumir código aal1 promove a sessão pela família e o rotate seguinte sai aal2, sem hook, sem grant por `session_id` e sem re-login. Mede também se consume e promoção fecham na mesma TX (falha entre eles não pode queimar código sem promover).
- **Domain Impact**: sem esta prova, RF-09 pode nascer queimando código em erro de promoção ou promovendo sem consumo válido.

#### 🛡️ Enforcement técnico

- **Rule**: ADR §4 linha 3; SPEC §5.4; RESEARCH §9 S-E2.
- **Failure Mode**: protótipo promovendo por UPDATE avulso fora da TX do consume; medir só o snapshot sem conferir os guards; token real no registro do spike.

#### ✅ Critérios de aceite (BDD)

- **Cenário 1 (Sucesso)**: **Dado** sessão aal1 do dono e código válido, **Quando** consume mínimo e rotate rodam, **Então** snapshot sai `mfa:true` mais aal2 e rota de negócio libera.
- **Cenário 2 (Falha)**: **Dado** falha forçada entre marcar uso e promover, **Quando** a TX roda, **Então** rollback total — código segue não usado e sessão segue aal1.
- **Cenário 3 (Borda)**: **Dado** access cujo `jti` não resolve família do sub, **Quando** a promoção roda, **Então** 0 linha promovida e o consume falha nomeado, sem promoção silenciosa.

#### 🛠️ Implementação (TDD — teste primeiro)

1. Escrever o roteiro S-E2 como IT executável antes de rodar: fixture aal1, consume mínimo, rotate, snapshot esperado nos dois ramos.
2. Executar em PG real; registrar snapshot antes/depois e o resultado da falha forçada.
3. Lavrar o veredito e o desenho final (SQL de promoção dentro da TX do adapter) para RF-09.

#### 🏁 DoD (binário)

1. **PASS se** pós-rotate o snapshot é aal2 com `mfa:true` e os guards liberam; **FAIL se** qualquer um dos três divergir.
2. **PASS se** falha entre uso e promoção ⇒ rollback total conferido por contagem; **FAIL se** código queimado sem promoção.
3. **PASS se** o protótipo não vira código de produto fora de RF-09/RF-05; **FAIL se** resíduo em `src/`.

---

### RF-03 — Spike S-E3: generate/regenerate transacional, comparação e concorrência

- **Source SPEC**: `SPEC.md` §8.1 RF-03 · §5.4 · §13.2 (P-E5)
- **Constraint Ref**: `ADR.md` §11 Q-03; RESEARCH §9 S-E3, §3.4, §7 R-E7; `0083:64-108,224-245,374-422`
- **Depends on**: RF-01
- **Dependency Type**: Hard
- **Layer**: PG real de staging (tabela temporária de spike) + registro no artefato da task
- **Task Type**: Test
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: veredito binário (rollback total mais 1 sucesso sob concorrência, ou achado) com contagens antes/depois e desenho de comparação lavrado
- **Framework Detail**: protótipo generate mais regenerate em 1 TX com falha forçada no meio; 2 sessões consumindo o mesmo código; comparação acumulativa sem early-exit sobre os 10 hashes (inspecionada no desenho)

#### Contexto e impacto de domínio

- **Description**: provar as três propriedades físicas do ciclo: regenerate é tudo-ou-nada, o mesmo código não produz 2 sucessos sob corrida, e a comparação percorre todos os hashes em qualquer caminho — a propriedade que o XOR legado garantia em PL/pgSQL.
- **Domain Impact**: sem esta prova, RF-06..RF-09 nascem confiando em transação e comparação nunca exercitadas sob falha e concorrência reais.

#### 🛡️ Enforcement técnico

- **Rule**: ADR §4 linha 7; SPEC §5.4, §7.1; RESEARCH §9 S-E3.
- **Failure Mode**: concorrência simulada com 1 sessão ou pool fake; falha simulada sem erro real de banco; comparação com early-exit escondido no protótipo.

#### ✅ Critérios de aceite (BDD)

- **Cenário 1 (Sucesso)**: **Dado** falha forçada no meio do regenerate, **Quando** a TX roda, **Então** set anterior continua ativo e nenhum código novo fica órfão.
- **Cenário 2 (Falha)**: **Dado** qualquer escrita parcial ou 2 sucessos observados, **Quando** o spike roda, **Então** o desenho volta como achado registrado e RF-08/RF-09 não implementam sobre ele.
- **Cenário 3 (Borda)**: **Dado** código errado e código certo comparados, **Quando** a comparação roda, **Então** o desenho percorre os 10 hashes nos dois caminhos (posição do match não encurta).

#### 🛠️ Implementação (TDD — teste primeiro)

1. Escrever o roteiro S-E3 como IT executável antes de rodar: falha forçada, 2 sessões concorrentes, contagens esperadas dos dois ramos.
2. Executar em PG real; registrar contagens e término por sessão.
3. Lavrar o veredito com o desenho final de lock, UPDATE condicional e comparação para RF-06..RF-09.

#### 🏁 DoD (binário)

1. **PASS se** falha forçada ⇒ contagens idênticas ao estado inicial e set anterior ativo; **FAIL se** qualquer linha parcial ou órfã.
2. **PASS se** concorrência ⇒ exatamente 1 sucesso e 1 negação nomeada; **FAIL se** 0, 2 ou erro cru.
3. **PASS se** o desenho de comparação sem early-exit está lavrado para revisão de segurança; **FAIL se** veredito sem desenho inspecionável.

---

### RF-04 — Contrato v1 aditivo: 4 schemas recovery-codes (sessão intocada)

- **Source SPEC**: `SPEC.md` §8.1 RF-04 · §5.3 · §7.1
- **Constraint Ref**: `ADR.md` §4 linhas 1–3; PRD RF-01..RF-06/NFR-01; RESEARCH §4.1; `v1/index.ts:891-961` e fim do arquivo; `frontend/src/contract/v1.ts`
- **Depends on**: — (raiz do grafo)
- **Dependency Type**: Hard
- **Layer**: `public` — `backend/libs/shared-contracts/src/v1/index.ts`; reexport em `frontend/src/contract/v1.ts`
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: 4 pares request/response (`operatorRecoveryCodeListResponse`/`Envelope`, `operatorRecoveryCodeStatusResponse`/`Envelope`, `operatorRecoveryCodesRegenerateRequest`/`Envelope`, `operatorRecoveryCodeConsumeRequest`/`Envelope` com outcome discriminado), envelope de erro reusado; `libs/shared-contracts/src/v1/__tests__/operator-recovery-codes-contract.spec.ts`
- **Framework Detail**: Zod `strictObject`, `version: z.literal('v1')`; codes com tupla de 10 itens e pattern `^[a-z2-7]{24}$`; consume com outcome tipado (`ok` discriminado, `attemptsRemaining` e `retryAfterSeconds` opcionais); nenhum schema existente editado — `operatorSessionEnvelope` byte-a-byte intocado

#### Contexto e impacto de domínio

- **Description**: acrescentar as 4 formas ao fim do v1 sem tocar schemas existentes. O envelope é o vigente (`version` mais `data`); requests são body vazio, confirmação e código; responses declaram a whitelist e o plaintext só onde ele pode existir.
- **Domain Impact**: congela a borda Nest para frontend antes das rotas; sem isso o client de RF-11 fica invisível aos testes e o snapshot pode ser editado por inércia.

#### 🛡️ Enforcement técnico

- **Rule**: D-02/D-03 (`ADR.md` §4 linhas 1–3); SPEC §5.3; acréscimo aditivo.
- **Failure Mode**: aceitar `user_id`/`sub`/`sessionId` de dono; tipar plaintext fora de generate ou regenerate; editar o schema de sessão; outcome do consume sem discriminante tipado.

#### ✅ Critérios de aceite (BDD)

- **Cenário 1 (Sucesso)**: **Dado** payloads válidos das 4 rotas, **Quando** os schemas validam, **Então** aceitam sob `version: 'v1'` e o outcome do consume parseia nos dois ramos.
- **Cenário 2 (Falha)**: **Dado** campo de dono ou `sessionId`, **Quando** `safeParse` roda, **Então** rejeita nomeando o campo.
- **Cenário 3 (Borda)**: **Dado** lista com 9 ou 11 códigos, **Quando** o schema de resposta valida, **Então** rejeita — o contrato declara exatamente 10.

#### 🛠️ Implementação (TDD — teste primeiro)

1. `operator-recovery-codes-contract.spec.ts`: TDD FIRST — sucesso das 4 formas, proibidos nomeados, sessão intocada; rodar e observar falha antes dos schemas.
2. `v1/index.ts`: acrescentar os 4 pares no fim do arquivo, exportar tipos inferidos, sem tocar nenhum schema existente.
3. `frontend/src/contract/v1.ts`: reexportar os novos nomes; nenhum import de app/service/provider.

#### 🏁 DoD (binário)

1. **PASS se** os 4 pares parseiam e 0 campo proibido é aceito; **FAIL se** qualquer proibido passa.
2. **PASS se** `git diff` de `index.ts` contém só adições e `operatorSessionEnvelope` sem diff; **FAIL se** linha existente modificada.
3. **PASS se** pattern de 10 códigos vale nos dois envelopes de lista; **FAIL se** tamanho livre aceito.

---

### RF-05 — Migration 015 e esqueleto do subcontexto recovery-codes (D-05)

- **Source SPEC**: `SPEC.md` §8.1 RF-05 · §5.2 · §3
- **Constraint Ref**: `ADR.md` §4 linhas 2/7/8, §8; `012_control_plane_auth.sql:106-164` (molde RLS/grants); `0082` (espelho); `operator-auth.module.ts`; `control-plane-app-role.ts:10-31`
- **Depends on**: RF-02, RF-03, RF-04
- **Dependency Type**: Hard
- **Layer**: `backend/migrations/015_control_plane_recovery_codes.sql` + `backend/apps/control-plane/src/operator-auth/recovery-codes/{domain,application,adapters/http,adapters/pg}/**` + `operator-auth.module.ts`/`adapters/tokens.ts`/`public/`
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: migration `015` (4 tabelas, RLS FORCE, grants mínimos) e esqueleto compilável: controller `auth/mfa/recovery-codes` com guards e filtro nomeado, use cases finos delegando ao port, repository PG sob `SET LOCAL ROLE`, facade aditiva registrada no módulo; specs `operator-recovery-codes-migration.spec.ts` e `operator-recovery-codes-http.spec.ts`
- **Framework Detail**: políticas `*_own` com GUC `app.control_plane_sub` (molde `012`); audit com grant só de `SELECT, INSERT`; ports em `domain/ports.ts`; erros nomeados em `domain/errors.ts` com `toEnvelope()` (molde `admin-writes/domain/errors.ts`); controller fino sem regra de negócio, exceção aal1 só no consume

#### Contexto e impacto de domínio

- **Description**: criar o substrato físico e o esqueleto HTTP sobre o qual RF-06..RF-09 implementam: DDL aditiva sem nenhum dado e o módulo fiado com as 4 rotas respondendo erro nomeado de "não implementado" tipado até as próximas tasks — sem lógica de códigos ainda.
- **Domain Impact**: congela topologia de tabelas, RLS e fiação; qualquer backfill ou função SQL nova aqui violaria D-05 silenciosamente.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §4 linhas 2/7/8, §13; SPEC §5.2.
- **Failure Mode**: `INSERT`/backfill na `015`; tabela de grants de aal criada "por precaução"; audit com UPDATE concedido; controller com regra de negócio; `AllowMfaPending` fora do consume.

#### ✅ Critérios de aceite (BDD)

- **Cenário 1 (Sucesso)**: **Dado** PG de staging limpo, **Quando** a `015` aplica duas vezes, **Então** catálogo, RLS FORCE e ACLs conferem com §5.2 e nenhum dado existe.
- **Cenário 2 (Falha)**: **Dado** acesso sem GUC de sub ou com sub alheio sob o papel da app, **Quando** lê as tabelas novas, **Então** 0 linhas visíveis (RLS morde).
- **Cenário 3 (Borda)**: **Dado** o esqueleto registrado, **Quando** papel e MFA são exercitados, **Então** generate/status/regenerate exigem MFA e consume aceita aal1 — guards já corretos antes da lógica.

#### 🛠️ Implementação (TDD — teste primeiro)

1. `operator-recovery-codes-migration.spec.ts`: TDD FIRST — aplicar 2×, catálogo/RLS/grants, 0 linhas; rodar e observar falha antes da `015`.
2. `015_control_plane_recovery_codes.sql`: DDL de §5.2 integral, idempotente, 0 `SECURITY DEFINER`, 0 dado.
3. Esqueleto do subcontexto (domain errors/ports/types, use cases delegando, repository PG mínimo, controller com guards e filtro, facade e wiring no módulo); `operator-recovery-codes-http.spec.ts` provando guards e envelope antes da lógica.

#### 🏁 DoD (binário)

1. **PASS se** `015` aplica 2× idempotente com catálogo igual a §5.2; **FAIL se** divergência de tabela, policy ou grant.
2. **PASS se** `015` contém 0 `INSERT`/`COPY`/referência a `public.` (grep = 0); **FAIL se** qualquer backfill embutido.
3. **PASS se** guards por rota conferem (exceção aal1 só no consume) em spec HTTP; **FAIL se** `AllowMfaPending` vazado para as demais.

---

### RF-06 — Generate: 10 códigos uma vez, só hash no banco

- **Source SPEC**: `SPEC.md` §8.1 RF-06 · §5.4
- **Constraint Ref**: `ADR.md` §4 linha 7; PRD RF-02/M5/M7; RESEARCH §3.3–§3.4, §5 cenário 2; `0083:64-147`; `mfa.usecases.ts:87` (precedente `randomBytes`)
- **Depends on**: RF-05
- **Dependency Type**: Hard
- **Layer**: `operator-auth/recovery-codes/application/` (use case) + `adapters/pg/recovery-codes.repository.ts` (geração e TX); schema de RF-04
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: use case e método do port executando §5.4 generate; spec `operator-recovery-codes-generate.spec.ts` (IT, PG real, 2 donos)
- **Framework Detail**: 15 bytes `randomBytes` para 24 base32 minúsculos (encoding puro no domain); sha256 hex no adapter; unique parcial de set ativo como trava física do conflito; audit `generate` sem código nem hash; plaintext retornado uma única vez pelo use case

#### Contexto e impacto de domínio

- **Description**: implementar a geração com a invariante central da fatia: o segredo nasce, é hasheado e só o hash dorme no banco; a lista em claro atravessa apenas o 200.
- **Domain Impact**: é a superfície de maior risco de vazamento do ciclo; qualquer log ou persistência errada aqui é irreversível.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §4 linha 7, §13; SPEC §4, §7.1.
- **Failure Mode**: plaintext em log, erro ou coluna; geração dupla com set ativo; código com formato fora do pattern; audit com hash.

#### ✅ Critérios de aceite (BDD)

- **Cenário 1 (Sucesso)**: **Dado** operador A com MFA, **Quando** gera, **Então** 200 traz 10 códigos base32/24 e `setId`, e o banco tem só 10 sha256 hex.
- **Cenário 2 (Falha)**: **Dado** set já ativo, **Quando** gera de novo, **Então** 409 `mfa-recovery-active-set-conflict` e nenhuma linha nova além da auditoria do conflito quando aplicável.
- **Cenário 3 (Borda)**: **Dado** operador B sem papel, **Quando** tenta gerar, **Então** 403 nomeado e 0 escrita (detalhe completo em RF-10).

#### 🛠️ Implementação (TDD — teste primeiro)

1. `operator-recovery-codes-generate.spec.ts`: TDD FIRST — feliz com leitura do banco, conflito, formato e ausência de plaintext fora do 200; rodar falhando antes do use case.
2. Domain: encoding base32 e política de geração puros com testes unitários.
3. Adapter: TX de §5.4 (trava do set ativo, insert dos hashes, audit) e use case fino retornando a lista uma vez.

#### 🏁 DoD (binário)

1. **PASS se** banco tem exatamente 10 hashes hex e 0 plaintext (leitura direta na spec); **FAIL se** qualquer claro persistido.
2. **PASS se** conflito ⇒ 409 com contagens inalteradas de sets e códigos; **FAIL se** segundo set ativo criado.
3. **PASS se** nenhum log/erro/response fora do 200 contém código ou hash (spec varre corpos); **FAIL se** vazamento.

---

### RF-07 — Status: whitelist exata sem hash nem plaintext

- **Source SPEC**: `SPEC.md` §8.1 RF-07 · §5.3
- **Constraint Ref**: `ADR.md` §4 linha 7; PRD RF-03/M5; RESEARCH §3.3, §5 cenário 3; `mfa-recovery-codes/core.ts:191-209`
- **Depends on**: RF-06
- **Dependency Type**: Hard
- **Layer**: `operator-auth/recovery-codes/application/` + `adapters/pg/` (leitura sob RLS); schema de RF-04
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: Medium
- **Parallelizable**: No
- **Artifact**: método de status do port e use case; casos estendidos em `operator-recovery-codes-generate.spec.ts` ou spec própria `operator-recovery-codes-status.spec.ts` (IT, PG real)
- **Framework Detail**: leitura do set ativo mais recente do dono; resposta montada por whitelist campo a campo (`total`, `remaining`, `low`, `codes[].id`, `codes[].usedAt`) — nunca serialização da linha do banco

#### Contexto e impacto de domínio

- **Description**: implementar a leitura mais perigosa por omissão: qualquer campo extra (hash, set revogado, timestamps alheios) vira vazamento. A whitelist é a especificação, não um filtro posterior.
- **Domain Impact**: sustenta o indicador da home (`internal-home-page.tsx:78`) sem reabrir superfície de segredo.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §4 linha 7; SPEC §5.3, §7.1.
- **Failure Mode**: serializar entidade do repositório; incluir `code_hash` por spread; status zero inventado sem set.

#### ✅ Critérios de aceite (BDD)

- **Cenário 1 (Sucesso)**: **Dado** set gerado e 1 código consumido em fixture, **Quando** status roda, **Então** devolve `total:10`, `remaining:9`, `low:false` e os 10 ids com `usedAt` correto.
- **Cenário 2 (Falha)**: **Dado** dono sem set ativo, **Quando** status roda, **Então** 409 `mfa-recovery-no-active-set` com 0 escrita.
- **Cenário 3 (Borda)**: **Dado** `remaining` em 2, **Quando** status roda, **Então** `low:true` exatamente no limite legado (`<= 2`).

#### 🛠️ Implementação (TDD — teste primeiro)

1. Spec de status: TDD FIRST — whitelist campo a campo após generate e após consume em fixture, sem-set 409, limite do `low`.
2. Port/use case de leitura montando a resposta só com os campos declarados.
3. Varredura na spec: nenhum nome de coluna de hash aparece no corpo serializado.

#### 🏁 DoD (binário)

1. **PASS se** corpo do status contém exatamente os campos de §5.3; **FAIL se** campo extra qualquer.
2. **PASS se** sem set ⇒ 409 nomeado; **FAIL se** 200 com zeros inventados.
3. **PASS se** `low` confere no limite 2/3; **FAIL se** limite divergente do legado.

---

### RF-08 — Regenerate: confirmação antes da escrita e revogação em 1 TX

- **Source SPEC**: `SPEC.md` §8.1 RF-08 · §5.4
- **Constraint Ref**: `ADR.md` §4 linha 7; PRD RF-04/M5; RESEARCH §3.3–§3.4, §5 cenários 4–5; `core.ts:27,283-291`; `0083:374-422`
- **Depends on**: RF-07
- **Dependency Type**: Hard
- **Layer**: `operator-auth/recovery-codes/application/` (validação da confirmação no domínio) + `adapters/pg/` (TX de revogação e emissão)
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: use case e método do port de regenerate executando §5.4; spec `operator-recovery-codes-regenerate.spec.ts` (IT, PG real)
- **Framework Detail**: confirmação comparada no domain antes de o repositório ser chamado; TX única com `FOR UPDATE` no set ativo: `revoked_at`, zera attempts, insere 10 novos hashes, audit `regenerate`; sessão promovida intocada

#### Contexto e impacto de domínio

- **Description**: implementar a operação destrutiva do ciclo com a ordem que a torna segura: primeiro a palavra exata, depois — e só então — a escrita. Revogação parcial é o defeito que esta task existe para impedir.
- **Domain Impact**: sustenta o dialog de confirmação da home (`internal-home-page.tsx:85-93`) e a garantia de que código velho morre.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §4 linha 7; SPEC §5.4.
- **Failure Mode**: escrita antes da confirmação; revogar sem zerar attempts; emitir novos sem revogar; revogar sessão promovida por excesso de zelo.

#### ✅ Critérios de aceite (BDD)

- **Cenário 1 (Sucesso)**: **Dado** confirmação exata, **Quando** regenera, **Então** set antigo revogado, attempts zerado, 10 novos no 200 e audit `regenerate` — tudo ou nada.
- **Cenário 2 (Falha)**: **Dado** confirmação ausente ou divergente, **Quando** chama, **Então** 409 `mfa-recovery-confirmation-required` e contagens mais `revoked_at` inalterados.
- **Cenário 3 (Borda)**: **Dado** código do set revogado, **Quando** consome depois, **Então** é negado (`code-invalid` ou `code-used` conforme §5.4) e o código novo consome.

#### 🛠️ Implementação (TDD — teste primeiro)

1. `operator-recovery-codes-regenerate.spec.ts`: TDD FIRST — sem confirmação 0 escrita, errada 0 escrita, válida revoga e emite, antigo morto.
2. Domain: decisão de confirmação pura testada antes do adapter.
3. Adapter: TX de §5.4 com lock no set; use case validando antes de delegar.

#### 🏁 DoD (binário)

1. **PASS se** confirmação inválida ⇒ 409 com contagens e `revoked_at` idênticos; **FAIL se** qualquer escrita.
2. **PASS se** válida ⇒ exatamente 1 set ativo novo de 10 e 0 código antigo consumível; **FAIL se** dois ativos ou antigo vivo.
3. **PASS se** falha forçada no meio ⇒ rollback total (prova do desenho de RF-03 refeita no produto); **FAIL se** escrita parcial.

---

### RF-09 — Consume aal1: uso único, lockout, promoção atômica e trilha

- **Source SPEC**: `SPEC.md` §8.1 RF-09 · §5.4
- **Constraint Ref**: `ADR.md` §4 linha 3; PRD RF-05/M6; RESEARCH §3.4, §4.2 A, §5 cenários 6–9; `0083:157-319` (lido integralmente); `refresh.repository.ts:198-212`
- **Depends on**: RF-08
- **Dependency Type**: Hard
- **Layer**: `operator-auth/recovery-codes/application/` (orquestra outcome) + `adapters/pg/` (TX única do consume com promoção); port de refresh existente para o SQL de família
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: use case e método transacional do consume executando §5.4; spec `operator-recovery-codes-consume.spec.ts` (IT, PG real, 2 sessões e 2 donos)
- **Framework Detail**: ordem congelada da SPEC §5.4 espelhando `0083` (lock do set, lockout antes do hash, comparação sem early-exit, UPDATE condicional, ramo de reuso sem incrementar, incremento com trava na 5ª, promoção da família na TX do sucesso); outcome 200 discriminado; audit com `jti` em `session_ref` só no consume

#### Contexto e impacto de domínio

- **Description**: implementar a operação de segurança central da fatia: trocar um código descartável por prova de MFA na sessão, exatamente uma vez, sem que corrida, reuso ou lockout furado existam.
- **Domain Impact**: é a recuperação de acesso do operador; erro aqui é acesso indevido ou operador trancado.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §4 linha 3; SPEC §5.4, §7.1.
- **Failure Mode**: comparação com early-exit; promoção em TX separada do uso; reuso incrementando ou não conforme o ramo errado; lockout depois do hash; oráculo de dono via mensagens distintas.

#### ✅ Critérios de aceite (BDD)

- **Cenário 1 (Sucesso)**: **Dado** código válido e sessão aal1 do dono, **Quando** consome, **Então** 1 sucesso com `remaining`, `used_at` preenchido, attempts zerado, audit `consume` limpo e família promovida na mesma TX.
- **Cenário 2 (Falha)**: **Dado** o mesmo código pela 2ª vez (sequencial ou concorrente) e 5 códigos errados seguidos, **Quando** consome, **Então** exatamente 1 sucesso total; reuso vira `code-used` com `reuse-denied`; 5ª falha trava 15min e a 6ª (mesmo certa) é negada.
- **Cenário 3 (Borda)**: **Dado** código de outro dono ou inexistente e sessão de outro dono, **Quando** consome, **Então** outcome `code-invalid` uniforme ou negação do guard, 0 escrita de uso alheio e 0 vazamento do dono do código.

#### 🛠️ Implementação (TDD — teste primeiro)

1. `operator-recovery-codes-consume.spec.ts`: TDD FIRST — sucesso com promoção conferida, reuso sequencial, reuso concorrente com 2 sessões, lockout 5/15min, outro dono, sem set ativo.
2. Domain: decisões puras de outcome (normalização, ramos de contador) testadas antes do adapter.
3. Adapter: TX de §5.4 completa em um único `withControlPlaneAppRole`, incluindo o UPDATE da família do `refresh.repository.ts:198-212` na TX do sucesso; use case devolvendo o outcome tipado.

#### 🏁 DoD (binário)

1. **PASS se** concorrência produz exatamente 1 sucesso com promoção única; **FAIL se** 0, 2 ou promoção sem consumo.
2. **PASS se** lockout trava na 5ª e nega a 6ª mesmo certa, com `retryAfterSeconds` coerente; **FAIL se** comparação ocorrer durante a trava.
3. **PASS se** toda falha esperada tem audit sem código/hash e contador no estado de §5.4; **FAIL se** ramo de reuso divergir do congelado.

---

### RF-10 — Autorização 2 donos, mapa de vereditos do snapshot e erros nomeados

- **Source SPEC**: `SPEC.md` §8.1 RF-10 · §3 · §5.3
- **Constraint Ref**: `ADR.md` §4 linhas 4–6; PRD M4/M5/NFR-03; RESEARCH §4.3 A; `auth.guard.ts:20-52`; `roles.guard.ts:12-29`; `operator-gate.ts:119-146`
- **Depends on**: RF-09 (e RF-06, RF-07, RF-08)
- **Dependency Type**: Hard
- **Layer**: `operator-auth/recovery-codes/adapters/http/` (filtros e guards) + specs HTTP e do gate no frontend
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: spec `operator-recovery-codes-authz.spec.ts` (matriz 2 donos nas 4 rotas com contagens) e casos do gate sobre snapshot no frontend; filtros nomeados finalizados
- **Framework Detail**: matriz A `super_admin`+MFA, B sem papel, MFA pendente, inactive, sem Bearer; snapshot 200 aal1 conferido **não** autorizando rotas de negócio; envelope de erro só com rótulo mais `field` quando campo

#### Contexto e impacto de domínio

- **Description**: provar a equivalência declarada inteira: quem pode, quem é negado nomeado e onde o observável novo diverge do legado (inactive via guard HTTP real = 403 `denied`; use-case isolado = 401 `unauthenticated` — Adendo DV-F01 da SPEC/ADR, ausência de `first-access`). É a task que impede "200 do snapshot confunde com acesso".
- **Domain Impact**: gate de segurança da unidade; sem ela, papel e MFA pendente podem vazar por uma rota esquecida.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §4 linhas 4–6; SPEC §3, §5.3.
- **Failure Mode**: negação com escrita residual; 403 cru sem rótulo; matriz só por status sem contagens; snapshot editado para "passar no teste".

#### ✅ Critérios de aceite (BDD)

- **Cenário 1 (Sucesso)**: **Dado** operador A com MFA, **Quando** exercita as 4 rotas, **Então** 200 nas permitidas com efeitos conferidos.
- **Cenário 2 (Falha)**: **Dado** B sem papel, MFA pendente fora do consume e sem Bearer, **Quando** exercita qualquer rota de negócio, **Então** 403 `operator-not-admin`, 403 `operator-mfa-required` ou 401 `operator-unauthenticated`, nomeados, com contagens idênticas.
- **Cenário 3 (Borda)**: **Dado** snapshot de operador inactive e de aal1, **Quando** o gate decide, **Então** inactive via guard vira `denied` (403 HTTP real; use-case isolado sem guard = `unauthenticated` 401 — Adendo DV-F01 da SPEC/ADR) e aal1 vira `mfa-required`, sem nenhum veredito `first-access` em caso algum.

#### 🛠️ Implementação (TDD — teste primeiro)

1. `operator-recovery-codes-authz.spec.ts`: TDD FIRST — matriz completa com contagens antes/depois de cada negação; rodar contra o esqueleto de RF-05 e observar os furos.
2. Ajustar guards/filtros até a matriz fechar sem tocar o snapshot.
3. Casos do gate no frontend (`verdictFromOperatorSession`) cobrindo inactive via guard⇒403/`denied` (use-case isolado⇒401/`unauthenticated`, Adendo DV-F01 da SPEC/ADR) e ausência de first-access, reaproveitando a suíte existente do gate.

#### 🏁 DoD (binário)

1. **PASS se** toda negação é nomeada e com 0 escrita por contagem; **FAIL se** qualquer escrita em negação.
2. **PASS se** aal1 só passa no consume; **FAIL se** MFA pendente alcançar generate/status/regenerate.
3. **PASS se** `git diff` mostra o schema de `/auth/session` intocado; **FAIL se** snapshot editado.

---

### RF-11 — Frontend: aposentadoria do verify morto e recovery via HTTP v1

- **Source SPEC**: `SPEC.md` §8.1 RF-11 · §13.1 L11–L15
- **Constraint Ref**: `ADR.md` §4 linhas 1–3; PRD RF-06/PRE-06; RESEARCH §2.3.1, §2.3.4, §7 R-E10; `verify-operator.service.ts:11`; `mfa-recovery-codes.service.ts:147-151`; `mfa-recovery-supabase.ts:25-107`; `internal-http.ts` (refresh único); `internal-reads.http.ts`/`internal-writes.http.ts` (moldes)
- **Depends on**: RF-10
- **Dependency Type**: Hard
- **Layer**: `frontend/src/internal/data/**` (`mfa-recovery-codes.service.ts`, consumo HTTP, remoção de `verify-operator.service.ts` e `mfa-recovery-supabase.ts`) + `frontend/src/contract/v1.ts` (reexport de RF-04) + `frontend/docs/debt-files.json`
- **Task Type**: API
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: services fiados ao client HTTP v1 preservando `RecoveryCodesService`, `RecoveryServiceResult` e `RecoveryConsumeOutcome`; consume rotacionando via refresh interno; arquivos mortos removidos; specs de service/cliente atualizadas ou substituídas; inventário de dívida atualizado
- **Framework Detail**: único Bearer é o do `internalFetch` (refresh único em 401 já existente); wire camelCase do v1 traduzido para as formas legadas de tela (`set_id`, `used_at`, `attempts_remaining`, `retry_after_seconds`) dentro do service; sucesso do consume chama o refresh interno e confirma aal2 lendo o token novo em memória — nunca `supabase.auth`, nunca `clearInternalTokens` no sucesso

#### Contexto e impacto de domínio

- **Description**: trocar a origem das chamadas sem tocar telas: o gate já usa o snapshot (aposentar o morto não abre janela), e o recovery passa a falar com o control-plane com a sessão que o login realmente criou.
- **Domain Impact**: é o cutover visível da fatia; backend pronto sem esta fiação não conta como entregue (regra anti-recorrência do PRD §12).

#### 🛡️ Enforcement técnico
- **Rule**: ADR §4 linhas 1–3; SPEC §8.1 RF-11; PRD §7.
- **Failure Mode**: janela sem guarda ao remover o verify; header montado à mão com `apikey`; queda para RPC legada após 401; página/dialog/challenge reescritos além da fiação; pin de dívida esquecido.

#### ✅ Critérios de aceite (BDD)

- **Cenário 1 (Sucesso)**: **Dado** as telas atuais, **Quando** a fiação troca, **Então** generate, status, regenerate e consume funcionam com as mesmas assinaturas e estados, e o gate continua sobre o snapshot.
- **Cenário 2 (Falha)**: **Dado** resposta 401 no meio do recovery, **Quando** o client processa, **Então** tenta 1 refresh interno e repete; persistindo, limpa a sessão e nomeia o erro — nunca chama Edge nem RPC.
- **Cenário 3 (Borda)**: **Dado** consume com sucesso, **Quando** o cliente confirma a promoção, **Então** a sessão do control-plane segue viva em aal2 (sem descarte nem re-login) e `clearInternalTokens` não é chamado nesse caminho.

#### 🛠️ Implementação (TDD — teste primeiro)

1. Specs de service/cliente: TDD FIRST — assinaturas preservadas, tradução camelCase para legado, outcome do consume com rotate, aposentadoria do service de verify com substituta nomeada; rodar falhando contra a fiação atual.
2. Reescrever `mfa-recovery-codes.service.ts` sobre `internalJson` com as rotas de RF-04; mover o consume para o mesmo client HTTP e atualizar o reexport em `internal-client.ts`.
3. Remover `verify-operator.service.ts`, seu spec e o arquivo `mfa-recovery-supabase.ts` (mesmo PR da fiação); atualizar `debt-files.json` (pins removidos, motivo de `internal-client.ts`) e rodar `npm run check:internal`.

#### 🏁 DoD (binário)

1. **PASS se** `grep` de `functions/v1` e de símbolos Supabase do recovery no frontend internal migrado ⇒ 0; **FAIL se** qualquer chamada legada residual.
2. **PASS se** `git diff` não toca páginas, dialog nem challenge além de imports da fiação; **FAIL se** tela reescrita.
3. **PASS se** `check:internal` verde com a substituta nomeada registrada; **FAIL se** pin esquecido ou guarda vermelha omitida.

---

### RF-12 — Smoke: entra, gera/lista/regenera, consome, desloga; B negado

- **Source SPEC**: `SPEC.md` §8.1 RF-12
- **Constraint Ref**: `ADR.md` §5/§7; PRD RF-06/M8, checklist §12; RESEARCH §5 cenário 12
- **Depends on**: RF-11
- **Dependency Type**: Hard
- **Layer**: staging local (browser real) + registro de smoke + contagens de negação; QA reexecuta após a integração
- **Task Type**: Test
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: registro de smoke do ciclo completo com Network/Console, tentativas em 375 e 1280 e inspeção de contagens; checklist do PRD §12 marcado só com a execução
- **Framework Detail**: roteiro — login de A, gate libera, página MFA gera com exibição única, home mostra status, regenerate com confirmação troca os códigos, challenge consome 1 código (aal1 antes, aal2 depois sem re-login), logout; operador B tenta as mesmas telas e é negado

#### Contexto e impacto de domínio

- **Description**: provar o ciclo inteiro onde o usuário vive, incluindo o que teste de banco não vê: 401 em página limpa, console, layout e a troca de sessão pós-consume na tela real.
- **Domain Impact**: é o aceite de produto da fatia; sem ele, "backend pronto" se disfarça de migração concluída.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §7; SPEC §9; PRD §12.
- **Failure Mode**: smoke sem o consume real (só generate); B negado só por status sem contagens; console com WARN ignorado; checklist marcado sem execução.

#### ✅ Critérios de aceite (BDD)

- **Cenário 1 (Sucesso)**: **Dado** staging com `015` aplicada e contas A/B descartáveis, **Quando** o roteiro roda no browser, **Então** o ciclo completo acontece com efeito visível, 0 erro de console e 0 401 em página limpa.
- **Cenário 2 (Falha)**: **Dado** qualquer 401 persistente, erro de console ou quebra em 375/1280, **Quando** o smoke roda, **Então** o cutover é abortado pelo rollback de §4 da SPEC e o fato é registrado cru.
- **Cenário 3 (Borda)**: **Dado** o operador B sem papel, **Quando** tenta gerar e consumir, **Então** as telas negam nomeado e as contagens de códigos e tentativas do dono A não mudam.

#### 🛠️ Implementação (TDD — teste primeiro)

1. Escrever o roteiro de smoke como checklist executável antes de subir o ambiente (passos, larguras, critério de cada tela).
2. Executar migrate `015` e stacks em staging; rodar o ciclo no browser coletando Network/Console e capturas dos estados.
3. Reexecutar com QA após a integração frontend e registrar as contagens da negação de B; marcar o checklist do PRD somente com o registro.

#### 🏁 DoD (binário)

1. **PASS se** o ciclo completo (entrar, gerar, listar, regenerar, consumir, deslogar) está registrado com efeito visível; **FAIL se** etapa pulada.
2. **PASS se** 0 401 em página limpa, console 0 ERROR/WARN e 375/1280 conferidos; **FAIL se** qualquer um presente.
3. **PASS se** B negado com 0 escrita conferida por contagem; **FAIL se** negação só presumida.

---

### RF-13 — Backfill de códigos legados (BLOQUEADA por Q-01)

- **Source SPEC**: `SPEC.md` §8.1 RF-13 · §5.2 · §13.2 (P-E1/P-E4)
- **Constraint Ref**: `ADR.md` §4 linha 8, §11 Q-01; RESEARCH §4.4, §8 P-E4; PRD §7 (sem dupla escrita); `0082:29-157` (tabelas legadas)
- **Depends on**: RF-05
- **Dependency Type**: Hard (bloqueio externo)
- **Layer**: fora do produto enquanto bloqueada — nenhum arquivo; desenho futuro seria script ops em `backend/scripts/` sob decisão própria
- **Task Type**: Infra
- **Priority**: P2
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: estado bloqueado registrado com dono humano mais ops, pré-condições P-E1/P-E4 nomeadas e critério de desbloqueio; **0 script escrito, 0 backfill executado**
- **Framework Detail**: desbloqueio futuro exige HITL registrando (a) prova de que `operators.sub` é o mesmo uuid de `auth.users.id` na população migrada e (b) contagem dos sets vivos legados em staging; só então nasce desenho próprio de script único auditado, antes do cutover, sem tocar o legado em runtime

#### Contexto e impacto de domínio

- **Description**: manter nomeado e rastreado o destino dos códigos emitidos nas tabelas legadas e não consumidos. O padrão congelado é órfão mais regenerate; esta task existe para que ninguém "resolva" o tema com um backfill silencioso no meio da implementação.
- **Domain Impact**: protege o cutover de dupla escrita e de migração de identidade não provada; o custo aceito é o operador regenerar no primeiro uso.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §4 linha 8, §11 Q-01; SPEC §5.2, §10.
- **Failure Mode**: script de backfill escrito "por precaução"; leitura de `public.*` legada dentro do backend novo; cutover com Q-01 aberta disfarçado de decidida.

#### ✅ Critérios de aceite (BDD)

- **Cenário 1 (Sucesso)**: **Dado** Q-01 sem aprovação de humano mais ops, **Quando** a fatia implementa e faz cutover, **Então** esta task permanece bloqueada, 0 script existe e o destino padrão (órfãos mais regenerate) está declarado no handoff.
- **Cenário 2 (Falha)**: **Dado** qualquer escrita desta task fora do bloqueio, **Quando** o diff é revisado, **Então** a fatia está em violação de escopo e o item volta para antes do merge.
- **Cenário 3 (Borda)**: **Dado** HITL futuro aprobando backfill com P-E1 e P-E4 provados, **Quando** a task desbloqueia, **Então** nasce desenho próprio com script único auditado — nunca execução retroativa dentro de RF-05..RF-09.

#### 🛠️ Implementação (TDD — teste primeiro)

1. Registrar o bloqueio e as pré-condições P-E1/P-E4 como critério de desbloqueio (sem escrever código).
2. Antes do cutover, confirmar com humano mais ops a manutenção do padrão órfão ou o desbloqueio formal com evidências.
3. Se desbloqueada, parar esta task e abrir desenho próprio; se não, fechar a fatia com o destino declarado no handoff.

#### 🏁 DoD (binário)

1. **PASS se** a task está bloqueada por Q-01 com dono nomeado e 0 script no diff; **FAIL se** qualquer backfill executado sem HITL.
2. **PASS se** o handoff de fechamento declara o destino padrão dos códigos legados; **FAIL se** destino omitido.
3. **PASS se** nenhum caminho de runtime novo lê `public.*` legada (grep no módulo = 0); **FAIL se** leitura de tabela legada introduzida.

---

### NFR-01 — Fronteira de domínio e teste de fronteira

- **Source SPEC**: `SPEC.md` §8.1 NFR-01 · §7.1
- **Constraint Ref**: `ADR.md` §8; PRD NFR-02/M10; molde `admin-writes-boundary.spec.ts`; `backend/scripts/check-boundaries.mjs`
- **Depends on**: RF-05
- **Dependency Type**: Hard
- **Layer**: `backend/apps/control-plane/test/operator-recovery-codes-boundary.spec.ts` + `operator-auth/recovery-codes/domain/**`
- **Task Type**: Test
- **Priority**: P0
- **Risk Level**: Medium
- **Parallelizable**: No
- **Artifact**: spec de fronteira verde provando domínio puro e exportação só por `public/`
- **Framework Detail**: grep de imports proibidos no domínio (`@nestjs`, drizzle, `pg`, SQL, tipos Supabase) mais asserção de que nenhum módulo importa adapter do subcontexto

#### Contexto e impacto de domínio

- **Description**: garantir que o ciclo de vida dos códigos permaneça substituível por Java: regra pura no domínio, SQL só no adapter, superfície só no `public/`.
- **Domain Impact**: sem fronteira provada, a migração futura vira reescrita às cegas em vez de troca de adapter.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §8 (`Interface congelada`); SPEC §7.1.
- **Failure Mode**: import de framework no domínio "só para o erro"; outro módulo importando o repository direto; `@Global()` para facilitar o wiring.

#### ✅ Critérios de aceite (BDD)

- **Cenário 1 (Sucesso)**: **Dado** o subcontexto implementado, **Quando** a spec de fronteira roda, **Então** 0 import proibido e só `public/` exporta.
- **Cenário 2 (Falha)**: **Dado** um import de Nest no domínio, **Quando** a spec roda, **Então** falha nomeando o arquivo — e a correção é remover o import, não afrouxar a spec.
- **Cenário 3 (Borda)**: **Dado** o port único do repositório, **Quando** inspecionado, **Então** é a única dependência externa do application.

#### 🛠️ Implementação (TDD — teste primeiro)

1. `operator-recovery-codes-boundary.spec.ts`: TDD FIRST — escrever a fronteira antes de RF-06 e rodá-la contra o esqueleto de RF-05.
2. Manter a spec verde durante RF-06..RF-10 sem afrouxar proibições.
3. Rodar `check-boundaries` do backend como parte do fechamento.

#### 🏁 DoD (binário)

1. **PASS se** grep no domínio ⇒ 0 ocorrências proibidas; **FAIL se** qualquer import proibido.
2. **PASS se** spec de fronteira e `check-boundaries` verdes; **FAIL se** qualquer um vermelho omitido.
3. **PASS se** nenhum import lateral de adapter existe (grep = 0); **FAIL se** acoplamento por fora de `public/`.

---

### NFR-02 — Segurança: segredo só no 200, sem claims, sem early-exit

- **Source SPEC**: `SPEC.md` §8.1 NFR-02 · §4
- **Constraint Ref**: `ADR.md` §13; PRD NFR-03/M7; RESEARCH §7 R-E4/R-E6
- **Depends on**: RF-10
- **Dependency Type**: Hard
- **Layer**: `operator-auth/recovery-codes/**` + `backend/migrations/015*.sql` + specs de erro das tasks de RF-06..RF-09
- **Task Type**: Test
- **Priority**: P0
- **Risk Level**: High
- **Parallelizable**: No
- **Artifact**: varreduras registradas (respostas, logs, grep de claims/proxy/atalho) e desenho de comparação inspecionado; nenhum segredo em artefato
- **Framework Detail**: envelope de erro v1 só com rótulo nomeado mais `field` quando campo; logger do módulo sem valores de negócio; comparação sem early-exit verificada por leitura do adapter mais os cenários de RF-03/RF-09

#### Contexto e impacto de domínio

- **Description**: provar que nenhum código, hash, `sub`, token ou segredo TOTP aparece em erro, log ou comentário — inclusive nos caminhos de borda (409 de conflito, lockout, 500 residual) — e que nenhum atalho (claim forjada, proxy para RPC, papel `service_role` como aal2, early-exit) encurtou o desenho.
- **Domain Impact**: vazamento em erro é incidente irreversível; atalho de comparação destrói a garantia criptográfica do ciclo.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §13; SPEC §4.
- **Failure Mode**: PII ou segredo em mensagem/stack; claim Supabase semeada; chamada à RPC `mfa_recovery_consume` a partir do Nest; `return` dentro do laço de comparação ao achar match.

#### ✅ Critérios de aceite (BDD)

- **Cenário 1 (Sucesso)**: **Dado** erros forçados em cada rota, **Quando** respostas e logs são lidos, **Então** só rótulo nomeado, nenhum valor de entrada ecoado.
- **Cenário 2 (Falha)**: **Dado** payload com campo proibido, **Quando** valida, **Então** 400 nomeando o campo e nenhuma escrita abre (0 escrita conferida).
- **Cenário 3 (Borda)**: **Dado** código válido gerado, **Quando** respostas que não são o 200 de exibição única são varridas, **Então** o plaintext não aparece em nenhuma delas nem em log.

#### 🛠️ Implementação (TDD — teste primeiro)

1. Estender as specs de RF-06..RF-10: TDD FIRST — cada caso de erro de §4 com corpo exato do envelope, ausência de segredo/stack e contagens.
2. Reforçar filtro/logger do módulo (só rótulo mais campo quando houver); segredo fora de log por construção.
3. Varredura literal no subcontexto e na `015` (`request.jwt`, `mfa_recovery_consume`, `service_role`, `BYPASSRLS`, early-exit no laço de comparação) mais revisão do desenho de RF-03.

#### 🏁 DoD (binário)

1. **PASS se** toda resposta de erro exercitada tem só o rótulo nomeado da SPEC §4; **FAIL se** qualquer valor, segredo ou stack.
2. **PASS se** campo proibido ⇒ 400 com 0 escrita; **FAIL se** TX aberta ou escrita.
3. **PASS se** varreduras ⇒ 0 claim forjada, 0 proxy, 0 atalho `service_role`, comparação sem early-exit inspecionada; **FAIL se** qualquer ocorrência.

---

### NFR-03 — Afirmação limitada: D-06 BLOQUEADO, E2 e Q-01 abertos

- **Source SPEC**: `SPEC.md` §8.1 NFR-03 · §13.2
- **Constraint Ref**: `ADR.md` §5/§7; PRD NFR-05/PRE-08/PRE-10; RESEARCH §6/§7 R-E9; ADR §11 Q-06/Q-07
- **Depends on**: RF-12
- **Dependency Type**: Soft
- **Layer**: artefatos do fechamento (handoff, registro de smoke, comentários) mais revisão de redação
- **Task Type**: Test
- **Priority**: P0
- **Risk Level**: Medium
- **Parallelizable**: No
- **Artifact**: declaração explícita D-06 BLOQUEADO, E2 aberto, `015` só em staging e destino de códigos legados padrão no handoff de fechamento
- **Framework Detail**: E1 = prova local em staging com contas descartáveis e limpeza; E2 (incl. listener e grants do ambiente) permanece pré-condição de qualquer frase de isolamento em produção

#### Contexto e impacto de domínio

- **Description**: impedir que a matriz IT seja lida como golden formal, que a prova local seja lida como produção e que o destino padrão dos códigos legados seja lido como backfill aprovado.
- **Domain Impact**: protege o fechamento de falso positivo e a linguagem pública do ciclo.

#### 🛡️ Enforcement técnico
- **Rule**: ADR §5; SPEC §13.2.
- **Failure Mode**: frase de isolamento em produção; "paridade total" sem baseline; backfill afirmado sem HITL; fixture com dado real; conta sem limpeza.

#### ✅ Critérios de aceite (BDD)

- **Cenário 1 (Sucesso)**: **Dado** o handoff de fechamento, **Quando** lido, **Então** declara D-06 BLOQUEADO, E2 aberto, `015` de staging e códigos legados órfãos por padrão com Q-01 aberta.
- **Cenário 2 (Falha)**: **Dado** qualquer artefato do ciclo, **Quando** revisado, **Então** nenhuma afirmação de isolamento em produção, de golden existente ou de backfill aprovado.
- **Cenário 3 (Borda)**: **Dado** o fim do smoke, **Quando** a fixture é encerrada, **Então** contas e dados descartáveis são removidos e o registro não guarda segredo.

#### 🛠️ Implementação (TDD — teste primeiro)

1. Escrever a checklist de redação (frases proibidas e permitidas) antes do fechamento; aplicar sobre PR, comentários e handoff propostos.
2. Rotular o artefato de paridade como fixture E1 (não golden) com dono qa-engineer.
3. Revisar `git diff` por config, policy ou grant de produção ⇒ vazio; registrar a limpeza da fixture.

#### 🏁 DoD (binário)

1. **PASS se** fechamento declara D-06 BLOQUEADO mais E2 aberto mais Q-01 aberta mais E1 local; **FAIL se** qualquer afirmação além disso.
2. **PASS se** `git diff` sem config, policy ou grant de produção; **FAIL se** qualquer item.
3. **PASS se** fixture encerrada e limpa e handoff sem segredo ou dado real; **FAIL se** resíduo.

---

### NFR-04 — Gates, evidência e rastreabilidade

- **Source SPEC**: `SPEC.md` §8.1 NFR-04 · §8.3 · §9 · §12
- **Constraint Ref**: `ADR.md` §7; PRD NFR-04/M9; `harness.config.json` (comandos canônicos)
- **Depends on**: RF-12, NFR-01, NFR-02, NFR-03
- **Dependency Type**: Hard
- **Layer**: raiz do repo mais `backend/` mais AF-11 (comentário por gate, quando executado)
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
- **Failure Mode**: resultado reivindicado sem execução; FAIL omitido do handoff; suíte parcial passada como completa; transição de AF-11 sem comentário por gate.

#### ✅ Critérios de aceite (BDD)

- **Cenário 1 (Sucesso)**: **Dado** a implementação completa, **Quando** todos os comandos rodam, **Então** 37/37, `ok=true`, suítes 0 falhas — saídas registradas.
- **Cenário 2 (Falha)**: **Dado** qualquer gate vermelho, **Quando** o handoff é escrito, **Então** a saída crua está no handoff e a fatia não é declarada concluída.
- **Cenário 3 (Borda)**: **Dado** `ADR-01` conferido pós-SPEC/TASKS, **Quando** o diagnóstico de §13.3 da SPEC é conferido, **Então** PASS integral sem edição no RESEARCH.

#### 🛠️ Implementação (TDD — teste primeiro)

1. Rodar primeiro os checks estruturais (baratos) e registrar a saída crua; só então as suítes completas.
2. Backend: `npm run test:run`, `npm run test:gate`, `npm run typecheck`, `npm run build` (em `backend/`).
3. Raiz: `npm run test:run`, `npm run typecheck`, `npm run check:internal`.
4. Consolidar no handoff: contagens 37/37, `runPrdChecks`, spec-gate 9/9, tasks-gate 9/9, decisões e pendências (D-06, D-07, E2, Q-01) — sem auto-aprovação.

#### 🏁 DoD (binário)

1. **PASS se** `check-adr` 37/37 e `runPrdChecks` `ok=true` (PRD-01/ADR-01/ADR-02 PASS) com saída registrada; **FAIL se** qualquer FAIL omitido.
2. **PASS se** backend e raiz completos com exit 0 após execução real; **FAIL se** suíte parcial ou não executada reivindicada.
3. **PASS se** gates 9/9 e 9/9 conferidos item a item; **FAIL se** score sem relatório.

---

## 5. Notas de execução

- **Ordem**: RF-01 primeiro; veredito destrava os demais spikes. RF-02/RF-03 em seguida (dependem de RF-01); RF-04 pode nascer em teste em paralelo aos spikes. Códigos (RF-06..RF-09) só após RF-05; authz (RF-10) após as 4 rotas; frontend (RF-11) após RF-10.
- **HITL**: escrita de teste não exige HITL; código, branch, PR, cutover e qualquer backfill (RF-13) exigem os eventos humanos próprios. `ADR.md` segue `proposed` até aprovação técnica humana observável — esta SPEC/TASKS não aprovam o ADR.
- **Sem checkbox**: tarefas nascem sem marcação; conclusão é evidência (saída de comando ou smoke), não edição deste arquivo.
- **Fora**: `admin-invite-user`, senha do app cliente e `first-access` como conceito, remoção de `supabase/`, backfill sem Q-01, produção, SPEC/TASKS de feature inteira, código, config, estado e Jira neste batch.

## 6. tasks-gate — relatório item a item

| # | Item (`asserts/tasks-gate.md`) | Veredito | Justificativa |
|---|---|---|---|
| 1.1 | Traceability 1:1 | ✅ | 17 requisitos da SPEC (§8.4) ↔ 17 linhas da sprint (§2) ↔ 17 seções `### <ID>` (§4); sem órfãos nem IDs inventados. |
| 1.2 | Metadata Enrichment | ✅ | Toda task tem Priority, Risk, Task Type, Depends on e Dependency Type preenchidos (§4). |
| 1.3 | Layer-to-Folder Mapping | ✅ | Paths físicos por task seguem o molde das fatias 1–3 (`operator-auth/recovery-codes/**`, `backend/migrations/015*`, testes em `backend/apps/control-plane/test/`, frontend em `src/internal/data/`). |
| 2.1 | BDD Scenarios | ✅ | Toda task tem Cenário 1 de sucesso, Cenário 2 de falha e Cenário 3 de borda em Dado/Quando/Então (§4). |
| 2.2 | TDD Order | ✅ | Passo 1 de toda task escreve o teste antes da implementação (§4); spikes escrevem o roteiro executável antes de rodar. |
| 2.3 | Granularidade | ✅ | Tasks atômicas executáveis em menos de 2 horas cada (complexidade 2–5 na sprint); spikes timeboxed pelo RESEARCH §9. |
| 3.1 | Mermaid Graph | ✅ | §3 com os 17 IDs, 0 ciclo e 0 órfão (raízes RF-01 e RF-04; RF-13 conectada a RF-05 como bloqueada). |
| 3.2 | Consistency Check | ✅ | Nenhuma macro-task fora da SPEC: RF-13 é requisito explícito (SPEC §8.1) e permanece bloqueada, não executável por inércia. |
| 4.1 | DoD Per Task | ✅ | Toda task fecha com DoD binário PASS/FAIL item a item (§4). |

**Cálculo**: 9 itens, 9 atendidos, 0 N/A; `score = 9/9 × 100 = 100%`. Gaps: **nenhum**.
