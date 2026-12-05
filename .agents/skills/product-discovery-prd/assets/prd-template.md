# PRD: {titulo}

## 1. Cabeçalho

- Status: proposed
- Decisor: {nome}
- Aprovador: {nome}
- Data: {YYYY-MM-DD}
- Release alvo: {YYYY-MM-DD ou "a definir"}
- Fontes: {links, entrevistas, dados ou "sem evidência primária"}

## 2. Contexto e objetivo

{por que existe, alinhamento, resultado desejado}

- Métrica de sucesso: {linha de base → alvo em janela}
- Sinal de rollback: {condição observável e prazo}

## 3. Não-goals e fora de escopo

- {o que não será feito nesta release}
- {quando pode ser reconsiderado}

## 4. Evidência e oportunidade-alvo

Oportunidade-alvo: {na voz do cliente}

| Oportunidade | Fonte | Data | Sinal observado |
|---|---|---|---|
| {dor/necessidade} | {origem} | {YYYY-MM-DD} | {fato ou número} |

## 5. Premissas e testes

| ID | Premissa | Categoria | Teste | Critério de parada | Responsável | Status |
|---|---|---|---|---|---|---|
| PRE-01 | {se a premissa for falsa, o que muda} | {desejabilidade/usabilidade/técnica/negócio/ética} | {tipo de teste} | {condição observável} | {nome} | {aberta/status} |

## 6. Requisitos

| ID | História | Critério observável | Prioridade | Motivo | Origem | Risco |
|---|---|---|---|---|---|---|
| RF-01 | {persona precisa de X para Y} | {como verificar} | {alta/media/baixa} | {por que essa prioridade} | {RF/OST/PRE-01/inferido} | {risco conhecido} |

Decisões de produto que não viram requisito: {decisão e motivo}

## 7. UX/design

- {protótipo, fluxo, tela ou link}
- {restrição de acessibilidade/estado que não pode ser perdida}

## 8. Dependências, desvios e ADRs

Dependências: {equipes, sistemas, dados}

ADRs relacionados: {ADR-nnn ou "nenhum"}

### Desvios

Nenhum desvio.

<!-- Se houver desvio, use esta tabela e remova a linha "Nenhum desvio."
| ID | O que desvia do PRD | Motivo | Aprovação | Guarda |
|---|---|---|---|---|
| DV-01 | {seção ou RF-nn} | {restrição} | {quem aprovou e quando} | {teste/review/checagem} |
-->

## 9. Perguntas abertas

Nenhuma pergunta aberta.

<!-- Se houver perguntas, remova a linha acima e use:
| ID | Pergunta | Dono | Prazo | Resposta | Data |
|---|---|---|---|---|---|
| Q-01 | {pergunta} | {nome} | {YYYY-MM-DD} | {em branco até responder} | {em branco} |
-->

## 10. Aprovação

- Aprovado por: {nome}
- Data: {YYYY-MM-DD}
- Reservas: {restrições registradas pelo aprovador}
