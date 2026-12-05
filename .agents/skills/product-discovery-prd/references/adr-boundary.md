# Fronteira PRD → ADR

Esta skill **prepara** decisões para ADR; não escreve o ADR final.

## Quando vira candidato a ADR

Mesmo quando a decisão nasceu de um requisito de produto, ela vira candidato
se afeta estrutura, dependências, interface entre times, características
não-funcionais ou técnica de construção. Caso contrário, fica registrada no
PRD como decisão de produto.

Nygard descreve ADR como registro curto e modular para decisões
arquiteturalmente significativas; MADR acrescenta opções consideradas, prós e
contras, decisores e confirmação. AWS recomenda capturar contexto,
consequências e alternativas consideradas.

## O que vai no handoff

Preencha `assets/adr-handoff.md` com: contexto e problema, decisão proposta,
opções consideradas com prós/contras, consequências positivas e negativas,
status `proposed`, decisor técnico e forma de confirmação. A confirmação pode
ser review, teste automatizado ou checagem de catálogo — ela precisa ser
observável, pois é o que impede o ADR de virar opinião arquivada.

O handoff também carrega a ponte do parecer técnico do engineer anexo em
`RESEARCH.md`: status, viabilidade, riscos, premissas/HITL, fontes (URL + data)
e reversibilidade. O parecer é insumo do arquiteto, não aprovação de ADR.

## Desvio do PRD

Desvio não é ajuste silencioso. Registre:

1. o que desvia, citando a seção ou o `RF-nn` do PRD;
2. por que a restrição técnica ou estratégica impede o caminho original;
3. quem aprovou, com data;
4. a guarda que impede reversão acidental.

Padrão local: `regras/projetos/atlas-agenda/desvio-prd-guardado-por-teste`
(registro + teste de catálogo). O campo "Confirmação" do MADR é o lugar
natural para descrever essa guarda.

## Retomada

Antes de criar ou regravar, verifique ADRs existentes. Se o registro anterior
estiver consistente com PRD e fontes, verifique e aceite; reescrever um
artefato válido arrisca regressão sem ganho. Padrão local:
`sessoes/atlas-agenda/2026-10-16-plan-adrs-resume-idempotente`.

Quando a skill passa a ter consumidor, a interface precisa declarar qual
artefato **não** é dela; lição de
`arquitetura/projetos/arquitetura/projetos/harness/adr-003-agente-planner`.

## Bases

- https://www.cognitect.com/blog/2011/11/15/documenting-architecture-decisions
- https://adr.github.io/adr-templates/ e https://raw.githubusercontent.com/adr/madr/4.0.0/template/adr-template.md
- https://docs.aws.amazon.com/prescriptive-guidance/latest/database-decomposition/best-practices.html

Consultadas em 2026-11-27.
