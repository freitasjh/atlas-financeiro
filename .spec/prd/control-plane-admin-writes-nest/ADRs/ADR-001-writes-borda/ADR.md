---
status: proposed
date: 2026-12-13
decision-makers: architect (P1) — proposta; aprovação técnica humana pendente
consulted: product-manager (PRD §16 aprovado 2026-12-13, Jira AF-10); orquestrador (D-02..D-05 decididas por HITL 2026-12-13); engineer (RESEARCH.md, parecer técnico anexo, 390 linhas); qa-engineer (D-06 golden BLOQUEADO)
informed: backend-engineer; frontend-engineer; qa-engineer; code-reviewer; security-engineer
confidence: alta (PRD §16 aprovado em 2026-12-13; D-02..D-05 decididas por HITL e registradas em PRD §14 e no brain regras/projetos/atlas-financeiro/control-plane-admin-writes-decisoes; arquitetura ratificada nas fatias 1–2 com reserva B; fontes locais com arquivo:linha); média (grants de escrita sob SET LOCAL ROLE não provados até o spike S-W1; serialização concorrente de cancel/repair até S-W2); baixa (D-06 golden BLOQUEADO; E2 aberto; nenhuma afirmação de isolamento em produção)
prd: .spec/prd/control-plane-admin-writes-nest/PRD.md
origin: RF-01..RF-06; NFR-01..NFR-05; §6; §7; §8; §13; §14 D-02..D-05; §16
approved-by: ""
approved-at: ""
superseded-by: ""
---

# ADR-001 — Escritas admin do control-plane no Nest: endpoints v1 das 4 escritas dentro da arquitetura modular Java-ready, com atomicidade e trilha provadas

> Unidade: 1 ADR = 1 branch planejada = 1 PR futura = 1 revisão humana; merge humano. Branch planejada `adr/control-plane-admin-writes-nest/01-writes-borda`; nenhuma branch real, commit, PR ou merge criado.
> Índice: linha `in-progress` e `unit: adr` por decisão de estado do ledger do orquestrador; este registro permanece `proposed`. `unit: adr` com `in-progress` exige `SPEC.md` e `TASKS.md` do `sdd-compiler` — fora do escopo deste batch; gate ADR-01 só passa com esses artefatos.
> PRD §16 aprovado por HITL humano em 2026-12-13 (`PRD.md:310-316`); D-02..D-05 decididas em 2026-12-13 (`PRD.md:261-264`; brain `regras/projetos/atlas-financeiro/control-plane-admin-writes-decisoes`). RESEARCH entregue em `.spec/prd/control-plane-admin-writes-nest/RESEARCH.md` (390 linhas; parecer técnico anexo do engineer, insumo não aprovador). Jira `AF-10` em Development Ready.
> Limitações declaradas: o handoff em `.agents/skills/product-discovery-prd/assets/adr-handoff.md` é o template canônico, sem instância preenchida separada; campos mapeados de PRD/RESEARCH/Brain. Nenhum DSN, número de paridade, provedor ou afirmação de produção é inventado.

## 1. Context and Problem Statement

As 4 escritas admin do control plane continuam no Supabase. A allowlist está em `frontend/src/internal/data/internal-client.ts:77-82` (`INTERNAL_WRITE_RPCS`: `admin_override_subscription`, `admin_register_override`, `admin_cancel_invite`, `admin_repair_tenant_onboarding`). O caminho único de escrita das telas é `writeInternalRpc` (`internal-client.ts:202-212`), que cai em `callRpc` (`:158-177`); este exige a sessão Supabase legada via `hasSupabaseSession()` (`:162`) e executa `supabase.rpc` (`:166`). Após a fatia 1 (AF-8, login do operador pelo Nest) e a fatia 2 (AF-9, 13 leituras migradas), o login novo não cria sessão Supabase; sem ela, a escrita falha nomeada com `InternalLegacySessionError` (`:110-117`).

As 4 definições SQL vigentes têm corpos posteriores que substituem os originais em um caso: `admin_override_subscription` (`0060:251-494`), `admin_register_override` (`0033:333-374`), `admin_cancel_invite` (`0078:229-282`, redefinida em `0081:44-101` — vale o corpo de 0081), `admin_repair_tenant_onboarding` (`0079:151-346`) (RESEARCH §2.1, §3). Os gates dependem do JWT Supabase: `is_super_admin()` (`0060:294-296`), `is_admin()` com `auth.uid()` (`0033:344,349-351`; `0079:161,171-173`) e `is_admin()` (`0081:51,54-56`). Consumidores observados: `admin_cancel_invite` em `internal-tenants-page.tsx:111`; `admin_override_subscription` em `internal-tenant-detail-page.tsx:362,406`; `admin_repair_tenant_onboarding` em `:390`. `admin_register_override` não tem consumidor nas páginas — só allowlist, tipos gerados e testes da fachada; a prova é de contrato e banco, não de tela (RESEARCH §3.2).

A escrita é território novo para a reserva B: o adaptador da fatia 2 provou leitura com SQL parametrizado sob `SET LOCAL ROLE` em transação (`admin-reads.repository.ts:29-35,105-107`), mas atomicidade, idempotência, concorrência e trilha de escrita são premissas abertas (PRD PRE-01/PRE-02). Três produtores legados derivam o ator de `auth.uid()` — ausente no token do control-plane: `private.billing_audit` (`0059:85-103`), o trigger `tenants_admin_audit_fn` por dimensão do espelho (`0032:48-70`, via `0058:76`) e as linhas diretas das RPCs register/cancel/repair (RESEARCH §3.5). Divergência material: a trilha do override tem 2 produtores no legado (explícita + trigger), e o PRD citava só o primeiro caminho; sob o Nest, as linhas de trigger gravariam ator nulo. Cancel e repair não têm lock no legado — chamadas concorrentes duplicam trilha/peça (RESEARCH §3.3–§3.4). A tela de cancel ignora o booleano de retorno (`internal-tenants-page.tsx:111-112`).

A arquitetura vigente é a das fatias 1–2: modular monolith por domínio, `domain/` puro -> `application/` -> `adapters/`, `public/` por módulo, port só para externo, contrato v1 como ACL, reserva B no adapter TS (`ADR-001 auth-borda` fatia 1; `ADR-001 reads-borda` fatia 2; brain `arquitetura/projetos/atlas-financeiro/control-plane-arquitetura-java-ready`). Esta fatia não redecide a fronteira — aplica-a às 4 escritas, com o frontend internal fiado (RF-06).

