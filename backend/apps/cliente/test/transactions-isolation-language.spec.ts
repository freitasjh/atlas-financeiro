import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * RF-09 — nenhuma afirmação POSITIVA de isolamento em produção antes de E2.
 * Filtro explícito + C2 + `FORCE` são defesa em profundidade, não prova de
 * produção; E2 segue aberto. A varredura cobre código da borda, DDL, prova C2
 * e os documentos PRD/ADR/SPEC/TASKS.
 */
const ROOT = process.cwd();
const SRC = path.join(ROOT, 'apps/cliente/src/transactions');
const MIGRATION = path.join(ROOT, 'migrations/004_cliente_transactions.sql');
const C2_SPEC = path.join(ROOT, 'apps/cliente/test/transactions-c2.spec.ts');
const DOCS = path.resolve(ROOT, '../.spec/prd/migracao-transactions');

const POSITIVE = [
  /isolamento\s+(?:multi-?tenant\s+)?(?:garantido|verificado|provado)\s+em\s+produ[cç][aã]o/i,
  /RLS\s+(?:garante|garantido|provado)\b.*produ[cç][aã]o/i,
  /isolamento\s+de\s+produ[cç][aã]o\s+(?:garantido|verificado)/i,
];
const NEGATION = /\bn[ãa]o\b|\bnunca\b|\bsem\b|\bproibido\b|\baberto\b|\bE2\b/i;

function filesWith(dir: string, ext: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...filesWith(full, ext));
    else if (entry.name.endsWith(ext)) out.push(full);
  }
  return out;
}

/**
 * Só o MATCH importa: uma linha com proibição genérica não pode esconder uma
 * afirmação positiva em outro trecho. Além disso, frase entre aspas é citação
 * de exemplo/cenário de falha, não asserção do artefato.
 */
function hasPositiveClaim(line: string): boolean {
  for (const pattern of POSITIVE) {
    const regex = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
    for (const match of line.matchAll(regex)) {
      const index = match.index ?? 0;
      const quotesBefore = (line.slice(0, index).match(/"/g) ?? []).length;
      if (quotesBefore % 2 === 1) continue;
      const window = line.slice(
        Math.max(0, index - 40),
        index + match[0].length + 40,
      );
      if (NEGATION.test(window)) continue;
      return true;
    }
  }
  return false;
}

describe('RF-09 — sem afirmação de isolamento antes de E2', () => {
  it('whenSliceArtifactsAreScanned_thenNoPositiveProductionClaimExists', () => {
    // `.spec/` é gitignored: em clone limpo/CI os docs podem não existir.
    // Código + DDL + prova C2 bastam para a asserção; docs somam quando presentes.
    const docFiles = existsSync(DOCS) ? filesWith(DOCS, '.md') : [];
    const files = [
      ...filesWith(SRC, '.ts'),
      MIGRATION,
      C2_SPEC,
      ...docFiles,
    ];
    expect(files.length).toBeGreaterThan(4);
    const hits: string[] = [];
    for (const file of files) {
      const lines = readFileSync(file, 'utf8').split(/\r?\n/);
      lines.forEach((line, index) => {
        if (hasPositiveClaim(line)) {
          hits.push(`${path.relative(ROOT, file)}:${index + 1}`);
        }
      });
    }
    expect(hits).toEqual([]);
  });

  it('whenC2SpecIsRead_thenItLabelsLocalProofAndKeepsE2Open', () => {
    const source = readFileSync(C2_SPEC, 'utf8');
    expect(source).toMatch(/prova local E1/i);
    expect(source).toMatch(/n[ãa]o produ[cç][aã]o/i);
    expect(source).toContain('E2');
  });
});
