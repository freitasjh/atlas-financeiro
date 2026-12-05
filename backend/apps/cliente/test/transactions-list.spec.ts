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
 * RF-02 — `GET /transactions` pagina no banco, filtra `user_id = Principal.sub`
 * explicitamente, ordena `date DESC, created_at DESC`, deriva `status` DEPOIS
 * da página e conta `total` ANTES do filtro de status (paridade com o legado).
 */
const USER_A = randomUUID();
const USER_B = randomUUID();
const USERS = [USER_A, USER_B];
const ACCOUNT = randomUUID();
const CATEGORY = randomUUID();

describe('RF-02 — lista paginada com dono explícito', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  let tokenA: string;

  async function seed(): Promise<void> {
    await deleteTransactionsByUsers(pool, USERS);
    await seedTransactions(pool, [
      transactionRow({
        userId: USER_A,
        accountId: ACCOUNT,
        categoryId: null,
        amountCents: 100,
        description: 'Futura',
        date: '2999-01-01',
      }),
      transactionRow({
        userId: USER_A,
        accountId: ACCOUNT,
        categoryId: CATEGORY,
        amountCents: 200,
        description: 'Empate A',
        date: '2022-01-01',
        reconciled: true,
        createdAt: '2022-01-01T10:00:00Z',
      }),
      transactionRow({
        userId: USER_A,
        accountId: ACCOUNT,
        categoryId: CATEGORY,
        installmentPlanId: randomUUID(),
        amountCents: 300,
        description: 'Empate B',
        date: '2022-01-01',
        createdAt: '2022-01-01T11:00:00Z',
      }),
      transactionRow({
        userId: USER_A,
        accountId: ACCOUNT,
        amountCents: 400,
        type: 'income',
        description: 'Meio',
        date: '2021-05-05',
      }),
      transactionRow({
        userId: USER_A,
        accountId: ACCOUNT,
        amountCents: 500,
        description: 'Mercado Central',
        date: '2020-01-01',
      }),
      transactionRow({
        userId: USER_B,
        accountId: randomUUID(),
        amountCents: 900,
        description: 'Do B',
        date: '2021-01-01',
      }),
    ]);
  }

  function list(query = '', token?: string) {
    const call = request(app.getHttpServer()).get(`/transactions${query}`);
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
      await pool.end();
    }
  });

  it('whenOwnerLists_thenOnlyOwnRowsInDateAndCreatedAtOrder', async () => {
    const response = await list('', tokenA).expect(200);

    const items = response.body.data.items as Array<{ description: string }>;
    expect(items.map((item) => item.description)).toEqual([
      'Futura',
      'Empate B',
      'Empate A',
      'Meio',
      'Mercado Central',
    ]);
    expect(response.body).toMatchObject({
      version: 'v1',
      data: { total: 5, page: 1, pageSize: 50 },
    });
    expect(JSON.stringify(response.body)).not.toContain(USER_B);
  });

  it('whenPaginationIsRequested_thenRangeIsAppliedInTheDatabase', async () => {
    const page2 = await list('?page=2&pageSize=2', tokenA).expect(200);

    expect(page2.body.data.items.map((item: { description: string }) => item.description)).toEqual(
      ['Empate A', 'Meio'],
    );
    expect(page2.body.data).toMatchObject({ total: 5, page: 2, pageSize: 2 });
  });

  it('whenStatusFilterIsUsed_thenItAppliesAfterPageAndTotalStaysPreFilter', async () => {
    const response = await list('?page=1&pageSize=2&status=posted', tokenA).expect(200);

    // A página do banco é [Futura, Empate B]; só Empate B é posted.
    expect(response.body.data.items.map((item: { description: string }) => item.description)).toEqual(
      ['Empate B'],
    );
    expect(response.body.data.total).toBe(5);
  });

  it('whenReconciledIsFiltered_thenDerivedStatusMatchesReconciledFlag', async () => {
    const response = await list('?page=2&pageSize=2&status=reconciled', tokenA).expect(200);

    expect(response.body.data.items.map((item: { description: string }) => item.description)).toEqual(
      ['Empate A'],
    );
  });

  it('whenTypeFromToAndSearchAreFiltered_thenDatabaseAppliesThem', async () => {
    const income = await list('?type=income', tokenA).expect(200);
    expect(income.body.data.items.map((item: { description: string }) => item.description)).toEqual([
      'Meio',
    ]);

    const ranged = await list('?from=2021-01-01&to=2021-12-31', tokenA).expect(200);
    expect(ranged.body.data.items.map((item: { description: string }) => item.description)).toEqual([
      'Meio',
    ]);

    const searched = await list('?search=mercado', tokenA).expect(200);
    expect(
      searched.body.data.items.map((item: { description: string }) => item.description),
    ).toEqual(['Mercado Central']);
  });

  it('whenFromIsAfterTo_then200WithEmptyItemsInsteadOf400', async () => {
    const response = await list('?from=2026-12-31&to=2026-01-01', tokenA).expect(200);

    expect(response.body.data.items).toEqual([]);
    expect(response.body.data.total).toBe(0);
  });

  it('whenItemIsProjected_thenOwnerAndRawColumnsAreNotExposed', async () => {
    const response = await list('?pageSize=1', tokenA).expect(200);

    expect(response.body.data.items[0]).toEqual({
      id: expect.any(String),
      accountId: ACCOUNT,
      categoryId: null,
      installmentPlanId: null,
      invoiceId: null,
      installmentNumber: null,
      amountCents: 100,
      type: 'expense',
      description: 'Futura',
      date: '2999-01-01',
      isTransfer: false,
      reconciled: false,
      status: 'pending',
    });
  });

  it('whenOwnerFieldComesInQuery_then400NamingTheField', async () => {
    const response = await list(`?user_id=${USER_B}`, tokenA).expect(400);

    expect(response.body).toMatchObject({ version: 'v1', field: 'user_id' });
  });

  it('whenPageSizeExceedsLimit_then400NamingPageSize', async () => {
    const response = await list('?pageSize=101', tokenA).expect(400);

    expect(response.body).toMatchObject({ version: 'v1', field: 'pageSize' });
  });

  it('whenTokenIsMissing_then401', async () => {
    await list().expect(401);
  });

  it('whenSubIsNotUuid_then404WithoutEchoOr401', async () => {
    const nonUuid = 'legacy-user-sem-uuid';
    const token = signToken(env, { sub: nonUuid, role: 'admin' });
    const response = await list('', token).expect(404);

    expect(JSON.stringify(response.body)).toContain('transaction-not-found');
    expect(JSON.stringify(response.body)).not.toContain(nonUuid);
  });
});
