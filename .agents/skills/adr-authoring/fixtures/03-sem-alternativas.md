---
status: proposed
date: 2026-11-27
decision-makers: Ana Ribeiro
consulted: João Lima
informed: Time de plataforma
confidence: média
prd: .spec/prd/convite-primeiro-acesso/PRD.md
origin: RF-02 / seção 8 do PRD
approved-by: ""
approved-at: ""
superseded-by: ""
---

# ADR-0008: Usar o provedor de e-mail atual

## 1. Context and Problem Statement

O PRD exige recuperação do convite sem suporte e o time precisa decidir como
enviar o novo link. A restrição é não trocar o provedor nesta release.

## 2. Decision Drivers

- Não mudar o provedor de e-mail nesta release.
- Manter o prazo de entrega.

## 3. Considered Options

- Usar o provedor de e-mail atual.

## 4. Decision Outcome

Adotamos o provedor atual porque a restrição de prazo impede avaliar outro
provedor agora.

## 5. Consequences

- Good, because não há trabalho de migração.
- Bad, because limitações do provedor atual permanecem.

## 6. Pros and Cons of the Options

### Usar o provedor atual

- Good, because evita migração.
- Bad, because mantém limitações conhecidas.

### Adotar outro provedor

- Good, because remove a limitação conhecida.
- Bad, because exige migração fora do prazo.

## 7. Confirmation

Revisão de código confirma que nenhuma dependência nova de e-mail foi criada.

## 8. Implicações para desenvolvimento

- depende-de: configuração atual de e-mail
- Interface congelada: provedor de e-mail atual nesta release
- Dev respeitar: não adicionar cliente de outro provedor nesta release
- Fora desta decisão: avaliação de provedor para o próximo ciclo

## 9. Rastreabilidade

- PRD: .spec/prd/convite-primeiro-acesso/PRD.md
- PRD §16: aprovado por Ana Ribeiro em 2026-11-26
- Handoff: .spec/prd/convite-primeiro-acesso/adr-handoff.md
- Requisito ou seção de origem: RF-02 / seção 8 do PRD

## 10. Desvio do PRD

Nenhum desvio.

## 11. Perguntas abertas

Nenhuma pergunta aberta.

## 12. More Information

Revisar quando o ciclo seguinte abrir a avaliação de provedores.
