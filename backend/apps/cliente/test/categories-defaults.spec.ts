import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { loadB2Env } from './support/b2-gate';
import { applyClienteMigration } from './support/migrate';

/**
 * RF-09 / D7 — as 12 categorias default continuam nascendo do trigger do
 * Supabase; o Nest NÃO provisiona defaults e `cliente.categories` nasce vazia.
 */
const ROOT = path.resolve(process.cwd(), '..');
const DEFAULTS_0026 = path.join(
  ROOT,
  'supabase/migrations/0026_default_categories.sql',
);
const SRC = path.join(process.cwd(), 'apps/cliente/src/categories');

const DEFAULT_NAMES = [
  'Alimentação',
  'Moradia',
  'Transporte',
  'Saúde',
  'Educação',
  'Lazer',
  'Vestuário',
  'Dívidas',
  'Investimentos',
  'Outros',
  'Salario Fixo',
  'Renda extra',
];

function sourceText(dir: string): string {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(sourceText(full));
    else if (entry.name.endsWith('.ts')) out.push(readFileSync(full, 'utf8'));
  }
  return out.join('\n');
}

describe('RF-09 — defaults preservados no trigger Supabase', () => {
  let pool: Pool;

  beforeAll(async () => {
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    pool = new Pool({ connectionString: b2.CLIENTE_DATABASE_URL });
    await applyClienteMigration(pool);
  });

  afterAll(async () => {
    await pool?.end();
  });

  it('whenDefaultsMigrationInspected_thenKeepsTriggerAndTwelveNames', () => {
    const sql = readFileSync(DEFAULTS_0026, 'utf8');
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.handle_new_user()');
    expect(sql).toContain('CREATE TRIGGER on_auth_user_created');
    for (const name of DEFAULT_NAMES) {
      expect(sql, `default ${name} preservado`).toContain(`('${name}',`);
    }
  });

  it('whenNestBorderScanned_thenNoDefaultBootstrap', () => {
    const source = sourceText(SRC);
    expect(source).not.toMatch(/defaultCategor/i);
    expect(source).not.toMatch(/INSERT\s+INTO\s+cliente\.categories/i);
  });

  it('whenMigrationApplied_thenNewTableHasNoRowsForFreshUser', async () => {
    const fresh = randomUUID();
    const result = await pool.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM cliente.categories WHERE user_id = $1',
      [fresh],
    );
    expect(result.rows[0].n).toBe(0);
  });
});
