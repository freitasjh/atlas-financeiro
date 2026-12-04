import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * NFR-03 — provas locais rotuladas: o teste C2 e o de atomicidade da escrita
 * declaram "prova local E1, não produção" e mantêm E2 aberto. Nenhuma prova é
 * promovida a produção.
 */
const C2_SPEC = path.resolve(__dirname, 'transactions-c2.spec.ts');
const ATOMICITY_SPEC = path.resolve(__dirname, 'transactions-write-atomicity.spec.ts');
const WRITE_SPECS = [C2_SPEC, ATOMICITY_SPEC];

const POSITIVE = [
  /isolamento\s+(?:multi-?tenant\s+)?(?:garantido|verificado|provado)\s+em\s+produ[cç][aã]o/i,
  /RLS\s+(?:garante|garantido|provado)\b.*produ[cç][aã]o/i,
];

describe('NFR-03 — rótulos locais e nada promovido a produção', () => {
  it('whenLocalProofsAreRead_thenTheyCarryTheLabelAndKeepE2Open', () => {
    for (const file of WRITE_SPECS) {
      const source = readFileSync(file, 'utf8');
      const name = path.basename(file);
      expect(source, name).toMatch(/prova local E1/i);
      expect(source, name).toMatch(/n[ãa]o produ[cç][aã]o/i);
      expect(source, name).toContain('E2 aberto');
      for (const pattern of POSITIVE) {
        expect(source, name).not.toMatch(pattern);
      }
    }
  });
});
