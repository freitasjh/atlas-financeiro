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
  deleteWriteFixtures,
  seedWriteFixtures,
  startWriteApp,
} from './support/transactions-write-fixture';

/**
 * RF-04 — `PATCH /transactions/:id/reconciled`: caminho único do flag; recalc
 * SÓ quando o lançamento afeta saldo (`date <= asOf` e `amount_cents > 0`).
 */
const USER_A = randomUUID();
const USER_B = randomUUID();
const USERS = [USER_A, USER_B];
const A_ACCOUNT = randomUUID();
const FUTURE_ACCOUNT = randomUUID();
const B_ACCOUNT = randomUUID();
const TX_PAST = randomUUID();
const TX_FUTURE = randomUUID();
const B_TX = randomUUID();
const PAST = '2020-01-01';
const FUTURE = '2999-01-01';

describe('RF-04 — reconciled com caminho único e recalc condicional', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  let tokenA: string;

  async function seed(): Promise<void> {
    await deleteWriteFixtures(pool, USERS);
    await seedWriteFixtures(pool, {
      accounts: [
        // Cache defasado de propósito: o recalc do toggle deve corrigi-lo.
        accountRow({
          id: A_ACCOUNT,
          userId: USER_A,
          initialBalanceCents: 1000,
          currentBalanceCents: 123,
        }),
        accountRow({
          id: FUTURE_ACCOUNT,
          userId: USER_A,
          initialBalanceCents: 1000,
          currentBalanceCents: 777,
        }),
        accountRow({ id: B_ACCOUNT, userId: USER_B, initialBalanceCents: 500 }),
      ],
      transactions: [
        { id: TX_PAST, userId: USER_A, accountId: A_ACCOUNT, amountCents: 100, date: PAST },
        { id: TX_FUTURE, userId: USER_A, accountId: FUTURE_ACCOUNT, amountCents: 100, date: FUTURE },
        { id: B_TX, userId: USER_B, accountId: B_ACCOUNT, amountCents: 100, date: PAST },
      ],
    });
  }

  function reconcile(id: string, body: Record<string, unknown>, token: string = tokenA) {
    return request(app.getHttpServer())
      .patch(`/transactions/${id}/reconciled`)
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

  it('whenPastRowIsReconciled_then200StatusReconciledAndBalanceRecalculated', async () => {
    const response = await reconcile(TX_PAST, { reconciled: true }).expect(200);

    const parsed = transactionEnvelope.parse(response.body);
    expect(parsed.data.reconciled).toBe(true);
    expect(parsed.data.status).toBe('reconciled');
    expect((await balanceOf(pool, A_ACCOUNT)).currentCents).toBe(900);
  });

  it('whenFutureRowIsReconciled_thenFlagChangesButBalanceIsNotTouched', async () => {
    const response = await reconcile(TX_FUTURE, { reconciled: true }).expect(200);

    expect(response.body.data.reconciled).toBe(true);
    expect(response.body.data.status).toBe('reconciled');
    expect((await balanceOf(pool, FUTURE_ACCOUNT)).currentCents).toBe(777);
  });

  it('whenFlagIsCleared_then200AndFlagFalse', async () => {
    await reconcile(TX_PAST, { reconciled: true }).expect(200);
    const response = await reconcile(TX_PAST, { reconciled: false }).expect(200);

    expect(response.body.data.reconciled).toBe(false);
    expect(response.body.data.status).toBe('posted');
  });

  it('whenReconciledFieldIsMissing_then400NamingIt', async () => {
    const response = await reconcile(TX_PAST, {}).expect(400);

    expect(response.body).toMatchObject({ version: 'v1', field: 'reconciled' });
  });

  it('whenRowBelongsToAnotherOwner_then404AndFlagStaysFalse', async () => {
    const response = await reconcile(B_TX, { reconciled: true }).expect(404);

    expect(JSON.stringify(response.body)).toContain('transaction-not-found');
    const stored = await pool.query<{ reconciled: boolean }>(
      'SELECT reconciled FROM cliente.transactions WHERE id = $1',
      [B_TX],
    );
    expect(stored.rows[0]?.reconciled).toBe(false);
  });
});