O parecer do engineer (`RESEARCH.md`, 390 linhas) avalia D-02..D-05 com alternativas de custo, acoplamento, testabilidade, segurança, aderência e reversibilidade; recomenda tecnicamente, não decide. D-06 (golden) permanece BLOQUEADO sem baseline. O HITL humano decidiu D-02..D-05 em 2026-12-13 (PRD §14). Grants de escrita do papel da app sobre `public.*`/`private.plan_quota_overrides` não estão provados em nenhum lugar versionado — hoje só reservados à fixture local de leitura + INSERT em `admin_audit` (`admin-reads-db.spec.ts:14-21`; RESEARCH §3.6) — e os spikes S-W1/S-W2 estão propostos, não executados (RESEARCH §9).

Forças em tensão: (a) paridade literal de efeito final, retorno, rótulos e trilha contra a definição vigente, sem congelar corpo obsoleto (`0078`); (b) atomicidade e concorrência provadas por teste, sem escrita parcial nem duplicação legado+novo; (c) remover a dependência da sessão Supabase sem forjar claims; (d) manter contrato v1 aditivo `strictObject` sem campo de dono no payload; (e) manter o domínio substituível por Java; (f) fechar as 4 escritas sem inventar consumidor de UI para o register nem superfície de fatura manual/aceite versionado sem tela; (g) D-06 BLOQUEADO e E2 aberto impedem afirmar paridade golden ou isolamento em produção. Fases distintas (fatura manual, Edge, recuperação, produção) ficam fora e viram decisões próprias.

## 2. Decision Drivers

- 4 nomes na allowlist (`internal-client.ts:77-82`) -> 4 endpoints v1 de escrita no control-plane; 4 caminhos por `supabase.rpc` -> 0, com `INTERNAL_WRITE_RPCS` e `writeInternalRpc` preservados (RF-01..RF-06; M1/M2 do PRD).
- Contrato v1 aditivo e `strictObject` sob envelope com `version: 'v1'` e `data`: miolo legado preservado, `rejected` do override como sucesso HTTP com outcome; campo de dono rejeitado com 400 nomeando o campo (NFR-01; M3).
- Efeito final e trilha por escrita conferem com os corpos vigentes (`0060`, `0033`, `0081`, `0079`) em PG real — estado, retorno e linhas de auditoria, nos caminhos feliz e de erro (M4).
- Atomicidade provada: 1 transação por escrita no adapter, 0 escrita parcial em erro; concorrência serializada onde o legado duplica (M7).
- Autorização por `Principal.sub` com papel `super_admin` e MFA verificado no guard; MFA pendente e não-`super_admin` negados com erro nomeado e 0 escrita (NFR-03; M5).
- Superfície mínima do v1 inicial: `p_competencia` (fatura manual) e `p_contract_version` (aceite) fora, por 0 envio nas telas hoje — reintrodução aditiva exige HITL próprio (PRE-05).
- Trilha com ator explícito do adapter; divergência de ator nulo nas linhas de trigger declarada, nunca silenciosa nem disfarçada com claim forjada (M4; RESEARCH §3.5).
- Domínio puro sem Nest, Drizzle ou SQL; `public/` como única superfície; teste de fronteira verde (NFR-02; M10).
- 0 afirmação de isolamento em produção: E2 é staging local; D-06 BLOQUEADO até baseline (NFR-05; PRE-08/PRE-10).

## 3. Considered Options

- **A — escolhida (D-02..D-05):** 1 `POST /admin/writes/*` por escrita sob envelope `version: 'v1'` + `data` com miolo legado e `p_competencia`/`p_contract_version` fora do v1 inicial; reserva B transacional (1 transação por escrita no adapter, `FOR UPDATE` no override, advisory locks em cancel/repair, GUCs legadas replicadas, trilha com `p_actor` = `Principal.sub`); paridade literal de parâmetros/rótulos com mapa nomeado sem PII; `AuthGuard` + `RolesGuard('super_admin')` por rota, sem `AllowMfaPending`, tenant como alvo cross-tenant.
- **B — incluir `p_competencia` e `p_contract_version` já no v1:** descartada — cria superfície nova sem consumidor (fatura manual via API é capacidade financeira nova de fato; aceite versionado sem tela), exige provar o ramo mais arriscado do override (duplicidade, vencimento, TOCTOU de `0060:407-470`) só por contrato/banco, e retirar campo adotado depois quebra quem chamou (RESEARCH §4.1 B).
- **C — despachante único espelhando a RPC (`POST /admin/writes` com nome e args):** descartada — carrega o acoplamento RPC para dentro do v1, enfraquece o `strictObject` por endpoint (campo extra só após o dispatch) e mistura as 4 escritas, inclusive a sem tenant (cancel), num contrato só (RESEARCH §4.1 C).
- **D — funções SQL copiadas para `control_plane` com `p_actor`:** descartada — era o caminho original da fatia 2, refutado pelo spike S1 para leitura porque a conexão do control-plane não enxergava `public`/`auth` (`013:1-12`); para escrita, as cópias precisariam ler/escrever `public.*`/`private.*` e setar as mesmas GUCs, sem eliminar dependência do legado — só adiciona um 2º corpo para manter em paridade com o 1º, que continua vivo para Edge/recuperação (RESEARCH §4.2 B; P-R1 refutada na fatia 2).
- **E — chamar a função `public` legada direto do Nest, forjando claims Supabase:** descartada — forjar `sub`/`aal` por `set_config` dentro do próprio processo apaga a fronteira que o guard criou, torna o ator da trilha auto-declarado e, para escrita, destrói a prova de quem escreveu; custo baixo para subir, inaceitável para sustentar (RESEARCH §4.2 C).
- **F — redesenho semântico de erros (tudo 400/409 por classe, sem rótulos legados):** descartada — quebra os estados atuais de tela (`actions.rejected`/`actions.failed` são os únicos textos hoje) e perde a rastreabilidade rótulo-legado ↔ rótulo-v1 que a prova de paridade usa (RESEARCH §4.3 B).
- **G — autorização rechecada dentro de cada caso de uso:** descartada — repete papel+MFA em 4 casos de uso (ou abstração nova); 1 esquecimento = escrita indevida, pior que leitura indevida; a matriz de negação precisa ser provada 4 vezes em vez de uma no guard (RESEARCH §4.4 B).
- **H — manter o gate dentro do SQL (cópia ou legada) com `auth.uid()`:** descartada — inviável sem forjar claims (alternativa E) e contrária à reserva B ratificada; falha fechado para o token do control-plane ou abre para claim auto-declarada (RESEARCH §4.4 C).

