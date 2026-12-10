import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const MODULE_ROOT = path.resolve(__dirname, '../src/admin-reads');
const DOMAIN = path.join(MODULE_ROOT, 'domain');

function tsFiles(directory: string): string[] {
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

describe('fronteira do admin-reads (NFR-01/NFR-02)', () => {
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

  it('whenModuleScanned_thenNoMfaPendingBypassNoLegacyGateAndNoGlobal', () => {
    for (const file of tsFiles(MODULE_ROOT)) {
      const source = readFileSync(file, 'utf8');
      expect(source, file).not.toContain('AllowMfaPending');
      expect(source, file).not.toMatch(/auth\.uid\s*\(/);
      expect(source, file).not.toMatch(/auth\.jwt\s*\(/);
      expect(source, file).not.toMatch(/@Global\s*\(\s*\)/);
      expect(source, file).not.toContain('is_admin()');
      expect(source, file).not.toContain('is_super_admin()');
      expect(source, file).not.toContain('set_config');
    }
  });

  it('whenModuleDeclared_thenExportsOnlyPublicFacade', () => {
    const source = readFileSync(path.join(MODULE_ROOT, 'admin-reads.module.ts'), 'utf8');
    const exportsBlock = /exports:\s*\[([^\]]*)\]/.exec(source)?.[1] ?? '';
    expect(exportsBlock.trim()).toBe('AdminReadsFacade');
  });

  it('whenPublicEntrypointRead_thenExportsNoAdapter', () => {
    const source = readFileSync(path.join(MODULE_ROOT, 'public', 'index.ts'), 'utf8');
    expect(source).not.toContain('adapters/');
    expect(source).toContain('AdminReadsFacade');
  });

  it('whenMigration013Read_thenReserveBCreatesNoFunctions', () => {
    const sql = readFileSync(
      path.resolve(__dirname, '../../../migrations/013_control_plane_admin_reads.sql'),
      'utf8',
    );
    expect(sql).not.toMatch(/CREATE\s+(OR\s+REPLACE\s+)?FUNCTION/i);
    expect(sql).not.toMatch(/auth\.uid|auth\.jwt/);
    expect(sql).toContain('reserva TS');
  });
});
