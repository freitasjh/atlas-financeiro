import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const MODULE_ROOT = path.resolve(__dirname, '../src/admin-writes');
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

describe('fronteira do admin-writes (NFR-01/NFR-02)', () => {
  it('whenDomainScanned_thenZeroFrameworkDrizzlePgSqlOrSupabase', () => {
    const offenders: Array<{ file: string; specifier: string }> = [];
    for (const file of tsFiles(DOMAIN)) {
      for (const specifier of importsOf(file)) {
        const forbidden =
          specifier.startsWith('@nestjs/') ||
          specifier.startsWith('@nestjs') ||
          specifier.startsWith('drizzle-orm') ||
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

  it('whenModuleScanned_thenNoMfaPendingNoGlobalNoForgedClaims', () => {
    for (const file of tsFiles(MODULE_ROOT)) {
      const source = readFileSync(file, 'utf8');
      expect(source, file).not.toContain('AllowMfaPending');
      expect(source, file).not.toMatch(/@Global\s*\(\s*\)/);
      expect(source, file).not.toContain('request.jwt');
      expect(source, file).not.toMatch(/auth\.uid\s*\(/);
      expect(source, file).not.toContain('is_admin()');
      expect(source, file).not.toContain('is_super_admin()');
    }
  });

  it('whenModuleDeclared_thenExportsOnlyPublicFacade', () => {
    const source = readFileSync(path.join(MODULE_ROOT, 'admin-writes.module.ts'), 'utf8');
    const exportsBlock = /exports:\s*\[([^\]]*)\]/.exec(source)?.[1] ?? '';
    expect(exportsBlock.trim()).toBe('AdminWritesFacade');
  });

  it('whenPublicEntrypointRead_thenExportsNoAdapter', () => {
    const source = readFileSync(path.join(MODULE_ROOT, 'public', 'index.ts'), 'utf8');
    expect(source).not.toContain('adapters/');
    expect(source).toContain('AdminWritesFacade');
  });

  it('whenMigration014Read_thenMinimalGrantsNoNewFunctionsNoRoleBypass', () => {
    const sql = readFileSync(
      path.resolve(__dirname, '../../../migrations/014_control_plane_admin_writes.sql'),
      'utf8',
    );
    expect(sql).not.toMatch(/CREATE\s+(OR\s+REPLACE\s+)?FUNCTION/i);
    expect(sql).not.toMatch(/ALTER\s+ROLE[^;]*BYPASSRLS/i);
    expect(sql).toContain('control_plane_app_role');
    expect(sql).toMatch(/GRANT SELECT, UPDATE, INSERT ON public\.tenant_subscriptions/i);
    expect(sql).toMatch(/GRANT INSERT, SELECT ON private\.plan_quota_overrides/i);
  });
});
