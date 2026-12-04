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
  deleteWriteFixtures,
  seedWriteFixtures,
  startWriteApp,
} from './support/transactions-write-fixture';

/**
 * RF-02 — `PATCH /transactions/:id`: patch parcial; se `accountId` muda,
 * recalcula conta antiga E nova (união ordenada por id), na mesma transação.
 */
const USER_A = randomUUID();
const USER_B = randomUUID();
const USERS = [USER_A, USER_B];
const A_ONE = randomUUID();
const A_TWO = randomUUID();
const B_ONE = randomUUID();
const A_CATEGORY = randomUUID();
const A_OTHER_CATEGORY = randomUUID();
const TX_ID = randomUUID();
const B_TX_ID = randomUUID();
const PAST = '2020-01-01';

describe('RF-02 — update com recalc da conta antiga e da nova', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  let tokenA: string;

  async function seed(): Promise<void> {
    await deleteWriteFixtures(pool, USERS);
    await seedWriteFixtures(pool, {
      accounts: [
        accountRow({ id: A_ONE, userId: USER_A, initialBalanceCents: 1000 }),
        accountRow({ id: A_TWO, userId: USER_A, initialBalanceCents: 500 }),
        accountRow({ id: B_ONE, userId: USER_B, initialBalanceCents: 500 }),
      ],
      categories: [
        categoryRow({ id: A_CATEGORY, userId: USER_A }),
        categoryRow({ id: A_OTHER_CATEGORY, userId: USER_A }),
      ],
      transactions: [
        {
          id: TX_ID,
          userId: USER_A,
          accountId: A_ONE,
          categoryId: A_CATEGORY,
          amountCents: 100,
          type: 'expense',
          date: PAST,
        },
        {
          id: B_TX_ID,
          userId: USER_B,
          accountId: B_ONE,
          amountCents: 100,
          type: 'expense',
          date: PAST,
        },
      ],
    });
  }

  function update(id: string, body: Record<string, unknown>, token: string = tokenA) {
    return request(app.getHttpServer())
      .patch(`/transactions/${id}`)
      .set('Authorization', `Bearer ${token}`)
      .send(body);
  }

  async function storedAmount(id: string): Promise<number> {
    const result = await pool.query<{ amount_cents: string }>(
      'SELECT amount_cents::text FROM cliente.transactions WHERE id = $1',
      [id],
    );
    return Number(result.rows[0]?.amount_cents ?? NaN);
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

  it('whenAccountMoves_then200AndBothBalancesAreRecalculated', async () => {
    const response = await update(TX_ID, { accountId: A_TWO }).expect(200);

    const parsed = transactionEnvelope.parse(response.body);
    expect(parsed.data.accountId).toBe(A_TWO);
    expect((await balanceOf(pool, A_ONE)).currentCents).toBe(1000);
    expect((await balanceOf(pool, A_TWO)).currentCents).toBe(400);
  });

  it('whenAmountChanges_thenRowAndOldAccountAreUpdated', async () => {
    await update(TX_ID, { amountCents: 150 }).expect(200);

    expect(await storedAmount(TX_ID)).toBe(150);
    expect((await balanceOf(pool, A_ONE)).currentCents).toBe(850);
    expect((await balanceOf(pool, A_TWO)).currentCents).toBe(500);
  });

  it('whenCategoryIsNull_thenItIsCleared', async () => {
    const response = await update(TX_ID, { categoryId: null }).expect(200);

    expect(response.body.data.categoryId).toBeNull();
    const stored = await pool.query<{ category_id: string | null }>(
      'SELECT category_id FROM cliente.transactions WHERE id = $1',
      [TX_ID],
    );
    expect(stored.rows[0]?.category_id).toBeNull();
  });

  it('whenBodyIsEmpty_then400NamingBodyAndNothingChanges', async () => {
    const response = await update(TX_ID, {}).expect(400);

    expect(response.body).toMatchObject({ version: 'v1', field: 'body' });
    expect(await storedAmount(TX_ID)).toBe(100);
  });

  it('whenReconciledOrTransferFieldIsSent_then400NamingIt', async () => {
    for (const key of ['reconciled', 'isTransfer', 'invoiceId', 'installmentPlanId']) {
      const response = await update(TX_ID, { [key]: key === 'reconciled' ? true : 'x' }).expect(400);
      expect(response.body, key).toMatchObject({ version: 'v1', field: key });
    }
    expect(await storedAmount(TX_ID)).toBe(100);
  });

  it('whenBalanceWouldBeNegative_then409AndFullRollback', async () => {
    const response = await update(TX_ID, { amountCents: 2000 }).expect(409);

    expect(response.body).toEqual({ version: 'v1', error: 'account-negative-balance' });
    expect(await storedAmount(TX_ID)).toBe(100);
    expect((await balanceOf(pool, A_ONE)).currentCents).toBe(1000);
  });

  it('whenTransactionBelongsToAnotherOwner_then404AndNothingChanges', async () => {
    const response = await update(B_TX_ID, { amountCents: 1 }).expect(404);

    const serialized = JSON.stringify(response.body);
    expect(serialized).toContain('transaction-not-found');
    expect(serialized).not.toContain(B_TX_ID);
    expect(await storedAmount(B_TX_ID)).toBe(100);
  });

  it('whenNewAccountBelongsToAnotherOwner_then404AndNoWrite', async () => {
    const response = await update(TX_ID, { accountId: B_ONE }).expect(404);

    expect(JSON.stringify(response.body)).toContain('account-not-found');
    expect(await storedAmount(TX_ID)).toBe(100);
    expect((await balanceOf(pool, A_ONE)).currentCents).toBe(1000);
  });
});
