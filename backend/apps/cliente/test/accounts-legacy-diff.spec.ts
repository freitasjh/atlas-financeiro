import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * RF-08 — legado intocado: nenhum arquivo de `frontend/`/`supabase/` editado ou
 * removido, `POST /accounts/set-default` preservado e nenhum consumidor troca
 * de origem. Cutover continua bloqueado; nenhuma linha legada é copiada.
 */
const ROOT = path.resolve(process.cwd(), '..');
const SRC = path.resolve(process.cwd(), 'apps/cliente/src/accounts');
const CONTROLLER = path.join(SRC, 'accounts.controller.ts');
const LEGACY_ACCOUNTS = path.join(
  ROOT,
  'frontend/src/modules/accounts/service/accounts.service.ts',
);
const LEGACY_STORE = path.join(ROOT, 'frontend/src/modules/accounts/store/accounts.store.ts');
const LEGACY_GUARD = path.join(ROOT, 'supabase/migrations/0016_account_delete_guard.sql');
const MIGRATION_006 = path.resolve(
  process.cwd(),
  'migrations/006_cliente_accounts_frontend.sql',
);

function git(args: string[]): string {
  return execFileSync('git', args, {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

describe('RF-08 — legado intocado, set-default preservado, cutover bloqueado', () => {
  it('whenDiffIsFilteredToLegacy_thenNoEditOrDeletionExists', () => {
    expect(git(['diff', '--name-only', '--', 'frontend', 'supabase']).trim()).toBe('');
    expect(
      git(['diff', '--diff-filter=D', '--name-only', '--', 'frontend', 'supabase']).trim(),
    ).toBe('');
  });

  it('whenLegacyFilesAreInspected_thenTheyStillExist', () => {
    for (const file of [LEGACY_ACCOUNTS, LEGACY_STORE, LEGACY_GUARD]) {
      expect(existsSync(file), path.relative(ROOT, file)).toBe(true);
    }
    const source = readFileSync(LEGACY_ACCOUNTS, 'utf8');
    for (const fn of [
      'listAccounts',
      'createAccount',
      'updateAccount',
      'deleteAccount',
      'computeAccountBalance',
      'recalcAccount',
    ]) {
      expect(source, fn).toContain(fn);
    }
  });

  it('whenControllerIsInspected_thenSetDefaultRouteAndSemanticsArePreserved', () => {
    const source = readFileSync(CONTROLLER, 'utf8');
    expect(source).toMatch(/@Post\('set-default'\)/);
    expect(source).toMatch(/@HttpCode\(204\)/);
    expect(source).toContain('setDefaultAccount');
  });

  it('whenBoundaryIsScanned_thenNoSupabaseImportOrPublicDatabaseTypeExists', () => {
    const files = [
      'accounts.controller.ts',
      'accounts.service.ts',
      'accounts.module.ts',
      'accounts.schema.ts',
      'accounts-error.filter.ts',
    ];
    for (const file of files) {
      const source = readFileSync(path.join(SRC, file), 'utf8');
      expect(source, file).not.toMatch(/@supabase/);
      expect(source, file).not.toMatch(/Database\['public'\]/);
    }
  });

  it('whenMigration006IsInspected_thenItCopiesNoLegacyRow', () => {
    const sql = readFileSync(MIGRATION_006, 'utf8');
    expect(sql).not.toMatch(/public\.accounts/i);
    expect(sql).not.toMatch(/\bINSERT\s+INTO\b/i);
    expect(sql).not.toMatch(/\bCOPY\b/i);
  });

  it('whenLegacyFrontendIsScanned_thenNoNewAccountsCrudCallWasWired', () => {
    const source = readFileSync(LEGACY_ACCOUNTS, 'utf8');
    expect(source).toContain("from('accounts')");
    expect(source).toContain('/accounts/set-default');
    expect(source).not.toMatch(/method:\s*'PATCH'/);
    expect(source).not.toMatch(/method:\s*'DELETE'/);
    expect(source).not.toMatch(/GET\s+\/accounts/);
  });
});
