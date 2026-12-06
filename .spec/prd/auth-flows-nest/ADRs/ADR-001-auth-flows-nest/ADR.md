---
status: proposed
date: 2026-12-06
decision-makers: architect (P1) — proposta; aprovação técnica humana pendente
consulted: product-manager (PRD §16, Jira AF-6); orquestrador (D-01..D-05 e D-09 decididas 2026-12-06); engineer (RESEARCH.md, parecer técnico anexo, 354 linhas); qa-engineer (D-06 como dona do golden)
informed: backend-engineer; frontend-engineer; qa-engineer; code-reviewer
confidence: alta (PRD §16 aprovado em 2026-12-06; D-02, D-03, D-04, D-05 e D-09 decididas por HITL e registradas em PRD §14 e no brain regras/projetos/atlas-financeiro/auth-flows-decisoes-tecnicas; fontes locais com arquivo:linha e 2 URLs oficiais consultadas em 2026-12-06); média (cutover sem execução neste ADR; P-R3/P-R4 abertas; Q-01/Q-02 decididas em 2026-12-06); baixa (golden BLOQUEADO, R-G aberto e E2 sem afirmação de isolamento em produção)
prd: .spec/prd/auth-flows-nest/PRD.md
origin: RF-01..RF-12; NFR-01..NFR-03; §6; §7; §13; §14 D-02..D-05 e D-09; §16
approved-by: ""
approved-at: ""
superseded-by: ""
---

# ADR-001 — Fluxos de auth na borda Nest: signup invite-only, recuperação com token opaco e troca re-verificada sob contrato v1 aditivo

> Unidade: 1 ADR = 1 branch planejada = 1 PR futura = 1 revisão humana; merge humano. Branch planejada `adr/auth-flows-nest/01-auth-borda`; nenhuma branch real, commit, PR ou merge criado.
> Índice: linha `in-progress` e `unit: adr` por decisão de estado do ledger do orquestrador; este registro permanece `proposed`. `unit: adr` com `in-progress` exige `SPEC.md` e `TASKS.md` do `sdd-compiler` — fora do escopo deste batch; nenhum PASS de gate é reivindicado por este registro.
> PRD §16 aprovado por HITL humano em 2026-12-06 (`PRD.md:319-325`); D-01..D-05 e D-09 decididas em 2026-12-06 (`PRD.md:267-275`; brain `regras/projetos/atlas-financeiro/auth-flows-decisoes-tecnicas`). RESEARCH entregue em `.spec/prd/auth-flows-nest/RESEARCH.md` (354 linhas; parecer técnico anexo do engineer, insumo não aprovador). Jira `AF-6` em Development Ready.
> Limitações declaradas: handoff em `.agents/skills/product-discovery-prd/assets/adr-handoff.md` é o template canônico, sem instância preenchida separada; campos mapeados de PRD/RESEARCH/Brain. Nenhuma biblioteca, provedor de e-mail, URL ou DSN é inventado; a RPC de convite é a legada `public.admin_resolve_invited_user` (Q-02), não criação nova. Nenhum TTL diferente de 15 minutos, data de release ou resultado de teste é inventado. Nenhuma afirmação de isolamento em produção.

## 1. Context and Problem Statement

Os três fluxos de auth ainda dependem do Supabase. Cinco chamadas foram inventariadas: `supabase.functions.invoke` em `SignupForm.tsx:102`, `resetPasswordForEmail` em `forgot-password-form.tsx:54-56`, `setSession` no boot em `auth-hash-bootstrap.ts:28-31`, `getSession` em `SetPasswordPage.tsx:69-70` e `updateUser` em `SetPasswordPage.tsx:110`. A ponte do fragmento classifica convite e recuperação em `auth-hash-intent.ts:43-82`, reescreve a URL antes de qualquer navegação em `auth-hash-bootstrap.ts:10-13,23-24` e guarda só `userId:origem` no cookie de intenção (`pending-password-setup.ts:1-11`). A resposta da solicitação de recuperação já é uniforme para e-mail existente e inexistente (`forgot-password-form.tsx:73-77`).

A borda Nest do app `cliente` cobre só login, refresh, check, me e logout (`public-auth.controller.ts:106,172`; `auth.controller.ts:40,50,64`) e o contrato v1 não tem schema para os três fluxos (`backend/libs/shared-contracts/src/v1/index.ts:20-24,31-36,334-356`). Não há tabela de token de recuperação em `backend/migrations/001_cliente_auth.sql:18-45`; as invariantes ali e em `password-hasher.ts:3-12,44-64` e `refresh-service.ts:29,62-93,149-181` são scrypt nativo `N=2^17, r=8, p=1`, refresh opaco com hash SHA-256, rotação atômica e revogação de família, e access só em memória com espelho do refresh em `frontend/src/session/session.ts:47,50,86-90`. Nenhuma dessas invariantes pode mudar sem novo ADR.

Quatro regras de senha convivem hoje: 8..72 bytes no form (`SignupForm.tsx:156-159`), `min(12)` no contrato de login (`index.ts:31-34`), `MIN_PASSWORD_LENGTH=12` no hasher (`password-hasher.ts:4,54-57`) e `min(6)` em `SetPasswordPage.tsx:86-90`. A origem do teto de 72 bytes é inferência, sem fonte no repo (`RESEARCH.md:212`). Nenhuma tela de troca autenticada fora de `frontend/src/internal/**` foi localizada, e `SetPasswordPage.tsx:12,42-50` depende de `internal/**` — "fora de `internal/**`" não significa "sem dependência de `internal/**`" (`RESEARCH.md:127`).

O parecer do engineer (`RESEARCH.md:9-30,141-222`) avalia cinco decisões com alternativas, custo, acoplamento, testabilidade, segurança e reversibilidade; recomenda as opções A/B/A/A/B respectivamente, sem aprovar nada. Premissas PRE-01..PRE-12 e P-R1..P-R4 seguem abertas, spikes S1..S5 não foram executados (`RESEARCH.md:263-296`).

