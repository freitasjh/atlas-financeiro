import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { ConflictException } from '@nestjs/common';
import { Pool } from 'pg';
import { budgetConflictEnvelope } from '@shared/v1';
import { AppModule } from '../src/app.module';
import { BudgetsService, isBudgetUniqueViolation } from '../src/budgets/budgets.service';
import { SESSION_STORE, createInMemorySessionStore } from '../src/auth/session-store';
import { CLIENTE_DB } from '../src/database/database.tokens';
import { configureEnv, createTestApp, signToken, type TestEnv } from './support/setup';
import { loadB2Env } from './support/b2-gate';
import { namedDbFor } from './support/c2-role';
import {
  applyBudgetsMigration,
  cleanBudgets,
  seedBudgetCategories,
} from './support/budgets-fixture';
import { createBudgetFakeDb } from './support/budgets-fake-db';
import { applyClienteMigration } from './support/migrate';

const OWNER = randomUUID();
const CATEGORY = randomUUID();
const FIXED = { categoryId: CATEGORY, month: '2026-11-01', limitCents: 10000 };

/** RF-04 — SQLSTATE por código (inclusive via `cause`), nunca substring de mensagem. */
describe('RF-04 — 23505 → 409 budget-conflict', () => {
  it('whenCodeIsAtAnyCauseDepth_thenUniqueViolation', () => {
    expect(isBudgetUniqueViolation({ code: '23505' })).toBe(true);
    expect(isBudgetUniqueViolation({ cause: { code: '23505' } })).toBe(true);
    expect(isBudgetUniqueViolation({ cause: { cause: { code: '23505' } } })).toBe(true);
  });

  it('whenCauseHasCycle_thenTerminatesWithoutFalsePositive', () => {
    const error: { cause?: unknown } = {};
    error.cause = error;
    expect(isBudgetUniqueViolation(error)).toBe(false);
  });

  it('whenMessageOnlyOtherTableOrOtherSqlState_thenNotUniqueViolation', () => {
    const cases: unknown[] = [
      { message: 'duplicate key violates budgets_user_category_month_key' },
      { code: '40P01' },
      { code: '40001' },
      { code: '23505', table: 'cliente.transactions' },
      { cause: { code: '23505', relation: 'cliente.categories' } },
      {},
      null,
      '23505',
    ];
    for (const error of cases) {
      expect(isBudgetUniqueViolation(error), JSON.stringify(error)).toBe(false);
    }
  });

  it('whenInsertRaisesWrapped23505_thenThrowsTypedConflictWithoutPii', async () => {
    const { db } = createBudgetFakeDb({
      selectRows: [[{ id: CATEGORY }]],
      insertError: { cause: { cause: { code: '23505' } } },
    });
    const service = new BudgetsService(db);

    let captured: unknown;
    try {
      await service.create(OWNER, FIXED);
    } catch (error) {
      captured = error;
    }

    expect(captured).toBeInstanceOf(ConflictException);
    const body = (captured as ConflictException).getResponse();
    expect(budgetConflictEnvelope.parse(body)).toEqual({ version: 'v1', error: 'budget-conflict' });
    expect(JSON.stringify(body)).not.toContain(OWNER);
    expect(JSON.stringify(body)).not.toContain('budgets_user_category_month_key');
  });

  describe('integração HTTP', () => {
    let app: INestApplication;
    let env: TestEnv;
    let pool: Pool;
    let token: string;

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
    });

    beforeEach(async () => {
      await cleanBudgets(pool, [OWNER]);
      await seedBudgetCategories(pool, OWNER, [CATEGORY]);
    });

    afterAll(async () => {
      await cleanBudgets(pool, [OWNER]);
      await app?.close();
      await pool?.end();
    });

    it('whenSecondEqualBudgetCreated_then409FixedEnvelopeNoPii', async () => {
      const server = app.getHttpServer();
      await request(server)
        .post('/budgets')
        .set('Authorization', `Bearer ${token}`)
        .send(FIXED)
        .expect(201);

      const response = await request(server)
        .post('/budgets')
        .set('Authorization', `Bearer ${token}`)
        .send(FIXED)
        .expect(409);

      expect(budgetConflictEnvelope.parse(response.body)).toEqual({
        version: 'v1',
        error: 'budget-conflict',
      });
      expect(JSON.stringify(response.body)).not.toContain(OWNER);
      const stored = await pool.query<{ n: number }>(
        'SELECT count(*)::int AS n FROM cliente.budgets WHERE user_id = $1',
        [OWNER],
      );
      expect(stored.rows[0].n).toBe(1);
    });

    it('whenPatchMovesBudgetIntoExistingSlot_then409BudgetConflict', async () => {
      const server = app.getHttpServer();
      const first = await request(server)
        .post('/budgets')
        .set('Authorization', `Bearer ${token}`)
        .send(FIXED)
        .expect(201);
      await request(server)
        .post('/budgets')
        .set('Authorization', `Bearer ${token}`)
        .send({ ...FIXED, month: '2026-12-01' })
        .expect(201);

      const response = await request(server)
        .patch(`/budgets/${first.body.data.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ month: '2026-12-01' })
        .expect(409);

      expect(budgetConflictEnvelope.parse(response.body)).toEqual({
        version: 'v1',
        error: 'budget-conflict',
      });
    });
  });
});
