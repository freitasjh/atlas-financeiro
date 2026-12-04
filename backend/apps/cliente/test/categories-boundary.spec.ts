import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * NFR-05 — fronteira física: `apps/cliente/src/categories` só usa `CLIENTE_DB`,
 * sem import de `control-plane`, sem `@supabase` e sem `Database['public']`.
 * O gate autoritativo (`check-boundaries`) continua verde.
 */
const ROOT = process.cwd();
const SRC = path.join(ROOT, 'apps/cliente/src/categories');

function files(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...files(full));
    else if (entry.name.endsWith('.ts')) out.push(full);
  }
  return out;
}

describe('NFR-05 — fronteira e 0 @supabase', () => {
  it('whenBorderScanned_thenNoCrossAppOrSupabaseImport', () => {
    const sources = files(SRC).map((file) => ({
      file: path.relative(ROOT, file),
      text: readFileSync(file, 'utf8'),
    }));
    expect(sources.length).toBeGreaterThan(0);
    const violations: string[] = [];
    for (const { file, text } of sources) {
      if (/@supabase/.test(text)) violations.push(`${file}: @supabase`);
      if (/\bcontrol-plane\b|\bCONTROL_PLANE_DB\b/.test(text)) {
        violations.push(`${file}: control-plane`);
      }
      if (/Database\[['"]public['"]\]/.test(text)) {
        violations.push(`${file}: Database['public']`);
      }
    }
    expect(violations).toEqual([]);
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
