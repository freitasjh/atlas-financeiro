import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { Pool } from 'pg';
import { budgetListEnvelope } from '@shared/v1';
import { AppModule } from '../src/app.module';
import { BudgetsService } from '../src/budgets/budgets.service';
import { SESSION_STORE, createInMemorySessionStore } from '../src/auth/session-store';
import { CLIENTE_DB } from '../src/database/database.tokens';
import { configureEnv, createTestApp, signToken, type TestEnv } from './support/setup';
import { loadB2Env } from './support/b2-gate';
import { namedDbFor } from './support/c2-role';
import {
  applyBudgetsMigration,
  cleanBudgets,
  seedBudgetCategories,
  seedBudgetTransactions,
} from './support/budgets-fixture';
import { createBudgetFakeDb } from './support/budgets-fake-db';
import { applyClienteMigration } from './support/migrate';

const OWNER = randomUUID();
const OTHER = randomUUID();
const C1 = randomUUID();
const C2 = randomUUID();
const OTHER_CATEGORY = randomUUID();
const BUDGET = randomUUID();

/** D-06 — gasto calculado no servidor, 1 query, janela [mês, próximo mês), cêntimos. */
describe('RF-05 — agregação de gasto em 1 query', () => {
  it('whenListRuns_thenSpendingUsesExactlyOneSelectWithFrozenFilters', async () => {
    const { db, state } = createBudgetFakeDb({
      selectRows: [
        [{ id: BUDGET, categoryId: C1, month: '2026-11-01', limitCents: 10000 }],
        [
          { categoryId: C1, amountCents: 5000 },
          { categoryId: C1, amountCents: 3000 },
          { categoryId: null, amountCents: 99 },
        ],
      ],
    });
    const service = new BudgetsService(db);

    const list = await service.list(OWNER, '2026-11-01');

    expect(list).toEqual([
      {
        id: BUDGET,
        categoryId: C1,
        month: '2026-11-01',
        limitCents: 10000,
        spentCents: 8000,
      },
    ]);
    expect(state.selects, '1 select de tetos + 1 de gasto; 0 N+1').toBe(2);
    expect(state.txCount).toBe(1);
    const spendingWhere = state.whereClauses[1] ?? '';
    for (const token of ['user_id', 'expense', 'is_transfer', 'category_id', 'date']) {
      expect(spendingWhere, `filtro ${token}`).toContain(token);
    }
    expect(state.executions[0]).toContain('set_config');
    expect(state.executions[0]).not.toContain('auth.uid()');
  });

  it('whenAmountIsUnsafe_thenAggregationFailsHigh', async () => {
    const { db } = createBudgetFakeDb({
      selectRows: [[], [{ categoryId: C1, amountCents: Number.MAX_SAFE_INTEGER + 1 }]],
    });
    const service = new BudgetsService(db);
    await expect(service.list(OWNER, '2026-11-01')).rejects.toThrow(/inteira segura/);
  });

  it('whenSumOverflowsSafeInteger_thenAggregationFailsHigh', async () => {
    const { db } = createBudgetFakeDb({
      selectRows: [
        [],
        [
          { categoryId: C1, amountCents: Number.MAX_SAFE_INTEGER - 10 },
          { categoryId: C1, amountCents: 100 },
        ],
      ],
    });
    const service = new BudgetsService(db);
    await expect(service.list(OWNER, '2026-11-01')).rejects.toThrow(
      /total de gasto fora da faixa inteira segura/,
    );
  });

  describe('integração HTTP com fixture D-06', () => {
    let app: INestApplication;
    let env: TestEnv;
    let pool: Pool;
    let token: string;
    let otherToken: string;

    beforeAll(async () => {
      env = configureEnv();
      const b2 = loadB2Env();
      expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
      pool = new Pool({ connectionString: b2.CLIENTE_DATABASE_URL });
      await applyClienteMigration(pool);
      await applyBudgetsMigration(pool);
      app = await createTestApp(AppModule, CLIENTE_DB, namedDbFor(pool), [
        { token: SESSION_STORE, value: createInMemorySessionStore() },
      ]);
      token = signToken(env, { sub: OWNER, role: 'admin' });
      otherToken = signToken(env, { sub: OTHER, role: 'admin' });
    });

    beforeEach(async () => {
      await cleanBudgets(pool, [OWNER, OTHER]);
      await seedBudgetCategories(pool, OWNER, [C1, C2]);
      await seedBudgetCategories(pool, OTHER, [OTHER_CATEGORY]);
    });

    afterAll(async () => {
      await cleanBudgets(pool, [OWNER, OTHER]);
      await app?.close();
      await pool?.end();
    });

    async function createBudget(authToken: string, categoryId: string, month: string): Promise<void> {
      await request(app.getHttpServer())
        .post('/budgets')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ categoryId, month, limitCents: 10000 })
        .expect(201);
    }

    async function list(authToken: string, month: string) {
      const response = await request(app.getHttpServer())
        .get(`/budgets?month=${month}`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);
      return budgetListEnvelope.parse(response.body);
    }

    it('whenFixtureRuns_thenOnlyExpensesWithCategoryInsideWindowEnterSpentCents', async () => {
      await seedBudgetTransactions(pool, OWNER, [
        { categoryId: C1, amountCents: 5000, type: 'expense', date: '2026-11-05' },
        { categoryId: C1, amountCents: 3000, type: 'expense', date: '2026-11-20' },
        { categoryId: null, amountCents: 99, type: 'expense', date: '2026-11-06' },
        { categoryId: C1, amountCents: 7000, type: 'income', date: '2026-11-07' },
        { categoryId: C2, amountCents: 4000, type: 'expense', date: '2026-11-08', isTransfer: true },
        { categoryId: C1, amountCents: 500, type: 'expense', date: '2026-10-31' },
        { categoryId: C1, amountCents: 900, type: 'expense', date: '2026-12-01' },
      ]);
      await createBudget(token, C1, '2026-11-01');
      await createBudget(token, C2, '2026-11-01');

      const parsed = await list(token, '2026-11-01');
      const byCategory = new Map(parsed.data.map((item) => [item.categoryId, item]));
      expect(byCategory.get(C1)?.spentCents).toBe(8000);
      expect(byCategory.get(C2)?.spentCents).toBe(0);
    });

    it('whenTwoOwnersHaveRows_thenEachEnvelopeShowsOnlyItsOwnMoney', async () => {
      await seedBudgetTransactions(pool, OWNER, [
        { categoryId: C1, amountCents: 8000, type: 'expense', date: '2026-11-10' },
      ]);
      await seedBudgetTransactions(pool, OTHER, [
        { categoryId: OTHER_CATEGORY, amountCents: 100000, type: 'expense', date: '2026-11-10' },
      ]);
      await createBudget(token, C1, '2026-11-01');
      await createBudget(otherToken, OTHER_CATEGORY, '2026-11-01');

      expect((await list(token, '2026-11-01')).data[0].spentCents).toBe(8000);
      expect((await list(otherToken, '2026-11-01')).data[0].spentCents).toBe(100000);
    });

    it('whenMonthIsDecember_thenWindowRollsToJanuaryNextYear', async () => {
      await seedBudgetTransactions(pool, OWNER, [
        { categoryId: C1, amountCents: 1234, type: 'expense', date: '2026-12-15' },
        { categoryId: C1, amountCents: 4321, type: 'expense', date: '2027-01-01' },
      ]);
      await createBudget(token, C1, '2026-12-01');

      expect((await list(token, '2026-12-01')).data[0].spentCents).toBe(1234);
    });

    /**
     * D-06 — golden R1 segue BLOQUEADO: fixture local é primária e nenhum
     * baseline de produção é afirmado. Nenhum arquivo de golden é inventado.
     */
    it('whenGoldenUnavailable_thenNoDivergenceClaimIsMade', () => {
      expect(process.env.BUDGETS_GOLDEN_R1 ?? '').toBe('');
    });
  });
});
