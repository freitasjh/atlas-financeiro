# VERIFY — ADR-002: Big-bang `src/` → `frontend/`, Supabase como dívida explícita

> **Veredito: BLOQUEADO — NÃO APROVADO.** ADR-INDEX segue com `status: in-progress`
> e `merge: —`. Commit/merge do harness, suíte verde e 60/126 checkboxes **não** aprovam o ADR.

**Data:** 2026-11-27/29 · batch 5 em 2026-11-29
**gitSha da evidência:** `9968033998896d2d5db264865db150c0effb7f04` — ancestral confirmado em `origin/develop@750105b` (merge da PR #8); árvore já suja antes do batch, declarada no REPORT.
**REPORT vigente:** `harness/frontend-migracao-h6.json` — `PARTIAL-60-126-BLOCKED-H6`, schema válido (`reportSchemaViolations: []`), `selfReported: true`.
**Matriz de rastreabilidade:** `harness/frontend-migracao-task-evidence.json` — 126 entradas, **60 `proven` / 65 `not_proven` / 1 `n/a`** (correção do QA em `2026-12-03`: 17 promoções do batch 5 demovidas após restauração do `TODO-FE-07` em `ShowcaseTabs.tsx:93`).
**Evidência H3:** `harness/h3-frontend-migracao-batch5/summary.json` — browser real (browse/Chrome 154), duas viewport, console/network capturados, screenshots e hashes; bundle padrão reprovado, bundle com env de mock controlado aprovado.
**Histórico preservado:** override `H1H2-frontend-migracao-suite-vermelha` e débito `gate-write-scope-toRepoRelative-missing` registrados; este último resolvido.

## 1. Estado da suíte (comandos de `harness.config.json`)

| Comando | exit | Resultado |
|---|---|---|
| `npm run test:gate && npm run build && npm run typecheck` (`commands.suiteFull`, config:14) | **0** | Gate 14/14; build e typecheck exit 0; `durationMs` 27414; `stdoutHash sha256:5e43afcc...` (medição QA, batch 5) |
| `npm run test:gate` | **0** | `tests 14 / pass 14 / fail 0 / skipped 0` |
| `npm run build` | 0 | Avisos não bloqueantes: chunks > 500 kB, placeholder em `dist/_headers` |
| `npm run typecheck` | 0 | Sem diagnóstico |
| `npm run test:run` (`commands.unit`, config:15, fora da `suiteFull`) | **0** | `Test Files 256/256`, `Tests 1759/1759`, 0 falhas; `durationMs` 68858; `stdoutHash sha256:b9d25427...` |

Contraprova do orquestrador (baseline anterior e medição própria do batch 5): `suiteFull` e `test:run` reexecutados com exit 0 e mesmas contagens; nenhuma divergência. As 2 falhas NFR anteriores permanecem resolvidas sem enfraquecimento de asserção.

## 2. Checkboxes e rastreabilidade

`TASKS.md`: **60 `[x]` / 66 `[ ]`** (126 ocorrências) após demover os 17 itens `0 TODO.`; TASKS.md no disco ainda marcava 77/49 até a edição do orquestrador.

- 60 `proven` — evidência individual (`arquivo:linha`, SHA de commit ou comando com exit code), incluindo as 2 promoções do batch 1; as 17 do batch 5 foram demovidas em 2026-12-03.
- 65 `not_proven` — permanecem abertos: 33 itens TDD-FIRST sem ordem temporal rastreável (commit squashed `a90377f`), 15 com evidência ausente/contrária e 17 demovidos por `TODO-FE-07` restaurado em `ShowcaseTabs.tsx:93`.
- 1 `n/a` — `TASKS.md:79` ("nenhum redesenho de tela"), dependente de comparação visual; H3 não fecha essa dimensão.

Promoções do batch 5 (critério: `task_id` + `checkbox_text` + medição individual, não número de linha isolado):

~~Itens `0 TODO.` das linhas 80, 95, 110, 125, 140, 155, 170, 185, 200, 215, 230, 245, 260, 275, 290, 305 e 320 (BIGBANG-01..17).~~ **SUPERSEDIDO em 2026-12-03:** o `TODO-FE-07` foi restaurado em `frontend/src/modules/landing/components/ShowcaseTabs.tsx:93`; `grep -rn 'TODO-FE-07' frontend/src` => 1 hit. As 17 promoções foram revertidas para `not_proven` (`recheckBatch6`).

Reconciliação anterior preservada: `TASKS.md:125` ("teste antes do módulo", BIGBANG-04) foi reclassificado de `proven` para `not_proven` por ordem TDD não rastreável; nenhum item foi marcado por inferência de suíte verde.

Parecer sobre a marcação: `APPROVED_WITH_CARRYOVERS` (batch 2) + saneamento parcial do batch 5; `can_promote_to_merged: false`.

## 3. Matriz H1–H6

| Portão | Estado | Evidência |
|---|---|---|
| H1 | ✅ GREEN | `commands.suiteFull` exit 0 medido por QA e orquestrador |
| H2 | ✅ GREEN | Gate 14/14 e `test:run` 1759/1759 |
| H3 | ⚠️ PARCIAL | Browser real executado: bundle padrão reprovado (pageerror + tela em branco); bundle com env de mock controlado passou em 1280 e 375 com console 0 `[ERROR]`/`[WARN]` e network 0 4xx/5xx. `harness.config.json` segue sem chave `e2e` |
| H4 | ⚠️ PARCIAL | Suítes verdes; UI verificada apenas com build de mock controlado |
| H5 | ✅ OK-escopo | Porta 4173 encerrada por `lsof -ti :4173` + verificação de dono + `kill` por PID nas duas rodadas; 0 abas de browser; nenhum comando de encerramento em massa (SPEC I7) |
| H6 | 🔴 BLOQUEADO | `evaluation.h6` = `BLOQUEADO-NAO-APROVADO`; 66 checkboxes abertos, 65 itens sem evidência, H3 parcial; VERIFY não aprovado |

## 4. Dimensões do VERIFY

| Dimensão | Veredito | Justificativa |
|---|---|---|
| Completeness | ❌ FAIL | 60/126 marcados (66 abertos); RF-12 e gate P3 #9 seguem sem evidência integral por task (`BIGBANG-12:245` e `BIGBANG-14:275` agora também demovidos); 47,6% < 80% de P6. |
| Correctness | ✅ OK-escopo | Suíte canônica e `test:run` verdes; `toRepoRelative` restaurado e diff de paths protegidos vazio; varredura TODO refutada (1 hit: `ShowcaseTabs.tsx:93`); pageerror do bundle padrão com placeholder Supabase registrado como dívida aberta. |
| Coherence | ⚠️ PARCIAL | Nenhum merge de ADR inventado. `harness_status`/`code_review_status` em `workflow-state.json` pertencem ao ciclo `auth-sessao-cliente`; o parecer do `code-reviewer` (passed, 0 críticos) não foi gravado como âncora B de runtime. `evaluation.h6` e a matriz são a cláusula vigente; campos legados do REPORT atualizados para 60/66 (matriz 60/65/1) em 2026-12-03. |

## 5. Carry-overs 🔵 — preservados, não promovidos

- Supabase/Edge segue como alvo de dados no frontend migrado; não é isolamento verificado.
- `BLOQUEANTE-EMISSÃO`, `BLOQUEANTE-ENDPOINT` e F4 permanecem abertos.
- 66 checkboxes abertos (65 `not_proven` + 1 `n/a`), com causas documentadas na matriz.
- `TODO-FE-07`: **restaurado** em `ShowcaseTabs.tsx:93` (2026-12-03); varredura do batch 5 (0 hits) não é reprodutível. Dívida reaberta.
- **Dívida H3/config:** `harness.config.json` não foi alterado. A escrita da chave `e2e` (e de `mcp.required: ["browse"]`) foi negada pelo runtime PreToolUse com `protected-path-write` para o papel `qa-engineer`, embora a exceção humana tenha sido relatada pela delegação. Mecanismo observado: hook runtime — não CI/pre-commit (nenhum commit neste batch). Trailer proposto para o commit futuro, quando aplicado por ator autorizado/HITL: `Harness-Gate-Change: saneamento TODO-FE-07 + H3 ADR-002 (autorizacao humana 2026-11-29)`.
- **Dívida de build:** bundle padrão (sem `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY` reais) gera `pageerror` e `#root` vazio na rota pública `#/landing`; as medições verdes de H3 usaram build controlado com `https://qa-mock.invalid` + anon key de mock, somente em `dist/`.
- Trilha TDD ausente: teste e implementação entraram juntos no commit squashed `a90377f`; 33 itens seguem sem ordem temporal rastreável.
- Rastreabilidade não versionada: matriz e REPORT vivem em `harness/` (`.gitignore:20`) e `TASKS.md` em `.spec/` (`.gitignore:17`); `VERIFY.md` é o único arquivo rastreado neste diretório. Contagens foram feitas por leitura direta, não por `git diff`.
- Avisos de build: chunks > 500 kB e placeholder em `dist/_headers`.
- Brain MCP indisponível; nada registrado (`brainStore: []`); débito em `workflow-state.json`.

## 6. Condição para aprovação futura

1. Evidência nova para os 65 `not_proven` — em especial trilha histórica separando teste de implementação e reconciliação dos itens com evidência contrária. `n/a` depende de comparação visual/H3.
2. Aplicar a menor alteração de config por ator autorizado/HITL (chave `e2e` com `baseUrl`/`steps`/`browserRequired`/`skipPolicy` e `mcp.required: ["browse"]`) com o trailer proposto, e corrigir o build para que a rota pública não dependa de env de mock.
3. Somente então reavaliar `ADR-INDEX.md`, este VERIFY e o fechamento P6 — com aprovação humana de merge. 60/126 (47,6%) está abaixo do mínimo de 80% de P6.

> **Progresso:** 60/126 checkboxes com evidência · H1 ✅ · H2 ✅ · H3 ⚠️ parcial · H4 ⚠️ parcial · H5 ✅ · H6 🔴 bloqueado
> **Dependências:** 66 itens abertos + config e2e + build sem placeholder + HITL. Suíte verde e 47,6% de evidência (60/126) não equivalem a aprovação do ADR.
