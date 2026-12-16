---
status: proposed
date: 2026-12-15
decision-makers: architect (P1) — proposta; aprovação técnica humana pendente
consulted: product-manager (PRD §16 aprovado 2026-12-15, Jira AF-12); orquestrador (D-02..D-05 decididas por HITL 2026-12-15); engineer (RESEARCH.md, parecer técnico anexo, 377 linhas); qa-engineer (D-06 golden BLOQUEADO)
informed: backend-engineer; frontend-engineer; qa-engineer; code-reviewer; security-engineer
confidence: alta (PRD §16 aprovado em 2026-12-15; D-02..D-05 decididas por HITL e registradas em PRD §14 e no brain regras/projetos/atlas-financeiro/control-plane-admin-invite-decisoes; arquitetura ratificada nas fatias 1–4 com reserva B e cancel já replicado na fatia 3; fontes locais com arquivo:linha); média (resolve/quota/record sob reserva B não provados até S-I1; provider de Auth invite/delete e paridade convite->profiles->record são premissa até S-I2); baixa (spikes S-I1..S-I4 não executados; D-06 golden BLOQUEADO; E2 aberto; nenhuma afirmação de isolamento em produção)
prd: .spec/prd/control-plane-admin-invite-nest/PRD.md
origin: RF-01..RF-06; NFR-01..NFR-05; §6; §7; §8; §13; §14 D-02..D-05; §16
approved-by: ""
approved-at: ""
superseded-by: ""
---

# ADR-001 — Convite e exclusão do usuário convidado no control-plane Nest: backend+contrato sem UI de convidar, DELETE próprio cancel+delete, reserva B com port Auth confinado

> Unidade: 1 ADR = 1 branch planejada = 1 PR futura = 1 revisão humana; merge humano. Branch planejada `adr/control-plane-admin-invite-nest/01-invite-borda`; nenhuma branch real, commit, PR ou merge criado.
> Índice: linha `in-progress` e `unit: adr` por decisão de estado do ledger do orquestrador; este registro permanece `proposed`. `unit: adr` com `in-progress` exige `SPEC.md` e `TASKS.md` do `sdd-compiler` — fora do escopo deste batch; gate ADR-01 só passa com esses artefatos.
> PRD §16 aprovado por HITL humano em 2026-12-15 (`PRD.md:313-319`); D-02..D-05 decididas em 2026-12-15 (`PRD.md:264-267`; brain `regras/projetos/atlas-financeiro/control-plane-admin-invite-decisoes`). RESEARCH entregue em `.spec/prd/control-plane-admin-invite-nest/RESEARCH.md` (377 linhas; parecer técnico anexo do engineer, insumo não aprovador). Jira `AF-12` em Development Ready.
> Limitações declaradas: o handoff em `.agents/skills/product-discovery-prd/assets/adr-handoff.md` é o template canônico, sem instância preenchida separada; campos mapeados de PRD/RESEARCH/Brain. Nenhum DSN, número de paridade, provedor ou afirmação de produção é inventado.

## 1. Context and Problem Statement

A última borda Edge do control plane a migrar é `admin-invite-user`. O contrato vigente está declarado no cabeçalho da borda (`supabase/functions/admin-invite-user/index.ts:6-18`): POST com campo `email` resolve, convida e registra, devolvendo 200 com `user_id` e `state` (`invited`/`existing`); DELETE com campo `user_id` cancela e exclui no Auth, devolvendo 200 com `ok` verdadeiro; qualquer erro devolve o rótulo genérico `invite-failed`, sem detalhe do provedor, sem token e sem eco de e-mail; cota esgotada devolve 429 `invite-rate-limited` com `Retry-After`. A borda mantém dois clientes com privilégios distintos (`index.ts:158-197`): o `service_role` confinado ao Auth (`inviteUserByEmail`, `deleteUser`) e à resolução server-side do e-mail, e o JWT do chamador para cota, registro e cancelamento (`admin_invite_quota`, `admin_record_invite`, `admin_cancel_invite`).

O pipeline puro está em `core.ts:167-241` (convite: valida e-mail, resolve, checa cota, convida só se novo, registra, compensa apagando só o órfão recém-criado quando o registro falha) e em `core.ts:243-271` (exclusão RPC-primeiro e fail-closed: sem cancelamento autorizado `true` nunca chega ao Auth; usuário já ausente no Auth é 200 idempotente). O gate legado é operador ativo mais `aal2`, fail-closed em qualquer erro ou timeout (`core.ts:92-113`), e a resolução de `aal` trata o papel `service_role` como `aal2` (`core.ts:44-50`) — comportamento legado a não portar. O throttle pré-auth de 10 POSTs/min por IP com `Retry-After` vive em memória na borda, só no POST (`index.ts:81-101,253-262`), e a cota durável de 20 convites/h por operador vive no banco (`0078:147,214-217`).

As definições SQL vigentes decidem todas pelo JWT Supabase do chamador (`auth.uid()` e `is_admin()` em `0078:138-143,163-167` e `0081:51-56`); nenhuma dessas claims existe no token do operador do control-plane, e forjá-las é proibido pelo PRD §7. A resolução `admin_resolve_invited_user` é `service_role`-only com filtro de soft-delete (`0080:77-100`); o cancelamento vigente é o corpo de `0081:44-101`, que recusa alvo com qualquer vínculo (`owner_user_id` ou qualquer `tenant_members`) com o rótulo `invite-not-pending` e 0 escrita. O cancelamento da fatia 3 já replica esse corpo sob reserva B (`admin-writes.repository.ts:274-318`) e é exposto em `POST /admin/writes/invite-cancellations` — mas só grava trilha, não exclui usuário do Auth.

Sem consumidor de frontend hoje para convidar: o botão de convidar não existe como elemento; só há o comentário declarando-o oculto porque depende da Edge fora da allowlist (`internal-tenants-page.tsx:6-7`). A seção de convites pendentes já existe e lê lista e cota do control-plane (`internal-tenants-page.tsx:89-94,349-432`), e o botão de cancelar atual chama a escrita só-trilha da fatia 3 ignorando o booleano de retorno (`internal-tenants-page.tsx:106-121,434-445`). Hoje nenhum módulo de convite, port de Auth Admin nem schema v1 de convite/exclusão existe no control-plane (RESEARCH §3.6): o único resolver de e-mail do repo é do app cliente, via REST `service_role`, com fail-open silencioso em erro (`invite-resolver.port.ts:26-51`).

A arquitetura vigente é a das fatias 1–4: modular monolith por domínio, `domain/` puro -> `application/` -> `adapters/`, `public/` por módulo, port só para externo, contrato v1 como ACL, reserva B no adapter TS (`ADR-001 auth-borda`, `ADR-001 reads-borda`, `ADR-001 writes-borda`, `ADR-001 edge-auth-borda`; brain `arquitetura/projetos/atlas-financeiro/control-plane-arquitetura-java-ready`). Esta fatia não redecide a fronteira — aplica-a à última Edge Function, fechando o control plane.

