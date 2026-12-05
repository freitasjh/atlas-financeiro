# Playbook de descoberta

Use nas fases Discover e Define. O objetivo é chegar ao PRD com menos
incerteza explícita, não com mais páginas.

## Árvore OST

```text
Resultado desejado (por que o negócio se importa)
└── Oportunidade (dor/necessidade do cliente, na voz dele)
    └── Solução (opção considerada)
        └── Teste de premissa (o que pode derrubar esta opção)
```

Regras:

- Comece pelo resultado desejado; não comece pela solução.
- Escolha **uma** oportunidade-alvo por vez. As outras ficam na árvore para
  revisão, não viram requisito.
- Toda solução depende de ao menos uma premissa testável.
- Se o teste falhar, mude de solução ou de oportunidade; não reescreva a
  evidência para salvar a solução.

## Cartão de evidência

Registre cada sinal que sustenta uma oportunidade:

```text
fato observado | origem (entrevista, dado, suporte, análise) | data | trecho ou número | confiança
```

Sem origem e data, o sinal não sustenta oportunidade: vai para pergunta aberta
com dono. "Acredito que os usuários querem" é premissa, não evidência.

## Premissas e testes

| Categoria | Pergunta que a premissa responde | Testes típicos |
|---|---|---|
| Desejabilidade | O cliente vai querer? | Protótipo, entrevista com story real |
| Usabilidade | O cliente consegue usar? | Teste de usabilidade, protótipo |
| Viabilidade técnica | Conseguimos construir? | Spike de engenharia |
| Viabilidade de negócio | Faz sentido para o negócio? | Dados existentes, survey de uma pergunta |
| Ética | Devemos construir? | Revisão de privacidade, impacto e inclusão |

Cada premissa crítica precisa de: categoria, tipo de teste, critério de parada
e responsável. "Validar depois" não é teste.

## Quando parar a descoberta

Pare a fase Define quando a oportunidade-alvo estiver escrita na voz do
cliente e cada premissa que pode derrubar a solução tiver teste e parada.
Se faltar acesso ao cliente, declare `sem evidência primária` e siga com
premissas marcadas — nunca invente persona, citação ou número.

## Bases

- https://www.designcouncil.org.uk/resources/framework-for-innovation/ — Discover/Define divergem e convergem; o processo não é linear.
- https://www.producttalk.org/glossary-discovery-continuous-discovery/ — interação semanal do time que constrói, pesquisa pequena, foco em outcome.
- https://www.producttalk.org/glossary-discovery-opportunity-solution-tree/ — quatro níveis da árvore e tornar premissas explícitas.
- https://www.producttalk.org/glossary-discovery-assumption-testing/ — cinco categorias e quatro tipos de teste.

Consultadas em 2026-11-27.
