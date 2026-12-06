import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  missingBudgetRenamedGuardsOrAuthFlows,
  outsideBudgetRenamedGuards,
} from './support/budgets-governance';
import {
  authFlowsSupabaseCalls,
  missingAuthFlowsSubstitutes,
} from './support/auth-flows-governance';

/**
 * NFR-04 — 0 deleção legada / 0 corte de dados. A fatia preserva os 4
 * consumidores no legado e o trigger de defaults; o diff não remove arquivos de
 * `frontend/`/`supabase/`.
 */
const ROOT = path.resolve(process.cwd(), '..');
const FRONTEND = path.join(ROOT, 'frontend/src/modules');

const LEGACY_FILES = [
  'categories/service/categories.service.ts',
  'accounts/hooks/useCategoryNames.ts',
  'accounts/hooks/useOfxLookups.ts',
  'credit-cards/service/credit-cards.service.ts',
];

function git(args: string[]): string {
  return execFileSync('git', args, {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

describe('NFR-04 — nenhuma deleção legada', () => {
  it('whenLegacyConsumersInspected_thenAllStillExist', () => {
    for (const relative of LEGACY_FILES) {
      expect(
        existsSync(path.join(FRONTEND, relative)),
        `legado preservado: ${relative}`,
      ).toBe(true);
    }
  });

  it('whenDiffFilteredByDeletion_thenFrontendAndSupabaseHaveNone', () => {
    const deleted = git(['diff', '--diff-filter=D', '--name-only', '--', 'frontend', 'supabase']);
    const removed = deleted.trim().split('\n').filter(Boolean);
    expect(outsideBudgetRenamedGuards(removed), 'só as 2 guards renomeadas podem sair').toEqual([]);
    expect(
      missingBudgetRenamedGuardsOrAuthFlows(removed, ROOT),
      'as 2 renomeações devem existir ou a substituta auth-flows deve estar presente',
    ).toEqual([]);
  });

  it('whenAuthFlowsCutoverPathsAreInspected_thenNoSupabaseAuthIsUsed', () => {
    expect(missingAuthFlowsSubstitutes(ROOT), 'substituta nomeada de auth').toEqual([]);
    expect(authFlowsSupabaseCalls(ROOT), '0 supabase.auth/functions nos paths migrados').toEqual([]);
  });

  it('whenDefaultsMigrationInspected_thenItWasNotTouched', () => {
    const changed = git([
      'diff',
      '--name-only',
      '--',
      'supabase/migrations/0026_default_categories.sql',
    ]);
    expect(changed.trim()).toBe('');
  });

  it('whenLocalMigrationsInspected_thenTheyAreAdditiveAndIdempotent', () => {
    const migrations = [
      path.resolve(process.cwd(), 'migrations/002_cliente_categories.sql'),
      path.resolve(process.cwd(), 'migrations/003_cliente_accounts.sql'),
    ];
    for (const file of migrations) {
      const sql = readFileSync(file, 'utf8');
      expect(sql).toContain('CREATE TABLE IF NOT EXISTS');
      expect(sql).toMatch(/CREATE (?:UNIQUE )?INDEX IF NOT EXISTS/);
      expect(sql).not.toMatch(/\bDROP\s+TABLE\b/i);
      expect(sql).not.toMatch(/\bDELETE\s+FROM\b/i);
      expect(sql).not.toMatch(/\bTRUNCATE\b/i);
      expect(sql).not.toMatch(/INSERT\s+INTO\s+cliente\.categories/i);
    }
  });
});