Forças em tensão: (a) levar as três operações para a borda sem reintroduzir `supabase.auth` ou sessão Supabase (M1, R-05); (b) manter o canal de entrega decidido: adaptador fake/dev que registra o link em `harness/` para o smoke, com envio real de e-mail como dívida de ADR próprio e nenhum provedor inventado; (c) reduzir conta órfã sem entrar em território de tenant/quota excluído pelo PRD §7; (d) re-verificar a senha atual no backend sem arrastar o guard de primeiro acesso de `internal/**`; (e) tornar o link de recuperação revogável e de uso único sem token em URL, log ou erro; (f) unificar a política de senha sem inventar destino para contas 12..14 caracteres; (g) manter o contrato v1 aditivo e o dono fora do payload; (h) golden com baseline dos três fluxos e E2 seguem como pré-condições, não como resultados reivindicados.

## 2. Decision Drivers

- 5 chamadas `supabase.auth`/functions nos fluxos → 0 em signup, forgot-password, boot/deep-link e definir/trocar senha; 0 401 em página limpa no smoke (RF-01/RF-10; M1/M2; `PRD.md:80-81`).
- Signup invite-only: credencial criada no `CLIENTE_DB` só para e-mail pré-convidado; perfil/tenant já no control plane; nenhuma RPC, DSN ou role de provisionamento inventada (D-03; `PRD.md:269`; RESEARCH §4.2 B).
- Solicitação de recuperação com resposta **202 uniforme**, sem enumeração de existência de conta e sem token no body; entrega delegada a porta configurável com adaptador fake/dev que registra o link em `harness/` para o smoke; envio real de e-mail fica como dívida explícita para ADR próprio (D-02; Q-01 decidida 2026-12-06; OWASP 2026-12-06).
- Consumo do link sem `supabase.auth.setSession`: token opaco de uso único, hash SHA-256, tabela aditiva em `cliente`, **TTL 15 minutos**, revogação no consumo, URL reescrita antes da navegação, nenhum segredo em log ou erro (D-05; RF-05/RF-06; R-07; OWASP 2026-12-06).
- Troca autenticada em tela pública mínima nova fora de `frontend/src/internal/**`, com re-verificação no backend por `verifyPassword`, dono por `Principal.sub` e revogação de famílias de refresh após troca **e** recuperação (D-04; RF-07; `password-hasher.ts:67-72`).
- Política de senha unificada em **15 caracteres** contados como code points, sem regras de composição, Unicode e espaço aceitos, máximo ≥64 e transição para contas 12..14; uma única unidade em form, contrato e hasher, com remoção de `min(6)` (D-09; NIST SP 800-63B-4 consultado 2026-12-06).
- Contrato v1 `strictObject` aditivo: envelopes com `version: v1`, nenhum `user_id`, `sub` ou `tenant_id` no payload, 400 nomeando campo extra; edição incompatível de schema antigo vai para v2 (RF-03; NFR-01; `index.ts:20-24`).
- Invariantes preservadas: scrypt `2^17/8/1` com `maxmem` de 256 MiB, refresh opaco com rotação e revogação de família, access só em memória e `fetchWithAuth` com 1 refresh em 401 (RF-08; PRE-01..PRE-03).
- Contenção de escopo e honestidade: fora `internal/**`, quota/tenant/PSP e migrations `002..010`; golden BLOQUEADO e E2 aberto impedem 0 divergência e isolamento em produção reivindicados (PRD §7/§13; R-G; R-E2).

## 3. Considered Options

- **A — escolhida:** uma decisão de fronteira com cinco facetas — borda Nest para os três fluxos, adaptador de entrega fake/dev com artefato em `harness/`, signup invite-only, tela pública mínima de troca re-verificada, token opaco com DDL aditiva e TTL de 15 minutos, e política de 15 caracteres — sob contrato v1 aditivo e invariantes de sessão intactas.
- **B — manter GoTrue/Supabase como transporte do e-mail e da sessão:** descartada — reintroduz `supabase.auth` e `setSession`, contradiz D-01 e a meta 5 chamadas → 0, e mistura duas identidades e dois donos (RESEARCH §4.1 B; R-05).
- **C — devolver o link na resposta da API, sem entrega externa:** descartada — token em trânsito e console, além de oráculo de existência de conta; inaceitável mesmo sendo fácil de desfazer (RESEARCH §4.1 C; R-TOKEN).
- **D — signup self-service com provisionamento de tenant/perfil na borda Nest:** descartada — entra em território excluído pelo PRD §7, exige novo PICCO e repete a compensação não transacional da Edge legada (`signup-public/index.ts:130-161`; `0101_signup_public_rpc.sql:18-21`; R-01).
- **E — reutilizar `SetPasswordPage` com modo `?origem=troca`:** descartada — arrasta `sanitizeReturnTo`, `use-internal-operator` e a semântica convite/recuperação para uma terceira origem, arriscando o guard de primeiro acesso (`SetPasswordPage.tsx:12,42-50,56-61`; RESEARCH §4.3 A; R-INTERNAL).
- **F — JWT de recuperação sem estado no DB:** descartada — não revogável antes do `exp`, exige chave e validação de `iss/aud`, e diverge do padrão local de refresh opaco (RESEARCH §4.4 B).
- **G — código curto digitado na tela:** descartada — UX nova e throttle adicional sem decisão humana; não reduz o risco de vazamento do fragmento (RESEARCH §4.4 C).
- **H — unificar senha em 12 caracteres ou baixar hasher/contrato para 8 bytes:** descartada — fica abaixo do mínimo de 15 caracteres para fator único da fonte NIST consultada em 2026-12-06 e preserva a divergência entre quatro camadas (RESEARCH §4.5 A/C; R-SENHA).

Única opção viável para eliminar as 5 chamadas sem reintroduzir sessão Supabase, sem entrar em tenant/quota e sem token em URL é a borda Nest com contrato aditivo; as demais foram eliminadas pelas restrições acima, não por preferência estilística.

## 4. Decision Outcome

Adotamos a alternativa A nas cinco decisões D-02, D-03, D-04, D-05 e D-09 — migrar signup, recuperação e troca de senha para a borda Nest do app `cliente`, com contrato v1 aditivo, entrega delegada a porta configurável, signup invite-only, tela pública mínima de troca re-verificada, token opaco com DDL aditiva e TTL de 15 minutos, e senha de 15 code points — porque esta combinação remove a dependência de Supabase Auth sem transportar dono no payload, sem editar migrations legadas e sem substituir as invariantes de sessão já congeladas.

