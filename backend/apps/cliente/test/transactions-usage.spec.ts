import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { Pool } from 'pg';
import { AppModule } from '../src/app.module';
import { SESSION_STORE, createInMemorySessionStore } from '../src/auth/session-store';
import { CLIENTE_DB } from '../src/database/database.tokens';
import { loadB2Env } from './support/b2-gate';
import { applyClienteMigration } from './support/migrate';
import { namedDbFor } from './support/c2-role';
import { configureEnv, createTestApp, signToken, type TestEnv } from './support/setup';
import {
  deleteTransactionsByUsers,
  seedTransactions,
  transactionRow,
} from './support/transactions-fixture';

/**
 * RF-03 — `GET /transactions/usage?categoryIds=...` conta por `category_id` em
 * UMA query em lote, filtrada pelo dono; cada id pedido volta na ordem da
 * requisição com `0` quando sem uso. Com a tabela presente, `GET /categories`
 * deixa de responder 503 `usage-source-missing`.
 */
const USER_A = randomUUID();
const USER_B = randomUUID();
const USERS = [USER_A, USER_B];
const CATEGORY_C1 = randomUUID();
const CATEGORY_C2 = randomUUID();
const ACCOUNT = randomUUID();

describe('RF-03 — uso em lote por categoria', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  let tokenA: string;

  async function seed(): Promise<void> {
    await deleteTransactionsByUsers(pool, USERS);
    await pool.query('DELETE FROM cliente.categories WHERE user_id = ANY($1::uuid[])', [USERS]);
    await seedTransactions(pool, [
      transactionRow({ userId: USER_A, accountId: ACCOUNT, categoryId: CATEGORY_C1, date: '2026-01-01' }),
      transactionRow({ userId: USER_A, accountId: ACCOUNT, categoryId: CATEGORY_C1, date: '2026-01-02' }),
      transactionRow({ userId: USER_A, accountId: ACCOUNT, categoryId: CATEGORY_C1, date: '2026-01-03' }),
      transactionRow({ userId: USER_B, accountId: randomUUID(), categoryId: CATEGORY_C1, date: '2026-01-04' }),
      transactionRow({ userId: USER_B, accountId: randomUUID(), categoryId: CATEGORY_C1, date: '2026-01-05' }),
    ]);
    await pool.query(
      `INSERT INTO cliente.categories (id, user_id, name, type) VALUES ($1, $2, 'Uso', 'expense')`,
      [CATEGORY_C2, USER_A],
    );
  }

  function usage(query: string, token?: string) {
    const call = request(app.getHttpServer()).get(`/transactions/usage${query}`);
    return token ? call.set('Authorization', `Bearer ${token}`) : call;
  }

  beforeAll(async () => {
    env = configureEnv();
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    pool = new Pool({ connectionString: b2.CLIENTE_DATABASE_URL });
    await applyClienteMigration(pool);
    app = await createTestApp(AppModule, CLIENTE_DB, namedDbFor(pool), [
      { token: SESSION_STORE, value: createInMemorySessionStore() },
    ]);
    tokenA = signToken(env, { sub: USER_A, role: 'admin' });
  });

  beforeEach(seed);

  afterAll(async () => {
    await app?.close();
    if (pool) {
      await deleteTransactionsByUsers(pool, USERS);
      await pool.query('DELETE FROM cliente.categories WHERE user_id = ANY($1::uuid[])', [USERS]);
      await pool.end();
    }
  });

  it('whenOwnerRequestsTwoCategories_thenCountsOwnRowsAndZeroInRequestOrder', async () => {
    const response = await usage(`?categoryIds=${CATEGORY_C2},${CATEGORY_C1}`, tokenA).expect(200);

    expect(response.body).toEqual({
      version: 'v1',
      data: {
        usage: [
          { categoryId: CATEGORY_C2, usageCount: 0 },
          { categoryId: CATEGORY_C1, usageCount: 3 },
        ],
      },
    });
  });

  it('whenAnotherOwnerHasUsage_thenItIsNotCounted', async () => {
    const response = await usage(`?categoryIds=${CATEGORY_C1}`, tokenA).expect(200);

    expect(response.body.data.usage).toEqual([{ categoryId: CATEGORY_C1, usageCount: 3 }]);
  });

  it('whenIdsAreDuplicated_then400NamingCategoryIds', async () => {
    const response = await usage(
      `?categoryIds=${CATEGORY_C1},${CATEGORY_C1}`,
      tokenA,
    ).expect(400);

    expect(response.body).toMatchObject({ version: 'v1', field: 'categoryIds' });
  });

  it('whenCategoryIdsAreMissingOrEmpty_then400NamingCategoryIds', async () => {
    const missing = await usage('', tokenA).expect(400);
    expect(missing.body).toMatchObject({ version: 'v1', field: 'categoryIds' });

    const empty = await usage('?categoryIds=', tokenA).expect(400);
    expect(empty.body).toMatchObject({ version: 'v1', field: 'categoryIds' });
  });

  it('whenIdIsNotUuid_then400NamingCategoryIds', async () => {
    const response = await usage('?categoryIds=nao-e-uuid', tokenA).expect(400);

    expect(response.body).toMatchObject({ version: 'v1', field: 'categoryIds' });
  });

  it('whenMoreThanTwoHundredIdsAreRequested_then400NamingCategoryIds', async () => {
    const ids = Array.from({ length: 201 }, () => randomUUID()).join(',');
    const response = await usage(`?categoryIds=${ids}`, tokenA).expect(400);

    expect(response.body).toMatchObject({ version: 'v1', field: 'categoryIds' });
  });

  it('whenTokenIsMissing_then401', async () => {
    await usage(`?categoryIds=${CATEGORY_C1}`).expect(401);
  });

  it('whenTableExists_thenCategoriesListResponds200Not503', async () => {
    const response = await request(app.getHttpServer())
      .get('/categories')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);

    expect(JSON.stringify(response.body)).not.toContain('usage-source-missing');
  });
});