A única combinação que entrega paridade revisável, atomicidade provada, ator explícito não forjável e contrato v1 por endpoint sem reintroduzir sessão Supabase é A.

## 4. Decision Outcome

Adotamos A porque ela fecha as 4 escritas no contrato v1 aditivo preservando a forma e a trilha que as telas e o legado produzem, com autorização decidida uma vez no guard e atomicidade provada em PG real — sem forjar claims, sem segundo corpo SQL para manter e sem superfície de fatura manual/aceite sem consumidor.

| # | Decisão congelada | Fonte | Alternativa rejeitada e motivo |
|---|---|---|---|
| 1 | D-02: 1 endpoint `POST /admin/writes/*` por escrita, cada um com request/response `strictObject` sob envelope com `version: 'v1'` e `data`; miolo preserva a forma legada (objeto do override, `data` mínimo tipado do register cujo retorno legado é `void`, booleano do cancel, estado pós-reparo do repair); `rejected` do override é sucesso HTTP com outcome de negócio, nunca erro HTTP; `p_competencia` e `p_contract_version` fora do v1 inicial; o client traduz os 4 nomes legados para as 4 rotas, mantendo `writeInternalRpc`/`INTERNAL_WRITE_RPCS` estáveis | D-02 decidida 2026-12-13 (PRD §14; RESEARCH §4.1 A); RF-01..RF-06; NFR-01 | B (incluir os dois parâmetros): superfície sem consumidor e prova do ramo de fatura manual sem tela. C (despachante único): acoplamento RPC dentro do v1 e `strictObject` enfraquecido |
| 2 | D-03: reserva B transacional — cada escrita inteira em 1 transação no adapter sob `SET LOCAL ROLE`, com SQL parametrizado; override com `SELECT ... FOR UPDATE` na assinatura (mesmo lock do legado, `0060:306-309`), matriz/unidades replicadas e GUC `app.tenant_reason` = motivo `btrim`; register com INSERT audit + INSERT token na mesma transação; cancel e repair com advisory lock transacional por alvo/tenant cobrindo derivação/diagnóstico, pré-validações, INSERTs e trilha; GUCs `app.tenant_write='on'`/`app.tenant_reason='onboarding'` replicadas no repair (`0079:273-274`); erro em qualquer passo = rollback total, 0 escrita parcial | D-03 decidida 2026-12-13 (PRD §14; RESEARCH §4.2 A); M4/M7; PRE-02 | D (funções copiadas): 2º corpo para manter em paridade contínua, refutado por P-R1 na fatia 2. E (legada com claims forjadas): ator auto-declarado, trilha sem valor probatório |
| 3 | D-03 (trilha e idempotência): trilha explícita de cada escrita gravada pelo adapter com `p_actor` = `Principal.sub` (equivalente a `billing_audit`, `quota_override`, `tenant_onboard_invite_cancelled` e `tenant_onboard_repaired:<peca>`); register continua não-idempotente — retry emite novo par audit+token, por paridade declarada; linhas do trigger espelho (`tenants_admin_audit_fn`) com ator nulo no caminho novo aceitas e declaradas — preservam action/from/to/reason e divergem só no ator; sem claims forjadas e sem tocar migration legada | D-03 decidida 2026-12-13 (PRD §14; RESEARCH §4.2 A, §3.5); M4; PRE-01 | Suprimir as linhas de trigger: impossível sem tocar migrations legadas (fora do escopo) nem apagar (append-only). Dedupe/idempotência nova no register: comportamento novo sem consumidor que o justifique |
| 4 | D-04: paridade literal de parâmetros e rótulos contra o corpo vigente de cada escrita (cancel = `0081`, nunca `0078`), com mapa rótulo->HTTP nomeado e sem PII (RESEARCH §4.3): 401 `operator-unauthenticated`; 403 `operator-mfa-required`/`operator-not-admin`; 400 nomeando campo extra/de dono; `tenant-reason-invalid`, `override-resource-invalid`, `override-reason-too-short`, `tenant-plan-invalid`, `tenant-status-invalid`, `acceptance-version-invalid` em 400; `tenant-not-found`/`subscription-not-found` em 404 sem ecoar id; `invite-not-pending`, `tenant-onboarding-membership-role-manual`, `subscription-canceled-readonly`, `tenant-onboarding-subscription-state-manual` em 409; `tenant-onboarding-acceptance-manual` em 400; erro cru de constraint nunca vaza (vira 500 nomeado do módulo) | D-04 decidida 2026-12-13 (PRD §14; RESEARCH §4.3 A); RF-01..RF-05; M6 | F (redesenho por classe): quebra estados de tela e perde rastreabilidade de paridade |
| 5 | D-05: por rota, `AuthGuard` + `RolesGuard('super_admin')`, sem `@AllowMfaPending`; o caso de uso recebe `Principal.sub` já autorizado e o adapter usa esse valor como `p_actor`, nunca dado do payload; tenant é alvo cross-tenant da escrita, nunca dono do ator nem checagem de membership do operador | D-05 decidida 2026-12-13 (PRD §14; RESEARCH §4.4 A); NFR-03; M5 | G (auth no caso de uso): repetição por 4 casos e risco de esquecimento. H (gate no SQL): inviável sem forjar claims |
| 6 | Fecha D-04: **`first-access-password-change-required` some com o gate nesta fatia, sem equivalente novo** — não há coluna correspondente em `control_plane.operators` (precedente fatia 2) e nenhum conceito novo é inventado aqui; `invite-not-pending` (409, alvo vinculado) e `false` (200, sem pendência) são casos distintos nomeados separados, e o booleano do cancel continua invisível para a tela por paridade literal — feedback distinto seria decisão de produto nova, não correção técnica silenciosa | RESEARCH §4.3/§4.4 (destino HITL); `0037:89-91`; `0081:69,75-99`; `internal-tenants-page.tsx:111-112`; fecha a pendência nomeada em RESEARCH §11 | Manter `first-access-*`: exigiria coluna/conceito novo fora do escopo aprovado. Separar feedback do cancel por iniciativa técnica: muda observável de tela sem decisão de produto |
| 7 | **Incluir o endpoint v1 de `admin_register_override`** apesar de 0 consumidor em página: fecha a completeza 4/4 da allowlist (PRD §2/M1, RF-03) com prova de contrato e banco (1 auditoria + 1 token na mesma transação); nenhuma tela nova é criada para justificar o endpoint, e nenhum smoke de tela desta fatia o cobre — declarado no handoff de QA | PRD RF-03; RESEARCH §3.2/§5 cenário 3; objetivo §2 do PRD | Excluir o register do v1: objetivo 4/4 falso e migração avulsa futura para a última escrita da allowlist |