| # | Decisão congelada | Fonte | Alternativa rejeitada e motivo |
|---|---|---|---|
| 1 | Adaptador de entrega na borda: a rota emite o token e delega o envio a porta configurável; adaptador fake/dev registra o link em `harness/` para o smoke; envio real de e-mail como dívida de ADR próprio; resposta 202 uniforme, sem enumeração e sem token no body | D-02 (`PRD.md:268`; Q-01 decidida 2026-12-06; RESEARCH §4.1 A); RF-04/RF-05; OWASP 2026-12-06 | B mantém GoTrue e as chamadas; C devolve token na resposta e cria oráculo de existência |
| 2 | Signup invite-only: Nest cria só credencial para e-mail pré-convidado; perfil/tenant no control plane; convite validado pela RPC legada `public.admin_resolve_invited_user(p_email)` via `service_role` no backend (`supabase/migrations/0080:10,77`); convite ausente ou e-mail duplicata ⇒ **201 genérico**, sem PII, sem escrita e sem enumeração (adendo 2026-12-06) | D-03 (`PRD.md:269`; Q-02 decidida 2026-12-06; adendo `core.ts:310-313`; RESEARCH §4.2 B); RF-01/RF-02 | D provisiona tenant no território excluído e repete compensação não atômica; híbrido por job deixa janela sem perfil |
| 3 | Tela pública mínima nova fora de `frontend/src/internal/**`, re-verificação por `verifyPassword`, dono por `Principal.sub`; famílias de refresh revogadas após troca **e** recuperação | D-04 (`PRD.md:270`; RESEARCH §4.3 B); RF-07; NFR-01 | E arrasta `internal/**` e confunde três origens; estender `/auth/me` mistura leitura e mutação sensível |
| 4 | Token opaco de uso único, hash SHA-256, tabela aditiva em `cliente`, TTL **15 minutos**, revogação no consumo; sem segredo em log ou erro | D-05 (`PRD.md:271`; RESEARCH §4.4/§5); RF-05/RF-06; R-07 | F não é revogável antes do `exp`; G cria UX e throttle novos sem decisão |
| 5 | Senha de 15 caracteres como code points, sem composição, Unicode e espaço aceitos, máximo ≥64, transição para contas 12..14; unidade única em form, contrato e hasher; `min(6)` removido | D-09 (`PRD.md:275`; RESEARCH §4.5 B); R-03; NIST SP 800-63B-4 2026-12-06 | H mantém 12 ou 8 bytes e a divergência de quatro camadas, abaixo do mínimo consultado |

As cinco linhas são facetas de uma única decisão de fronteira e de uma única fatia de cutover; não são fases distintas a virar ADRs separados. Mudança em qualquer uma exige novo ADR com `superseded-by`, não edição deste.

## 5. Consequences

- Good, because as 5 chamadas Supabase saem dos fluxos e a autoridade passa a ser a borda Nest com dono por `Principal.sub`, sem sessão legada no fragmento.
- Good, because a rota de recuperação responde 202 de forma uniforme e não devolve token: nem enumeração de conta nem vazamento no body.
- Good, because o token de uso único com hash SHA-256 e TTL de 15 minutos é revogável no consumo e deixa o DB sem segredo em claro, no padrão de `refresh_tokens`.
- Good, because a tela nova de troca fica fora de `internal/**` e o guard de primeiro acesso permanece intocado; senha errada é rejeitada no backend por `verifyPassword`.
- Good, because a revogação de famílias de refresh após troca e recuperação limita a janela de sessões derivadas de credencial comprometida.
- Good, because 15 code points, sem composição, Unicode e espaço alinhados à fonte NIST consultada encerram a divergência das quatro camadas de senha.
- Good, porque DDL aditiva em `cliente` preserva `001_cliente_auth.sql` e as migrations `002..010`, mantendo caminho de volta por remoção aditiva.
- Bad, because o envio real de e-mail não é entregue nesta fatia: fica como dívida explícita para ADR próprio e o smoke depende do artefato registrado pelo adaptador fake/dev em `harness/` (Q-01 decidida 2026-12-06).
- Bad, because o convite depende da RPC legada `public.admin_resolve_invited_user(p_email)` com `service_role` (`0080:10,77`): a chamada é só no backend e a dependência é declarada, com 0 `supabase.auth` no cliente (Q-02 decidida 2026-12-06).
- Bad, because uma tela pública nova contraria a redação de `PRD.md:228` e exige aprovação humana registrada, além de smoke das duas origens existentes (DV-02).
- Bad, because contas com senha de 12..14 caracteres precisarão de recuperação para atingir 15; esse é o custo de migração assumido por D-09, não medido neste ADR.
- Bad, because consumir recuperação sem emitir sessão pode alterar `SessionCheck` de `SetPasswordPage.tsx:63-81,175-181` e `RequireSession` em `guards.tsx:138-143` (P-R4; conflito com PRE-07).
- Bad, because a leitura por hash sem sessão depende de função `SECURITY DEFINER` estreita, análoga a `cliente.sub_por_hash_refresh` (`001_cliente_auth.sql:107-117`); premissa P-R3 não validada por spike.
- Bad, because golden está BLOQUEADO para os três fluxos e R-G em `accounts.service.ts:217,252` ameaça a meta de 0 401: nenhuma divergência zero ou isolamento em produção pode ser afirmado.
- Bad, because `unit: adr` com linha `in-progress` exige `SPEC.md` e `TASKS.md` do `sdd-compiler`; até lá o gate ADR-01 na cópia canônica `checks.mjs` não pode ser promovido a PASS.

## 6. Pros and Cons of the Options

### Fronteira Nest com contrato v1 aditivo

- Good, because envelopes `strictObject` com `version: v1` preservam schemas antigos e rejeitam `user_id`, `sub` e `tenant_id` nomeando o campo.
- Bad, because três novos conjuntos de rota, service e schema entram no app `cliente`, aumentando a superfície de teste e a necessidade de smoke na tela.

### Adaptador de entrega fake/dev com artefato em `harness/`

