import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * NFR-03 — provas locais rotuladas: o teste C2 de `transactions` declara
 * "prova local E1, não produção" e mantém E2 aberto. Nenhuma prova é promovida
 * a produção.
 */
const C2_SPEC = path.resolve(__dirname, 'transactions-c2.spec.ts');

describe('NFR-03 — rótulos locais e nada promovido a produção', () => {
  it('whenC2ProofIsRead_thenItCarriesTheLocalLabelAndE2Open', () => {
    const source = readFileSync(C2_SPEC, 'utf8');
    expect(source).toMatch(/prova local E1/i);
    expect(source).toMatch(/n[ãa]o produ[cç][aã]o/i);
    expect(source).toContain('E2 aberto');
    expect(source).not.toMatch(/isolamento\s+(?:garantido|verificado|provado)\s+em\s+produ[cç][aã]o/i);
  });
});