O parecer do engineer (`RESEARCH.md`, 377 linhas) avalia D-02..D-05 com alternativas de custo, acoplamento, testabilidade, segurança, aderência e reversibilidade; recomenda tecnicamente, não decide. O HITL humano decidiu D-02..D-05 em 2026-12-15 (PRD §14). Spikes S-I1..S-I4 estão propostos e não executados: a paridade convite->profiles->record é premissa até S-I2 (o record exige `profiles` em `0078:169-174`, que o convite novo só tem se o provider disparar o trigger no mesmo catálogo). D-06 (golden) permanece BLOQUEADO sem baseline e E2 segue staging local aberto.

Forças em tensão: (a) fechar a última borda Edge mantendo efeito final, trilha e cota equivalentes, sem congelar comportamento quebrado do legado; (b) substituir o mecanismo de ator (JWT Supabase) pelo ator explícito do operador sem forjar claims; (c) dois verbos hoje escondidos sob o mesmo nome de tela — cancelar trilha (fatia 3) e excluir usuário (borda) — com um único produtor por fato; (d) `service_role` confinado ao backend e erro/log sem e-mail, token ou detalhe do provedor; (e) manter o domínio substituível por Java; (f) D-06 BLOQUEADO e E2 aberto impedem afirmar paridade golden ou isolamento em produção. Fases distintas (UI de convidar, aposentadoria da rota só-trilha, produção, remoção de `supabase/`) ficam fora e viram decisões próprias.

## 2. Decision Drivers

- 2 operações da Edge (`index.ts:6-9`) -> 2 endpoints v1 no control-plane com mesmo efeito final e mesma trilha; chamadas à Edge nos caminhos migrados de 1 borda -> 0 (RF-01, RF-03; M1/M2).
- Contrato v1 aditivo e `strictObject` sob envelope `version: 'v1'`: POST leva só `email`, DELETE só o identificador do alvo; campo de dono ou extra rejeitado com 400 nomeando o campo; nenhum schema existente editado (NFR-01; M3).
- Efeito final, trilha e cota conferem com a borda e os corpos vigentes (`core.ts:167-271`; `0078:130-225`; `0080:77-100`; `0081:44-101`) em PG/Auth real local — estado, retorno, rótulo e linhas de trilha, nos caminhos feliz, erro, retry e compensação (M4).
- Um produtor por fato: convite e exclusão têm exatamente um caminho produtor; a rota só-trilha da fatia 3 sai do botão e fica legada declarada, sem dupla escrita cancel-trilha + cancel-exclusão (RF-06; RESEARCH R-I2).
- Autorização por `Principal.sub` com papel `super_admin` e MFA verificada no guard por rota; segundo operador negado com erro nomeado e 0 escrita (NFR-03; M5).
- Throttle de borda preservado como camada própria: 10/min/IP em memória pré-auth só no POST, distinto da cota durável de 20/h por operador; cancelar não devolve cota (RF-02; M7).
- `service_role` só no backend, atrás de port chamado pelo adapter; nenhum segredo no frontend, bundle, log ou mensagem (NFR-03; M6).
- Domínio puro sem Nest, Drizzle, driver PG, SQL ou tipos Supabase; `public/` como única superfície; teste de fronteira verde (NFR-02; M10).
- 0 afirmação de isolamento em produção: E2 é staging local; D-06 BLOQUEADO até baseline (NFR-05; PRE-10).

## 3. Considered Options

- **A — escolhida (D-02..D-05):** só backend+contrato, sem UI de convidar nesta fatia (convite verificável pela seção de pendentes existente); DELETE em endpoint próprio cancel+delete (trilha `p_actor` primeiro, delete no Auth via port só após cancel autorizado), com o botão atual migrado para ele e a rota só-trilha da fatia 3 legada e declarada; retry pós-cancel-parcial completa só o delete sem duplicar trilha; reserva B no adapter TS replicando resolve/record/cota com `p_actor` e locks (ator/alvo), port Auth com `service_role` confinado ao backend para invite/delete; guards `super_admin`+MFA por rota e throttle em memória 10/min/IP pré-auth só no POST.
- **B (D-02) — construir a UI de convidar já nesta fatia:** descartada — não há botão nem elemento para desocultar (a UI nunca foi fiada, RESEARCH §2.3.2); seria escopo de produto sem pedido observado, com matriz de estados de formulário, eco de e-mail em erro de campo a auditar e superfície 375/1280 nova, para uma capacidade que é aditiva depois sem retrabalho de contrato (RESEARCH §4.1 B).
- **B (D-03) — estender `invite-cancellations` da fatia 3 para também deletar no Auth:** descartada — acopla o delete (Auth, não-transacional) a uma operação definida como pura em PG com contrato `boolean`, esconde efeito colateral atrás do mesmo nome de tela sem revisar o texto de consequência do diálogo, e o retry pós-falha parcial encontra `false` e não deleta nunca (RESEARCH §4.2 B).
- **C (D-03) — endpoint novo de exclusão convivendo com o botão só-trilha intocado:** descartada — mantém dois comportamentos para o mesmo botão: o operador crê que excluiu e o usuário segue vivo no Auth, sem dono para o efeito observável da tela (RESEARCH §4.2 C).
- **B (D-04) — híbrida REST: resolve via RPC `service_role` por HTTP, resto replicado:** descartada — adiciona cliente HTTP de regra de negócio ao módulo e herda o precedente do cliente, que devolve `null` em qualquer falha (fail-open: existente tratado como novo, RESEARCH §2.3.6); erro de transporte teria de virar 500 por desenho novo, não por reaproveitamento. Só seria aceitável se o spike S-I1 provar que nenhum canal SQL lê `auth.users` — condição nomeada em Q-01, não o desenho escolhido.
- **C (D-04) — chamar as RPCs `public` restantes (`admin_invite_quota`, `admin_record_invite`, `admin_cancel_invite`) com o token do operador ou com claims montadas:** descartada — sem JWT Supabase válido, `auth.uid()` é nulo e `is_admin()` falso em tudo; montar/forjar claim no adapter exigiria transportar sessão Supabase do operador pelo caminho migrado ou declarar o ator dentro do processo, destruindo a prova de quem escreveu (RESEARCH §4.3 C).
- **Funções SQL copiadas para o schema `control_plane` com `p_actor`:** descartada — pelo precedente das fatias 2–3, não elimina a dependência de `public`/`auth` (resolve e record leem o catálogo legado), só duplica o corpo para manter em paridade contínua com a migration congelada (RESEARCH §4.3).
- **B (D-05) — throttle durável em PG contando na trilha:** descartada — hit pré-auth sem ator gravando na trilha de negócio vira vetor de poluição de `admin_audit`, mistura rate-limit volátil por desenho com registro durável e exige tabela/TTL próprios (RESEARCH §4.4 B).
- **C (D-05) — sem throttle; só a cota durável de 20/h:** descartada — a borda declara o throttle pré-auth como camada própria (`index.ts:35-39`); sem ele, cada batida chega ao resolve/quota no banco e a prova de anti-abuso some (RESEARCH §4.4 C).

A única combinação que fecha a última borda com um produtor por fato, ator explícito não forjável, `service_role` confinado e contrato v1 por operação sem inventar UI nem segundo corpo SQL é A.

## 4. Decision Outcome