- Good, because a borda não conhece provedor: o adaptador fake/dev registra o link em `harness/` para o smoke, é testável e pode ser substituído por ADR próprio sem apagar o legado.
- Bad, because o envio real de e-mail fica como dívida com dono e ADR próprio; o smoke prova apenas o link registrado pelo adaptador fake/dev, não uma entrega real.

### Signup invite-only com perfil no control plane

- Good, because conta sem convite ou e-mail duplicata recebe 201 genérico antes de qualquer escrita, reduzindo conta órfã e duplicação sem enumerar existência (adendo 2026-12-06).
- Bad, because depende da RPC legada `public.admin_resolve_invited_user` com `service_role` no backend (`0080:10,77`): dependência externa ao app `cliente`, não validada neste ADR.
- Bad, because o 201 genérico não distingue convite pendente de duplicata para o cliente: a tela precisa tratar a resposta como sucesso neutro, sem prometer conta criada (adendo 2026-12-06).

### Tela pública mínima de troca re-verificada

- Good, because isola senha certa e errada em um caso de teste, preserva o guard de primeiro acesso e mantém dono por `Principal.sub`.
- Bad, because autoriza interface nova fora do inventário do PRD e exige i18n, a11y e smoke em 375/1280 sem reutilizar `SetPasswordPage`.

### Token opaco com DDL aditiva e TTL de 15 minutos

- Good, because reusa o padrão de hash, rotação e revogação de `refresh_tokens` e permite provar emissão, expiração, uso, reuso e revogação em casos isolados.
- Bad, because exige migration nova, função estreita de leitura por hash e mudança na semântica de `SessionCheck`/`RequireSession` se o consumo não criar sessão.

### Política de 15 caracteres como code points

- Good, because uma única unidade em form, contrato e hasher elimina a aceitação de senha que o login rejeita.
- Bad, because a transição de contas 12..14 e a contagem por code point em Unicode exigem alteração de textos, fixtures e do hasher, com risco de regressão se alguma camada continuar medindo bytes ou UTF-16.

## 7. Confirmation

Nenhum comando de teste, smoke, gate de código ou migration é reivindicado como executado neste ADR. São critérios executáveis para a fatia:

- Forma: `node .agents/skills/adr-authoring/scripts/check-adr.mjs .spec/prd/auth-flows-nest/ADRs/ADR-001-auth-flows-nest/ADR.md` ⇒ verificação de presença e forma, não prova semântica.
- Ledger: `node -e` com `runPrdChecks(process.cwd())` da cópia canônica `.opencode/plugins/lib/prd-adr-pipeline/checks.mjs` ⇒ PRD-01 PASS e ADR-02 PASS; ADR-01 só PASSA com `SPEC.md` e `TASKS.md` no diretório do ADR, artefatos do `sdd-compiler` fora deste batch.
- Rotas: `grep -rn "signup\|recovery\|change-password\|verifyPassword" backend/apps/cliente/src/auth/` ⇒ rotas dos três fluxos registradas em `public-auth.controller.ts` ou `auth.controller.ts` e `AuthModule`, respondendo com envelope v1; nenhuma rota nova fora da fatia.
- Contrato: `grep -n "strictObject\|version: 'v1'\|user_id\|tenant_id" backend/libs/shared-contracts/src/v1/index.ts` ⇒ schemas aditivos, `version: v1`, nenhum dono no request; payload com `user_id`, `sub` ou `tenant_id` recebe 400 nomeando o campo.
- Signup e convite: submeter e-mail sem convite ou duplicata ⇒ **201 genérico idêntico**, sem PII e sem escrita; e-mail pré-convidado cria só `cliente.credenciais` e login seguinte responde 200 v1; `public.admin_resolve_invited_user(p_email)` é chamada por `service_role` no backend, 0 `supabase.auth` no cliente e nenhuma RPC, DSN ou role de provisionamento novo aparece no diff.
- Entrega: `grep -rn "resetPasswordForEmail" frontend/src/components/shadcn/auth/forgot-password-form.tsx backend/apps/cliente/src/auth/` ⇒ 0; e-mail existente e inexistente devolvem 202 com mesmo corpo e tempo; token nunca aparece no body; adaptador fake/dev registra o link em `harness/` para o smoke; envio real de e-mail não é implementado nesta fatia (dívida de ADR próprio).
- Token: migration aditiva em `cliente` com `token_hash` único, `origem`, `estado`, `expira_em` e `consumido_em`; TTL de 15 minutos; transição atômica `ativo` para `usado`; reuso revoga o token e os pendentes do mesmo `sub`; nenhum token em claro em DB, log ou erro.
- Boot e tela: `grep -rn "supabase.auth\|setSession\|updateUser" frontend/src/boot/ frontend/src/pages/SetPasswordPage.tsx frontend/src/lib/auth-hash-intent.ts` ⇒ 0 chamadas; `replaceState` antes de qualquer navegação; `?origem=recuperacao`, `?origem=convite` e `?retorno=` preservados; comentário em `auth-hash-intent.ts:8` reescrito.
- Troca: senha atual correta ⇒ 200; senha errada ⇒ erro nomeado sem PII; `verifyPassword` é a única verificação; famílias de refresh revogadas após troca e após recuperação; nenhuma edição em `frontend/src/internal/**`.
- Senha: form, contrato e hasher medem 15 code points, aceitam Unicode e espaço, teto ≥64, sem regras de composição; `min(6)` removido de `SetPasswordPage.tsx:86-90`; contas 12..14 entram na transição decidida.
- Segurança: `grep -rni "token\|senha\|sub\|e-mail" backend/apps/cliente/src/auth/security-logger.ts` ⇒ payload fechado; `Principal.sub` com `set_config` por transação; 0 `auth.uid()` na borda; 0 afirmação de isolamento em produção antes de E2.
- Smoke e QA: checklist de 6 itens em `PRD.md:237-243` integralmente marcado — rotas, clients HTTP com `fetchWithAuth`, telas reais, testes frontend, smoke no BROWSER com 0 401 em página limpa e console limpo em 375/1280, QA reexecutado após integração. Golden D-06 permanece BLOQUEADO: 0 divergência não é critério exigível antes do baseline.
- Cerimônia: `check-adr.mjs` verifica só forma; `runPrdChecks` é estrutural; 1 ADR = 1 branch = 1 PR futura = 1 revisão humana; merge humano.

