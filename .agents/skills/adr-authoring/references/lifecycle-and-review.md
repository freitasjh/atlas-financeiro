# Ciclo de vida e revisão

## Status

`proposed` é o estado de saída da skill. `accepted`, `rejected`,
`deprecated` e `superseded by ADR-nnnn` só entram com evento observável
(aprovação, decisão de mudança). Nunca transforme rascunho em aceito para
"fechar" documento [D3][D5].

Registre `confidence` explicitamente. Decisão com baixa confiança não é
inválida: ela sinaliza ao futuro que vale reconsiderar quando o contexto mudar
[D5].

## Append-only

Log de decisões é append-only. Não edite registro aceito: escreva um novo ADR,
vincule o anterior como `superseded by ADR-nnnn` e preserve a história. Isso
preserva o "por quê" da mudança de direção [D1][D5].

Antes de criar, verifique se já existe registro consistente para a mesma
decisão. Se existir, verifique e aceite; regravar artefato válido é regressão
sem ganho. Padrão local:
`sessoes/atlas-agenda/2026-10-16-plan-adrs-resume-idempotente`.

## Numeração, índice e pastas

- Siga a convenção do destino. Sem convenção: `docs/decisions/ADR-NNNN-slug.md`,
  número sequencial e monotônico, nunca reutilizado [D1][D2].
- Se houver `ADR-INDEX.md`, adicione a linha real junto com o ADR. Índice
  vazio reprova gate local ADR-02; não instrua "crie vazio e apague depois".
  Padrão local: `arquitetura/projetos/prd-adr-pipeline/correcao-iter2-pap04-pap05`.
- Uma decisão por arquivo. Fases diferentes viram ADRs diferentes [D1][D5].
- Quando o fluxo de destino usar um commit por ADR, mantenha o isolamento;
  padrão local: `regras/projetos/encadeamento-adrs-commits-isolados`.

## Anti-padrões

| Anti-padrão | Correção |
|---|---|
| ADR longo demais | Registro curto; link para design suplementar |
| Sem alternativas | Pelo menos uma opção descartada com motivo |
| Só consequência boa | Listar custo e risco aceito |
| Confirmação vaga | Review, teste ou checagem observável |
| Status aceito por padrão | Manter `proposed` até aprovação |
| Edição de registro antigo | Novo ADR que supersede e linka |
| Decisão de produto disfarçada de arquitetura | Devolver para o PRD |

## Checklist de revisão antes de entregar

1. A decisão é significativa e difícil de reverter? (A2)
2. Dá para identificar PRD, handoff e `RF-nn`/seção de origem? (A1)
3. Contexto e drivers explicam a escolha sem defender o resultado? (A3)
4. Alternativas e motivos de descarte estão presentes? (A4)
5. Consequências ruins e boas estão presentes? (A5)
6. Confirmação pode ser executada por alguém de fora? (A6)
7. Status/decisor/data/confiança estão explícitos e não auto-aprovados? (A7)
8. Nenhum registro aceito foi reescrito? (A8)
9. Desenvolvimento encontra implicações e dependências sem ler uma spec longa? (A9)

## Bases

- https://www.cognitect.com/blog/2011/11/15/documenting-architecture-decisions
- https://adr.github.io/madr/
- https://learn.microsoft.com/en-us/azure/well-architected/architect-role/architecture-decision-record

Consultadas em 2026-11-27.