Adotamos A porque ela leva convite e exclusão para o control-plane com o mesmo efeito final e a mesma trilha da borda, decidindo autorização uma única vez no guard e concentrando Auth, PG e trilha no adapter — sem forjar claims, sem segundo produtor sobre o botão atual e sem superfície de UI sem pedido.

| # | Decisão congelada | Fonte | Alternativa rejeitada e motivo |
|---|---|---|---|
| 1 | D-02: entrega só backend+contrato v1 nesta fatia, sem UI de convidar; o convite criado se prova pela seção de pendentes existente, que já lista convites e cota sem expor e-mail (`internal-tenants-page.tsx:349-432,400-410`); nenhuma tela, botão ou fluxo novo nasce desta decisão | D-02 decidida 2026-12-15 (PRD §14; RESEARCH §4.1 A); RF-05; M8 | B (UI nesta fatia): escopo de produto sem pedido observado e sem elemento para desocultar; aditiva depois sem retrabalho de contrato |
| 2 | D-03: DELETE em endpoint próprio cancel+delete — primeiro a trilha de cancelamento com `p_actor`, só então a exclusão do usuário no Auth via port, e só com cancelamento autorizado; alvo com qualquer vínculo (owner ou membership) recebe recusa nomeada com 0 escrita e 0 delete, nunca delete por cascade | D-03 decidida 2026-12-15 (PRD §14; RESEARCH §4.2 A); RF-03/RF-04; `0081:58-70` | B (estender o cancel da fatia 3): efeito colateral oculto num contrato `boolean` puro em PG. C (conviver): botão só-trilha fazendo o operador crer que excluiu |
| 3 | D-03 (botão e rota legada): o botão atual de cancelar da tela de tenants é migrado para o endpoint próprio de exclusão, com um único produtor por fato; a rota só-trilha `POST /admin/writes/invite-cancellations` da fatia 3 fica legada e declarada, fora do caminho do botão — destino e remoção em fatia própria, nunca dois produtores sobre o mesmo fato | D-03 decidida 2026-12-15 (PRD §14; RESEARCH §4.2 A, R-I2); RF-06 | Manter o botão só-trilha: dois cancels conflitantes sobre o mesmo fato. Repointar sem declarar a rota legada: órfão silencioso |
| 4 | D-03 (retry): após cancel gravado e delete no Auth falho, o retry completa só o delete — sem duplicar a trilha de cancelamento — desde que o alvo siga sem vínculo; usuário já ausente no Auth segue 200 idempotente. Divergência declarada contra a borda, onde o retry encontra `false` e vira 500 permanente (RESEARCH §2.3.4) | D-03 decidida 2026-12-15 (PRD §14; RESEARCH §4.2 A subdecisão ii, §5 cenário 11) | Paridade literal do retry: exclusão parcial irrecuperável, convite cancelado com usuário vivo para sempre (só §3 linha B/C/Borda) |
| 5 | D-04: reserva B no adapter TS — resolve, quota, record e cancel replicados em SQL parametrizado sob `SET LOCAL ROLE` com `p_actor` igual a `Principal.sub`, locks por alvo (cancel, mesma chave da fatia 3) e por ator (record, serializando quota+insert); nenhuma função SQL nova, nenhuma migration legada editada, nenhuma claim forjada; a ordem do POST preserva a da borda (resolve -> quota -> invite se novo -> record), com compensação best-effort apagando só o órfão criado neste pedido quando o registro falha | D-04 decidida 2026-12-15 (PRD §14; RESEARCH §4.3 A); PRE-01/PRE-05; M4 | B (híbrida REST): fail-open do precedente do cliente e cliente HTTP de regra no módulo. C (RPCs `public` com claims): inviável sem JWT Supabase e destrutiva da prova de ator. Cópias em `control_plane`: 2º corpo em paridade contínua |
| 6 | D-04 (port Auth): convite por e-mail e exclusão de usuário atrás de port de domínio chamado só pelo adapter, com `service_role` confinado ao backend do control-plane — nunca no frontend, bundle, log ou mensagem; nenhum cliente Auth existe no control-plane hoje, logo a superfície invite/delete é premissa/spike (S-I2), não fato afirmado | D-04 decidida 2026-12-15 (PRD §14; RESEARCH §3.6, §4.3 A, P-I2/P-I3) | Expor o port ao `domain`/frontend ou transportar o segredo: vazamento de credencial admin do provedor |
| 7 | D-05: `AuthGuard` + `RolesGuard('super_admin')` por rota, sem `@AllowMfaPending`; o atalho legado `service_role`->`aal2` (`core.ts:44-50`) não é portado; throttle em memória de 10/min/IP pré-autorização só no POST de convite (DELETE não é throttled), no padrão `LoginThrottle` já existente, com 429 + `Retry-After`; a cota durável de 20/h por operador segue na trilha, serializada por lock por ator — divergência declarada para mais forte contra a corrida de 21 do legado (`0078:57-60`) | D-05 decidida 2026-12-15 (PRD §14; RESEARCH §4.4 A); RF-02; M5/M7 | B (throttle durável): poluição de trilha por hit sem ator. C (só cota): perde a camada pré-auth declarada da borda |

As sete linhas são facetas de uma única decisão de borda desta fatia — convite e exclusão do usuário convidado no control-plane dentro da arquitetura ratificada nas fatias 1–4, com reserva B e port Auth confinado — aplicadas num único cutover; não são fases distintas. UI de convidar e aposentadoria da rota só-trilha da fatia 3 são extensões futuras possíveis, cada uma com HITL próprio. Mudança em contrato, semântica do DELETE/retry, replica de resolve/record/cota, port Auth, gate, throttle ou trilha exige novo ADR com `superseded-by`, não edição deste registro.

## 5. Consequences

