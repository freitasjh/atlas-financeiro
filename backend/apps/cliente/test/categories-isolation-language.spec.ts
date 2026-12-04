import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * NFR-03 / RF-12 — nenhuma afirmação POSITIVA de isolamento em produção antes
 * de E2. As provas C2 são locais (E1), rotuladas, e a produção segue aberta.
 */
const ROOT = process.cwd();
const C2_FILES = [
  path.join(ROOT, 'apps/cliente/test/categories-c2.spec.ts'),
  path.join(ROOT, 'apps/cliente/test/accounts-c2.spec.ts'),
];
const SRC = path.join(ROOT, 'apps/cliente/src/categories');

function sourceFiles(dir: string, ext: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(full, ext));
    else if (entry.name.endsWith(ext)) out.push(full);
  }
  return out;
}

const POSITIVE = [
  /isolamento\s+(?:multi-?tenant\s+)?(?:garantido|verificado|provado)\s+em\s+produ[cç][aã]o/i,
  /RLS\s+(?:garante|garantido|provado)\b.*produ[cç][aã]o/i,
  /isolamento\s+de\s+produ[cç][aã]o\s+(?:garantido|verificado)/i,
];
const NEGATION = /\bn[ãa]o\b|\bnunca\b|\bsem\b|\bproibido\b|\baberto\b/i;

describe('NFR-03/RF-12 — provas locais rotuladas; sem promessa de produção', () => {
  it('whenC2TestsRead_thenTheyCarryLocalLabelAndE2Open', () => {
    for (const file of C2_FILES) {
      const source = readFileSync(file, 'utf8');
      expect(source, `${path.basename(file)} rotula prova local/E2`).toMatch(
        /E2 — role C2/i,
      );
      expect(source, `${path.basename(file)} declara não produção`).toMatch(
        /n[ãa]o (?:é afirmação de isolamento em produ[cç][aã]o|produ[cç][aã]o)/i,
      );
      expect(source, `${path.basename(file)} mantém E2 aberto`).toContain('E2');
    }
  });

  it('whenSliceArtifactsScanned_thenNoPositiveProductionIsolationClaim', () => {
    const files = [
      ...sourceFiles(SRC, '.ts'),
      ...C2_FILES,
      path.join(ROOT, 'migrations/002_cliente_categories.sql'),
      path.join(ROOT, 'migrations/003_cliente_accounts.sql'),
    ];
    const hits: string[] = [];
    for (const file of files) {
      const relative = path.relative(ROOT, file);
      const lines = readFileSync(file, 'utf8').split(/\r?\n/);
      lines.forEach((line, index) => {
        if (NEGATION.test(line)) return;
        if (POSITIVE.some((pattern) => pattern.test(line))) {
          hits.push(`${relative}:${index + 1}`);
        }
      });
    }
    expect(hits).toEqual([]);
  });
});
