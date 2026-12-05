---
name: harness-prd
description: "Skill canônica do PRD: requisitos, RESEARCH, parecer tecnico anexo e aprovacao humana. Use na fase Discovery de uma feature."
---

# Harness PRD

`product-manager` é dono exclusivo de PRD.md em .spec/prd/{prd-id}/; §16 é a única aprovacao humana. `engineer` é dono de RESEARCH.md e entrega parecer técnico anexo (status, viabilidade, riscos, premissas, fonte, HITL): não edita PRD/ADR/SPEC/TASKS e não aprova.

Método de discovery, gates G1..G7 e `check-prd` pertencem à skill `product-discovery-prd`; esta skill detém somente o contrato de artefato/gate.

## Quando usar
Feature nova, escopo de produto, requisitos, riscos, aprovacao humana.

## Entradas
PICCO, evidencia local de codebase-analysis, fontes externas de deepsearch, estado do projeto.

## Saidas
PRD.md com 16 secoes, ledger de premissas, evidencia e bloco 16 preenchido; RESEARCH.md com pelo menos 2 alternativas, risco/custo/reversibilidade, spike timeboxed quando necessário e parecer técnico anexo; ADR-INDEX criado somente apos aprovacao em §16.

## Portoes
PRD-01 verifica 7 secoes obrigatorias. Aprovacao humana e requisito. Nao criar ADR antes do bloco 16.

## Referencias
sdd-compiler, harness-adr, sdd-feedback, feature-status-dashboard.
