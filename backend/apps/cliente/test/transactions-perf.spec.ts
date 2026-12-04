import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { AppModule } from '../src/app.module';
import { SESSION_STORE, createInMemorySessionStore } from '../src/auth/session-store';
import { CLIENTE_DB } from '../src/database/database.tokens';
import { loadB2Env } from './support/b2-gate';
import { applyClienteMigration } from './support/migrate';
import { namedDbFor } from './support/c2-role';
import { configureEnv, createTestApp, signToken, type TestEnv } from './support/setup';
import { deleteTransactionsByUsers } from './support/transactions-fixture';

/**
 * NFR-04 — a query REAL emitida pelo service (capturada no logger do Drizzle)
 * usa `ix_transactions_user_list` na lista e `ix_transactions_user_category` no
 * uso. Sem `enable_seqscan=off`: o volume semeado (dono A ~1% da tabela) faz o
 * planner escolher o índice. O lote de uso executa UMA query (sem N+1).
 */
const USER_A = randomUUID();
const USER_B = randomUUID();
const ACCOUNT = randomUUID();
const CATEGORIES = Array.from({ length: 50 }, () => randomUUID());
const A_ROWS = 400;
const B_ROWS = 40_000;

interface Captured {
  readonly query: string;
  readonly params: unknown[];
}

describe('NFR-04 — índices e ausência de N+1', () => {
  let pool: Pool;
  let countingPool: Pool;
  let capture: Captured[] = [];
  let app: INestApplication;
  let env: TestEnv;
  let token: string;

  beforeAll(async () => {
    env = configureEnv();
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    const dsn = b2.CLIENTE_DATABASE_URL as string;
    pool = new Pool({ connectionString: dsn });
    await applyClienteMigration(pool);
    await deleteTransactionsByUsers(pool, [USER_A, USER_B]);
    for (const [userId, size] of [
      [USER_A, A_ROWS],
      [USER_B, B_ROWS],
    ] as const) {
      await pool.query(
        `INSERT INTO cliente.transactions
           (user_id, account_id, category_id, amount_cents, type, date, description)
         SELECT $1, $2, ($3::uuid[])[(g % 50) + 1], 1, 'expense',
                DATE '2026-01-01' - (g % 300), 'perf'
           FROM generate_series(1, $4) AS g`,
        [userId, ACCOUNT, CATEGORIES, size],
      );
    }
    await pool.query('ANALYZE cliente.transactions');

    countingPool = new Pool({ connectionString: dsn });
    const named = namedDbFor(countingPool);
    app = await createTestApp(
      AppModule,
      CLIENTE_DB,
      {
        ...named,
        db: drizzle(countingPool, {
          logger: {
            logQuery: (query, params) => capture.push({ query, params: [...params] }),
          },
        }),
      },
      [{ token: SESSION_STORE, value: createInMemorySessionStore() }],
    );
    token = signToken(env, { sub: USER_A, role: 'admin' });
  });

  afterAll(async () => {
    await app?.close();
    if (pool) {
      await deleteTransactionsByUsers(pool, [USER_A, USER_B]);
      await pool.end();
    }
    await countingPool?.end();
  });

  /** Explica exatamente o SQL/params emitidos pelo service, sem forçar plano. */
  async function explainReal(statement: Captured): Promise<string> {
    const result = await pool.query<{ 'QUERY PLAN': string }>(
      `EXPLAIN ${statement.query}`,
      statement.params,
    );
    return result.rows.map((row) => row['QUERY PLAN']).join('\n');
  }

  it('whenListQueryIsExplained_thenItsPlanUsesTheListIndex', async () => {
    capture = [];
    await request(app.getHttpServer())
      .get('/transactions?pageSize=10')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const list = capture.find(
      (item) =>
        /from "cliente"\."transactions"/i.test(item.query) &&
        /order by/i.test(item.query) &&
        /limit/i.test(item.query),
    );
    expect(list, 'query de lista capturada do service').toBeTruthy();
    const plan = await explainReal(list as Captured);
    expect(plan).toContain('ix_transactions_user_list');
  });

  it('whenUsageQueryIsExplained_thenItsPlanUsesTheCategoryIndex', async () => {
    capture = [];
    await request(app.getHttpServer())
      .get(`/transactions/usage?categoryIds=${CATEGORIES.join(',')}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const usage = capture.find((item) => /group\s+by/i.test(item.query));
    expect(usage, 'query de uso capturada do service').toBeTruthy();
    const plan = await explainReal(usage as Captured);
    expect(plan).toContain('ix_transactions_user_category');
  });

  it('whenFiftyIdsAreRequested_thenExactlyOneGroupByStatementRuns', async () => {
    capture = [];
    const response = await request(app.getHttpServer())
      .get(`/transactions/usage?categoryIds=${CATEGORIES.join(',')}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const groupQueries = capture.filter(
      (item) => /group\s+by/i.test(item.query) && /transactions/i.test(item.query),
    );
    expect(groupQueries).toHaveLength(1);
    expect(response.body.data.usage).toHaveLength(50);
  });
});
