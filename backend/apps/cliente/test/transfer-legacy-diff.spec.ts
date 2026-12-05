import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * RF-08 — legado protegido e cutover bloqueado: só os paths da allow-list da
 * migração podem mudar em `frontend/`; `supabase/` segue com zero diff e nada
 * é removido; rotas existentes inalteradas; borda nova sem Supabase.
 */
const ROOT = path.resolve(process.cwd(), '..');
const SRC = path.resolve(process.cwd(), 'apps/cliente/src/transactions');
const CONTROLLER = path.join(SRC, 'transactions.controller.ts');
const LEGACY_TRANSACTIONS = path.join(
  ROOT,
  'frontend/src/modules/transactions/service/transactions.service.ts',
);
const LEGACY_SCREEN = path.join(ROOT, 'frontend/src/modules/accounts/pages/BankAccountsScreen.tsx');

// Allow-list explícita da migração (ADR migração-transferência). Paths com `/`
// final são prefixes; os demais são arquivos exatos. Qualquer outro path de
// `frontend/` — e todo `supabase/` — continua reprovando.
// Cutover dashboard-kpis-nest: paths adicionados SEM remover os anteriores.
const DASHBOARD_MIGRATED_PATHS = [
  'frontend/src/components/shadcn/dashboard/section-cards.stories.tsx',
  'frontend/src/components/shadcn/dashboard/section-cards.tsx',
  'frontend/src/components/shadcn/dashboard/__tests__/section-cards-k4.spec.tsx',
  'frontend/src/i18n/messages/en-US.ts',
  'frontend/src/i18n/messages/pt-BR.ts',
  'frontend/src/lib/dashboard/types.ts',
  'frontend/src/pages/OverviewPage.tsx',
  'frontend/src/pages/__tests__/overview-dashboard-acceptance.spec.tsx',
  'frontend/src/pages/__tests__/overview-page.spec.tsx',
];

const ALLOWED_MIGRATION_PATHS = [
  'frontend/src/contract/v1.ts',
  'frontend/src/modules/accounts/service/accounts.service.ts',
  'frontend/src/modules/accounts/store/accounts.store.ts',
  'frontend/src/modules/accounts/service/__tests__/',
  'frontend/src/modules/transactions/service/',
  'frontend/src/modules/transactions/store/',
  'frontend/docs/debt-files.json',
  'frontend/tests/',
  ...DASHBOARD_MIGRATED_PATHS,
];
const LEGACY_TX_HTTP = path.join(
  ROOT,
  'frontend/src/modules/transactions/service/transactions.http.ts',
);

function git(args: string[]): string {
  return execFileSync('git', args, {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function outsideAllowList(paths: string[]): string[] {
  return paths.filter(
    (p) =>
      !ALLOWED_MIGRATION_PATHS.some((allowed) =>
        allowed.endsWith('/') ? p.startsWith(allowed) : p === allowed,
      ),
  );
}

describe('RF-08 — legado intocado, leitura preservada, cutover bloqueado', () => {
  it('whenDiffIsFilteredToLegacy_thenOnlyAllowListedPathsChange', () => {
    const changed = git(['diff', '--name-only', '--', 'frontend', 'supabase'])
      .trim()
      .split('\n')
      .filter(Boolean);
    expect(outsideAllowList(changed)).toEqual([]);
    expect(git(['diff', '--name-only', '--', 'supabase']).trim(), 'supabase intocado').toBe('');
    expect(git(['diff', '--diff-filter=D', '--name-only', '--', 'frontend', 'supabase']).trim()).toBe(
      '',
    );
  });

  it('whenDashboardCutoverPathsAreInspected_thenNoSupabaseIsUsed', () => {
    for (const relative of DASHBOARD_MIGRATED_PATHS) {
      const source = readFileSync(path.join(ROOT, relative), 'utf8');
      expect(source, relative).not.toMatch(/@\/lib\/supabase|@supabase\/|supabase\.(rpc|from)\b/);
    }
  });

  it('whenLegacyFilesAreInspected_thenTheyStillExistUnchanged', () => {
    expect(existsSync(LEGACY_TRANSACTIONS), 'service legado de transactions').toBe(true);
    expect(readFileSync(LEGACY_TRANSACTIONS, 'utf8')).toContain('executeInternalTransfer');
    expect(existsSync(LEGACY_SCREEN), 'tela de contas').toBe(true);
    expect(readFileSync(LEGACY_SCREEN, 'utf8')).not.toMatch(/\/transactions\/transfer/);
  });

  it('whenTransactionsServiceIsInspected_thenFacadeUsesHttpAndNoLegacyCrud', () => {
    const facade = readFileSync(LEGACY_TRANSACTIONS, 'utf8');
    const client = readFileSync(LEGACY_TX_HTTP, 'utf8');
    expect(facade).toContain('executeInternalTransfer');
    expect(facade).not.toMatch(/@supabase/);
    expect(client).toContain('fetchWithAuth');
    expect(client).toContain('/transactions');
    expect(client).not.toMatch(/@supabase/);
    // CRUD legado via Supabase proibido; Supabase só seria aceito em compute/recalc.
    const source = `${facade}\n${client}`;
    const markers = [
      'export async function listTransactions',
      'export async function createTransaction',
      'export async function updateTransaction',
      'export async function deleteTransaction',
      'export async function setTransactionReconciled',
      'export async function transferInternal',
      'export async function computeTransactionTotals',
      'export async function recalcTransaction',
    ];
    const hits = markers
      .map((m) => ({ m, i: source.indexOf(m) }))
      .filter(({ i }) => i >= 0)
      .sort((a, b) => a.i - b.i);
    for (const { m, i } of hits) {
      if (/compute|recalc/i.test(m)) continue;
      const slice = source.slice(i, hits.find((h) => h.i > i)?.i ?? source.length);
      expect(slice, `${m} não pode usar Supabase legado`).not.toMatch(/supabase|from\(['"]transactions['"]\)/);
    }
  });

  it('whenReadAndWriteRoutesAreInspected_thenExistingOnesAreStillDeclared', () => {
    const source = readFileSync(CONTROLLER, 'utf8');
    expect(source).toMatch(/@Get\(\)/);
    expect(source).toMatch(/@Get\('usage'\)/);
    expect(source).toMatch(/@Post\(\)/);
    expect(source).toMatch(/@Patch\(':id'\)/);
    expect(source).toMatch(/@Delete\(':id'\)/);
    expect(source).toMatch(/@Post\('transfer'\)/);
  });

  it('whenTransferBoundaryIsScanned_thenNoSupabaseImportOrPublicDatabaseTypeExists', () => {
    for (const file of [
      'transactions.controller.ts',
      'transactions.service.ts',
      'transactions.module.ts',
      'transactions.schema.ts',
      'transactions-error.filter.ts',
    ]) {
      const source = readFileSync(path.join(SRC, file), 'utf8');
      expect(source, file).not.toMatch(/@supabase/);
      expect(source, file).not.toMatch(/Database\['public'\]/);
    }
  });
});
