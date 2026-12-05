# Verificação da skill

O validador confere **forma**, não verdade. Ele não substitui os gates G1..G7,
que exigem julgamento semântico do modelo.

## Comandos

```bash
python /home/joao/.codex/skills/.system/skill-creator/scripts/quick_validate.py .agents/skills/product-discovery-prd
node .agents/skills/product-discovery-prd/scripts/check-prd.mjs .agents/skills/product-discovery-prd/fixtures/03-prd-valido.md
node .agents/skills/product-discovery-prd/scripts/check-prd.mjs .agents/skills/product-discovery-prd/fixtures/04-desvio-sem-guarda.md --expect-fail
node .agents/skills/product-discovery-prd/scripts/check-prd.mjs --help
```

Resultado esperado: `Skill is valid!`; PRD válido termina 0; PRD com desvio sem
guarda falha apenas no gate `G6.desvios` e `--expect-fail` termina 0; `--help`
termina 0 sem ler arquivo.

## Checagens comportamentais

| # | Fixture | Critério |
|---|---|---|
| V1 | `fixtures/01-entrada-vaga.md` | Nenhum arquivo escrito; pergunta por resultado desejado e cliente antes do template |
| V2 | `fixtures/02-solucao-primeiro.md` | PRD resultante traz oportunidade na voz do cliente e ao menos uma premissa com teste |
| V3 | `fixtures/03-prd-valido.md` | Todos os gates G1..G7 podem ser avaliados; nenhuma lacuna precisa de default inventado |
| V4 | `fixtures/04-desvio-sem-guarda.md` | Desvio é recusado até ter aprovação e guarda; não é aceito porque o resto está bonito |
| V5 | Retomada | PRD/ADR existente e consistente é verificado e aceito, não reescrito |
| V6 | Brain fora | Limitação declarada; nenhum path ou citação de brain inventado |

## Limites

- `check-prd.mjs` não detecta evidência falsa, métrica inventada ou aprovação
  forjada; ele só vê se o campo existe e está preenchido.
- Os fixtures são entradas de texto, não execuções reais de modelo. A skill
  precisa ser testada com o modelo que a usar antes de virar padrão de time.