As sete linhas são facetas de uma única decisão de borda desta fatia — endpoints v1 das 4 escritas dentro da arquitetura ratificada nas fatias 1–2, com reserva B transacional — aplicadas num único cutover; não são fases distintas. Fatura manual (`p_competencia`) e aceite versionado (`p_contract_version`) são extensões aditivas futuras possíveis, cada uma com HITL próprio. Mudança em contrato, modelo transacional, lock, trilha, gate ou erros nomeados exige novo ADR com `superseded-by`, não edição deste registro.

## 5. Consequences

- Good, because as 4 escritas saem da sessão Supabase legada e passam pelo token do operador, com 0 `supabase.rpc` nos caminhos migrados e `writeInternalRpc`/`INTERNAL_WRITE_RPCS` preservados para as páginas.
- Good, because cada escrita é atômica por construção (1 transação no adapter): erro em qualquer passo apaga tudo, sem escrita parcial — propriedade provada por contagem de linhas antes/depois, não afirmada.
- Good, because cancel/repair concorrentes deixam de duplicar efeito: com advisory lock, o 2º concorrente lê o efeito do 1º e devolve `false`/estado atual com 0 escrita — mais forte que o legado, e exatamente a propriedade M7 do PRD.
- Good, because o ator das trilhas explícitas passa a ser `Principal.sub` do operador — nunca auto-declarado por claim forjada nem ausente por `auth.uid()` fora do PostgREST nas linhas que o adapter grava.
- Good, because autorização é decidida uma vez no guard (`super_admin` + MFA da sessão), com matriz 2 donos testável: `super_admin`+MFA -> 200; sem papel ou MFA pendente -> 403 nomeado com 0 escrita.
- Good, because o contrato v1 por endpoint isola mudanças e mantém superfície mínima: excluir `p_competencia`/`p_contract_version` adia fatura manual e aceite versionado sem consumidor, sem renomear nada quando entrarem.
- Bad, because a matriz de transição do override, a semântica de plano/preço e o diagnóstico do repair precisam ser reescritos em SQL parametrizado no adapter — custo médio-alto e risco de deriva silenciosa contra os corpos PL/pgSQL, mitigado só pela matriz de prova em PG real (RESEARCH §5).
- Bad, because D-03/A depende de grants de escrita do papel da app sobre `public.*`/`private.plan_quota_overrides` que não estão provados em lugar nenhum versionado: sob `SET LOCAL ROLE`, triggers, guarda `tenants_write_guard` (`0028:63-95`) e RLS decidem — se o comportamento divergir, o custo real sobe e nada aqui pode ser afirmado antes do spike S-W1.
- Bad, because as linhas de trilha geradas pelo trigger espelho terão ator nulo no caminho novo, enquanto no legado tinham o uid do operador: a trilha passa a ter duas classes de ator (explícita correta, trigger nula), e qualquer auditoria futura precisa conhecer essa divergência declarada para não lê-la como perda de trilha.
- Bad, because serializar cancel/repair é mudança de observável vs legado: clientes concorrentes que hoje recebem 2 efeitos (ou erro cru de constraint) passam a receber 1 efeito + resultado sequencial — comportamento novo correto, mas divergência registrável de paridade pura.
- Bad, because o register continua não-idempotente por paridade: retry de rede emite 2º par audit+token liberável — herdamos o comportamento vigente com ciência, e dedupe futuro será contrato novo, não correção silenciosa.
- Bad, because `unit: adr` com `in-progress` exige `SPEC.md` e `TASKS.md` do `sdd-compiler`; até lá o gate ADR-01 não pode ser promovido a PASS.
- Bad, because D-06 golden está BLOQUEADO e E2 aberto: nenhuma paridade com baseline e nenhuma afirmação de isolamento em produção é sustentável nesta fatia.
- Bad, because `admin_register_override` entra sem tela: o smoke de páginas não o exercita, e sem a matriz de contrato/banco dedicada ele vira endpoint morto com custo de manutenção.

## 6. Pros and Cons of the Options

### 1 endpoint POST por escrita sob envelope v1 (A em D-02, escolhida)

- Good, because cada tela consome só o seu schema `strictObject`; campo de dono é rejeitado por construção nomeando o campo, e `p_competencia` fora fecha a fatura manual sem tela.
- Bad, because são 4 pares request/response e 4 rotas finas para manter, com mapeamento nome-antigo -> rota no client.

### Incluir p_competencia/p_contract_version já no v1 (B, descartada)

- Good, because espelha a assinatura SQL completa das duas RPCs.
- Bad, because cria superfície financeira/aceite sem nenhum consumidor provando o ramo de fatura manual (duplicidade e TOCTOU) só por contrato/banco, e retirar campo usado depois quebra quem chamou.

### Despachante único espelhando a RPC (C, descartada)

- Good, because o número de rotas é menor e espelha a allowlist atual de uma vez.
- Bad, because acopla as 4 formas num contrato só, enfraquece o `strictObject` por endpoint e torna a reversão um refactor de contrato inteiro.

### Reserva B transacional no adapter (A em D-03, escolhida)

- Good, because atomicidade, locks e trilha explícita moram num lugar só (o adapter), o domínio continua puro e a troca futura de adapter é localizada.
- Bad, because depende de grants/comportamento sob `SET LOCAL ROLE` não provados (S-W1) e exige reescrever matriz/diagnóstico com risco de deriva.

### Funções SQL copiadas para control_plane (D, descartada)

- Good, because a paridade seria SQL contra SQL, revisável como diff-contra-a-origem.
- Bad, because P-R1 foi refutada na fatia 2 (conexão não enxerga `public`/`auth`), as cópias seguiriam dependendo do catálogo legado e ainda manteriam um 2º corpo vivo em paridade contínua com o 1º.

### Chamar a legada com claims forjadas (E, descartada)

- Good, because é o caminho mais barato para subir.
- Bad, because forja identidade dentro do processo, mantém acoplamento máximo ao legado e entrega trilha de escrita auto-declarada — a prova de quem escreveu deixa de existir.

### Paridade literal com mapa nomeado (A em D-04, escolhida)

- Good, because a matriz RESEARCH §3 já é a especificação testável, 1 fixture por rótulo prova o mapa, e rótulo novo é aditivo.
- Bad, because quem comparar assinaturas verá classes HTTP novas sobre os mesmos rótulos — divergência visível que exige registro, não silêncio.

### Guards por rota sem AllowMfaPending (A em D-05, escolhida)