- Good, because a última Edge Function do control plane sai dos caminhos migrados: convite e exclusão passam pelo token do operador, com 0 chamada a `admin-invite-user` nos caminhos desta fatia e a borda legada intacta até 0 referências fora dela.
- Good, because cada fato tem um único produtor: o botão passa a cancelar **e** excluir numa operação só, e a rota só-trilha da fatia 3 sai do caminho do botão declarada legada — sem dupla escrita sobre o mesmo cancelamento.
- Good, because o retry pós-cancel-parcial deixa de ser um beco: o usuário órfão vivo após delete falho é removido na repetição, sem segunda trilha de cancelamento — mais forte que a borda, e declarado aqui em vez de escondido.
- Good, because o ator das trilhas de convite e cancelamento passa a ser `Principal.sub` explícito no adapter — nunca auto-declarado por claim forjada nem nulo por `auth.uid()` fora do PostgREST.
- Good, because autorização é decidida uma vez no guard (`super_admin` + MFA da sessão), com equivalência de efeito contra o gate legado: o papel que a borda checava dentro das RPCs (`is_admin()`) é checado na rota, antes de qualquer escrita.
- Good, because a cota durável fica serializada por lock por ator no record: a corrida declarada de 21 convites na janela (`0078:57-60`) fecha por construção, divergência para mais forte registrada em §4 linha 7.
- Bad, because resolve/quota/record precisam ser replicados em SQL parametrizado no adapter a partir dos corpos congelados (`0078`, `0080`, `0081`) — custo médio e risco de deriva silenciosa (soft-delete fora, banido dentro, `0080:84-89`), mitigado só pela matriz de prova em PG real.
- Bad, because nenhum cliente Auth de convite/exclusão existe no control-plane: a superfície invite/delete do provider escolhido é premissa até o spike S-I2, e a paridade convite->profiles->record depende de o provider disparar o trigger no mesmo catálogo — se não disparar, todo convite novo compensa (falha visível, nunca silenciosa).
- Bad, because o cancel é PG-transacional e o delete não: entre o commit da trilha e o delete no Auth há uma janela sem rollback possível, herdada da borda (`core.ts:260-268`); o que se garante é ordem (cancel antes), gate (só com cancel autorizado) e retry que completa — nunca atomicidade entre os dois sistemas.
- Bad, because a compensação do órfão é best-effort como no legado: convite criado, registro falho e delete compensatório falho deixam usuário no Auth sem trilha, invisível na lista derivada (R-I1) — observável por reconcile fora desta fatia, não inventado aqui.
- Bad, because o efeito do botão atual muda (passa a excluir conta, não só gravar trilha) sob a mesma confirmação de tela: o texto de consequência do diálogo precisa ser revisto pelo HITL, e até lá a tela promete menos do que a operação faz.
- Bad, because `unit: adr` com `in-progress` exige `SPEC.md` e `TASKS.md` do `sdd-compiler`; até lá o gate ADR-01 não pode ser promovido a PASS.
- Bad, because D-06 golden está BLOQUEADO e E2 aberto: nenhuma paridade com baseline e nenhuma afirmação de isolamento em produção é sustentável nesta fatia.

## 6. Pros and Cons of the Options

### Só backend+contrato, sem UI de convidar (A em D-02, escolhida)

- Good, because zero superfície nova: o convite se prova pela seção de pendentes existente e pelo smoke de API, sem eco de e-mail digitado em tela nova e sem redesenhar a página.
- Bad, because o endpoint nasce sem consumidor de tela declarado como produto — mitigado por ser declarado (RF-05) e provado por teste + smoke de API, nunca silencioso; a UI continua sendo fatia própria futura.

### Construir a UI de convidar nesta fatia (B em D-02, descartada)

- Good, because entregaria o fluxo completo de convite na tela de tenants de uma vez.
- Bad, because não há elemento para desocultar (a UI nunca foi fiada): é construção do zero sem pedido de produto observado, com matriz de estados/erro 429/a11y própria e eco de e-mail em campo a auditar.

### Endpoint próprio de exclusão cancel+delete (A em D-03, escolhida)

- Good, because desacopla "cancelar trilha" de "excluir usuário": cada verbo, um efeito; fail-closed preservado (delete só após cancel autorizado na mesma operação) e o botão ganha um único dono de efeito.
- Bad, because cancel (PG) e delete (Auth) não são atômicos entre si: a janela entre commit e delete existe como no legado, e o retry correto depende de a continuação só-delete ser provada (S-I4).

### Estender invite-cancellations para deletar também (B em D-03, descartada)

- Good, because zero rota nova e zero fiação de botão.
- Bad, because esconde um delete no Auth dentro de um contrato `boolean` puro em PG já fiado, sem revisar o diálogo, e o retry pós-falha encontra `false` e nunca deleta.

### Manter os dois cancels como estão (C em D-03, descartada)

- Good, because cada caminho fica testável isoladamente e nada muda na tela.
- Bad, because o botão só-trilha não exclui: o operador crê que excluiu o convidado e o usuário segue vivo no Auth — ambiguidade operacional sem dono.

### Reserva B no adapter com port Auth confinado (A em D-04, escolhida)

- Good, because ator explícito auditável, testabilidade alta contra PG real e o mesmo molde das fatias 2–3 (cancel já replicado); a troca futura de adapter é localizada, e o `service_role` nunca sai do backend.
- Bad, because acopla ao corpo das migrations congeladas como contrato e depende de grants/canal de leitura de `auth.users` ainda não provados (S-I1) e da superfície invite/delete do provider (S-I2).

### Híbrida REST para o resolve (B em D-04, descartada)

- Good, because reutilizaria a RPC vigente pelo canal que o app cliente já usa.
- Bad, because o precedente é fail-open silencioso (`null` em qualquer falha): convite de existente viraria convite novo, e timeouts do REST virariam ambíguos em vez de 500 nomeado.

### RPCs public com claims do chamador (C em D-04, descartada)

- Good, because nenhuma réplica SQL seria escrita.
- Bad, because é inviável: quota/record/cancel decidem por `auth.uid()`/`is_admin()` de um JWT Supabase que o token do operador não tem — montar a claim no adapter destrói a prova de ator e reintroduz a sessão legada no caminho migrado.

### Guards por rota + throttle em memória só no POST (A em D-05, escolhida)

- Good, because compõe peças das fatias 1–3, falha fechado antes de qualquer escrita e mantém o throttle pré-auth da borda como camada própria, separada da cota durável.
- Bad, because o throttle em memória é volátil por instância e a fonte do IP (`x-forwarded-for[0]`) só é confiável atrás de proxy confiável — premissa de topologia (P-I4), nunca controle de segurança afirmado (R-I10).

### Throttle durável em PG (B em D-05, descartada)

- Good, because o limite valeria entre instâncias.
- Bad, because gravar hit pré-auth sem ator na trilha de negócio polui `admin_audit` e mistura anti-abuso volátil com registro durável, ao custo de tabela e TTL próprios.

### Sem throttle, só cota de 20/h (C em D-05, descartada)

- Good, because não escreve código novo de rate-limit.
- Bad, because remove a camada pré-auth declarada da borda: cada batida de um client comprometido chega ao resolve/quota no banco até estourar a cota.

## 7. Confirmation

Nenhum comando de teste, smoke, gate de código, spike ou consulta a banco é reivindicado como executado neste ADR. São critérios executáveis para a fatia:

