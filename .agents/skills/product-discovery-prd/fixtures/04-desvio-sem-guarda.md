# PRD: Convite de primeiro acesso por e-mail

## 1. Cabeçalho

- Status: proposed
- Decisor: Ana Ribeiro
- Aprovador: Marcos Lima
- Data: 2026-11-27
- Release alvo: 2026-12-15
- Fontes: entrevistas de suporte em 2026-11-20 e 2026-11-22; painel de tickets da semana 47

## 2. Contexto e objetivo

Usuários convidados recebem o e-mail, mas abandonam antes de criar a senha.
Objetivo: reduzir o abandono sem exigir suporte manual.

- Métrica de sucesso: conclusão do primeiro acesso de 42% para 65% em 8 semanas
- Sinal de rollback: queda maior que 10 pontos percentuais em 7 dias ou aumento de tickets de suporte

## 3. Não-goals e fora de escopo

- Não migrar usuários antigos nesta release; revisão prevista para janeiro.
- Não substituir o provedor de e-mail atual.

## 4. Evidência e oportunidade-alvo

Oportunidade-alvo: preciso saber que o convite ainda é válido quando abro o e-mail no dia seguinte.

| Oportunidade | Fonte | Data | Sinal observado |
|---|---|---|---|
| Convite expira antes do uso | Suporte, ticket 128 | 2026-11-20 | 18 tickets em 7 dias |
| Destinatário não encontra o link | Entrevista com 3 administradores | 2026-11-22 | 2 relataram procurar o link na caixa de spam |

## 5. Premissas e testes

| ID | Premissa | Categoria | Teste | Critério de parada | Responsável | Status |
|---|---|---|---|---|---|---|
| PRE-01 | Administradores reenviam convites por não saberem da expiração | Usabilidade | Protótipo com 5 administradores | Pelo menos 4 entendem o prazo sem ajuda | Ana | aberta |
| PRE-02 | Link no e-mail é suficiente para concluir o acesso | Desejabilidade | Survey de uma pergunta após o envio | 70% das respostas indicam clareza | João | aberta |

## 6. Requisitos

| ID | História | Critério observável | Prioridade | Motivo | Origem | Risco |
|---|---|---|---|---|---|---|
| RF-01 | Administrador precisa ver a validade do convite para reenviá-lo a tempo | Tela mostra data de expiração antes do envio | alta | 18 tickets em 7 dias | OST/PRE-01 | Baixo |
| RF-02 | Convidado precisa recuperar o link sem pedir ajuda | Reenvio gera novo link válido por 72 horas | alta | 2 entrevistas relataram spam | OST/PRE-02 | Médio |

Decisões de produto que não viram requisito: manter o remetente atual por enquanto.

## 7. UX/design

- Protótipo do e-mail com prazo explícito e botão de reenvio.
- Estado de link expirado precisa explicar o próximo passo, sem erro genérico.

## 8. Dependências, desvios e ADRs

Dependências: time de plataforma para o template de e-mail; suporte para o texto de ajuda.

ADRs relacionados: nenhum.

### Desvios

| ID | O que desvia do PRD | Motivo | Aprovação | Guarda |
|---|---|---|---|---|
| DV-01 | RF-02 sem link de revogação | Prazo do piloto | João, em 2026-11-26 | |

## 9. Perguntas abertas

| ID | Pergunta | Dono | Prazo | Resposta | Data |
|---|---|---|---|---|---|
| Q-01 | Quantos convites expiram antes do uso hoje? | João | 2026-12-05 | | |

## 10. Aprovação

- Aprovado por: Marcos Lima
- Data: 2026-11-27
- Reservas: revisar a métrica quando o painel de convites entrar em produção
