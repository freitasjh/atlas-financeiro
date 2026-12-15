import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const FRONTEND_ROOT = path.resolve(__dirname, '../../../../frontend');
const MANIFEST_PATH = path.join(FRONTEND_ROOT, 'docs/debt-files.json');

// Tokens montados em partes: o validador não traz o literal que procura (regra do gate de dívida).
const DEBT_TOKEN = ['supa', 'base'].join('');
const DEBT_MARKER = ['DEBT', 'SUPABASE'].join('-');

interface MigratedEntry {
  path: string;
  motivo: string;
}

interface DebtManifest {
  version: number;
  generated: string;
  marker: string;
  description: string;
  source: string;
  files: string[];
  dono?: string;
  revisado_por?: string;
  data?: string;
  authMigratedToNest?: MigratedEntry[];
  httpMigratedToNest?: MigratedEntry[];
}

/** Saídas do acoplamento de auth (AUTH-10) — nunca reintroduzir como dívida. */
const MIGRATED_AUTH: readonly string[] = [
  'src/components/shadcn/auth/__tests__/auth-surface-i18n-touch.spec.tsx',
  'src/components/shadcn/auth/login-form.test.tsx',
  'src/components/shadcn/auth/login-form.tsx',
  'src/pages/LoginPage.tsx',
  'src/store/auth-store.test.ts',
  'src/store/auth-store.ts',
];

/** Saídas do CRUD accounts→Nest, categories e cards-cutover (fachada HTTP, sem token). */
const HTTP_MIGRATED_TO_NEST: readonly string[] = [
  'src/modules/accounts/service/__tests__/accounts-create.spec.ts',
  'src/modules/accounts/service/__tests__/accounts-update.spec.ts',
  'src/modules/accounts/service/__tests__/delete-account.spec.ts',
  'src/modules/categories/service/categories.service.ts',
  'src/modules/categories/pages/CategoriesScreen.tsx',
  'src/modules/accounts/hooks/useCategoryNames.ts',
  'src/modules/accounts/hooks/useOfxLookups.ts',
  'src/modules/credit-cards/pages/CardsScreen.tsx',
  'src/modules/credit-cards/service/credit-cards.service.ts',
  'src/modules/credit-cards/service/__tests__/card-purchase.spec.ts',
  'src/modules/credit-cards/service/__tests__/credit-cards-guards.spec.ts',
  'src/modules/credit-cards/service/__tests__/credit-cards.service.spec.ts',
  'src/modules/credit-cards/service/__tests__/set-default-card.spec.ts',
  'src/modules/accounts/service/ofx-import.service.ts',
  'src/modules/accounts/service/__tests__/ofx-import.service.spec.ts',
  'src/modules/budgets/service/budgets.service.ts',
  'src/modules/budgets/pages/BudgetsScreen.tsx',
  'src/modules/budgets/service/__tests__/budgets.service.spec.ts',
  // auth-flows-nest: signup, recuperação, troca e ponte do fragmento.
  'src/boot/__tests__/auth-hash-bootstrap.spec.ts',
  'src/boot/auth-hash-bootstrap.ts',
  'src/components/auth/SignupForm.tsx',
  'src/components/shadcn/auth/forgot-password-form.test.tsx',
  'src/components/shadcn/auth/forgot-password-form.tsx',
  'src/lib/auth-hash-intent.ts',
  'src/lib/pending-password-setup.ts',
  'src/pages/SetPasswordPage.tsx',
  'src/pages/__tests__/public-signup.spec.tsx',
  'src/pages/__tests__/set-password-page-reload-fallback.spec.tsx',
  // control-plane-admin-reads-nest RF-10: 13 leituras via HTTP v1; internal-client.ts segue pinado pelas 4 escritas.
  'src/internal/data/internal-reads.http.ts',
  // control-plane-admin-writes-nest RF-11: 4 escritas via HTTP v1.
  'src/internal/data/internal-writes.http.ts',
  // control-plane-edge-auth-nest RF-11: recuperação via HTTP v1 (envelope v1,
  // sessão do control-plane); internal-client.ts sem acoplamento herdado.
  'src/internal/data/internal-client.ts',
  'src/internal/data/mfa-recovery-codes.service.ts',
  'src/internal/data/mfa-recovery-codes.service.spec.ts',
  'src/internal/data/__tests__/mfa-recovery-client.spec.ts',
];

