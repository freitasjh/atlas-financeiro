import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { CategoriesService } from '../src/categories/categories.service';
import { BudgetsService } from '../src/budgets/budgets.service';
import { loadB2Env } from './support/b2-gate';
import { namedDbFor } from './support/c2-role';
import {
  applyBudgetsMigration,
  cleanBudgets,
  seedBudgetCategories,
} from './support/budgets-fixture';
import { applyClienteMigration } from './support/migrate';

const OWNER = randomUUID();
const CATEGORY = randomUUID();

/**
 * RF-03 / D-04 — CASCADE é do banco (FK intra-schema), não limpeza aplicativa
 * em `CategoriesService.delete`. O serviço de categorias permanece intocado.
 */
describe('RF-03 — exclusão de categoria remove o teto (FK CASCADE)', () => {
  let pool: Pool;
  let budgets: BudgetsService;
  let categories: CategoriesService;

  beforeAll(async () => {
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    pool = new Pool({ connectionString: b2.CLIENTE_DATABASE_URL });
    await applyClienteMigration(pool);
    await applyBudgetsMigration(pool);
    const db = namedDbFor(pool).db as unknown as NodePgDatabase;
    budgets = new BudgetsService(db);
    categories = new CategoriesService(db);
  });

  beforeEach(async () => {
    await cleanBudgets(pool, [OWNER]);
    await seedBudgetCategories(pool, OWNER, [CATEGORY]);
  });

  afterAll(async () => {
    await cleanBudgets(pool, [OWNER]);
    await pool?.end();
  });

  it('whenCategoryDeletedByService_thenBudgetIsGoneAndNoOrphanRemains', async () => {
    const created = await budgets.create(OWNER, {
      categoryId: CATEGORY,
      month: '2026-11-01',
      limitCents: 10000,
    });
    expect(created.categoryId).toBe(CATEGORY);

    await categories.delete(OWNER, CATEGORY);

    const remaining = await pool.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM cliente.budgets WHERE id = $1',
      [created.id],
    );
    expect(remaining.rows[0].n).toBe(0);
    const orphan = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM cliente.budgets b
        WHERE NOT EXISTS (SELECT 1 FROM cliente.categories c WHERE c.id = b.category_id)`,
    );
    expect(orphan.rows[0].n).toBe(0);
  });
});