- Good, because compõe peças das fatias 1–2, falha fechado no guard antes de qualquer SQL de escrita e a matriz de negação se prova uma vez, não 4.
- Bad, because o corpo do 403 da fatia 1 é cru: o módulo novo precisa de filtro de erro nomeado próprio.

### Autorização dentro do caso de uso (G, descartada)

- Good, because o teste unitário por caso de uso é fino.
- Bad, because regra de borda entra no domínio/application e um esquecimento em 1 dos 4 casos vira escrita indevida.

## 7. Confirmation

Nenhum comando de teste, smoke, gate de código, spike ou consulta a banco é reivindicado como executado neste ADR. São critérios executáveis para a fatia:

- Forma: `node .agents/skills/adr-authoring/scripts/check-adr.mjs .spec/prd/control-plane-admin-writes-nest/ADRs/ADR-001-writes-borda/ADR.md` ⇒ 37/37 de presença e forma; não prova semântica.
- Ledger: `runPrdChecks` canônico (`.opencode/plugins/lib/prd-adr-pipeline/checks.mjs`) ⇒ PRD-01 PASS e ADR-02 PASS; ADR-01 só PASSA com `SPEC.md` e `TASKS.md` no diretório do ADR, artefatos do `sdd-compiler` fora deste batch.
- Contrato: os 4 schemas novos em `libs/shared-contracts` são `strictObject` sob envelope `version: 'v1'` + `data` (grep de aceite no arquivo); payload com `user_id`, `sub` ou `tenant_id` recebe 400 nomeando o campo; request sem `p_competencia`/`p_contract_version`; `rejected` do override chega como `data` com outcome, HTTP de sucesso, nunca erro.
- Atomicidade: por escrita, teste com erro forçado no meio da transação (ex.: falha no 2º INSERT de register/repair) ⇒ contagens de todas as tabelas-alvo idênticas ao estado inicial (RESEARCH §5 cenário 7).
- Paridade por escrita (PG real, fixture descartável, 2 sessões): override `applied`/`rejected` com estado final + espelho + trilha conferindo com `0060`; register com exatamente 1 auditoria + 1 token no caminho feliz e 0 linhas nos erros; cancel com guarda de `0081` (vinculado = 409 com 0 escrita, sem pendência = `false` com 0 escrita); repair com ordem fixa de peças, pré-validações com 0 escrita e 2ª chamada sem efeito (RESEARCH §5 cenários 1/3/4/5).
- Concorrência (PG real, 2 sessões): override concorrente serializa no `FOR UPDATE` com exatamente um efeito integral; cancel concorrente produz 1 linha + 1 `false`; repair concorrente produz peças uma única vez, sem vazar erro cru de constraint (RESEARCH §5 cenários 2/4/5).
- Trilha: após cada escrita, linhas explícitas novas com ator = `Principal.sub` do operador de teste e reasons literais preservados (`tenant_onboard_invite_cancelled`, `tenant_onboard_repaired:<peca>`); linhas de trigger do espelho presentes com ator nulo declarado — contagem por classe confere, nenhuma linha explícita ausente.
- Autorização (2 donos): operador A `super_admin` + MFA -> 200 nas 4 rotas; operador B sem papel -> 403 `operator-not-admin`; MFA pendente -> 403 `operator-mfa-required`; sem Bearer -> 401 `operator-unauthenticated`; negações com 0 escrita conferida por contagem no banco (RESEARCH §5 cenário 6).
- Spikes executados e registrados antes de fechar custo: S-W1 (grants mínimos de escrita sob `SET LOCAL ROLE`, papel efetivo, GUCs, espelho + todas as linhas de auditoria de 1 override e 1 repair em fixture descartável), S-W2 (advisory lock serializando cancel/repair concorrentes), S-W3 (atomicidade audit↔token do register com falha forçada).
- Fronteira: `grep` no `domain/` do módulo novo sem `@nestjs`, Drizzle, `pg` ou SQL = 0; módulo importa de outro só `public/`; teste de fronteira verde.
- Frontend e tela: `grep -rn supabase frontend/src/internal/` revisado mostra 0 `supabase.rpc` nas 4 escritas, com `INTERNAL_WRITE_RPCS`/`writeInternalRpc` preservados; smoke override/cancel/repair em browser real com efeito visível, 0 401 em página limpa, console limpo, 375/1280; register provado só pela matriz de contrato/banco.
- Segurança e escopo: mensagens de erro e logs sem documento, e-mail, token, `sub`, motivo livre ou id PSP; `git diff` sem Edge Functions, recuperação, `lib/supabase`, migrations legadas ou config de produção; 0 afirmação de isolamento em produção.

## 8. Implicações para desenvolvimento

