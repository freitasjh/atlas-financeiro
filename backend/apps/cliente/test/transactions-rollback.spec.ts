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
 * RF-08 — rollback aditivo: a `004` não remove dado nem tabela; o legado
 * continua presente e importável. O golden do rollback depende de RF-06, que
 * está BLOQUEADO por R1; o residual de ops fica declarado no handoff.
 */
const ROOT = path.resolve(process.cwd(), '..');
const MIGRATION = path.resolve(process.cwd(), 'migrations/004_cliente_transactions.sql');
const LEGACY_TRANSACTIONS = path.join(ROOT, 'frontend/src/modules/transactions/service/transactions.service.ts');
const LEGACY_CATEGORIES = path.join(ROOT, 'frontend/src/modules/categories/service/categories.service.ts');

function git(args: string[]): string {
  return execFileSync('git', args, {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

describe('RF-08 — rollback aditivo e legado intocado', () => {
  it('whenMigrationIsRead_thenItNeverDropsOrDeletesData', () => {
    const sql = readFileSync(MIGRATION, 'utf8');
    expect(sql).not.toMatch(/\bDROP\s+TABLE\b/i);
    expect(sql).not.toMatch(/\bDELETE\s+FROM\b/i);
    expect(sql).not.toMatch(/\bTRUNCATE\b/i);
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS');
  });

  it('whenLegacyConsumersAreInspected_thenTheyStillExist', () => {
    expect(existsSync(LEGACY_TRANSACTIONS), 'service legado de transactions').toBe(true);
    expect(existsSync(LEGACY_CATEGORIES), 'service legado de categories').toBe(true);
    expect(readFileSync(LEGACY_TRANSACTIONS, 'utf8')).toContain('listTransactions');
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
});
