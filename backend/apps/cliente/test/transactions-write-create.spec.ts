import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { Pool } from 'pg';
import { transactionEnvelope } from '@shared/v1';
import { loadB2Env } from './support/b2-gate';
import { applyClienteMigration } from './support/migrate';
import { configureEnv, signToken, type TestEnv } from './support/setup';
import {
  accountRow,
  balanceOf,
  categoryRow,
  countOwnTransactions,
  deleteWriteFixtures,
  seedWriteFixtures,
  startWriteApp,
} from './support/transactions-write-fixture';

/**
 * RF-01 — `POST /transactions`: dono de `Principal.sub`, conta/categoria do
 * mesmo dono, linha + recalc + saldo na MESMA transação; 201 `transactionEnvelope`.
 */
const USER_A = randomUUID();
const USER_B = randomUUID();
const USERS = [USER_A, USER_B];
const A_ACCOUNT = randomUUID();
const A_EMPTY = randomUUID();
const A_CATEGORY = randomUUID();
const B_ACCOUNT = randomUUID();
const B_CATEGORY = randomUUID();
const PAST = '2020-01-01';
const FUTURE = '2999-01-01';

describe('RF-01 — create transacional', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  let tokenA: string;

  async function seed(): Promise<void> {
    await deleteWriteFixtures(pool, USERS);
    await seedWriteFixtures(pool, {
      accounts: [
        accountRow({ id: A_ACCOUNT, userId: USER_A, initialBalanceCents: 1000 }),
        accountRow({ id: A_EMPTY, userId: USER_A, initialBalanceCents: 0 }),
        accountRow({ id: B_ACCOUNT, userId: USER_B, initialBalanceCents: 500 }),
      ],
      categories: [
        categoryRow({ id: A_CATEGORY, userId: USER_A }),
        categoryRow({ id: B_CATEGORY, userId: USER_B }),
      ],
    });
  }

  function create(body: Record<string, unknown>, token: string = tokenA) {
    return request(app.getHttpServer())
      .post('/transactions')
      .set('Authorization', `Bearer ${token}`)
      .send(body);
  }

  beforeAll(async () => {
    env = configureEnv();
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    pool = new Pool({ connectionString: b2.CLIENTE_DATABASE_URL });
    await applyClienteMigration(pool);
    app = await startWriteApp(env, pool);
    tokenA = signToken(env, { sub: USER_A, role: 'admin' });
  });

  beforeEach(seed);

  afterAll(async () => {
    await app?.close();
    if (pool) {
      await deleteWriteFixtures(pool, USERS);
      await pool.end();
    }
  });

  it('whenCreateIsValid_then201AndRowPlusBalanceInTheSameCommit', async () => {
    const response = await create({
      accountId: A_ACCOUNT,
      categoryId: A_CATEGORY,
      amountCents: 100,
      type: 'expense',
      description: 'mercado',
      date: PAST,
    }).expect(201);

    const parsed = transactionEnvelope.parse(response.body);
    expect(parsed.data).toMatchObject({
      accountId: A_ACCOUNT,
      categoryId: A_CATEGORY,
      amountCents: 100,
      type: 'expense',
      description: 'mercado',
      date: PAST,
      isTransfer: false,
      reconciled: false,
      status: 'posted',
    });

    const stored = await pool.query<{
      user_id: string;
      is_transfer: boolean;
      installment_plan_id: string | null;
      reconciled: boolean;
    }>(
      `SELECT user_id, is_transfer, installment_plan_id, reconciled
         FROM cliente.transactions WHERE id = $1`,
      [parsed.data.id],
    );
    expect(stored.rows[0]).toEqual({
      user_id: USER_A,
      is_transfer: false,
      installment_plan_id: null,
      reconciled: false,
    });
    expect((await balanceOf(pool, A_ACCOUNT)).currentCents).toBe(900);
  });

  it('whenDescriptionIsAbsent_thenPersistedAsEmptyString', async () => {
    const response = await create({
      accountId: A_ACCOUNT,
      categoryId: null,
      amountCents: 30,
      type: 'expense',
      date: PAST,
    }).expect(201);

    expect(response.body.data.description).toBe('');
    expect(response.body.data.categoryId).toBeNull();
  });

  it('whenDateIsFuture_thenRowIsStoredButTodayBalanceDoesNotCountIt', async () => {
    const response = await create({
      accountId: A_ACCOUNT,
      amountCents: 100,
      type: 'expense',
      date: FUTURE,
    }).expect(201);

    expect(response.body.data.status).toBe('pending');
    expect((await balanceOf(pool, A_ACCOUNT)).currentCents).toBe(1000);
  });

  it('whenTypeIsIncome_thenBalanceAddsTheAmount', async () => {
    await create({
      accountId: A_ACCOUNT,
      amountCents: 300,
      type: 'income',
      date: PAST,
    }).expect(201);

    expect((await balanceOf(pool, A_ACCOUNT)).currentCents).toBe(1300);
  });

  it('whenBalanceWouldBeNegative_then409AndNoRowIsWritten', async () => {
    const response = await create({
      accountId: A_EMPTY,
      amountCents: 100,
      type: 'expense',
      date: PAST,
    }).expect(409);

    expect(response.body).toEqual({ version: 'v1', error: 'account-negative-balance' });
    expect(await countOwnTransactions(pool, USER_A)).toBe(0);
    expect((await balanceOf(pool, A_EMPTY)).currentCents).toBe(0);
  });

  it('whenAmountIsNegative_then400NamingTheFieldAndNoRow', async () => {
    const response = await create({
      accountId: A_ACCOUNT,
      amountCents: -1,
      type: 'expense',
      date: PAST,
    }).expect(400);

    expect(response.body).toMatchObject({ version: 'v1', field: 'amountCents' });
    expect(await countOwnTransactions(pool, USER_A)).toBe(0);
  });

  it('whenAccountBelongsToAnotherOwner_then404WithoutPiiOrWrite', async () => {
    const response = await create({
      accountId: B_ACCOUNT,
      amountCents: 10,
      type: 'expense',
      date: PAST,
    }).expect(404);

    const serialized = JSON.stringify(response.body);
    expect(serialized).toContain('account-not-found');
    expect(serialized).not.toContain(B_ACCOUNT);
    expect(await countOwnTransactions(pool, USER_A)).toBe(0);
    expect(await countOwnTransactions(pool, USER_B)).toBe(0);
  });

  it('whenCategoryBelongsToAnotherOwner_then404WithoutPiiOrWrite', async () => {
    const response = await create({
      accountId: A_ACCOUNT,
      categoryId: B_CATEGORY,
      amountCents: 10,
      type: 'expense',
      date: PAST,
    }).expect(404);

    const serialized = JSON.stringify(response.body);
    expect(serialized).toContain('category-not-found');
    expect(serialized).not.toContain(B_CATEGORY);
    expect(await countOwnTransactions(pool, USER_A)).toBe(0);
  });
});