- depende-de: ADR-001 reads-borda da fatia 2 (`.spec/prd/control-plane-admin-reads-nest/ADRs/ADR-001-reads-borda/ADR.md`) — reserva B adapter TS, `AuthGuard`/`RolesGuard`/`Principal` em `backend/apps/control-plane/src/auth/`, envelope v1, `control_plane_app_role` sob `SET LOCAL ROLE` (`database/control-plane-app-role.ts:10-31`) e molde modular `admin-reads`; PRD `.spec/prd/control-plane-admin-writes-nest/PRD.md` §16 aprovado em 2026-12-13 (`PRD.md:310-316`); D-02..D-05 decididas em 2026-12-13 (`PRD.md:261-264`); RESEARCH (390 linhas) com inventário §3, matriz §4.3 e estratégia de prova §5; corpos vigentes em migrations `0060`, `0033`, `0081` (nunca `0078` para o cancel) e `0079`; spikes S-W1/S-W2 antes de fechar custo/grants; fixture de staging local com 2 donos para a matriz (D-06 segue BLOQUEADO como golden formal).
- Interface congelada: as 4 escritas são `POST /admin/writes/*` no control-plane sob envelope com `version: 'v1'` e `data`, cada uma com schema `strictObject` próprio aditivo e miolo na forma legada; `p_competencia` e `p_contract_version` fora do v1 inicial; `rejected` do override é sucesso HTTP com outcome; `false` do cancel é 200 com 0 escrita, distinto de `invite-not-pending` em 409; autorização só por `AuthGuard` + `RolesGuard('super_admin')` sem `AllowMfaPending`, dono exclusivamente `Principal.sub`, nenhum campo de dono no payload, tenant como alvo cross-tenant; erros nomeados conforme §4 linha 4, com `first-access-password-change-required` sem equivalente nesta fatia; escrita só via reserva B transacional no adapter (1 transação por escrita, `FOR UPDATE` no override, advisory locks em cancel/repair, GUCs legadas replicadas, trilha explícita com `p_actor`), register não-idempotente por paridade e linhas de trigger espelho com ator nulo declaradas; `domain/` puro sem Nest/Drizzle/SQL e `public/` como única superfície. Qualquer mudança de contrato, modelo transacional, lock, trilha, gate ou erro nomeado exige novo ADR com `superseded-by`.
- Dev respeitar: portar sempre do corpo vigente de cada escrita (cancel = `0081`), replicando matriz, whitelist, mínimos de motivo, pré-validações antes de qualquer INSERT e reasons literais de contrato cruzado; deixar o espelho atualizar `tenants` (nunca escrita direta do adapter em `tenants`) e setar as mesmas GUCs do legado na mesma transação; semear `p_actor` somente de `Principal.sub` no adapter, nunca de payload nem de claim forjada; grants mínimos por tabela sob `SET LOCAL ROLE` definidos pela SPEC a partir do S-W1, nunca largos; preservar `INTERNAL_WRITE_RPCS`, `writeInternalRpc` e os estados de tela, mapeando nomes no client HTTP; incluir o register com a matriz de contrato/banco dedicada; não afirmar paridade golden nem isolamento em produção; nunca logar documento, e-mail, token, `sub`, motivo livre ou id PSP.
- Fora desta decisão: fatura manual via `p_competencia` e aceite versionado via `p_contract_version` no repair; Edge Functions `verify-operator`, `mfa-recovery-codes`, `admin-invite-user`; recuperação de MFA/senha; remoção de `supabase/`, `lib/supabase` ou `@supabase/supabase-js` antes de 0 referências; criação de convite e qualquer RPC fora das 4 nomeadas; tenant/quota/billing/PSP como domínio, webhooks e provisionamento; edição das migrations legadas (`0033`, `0060`, `0078`, `0079`, `0081` e demais); redesenho das páginas internal; `SPEC.md`, `TASKS.md`, código, branch real, commit, PR, merge, config/grant de produção e escrita em Jira; D-06 golden formal, D-07 release e E2.

## 9. Rastreabilidade

- PRD: `.spec/prd/control-plane-admin-writes-nest/PRD.md` — `prd-id: control-plane-admin-writes-nest`, §16 aprovado em 2026-12-13 (`PRD.md:310-316`); RESEARCH entregue em `.spec/prd/control-plane-admin-writes-nest/RESEARCH.md` (390 linhas).
- PRD §16: aprovado por HITL humano em 2026-12-13; autoriza RESEARCH e ADR-INDEX + ADR-001, não código, merge ou cutover sem os próximos HITL (`PRD.md:312`). D-02..D-05 marcadas como decididas em `PRD.md:261-264` e registradas no brain `regras/projetos/atlas-financeiro/control-plane-admin-writes-decisoes`; D-06/D-07 seguem com dono.
- Handoff: `.agents/skills/product-discovery-prd/assets/adr-handoff.md` é o template canônico; campos mapeados de `PRD.md` §6/§7/§8/§13/§14/§16 e de `RESEARCH.md` §0/§2/§3/§4/§5/§7/§8/§9/§11/§12. Não há instância preenchida separada neste ciclo — limitação declarada, não substituída por palpite.
- Requisito ou seção de origem: RF-01..RF-06 e NFR-01..NFR-05 (`PRD.md:110-122`); PRE-01..PRE-10 (`PRD.md:91-102`); §7 (`PRD.md:128-140`); §13 (`PRD.md:243-252`); §14 D-02..D-05 (`PRD.md:261-264`); §16 (`PRD.md:310-316`); RESEARCH §4.1..§4.4 (pareceres), §3 (inventário e produtores de trilha), §5 (estratégia de prova), §9 (S-W1..S-W3).
- Parecer técnico: `RESEARCH.md` §0 (síntese, viabilidade condicionada a grants/trilha/locks), §3 (inventário das 4 escritas), §4 (alternativas por decisão), §6 (D-06 BLOQUEADO), §7 (riscos R-W1..R-W10), §8 (PRE/P-W), §9 (spikes propostos não executados), §12 (handoff). Parecer é insumo, não aprovação.
- Jira: `AF-10` (História; Development Ready conforme registro do ciclo); nenhuma escrita em Jira neste batch.
- Brain: `regras/projetos/atlas-financeiro/control-plane-admin-writes-decisoes` (D-02..D-05 por HITL; D-06 BLOQUEADO; grants pendentes de ops/spike S-W1), lidos integralmente nesta sessão; `regras/projetos/atlas-financeiro/control-plane-admin-writes-ciclo` (escopo fatia 3, reserva B herdada) e `arquitetura/projetos/atlas-financeiro/control-plane-arquitetura-java-ready` (fronteira herdada) via busca literal + leitura integral.
- Branch planejada: `adr/control-plane-admin-writes-nest/01-writes-borda`; índice com `merge: —`.

## 10. Desvio do PRD

| ID | O que desvia do PRD | Motivo | Aprovação | Guarda |
|---|---|---|---|---|
| DV-01 | Fonte das 4 escritas passa de Supabase (`supabase.rpc`) para endpoints v1 no Nest | Decisão humana D-01 de 2026-12-13; sessão legada não criada pelo login novo (`internal-client.ts:158-177`) | D-01 decidida por humano e §16 aprovado em 2026-12-13 (`PRD.md:260,312`) | Contrato v1 validado, matriz §5 do RESEARCH e smoke de §12 do PRD |
| DV-02 | Autorização das escritas passa dos gates SQL do Supabase (`auth.uid()`, aal2, first-access) para guard do control-plane por `Principal.sub` | O token do control-plane não carrega claims Supabase; manter o gate exigiria forjar identidade (alternativas E/H descartadas) | D-05 decidida por humano + engineer em 2026-12-13 (`PRD.md:264`) | Matriz 2 donos: 200 só para `super_admin`+MFA; 403 nomeado e 0 escrita nos demais casos |
| DV-03 | Escrita vive em adapter TS transacional (reserva B) em vez de funções SQL copiadas para `control_plane` | Reserva herdada e provada na fatia 2; P-R1 refutada pelo spike S1; cópias manteriam 2º corpo em paridade contínua | D-03 decidida por humano + engineer em 2026-12-13 (`PRD.md:262`) | Transação única + locks provados por teste em PG real com 2 sessões (RESEARCH §5) |
| DV-04 | Trilha explícita passa a usar `Principal.sub` como ator em vez de `auth.uid()`, e as linhas do trigger espelho passam a ator nulo no caminho novo | Sem JWT Supabase no caminho novo, o ator legado explícito seria nulo; para as linhas de trigger não há produtor substituto sem tocar migration legada | D-03 decidida por humano + engineer em 2026-12-13 (`PRD.md:262`); ator nulo aceito e declarado | Fixture confere trilhas explícitas com ator de teste e presença/contagem das linhas de trigger com ator nulo |
| DV-05 | Cancel/repair concorrentes deixam de poder duplicar efeito (hoje duplicam no legado, sem lock) | Serialização é a propriedade M7 do PRD; paridade literal herdaria corrida conhecida | D-03 decidida por humano + engineer em 2026-12-13 (`PRD.md:262`), mudança de observável declarada | Teste com 2 sessões concorrentes: efeito único, 2º resultado sequencial sem escrita (§7) |
| DV-06 | `p_competencia` e `p_contract_version` fora do v1 inicial; `first-access-password-change-required` some sem equivalente; `rejected` continua sucesso HTTP com outcome | 0 envio dos dois parâmetros nas telas hoje; sem coluna de primeiro acesso no control-plane; telas dependem do outcome (não do erro) | D-02/D-04 decididas em 2026-12-13 (`PRD.md:261,263`); destinos fechados neste ADR (§4 linha 6) | Schema v1 sem os dois campos; testes nomeados por rótulo; inclusão futura é aditiva com HITL próprio |

