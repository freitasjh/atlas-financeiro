---
name: harness-adr
description: "Skill canônica do ADR: indice, decisao, unit, branch/PR e cerimonia de merge. Use apos PRD aprovado ou para decisao arquitetural isolada."
---

# Harness ADR

Dona de ADR-INDEX.md e ADR.md. sdd-architecture-board e a lente de qualidade da decisao; sdd-compiler produz SPEC/TASKS/VERIFY/archive.
`adr-authoring` e detalhe de conteudo (A1..A9 como checklist semantico, nao gate): o rascunho sai com `status: proposed` e a linha do indice com `todo`; `check-adr.mjs` verifica apenas forma. Esta skill nao troca de dono nem edita ADR aceito.

## Quando usar
Decisao arquitetural, criacao ou atualizacao de ADR, unit adr/legacy, branch e PR por ADR.

## Entradas
PRD com §16 aprovado, RESEARCH com parecer tecnico anexo, decisao, `depende-de`, `Interface congelada`, handoff de `product-discovery-prd/assets/adr-handoff.md`.

## Saidas
Linha do ADR-INDEX com order, id, title, status, depends_on, dir, branch, merge, unit; ADR.md com decisao e consequencias.

## Portoes
ADR-01/ADR-02 no suite; 1 ADR = 1 branch = 1 PR = 1 revisao humana; merge humano. ADR decision-only usa unit legacy e status todo.

## Referencias
sdd-architecture-board, sdd-compiler, harness-prd, workflow.md (stub).
