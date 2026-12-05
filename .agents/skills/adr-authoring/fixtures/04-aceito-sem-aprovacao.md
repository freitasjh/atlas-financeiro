---
status: accepted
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

# ADR-0009: Invalidar token anterior no reenvio

## 1. Context and Problem Statement

Reenvios sucessivos geram mais de um link válido para o mesmo convite. A
decisão precisa eliminar links concorrentes sem trocar o provedor de e-mail.

## 2. Decision Drivers

- Um único token ativo por convite.
- Reenvio rastreável.
- Sem mudança de provedor nesta release.

## 3. Considered Options

- Manter todos os tokens válidos até expirarem.
- Invalidar o token anterior no mesmo registro do reenvio.

## 4. Decision Outcome

Adotamos invalidar o token anterior porque mantém um único link válido e
deixa rastro do reenvio sem mudar o provedor.

## 5. Consequences

- Good, because não há links concorrentes.
- Bad, because o reenvio passa a exigir escrita atômica.

## 6. Pros and Cons of the Options

### Manter todos os tokens válidos

- Good, because evita escrita adicional.
- Bad, because multiplica links válidos para o mesmo convite.

### Invalidar o token anterior

- Good, because garante unicidade do link ativo.
- Bad, because exige transação no reenvio.

## 7. Confirmation

Teste de integração emite dois reenvios e falha se o primeiro link ainda for
aceito.

## 8. Implicações para desenvolvimento

- depende-de: tabela de convites com token ativo
- Interface congelada: um token ativo por convite
- Dev respeitar: emissão e invalidação na mesma transação
- Fora desta decisão: histórico completo de tokens, para o próximo ciclo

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

Revisar quando o painel de convites entrar em produção.