- Forma: `node .agents/skills/adr-authoring/scripts/check-adr.mjs .spec/prd/control-plane-admin-invite-nest/ADRs/ADR-001-invite-borda/ADR.md` ⇒ 37/37 de presença e forma; não prova semântica.
- Ledger: `runPrdChecks` canônico (`.opencode/plugins/lib/prd-adr-pipeline/checks.mjs`) ⇒ PRD-01 PASS e ADR-02 PASS; ADR-01 só PASSA com `SPEC.md` e `TASKS.md` no diretório do ADR, artefatos do `sdd-compiler` fora deste batch.
- Contrato: os schemas novos de convite e exclusão em `shared-contracts` são `strictObject` sob envelope `version: 'v1'` (grep de aceite no arquivo); POST aceita só `email` e DELETE só o identificador do alvo; payload com `user_id`, `sub` ou `p_actor` como dono recebe 400 nomeando o campo e nada executa.
- Convite (PG/Auth real local, fixture descartável): e-mail novo ⇒ 200 `state: invited`, usuário no Auth, 1 trilha `tenant_onboard_invite_requested` com ator `Principal.sub`, convite visível em pendentes, 0 chamada à Edge; retry do mesmo e-mail <60 min ⇒ `state: existing`, mesmo id, 0 usuário novo e 0 trilha nova; soft-deleted convida como novo e banido resolve como existente (RESEARCH §5 cenários 1–3).
- Cota e throttle: 21º convite do ator na janela ⇒ 429 com `Retry-After`, 0 invite e 0 trilha; retry idempotente com cota esgotada não vira 429; cancelar não devolve cota; corrida com 2 sessões do mesmo ator nunca grava mais de 20 trilhas na janela (divergência declarada, §4 linha 7); 11º POST/min pelo mesmo IP, inclusive sem auth, ⇒ 429 pré-gate, e DELETE do mesmo IP não é throttled (RESEARCH §5 cenários 4–6).
- Compensação: com o INSERT do record forçado a falhar após convite novo, o usuário criado neste pedido some do Auth e pré-existente nunca é apagado; resposta é erro nomeado sem PII (RESEARCH §5 cenário 7).
- Exclusão: pendente sem vínculo ⇒ trilha de cancelamento gravada antes, usuário some do Auth, sai de pendentes; alvo owner e alvo com membership ⇒ recusa nomeada com 0 escrita nova, 0 delete e vínculo intacto; usuário já ausente no Auth ⇒ 200 idempotente; cancel ok + delete falho injetado + retry ⇒ delete concluído sem segunda trilha de cancel (RESEARCH §5 cenários 8–11).
- Autorização (2 donos): operador A `super_admin` + MFA ⇒ 200 nos dois endpoints; operador B sem papel ⇒ 403 nomeado; B `super_admin` com MFA pendente ⇒ 403 nomeado; sem Bearer ⇒ 401 nomeado; negações com 0 convite, 0 delete e 0 trilha conferidos por contagem (RESEARCH §5 cenário 12).
- Erro sem eco: forçar 400/401/403/429/500 do provider (convite) e ler corpo, headers e logs — nenhum e-mail, token, `sub` ou detalhe do provedor; `service_role` aparece só no backend (RESEARCH §5 cenário 14).
- Spikes executados e registrados antes de afirmar paridade: S-I1 (réplicas resolve/quota/record/cancel sob `SET LOCAL ROLE` em fixture descartável, linhas e grants produzidos); S-I2 (invite->profiles->record e delete de ausente pela superfície do port, com `service_role` confinado); S-I3 (throttle pré-auth atrás do IP/proxy do staging); S-I4 (retry pós-cancel-parcial nas duas semânticas, com a escolhida em §4 linha 4 provada). Nenhum resultado é afirmado neste ADR.
- Fronteira: `grep` no `domain/` do módulo novo sem Nest, Drizzle, driver PG, SQL ou tipos Supabase = 0; módulo importa de outro só `public/`; teste de fronteira verde.
- Consumidor: com D-02 só-backend, o smoke convida via API e confere o efeito na seção de pendentes existente (375/1280, console limpo), sem nenhuma UI de convidar nova; o botão de cancelar migrado exclui do Auth sob a mesma confirmação, com o texto de consequência revisto pelo HITL (Q-05).
- Segurança e escopo: `git diff` sem remoção de `supabase/`, sem Edge Function tocada, sem migrations legadas editadas, sem recuperação de senha e sem config de produção; 0 afirmação de isolamento em produção (E2 staging local, golden BLOQUEADO).

## 8. Implicações para desenvolvimento

- depende-de: ADR-001 auth-borda da fatia 1 (`.spec/prd/control-plane-auth-nest/ADRs/ADR-001-auth-borda/ADR.md`) — sessão do operador, `Principal`, guards e MFA; ADR-001 reads-borda da fatia 2 (`.spec/prd/control-plane-admin-reads-nest/ADRs/ADR-001-reads-borda/ADR.md`) — reserva B, envelope v1 e molde modular; ADR-001 writes-borda da fatia 3 (`.spec/prd/control-plane-admin-writes-nest/ADRs/ADR-001-writes-borda/ADR.md`) — cancel já replicado sob reserva B com lock por alvo (`admin-writes.repository.ts:274-318`), cuja rota só-trilha este ADR declara legada; ADR-001 edge-auth-borda da fatia 4 (`.spec/prd/control-plane-edge-auth-nest/ADRs/ADR-001-edge-auth-borda/ADR.md`); PRD `.spec/prd/control-plane-admin-invite-nest/PRD.md` §16 aprovado em 2026-12-15 (`PRD.md:313-319`); D-02..D-05 decididas em 2026-12-15 (`PRD.md:264-267`); RESEARCH (377 linhas) com inventário §3, pareceres §4, estratégia de prova §5 e spikes §9; corpos vigentes em `0078`, `0080` e `0081` (cancel sempre `0081`, nunca `0078`); spikes S-I1/S-I2 antes de afirmar paridade ou grants, com fixture de staging local e 2 donos (D-06 segue BLOQUEADO como golden formal).
- Interface congelada: POST de convite e DELETE próprio de exclusão no control-plane sob envelope `version: 'v1'`, cada um com schema `strictObject` próprio e aditivo — POST aceita só `email`, DELETE só o identificador do alvo; nenhum campo de dono (`user_id`, `sub`, `p_actor`) no payload, dono exclusivamente `Principal.sub`; autorização só por `AuthGuard` + `RolesGuard('super_admin')` sem `AllowMfaPending` nas duas rotas, com o atalho `service_role`->`aal2` não portado; throttle em memória de 10/min/IP pré-auth só no POST, distinto da cota durável de 20/h por operador serializada por lock por ator; resolve/quota/record/cancel só via reserva B no adapter TS com `p_actor` e locks por ator/alvo, sem função SQL nova, sem claims forjadas e sem tocar migration legada; invite/delete no Auth só via port chamado pelo adapter, com `service_role` confinado ao backend; DELETE cancela primeiro e só exclui com cancel autorizado, alvo vinculado recusado com 0 escrita/0 delete, retry pós-cancel-parcial completando só o delete sem duplicar trilha, usuário ausente 200 idempotente; compensação do POST apaga só o órfão criado no pedido; a rota só-trilha da fatia 3 fica legada e declarada, fora do caminho do botão migrado; `domain/` puro sem Nest/Drizzle/driver PG/SQL/tipos Supabase e `public/` como única superfície; sem UI de convidar nesta fatia. Qualquer mudança de contrato, semântica de retry, replica, port, gate, throttle ou trilha exige novo ADR com `superseded-by`.
- Dev respeitar: portar sempre dos corpos vigentes (`0080` para resolve, `0078` para quota/record, `0081` para cancel), com ordem resolve -> quota -> invite-se-novo -> record e reasons literais de trilha (`tenant_onboard_invite_requested`, `tenant_onboard_invite_cancelled`); distinguir erro de resolução (500 nomeado) de não-encontrado (convida como novo), e soft-deleted (não resolve) de banido (resolve como existente); semear `p_actor` somente de `Principal.sub` no adapter, nunca de payload nem de claim montada; manter a mesma chave de lock por alvo do cancel da fatia 3 enquanto a rota só-trilha viver; nunca compensar usuário pré-existente e nunca chamar delete no Auth sem cancel autorizado prévio na operação; revisar o texto de consequência do diálogo de confirmação do botão migrado (hoje descreve cancelar, não excluir conta) pelo HITL antes do cutover; não afirmar paridade golden nem isolamento em produção; nunca logar e-mail, token, `sub`, segredo ou detalhe do provedor.
- Fora desta decisão: UI de convidar (formulário, estados e fiação na tela de tenants); destino e remoção da rota só-trilha `invite-cancellations` da fatia 3 (fatia própria com HITL); remoção de `supabase/`, das Edge Functions ou de `frontend/src/lib/supabase.ts` antes de 0 referências; produção e qualquer afirmação de isolamento em produção; recuperação de senha do app cliente e de MFA; provisionamento do tenant do convidado (aceite e `create_tenant_for_invited_user`); edição das migrations legadas (`0077`, `0078`, `0080`, `0081`); tenant/billing/PSP/webhooks como domínio; `SPEC.md`, `TASKS.md`, código, branch real, commit, PR, merge e escrita em Jira; D-06 golden formal, D-07 release e E2.

