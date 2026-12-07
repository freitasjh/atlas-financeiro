---
status: proposed
date: 2026-12-06
decision-makers: architect (P1) — proposta; aprovação técnica humana pendente
consulted: product-manager (PRD §16, Jira AF-8); orquestrador (D-02..D-06 decididas 2026-12-06); engineer (RESEARCH.md, parecer técnico anexo, 409 linhas); qa-engineer (D-07 golden/smoke); security-engineer (NFR-02, cifra do segredo MFA)
informed: backend-engineer; frontend-engineer; qa-engineer; code-reviewer
confidence: alta (PRD §16 aprovado em 2026-12-06; D-02..D-06 decididas por HITL e registradas em PRD §14 e no brain regras/projetos/atlas-financeiro/control-plane-auth-decisoes-tecnicas; direção modular domain/application/adapters ratificada do brain control-plane-arquitetura-java-ready; fontes locais com arquivo:linha); média (detalhe dos claims aal/mfa e reuso de código de segurança em aberto; spikes S1..S5 não executados); baixa (D-07 golden BLOQUEADO; E2 aberto; nenhuma afirmação de isolamento em produção)
prd: .spec/prd/control-plane-auth-nest/PRD.md
origin: RF-01..RF-12; NFR-01..NFR-04; §6; §7; §13; §14 D-02..D-06; §16
approved-by: ""
approved-at: ""
superseded-by: ""
---

# ADR-001 — Auth do operador no control-plane Nest: fronteira modular Java-ready, credenciais próprias, sessão/MFA em DB e contrato v1 aditivo

> Unidade: 1 ADR = 1 branch planejada = 1 PR futura = 1 revisão humana; merge humano. Branch planejada `adr/control-plane-auth-nest/01-auth-borda`; nenhuma branch real, commit, PR ou merge criado.
> Índice: linha `in-progress` e `unit: adr` por decisão de estado do ledger do orquestrador; este registro permanece `proposed`. `unit: adr` com `in-progress` exige `SPEC.md` e `TASKS.md` do `sdd-compiler` — fora do escopo deste batch; nenhum PASS de gate é reivindicado por este registro.
> PRD §16 aprovado por HITL humano em 2026-12-06 (`PRD.md:328-334`); D-02..D-06 decididas em 2026-12-06 (`PRD.md:280-284`; brain `regras/projetos/atlas-financeiro/control-plane-auth-decisoes-tecnicas`). RESEARCH entregue em `.spec/prd/control-plane-auth-nest/RESEARCH.md` (409 linhas; parecer técnico anexo do engineer, insumo não aprovador). Jira `AF-8` em Development Ready.
> Limitações declaradas: o handoff em `.agents/skills/product-discovery-prd/assets/adr-handoff.md` é o template canônico, sem instância preenchida separada; campos mapeados de PRD/RESEARCH/Brain. Nenhum DSN, chave, PEM, TTL diferente do decidido, número de operadores ou afirmação de isolamento em produção é inventado.

## 1. Context and Problem Statement

A autenticação do operador do `/internal` ainda é a do Supabase Auth (GoTrue), centralizada em `frontend/src/internal/data/internal-client.ts`, único importador de `@/lib/supabase` na árvore interna (gate G-02; `frontend/docs/debt-files.json:22`; `scripts/check-internal.mjs:13`). Foram observadas 11 chamadas `supabase.auth.*` no caminho do operador: `getSession` em `:161,171`; `signInWithPassword` em `:179`; `signOut` em `:184`; `onAuthStateChange` em `:201`; `mfa.listFactors` em `:214`; `mfa.unenroll` em `:241`; `mfa.enroll` em `:287`; `mfa.challenge` em `:335`; `mfa.verify` em `:345`; `refreshSession` em `:430`. O consumo de código de recuperação usa a RPC `mfa_recovery_consume` em `:410` e confia no refresh de `:430` para confirmar a promoção a aal2 (`:400-404,429-441`).

A identidade do operador ancora em `internal_operators`, que referencia `auth.users` (`supabase/migrations/0041_internal_operators.sql:53-58`); os fatores TOTP pertencem ao GoTrue, citados como `auth.mfa_factors` (`supabase/migrations/0040_record_mfa_enrolled.sql:13,23,63`; TOTP habilitado em `supabase/migrations/0037_mfa_aal2.sql:28`). A sessão Supabase não é persistida (`frontend/src/lib/supabase.ts:10-20`) e o gate do operador deriva `aal` do payload do access token (`internal-client.ts:145-158`; `operator-gate.ts:36-44,116-124`), com a chave de cache `userId:aalKey` (`operator-gate.ts:120-127`).

A borda Nest do control-plane autentica mas não loga: `GET /auth/check` é a única rota de auth (`backend/apps/control-plane/src/auth/auth.controller.ts:8-19`) e `/contracts/validate` a única outra superfície (`contracts.controller.ts:4-9`). O `AuthGuard` só verifica o Bearer JWT e é síncrono (`auth.guard.ts:24-43`); o `SessionStore` é em memória (`session-store.ts:4-28`); o verificador aceita ES256/RS256/HS256 (`token-verifier.ts:4,23-43`), com ES256 configurado (`jwt-config.ts:4-16`). O contrato v1 tem schemas de login/refresh/me/logout para o app cliente (`backend/libs/shared-contracts/src/v1/index.ts:31-61,334-357`), mas nenhum de MFA; `checkResponse` exige `context` literal `cliente` (`:57-61`) enquanto o teste do control-plane espera `context: control-plane` (`backend/apps/control-plane/test/authz.spec.ts:64-71`). O schema `control_plane` e o papel `control_plane_app_role` são referenciados pelo provider (`database.providers.ts:21-22`; `database.tokens.ts:6`), mas nenhuma DDL os cria: `backend/migrations/` só tem migrations do app `cliente` (001..011), observado em 2026-12-06.

