import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/** NFR-02 — varredura literal: dono do token, GUC, 0 `auth.uid()`/tenant/PII. */
const OFX_SRC = path.resolve(process.cwd(), 'apps/cliente/src/ofx');

describe('NFR-02 — superfície de isolamento do módulo ofx', () => {
  it('whenSourceIsScanned_thenNoLegacyIdentityOrTenantFields', () => {
    const files = readdirSync(OFX_SRC)
      .filter((name) => name.endsWith('.ts'))
      .map((name) => ({ name, text: readFileSync(path.join(OFX_SRC, name), 'utf8') }));
    expect(files.length).toBeGreaterThan(0);
    for (const { name, text } of files) {
      expect(text, name).not.toMatch(/auth\.uid\(\)/);
      expect(text, name).not.toMatch(/tenant_id/);
      expect(text, name).not.toMatch(/\bselect\s+\*\b/i);
      expect(text, name).not.toMatch(/isWriteConflict/);
    }
    const service = files.find((file) => file.name === 'ofx.service.ts')?.text ?? '';
    expect(service).toContain("Principal.sub");
    expect(service).toContain("set_config('app.cliente_sub'");
    expect(service).toContain('recalcAccountBalances');
    expect(service).not.toMatch(/\brecalcAccount\s*\(/);
  });

  it('whenAppModuleIsScanned_thenOfxModuleIsRegistered', () => {
    const module = readFileSync(
      path.resolve(process.cwd(), 'apps/cliente/src/app.module.ts'),
      'utf8',
    );
    expect(module).toMatch(/OfxModule/);
  });
});