## 9. Rastreabilidade

- PRD: `.spec/prd/control-plane-admin-invite-nest/PRD.md` — `prd-id: control-plane-admin-invite-nest`, §16 aprovado em 2026-12-15 (`PRD.md:313-319`); RESEARCH entregue em `.spec/prd/control-plane-admin-invite-nest/RESEARCH.md` (377 linhas).
- PRD §16: aprovado por HITL humano em 2026-12-15; autoriza RESEARCH e ADR-INDEX + ADR-001, não código, merge ou cutover sem os próximos HITL (`PRD.md:315`). D-02..D-05 marcadas como decididas em `PRD.md:264-267` e registradas no brain `regras/projetos/atlas-financeiro/control-plane-admin-invite-decisoes`; D-06/D-07 seguem com dono.
- Handoff: `.agents/skills/product-discovery-prd/assets/adr-handoff.md` é o template canônico; campos mapeados de `PRD.md` §6/§7/§8/§13/§14/§16 e de `RESEARCH.md` §0/§2/§3/§4/§5/§7/§8/§9/§11/§12. Não há instância preenchida separada neste ciclo — limitação declarada, não substituída por palpite.
- Requisito ou seção de origem: RF-01..RF-06 e NFR-01..NFR-05 (`PRD.md:113-125`); PRE-01..PRE-10 (`PRD.md:94-105`); §7 (`PRD.md:131-143`); §13 (`PRD.md:246-255`); §14 D-02..D-05 (`PRD.md:264-267`); §16 (`PRD.md:313-319`); RESEARCH §4.1..§4.4 (pareceres), §3 (inventário da borda e lacunas), §5 (estratégia de prova), §9 (S-I1..S-I4).
- Parecer técnico: `RESEARCH.md` §0 (síntese, viabilidade condicionada a provider Auth, resolução sem claims e prova do efeito partido), §3 (contrato, pipelines, gate, throttle, cota e SQL vigentes), §4 (alternativas por decisão), §6 (D-06 BLOQUEADO), §7 (riscos R-I1..R-I11), §8 (PRE/P-I), §9 (spikes propostos não executados), §12 (handoff). Parecer é insumo, não aprovação.
- Jira: `AF-12` (História; Development Ready conforme registro do ciclo); nenhuma escrita em Jira neste batch.
- Brain: `regras/projetos/atlas-financeiro/control-plane-admin-invite-decisoes` (D-02..D-05 por HITL; D-06 BLOQUEADO; S-I2 e P-E2/P-I* como premissas a provar), lido integralmente nesta sessão; `regras/projetos/atlas-financeiro/control-plane-admin-invite-ciclo` (escopo da fatia 5, sem consumidor, cancel só-trilha) e `arquitetura/projetos/atlas-financeiro/control-plane-arquitetura-java-ready` (fronteira herdada) via busca literal + leitura integral.
- Branch planejada: `adr/control-plane-admin-invite-nest/01-invite-borda`; índice com `merge: —`.

## 10. Desvio do PRD

| ID | O que desvia do PRD | Motivo | Aprovação | Guarda |
|---|---|---|---|---|
| DV-01 | Fonte do convite e da exclusão passa da Edge Function `admin-invite-user` para endpoints v1 no Nest | Decisão humana D-01; é a última borda Edge do control plane e as fatias 1–4 já migraram sessão, leituras, escritas e edge-auth | D-01 decidida e §16 aprovado em 2026-12-15 (`PRD.md:263,315`) | Contrato v1 validado, matriz §5 do RESEARCH e smoke de §12 do PRD, com 0 chamada à Edge nos caminhos migrados |
| DV-02 | Autorização passa do gate JWT Supabase + operador ativo + `aal2` (com atalho `service_role`->`aal2`) para guard do control-plane por `Principal.sub` | `auth.uid()`/`aal` do Supabase não existem no token do operador; o atalho não tem objeto no token novo e portá-lo alargaria acesso | D-05 decidida por humano + engineer em 2026-12-15 (`PRD.md:267`) | Matriz 2 donos: 200 só para `super_admin`+MFA; 401/403 nomeado e 0 escrita nos demais casos |
| DV-03 | Resolução, cota, registro e cancelamento vivem em adapter TS (reserva B) em vez das RPCs `public` com JWT do chamador | Claims forjadas proibidas (PRD §7); reserva B já provada nas fatias 2–3 para leitura, escrita e o próprio cancel | D-04 decidida por humano + engineer em 2026-12-15 (`PRD.md:266`) | Réplicas provadas contra PG real na matriz §5; spike S-I1 antes de afirmar grants/canal de `auth.users` |
| DV-04 | Trilha passa a usar `Principal.sub` como ator em vez de `auth.uid()` | Dono explícito do control-plane; sem JWT Supabase no caminho novo, o ator legado seria nulo ou forjado | D-04/D-05 decididas em 2026-12-15 (`PRD.md:266-267`) | Fixture confere ator de teste e reasons literais nas trilhas de convite e cancelamento |
| DV-05 | O botão atual de cancelar passa a excluir o usuário do Auth, efeito que a fatia 3 não tinha; a rota só-trilha fica legada e declarada | Um produtor por fato; manter o botão só-trilha chamando-se de exclusão é o risco R-05 do PRD | D-03 decidida por humano + engineer em 2026-12-15 (`PRD.md:265`) | RF-06 e smoke: efeito único observável, mesma confirmação, texto de consequência revisto (Q-05) |
| DV-06 | O retry pós-cancel-parcial completa só o delete sem duplicar trilha, onde a borda devolve 500 permanente; a corrida de cota de 21 do legado é fechada pelo lock por ator | Paridade literal herdaria um beco sem saída (convite cancelado, usuário vivo) e uma corrida declarada como conhecida | D-03/D-05 decididas em 2026-12-15 (`PRD.md:265,267`); divergências nomeadas em RESEARCH §2.3.4 e §4.3 | Cenários 5 e 11 da matriz §5 do RESEARCH provados em PG/Auth real local |

A redação do §16 lista D-02..D-05 como abertas enquanto §14 e o brain as registram decididas em 2026-12-15; a divergência é registrada aqui e no ledger do índice, sem edição do PRD (vale §14 + brain + §16 como autorização de abertura).

