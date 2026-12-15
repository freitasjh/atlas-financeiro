import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const MODULE_ROOT = path.resolve(__dirname, '../src/operator-auth/recovery-codes');
const DOMAIN = path.join(MODULE_ROOT, 'domain');

function tsFiles(directory: string): string[] {
  if (!existsSync(directory)) return [];
  const result: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) result.push(...tsFiles(full));
    else if (entry.name.endsWith('.ts')) result.push(full);
  }
  return result;
}

function importsOf(file: string): string[] {
  const source = readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:])\/\/.*$/gm, '$1 ');
  return [...source.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)].map((match) => match[1]);
}

describe('fronteira do recovery-codes (NFR-01/NFR-02)', () => {
  it('whenDomainScanned_thenZeroFrameworkDrizzlePgSqlOrSupabase', () => {
    const offenders: Array<{ file: string; specifier: string }> = [];
    for (const file of tsFiles(DOMAIN)) {
      for (const specifier of importsOf(file)) {
        const forbidden =
          specifier.startsWith('@nestjs') ||
          specifier === 'drizzle-orm' ||
          specifier.startsWith('drizzle-orm/') ||
          specifier === 'pg' ||
          specifier.startsWith('@supabase/');
        if (forbidden) offenders.push({ file: path.relative(MODULE_ROOT, file), specifier });
      }
    }
    expect(offenders).toEqual([]);
  });

  it('whenDomainScanned_thenNoSqlStatements', () => {
    const forbidden = /(?:^|\s)(?:SELECT\s+.+\s+FROM|INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|CREATE\s+TABLE|ALTER\s+TABLE)\b/i;
    const offenders = tsFiles(DOMAIN).filter((file) => {
      const source = readFileSync(file, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, ' ')
        .replace(/(^|[^:])\/\/.*$/gm, '$1 ');
      return forbidden.test(source);
    });
    expect(offenders).toEqual([]);
  });

  it('whenSubcontextScanned_thenNoForgedClaimsNoProxyNoServiceRoleShortcut', () => {
    for (const file of tsFiles(MODULE_ROOT)) {
      const source = readFileSync(file, 'utf8');
      expect(source, file).not.toContain('request.jwt');
      expect(source, file).not.toContain('mfa_recovery_consume');
      expect(source, file).not.toMatch(/service_role/);
      expect(source, file).not.toMatch(/@Global\s*\(\s*\)/);
    }
  });

  it('whenAllowMfaPendingScanned_thenOnlyConsumeRoute', () => {
    const controller = readFileSync(
      path.join(MODULE_ROOT, 'adapters/http/recovery-codes.controller.ts'),
      'utf8',
    );
    const occurrences = [...controller.matchAll(/@AllowMfaPending\(\)/g)];
    expect(occurrences).toHaveLength(1);
    const consumeIndex = controller.indexOf("async consume(");
    expect(controller.indexOf('@AllowMfaPending()')).toBeLessThan(consumeIndex);
    expect(controller.indexOf('@AllowMfaPending()')).toBeGreaterThan(controller.lastIndexOf("async regenerate("));
  });

  it('whenMigration015Read_thenNoDataNoLegacyRefNoFunctionsNoBypassGrantsMinimal', () => {
    const sql = readFileSync(
      path.resolve(__dirname, '../../../migrations/015_control_plane_recovery_codes.sql'),
      'utf8',
    );
    expect(sql).not.toMatch(/CREATE\s+(OR\s+REPLACE\s+)?FUNCTION/i);
    expect(sql).not.toMatch(/BYPASSRLS/i);
    expect(sql).not.toMatch(/public\./i);
    expect(sql).not.toMatch(/INSERT\s+INTO/i);
    expect(sql).not.toMatch(/COPY\s/i);
    expect(sql).not.toContain('aal_grants');
    for (const table of [
      'operator_recovery_code_sets',
      'operator_recovery_codes',
      'operator_recovery_attempts',
      'operator_recovery_audit',
    ]) {
      expect(sql, table).toContain(`control_plane.${table}`);
    }
    expect(sql).toMatch(/FORCE ROW LEVEL SECURITY/i);
    expect(sql).toMatch(/GRANT SELECT, INSERT ON control_plane\.operator_recovery_audit/i);
    expect(sql).not.toMatch(/GRANT[^;]*UPDATE[^;]*operator_recovery_audit/i);
    expect(sql).not.toMatch(/GRANT[^;]*DELETE/i);
  });

  it('whenPublicEntrypointRead_thenExportsFacadeNoAdapter', () => {
    const source = readFileSync(
      path.resolve(__dirname, '../src/operator-auth/recovery-codes/public/recovery-codes.facade.ts'),
      'utf8',
    );
    expect(source).toContain('RecoveryCodesFacade');
    expect(source).not.toContain('adapters/');
    const entrypoint = readFileSync(
      path.resolve(__dirname, '../src/operator-auth/public/index.ts'),
      'utf8',
    );
    expect(entrypoint).toContain('RecoveryCodesFacade');
  });
});
