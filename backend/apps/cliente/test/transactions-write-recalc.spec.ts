import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { loadB2Env } from './support/b2-gate';
import { applyClienteMigration } from './support/migrate';
import { namedDbFor } from './support/c2-role';
import { configureEnv, createTestApp, signToken, type TestEnv } from './support/setup';
import {
  accountRow,
  balanceOf,
  deleteWriteFixtures,
  seedWriteFixtures,
} from './support/transactions-write-fixture';
import { AppModule } from '../src/app.module';
import { SESSION_STORE, createInMemorySessionStore } from '../src/auth/session-store';
import { CLIENTE_DB } from '../src/database/database.tokens';

/**
 * RF-05/NFR-04 — recalc = `initial + Σ deltas` (income soma, expense subtrai),
 * `date <= asOf`, `is_transfer = false`; UMA query agregada por operação.
 */
const USER_A = randomUUID();
const USERS = [USER_A];
const A_MAIN = randomUUID();
const A_HIDDEN = randomUUID();
const A_TWO = randomUUID();
const TX_MOVE = randomUUID();
const PAST = '2020-01-01';
const FUTURE = '2999-01-01';

interface Captured {
  readonly query: string;
  readonly params: unknown[];
}

describe('RF-05/NFR-04 — recalc determinístico e agregado', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  let countingPool: Pool;
  let tokenA: string;
  let capture: Captured[] = [];

  async function seed(): Promise<void> {
    await deleteWriteFixtures(pool, USERS);
    await seedWriteFixtures(pool, {
      accounts: [
        accountRow({ id: A_MAIN, userId: USER_A, initialBalanceCents: 1000 }),
        accountRow({ id: A_HIDDEN, userId: USER_A, initialBalanceCents: 0 }),
        accountRow({ id: A_TWO, userId: USER_A, initialBalanceCents: 500 }),
      ],
      transactions: [
        {
          id: TX_MOVE,
          userId: USER_A,
          accountId: A_MAIN,
          amountCents: 100,
          type: 'expense',
          date: PAST,
        },
        {
          id: randomUUID(),
          userId: USER_A,
          accountId: A_MAIN,
          amountCents: 300,
          type: 'income',
          date: PAST,
        },
        {
          id: randomUUID(),
          userId: USER_A,
          accountId: A_MAIN,
          amountCents: 200,
          type: 'expense',
          date: PAST,
        },
        {
          id: randomUUID(),
          userId: USER_A,
          accountId: A_MAIN,
          amountCents: 50,
          type: 'expense',
          date: FUTURE,
        },
        {
          id: randomUUID(),
          userId: USER_A,
          accountId: A_MAIN,
          amountCents: 70,
          type: 'expense',
          date: PAST,
          isTransfer: true,
        },
      ],
    });
  }

  function create(body: Record<string, unknown>) {
    return request(app.getHttpServer())
      .post('/transactions')
      .set('Authorization', `Bearer ${tokenA}`)
      .send(body);
  }

  function recalcQueries(): Captured[] {
    return capture.filter(
      (item) => /group\s+by/i.test(item.query) && /cliente"?\."?transactions/i.test(item.query),
    );
  }

  beforeAll(async () => {
    env = configureEnv();
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    const dsn = b2.CLIENTE_DATABASE_URL as string;
    pool = new Pool({ connectionString: dsn });
    await applyClienteMigration(pool);
    countingPool = new Pool({ connectionString: dsn });
    const named = namedDbFor(countingPool);
    app = await createTestApp(
      AppModule,
      CLIENTE_DB,
      {
        ...named,
        db: drizzle(countingPool, {
          logger: { logQuery: (query, params) => capture.push({ query, params: [...params] }) },
        }),
      },
      [{ token: SESSION_STORE, value: createInMemorySessionStore() }],
    );
    tokenA = signToken(env, { sub: USER_A, role: 'admin' });
  });

  beforeEach(async () => {
    await seed();
    capture = [];
  });

  afterAll(async () => {
    await app?.close();
    if (pool) {
      await deleteWriteFixtures(pool, USERS);
      await pool.end();
    }
    await countingPool?.end();
  });

  it('whenRecalcRuns_thenIncomeAddsExpenseSubtractsAndFutureAndTransferAreIgnored', async () => {
    await create({
      accountId: A_MAIN,
      amountCents: 0,
      type: 'expense',
      date: PAST,
    }).expect(201);

    // 1000 + 300 - 100 - 200 = 1000 (futura e is_transfer ficam fora).
    expect((await balanceOf(pool, A_MAIN)).currentCents).toBe(1000);
  });

  it('whenAccountHasNoLines_thenBalanceEqualsInitial', async () => {
    await create({
      accountId: A_HIDDEN,
      amountCents: 0,
      type: 'expense',
      date: PAST,
    }).expect(201);

    expect((await balanceOf(pool, A_HIDDEN)).currentCents).toBe(0);
  });

  it('whenProjectionIsNegative_then409AndBalanceStaysUntouched', async () => {
    const response = await create({
      accountId: A_HIDDEN,
      amountCents: 1,
      type: 'expense',
      date: PAST,
    }).expect(409);

    expect(response.body).toEqual({ version: 'v1', error: 'account-negative-balance' });
    expect((await balanceOf(pool, A_HIDDEN)).currentCents).toBe(0);
  });

  it('whenTwoAccountsAreAffected_thenExactlyOneAggregateQueryRuns', async () => {
    capture = [];
    await request(app.getHttpServer())
      .patch(`/transactions/${TX_MOVE}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ accountId: A_TWO })
      .expect(200);

    expect(recalcQueries()).toHaveLength(1);
    expect((await balanceOf(pool, A_MAIN)).currentCents).toBe(1100);
    expect((await balanceOf(pool, A_TWO)).currentCents).toBe(400);
  });

  it('whenAggregatePlanIsExplained_thenItCanUseTheOwnerDateIndex', async () => {
    capture = [];
    await create({ accountId: A_MAIN, amountCents: 0, type: 'expense', date: PAST }).expect(201);
    const [statement] = recalcQueries();
    expect(statement, 'query agregada capturada do service').toBeTruthy();

    // Volume semeado: com data espalhada, o índice (user_id, date) vence o de
    // categoria, cujo range de data vira Filter.
    await pool.query(
      `INSERT INTO cliente.transactions (user_id, account_id, amount_cents, type, date)
       SELECT $1, $2, 1, 'expense', DATE '2020-01-01' + (g % 3650)
         FROM generate_series(1, 20000) AS g`,
      [USER_A, A_MAIN],
    );
    await pool.query('ANALYZE cliente.transactions');

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL enable_seqscan = off');
      // Janela seletiva (asOf bem no início do volume): prova que o índice de
      // dono+data atende o recalc; com a janela aberta o planner escolhe o
      // índice de categoria, que não cobre `date`. Localiza o parâmetro de
      // data pelo valor capturado: a posição muda quando o filtro de
      // transferência sai do WHERE (a quitação agora entra no CASE do delta).
      const params = [...statement.params];
      const dateIndex = params.findIndex(
        (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value),
      );
      expect(dateIndex, 'parâmetro de data capturado').toBeGreaterThanOrEqual(0);
      params[dateIndex] = '2020-01-02';
      const plan = await client.query<{ 'QUERY PLAN': string }>(
        `EXPLAIN ${statement.query}`,
        params,
      );
      await client.query('ROLLBACK');
      const text = plan.rows.map((row) => row['QUERY PLAN']).join('\n');
      expect(text).toContain('ix_transactions_user_list');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
});
