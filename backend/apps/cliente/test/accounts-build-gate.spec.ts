import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * NFR-02 — a borda `accounts` compila a partir do contrato `v1` e não viola a
 * fronteira entre apps. Os comandos reais (`build`/`typecheck`/`test:gate`) são
 * executados no gate de entrega; este teste falha cedo se o script ou a
 * fronteira regredirem.
 */
const ROOT = process.cwd();
const PACKAGE = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as {
  scripts?: Record<string, string>;
};
const SRC = path.join(ROOT, 'apps/cliente/src/accounts');

describe('NFR-02 — build/typecheck/test:gate e fronteira', () => {
  it('whenPackageScriptsAreRead_thenBuildTypecheckAndGateExist', () => {
    expect(PACKAGE.scripts?.build).toBeTruthy();
    expect(PACKAGE.scripts?.typecheck).toBeTruthy();
    expect(PACKAGE.scripts?.['test:gate']).toBeTruthy();
  });

  it('whenAccountsBoundaryIsScanned_thenNoSupabaseCrossImportOrEmptyAny', () => {
    for (const file of [
      'accounts.controller.ts',
      'accounts.service.ts',
      'accounts.schema.ts',
      'accounts.module.ts',
      'accounts-error.filter.ts',
    ]) {
      const source = readFileSync(path.join(SRC, file), 'utf8');
      expect(source, file).not.toMatch(/@supabase/);
      expect(source, file).not.toMatch(/Database\['public'\]/);
      expect(source, file).not.toMatch(/from\s+['"][^'"]*control-plane/);
      expect(source, file).not.toMatch(/:\s*any\b/);
    }
  });

  it('whenContractImportIsInspected_thenItComesFromTheSharedV1', () => {
    const controller = readFileSync(path.join(SRC, 'accounts.controller.ts'), 'utf8');
    expect(controller).toContain("from '@shared/v1'");
    const service = readFileSync(path.join(SRC, 'accounts.service.ts'), 'utf8');
    expect(service).toContain("from '@shared/v1'");
  });
});
