# Handoff do PRD → ADR

Entrada canônica: `product-discovery-prd/assets/adr-handoff.md`. Ela nasce da
seção 8 do PRD ("Dependências, desvios e ADRs") e aponta para `RF-nn` ou seção.

## Contrato de entrada

| Campo do handoff | Uso no ADR | Se ausente |
|---|---|---|
| PRD de origem | Metadado `prd` | Pergunta aberta com dono |
| PRD §16 aprovado por humano | Rastreabilidade A1; sem aprovação, parar | Não escrever ADR |
| Seção/requisito de origem | Metadado `origin` e rastreabilidade A1 | Não escrever ADR; voltar ao PRD |
| Status `proposed` | Status inicial do ADR | Manter `proposed` de todo modo |
| Parecer técnico do engineer (status, viabilidade, riscos, premissas/HITL, fontes, reversibilidade) | Drivers, consequência ruim e confirmação | Pergunta aberta ao dono de `RESEARCH.md`; parecer não aprova |
| Decisor técnico | `decision-makers` | Pergunta aberta; ADR permanece `proposed` |
| Data | `date` | Usar data da consulta, marcada como "data do rascunho" |
| Contexto e problema | Context and Problem Statement | Pergunta aberta |
| Decisão proposta | Decision Outcome | Não escrever ADR sem decisão |
| Opções e prós/contras | Considered Options + Pros and Cons | Registrar opção única com justificativa explícita |
| Consequências | Consequences | Pergunta aberta |
| Confirmação | Confirmation | Pergunta aberta; gate A6 bloqueia saída |
| Desvio do PRD | Seção de desvio + guarda | Se houver desvio no PRD, bloquear até aprovação e guarda |
| `depende-de` + `Interface congelada` | Implicações para desenvolvimento (A9) | Pergunta aberta com dono |

No harness, `status: proposed` no ADR vira `todo` na linha real do
`ADR-INDEX.md`, escrita junto com o ADR por `harness-adr`. A1..A9 são checklist
semântico; `check-adr` verifica só presença e forma. A skill não edita índice
de outro dono nem reescreve ADR aceito: mudança vira `superseded-by`.

## Desvio não é detalhe

Se o handoff disser que a implementação não seguirá o PRD, registre o que
desvia, a restrição, quem aprovou e a guarda. Padrão local:
`regras/projetos/atlas-agenda/desvio-prd-guardado-por-teste`. A guarda pode
ser teste, review ou checagem de catálogo, mas precisa ser observável e aparecer
também em `Confirmation`.

## O que o development recebe

Além do ADR, o leitor de implementação precisa encontrar rapidamente:

- decisão e motivos em uma ou duas frases;
- o que não fazer (alternativas descartadas e consequências ruins);
- `depende-de` e implicações em contratos, dados ou interface;
- como será verificado (gate A6);
- perguntas abertas com dono e prazo.

Nada disso é passo a passo de tarefa. Detalhe de execução fica no design/spec
linkado; o ADR continua standalone. Padrão local sobre campo `depende-de`:
`arquitetura/projetos/prd-adr-pipeline/wiring-pap04-templates-pap05`.

## Fronteira de papéis

Engineer atesta viabilidade e riscos; architect decide arquitetura; humano
aprova valor. A skill não assina por nenhum deles. Padrão local:
`estudos/projetos/harness/discovery-pm-engineer-personas`.
