import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const MODULE_ROOT = path.resolve(__dirname, '../src/operator-auth');
const DOMAIN = path.join(MODULE_ROOT, 'domain');
const APPLICATION = path.join(MODULE_ROOT, 'application');
const ADAPTERS = path.join(MODULE_ROOT, 'adapters');
const PUBLIC = path.join(MODULE_ROOT, 'public');
const AUTH_ROOT = path.resolve(__dirname, '../src/auth');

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

function resolved(file: string, specifier: string): string | null {
  if (!specifier.startsWith('.')) return null;
  return path.resolve(path.dirname(file), specifier);
}

describe('fronteira modular do operator-auth (RF-08/NFR-01)', () => {
  it('whenDomainScanned_thenZeroFrameworkDrizzleSqlPgOrSupabase', () => {
    const offenders: Array<{ file: string; specifier: string }> = [];
    for (const file of tsFiles(DOMAIN)) {
      for (const specifier of importsOf(file)) {
        const forbidden =
          specifier.startsWith('@nestjs/') ||
          specifier === 'drizzle-orm' ||
          specifier.startsWith('drizzle-orm/') ||
          specifier === 'pg' ||
          specifier.startsWith('@supabase/') ||
          specifier.startsWith('@nestjs');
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

  it('whenDomainImports_thenOnlyPureLibsAndOwnFiles', () => {
    const allowed = (specifier: string): boolean =>
      specifier.startsWith('@security/') ||
      specifier.startsWith('node:') ||
      specifier.startsWith('.');
    const offenders: Array<{ file: string; specifier: string }> = [];
    for (const file of tsFiles(DOMAIN)) {
      for (const specifier of importsOf(file)) {
        if (!allowed(specifier)) offenders.push({ file: path.relative(MODULE_ROOT, file), specifier });
      }
    }
    expect(offenders).toEqual([]);
  });

  it('whenLayersInspected_thenDomainNeverImportsOuterLayers', () => {
    for (const file of tsFiles(DOMAIN)) {
      for (const specifier of importsOf(file)) {
        const target = resolved(file, specifier);
        if (target === null) continue;
        expect(target.startsWith(APPLICATION), `${file} importa application`).toBe(false);
        expect(target.startsWith(ADAPTERS), `${file} importa adapters`).toBe(false);
      }
    }
    for (const file of tsFiles(APPLICATION)) {
      for (const specifier of importsOf(file)) {
        const target = resolved(file, specifier);
        if (target === null) continue;
        expect(target.startsWith(ADAPTERS), `${file} importa adapters`).toBe(false);
      }
    }
  });

  it('whenAdaptersAndPublicInspected_thenNoCrossModuleInternalImport', () => {
    for (const file of [...tsFiles(ADAPTERS), ...tsFiles(PUBLIC), path.join(MODULE_ROOT, 'operator-auth.module.ts')]) {
      for (const specifier of importsOf(file)) {
        const target = resolved(file, specifier);
        if (target === null) continue;
        if (target.startsWith(AUTH_ROOT)) {
          expect(
            target.startsWith(path.join(AUTH_ROOT, 'public')),
            `${path.relative(MODULE_ROOT, file)} importa auth fora de public/: ${specifier}`,
          ).toBe(true);
        }
      }
    }
  });

  it('whenModuleDeclared_thenExportsOnlyPublicFacadeAndNoGlobal', () => {
    const source = readFileSync(path.join(MODULE_ROOT, 'operator-auth.module.ts'), 'utf8');
    expect(source).not.toMatch(/@Global\s*\(\s*\)/);
    const exportsBlock = /exports:\s*\[([^\]]*)\]/.exec(source)?.[1] ?? '';
    expect(exportsBlock.trim()).toBe('OperatorAuthFacade');
  });

  it('whenPublicEntrypointRead_thenItExportsNoAdapter', () => {
    const source = readFileSync(path.join(PUBLIC, 'index.ts'), 'utf8');
    expect(source).not.toContain('adapters/');
    expect(source).toContain('OperatorAuthFacade');
  });

  it('whenPortsReviewed_thenEveryPortNamesAnExternalBoundary', () => {
    const source = readFileSync(path.join(DOMAIN, 'ports.ts'), 'utf8');
    const interfaces = [...source.matchAll(/export interface (\w+)/g)].map((match) => match[1]);
    const allowedSuffix =
      /(Repository|Verifier|Cipher|Issuer|Clock|ThrottlePort|TtlConfig|EncryptedSecret)$/;
    expect(interfaces.filter((name) => !allowedSuffix.test(name))).toEqual([]);
  });
});
