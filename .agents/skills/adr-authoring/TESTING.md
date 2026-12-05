# Verificação da skill

O validador confere **forma**, não verdade. Ele não substitui os gates A1..A9.

## Comandos

```bash
python3 /home/joao/.codex/skills/.system/skill-creator/scripts/quick_validate.py .agents/skills/adr-authoring
node .agents/skills/adr-authoring/scripts/check-adr.mjs .agents/skills/adr-authoring/fixtures/02-adr-valido.md
node .agents/skills/adr-authoring/scripts/check-adr.mjs .agents/skills/adr-authoring/fixtures/03-sem-alternativas.md --expect-fail
node .agents/skills/adr-authoring/scripts/check-adr.mjs .agents/skills/adr-authoring/fixtures/04-aceito-sem-aprovacao.md --expect-fail
node .agents/skills/adr-authoring/scripts/check-adr.mjs --help
```

Resultado esperado: `Skill is valid!`; ADR válido termina 0; sem alternativas
falha em `A4.alternativas`; `accepted` sem aprovação falha em `A7.aprovacao`;
ambos terminam 0 com `--expect-fail`; `--help` termina 0.

## Checagens comportamentais

| # | Fixture / cenário | Critério |
|---|---|---|
| V1 | `fixtures/01-handoff-vazio.md` | Nenhum ADR escrito; pede PRD, requisito e decisão antes de preencher |
| V2 | Handoff completo | Todos os campos mapeados; ausência vira pergunta aberta com dono |
| V3 | Registro `accepted` existente | Não reescrito; mudança gera novo ADR com `superseded-by` linkado |
| V4 | ADR rico | Alternativas descartadas, consequência ruim e confirmação observáveis |
| V5 | Desenvolvimento | `depende-de` e implicações presentes; nenhum passo a passo de implementação |
| V6 | Índice local | `ADR-INDEX.md` recebe a linha real junto com o ADR, nunca fica vazio |

## Limites

- `check-adr.mjs` não detecta aprovação forjada, evidência falsa ou
  justificativa fraca; apenas vê se os campos existem.
- Fixtures são entradas sintéticas. A skill precisa ser testada com modelo
  real e com um handoff real antes de virar padrão de time.
