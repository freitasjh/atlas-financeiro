import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * NFR-01 / RF-05 — fronteira do módulo `rules`: domínio puro (sem Nest,
 * Drizzle, driver PG, SQL ou Supabase), `public/` como única superfície e
 * nenhum decorador global. O gate autoritativo (`check-boundaries`) segue verde.
 */
const ROOT = process.cwd();
const RULES = path.join(ROOT, 'apps/cliente/src/rules');

function files(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...files(full));
    else if (entry.name.endsWith('.ts')) out.push(full);
  }
  return out;
}

function relative(file: string): string {
  return path.relative(ROOT, file);
}

describe('NFR-01 — fronteira do módulo rules e 0 Supabase', () => {
  it('whenDomainScanned_thenNoFrameworkDriverSqlOrSupabaseImport', () => {
    const domain = files(path.join(RULES, 'domain'));
    expect(domain.length).toBeGreaterThan(0);
    const forbidden: Array<[string, RegExp]> = [
      ['@nestjs', /@nestjs/],
      ['drizzle', /drizzle-orm/],
      ['pg', /from\s+['"]pg['"]/],
      ['supabase', /supabase/i],
      ['sql', /set_config|\bSELECT\b|\bINSERT\b|\bUPDATE\b|\bDELETE\b/],
    ];
    const violations: string[] = [];
    for (const file of domain) {
      const text = readFileSync(file, 'utf8');
      for (const [label, pattern] of forbidden) {
        if (pattern.test(text)) violations.push(`${relative(file)}: ${label}`);
      }
    }
    expect(violations).toEqual([]);
  });

  it('whenModuleScanned_thenNoGlobalNoClaimNoSecret', () => {
    const violations: string[] = [];
    const globalDecorator = ['@', 'Global'].join('');
    for (const file of files(RULES)) {
      const text = readFileSync(file, 'utf8');
      if (text.includes(`${globalDecorator}(`)) violations.push(`${relative(file)}: global`);
      if (/auth\.uid\(\)|request\.jwt/.test(text)) violations.push(`${relative(file)}: claim`);
      if (/service_role|VITE_SUPABASE/.test(text)) violations.push(`${relative(file)}: segredo`);
    }
    expect(violations).toEqual([]);
  });

  it('whenImportsScanned_thenOnlyPublicSurfaceIsCrossedByOtherModules', () => {
    const src = path.join(ROOT, 'apps/cliente/src');
    const violations: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
          continue;
        }
        if (!entry.name.endsWith('.ts')) continue;
        if (full.startsWith(RULES + path.sep)) continue;
        const text = readFileSync(full, 'utf8');
        if (/from\s+['"][^'"]*rules\/(domain|application|adapters)/.test(text)) {
          violations.push(`${relative(full)}: importa lateral de rules`);
        }
      }
    };
    walk(src);
    expect(violations).toEqual([]);
  });

  it('whenModuleRegistered_thenAppModuleImportsRulesModule', () => {
    const appModule = readFileSync(path.join(ROOT, 'apps/cliente/src/app.module.ts'), 'utf8');
    expect(appModule).toContain("from './rules/rules.module'");
    expect(appModule).toMatch(/imports:\s*\[[\s\S]*RulesModule/);
  });

  it('whenGateRuns_thenCheckBoundariesPasses', () => {
    const result = spawnSync(process.execPath, ['scripts/check-boundaries.mjs'], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
    expect(result.stdout).toContain('[G1]');
  });
});