## 8. Implicações para desenvolvimento

- depende-de: PRD `.spec/prd/auth-flows-nest/PRD.md` §16 aprovado em 2026-12-06 (`PRD.md:319-325`); RF-01..RF-12 e NFR-01..NFR-03 (`PRD.md:114-130`); D-01..D-05 e D-09 decididas em 2026-12-06 (`PRD.md:267-275`); RESEARCH e parecer técnico entregues (`RESEARCH.md:1-30,141-222,347-354`); handoff canônico mapeado de PRD/RESEARCH/Brain; brain `regras/projetos/atlas-financeiro/auth-flows-decisoes-tecnicas`, `auth-flows-ciclo-escopo` e `auth-flows-q01-q02` (Q-01/Q-02 decididas em 2026-12-06); 5 chamadas em `SignupForm.tsx:102`, `forgot-password-form.tsx:54-56`, `auth-hash-bootstrap.ts:28-31`, `SetPasswordPage.tsx:69-70,110`; ponte em `auth-hash-intent.ts:43-82`; contrato v1 em `backend/libs/shared-contracts/src/v1/index.ts:20-24,31-36,334-356`; invariantes em `password-hasher.ts:3-12,44-64`, `refresh-service.ts:29,62-93,149-181`, `session.ts:47,50,86-90` e `001_cliente_auth.sql:18-45`; Jira `AF-6` em Development Ready; Q-01/Q-02 decididas em 2026-12-06: adaptador fake/dev com artefato em `harness/` e RPC legada `public.admin_resolve_invited_user` via `service_role` no backend (`0080:10,77`); D-06 com qa-engineer; D-07 com dono humano; E2 como pré-condição de qualquer afirmação de isolamento em produção.
- Interface congelada: os três fluxos passam a ser operados pelo app `cliente` com envelopes v1 `strictObject` aditivos e `version: v1`, sem `user_id`, `sub` ou `tenant_id` no payload; solicitação de recuperação responde 202 uniforme e sem token no body, com adaptador fake/dev que registra o link em `harness/` e envio real de e-mail como dívida de ADR próprio; signup valida convite pela RPC legada `public.admin_resolve_invited_user` via `service_role` no backend, 0 `supabase.auth` no cliente, e responde **201 genérico** para convite ausente ou e-mail duplicata — sem PII, sem escrita e sem enumeração (adendo 2026-12-06, `core.ts:310-313`); token de recuperação é opaco, de uso único, com hash SHA-256 em tabela aditiva em `cliente`, TTL de 15 minutos e revogação no consumo; convite e recuperação preservam `?origem=` e o `?retorno=` do convite, com URL reescrita antes da navegação; troca autenticada exige `verifyPassword` no backend, dono por `Principal.sub` e revogação de famílias de refresh após troca e recuperação; senha é 15 code points sem composição, Unicode e espaço aceitos, máximo ≥64; scrypt `2^17/8/1`, refresh opaco com rotação/revogação de família e access em memória não mudam; `001_cliente_auth.sql` e migrations `002..010` não são editadas. Qualquer mudança de rota, envelope, TTL, regra de senha, regras do token ou provedor exige novo ADR com `superseded-by` ou adendo registrado no índice.
- Dev respeitar: validar `Principal.sub` como UUID e definir GUC por transação no padrão de `auth.controller.ts:52-58`; rejeitar campo extra de dono com 400 nomeando o campo; gerar token por CSPRNG e gravar só hash; ler token sem sessão por função estreita, sem `SECURITY DEFINER` ampla; revogar em consumo e em reuso; nunca logar token, senha, `sub`, e-mail ou URL; manter `fetchWithAuth` como único ponto de Bearer e 1 refresh em 401; unificar contagem de senha em code points nos quatro pontos; não editar `frontend/src/internal/**`, quota/tenant/PSP ou migrations fechadas; não escrever provedor, URL ou DSN; usar só a RPC legada de convite no backend via `service_role`, nunca no cliente; smoke na tela antes de concluir.
- Fora desta decisão: `SPEC.md`, `TASKS.md`, código, migration escrita, cutover, branch real, commit, PR, merge e escrita em Jira; provedor de e-mail concreto e envio real (dívida explícita para ADR próprio); RPC de convite nova ou chamada no cliente; artefato do adaptador em `harness/` é evidência de smoke, não config; tela e guardas de MFA/recovery codes em `frontend/src/internal/**`; quota, tenant, PSP/asaas, assinaturas e webhooks; migrations `002..010` e edição retroativa de `001`; model/adapter puros; login/refresh existentes além do necessário ao cutover; RLS, grant ou config de produção e afirmação de isolamento antes de E2; D-06 golden, D-07 release e outras fatias AF-1..AF-5.

## 9. Rastreabilidade

- PRD: `.spec/prd/auth-flows-nest/PRD.md` — `prd-id: auth-flows-nest`, 16 seções, §16 aprovado em 2026-12-06 (`PRD.md:319-325`); RESEARCH entregue em `.spec/prd/auth-flows-nest/RESEARCH.md` (354 linhas).
- PRD §16: aprovado por HITL humano em 2026-12-06; autoriza ADR-INDEX + ADR-001, não código, cutover, merge ou promoção de gate. D-01..D-05 e D-09 marcadas como decididas em `PRD.md:267-275` e registradas no brain `regras/projetos/atlas-financeiro/auth-flows-decisoes-tecnicas`; D-06, D-07 e D-08 seguem com dono humano. Divergência de redação "§16 pendente" no corpo do PRD é declarada em `RESEARCH.md:320` e tratada com o §16 como canônico, sem edição do PRD neste batch.
- Handoff: `.agents/skills/product-discovery-prd/assets/adr-handoff.md` é o template canônico; campos mapeados de `PRD.md` §6/§7/§8/§13/§14/§16 e de `RESEARCH.md` §0/§2/§3/§4/§5/§6/§7/§9/§10/§11/§12. Não há instância preenchida separada neste ciclo — limitação declarada, não substituída por palpite.
- Requisito ou seção de origem: RF-01..RF-12 e NFR-01..NFR-03 (`PRD.md:114-130`); PRE-01..PRE-12 (`PRD.md:93-107`); §7 (`PRD.md:136-146`); §13 (`PRD.md:251-261`); §14 D-02..D-05 e D-09 (`PRD.md:268-275`); §16 (`PRD.md:319-325`).
- Parecer técnico: `RESEARCH.md:9-30` — status emitido, viabilidade condicionada, 5 recomendações não decisórias; riscos em `RESEARCH.md:244-260`; premissas em `:263-282`; spikes não executados em `:286-296`; divergências em `:318-325`; handoff em `:347-354`. Parecer é insumo, não aprovação.
- Jira: `AF-6` (História) em Development Ready; nenhuma escrita em Jira neste batch.
- Branch planejada: `adr/auth-flows-nest/01-auth-borda`; índice com `merge: —`.

