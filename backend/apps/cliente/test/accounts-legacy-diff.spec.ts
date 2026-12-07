import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BUDGETS_MIGRATED_PATHS,
  budgetsMigratedSupabaseCalls,
  missingBudgetRenamedGuardsOrAuthFlows,
  outsideBudgetRenamedGuards,
} from './support/budgets-governance';
import {
  AUTH_FLOWS_MIGRATED_PATHS,
  authFlowsSupabaseCalls,
  missingAuthFlowsSubstitutes,
} from './support/auth-flows-governance';
import { INTERNAL_MIGRATED_PATHS } from './support/internal-cutover';

/**
 * RF-08 — legado protegido: só os paths da allow-list da migração podem mudar
 * em `frontend/`; `supabase/` segue com zero diff e nenhum arquivo é removido.
 * `POST /accounts/set-default` preservado; nenhuma linha legada é copiada.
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

// Cutover cards-invoices-nest: paths adicionados SEM remover os anteriores.
const CARDS_MIGRATED_PATHS = [
  'frontend/src/modules/categories/service/categories-consumers-cutover.spec.ts',
  'frontend/src/modules/credit-cards/components/CardPurchaseDialog.tsx',
  'frontend/src/modules/credit-cards/components/__tests__/card-purchase-dialog.spec.tsx',
  'frontend/src/modules/credit-cards/components/PayInvoiceDialog.tsx',
  'frontend/src/modules/credit-cards/components/__tests__/pay-invoice-dialog.spec.tsx',
  'frontend/src/modules/credit-cards/pages/CardsScreen.tsx',
  'frontend/src/modules/credit-cards/pages/__tests__/cards-screen.spec.tsx',
  'frontend/src/modules/credit-cards/service/cards.http.ts',
  'frontend/src/modules/credit-cards/service/__tests__/cards.http.spec.ts',
  'frontend/src/modules/credit-cards/service/__tests__/card-purchase.spec.ts',
  'frontend/src/modules/credit-cards/service/__tests__/credit-cards-guards.spec.ts',
  'frontend/src/modules/credit-cards/service/__tests__/credit-cards.service.spec.ts',
  'frontend/src/modules/credit-cards/service/__tests__/set-default-card.spec.ts',
  'frontend/src/modules/credit-cards/service/credit-cards.service.ts',
  'frontend/src/modules/credit-cards/store/__tests__/credit-cards.store.spec.ts',
  'frontend/src/modules/credit-cards/store/credit-cards.store.ts',
];

// Cutover ofx-import-nest: fachada HTTP, client, tela e specs — allow-list antiga preservada.
const OFX_MIGRATED_PATHS = [
  'frontend/src/modules/accounts/pages/ImportOfxPage.tsx',
  'frontend/src/modules/accounts/pages/__tests__/import-ofx-page-cutover.spec.tsx',
  'frontend/src/modules/accounts/service/ofx-import.service.ts',
  'frontend/src/modules/accounts/service/__tests__/ofx-import.service.spec.ts',
  'frontend/src/modules/accounts/service/ofx-import.http.ts',
  'frontend/src/modules/accounts/service/__tests__/ofx-import.http.spec.ts',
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
  ...CARDS_MIGRATED_PATHS,
  ...OFX_MIGRATED_PATHS,
  ...BUDGETS_MIGRATED_PATHS,
  ...AUTH_FLOWS_MIGRATED_PATHS,
  ...INTERNAL_MIGRATED_PATHS,
];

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

describe('RF-08 — legado intocado, set-default preservado, cutover bloqueado', () => {
  it('whenDiffIsFilteredToLegacy_thenOnlyAllowListedPathsChange', () => {
    const changed = git(['diff', '--name-only', '--', 'frontend', 'supabase'])
      .trim()
      .split('\n')
      .filter(Boolean);
    expect(outsideAllowList(changed)).toEqual([]);
    expect(git(['diff', '--name-only', '--', 'supabase']).trim(), 'supabase intocado').toBe('');
    const deleted = git(['diff', '--diff-filter=D', '--name-only', '--', 'frontend', 'supabase'])
      .trim()
      .split('\n')
      .filter(Boolean);
    expect(outsideBudgetRenamedGuards(deleted), 'só as 2 guards renomeadas podem sair').toEqual([]);
    expect(
      missingBudgetRenamedGuardsOrAuthFlows(deleted, ROOT),
      'as 2 renomeações devem existir ou a substituta auth-flows deve estar presente',
    ).toEqual([]);
  });

  it('whenDashboardCutoverPathsAreInspected_thenNoSupabaseIsUsed', () => {
    for (const relative of DASHBOARD_MIGRATED_PATHS) {
      const source = readFileSync(path.join(ROOT, relative), 'utf8');
      expect(source, relative).not.toMatch(/@\/lib\/supabase|@supabase\/|supabase\.(rpc|from)\b/);
    }
  });

  it('whenCardsCutoverPathsAreInspected_thenNoSupabaseIsUsed', () => {
    for (const relative of CARDS_MIGRATED_PATHS) {
      const source = readFileSync(path.join(ROOT, relative), 'utf8');
      expect(source, relative).not.toMatch(/@\/lib\/supabase|@supabase\/|supabase\.(rpc|from)\b/);
    }
  });

  it('whenOfxCutoverPathsAreInspected_thenNoSupabaseIsUsed', () => {
    for (const relative of OFX_MIGRATED_PATHS) {
      const source = readFileSync(path.join(ROOT, relative), 'utf8');
      expect(source, relative).not.toMatch(/@\/lib\/supabase|@supabase\/|supabase\.(rpc|from)\b/);
    }
  });

  it('whenBudgetsCutoverPathsAreInspected_thenNoSupabaseRpcOrFromIsUsed', () => {
    expect(budgetsMigratedSupabaseCalls(ROOT)).toEqual([]);
  });

  it('whenAuthFlowsCutoverPathsAreInspected_thenNoSupabaseAuthIsUsed', () => {
    expect(missingAuthFlowsSubstitutes(ROOT), 'substituta nomeada de auth').toEqual([]);
    expect(authFlowsSupabaseCalls(ROOT), '0 supabase.auth/functions nos paths migrados').toEqual([]);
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

  it('whenLegacyFrontendIsScanned_thenCrudGoesViaNestAndSupabaseOnlyInRecalc', () => {
    const source = readFileSync(LEGACY_ACCOUNTS, 'utf8');
    // Integração accounts→Nest (PR #21): CRUD via fetchWithAuth para /accounts.
    expect(source).toContain('fetchWithAuth');
    expect(source).toContain('/accounts');
    expect(source).toContain("from('accounts')");
    const controller = readFileSync(CONTROLLER, 'utf8');
    expect(controller, 'set-default preservado no Nest').toContain('set-default');
    expect(source).toMatch(/method:\s*'GET'/);
    expect(source).toMatch(/method:\s*'POST'/);
    expect(source).toMatch(/method:\s*'PATCH'/);
    expect(source).toMatch(/method:\s*'DELETE'/);
    // Envelopes v1 no caminho HTTP.
    for (const token of [
      'accountEnvelope',
      'accountListEnvelope',
      'createAccountRequest',
      'updateAccountRequest',
    ]) {
      expect(source, token).toContain(token);
    }
    // Supabase confinado ao recalc/saldo legado (a migrar depois): só
    // computeAccountBalance/recalcAccount/writeAccountBalance podem tocar
    // em from('accounts'); list/create/update/delete nunca.
    const markers = [
      'export async function listAccounts',
      'export async function createAccount',
      'export async function updateAccount',
      'export async function deleteAccount',
      'export async function computeAccountBalance',
      'async function writeAccountBalance',
      'export async function recalcAccount',
    ];
    const idx = markers.map((m) => ({ m, i: source.indexOf(m) }));
    for (const { m, i } of idx) expect(i, `${m} ausente`).toBeGreaterThanOrEqual(0);
    const ordered = [...idx].sort((a, b) => a.i - b.i);
    const slices = new Map(
      ordered.map((cur, k) => [cur.m, source.slice(cur.i, ordered[k + 1]?.i ?? source.length)]),
    );
    for (const fn of [
      'export async function listAccounts',
      'export async function createAccount',
      'export async function updateAccount',
      'export async function deleteAccount',
    ]) {
      expect(slices.get(fn), `${fn} não pode usar supabase`).not.toContain('supabase');
      expect(slices.get(fn), `${fn} não pode tocar em from('accounts')`).not.toContain(
        "from('accounts')",
      );
    }
    for (const fn of [
      'export async function computeAccountBalance',
      'async function writeAccountBalance',
      'export async function recalcAccount',
    ]) {
      expect(slices.has(fn), `${fn} ausente`).toBe(true);
    }
    const accountsHits = source.split("from('accounts')").length - 1;
    expect(accountsHits).toBeGreaterThanOrEqual(1);
    const allowedHits =
      (slices.get('export async function computeAccountBalance')?.split("from('accounts')").length ??
        1) -
      1 +
      ((slices.get('async function writeAccountBalance')?.split("from('accounts')").length ?? 1) -
        1);
    expect(allowedHits, 'from(accounts) fora do recalc legado').toBe(accountsHits);
  });
});