A redação do §16 lista D-02..D-05 como abertas enquanto §14 e o brain as registram decididas em 2026-12-13; a divergência é registrada aqui e no ledger do índice, sem edição do PRD (vale §14 + brain + §16 como autorização de abertura).

## 11. Perguntas abertas

| ID | Pergunta | Dono | Prazo |
|---|---|---|---|
| Q-01 | Spike S-W1: quais grants mínimos de escrita do papel da app sobre `public.*`/`private.plan_quota_overrides` sob `SET LOCAL ROLE`, qual o papel efetivo dentro da transação, as GUCs bastam à guarda `tenants_write_guard`, e o espelho + trigger produzem exatamente as linhas do legado exceto o ator (P-W1/P-W2/P-W4)? Critério: fixture descartável em staging local com 1 override + 1 repair via SQL direto sob o papel | engineer | antes de fechar custo/grants na SPEC |
| Q-02 | Spike S-W2: o advisory lock transacional por tenant/alvo serializa cancel/repair concorrentes sem deadlock com o `FOR UPDATE` do override, e qual a ordem de término observável (P-W3)? Spike S-W3: atomicidade audit↔token do register sob falha forçada no 2º INSERT | engineer | dentro da fatia, antes do aceite de concorrência |
| Q-03 | Grants de escrita em staging: quem concede, em qual catálogo/listener a conexão do control-plane enxerga `public`/`private` para as escritas, e isso fecha em E2 sem afirmação de produção? | humano + ops | antes da implementação dos adapters de escrita |
| Q-04 | A divergência de ator nulo nas linhas de trigger espelho é aceita também pelo revisor de segurança/auditoria desta fatia, ou a fatia de fatura manual/aceite deve tratá-la antes? | security-engineer + humano | antes do merge |
| Q-05 | Fixture de paridade/golden e roteiro de smoke override/cancel/repair (D-06 BLOQUEADO, incl. matriz 2 donos e prova do register sem tela)? Quem produz a fixture e quando? | qa-engineer + humano | antes do fechamento da fatia |
| Q-06 | Release alvo e janela operacional do smoke na tela, 375/1280 (D-07)? | humano | antes do fechamento |
| Q-07 | Executar E2 para permitir qualquer afirmação de isolamento em produção? | humano + ops | fora desta fatia; 0 afirmação até lá |
| Q-08 | Gerar `SPEC.md` e `TASKS.md` no diretório do ADR para `unit: adr` com `in-progress`, e reconciliar a redação do §16 com §14/brain? | sdd-compiler; redação: product-manager | antes do gate ADR-01 e do merge |
| Q-09 | Revisar este rascunho e promover `status` por aprovação técnica humana observável? | arquiteto decisor / humano | antes do merge |

## 12. More Information

Tabela decisão -> fonte (busca literal do pedido no brain + leitura integral dos hits que sustentam a decisão; snippet não é fonte):

| Decisão | Camada/escopo/caminho |
|---|---|
| D-02..D-05 decididas por HITL em 2026-12-13; D-06 BLOQUEADO; grants pendentes de ops/spike S-W1; origem RESEARCH 390 linhas | `regras/projetos/atlas-financeiro/control-plane-admin-writes-decisoes` |
| Escopo fatia 3, reserva B herdada, aceite com idempotência/concorrência/trilha provadas | `regras/projetos/atlas-financeiro/control-plane-admin-writes-ciclo` |
| Fronteira modular herdada (domain puro, public, port só externo, v1 como ACL) | Fatias 1–2: `ADR-001 auth-borda` e `ADR-001 reads-borda`; brain `arquitetura/projetos/atlas-financeiro/control-plane-arquitetura-java-ready` |
| Forma e campos do ADR | `.agents/skills/adr-authoring/assets/adr-template.md`; `.agents/skills/adr-authoring/scripts/check-adr.mjs` |
| Convenção local de 15 seções e ledger | `.spec/prd/control-plane-admin-reads-nest/ADR-INDEX.md`; `.spec/prd/control-plane-admin-reads-nest/ADRs/ADR-001-reads-borda/ADR.md` |

Divergências do RESEARCH registradas (não silenciosas): trilha do override tem 2 produtores no legado (billing_audit explícito + trigger espelho `0032` — o PRD citava só o primeiro) e as linhas de trigger terão ator nulo no caminho novo; cancel/repair concorrentes duplicam no legado por falta de lock; a tela ignora o booleano do cancel (feedback de sucesso também para `false` — paridade literal preserva); tipo de tela do override é parcial vs jsonb real (o v1 declara o objeto completo); cabeçalho do PRD desatualizado vs §16 aprovado (vale o §16); `admin_register_override` sem consumidor em página; D-06 golden BLOQUEADO; E2 aberto.

