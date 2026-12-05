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

# ADR-0007: Reenviar convite com novo link de 72 horas

## 1. Context and Problem Statement

Convites expiram antes do uso e o destinatário não encontra o link original.
O PRD exige recuperação sem suporte, mas não define como invalidar o link
antigo quando um novo é emitido. A restrição é não mudar o provedor de e-mail
nesta release.

## 2. Decision Drivers

- Reduzir tickets de reenvio sem exigir ação do suporte.
- Manter o formato atual do e-mail e o provedor atual.
- Impedir que dois links válidos coexistam para o mesmo convite.

## 3. Considered Options

- Reenviar o mesmo link e renovar a expiração.
- Gerar novo link e invalidar o anterior no mesmo registro.
- Gerar novo link sem invalidar o anterior.

## 4. Decision Outcome

Adotamos gerar novo link e invalidar o anterior porque é a única opção que
reduz reenvios sem deixar dois links válidos e sem trocar o provedor.

## 5. Consequences

- Good, because o destinatário sempre tem um link válido recente.
- Bad, because o reenvio precisa de uma escrita no registro do convite.

## 6. Pros and Cons of the Options

### Reenviar o mesmo link e renovar a expiração

- Good, because não cria novo registro.
- Bad, because quem recebeu o e-mail antigo continua com o link mudando silenciosamente.

### Gerar novo link e invalidar o anterior

- Good, because elimina links concorrentes e mantém rastro do reenvio.
- Bad, because exige atualização atômica do convite.

### Gerar novo link sem invalidar o anterior

- Good, because é a mudança mínima no envio.
- Bad, because deixa duas cadeias válidas para o mesmo convite.

## 7. Confirmation

Teste de integração emite dois reenvios e falha se o primeiro link ainda for
aceito. Revisão de código verifica que emissão e invalidação estão na mesma
transação.

## 8. Implicações para desenvolvimento

- depende-de: tabela de convites com campo de token ativo e data de expiração
- Interface congelada: um token ativo por convite; formato do link de 72 horas
- Dev respeitar: um único token ativo por convite; reenvio substitui o anterior
- Fora desta decisão: redesign do template de e-mail, registrado em spec separada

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

Revisar quando o painel de convites entrar em produção; nesse momento a
métrica de reenvio pode ser medida diretamente.