/** Pontos que seguem dívida: nenhum pin interno restou após o cutover edge-auth. */
const STILL_DEBT: readonly string[] = [];

function readManifest(): DebtManifest {
  return JSON.parse(readFileSync(MANIFEST_PATH, 'utf8')) as DebtManifest;
}

function ownershipErrors(manifest: DebtManifest): string[] {
  const errors: string[] = [];
  if (manifest.dono !== 'frontend-engineer') errors.push('dono');
  if (manifest.revisado_por !== 'code-reviewer') errors.push('revisado_por');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(manifest.data ?? '')) errors.push('data');
  return errors;
}

describe('AUTH-13 — inventário de dívida honesto (66 entradas + 6 saídas auth + 34 HTTP Nest)', () => {
  it('whenInventoryValidated_thenDebtEntriesPreserved', () => {
    const manifest = readManifest();

    expect(manifest.marker).toBe(DEBT_MARKER);
    expect(manifest.files).toHaveLength(66);
    expect(new Set(manifest.files).size, 'entradas duplicadas').toBe(66);

    for (const rel of manifest.files) {
      const abs = path.join(FRONTEND_ROOT, rel);
      expect(existsSync(abs), `${rel} inexistente`).toBe(true);
      expect(
        readFileSync(abs, 'utf8').toLowerCase().includes(DEBT_TOKEN),
        `${rel} sem token real de acoplamento`,
      ).toBe(true);
    }

    for (const rel of STILL_DEBT) {
      expect(manifest.files, `${rel} não pode sair da dívida`).toContain(rel);
    }
  });

  it('whenOwnerOrReviewerMissing_thenFails', () => {
    const manifest = readManifest();

    expect(ownershipErrors(manifest), 'manifesto real sem dono/revisão/data').toEqual([]);

    const broken = { ...manifest, dono: undefined, revisado_por: undefined, data: undefined };
    expect(ownershipErrors(broken)).toEqual(['dono', 'revisado_por', 'data']);
  });

  it('whenMigratedAuthCallsListed_thenNoFakeDebt', () => {
    const manifest = readManifest();
    const migrated = manifest.authMigratedToNest ?? [];

    expect(migrated.map((entry) => entry.path)).toEqual([...MIGRATED_AUTH]);
    for (const entry of migrated) {
      expect(entry.motivo, `${entry.path} sem motivo`).toBeTruthy();
      expect(manifest.files, `${entry.path} reintroduzido como dívida falsa`).not.toContain(entry.path);

      const abs = path.join(FRONTEND_ROOT, entry.path);
      expect(existsSync(abs), `${entry.path} inexistente`).toBe(true);
      expect(
        readFileSync(abs, 'utf8').toLowerCase().includes(DEBT_TOKEN),
        `${entry.path} ainda acoplado — não é saída migrada`,
      ).toBe(false);
    }
  });

  it('whenHttpMigratedToNestListed_thenExistWithoutTokenAndOutsideFiles', () => {
    const manifest = readManifest();
    const migrated = manifest.httpMigratedToNest ?? [];

    expect(migrated.map((entry) => entry.path)).toEqual([...HTTP_MIGRATED_TO_NEST]);
    for (const entry of migrated) {
      expect(entry.motivo, `${entry.path} sem motivo`).toBeTruthy();
      expect(manifest.files, `${entry.path} reintroduzido como dívida falsa`).not.toContain(
        entry.path,
      );

      const abs = path.join(FRONTEND_ROOT, entry.path);
      expect(existsSync(abs), `${entry.path} inexistente`).toBe(true);
      expect(
        readFileSync(abs, 'utf8').toLowerCase().includes(DEBT_TOKEN),
        `${entry.path} ainda acoplado — não é saída migrada`,
      ).toBe(false);
    }
  });
});