## 10. Desvio do PRD

| ID | O que desvia do PRD | Motivo | Aprovação | Guarda |
|---|---|---|---|---|
| DV-01 | Fonte dos três fluxos passa de Supabase Auth/Edge para a borda Nest | D-01 e decisão humana de 2026-12-06; 5 chamadas em arquivos com `arquivo:linha` | D-01 aprovada por humano em 2026-12-06 (`PRD.md:267,321-324`); AF-6 em Development Ready | `grep` 0 `supabase.auth`/`supabase.functions` nos fluxos; smoke com 0 401 em página limpa |
| DV-02 | Tela pública mínima nova de troca, contrariando `PRD.md:228` e `PRD.md:21` | Nenhuma superfície fora de `internal/**` localizada; reutilizar `SetPasswordPage` arrasta `internal/**` (`SetPasswordPage.tsx:12,42-50`) | D-04 decidida por humano + engineer em 2026-12-06 (`PRD.md:270`; RESEARCH §4.3 B) | Fora de `frontend/src/internal/**`; `verifyPassword` no backend; senha errada rejeitada; 0 diff em `internal/**` |
| DV-03 | Signup cria só credencial; perfil/tenant já no control plane, em vez da criação conta/perfil da Edge | D-03 invite-only; origem do convite não localizada (P-R2) | D-03 decidida por humano + engineer em 2026-12-06 (`PRD.md:269`; RESEARCH §4.2 B) | E-mail sem convite ou duplicata ⇒ 201 genérico sem PII, sem escrita e sem enumeração (adendo 2026-12-06); Q-02 decidida 2026-12-06 com RPC legada via `service_role` no backend; 0 `supabase.auth` no cliente |
| DV-04 | Política de 15 code points substitui as quatro regras atuais, com transição para contas 12..14 | R-SENHA; 8..72 bytes aceitos no form, `min(6)` na tela e `min(12)` em contrato/hasher | D-09 decidida por humano + engineer em 2026-12-06 (`PRD.md:275`; NIST SP 800-63B-4 consultado 2026-12-06) | Unidade única em form, contrato e hasher; `min(6)` removido; teste nos limites 14/15/64 e transição das contas 12..14 |
| DV-05 | Resposta 202 uniforme na solicitação de recuperação, com token entregue por porta configurável e canal decidido por HITL | Exigência de não enumeração (`forgot-password-form.tsx:73-77`; OWASP 2026-12-06); nenhum provedor no repo | D-02 decidida por humano + engineer em 2026-12-06 (`PRD.md:268`; RESEARCH §4.1 A) | 202 idêntico para e-mail existente e inexistente; token ausente do body; Q-01 decidida 2026-12-06 com adaptador fake/dev registrando link em `harness/`; envio real como dívida de ADR próprio |
| DV-06 | Renovação das famílias de refresh após recuperação, além da troca | Critério de re-verificação e revogação decidido por HITL; OWASP recomenda invalidar links/sessões pendentes (2026-12-06) | D-04 decidida por humano + engineer em 2026-12-06 (`PRD.md:270`) | Teste de reuso de refresh e logout após troca e após recuperação; parâmetros scrypt e formato do hash inalterados |

A promoção da linha do índice a `in-progress`/`unit: adr` é decisão de estado do ledger pelo orquestrador, não aprovação técnica nem alteração de produto; este registro permanece `proposed` até HITL observável.

## 11. Perguntas abertas

| ID | Pergunta | Dono | Prazo |
|---|---|---|---|
| Q-01 | **Decidida 2026-12-06**: `DeliveryPort` com adaptador **fake/dev** que registra o link em `harness/` para o smoke; envio real de e-mail como dívida explícita para ADR próprio, sem provedor/URL/DSN inventados. Fonte: brain `regras/projetos/atlas-financeiro/auth-flows-q01-q02` | humano + orquestrador (decisão lavrada 2026-12-06) | decidida — desbloqueia D-02/RF-03 |
| Q-02 | **Decidida 2026-12-06**: signup invite-only valida convite pela RPC legada `public.admin_resolve_invited_user(p_email)` (`supabase/migrations/0080:10,77`) via `service_role` **no backend**; 0 `supabase.auth` no cliente; dependência declarada no ADR. Fonte: brain `regras/projetos/atlas-financeiro/auth-flows-q01-q02` | humano + orquestrador (decisão lavrada 2026-12-06) | decidida — desbloqueia D-03/RF-02 |
| Q-03 | Como congelar baseline golden dos três fluxos? A fixture atual cobre só `/auth/check` e `/contracts/validate` | qa-engineer | antes do fechamento; D-06 BLOQUEADO |
| Q-04 | Como declarar R-G em `accounts.service.ts:217,252` sem prometer M2 antes do smoke | humano + orquestrador | antes do smoke de fechamento |
| Q-05 | Executar E2 para permitir qualquer afirmação de isolamento em produção | humano + ops | fora desta fatia; 0 afirmação até lá |
| Q-06 | Release alvo e janela operacional do smoke na tela, 375/1280 (D-07) | humano | antes do fechamento |
| Q-07 | Validar P-R3 — leitura por hash sem sessão sob RLS com função estreita e DDL aditiva aplicável | backend-engineer | antes da migration do token (spike S3 não executado) |
| Q-08 | Validar P-R4 — consumo sem emissão de sessão não quebra `SetPasswordPage` nem `RequireSession` | humano + frontend-engineer | antes de implementar o consumo (spike S3/HITL D-05) |
| Q-09 | Gerar `SPEC.md` e `TASKS.md` no diretório do ADR para `unit: adr` com `in-progress` | sdd-compiler | antes do gate ADR-01 na cópia `.opencode/plugins/lib/prd-adr-pipeline/checks.mjs` |
| Q-10 | Preencher instância do handoff ADR ou registrar o template mapeado do PRD como entrada canônica deste ciclo | product-manager | antes do PR do ADR |
| Q-11 | Revisar este rascunho e promover `status` por aprovação técnica humana observável | arquiteto decisor / humano | antes do merge |

