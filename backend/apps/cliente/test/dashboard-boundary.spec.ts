import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * RF-01/RF-04/RF-05/NFR-02 — varreduras literais da fatia. Nenhuma afirmação
 * de isolamento em produção: E2 permanece aberto; golden R1 segue BLOQUEADO.
 */
const ROOT = process.cwd();
const DIR = path.join(ROOT, 'apps/cliente/src/dashboard');
const CONTRACT = path.join(ROOT, 'libs/shared-contracts/src/v1/index.ts');
const statuses = ['dashboard.module.ts', 'dashboard.controller.ts', 'dashboard.service.ts'];

function source(file: string): string {
  return readFileSync(path.join(DIR, file), 'utf8');
}

describe('RF-01/RF-05 — registro, dono do token e superfícies proibidas', () => {
  it('whenAppModuleIsRead_thenDashboardModuleIsRegisteredOnce', () => {
    const appModule = readFileSync(path.join(ROOT, 'apps/cliente/src/app.module.ts'), 'utf8');
    expect(appModule).toContain("from './dashboard/dashboard.module'");
    expect(appModule.match(/DashboardModule/g)?.length).toBe(2);
  });

  it('whenSourcesAreScanned_thenNoLegacyIdentityOrSupabaseSurface', () => {
    const contract = readFileSync(CONTRACT, 'utf8');
    for (const file of statuses) {
      const text = source(file);
      expect(text, file).not.toMatch(/auth\.uid\s*\(/);
      expect(text, file).not.toMatch(/SET\s+ROLE/i);
      expect(text, file).not.toMatch(/AT\s+TIME\s+ZONE/i);
      expect(text, file).not.toMatch(/toLocaleDateString/);
      expect(text, file).not.toMatch(/@supabase/);
      expect(text, file).not.toMatch(/k4_open_invoices_cents/);
    }
    expect(contract).not.toMatch(/k4_open_invoices_cents/);
  });

  it('whenServiceIsRead_thenOwnerGucAndEveryQueryIsScoped', () => {
    const service = source('dashboard.service.ts');
    expect(service).toContain("set_config('app.cliente_sub'");
    expect(service).toContain('true)');
    expect(service).toContain('NotFoundException');
    expect(service.match(/eq\(transactions\.userId, userId\)/g)?.length).toBeGreaterThanOrEqual(5);
    expect(service).toContain('eq(accounts.userId, userId)');
    expect(service.match(/isTransfer/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it('whenContractIsRead_thenAdditiveSchemasAndAliasesExist', () => {
    const contract = readFileSync(CONTRACT, 'utf8');
    for (const symbol of [
      'dashboardKpisEnvelope',
      'dashboardKpisResponse',
      'kpiEnvelope',
      'kpiResponse',
      'kpiSeriesSchema',
      'monthlySeriesPointSchema',
      'topCategorySchema',
      'mtdWindowSchema',
    ]) {
      expect(contract, symbol).toContain(`export const ${symbol}`);
    }
    expect(contract).toContain('z.strictObject');
    expect(contract).toContain("z.literal('v1')");
  });

  it('whenGoldenStatusIsRead_thenItIsBlockedWithoutInventedBaseline', () => {
    const artifact = readFileSync(
      path.join(ROOT, 'apps/cliente/test/dashboard-golden-status.md'),
      'utf8',
    );
    expect(artifact).toContain('BLOQUEADO');
    expect(artifact).toContain('D-02');
    expect(artifact).toContain('M4');
    expect(artifact).not.toMatch(/\d+\s*cêntimos\s*de\s*divergência/);
  });
});
