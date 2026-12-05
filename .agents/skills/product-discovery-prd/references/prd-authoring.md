# Escrita do PRD

Use nas fases Develop, Deliver e na escrita do documento.

## Requisitos

Formato: `RF-nn | história | critério observável | prioridade e motivo | origem | risco`.

- Um ID por requisito, estável entre revisões. Nunca renumere ao reescrever.
- História em uma frase: persona, necessidade, motivo. Sem "o sistema deve"
  como substituto de necessidade de usuário.
- Critério observável: condição verificável com dados, tela ou comportamento.
  "Rápido", "intuitivo" e "melhor" não são critérios sem limiar.
- Prioridade sempre com motivo; ordem sem motivo é palpite disfarçado de
  planejamento.
- Origem aponta para o cartão de evidência, a oportunidade-alvo ou a premissa.
  Se vier de inferência, escreva `inferido` na origem.

## Métrica e rollback

- Métrica de sucesso: linha de base, alvo e janela. Exemplo: "conclusão do
  primeiro acesso: 42% → 65% em 8 semanas".
- Sinal de rollback: condição observável e prazo. Exemplo: "queda > 10 p.p.
  em 7 dias ou aumento de tickets de suporte".
- Se não houver linha de base, diga isso e abra pergunta com dono; não invente
  número para preencher o campo.

## Fronteiras e perguntas

- "Fora de escopo" é específico: nomeie o que não será feito nesta release e
  quando pode ser reconsiderado.
- Pergunta aberta carrega dono e prazo. Respondida, recebe resposta e data.
- Aprovação carrega quem aprovou, quando e com quais reservas. A skill não
  escolhe o aprovador.

## Anti-padrões

A Atlassian nomeia estes anti-padrões: especificar tudo antes de qualquer
engenharia, exigir sign-off pesado antes de começar, designer e desenvolvedor
não saberem que o requisito mudou, requisito nunca atualizado e product owner
escrever requisitos sem o time. O template existe para evitar isso: curto,
vivo, com links e donos.

## Bases

- https://www.atlassian.com/agile/product-management/requirements
- https://www.atlassian.com/software/confluence/templates/product-requirements

Consultadas em 2026-11-27.
