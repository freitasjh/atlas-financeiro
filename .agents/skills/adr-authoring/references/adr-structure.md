# Estrutura do ADR rico

Use quando estiver preenchendo o template. Um campo que não muda a decisão do
leitor não entra.

## Campos obrigatórios e o que responder

| Campo | Pergunta que ele responde |
|---|---|
| `title` | Qual decisão foi tomada, em poucas palavras? |
| `status` | Qual é o estado atual: proposed/rejected/accepted/deprecated/superseded? |
| `date`, `decision-makers`, `consulted`, `informed`, `confidence` | Quem decidiu, quem foi ouvido, quando e com que certeza? |
| `Context and Problem Statement` | Quais forças e restrições tornaram a decisão necessária? |
| `Decision Drivers` | Quais critérios pesaram na escolha? |
| `Considered Options` | Quais caminhos foram realmente comparados? |
| `Decision Outcome` | O que foi escolhido e por quê? |
| `Consequences` | O que melhora e o que piora depois da escolha? |
| `Confirmation` | Como alguém prova que a implementação seguiu a decisão? |
| `Pros and Cons of the Options` | Por que cada alternativa venceu ou perdeu? |
| `PRD trace + Development implications` | De onde veio e o que o desenvolvimento deve respeitar? |

`More Information` é opcional: serve para evidência, acordo de time, quando
revisar e links para decisões ou docs relacionados. Não é depósito de spec.

## Regras de redação

- Contexto em linguagem neutra: fatos e tensões, não defesa da solução escolhida.
- Decisão em voz ativa e completa. "Adotamos X porque Y" é melhor que "X foi considerado".
- Uma consequência ruim por decisão é obrigatória quando existe. Esconder
  custo destrói o valor do registro.
- Uma opção descartada sem motivo é ruído. Se só uma era viável, escreva a
  restrição que eliminou as outras.
- Confirmação é observável: teste automatizado, review, checagem de catálogo
  ou inspeção de contrato. "Acompanhar depois" não é confirmação.
- Se houver mais design do que cabe no ADR, linkue; o registro precisa
  permanecer standalone e factual.

## Formatos relacionados

| Formato | Uso |
|---|---|
| Nygard | Contexto, decisão, status, consequências; um registro por decisão, numerado e imutável |
| MADR 4.0.0 | Acrescenta drivers, opções, prós/contras, decisores e confirmação |
| Y-statement | Frase curta: contexto, preocupação, opção, qualidade ganha, custo aceito |

Escolha MADR 4.0.0 como base quando o destino não tiver convenção. Respeite o
formato do destino quando ele existir; coerência de índice vale mais que
beleza de template.

## Bases

- https://www.cognitect.com/blog/2011/11/15/documenting-architecture-decisions
- https://adr.github.io/madr/ — MADR 4.0.0
- https://adr.github.io/adr-templates/
- https://learn.microsoft.com/en-us/azure/well-architected/architect-role/architecture-decision-record

Consultadas em 2026-11-27.