Fontes externas: nenhuma recomendação nova de biblioteca, API ou padrão é feita neste ADR — o stack (Nest, Zod, `pg`) já está instalado no destino e a direção Java (Spring Modulith 2.2.0 como destino) foi ratificada nas fatias 1–2 com fonte oficial consultada naqueles ciclos (registrada no RESEARCH §13, consulta 2026-12-13: https://docs.nestjs.com/modules e https://spring.io/projects/spring-modulith). Afirmações sem fonte local estão rotuladas premissa: grants de escrita e comportamento sob `SET LOCAL ROLE` (P-W1/P-W2), serialização por advisory lock (P-W3) — alvos dos spikes S-W1/S-W2, nenhum resultado afirmado.

Limitações declaradas: handoff sem instância preenchida separada; `check-adr.mjs` verifica só forma; `runPrdChecks` é checagem estrutural, não prova de gate semântico; spikes S-W1..S-W3 propostos e não executados; nenhum teste, smoke, spike, branch, commit, PR, merge ou escrita em Jira é reivindicado.

## 13. Segurança, dados e DDL

Dono exclusivamente de `Principal.sub` via `AuthGuard`; nenhum `user_id`, `sub` ou `tenant_id` entra no request como dono. `strictObject` rejeita campo extra nomeando-o. Autorização só no guard (`super_admin` + MFA da sessão), sem `AllowMfaPending` nas 4 rotas; o ator passado ao adapter (`p_actor`) é o `Principal.sub` já autorizado, nunca dado do payload — forjar claims Supabase por `set_config` está expressamente fora (alternativa E descartada). Falha fecha em erro nomeado sem PII: nenhuma mensagem ou log devolve documento, e-mail, token, `sub`, segredo TOTP, motivo livre ou id PSP (NFR-03). O retorno do override não inclui ids PSP além do `invoice_id` já devolvido hoje — e sem `p_competencia` nesta fatia nem fatura manual é emitida.

Dados sensíveis por construção: motivo humano livre existe no override e no register e só viaja para a trilha prevista, na mesma transação; token one-shot do register é credencial efêmera em `private.plan_quota_overrides`, nunca em resposta ou log. Trilha: as explícitas gravadas pelo adapter com `p_actor`; as linhas de trigger espelho com ator nulo, declaradas em §4 linha 3 — qualquer mudança de produtor é desvio registrado (§10), nunca perda silenciosa nem claim forjada. Reasons literais de contrato cruzado (`tenant_onboard_invite_cancelled`, `tenant_onboard_repaired:<peca>`) são preservados exatamente; alterá-los é breaking change.

DDL: nenhuma função nova em `control_plane` nesta decisão (reserva B) e nenhuma migration legada editada. Escrita sob `SET LOCAL ROLE control_plane_app_role` como nas leituras (`control-plane-app-role.ts:10-31`); grants mínimos de escrita por tabela são artefato da SPEC/implementação, condicionados ao spike S-W1 — nenhum DSN, grant de produção ou credencial é inventado aqui. Se S-W1 exigir acesso mais amplo que o aprovado em D-03, isso é desvio novo — não consequência silenciosa. A guarda `tenants_write_guard` (`0028:63-95`) não é contornada: o adapter seta as mesmas GUCs do legado e deixa o espelho atualizar `tenants`.

E2 permanece aberto: staging local isolado, contas descartáveis, limpeza ao final. Este ADR não afirma isolamento em produção, não escreve policy, grant ou config de produção e não reivindica resultado de teste, spike ou smoke.

## 14. Rollback

Da decisão, antes do HITL: remover a linha 1 de `ADR-INDEX.md` e este diretório; nenhum código, migration, config, estado, branch, commit, PR, merge ou Jira foi tocado.

Da fatia, após implementação: rollback aditivo — desativar as rotas novas e devolver `writeInternalRpc` à fiação legada `supabase.rpc` sem deletar módulo, contrato, client HTTP ou migration nova; as 4 RPCs legadas seguem intactas pelo período de transição; não apagar `supabase/` antes de 0 referências; sem `DROP`, `DELETE`, backfill ou corte de dados. Sinais de aborto (PRD §2): divergência de efeito final, retorno, rótulo ou trilha contra a definição vigente; escrita parcial em erro de validação; duplicação em concorrência; 401 persistente após 1 refresh do client HTTP; `supabase.rpc` remanescente em uma das 4 escritas; 403 para `super_admin` autenticado ou 200 para não-`super_admin`/MFA pendente; console sujo ou quebra em 375/1280. Prazo: imediato, durante o smoke de fechamento, antes do PR.

Reverter não apaga trilhas já gravadas com `p_actor` nem linhas de trigger com ator nulo produzidas pelo caminho novo; e não restaura sessão Supabase legada — o login do operador já é o do control-plane desde a fatia 1.

## 15. Handoff

Objetivo: registrar a decisão arquitetural da fatia 3 (`control-plane-admin-writes-nest`, AF-10) — endpoints v1 das 4 escritas admin dentro da arquitetura modular Java-ready ratificada nas fatias 1–2, com atomicidade e trilha provadas. Decisões congeladas: D-02 um `POST /admin/writes/*` por escrita sob envelope `version: 'v1'` + `data` com miolo legado, `rejected` como sucesso HTTP com outcome e `p_competencia`/`p_contract_version` fora do v1 inicial; D-03 reserva B transacional (1 transação por escrita, `FOR UPDATE` no override, advisory locks em cancel/repair, GUCs legadas replicadas, trilha com `p_actor`), register não-idempotente por paridade declarada e linhas de trigger espelho com ator nulo aceitas e declaradas, com funções copiadas descartadas; D-04 paridade literal de parâmetros/rótulos com mapa nomeado sem PII e `first-access` sem equivalente fechado neste ADR; D-05 guards `super_admin`+MFA sem `AllowMfaPending`, tenant como alvo cross-tenant. Origem: PRD §14/§16, RESEARCH (390 linhas), brain e Jira `AF-10`.

Paramos em ADR + índice; sem `SPEC.md`, `TASKS.md`, código, migration, branch, commit, PR, merge ou escrita em Jira. Pendências: spikes S-W1/S-W2/S-W3 e grants de escrita sob `SET LOCAL ROLE` (Q-01/Q-02/Q-03), ator nulo com security-engineer (Q-04), golden/smoke D-06 (Q-05), release D-07 (Q-06), E2 (Q-07), SPEC/TASKS e redação do §16 (Q-08) e revisão humana (Q-09). Divergências registradas no ledger e em §10/§12: trilha do override com 2 produtores e ator nulo no trigger, concorrência do legado sem lock fechada por D-03, booleano do cancel ignorado pela tela, register sem consumidor, D-06 BLOQUEADO, E2 aberto. Próximos passos: humano revisar e aprovar este ADR; `sdd-compiler` produzir SPEC/TASKS; engenharia executar S-W1 antes de fechar grants/custo e implementar com a matriz de prova em PG real + smoke na tela. Nenhuma aprovação automática.