## 12. More Information

Tabela decisão → fonte, hits do brain lidos integralmente neste batch (busca literal do pedido, variações `auth-flows decisões técnicas D-02 D-03 D-04 D-05 D-09` e `auth flows nest borda signup recovery contrato DDL`, contraponto global; nenhum hit sustenta afirmação sem leitura integral):

| Decisão | Camada/escopo/caminho |
|---|---|
| Escopo, entra/fora e invariantes do ciclo | `regras/projetos/atlas-financeiro/auth-flows-ciclo-escopo` (lido integralmente) |
| D-02/D-03/D-04/D-05/D-09 decididas por HITL em 2026-12-06 e pendências | `regras/projetos/atlas-financeiro/auth-flows-decisoes-tecnicas` (lido integralmente) |
| Q-01/Q-02 decididas em 2026-12-06: adaptador fake/dev e RPC legada de convite via `service_role` | `regras/projetos/atlas-financeiro/auth-flows-q01-q02` (lido integralmente) |
| Adendo signup 201 genérico (2026-12-06) | `regras/projetos/atlas-financeiro/auth-flows-signup-201-adendo` (lido integralmente); `supabase/functions/signup-public/core.ts:310-313` |
| Convenção de ADR anterior: B2 bloqueante, golden humano, v1 aditivo | `arquitetura/projetos/projetos/atlas-financeiro/auth-sessao-cliente-adr001` (lido integralmente) |
| Convenção de índice com `in-progress`/`unit: adr`, SPEC/TASKS fora do papel e imutabilidade | `arquitetura/projetos/atlas-financeiro/adr-index-adr-001-promocao-in-progress-2026-11-21` (lido integralmente) |
| Forma e campos do ADR | `.agents/skills/adr-authoring/assets/adr-template.md`; `.agents/skills/adr-authoring/scripts/check-adr.mjs` |
| Convenção local de 15 seções e ledger | `.spec/prd/budgets-nest/ADRs/ADR-001-budgets-nest/ADR.md`; `.spec/prd/budgets-nest/ADR-INDEX.md` |

Fontes externas oficiais, citadas via `RESEARCH.md:86-93` e reconsultadas neste batch em 2026-12-06 conforme `.agents/rules/deepsearch.md`:

- NIST SP 800-63B-4, *Authenticator and Verifier Requirements* — mínimo de 15 caracteres para senha como fator único, máximo de pelo menos 64, aceitação de ASCII imprimível, espaço e Unicode com 1 code point por caractere, proibição de regras de composição, blocklist e rate limiting. URL: https://pages.nist.gov/800-63-4/sp800-63b/authenticators/ — consulta: 2026-12-06.
- OWASP Cheat Sheet Series, *Forgot Password* — resposta e tempo uniformes, token aleatório de uso único com expiração, não usar `Host` header para montar URL, `Referrer-Policy: no-referrer`, login normal após redefinição, invalidação de links pendentes após comprometimento. URL: https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html — consulta: 2026-12-06.

Nenhuma biblioteca, API, provedor de e-mail, URL de aplicação, DSN, segredo ou assinatura de memória é recomendada neste ADR; as decisões externas vêm das fontes acima e das decisões humanas de 2026-12-06. Nenhum TTL diferente de 15 minutos é afirmado.

Inferências marcadas, não fatos: origem do teto de 72 bytes (`RESEARCH.md:212`); mecanismo do 401 em página limpa; disponibilidade da RPC legada de convite no ambiente (dependência declarada, não validada neste ADR); viabilidade da leitura por hash sem sessão sob RLS (P-R3); preservação da semântica de `SessionCheck`/`RequireSession` sem emissão de sessão (P-R4); adaptador fake/dev escolhido por Q-01; nenhum provedor de entrega real localizado no repo; custo da transição de contas 12..14. Nenhuma sustenta número de métrica sem verificação.

Limitações declaradas: handoff sem instância preenchida separada; `SPEC.md`/`TASKS.md` são do `sdd-compiler` e fora deste batch; `check-adr.mjs` verifica só forma; `runPrdChecks` é checagem estrutural, não prova de gate semântico; brain de auth prévio tratado como `arquivo:linha`/snippet no PRD, com leitura integral relatada no RESEARCH porém sem reexecução de números históricos; nenhum teste, commit, branch, PR, merge ou escrita em Jira é reivindicado.

Forma medida neste batch: `node .agents/skills/adr-authoring/scripts/check-adr.mjs` sobre este arquivo ⇒ 37/37 verificações de forma. `runPrdChecks` na cópia canônica `.opencode/plugins/lib/prd-adr-pipeline/checks.mjs` ⇒ PRD-01 PASS, ADR-02 PASS; ADR-01 não PASSA sem `SPEC.md` e `TASKS.md` no diretório do ADR, fora do escopo deste papel.

## 13. Segurança, RLS/C2 e E2

Dono exclusivamente de `Principal.sub` via `AuthGuard`, validado como UUID antes de qualquer query, no padrão de `auth.controller.ts:52-58`; `set_config('app.cliente_sub', ..., true)` por transação e RLS `FORCE` em `001_cliente_auth.sql:47-68`. Nenhum `user_id`, `sub`, `tenant_id`, token ou e-mail entra no request: `strictObject` rejeita campo extra e nomeia o campo (`index.ts:20-24`). Falha fecha em erro nomeado sem PII, com chaves `auth.*` e `role="alert"` preservadas na tela.

Token de recuperação gerado por CSPRNG, gravado só como hash SHA-256 em tabela aditiva com RLS por `sub`; uso único com transição atômica `ativo` para `usado`, revogação de pendentes no consumo e em reuso. Fragmento limpo por `replaceState` antes de qualquer navegação (`auth-hash-bootstrap.ts:10-13,23-24`); nenhum token em URL persistida, log ou erro — `SecurityLogger` mantém payload fechado (`security-logger.ts:4,39,52`). Solicitação responde 202 uniforme e sem token no body; tempo de resposta uniforme e throttle na solicitação, sem número de limiar inventado.