## 11. Perguntas abertas

| ID | Pergunta | Dono | Prazo |
|---|---|---|---|
| Q-01 | Spike S-I1: sob `SET LOCAL ROLE control_plane_app_role` em fixture descartável, as réplicas de resolve/quota/record/cancel produzem exatamente as linhas do legado (contagem, ator, reason), quais grants mínimos sobre `auth.users`/`admin_audit`/`profiles` são necessários, e `auth.uid()` nulo não quebra nenhum produtor de trilha por trigger nesses caminhos (P-I1/P-I5, P-E2 de topologia)? Se nenhum canal SQL lê `auth.users`, a híbrida REST de D-04/B volta como redesenho, nunca como fail-open | engineer | antes de fechar grants/custo na SPEC |
| Q-02 | Spike S-I2: o provider de Auth escolhido, com `service_role` confinado ao backend, expõe convite por e-mail sem senha e delete com não-encontrado distinguível (P-I3), e o convite novo cria `profiles` no mesmo catálogo onde o record roda (P-I2)? Até lá, a paridade convite->profiles->record é premissa, não fato | engineer | dentro da fatia, antes de afirmar paridade do POST |
| Q-03 | Spike S-I3: o throttle de 10/min/IP pré-auth no Nest, atrás do IP/proxy do staging, reproduz a fonte da borda (`x-forwarded-for[0]`/`x-real-ip`) e não conta o DELETE (P-I4)? E S-I4: o retry pós-cancel-parcial sob a semântica de §4 linha 4 termina com usuário fora do Auth e exatamente 1 trilha de cancelamento? | engineer | dentro da fatia, antes do aceite de throttle/retry |
| Q-04 | Mapa de erros fino que o HITL de D-04 não fechou: a cota esgotada dentro do record vira 429 nomeado (mais fiel ao rótulo SQL) ou 500 (paridade com o achatamento da borda, RESEARCH §2.3.5)? Alvo vinculado no DELETE vira 409 (precedente da fatia 3, mais forte que o 500 achatado)? Falha do provider ao convidar vira 502 ou 500? Os dois 429 (throttle vs cota) têm código único ou distinto, e o `Retry-After` da cota é piso de 60s ou calculado da janela? | engineer + humano | antes da SPEC fechar o contrato v1 |
| Q-05 | Destino da rota só-trilha `POST /admin/writes/invite-cancellations` da fatia 3 depois que o botão migra: fica viva sem consumidor no caminho, é aposentada, ou ganha outro consumidor — em qual fatia e com qual HITL? E quem revisa o texto de consequência do diálogo de confirmação do botão, que hoje descreve cancelar e passará a excluir a conta? | humano (+ ux-designer para o texto) | destino: fatia própria registrada; texto: antes do cutover do botão |
| Q-06 | Fixture de paridade/golden e roteiro de smoke convidar/excluir (D-06 BLOQUEADO, incl. matriz 2 donos e prova sem UI de convidar)? Quem produz a fixture de baseline e quando? | qa-engineer + humano | antes do fechamento da fatia |
| Q-07 | Release alvo e janela operacional do smoke (D-07)? | humano | antes do fechamento |
| Q-08 | Executar E2 para permitir qualquer afirmação de isolamento em produção, e qual a topologia/grants de staging para `service_role` e leitura de `auth.users` (P-E2)? | humano + ops | fora desta fatia; 0 afirmação até lá |
| Q-09 | Gerar `SPEC.md` e `TASKS.md` no diretório do ADR para `unit: adr` com `in-progress`, e reconciliar a redação do §16 com §14/brain? | sdd-compiler; redação: product-manager | antes do gate ADR-01 e do merge |
| Q-10 | Revisar este rascunho e promover `status` por aprovação técnica humana observável? | arquiteto decisor / humano | antes do merge |

## 12. More Information

Tabela decisão -> fonte (busca literal do pedido no brain + leitura integral dos hits que sustentam a decisão; snippet não é fonte):

| Decisão | Camada/escopo/caminho |
|---|---|
| D-02..D-05 decididas por HITL em 2026-12-15; D-06 BLOQUEADO; S-I2/P-E2 como premissas; origem RESEARCH 377 linhas | `regras/projetos/atlas-financeiro/control-plane-admin-invite-decisoes` |
| Escopo da fatia 5: sem consumidor de frontend, cancel da fatia 3 só-trilha, fora produção/`supabase/` | `regras/projetos/atlas-financeiro/control-plane-admin-invite-ciclo` |
| Fronteira modular herdada (domain puro, public, port só externo, v1 como ACL, reserva B) | Fatias 1–4: `ADR-001 auth-borda`, `ADR-001 reads-borda`, `ADR-001 writes-borda`, `ADR-001 edge-auth-borda`; brain `arquitetura/projetos/atlas-financeiro/control-plane-arquitetura-java-ready` |
| Forma e campos do ADR | `.agents/skills/adr-authoring/assets/adr-template.md`; `.agents/skills/adr-authoring/scripts/check-adr.mjs` |
| Convenção local de 15 seções e ledger | `.spec/prd/control-plane-admin-writes-nest/ADR-INDEX.md`; `.spec/prd/control-plane-admin-writes-nest/ADRs/ADR-001-writes-borda/ADR.md` |

Divergências do RESEARCH registradas (não silenciosas): o `false` do cancel tem duas semânticas — 200 com sucesso na fatia 3 (a tela nem inspeciona o booleano) vs 500 `invite-failed` sem delete na borda; o DELETE "idempotente" do ADR-006 não é mais o vigente pós-`0081` (sem pendência vira 500, e o retry pós-cancel-parcial nunca chega ao delete) — D-03 o corrige por continuação só-delete, divergência declarada em §4 linha 4 e DV-06; a cota tem dois produtores de 429 com rótulos que a borda achata (pré-check 429 vs interno do record virando 500) — destino segue em Q-04, não resolvido por inferência; o precedente do cliente resolve via REST mas é fail-open (diferente do fail-closed da borda); o gate da borda não checa papel `super_admin` (quem barrava era `is_admin()` dentro das RPCs) — no Nest o guard concentra as camadas; o cabeçalho do PRD diz §16 pending mas o §16 registra aprovado (vale o §16); o "botão oculto" não existe como elemento (a UI nunca foi fiada); spikes S-I1..S-I4 não executados; D-06 golden BLOQUEADO; E2 aberto.

Fontes externas: nenhuma recomendação nova de biblioteca, API ou padrão é feita neste ADR — o stack (Nest, Zod, `pg`, throttle em memória no padrão `LoginThrottle`) já está instalado no destino, e a direção Java foi ratificada nas fatias 1–4. O parecer registra apenas proveniência, não recomendação (RESEARCH §13, sem URL nova afirmada como adoção): onde não há fonte local, está rotulado premissa — capacidade invite/delete do provider de Auth (P-I2/P-I3, alvo de S-I2), canal de leitura de `auth.users` (P-I1/P-E2, alvo de S-I1) e fonte de IP em staging (P-I4, alvo de S-I3). Nenhum DSN, URL, provedor, grant de produção ou número de paridade é inventado.