O parecer do engineer (`RESEARCH.md`, 409 linhas) avalia D-02..D-06 com alternativas de custo, acoplamento, testabilidade, segurança e reversibilidade; D-07 permanece BLOQUEADO por ausência de baseline golden. O parecer recomenda tecnicamente, não decide, e os spikes S1..S5 estão propostos e não executados.

Forças em tensão: (a) remover a dependência de sessão Supabase no caminho do operador sem apagar o legado antes de 0 referências (G-02; D7 do brain); (b) preservar a fachada de `internal-client.ts` e a semântica da chave de cache do gate (`userId:aalKey`), sem pular MFA (PRE-07); (c) manter o contrato v1 aditivo e o dono fora do payload; (d) manter o domínio puro o bastante para substituição futura por Java; (e) migrar credenciais e fatores sem bloquear operador existente; (f) fazer revogação e estado de MFA sobreviverem a restart; (g) rotacionar chaves de assinatura sem derrubar sessões; (h) isolar a recuperação que ainda depende do Supabase nesta fatia; (i) D-07 golden bloqueado e E2 aberto impedem afirmar paridade ou isolamento em produção.

## 2. Decision Drivers

- 11 chamadas `supabase.auth.*` no caminho do operador → 0 em login, refresh, logout, sessão e MFA TOTP; 0 401 em página limpa no smoke (RF-01..RF-09; M1/M3/M10).
- Credenciais e fatores do operador no schema `control_plane`, com emissor de token próprio; nenhuma credencial nova em `public`/`auth` (M5; PRD §2).
- Contrato v1 aditivo `strictObject`: 0 schema existente editado de forma incompatível; payload com `user_id`, `sub` ou `tenant_id` recebe 400 nomeando o campo (RF-10; M4; NFR-02).
- Domínio TS puro, sem decorator Nest, Drizzle ou SQL; cada módulo expõe só `public/`; port somente para externo substituível; regra de fronteira automatizada (NFR-01; M12; brain `control-plane-arquitetura-java-ready` D2/D3/D5/D6).
- Migração de credenciais com caminho documentado e testado para operador existente, ou decisão explícita de recriação (RF-07; M8; D-02).
- TOTP compatível com o autenticador existente, segredo cifrado em repouso e janela ±1 com replay guard (RF-05/RF-06; M6; D-03; RFC 6238 consultado em 2026-12-06).
- Refresh opaco rotativo com revogação de família, logout real e access só em memória; estado sobrevive a restart (RF-02/RF-03; M7; D-04).
- Rotação de chave ES256 por `kid`, com sobreposição ≥ TTL do access de 900 s + margem (D-05; R-04).
- Recuperação isolada nesta fatia com re-login obrigatório; nenhuma mistura entre aal2 do Supabase e sessão do control-plane (D-04; R-07).
- 0 afirmação de isolamento em produção: E2 é staging local; D-07 bloqueado até baseline (NFR-03; R-GOLDEN; R-E2).

## 3. Considered Options

