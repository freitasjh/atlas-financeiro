---
name: adr-authoring
description: "Gera e revisa Architecture Decision Records (ADRs) ricos a partir do handoff de um PRD, com opções consideradas, consequências, confirmação e rastreabilidade para desenvolvimento. Use quando o pedido envolver ADR, decisão arquitetural, handoff de PRD ou registro de decisão técnica. Não aprova decisões, não escreve código e não substitui a convenção de ADR do repositório de destino."
---

# Autoria de ADR

Um ADR é registro curto e factual de **uma** decisão arquitetural: por que
ela existe, o que foi descartado, o que se aceita de ruim e como confirmar que
a implementação seguiu o decidido. Riqueza aqui é rastreabilidade e
verificabilidade, não volume.

## Quando usar

- Transformar `.agents/skills/product-discovery-prd/assets/adr-handoff.md` do PRD em ADR final, com §16 aprovado.
- Escrever ou revisar ADR a partir de decisão técnica explícita.
- Preparar registro de decisão para revisão de arquitetura e desenvolvimento.

Não usar para escrever PRD, substituir projeto técnico detalhado, gerar código
ou aprovar decisão. Quem decide arquitetura é arquiteto/decisor técnico
nomeado; engenharia atesta viabilidade e riscos; aprovação é evento humano
registrado.

## Regra de ouro

Uma decisão por registro. `status` começa em `proposed`; nunca mude para
`accepted` sem aprovação observável. Registro `accepted` não é editado: se a
decisão mudar, escreva outro ADR e vincule o anterior como `superseded by`.
Falta de informação vira pergunta aberta com dono — nunca opção, citação ou
aprovação inventada.

## Etapa 0 — entrada e convenção local

1. Se houver brain, faça `brain_search` com o pedido literal e leia os hits
   que sustentam a decisão. Sem brain, declare a limitação.
2. Leia o handoff do PRD e a seção/requisito de origem. A entrada canônica é
   `.agents/skills/product-discovery-prd/assets/adr-handoff.md`; o PRD precisa
   ter §16 aprovado por humano e citar `RF-nn` ou seção na seção 8.
   O parecer técnico anexo do engineer (status, viabilidade, riscos,
   premissas/HITL, fontes, reversibilidade) é insumo obrigatório, não aprovação.
3. Sonda somente leitura: ADRs existentes, `ADR-INDEX.md`, convenção de
   numeração/pasta e formato de cabeçalho. Siga a convenção do destino; na
   ausência dela, use `docs/decisions/ADR-NNNN-<slug>.md` (MADR).
4. Se já existir ADR para a mesma decisão e ela estiver consistente com o
   handoff, verifique e aceite; reescreva só com inconsistência real.
5. Fato externo versionado (API, lib, versão) que vai virar código: use
   `deepsearch` antes de afirmar. Sem ferramenta, marque como inferência com
   alvo de verificação.

## Etapa 1 — é ADR ou decisão de produto?

Faça ADR quando a decisão afeta estrutura, dependências, interface entre
times, qualidade não-funcional ou é difícil de reverter. Se for escolha de
produto sem esses efeitos, devolva para o PRD; não crie ADR para preencher
coleção.

Uma decisão com fases curto/médio/longo prazo vira vários ADRs, um por fase.

## Etapa 2 — mapear o handoff

Traduza os campos do handoff para o ADR sem perder origem:

| Handoff do PRD | Campo do ADR |
|---|---|
| PRD de origem + seção/requisito | Metadado `prd` e `origin` |
| Contexto e problema | Context and Problem Statement |
| Decisão proposta | Decision Outcome (mantém `proposed`) |
| Opções com prós/contras | Considered Options + Pros and Cons |
| Consequências boas/ruins | Consequences |
| Confirmação | Confirmation |
| Desvio aprovado + guarda | Desvio do PRD + guarda na Confirmação |
| Decisor técnico | `decision-makers` |

Campo ausente não é preenchido com palpite: vira `## Perguntas abertas` com
dono. `decision-makers`, `consulted` e `informed` só entram quando nomeados.

## Etapa 3 — escrever

Copie `assets/adr-template.md`, preencha com frases curtas e use
`references/adr-structure.md` para o significado de cada campo. Regras de
redação:

- Contexto descreve forças em tensão e restrições, em linguagem neutra.
- Decisão em voz ativa: "Adotamos X porque Y".
- Toda opção descartada tem motivo. Se só uma for viável, diga por quê.
- Consequência ruim não é escondida; trade-off é conteúdo, não ruído.
- Confirmação nomeia review, teste ou checagem observável.
- `Implicações para desenvolvimento` lista o que a implementação deve
  respeitar, `depende-de` e o literal `Interface congelada`; detalhe de design
  fica em link, não dentro do ADR.
- Nada de `TBD` mudo. Pergunta aberta tem dono e prazo.

## Gates de saída

| Gate | Critério |
|---|---|
| A1 — Origem | ADR cita handoff, PRD e `RF-nn`/seção; inferência está marcada |
| A2 — Uma decisão | Uma decisão significativa por registro; fases separadas |
| A3 — Contexto | Forças, restrições e justificativa presentes |
| A4 — Alternativas | Pelo menos duas opções ou justificativa explícita de opção única |
| A5 — Consequências | Efeitos positivos e negativos listados, sem consequência oculta |
| A6 — Confirmação | Como verificar implementação/conformidade está descrito |
| A7 — Status | `proposed` por padrão; decisor, data e confiança explícitos; sem auto-aprovação |
| A8 — Append-only | Nenhum registro `accepted` reescrito; `superseded by` linkado quando aplicável |
| A9 — Dev handoff | Implicações, dependências e perguntas com dono; ADR não virou guia de design |

A1..A9 são checklist semântico. `scripts/check-adr.mjs` verifica apenas
presença e forma dos campos: não prova gate, não atesta verdade e não substitui
revisão humana.

## Saída

Escreva o ADR no caminho da convenção local. No harness, `harness-adr` é a
dona de `ADR.md`/`ADR-INDEX.md`: o rascunho sai `proposed` e a linha real do
índice sai `todo`, junto com o ADR, nunca vazia. A skill não edita
`ADR-INDEX.md` fora dessa convenção nem reescreve ADR aceito; mudança vira novo
ADR com `superseded-by`. Não faça commit sem pedido explícito; quando o fluxo
de destino usar uma ADR por commit, registre isso como recomendação no handoff [L5].
O arquiteto para em ADR + índice: não escreve `SPEC.md`, `TASKS.md`, código,
branch ou commit.

Antes de declarar pronto:

```bash
node scripts/check-adr.mjs CAMINHO/DO/ADR.md
```

`TESTING.md` lista fixtures e verificações comportamentais.

## Bases

- https://www.cognitect.com/blog/2011/11/15/documenting-architecture-decisions
- https://adr.github.io/madr/ e https://raw.githubusercontent.com/adr/madr/4.0.0/template/adr-template.md
- https://adr.github.io/adr-templates/
- https://learn.microsoft.com/en-us/azure/well-architected/architect-role/architecture-decision-record
- https://docs.aws.amazon.com/prescriptive-guidance/latest/database-decomposition/best-practices.html

Todas consultadas em 2026-11-27. Referências locais de desvio, retomada e
propriedade de artefatos estão em `references/lifecycle-and-review.md`.