Limitações declaradas: handoff sem instância preenchida separada; `check-adr.mjs` verifica só forma; `runPrdChecks` é checagem estrutural, não prova de gate semântico; spikes S-I1..S-I4 propostos e não executados; nenhum teste, smoke, spike, branch, commit, PR, merge ou escrita em Jira é reivindicado.

## 13. Segurança, dados e DDL

Dono exclusivamente de `Principal.sub` via `AuthGuard`; nenhum `user_id`, `sub` ou `p_actor` entra no request como dono — o POST leva só o e-mail e o DELETE só o identificador do alvo. `strictObject` rejeita campo extra nomeando-o. Autorização só no guard (`super_admin` + MFA da sessão), sem `AllowMfaPending` nas duas rotas; o ator passado ao adapter (`p_actor`) é o `Principal.sub` já autorizado, nunca dado do payload — forjar claims Supabase (`auth.uid()`/`is_admin()` de `0078`/`0081`) no adapter está expressamente fora (alternativa C de D-04 descartada). O atalho legado que tratava papel `service_role` como `aal2` (`core.ts:44-50`) não é portado: segredo de serviço jamais confere autorização de operador.

Segredo confinado: `service_role` vive só no backend do control-plane, dentro do adapter que chama o port de Auth (invite/delete) — nunca no frontend, bundle, log ou mensagem de erro. Erro é sempre rótulo nomeado do módulo, sem e-mail, token, `sub`, segredo ou detalhe do provedor, nos moldes do log de borda (`request_id` + `ok`, `index.ts:115-117`). A resolução devolve só UUID a quem decide dentro do backend, filtra soft-deleted e não filtra banidos (`0080:84-89`); o e-mail de entrada nunca aparece em retorno, trilha ou log. Trilha: `tenant_onboard_invite_requested` e `tenant_onboard_invite_cancelled` em `admin_audit` com ator `p_actor` e reason constante sem PII (`0078:219-220`; `0081:96-97`) — um produtor por fato enquanto a rota só-trilha da fatia 3 viver, com a mesma chave de lock por alvo nos dois caminhos (R-I2).

Dados sensíveis por construção: o e-mail do convidado é dado pessoal que transita só entre request autenticado, resolução server-side e provider de Auth — nunca para a lista de pendentes (que mostra id mascarado, data, idade e estado, `internal-tenants-page.tsx:400-410`) nem para a trilha. A cota é contagem derivada da trilha do ator (`0078:107-120`); cancelar não devolve cota. Excluir o usuário no Auth é destrutivo no provedor, por isso o gate é RPC-primeiro: sem cancelamento autorizado e sem ausência de vínculo, 0 delete — o cascade `profiles`/`tenant_members` que o delete dispararia é exatamente o perigo que a guarda de `0081` bloqueia.

DDL: nenhuma função nova em `control_plane` e nenhuma migration legada (`0077`, `0078`, `0080`, `0081`) editada — reserva B, como nas fatias 2–4. Réplicas rodam sob `SET LOCAL ROLE control_plane_app_role` em transação (`control-plane-app-role.ts:10-31`); grants mínimos por tabela são artefato da SPEC/implementação, condicionados ao spike S-I1 — nenhum DSN, grant de produção ou credencial é inventado aqui. Se S-I1/S-I2 provarem que a topologia exige canal ou grant além do aprovado em D-04, isso é desvio novo — não consequência silenciosa.

E2 permanece aberto: staging local isolado, e-mails e contas descartáveis, limpeza ao final, 0 afirmação de isolamento em produção. Este ADR não escreve policy, grant ou config de produção e não reivindica resultado de teste, spike ou smoke.

## 14. Rollback

Da decisão, antes do HITL: remover a linha 1 de `ADR-INDEX.md` e este diretório; nenhum código, migration, config, estado, branch, commit, PR, merge ou Jira foi tocado.

Da fatia, após implementação: rollback aditivo — desativar os dois endpoints novos, devolver o botão de cancelar à rota só-trilha da fatia 3 e manter a Edge Function `admin-invite-user` intacta pelo período de transição; não apagar `supabase/` antes de 0 referências fora desta fatia; sem `DROP`, `DELETE` em massa, backfill ou corte de dados. Sinais de aborto (PRD §2): divergência de efeito final, retorno, rótulo ou trilha contra a borda e os corpos vigentes; convite sem registro ou registro sem convite fora da compensação legada provada; exclusão de alvo vinculado ou delete no Auth sem cancelamento autorizado prévio; 401/403 para `super_admin` autenticado com MFA ou 200 para não-`super_admin`/MFA pendente; erro ou log com e-mail, token ou detalhe do provedor; `service_role` fora do backend; chamada remanescente à Edge Function em caminho migrado. Prazo: imediato, durante o smoke de fechamento, antes do PR.

Reverter não apaga trilhas já gravadas com `p_actor` nem desfaz convites/exclusões já feitos no Auth pelo caminho novo — não há undo transacional entre PG e provedor, e qualquer reconciliação é ato operacional nomeado, fora desta decisão.

## 15. Handoff

Objetivo: registrar a decisão arquitetural da fatia 5 (`control-plane-admin-invite-nest`, AF-12) — convite e exclusão do usuário convidado no control-plane Nest, fechando a última Edge Function do control plane. Decisões congeladas: D-02 só backend+contrato, sem UI de convidar nesta fatia; D-03 DELETE em endpoint próprio cancel+delete (trilha `p_actor` + delete no Auth via port), botão atual migrado para ele, rota só-trilha da fatia 3 legada e declarada e retry pós-cancel-parcial completando só o delete sem duplicar trilha; D-04 reserva B no adapter TS (resolve/record/cota com `p_actor` e locks) com port Auth de `service_role` confinado ao backend, híbrida REST e RPCs `public` com claims descartadas; D-05 guards `super_admin`+MFA por rota e throttle em memória 10/min/IP pré-auth só no POST. Origem: PRD §14/§16, RESEARCH (377 linhas), brain e Jira `AF-12`.

Paramos em ADR + índice; sem `SPEC.md`, `TASKS.md`, código, migration, branch, commit, PR, merge ou escrita em Jira. Pendências: spikes S-I1..S-I4, com S-I2 antes de afirmar paridade convite->profiles->record (Q-01..Q-03); mapa de erros fino dos dois 429 e da cota-do-record (Q-04); destino da rota só-trilha legado e texto de consequência do botão (Q-05); golden/smoke D-06 (Q-06); release D-07 (Q-07); E2/topologia P-E2 (Q-08); SPEC/TASKS e redação do §16 (Q-09); revisão humana (Q-10). Divergências registradas no ledger e em §4/§10/§12: `false` do cancel com duas semânticas (200 na fatia 3 vs 500 na borda), DELETE "idempotente" quebrado pós-0081 corrigido no retry por D-03, cota com 2 rótulos achatados, gate da borda sem checar papel (a RPC barrava), spikes não executados, D-06 BLOQUEADO, E2 aberto. Próximos passos: humano revisar e aprovar este ADR; `sdd-compiler` produzir SPEC/TASKS; engenharia executar S-I1/S-I2 e implementar com a matriz de prova em PG/Auth real local + smoke de API com leitura na tela existente. Nenhuma aprovação automática.