- **A — escolhida:** uma decisão de fronteira com seis facetas sob um único ADR de fatia — modular monolith por domínio com `domain/` puro → `application/` → `adapters/`, `public/` por módulo, port só para externo e contrato v1 como ACL; D-02 export de hash com re-hash scrypt; D-03 MFA híbrido com AES-256-GCM e `key_id`; D-04 sessão/refresh/família em DB com guard assíncrono e recuperação isolada; D-05 mapa `kid→PEM` com `kid` ativo; D-06 contrato aditivo.
- **B — manter o Supabase Auth/GoTrue como autoridade de sessão do operador:** descartada — mantém as 11 chamadas, duas identidades e a dependência que o ciclo quer remover; contradiz o objetivo de §2 do PRD e a decisão D-01.
- **C — big-bang rewrite ou microsserviços agora:** descartada — alto risco e complexidade operacional sem necessidade; o brain registra strangler por fatia e o próprio Fowler documenta falhas repetidas de reescrita total (fonte do ciclo: https://martinfowler.com/bliki/StranglerFigApplication.html, 2026-12-06).
- **D — camadas horizontais globais ou hexagonal em todo CRUD:** descartada — dificulta migrar por fatia e adiciona cerimônia a CRUD simples; a direção é módulo por domínio com camadas internas (`control-plane-arquitetura-java-ready` D1/D2).
- **E — editar `checkResponse`/`loginRequest` existentes:** descartada — alargar o schema congelado do cliente afrouxa a validação e força revalidação de golden; responder `context: cliente` no control-plane seria identidade falsa (RESEARCH §4.5).
- **F — recriar todos os operadores via convite/reset como caminho primário:** descartada como primária, mantida como contingência declarada — exige janela operacional por operador e entrega de link; bloqueia quem não concluir.
- **G — manter `SessionStore` em memória com access curto:** descartada — restart perde revogação e estado de MFA; contraria M7/R-03.
- **H — chave única atual sem `kid`:** descartada — rotação derruba sessões ou exige downtime (R-KEY; D-05).
- **I — ponte dual-auth Supabase para control-plane:** descartada — dois emissores, endpoint de troca sensível e mistura de sessões; remover a ponte depois exige outra janela (RESEARCH §4.1 C; R-07).

A única opção que remove as 11 chamadas sem reintroduzir sessão Supabase no caminho, sem entrar em RPCs admin/Edge e sem quebrar o contrato congelado é A; as demais foram eliminadas pelas restrições acima, não por preferência estilística.

## 4. Decision Outcome

Adotamos A nas seis facetas — fronteira modular Java-ready, D-02 export de hash com re-hash scrypt, D-03 MFA híbrido cifrado, D-04 sessão/refresh em DB com recuperação isolada, D-05 rotação por `kid` e D-06 contrato aditivo — porque essa combinação tira a auth do operador do Supabase Auth sem transportar dono no payload, sem editar schemas v1 existentes, sem apagar o legado antes de 0 referências e mantendo o domínio substituível por Java.

| # | Decisão congelada | Fonte | Alternativa rejeitada e motivo |
|---|---|---|---|
| 1 | Modular monolith por domínio no control-plane: dentro do módulo, `domain/` puro (zero Nest, Drizzle, SQL, tipo Supabase) → `application/` → `adapters/`; `public/` exposto por `exports` do module; port só para dependência externa substituível; contrato v1 em `libs/shared-contracts` como ACL; regra de fronteira automatizada (check-boundaries/dependency-cruiser); mapeamento documentado ao destino Java Spring Modulith 2.2.0 | Brain `control-plane-arquitetura-java-ready` D1..D7 (2026-12-06; fontes https://docs.nestjs.com/modules e https://spring.io/projects/spring-modulith); NFR-01; M12; PICCO 2026-12-06 | Microsserviços agora ou camadas horizontais globais: complexidade operacional e migração por fatia inviável (brain §Alternativas descartadas) |
| 2 | D-02: exportar `id`, `email` e hash de `auth.users` em staging; guardar o hash legado com prefixo de algoritmo; verificar bcrypt de forma transitória e regravar scrypt no 1º login; preservar `sub = auth.users.id`; recriação via convite/reset só como contingência declarada | D-02 decidida 2026-12-06 (`PRD.md:280`; RESEARCH §4.1 A); RF-07; M8 | Recriar todos via convite/reset como primário: janela por operador e entrega de link; ponte dual-auth mantém dois emissores |
| 3 | D-03: MFA híbrido — migrar segredo TOTP quando exportável e válido, senão re-enroll obrigatório; segredo cifrado com AES-256-GCM na aplicação, `key_id` por registro e nonce próprio; janela ±1 passo com replay guard por `last_used_step` | D-03 decidida 2026-12-06 (`PRD.md:281`; RESEARCH §4.2 C + A); RF-05/RF-06; M6; RFC 6238 2026-12-06 | Re-enroll obrigatório para todos: bloqueia todos até reconfigurar; `pgp_sym_encrypt`: chave trafega na sessão SQL; texto claro com RLS: viola NFR-02 em dump |
| 4 | D-04: `SessionStore`, refresh opaco com hash, família, rotação atômica e revogações em DB no schema `control_plane`, portando o padrão do app `cliente`; `AuthGuard` assíncrono; access só em memória, sem persistência no frontend (F5 = novo login); recuperação permanece no Supabase nesta fatia, com fronteira declarada e re-login obrigatório; nome único do papel: `super_admin` | D-04 decidida 2026-12-06 (`PRD.md:282`; RESEARCH §4.3 A); RF-02/RF-03/RF-04/RF-09; M7; `0051_operator_gate.sql:114-122`; `supabase/functions/verify-operator/index.ts:14` | Memória com access curto: restart perde revogação/MFA; `localStorage` do refresh: XSS alcança o token; migrar recuperação agora: cruza bancos e arrisca o hook de aal2 |
| 5 | D-05: mapa `kid→PEM` em env, `kid` ativo para assinar, `kid` no header; verificação seleciona a chave pelo header; sobreposição ≥ TTL do access de 900 s + margem antes de remover chave antiga; valores e nomes finais por ops, nunca no repo | D-05 decidida 2026-12-06 (`PRD.md:283`; RESEARCH §4.4 B); R-04 | Chave única sem `kid`: rotação derruba sessões; HS256: simétrico e não é o padrão do repo |
| 6 | D-06: contrato v1 aditivo — `controlPlaneCheckResponse` novo com `context` `control-plane` sem editar `checkResponse`; `operatorLoginRequest` com senha `min(1)`; schema novo de sessão do operador com id, role, mfa e aal, sem PII; MFA enroll/challenge/verify aditivos `strictObject`; reuso de `authFlowErrorEnvelope`; 0 schema existente editado | D-06 decidida 2026-12-06 (`PRD.md:284`; RESEARCH §4.5 A + B); RF-10; M4; `shared-contracts/src/v1/index.ts:31-61,334-357,853-857` | Editar `checkResponse`/`loginRequest`: quebra o cliente e a validação congelada; v2: custo alto sem necessidade |

As seis linhas são facetas de uma única decisão de fronteira e de uma única fatia de cutover; não são fases distintas a virar ADRs separados. Mudança em qualquer uma exige novo ADR com `superseded-by`, não edição deste registro.

## 5. Consequences

- Good, because as 11 chamadas Supabase saem do caminho do operador e a autoridade de sessão passa a ser o control-plane com dono por `Principal.sub`, sem sessão legada no login, refresh, logout, sessão ou MFA TOTP.
- Good, because o domínio puro, sem decorator Nest, Drizzle ou SQL, é testável em TS puro e mapeável a Spring Modulith, reduzindo o custo de uma futura substituição por Java.
- Good, because `public/` por módulo e a regra de fronteira automatizada impedem import lateral entre domínios, com port só para o que é externo e substituível.
- Good, because credenciais e fatores vivem no schema `control_plane` do control-plane, com scrypt ao fim da janela de migração e `sub` preservado para não perder a junção com a recuperação e os códigos.
- Good, because o segredo TOTP fica cifrado com AES-256-GCM e `key_id`, a janela ±1 segue a RFC 6238 e o replay guard impede reutilizar o mesmo código.
- Good, because refresh/revogação/estado de MFA sobrevivem a restart, o logout revoga família e jti, e o access nunca é persistido.
- Good, because o contrato v1 permanece aditivo, `controlPlaneCheckResponse` resolve a divergência de contexto sem tocar o schema do cliente e o login aceita senha legada curta.
- Good, because o mapa `kid→PEM` permite rotação com sobreposição, sem invalidar sessões emitidas pela chave anterior.
- Bad, because a janela bcrypt transitória mantém dois formatos de hash e um verificador legado até o último operador logar; o número de operadores existentes não é conhecido neste ADR e não é inventado.
- Bad, because se o segredo TOTP não for exportável ou compatível, o operador precisa fazer re-enroll e fica bloqueado até concluir, com códigos de recuperação como saída.
- Bad, because a recuperação permanece no Supabase nesta fatia: `internal-client.ts:430` continua dependendo do refresh Supabase, com fronteira declarada e re-login obrigatório após o código.
- Bad, because `AuthGuard` e `SessionStore` assíncronos mudam interface e testes síncronos (`test/session.spec.ts:16-40`); a premissa P-R3 não foi validada por spike.
- Bad, because o schema `control_plane` ainda não tem DDL no repo: a migration aditiva é trabalho de implementação e é dependência da fatia, não artefato deste ADR.
- Bad, porque o detalhe do claim entre `aal` e `mfa` e o reuso de hasher/refresh/throttle/logger permanecem abertos com dono; sem decisão antes da SPEC, há retrabalho.
- Bad, because `unit: adr` com `in-progress` exige `SPEC.md` e `TASKS.md` do `sdd-compiler`; até lá o gate ADR-01 da cópia canônica não pode ser promovido a PASS.
- Bad, because D-07 golden está BLOQUEADO e E2 aberto: nenhuma paridade de 0 divergência e nenhuma afirmação de isolamento em produção é sustentável.
- Bad, because cutover sem smoke na tela é falso positivo de API: a migração só se declara concluída com frontend fiado e fluxo real no browser (PRD §12, regra anti-recorrência).

## 6. Pros and Cons of the Options

### Fronteira modular monolith com domínio puro

- Good, because isola regra de negócio de framework, permite teste estático de fronteira e mapeia direto para módulos de Spring Modulith.
- Bad, because exige disciplina de camadas e teste dedicado, e o enforcement da regra de fronteira ainda não está implementado no control-plane (brain, 2026-12-06).

### Manter o Supabase Auth como autoridade

- Good, because é o fluxo atual e não exige mudança imediata.
- Bad, because mantém duas identidades e as 11 chamadas, não cumpre o objetivo do ciclo e preserva o risco de mistura de sessões.

### Big-bang rewrite ou microsserviços agora

- Good, because um alvo único por módulos independentes é conceitualmente limpo.
- Bad, because aumenta risco e custo operacional sem necessidade, e contradiz a estratégia strangler por fatia documentada pelo próprio brain com fonte em Fowler.

### Editar os schemas v1 existentes

- Good, because evita novos schemas e nomes.
- Bad, because afrouxa ou quebra a validação congelada do app cliente, força revalidação de golden e cria semântica de contexto falsa se o control-plane se declarar `cliente`.

### Recriar todos os operadores via convite/reset como caminho primário

- Good, because elimina o hash legado e já nasce em scrypt.
- Bad, because exige janela operacional por operador, entrega de link e bloqueio até todos concluírem; fica só como contingência declarada.

### Manter o SessionStore em memória com access curto

- Good, because é o menor diff possível.
- Bad, because restart perde revogação e MFA, e o requisito M7/R-03 deixa de ser atendido.

### Chave única atual sem kid

- Good, because a configuração atual já funciona.
- Bad, because rotação derruba sessões ou exige downtime, repetindo o risco R-KEY.

### Ponte dual-auth Supabase para control-plane

- Good, because suaviza a transição sem mudar a tela de uma vez.
- Bad, because mantém dois emissores e um endpoint de troca sensível, mistura sessões e é difícil de remover depois.

## 7. Confirmation

Nenhum comando de teste, smoke, gate de código ou migration é reivindicado como executado neste ADR. São critérios executáveis para a fatia:

- Forma: `node .agents/skills/adr-authoring/scripts/check-adr.mjs .spec/prd/control-plane-auth-nest/ADRs/ADR-001-auth-borda/ADR.md` ⇒ 37/37 de presença e forma; não prova semântica.
- Ledger: `node -e` com `runPrdChecks(process.cwd())` da cópia canônica `.opencode/plugins/lib/prd-adr-pipeline/checks.mjs` ⇒ PRD-01 PASS e ADR-02 PASS; ADR-01 só PASSA com `SPEC.md` e `TASKS.md` no diretório do ADR, artefatos do `sdd-compiler` fora deste batch.
- Fronteira: `grep -rn "@nestjs\|drizzle\|from 'pg'\|SQL" backend/apps/control-plane/src/auth/domain/` ⇒ 0; teste de fronteira (check-boundaries/dependency-cruiser) verde; módulo importa de outro só `public/`.
- Contrato: `grep -n "strictObject\|version" backend/libs/shared-contracts/src/v1/index.ts` ⇒ schemas aditivos; payload com `user_id`, `sub` ou `tenant_id` recebe 400 nomeando o campo; `checkResponse` existente intacto.
- Credenciais: hash legado verifica uma vez, é regravado como scrypt e o login seguinte usa scrypt; `sub` igual ao `auth.users.id`; hash nunca em log ou erro; operador sem plano de recriação é 0.
- MFA: vetores RFC 6238 aceitos; código inválido recusado; mesmo passo reutilizado recusado pelo replay guard; segredo só na resposta de enroll e cifrado no DB com `key_id`.
- Sessão: reuso de refresh revoga a família; logout revoga família e jti; restart do app preserva revogação e estado de MFA; access nunca em storage ou cookie.
- Papel: `super_admin` é o único nome em token, gate, banco e teste; `superadmin` não aparece em código novo.
- Chaves: token assinado carrega `kid` no header; verificador escolhe a chave pelo `kid`; chave anterior verifica durante a sobreposição de ≥ 900 s + margem.
- Frontend: `grep -rn "supabase.auth" frontend/src/internal/data/internal-client.ts` ⇒ 0 no caminho migrado; exports da fachada preservados; smoke login → MFA → logout e refresh com 0 401 em página limpa, console limpo e 375/1280.
- Segurança: `grep -rni "token\|secret\|password\|sub" backend/apps/control-plane/src/auth/**` revisado; 0 PII/segredo; 0 afirmação de isolamento em produção.
- Escopo: `git diff` sem RPCs admin, Edge Functions, tenant/quota/PSP, migrations fechadas ou `internal/**` fora do cutover.

## 8. Implicações para desenvolvimento

- depende-de: PRD `.spec/prd/control-plane-auth-nest/PRD.md` §16 aprovado em 2026-12-06 (`PRD.md:328-334`); RF-01..RF-12 e NFR-01..NFR-04 (`PRD.md:123-140`); D-01..D-06 decididas em 2026-12-06 (`PRD.md:279-284`); RESEARCH e parecer técnico entregues (`RESEARCH.md`, 409 linhas); brain `regras/projetos/atlas-financeiro/control-plane-auth-decisoes-tecnicas`, `control-plane-auth-ciclo` e `arquitetura/projetos/atlas-financeiro/control-plane-arquitetura-java-ready` (lidos integralmente em 2026-12-06); contrato v1 (`backend/libs/shared-contracts/src/v1/index.ts:31-61,334-357`); padrão do app `cliente` (`backend/apps/cliente/src/auth/password-hasher.ts`, `refresh-service.ts`, `database-session-store.ts`, `token-verifier.ts:31`); DDL aditiva do schema `control_plane` (hoje inexistente: `database.providers.ts:21-22`; `database.tokens.ts:6`); Jira `AF-8`; E2 como pré-condição de qualquer afirmação de isolamento em produção.
- Interface congelada: o operador autentica no control-plane por login, refresh, logout, sessão e MFA TOTP sob envelopes v1 `strictObject` aditivos, sem `user_id`, `sub` ou `tenant_id` no payload; o access token preserva a semântica consumida pelo gate (chave de cache `userId:aalKey`) e o papel canônico é `super_admin`; refresh é opaco, gravado só como hash, rotativo, com família revogável; o access fica só em memória; o segredo TOTP é cifrado com AES-256-GCM e `key_id`, janela ±1 com replay guard; as chaves ES256 são um mapa `kid→PEM` em env com `kid` ativo no header e sobreposição ≥ 900 s + margem; credenciais e fatores no schema `control_plane`; recuperação permanece no Supabase nesta fatia, com re-login obrigatório; o domínio não importa Nest, Drizzle, SQL ou tipos Supabase e cada módulo só expõe `public/`. Qualquer mudança de fronteira, contrato, papel, claim, chave, cifra, TTL ou destino da recuperação exige novo ADR com `superseded-by`.
- Dev respeitar: validar `Principal.sub` antes de qualquer query; nunca aceitar dono do payload; rejeitar campo extra com 400 nomeando o campo; usar scrypt existente com `N=2^17, r=8, p=1` e `maxmem` de 256 MiB; bcrypt só na janela transitória de D-02, nunca reimplementado à mão; gerar refresh por CSPRNG e gravar só hash; rotação atômica e revogação de família no reuso; revogar família e jti no logout; derivar a decisão de MFA de estado de sessão no backend, nunca de claim forjável isolada; cifrar segredo com nonce único e `key_id`; nunca logar token, segredo, senha, `sub` ou e-mail; assinar com o `kid` ativo e aceitar a chave antiga durante a sobreposição; manter `fetchWithAuth` como único ponto de Bearer no cliente interno; não editar `frontend/src/internal/**` fora do cutover; não apagar `supabase/` antes de 0 referências; não escrever DSN, chave, PEM ou credencial; smoke na tela antes de concluir.
- Fora desta decisão: RPCs admin (13 leitura + 4 escrita de `internal-client.ts:16-37`); Edge Functions `verify-operator`, `mfa-recovery-codes` e `admin-invite-user`; migração do fluxo de recuperação nesta fatia (permanece no Supabase com re-login); remoção de `frontend/src/lib/supabase.ts` ou `@supabase/supabase-js` antes de 0 referências; tenant/quota/billing/PSP/asaas e webhooks; migrations fechadas `0001..0051+` e `001..011`; edição do legado; redesenho das telas internas; `SPEC.md`, `TASKS.md`, código, migration escrita, cutover, branch real, commit, PR, merge e escrita em Jira; RLS, grant ou config de produção e qualquer afirmação de isolamento antes de E2; D-07 golden, D-08 release e demais fatias do ciclo.

## 9. Rastreabilidade

- PRD: `.spec/prd/control-plane-auth-nest/PRD.md` — `prd-id: control-plane-auth-nest`, 16 seções, §16 aprovado em 2026-12-06 (`PRD.md:328-334`); RESEARCH entregue em `.spec/prd/control-plane-auth-nest/RESEARCH.md` (409 linhas).
- PRD §16: aprovado por HITL humano em 2026-12-06; autoriza RESEARCH e ADR-INDEX + ADR-001, não código, merge ou cutover sem os próximos HITL. D-01..D-06 marcadas como decididas em `PRD.md:279-284` e registradas no brain `regras/projetos/atlas-financeiro/control-plane-auth-decisoes-tecnicas`; D-07 e D-08 seguem com dono.
- Handoff: `.agents/skills/product-discovery-prd/assets/adr-handoff.md` é o template canônico; campos mapeados de `PRD.md` §6/§7/§8/§13/§14/§16 e de `RESEARCH.md` §0/§2/§3/§4/§5/§6/§7/§9/§10/§11/§12. Não há instância preenchida separada neste ciclo — limitação declarada, não substituída por palpite.
- Requisito ou seção de origem: RF-01..RF-12 e NFR-01..NFR-04 (`PRD.md:123-140`); PRE-01..PRE-12 (`PRD.md:102-115`); §7 (`PRD.md:146-159`); §13 (`PRD.md:263-273`); §14 D-02..D-06 (`PRD.md:280-284`); §16 (`PRD.md:328-334`).
- Parecer técnico: `RESEARCH.md` §0 (síntese), §3 (inventário), §4 (alternativas por decisão), §5 (D-07 bloqueado), §6 (riscos), §7 (premissas), §8 (spikes não executados), §9 (evidência), §10 (divergências), §11 (perguntas). Parecer é insumo, não aprovação.
- Jira: `AF-8` (História; Development Ready conforme PICCO de 2026-12-06); nenhuma escrita em Jira neste batch.
- Brain: `regras/projetos/atlas-financeiro/control-plane-auth-ciclo` (escopo e aceite); `regras/projetos/atlas-financeiro/control-plane-auth-decisoes-tecnicas` (D-02..D-06); `arquitetura/projetos/atlas-financeiro/control-plane-arquitetura-java-ready` (fronteira e destino Java).
- Branch planejada: `adr/control-plane-auth-nest/01-auth-borda`; índice com `merge: —`.

## 10. Desvio do PRD

| ID | O que desvia do PRD | Motivo | Aprovação | Guarda |
|---|---|---|---|---|
| DV-01 | Fonte da auth do operador passa de Supabase Auth/GoTrue para o control-plane Nest | Decisão humana D-01 de 2026-12-06; 11 chamadas com `arquivo:linha`; brain `control-plane-auth-ciclo` | D-01 decidida por humano em 2026-12-06 e §16 aprovado (`PRD.md:279,330`) | Contrato v1 validado + smoke de `PRD.md` §12 |
| DV-02 | Credenciais do operador passam a viver no schema `control_plane`, que ainda não tem DDL no repo | Decisão humana D-02/D-04 de 2026-12-06; `database.providers.ts:21-22` referencia schema/papel sem migration | D-02 e D-04 decididas por humano + engineer em 2026-12-06 (`PRD.md:280,282`) | DDL aditiva; nenhuma coluna, DSN ou credencial inventada neste ADR; M5 |
| DV-03 | MFA TOTP deixa de ser do GoTrue e passa a ser implementado no control-plane | Decisão humana D-03 de 2026-12-06; fator hoje em `auth.mfa_factors` | D-03 decidida por humano + engineer em 2026-12-06 (`PRD.md:281`) | D-03, M6, vetores RFC 6238 e teste com autenticador real |
| DV-04 | `SessionStore` deixa de ser em memória | `session-store.ts:4-28` + requisito de revogação sobreviver a restart | D-04 decidida por humano + engineer em 2026-12-06 (`PRD.md:282`) | D-04, teste de restart, reuso de refresh e logout |

A redação do §16 lista D-02..D-06 como abertas enquanto §14 e o brain as registram decididas em 2026-12-06; a divergência é registrada no ledger do índice e em §11, sem edição do PRD.

## 11. Perguntas abertas

| ID | Pergunta | Dono | Prazo |
|---|---|---|---|
| Q-01 | Claim do access token: emitir `aal` e `mfa` juntos ou derivar o booleano de `aal`? A semântica da chave de cache `userId:aalKey` e a distinção `mfa-required`/`denied` não podem mudar. | backend-engineer + frontend-engineer | antes da SPEC (PRE-07; R-06) |
| Q-02 | Reuso de hasher/refresh/throttle/logger do app `cliente`: extrair para lib compartilhada ou duplicar no control-plane? Sem duplicar criptografia nem mudar parâmetros. | orquestrador + engineer | antes da SPEC (Q-08 do RESEARCH) |
| Q-03 | Como congelar baseline golden/smoke dos fluxos internos? Fixtures atuais são unitárias com mocks. | qa-engineer | antes do fechamento (D-07 BLOQUEADO) |
| Q-04 | Release alvo e janela operacional do smoke na tela, 375/1280. | humano | antes do fechamento (D-08) |
| Q-05 | Executar E2 para permitir qualquer afirmação de isolamento em produção. | humano + ops | fora desta fatia; 0 afirmação até lá |
| Q-06 | Reconciliar a redação do §16 (D-02..D-06 abertas) com §14 e o brain (decididas em 2026-12-06). | product-manager | antes do merge |
| Q-07 | Gerar `SPEC.md` e `TASKS.md` no diretório do ADR para `unit: adr` com `in-progress`. | sdd-compiler | antes do gate ADR-01 |
| Q-08 | Revisar este rascunho e promover `status` por aprovação técnica humana observável. | arquiteto decisor / humano | antes do merge |

## 12. More Information

Tabela decisão → fonte (hits do brain lidos integralmente neste batch; busca literal do pedido, variações `control-plane-auth-nest auth do operador ADR decisões técnicas` e `control-plane arquitetura java-ready modular monolith domínio puro`, contraponto global; nenhum hit sustenta afirmação sem leitura integral):

| Decisão | Camada/escopo/caminho |
|---|---|
| Escopo, aceite e direção modular da fatia | `regras/projetos/atlas-financeiro/control-plane-auth-ciclo` |
| D-02..D-06 decididas por HITL em 2026-12-06 e pendências D-07/D-08 | `regras/projetos/atlas-financeiro/control-plane-auth-decisoes-tecnicas` |
| Fronteira domain/application/adapters, port só externo, v1 como ACL, mapa Java | `arquitetura/projetos/atlas-financeiro/control-plane-arquitetura-java-ready` |
| Forma e campos do ADR | `.agents/skills/adr-authoring/assets/adr-template.md`; `.agents/skills/adr-authoring/scripts/check-adr.mjs` |
| Convenção local de 15 seções e ledger | `.spec/prd/auth-flows-nest/ADRs/ADR-001-auth-flows-nest/ADR.md`; `.spec/prd/auth-flows-nest/ADR-INDEX.md` |

Fontes externas oficiais citadas pelo ciclo, com data de consulta 2026-12-06 (via `RESEARCH.md` §2.3 e brain `control-plane-arquitetura-java-ready`; não reconsultadas para além do que o ciclo registrou):

- RFC 6238, TOTP — HOTP com passo de tempo; §5.2 recomenda aceitar no máximo um passo de deriva para frente/trás. URL: https://www.rfc-editor.org/rfc/rfc6238 — consulta: 2026-12-06.
- OWASP ASVS 5.0.0, autenticação — rate limiting, resposta uniforme contra enumeração, tokens revogáveis e segredo de segundo fator protegido. URL: https://owasp.org/www-project-application-security-verification-standard/ — consulta: 2026-12-06.
- NestJS modules. URL: https://docs.nestjs.com/modules — consulta: 2026-12-06.
- Spring Modulith. URL: https://spring.io/projects/spring-modulith — consulta: 2026-12-06.
- Strangler Fig Application (Fowler). URL: https://martinfowler.com/bliki/StranglerFigApplication.html — consulta: 2026-12-06.

Inferências marcadas, não fatos: o hash de produção em `auth.users.encrypted_password` é bcrypt e exportável (P-R1); o segredo TOTP é legível e utilizável como TOTP padrão (P-R2); o `AuthGuard` pode virar assíncrono sem quebrar consumidores (P-R3); `@nestjs/jwt` assina com `kid` e o verificador seleciona por header (P-R4); o v1 aceita os acréscimos sem editar schemas e o frontend os recebe por re-export (P-R5); o `sub` do operador pode ser o mesmo `auth.users.id` sem colisão (P-R6). Spikes S1..S5 foram propostos e não executados; nenhum resultado é afirmado.

Limitações declaradas: handoff sem instância preenchida separada; `check-adr.mjs` verifica só forma; `runPrdChecks` é checagem estrutural, não prova de gate semântico; nenhum teste, smoke, typecheck, build, branch, commit, PR, merge ou escrita em Jira é reivindicado.

Forma medida neste batch: `node .agents/skills/adr-authoring/scripts/check-adr.mjs` sobre este arquivo ⇒ 37/37 verificações de forma. `runPrdChecks` na cópia canônica `.opencode/plugins/lib/prd-adr-pipeline/checks.mjs` ⇒ PRD-01 PASS, ADR-02 PASS; ADR-01 FAIL apenas por `unit=adr` sem `SPEC.md` e `TASKS.md` no diretório do ADR, artefatos do `sdd-compiler` fora deste batch.

## 13. Segurança, dados e DDL

Dono exclusivamente de `Principal.sub` via `AuthGuard`; nenhum `user_id`, `sub` ou `tenant_id` entra no request. `strictObject` rejeita campo extra nomeando-o (`shared-contracts/src/v1/index.ts:20-24,31-61`). Falha fecha em erro nomeado sem PII; nenhuma mensagem ou log devolve token, segredo TOTP, `sub`, e-mail ou senha (NFR-02).

Senha: scrypt existente `N=2^17, r=8, p=1`, salt de 16 bytes, `maxmem` de 256 MiB e comparação em tempo constante (`backend/apps/cliente/src/auth/password-hasher.ts:1-74`). Bcrypt só existe na janela transitória de D-02 para verificar hash legado uma vez e regravar scrypt; nunca é reimplementado à mão e o mecanismo concreto de verificação (pgcrypto já usado nos seeds ou dependência isolada) é detalhe de implementação da SPEC, nunca um segundo hasher scrypt.

Sessão: access só em memória no frontend; refresh opaco gravado como hash no DB, com rotação atômica, revogação de família e revogação de jti no logout, portando o padrão do app `cliente` (`refresh-service.ts`; `database-session-store.ts`; `frontend/src/session/session.ts:46-50,252-273`). Estado em DB sobrevive a restart.

MFA: TOTP RFC 6238 com parâmetros do fator persistidos para aceitar o autenticador existente; segredo cifrado com AES-256-GCM na aplicação, nonce por registro e `key_id` para rotação; janela ±1 passo e replay guard por `last_used_step`. Segredo só aparece na resposta de enroll; código inválido não revela qual campo falhou.

Chaves: mapa `kid→PEM` em env, `kid` ativo para assinar e `kid` no header para verificar; sobreposição ≥ 900 s + margem. Custódia e valores são de ops; nenhuma chave, PEM ou segredo é reproduzido neste ADR. `CONTROL_PLANE_JWT_SECRET` é apenas citado como nome atual (`jwt-config.ts:12`), sem valor.

DDL: aditiva no schema `control_plane`, usando o papel `control_plane_app_role` já referenciado (`database.providers.ts:21-22`; `database.tokens.ts:6`), seguindo o padrão do app `cliente` (role de aplicação, RLS por GUC derivado de `Principal.sub`, hash de refresh, revogação). A migration concreta, colunas e grants são artefato da SPEC; nenhum DSN, coluna ou credencial é inventado aqui.

E2 permanece aberto: staging local isolado, com contas descartáveis e limpeza ao final. Este ADR não afirma isolamento em produção, não escreve policy, grant ou config de produção e não reivindica resultado de teste ou smoke.

## 14. Rollback

Da decisão, antes do HITL: remover a linha 1 de `ADR-INDEX.md` e este diretório; nenhum código, migration, config, estado, branch, commit, PR, merge ou Jira foi tocado.

Da fatia, após implementação: rollback aditivo — desativar as rotas novas e devolver as telas à fiação legada sem deletar módulo, contrato, cliente HTTP ou migration nova; não apagar `supabase/` antes de 0 referências; sem `DROP`, `DELETE`, backfill ou corte de dados. Sinais de aborto em `PRD.md` §2: 401 persistente após 1 refresh; MFA aceito sem segundo fator ou fator de outro operador; access token em storage ou cookie; refresh reutilizado sem revogar família; segredo TOTP em claro em log ou erro; TOTP incompatível com o autenticador existente; `supabase.auth` remanescente no caminho migrado; console sujo ou quebra em 375/1280. Prazo: imediato, durante o smoke de fechamento, antes do PR. Reverter não restaura a sessão Supabase nem dados históricos.

## 15. Handoff

Objetivo: registrar a decisão arquitetural da fatia 1 do control plane — fronteira modular Java-ready e migração da auth do operador para o Nest com credenciais próprias. Decisões congeladas: modular monolith por domínio com `domain/` puro, `application/`, `adapters/`, `public/` e v1 como ACL; D-02 export de hash com re-hash scrypt; D-03 MFA híbrido com AES-256-GCM e `key_id`; D-04 sessão/refresh/família em DB, guard assíncrono, access em memória, recuperação isolada com re-login e papel único `super_admin`; D-05 mapa `kid→PEM`; D-06 contrato aditivo. Origem: PRD §14/§16, RESEARCH (409 linhas), brain e Jira `AF-8`.

Paramos em ADR + índice; sem `SPEC.md`, `TASKS.md`, código, migration, branch, commit, PR, merge, cutover ou escrita em Jira. Pendências: claim `aal`/`mfa` (Q-01), reuso de código de segurança (Q-02), golden/smoke D-07 (Q-03), release D-08 (Q-04), E2 (Q-05), redação do §16 (Q-06), SPEC/TASKS (Q-07) e revisão humana do rascunho (Q-08). Divergências registradas no ledger e em §10/§11/§12: papel resolvido, claim em aberto, `checkResponse` resolvido por schema novo, recuperação isolada, código de segurança em aberto, `control_plane` sem DDL, D-07 bloqueado e E2 aberto. Próximos passos: humano revisar e aprovar este ADR; `sdd-compiler` produzir SPEC/TASKS; engenharia implementar com smoke na tela. Nenhuma aprovação automática.
