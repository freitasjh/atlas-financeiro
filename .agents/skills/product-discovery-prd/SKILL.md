---
name: product-discovery-prd
description: "Conduz descoberta de produto e escreve ou revisa PRDs com evidência, premissas testáveis, métricas e escopo explícito; prepara o handoff de decisões técnicas para ADR. Use quando o pedido envolver PRD, discovery, oportunidades de cliente ou requisitos de produto. Não substitui a escrita de ADRs nem decide aprovação."
---

# Product Discovery → PRD

O artefato é um PRD cujas afirmações podem ser rastreadas até o que o usuário
disse, ao que foi observado, ou ao que ficou marcado como premissa. Documento
bonito com inferência disfarçada de fato é falha.

## Quando usar

- Escrever ou revisar PRD; transformar ideia vaga em problema e requisitos.
- Conduzir descoberta de produto; organizar oportunidades, premissas e testes.
- Preparar decisão técnica para ADR a partir de um PRD.

Não usar para escrever o ADR final, decidir quem aprova no time, executar
entrevistas reais ou gerar código. Se a demanda for mudança de código, use o
gate de mudança do projeto antes desta skill.

## Regra de ouro

Separe `afirmado pelo usuário`, `observado com fonte e data` e `inferido`.
O que foi deduzido continua inferido até confirmação; nunca entra no PRD como
fato. Campo sem resposta vai para perguntas abertas com dono, nunca para
`TBD` silencioso. Se faltar resultado desejado ou cliente afetado, pare e
pergunte antes de preencher o template.

## Etapa 0 — contexto antes de escrever

1. Se houver brain no ambiente, faça `brain_search` com o pedido literal
   (`top_k=10`, sem filtro) e leia integralmente os hits que sustentam decisão.
   Repita com filtros de camada/escopo e o contraponto global. Sem brain,
   declare a limitação e siga com fatos observáveis.
2. Sonda somente leitura: instruções do projeto, docs, PRDs/ADRs existentes e
   fontes que o usuário apontou. Nada é escrito nesta etapa.
3. Monte o ledger: `afirmado | inferido | fonte | falta saber`.
4. Se já existir PRD/ADR no destino, compare com as fontes. Se estiver
   consistente, verifique e aceite; regrave apenas com inconsistência real.
5. Fato externo que pode ter mudado desde o cutoff: use `deepsearch` antes de
   afirmar. Sem ferramenta de busca, marque como inferência com alvo de
   verificação; nunca invente URL, data ou citação.

## Fases

As fases são um mapa, não um script linear. Uma premissa quebrada devolve a
decisão para outra oportunidade.

| Fase | O que produzir | Detalhe |
|---|---|---|
| 1. Discover | Resultado desejado, clientes afetados, sinais observados e árvore OST | `references/discovery-playbook.md` |
| 2. Define | Uma oportunidade-alvo, problema reescrito, premissas com categoria e teste | `references/discovery-playbook.md` |
| 3. Develop | Opções de solução, trade-offs, descartes e requisitos com ID estável | `references/prd-authoring.md` |
| 4. Deliver | Rollout, métrica, rollback e revisão pós-lançamento — sem implementar | `references/prd-authoring.md` |
| 5. PRD | Documento no template canônico, com evidência e aprovação explícitas | `assets/prd-template.md`, `references/prd-authoring.md` |
| 6. ADR | Pacote de handoff quando houver decisão arquitetural significativa | `assets/adr-handoff.md`, `references/adr-boundary.md` |

**PM × PO:** o Scrum Guide define Product Owner como responsável por maximizar
valor e gerenciar o Product Backlog, e não define o papel Product Manager.
A skill não escolhe decisor: os campos `Decisor` e `Aprovador` ficam explícitos
e são preenchidos pelo humano.

## Gates de saída

| Gate | Critério |
|---|---|
| G1 — Afirmação | Todo requisito `RF-nn` tem origem afirmada ou está marcado como inferido |
| G2 — Evidência | Toda oportunidade cita fonte com data; ausência vira pergunta aberta |
| G3 — Premissa | Toda premissa crítica tem categoria, teste e critério de parada |
| G4 — Sucesso | Há métrica observável e sinal de rollback |
| G5 — Fronteira | Fora de escopo não está vazio e não contradiz requisito |
| G6 — ADR | Todo desvio do PRD tem aprovação registrada e guarda definida |
| G7 — Retomada | Artefato existente e consistente foi verificado, não reescrito |

Os gates são julgamento semântico. O validador em `scripts/check-prd.mjs` só
confere presença e forma dos campos; ele não atesta que o conteúdo é verdadeiro.

## Saída

Copie `assets/prd-template.md` para o destino e preencha sem remover seções.
Se houver candidato a ADR, copie `assets/adr-handoff.md` ao lado do PRD e
referencie o ID no PRD. Não escreva o ADR final.

Antes de declarar pronto, rode:

```bash
node scripts/check-prd.mjs CAMINHO/DO/PRD.md
```

O validador é somente leitura. `TESTING.md` lista os fixtures e as checagens
comportamentais que não podem ser automatizadas.

## Bases

- PRD e anti-padrões: https://www.atlassian.com/agile/product-management/requirements e https://www.atlassian.com/software/confluence/templates/product-requirements
- Descoberta: https://www.designcouncil.org.uk/resources/framework-for-innovation/ e https://www.producttalk.org/glossary-discovery-continuous-discovery/
- OST e premissas: https://www.producttalk.org/glossary-discovery-opportunity-solution-tree/ e https://www.producttalk.org/glossary-discovery-assumption-testing/
- Papéis: https://scrumguides.org/scrum-guide.html
- ADR: https://www.cognitect.com/blog/2011/11/15/documenting-architecture-decisions e https://adr.github.io/adr-templates/

Todas consultadas em 2026-11-27.