Troca re-verifica a senha atual por `verifyPassword` (`password-hasher.ts:67-72`); scrypt `N=2^17/r=8/p=1` com salt de 16 bytes e `maxmem` de 256 MiB permanece a única derivação. Refresh opaco com hash, rotação atômica e revogação de família intactos; famílias são revogadas após troca e após recuperação, por D-04. Access segue só em memória e o espelho do refresh em `REFRESH_STORAGE_KEY`, com `credentials: 'omit'` e 1 refresh em 401 (`session.ts:47,50,86-90,252-267`).

RLS/C2 e negação cross-user são prova local E1; E2 permanece aberto. Este ADR **não afirma isolamento em produção**, não escreve policy, grant ou config de produção e não reivindica resultado de teste ou smoke.

## 14. Rollback

Da decisão, antes do HITL: remover a linha 1 de `ADR-INDEX.md` e este diretório; nenhum código, migration, config, estado, branch, commit, PR, merge ou Jira foi tocado. Da fatia, após implementação: desativar as rotas dos três fluxos e devolver as telas às chamadas legadas sem deletar módulo, contrato, client HTTP ou migration nova — rollback aditivo, sem `DROP`, `DELETE`, backfill ou corte de dados de `cliente`. Sinais de abort em `PRD.md:34`: 401 persistente após 1 refresh, conta criada sem perfil ou sem convite, link sem artefato registrado em `harness/` pelo adaptador fake/dev, troca com senha errada aceita, scrypt/rotação/revogação alterados, token em log/erro, ou console sujo e quebra em 375/1280. Reverter não restaura sessão Supabase nem dados históricos.

## 15. Handoff

Objetivo: registrar a decisão arquitetural de migrar signup, recovery e troca de senha para a borda Nest com contrato v1 aditivo e DDL aditiva. Decisões congeladas: D-02 adaptador fake/dev que registra o link em `harness/` para o smoke, com envio real de e-mail como dívida de ADR próprio e 202 uniforme sem token no body; D-03 signup invite-only com perfil/tenant no control plane e convite validado pela RPC legada via `service_role` no backend, com adendo de 201 genérico para convite ausente/duplicata; D-04 tela pública mínima fora de `internal/**` com `verifyPassword` e revogação de famílias após troca e recuperação; D-05 token opaco com hash SHA-256, tabela aditiva, TTL de 15 minutos e revogação no consumo; D-09 15 code points, sem composição, máximo ≥64 e transição de contas 12..14. Origem: PRD §14/§16, RESEARCH com parecer técnico, decisões humanas de 2026-12-06 e Jira `AF-6`.

Paramos em ADR + índice + SPEC/TASKS; sem código, branch, commit, PR, merge, cutover ou escrita em Jira. Dívidas: envio real de e-mail para ADR próprio (Q-01 decidida 2026-12-06), dependência da RPC legada de convite (Q-02 decidida 2026-12-06), golden BLOQUEADO (Q-03), R-G (Q-04), E2 aberto (Q-05), release D-07 (Q-06), spikes S1..S5 não executados, P-R3/P-R4 abertas (P-R1/P-R2 resolvidas por Q-01/Q-02), handoff sem instância (Q-10) e SPEC/TASKS do `sdd-compiler` (Q-09). Adendo registrado em §16 e no ledger do índice (201 genérico no signup, decisão do orquestrador 2026-12-06). Divergências registradas em §10 e no ledger do índice: D-06 cobre só `/auth/check` e `/contracts/validate`, R-G em `accounts.service.ts:217,252`, `brain_read` falho no PRD contra leitura integral no RESEARCH, quatro regras de senha divergentes e redação "§16 pendente" no corpo do PRD. Próximos passos: Q-01/Q-02 respondidas em 2026-12-06; humano revisar este rascunho (Q-11); compiler entregou SPEC/TASKS; engenheiro validar P-R3/P-R4 e implementar; QA resolver golden; PM preencher handoff. Nenhuma aprovação automática.


---

## 16. Adendo — signup sem convite: 201 genérico (2026-12-06)

- **Tipo**: adendo à decisão D-03, **não** uma nova decisão e não uma substituição. `status: proposed` permanece intacto e `superseded-by` não é usado (`ADR.md:1-13`).
- **Decisão do orquestrador (2026-12-06)**: manter `POST /auth/signup` devolvendo **201 genérico** quando não há convite ou o e-mail é duplicata — sem PII, sem escrita e sem enumeração. Quando há convite válido, a credencial é criada normalmente; payload inválido continua com 400 genérico.
- **Fonte**: legado `supabase/functions/signup-public/core.ts:310-313` (convite pendente ou e-mail existente ⇒ 201, nunca 409, por anti-enumeração CWE-204) e RPC legada `public.admin_resolve_invited_user(p_email)` em `supabase/migrations/0080:10,77` (Q-02).
- **Motivo**: a redação anterior em `ADR.md:131` e nos artefatos derivados exigia 400/404 nomeado (`invite-unavailable`). O código implementou 201 genérico por anti-enumeração; o review apontou quebra de rastreabilidade da interface congelada. A decisão de manter 201 é do orquestrador, registrada no brain `regras/projetos/atlas-financeiro/auth-flows-signup-201-adendo` (review `CHANGES_REQUIRED`, must-fix 1). Nenhum código é alterado por este adendo.
- **Efeito nos artefatos**: `Interface congelada` (§8), confirmação (§7), consequências (§5), decisão (§4), `SPEC.md` RF-02 e `TASKS.md` RF-02 passam a exigir 201 genérico com 0 enumeração e 0 escrita quando não há convite ou a duplicata ocorre. Os demais requisitos e o 1:1 RF/NFR permanecem.
- **Limite**: este adendo não revisa o canal de entrega (Q-01), a dependência da RPC (Q-02), a política de senha (D-09), o golden BLOQUEADO (D-06), R-G ou E2. Qualquer mudança do comportamento 201 exige decisão humana e novo registro, não edição silenciosa.
