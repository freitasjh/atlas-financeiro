import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * NFR-03 — provas locais rotuladas: os testes de transferência declaram
 * "prova local, não produção" e mantêm E2 aberto. Nenhuma prova é promovida a
 * produção; 0 afirmação de isolamento em produção em SPEC/TASKS/testes.
 */
const ATOMICITY_SPEC = path.resolve(__dirname, 'transfer-atomicity.spec.ts');
const SUFFICIENCY_SPEC = path.resolve(__dirname, 'transfer-sufficiency.spec.ts');
const TRANSFER_SPECS = [ATOMICITY_SPEC, SUFFICIENCY_SPEC];

const POSITIVE = [
  /isolamento\s+(?:multi-?tenant\s+)?(?:garantido|verificado|provado)\s+em\s+produ[cç][aã]o/i,
  /RLS\s+(?:garante|garantido|provado)\b.*produ[cç][aã]o/i,
];

describe('NFR-03 — rótulos locais e nada promovido a produção', () => {
  it('whenTransferProofsAreRead_thenTheyCarryTheLabelAndKeepE2Open', () => {
    for (const file of TRANSFER_SPECS) {
      const source = readFileSync(file, 'utf8');
      const name = path.basename(file);
      expect(source, name).toMatch(/prova local/i);
      expect(source, name).toMatch(/n[ãa]o produ[cç][aã]o/i);
      expect(source, name).toContain('E2 aberto');
      for (const pattern of POSITIVE) {
        expect(source, name).not.toMatch(pattern);
      }
    }
  });
});
