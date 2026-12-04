import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * RF-08 — legado intocado: nenhum arquivo de `frontend/`/`supabase/` removido ou
 * editado, a leitura `GET /transactions` permanece e a borda não importa
 * Supabase. Cutover continua bloqueado (nenhum consumidor troca de origem).
 */
const ROOT = path.resolve(process.cwd(), '..');
const SRC = path.resolve(process.cwd(), 'apps/cliente/src/transactions');
const CONTROLLER = path.join(SRC, 'transactions.controller.ts');
const LEGACY_TRANSACTIONS = path.join(
  ROOT,
  'frontend/src/modules/transactions/service/transactions.service.ts',
);

function git(args: string[]): string {
  return execFileSync('git', args, {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

describe('RF-08 — legado intocado, leitura preservada, cutover bloqueado', () => {
  it('whenDiffIsFilteredToLegacy_thenNoDeletionOrEditExists', () => {
    expect(git(['diff', '--diff-filter=D', '--name-only', '--', 'frontend', 'supabase']).trim()).toBe(
      '',
    );
    expect(git(['diff', '--name-only', '--', 'frontend', 'supabase']).trim()).toBe('');
  });

  it('whenLegacyFilesAreInspected_thenTheyStillExist', () => {
    expect(existsSync(LEGACY_TRANSACTIONS), 'service legado de transactions').toBe(true);
    expect(readFileSync(LEGACY_TRANSACTIONS, 'utf8')).toContain('listTransactions');
  });

  it('whenReadRoutesAreInspected_thenGetIsStillDeclared', () => {
    const source = readFileSync(CONTROLLER, 'utf8');
    expect(source).toMatch(/@Get\(\)/);
    expect(source).toMatch(/@Get\('usage'\)/);
  });

  it('whenBoundaryIsScanned_thenNoSupabaseImportOrPublicDatabaseTypeExists', () => {
    const files = [
      'transactions.controller.ts',
      'transactions.service.ts',
      'transactions.module.ts',
      'transactions.schema.ts',
      'transactions-error.filter.ts',
    ];
    for (const file of files) {
      const source = readFileSync(path.join(SRC, file), 'utf8');
      expect(source, file).not.toMatch(/@supabase/);
      expect(source, file).not.toMatch(/Database\['public'\]/);
    }
  });
});
