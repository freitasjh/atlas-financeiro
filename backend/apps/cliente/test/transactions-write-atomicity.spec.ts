import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { Pool } from 'pg';
import { loadB2Env } from './support/b2-gate';
import { applyClienteMigration } from './support/migrate';
import { configureEnv, signToken, type TestEnv } from './support/setup';
import {
  accountRow,
  balanceOf,
  countOwnTransactions,
  deleteWriteFixtures,
  installAccountsUpdateFault,
  removeAccountsUpdateFault,
  seedWriteFixtures,
  startWriteApp,
} from './support/transactions-write-fixture';

/**
 * RF-06 — prova LOCAL E1, não produção (E2 aberto). Falha injetada depois da
 * escrita da linha e antes do commit reverte linha E saldo; escritas
 * concorrentes serializam sem lost update e sem deadlock exposto.
 */
const USER_A = randomUUID();
const USERS = [USER_A];
const FAULT_ACCOUNT = randomUUID();
const A_ONE = randomUUID();
const B_ONE = randomUUID();
const A_CONCURRENT = randomUUID();
const CONFLICT_ACCOUNT = randomUUID();
const TX_ONE = randomUUID();
const TX_B = randomUUID();
const PAST = '2020-01-01';

describe('RF-06 — atomicidade, ordem de lock e concorrência', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  let tokenA: string;

  async function seed(): Promise<void> {
    await deleteWriteFixtures(pool, USERS);
    await seedWriteFixtures(pool, {
      accounts: [
        accountRow({
          id: FAULT_ACCOUNT,
          userId: USER_A,
          initialBalanceCents: 1000,
          currentBalanceCents: 1000,
        }),
        accountRow({ id: A_ONE, userId: USER_A, initialBalanceCents: 1000 }),
        accountRow({ id: B_ONE, userId: USER_A, initialBalanceCents: 1000 }),
        accountRow({ id: A_CONCURRENT, userId: USER_A, initialBalanceCents: 1000 }),
        accountRow({
          id: CONFLICT_ACCOUNT,
          userId: USER_A,
          initialBalanceCents: 1000,
          currentBalanceCents: 1000,
        }),
      ],
      transactions: [
        { id: TX_ONE, userId: USER_A, accountId: A_ONE, amountCents: 100, date: PAST },
        { id: TX_B, userId: USER_A, accountId: B_ONE, amountCents: 100, date: PAST },
      ],
    });
  }

  function create(body: Record<string, unknown>) {
    return request(app.getHttpServer())
      .post('/transactions')
      .set('Authorization', `Bearer ${tokenA}`)
      .send(body);
  }

  function update(id: string, body: Record<string, unknown>) {
    return request(app.getHttpServer())
      .patch(`/transactions/${id}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send(body);
  }

  function remove(id: string) {
    return request(app.getHttpServer())
      .delete(`/transactions/${id}`)
      .set('Authorization', `Bearer ${tokenA}`);
  }

  function reconcile(id: string) {
    return request(app.getHttpServer())
      .patch(`/transactions/${id}/reconciled`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ reconciled: true });
  }

  beforeAll(async () => {
    env = configureEnv();
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    pool = new Pool({ connectionString: b2.CLIENTE_DATABASE_URL });
    await applyClienteMigration(pool);
    await installAccountsUpdateFault(pool, FAULT_ACCOUNT);
    await installAccountsUpdateFault(pool, CONFLICT_ACCOUNT, '40P01');
    app = await startWriteApp(env, pool);
    tokenA = signToken(env, { sub: USER_A, role: 'admin' });
  });

  beforeEach(seed);

  afterAll(async () => {
    await app?.close();
    if (pool) {
      await removeAccountsUpdateFault(pool).catch(() => undefined);
      await deleteWriteFixtures(pool, USERS);
      await pool.end();
    }
  });

  it('whenCreateFailsAfterInsert_thenNoOrphanRowAndPreviousBalance', async () => {
    const response = await create({
      accountId: FAULT_ACCOUNT,
      amountCents: 100,
      type: 'expense',
      date: PAST,
    }).expect(500);

    expect(JSON.stringify(response.body)).not.toContain(FAULT_ACCOUNT);
    expect(JSON.stringify(response.body)).not.toContain('injected');
    expect(await countOwnTransactions(pool, USER_A)).toBe(2);
    expect((await balanceOf(pool, FAULT_ACCOUNT)).currentCents).toBe(1000);
  });

  it('whenUpdateFailsAtBalanceWrite_thenRowAndBalanceRollBack', async () => {
    await pool.query(
      `INSERT INTO cliente.transactions (id, user_id, account_id, amount_cents, type, date)
       VALUES ($1, $2, $3, 100, 'expense', $4)`,
      [randomUUID(), USER_A, FAULT_ACCOUNT, PAST],
    );

    const response = await update(
      (
        await pool.query<{ id: string }>(
          'SELECT id FROM cliente.transactions WHERE account_id = $1',
          [FAULT_ACCOUNT],
        )
      ).rows[0].id,
      { amountCents: 250 },
    ).expect(500);

    expect(JSON.stringify(response.body)).not.toContain('injected');
    const row = await pool.query<{ amount_cents: string }>(
      'SELECT amount_cents::text FROM cliente.transactions WHERE account_id = $1',
      [FAULT_ACCOUNT],
    );
    expect(Number(row.rows[0]?.amount_cents)).toBe(100);
    expect((await balanceOf(pool, FAULT_ACCOUNT)).currentCents).toBe(1000);
  });

  it('whenDeleteFailsAtBalanceWrite_thenRowAndBalanceRollBack', async () => {
    const id = randomUUID();
    await pool.query(
      `INSERT INTO cliente.transactions (id, user_id, account_id, amount_cents, type, date)
       VALUES ($1, $2, $3, 100, 'expense', $4)`,
      [id, USER_A, FAULT_ACCOUNT, PAST],
    );

    await remove(id).expect(500);

    const stored = await pool.query('SELECT 1 FROM cliente.transactions WHERE id = $1', [id]);
    expect(stored.rowCount).toBe(1);
    expect((await balanceOf(pool, FAULT_ACCOUNT)).currentCents).toBe(1000);
  });

  it('whenReconciledFailsAtBalanceWrite_thenFlagAndBalanceRollBack', async () => {
    const id = randomUUID();
    await pool.query(
      `INSERT INTO cliente.transactions (id, user_id, account_id, amount_cents, type, date)
       VALUES ($1, $2, $3, 100, 'expense', $4)`,
      [id, USER_A, FAULT_ACCOUNT, PAST],
    );

    await reconcile(id).expect(500);

    const stored = await pool.query<{ reconciled: boolean }>(
      'SELECT reconciled FROM cliente.transactions WHERE id = $1',
      [id],
    );
    expect(stored.rows[0]?.reconciled).toBe(false);
    expect((await balanceOf(pool, FAULT_ACCOUNT)).currentCents).toBe(1000);
  });

  it('whenDeadlockErrorOccurs_then409TransactionConflictWithoutRetry', async () => {
    const response = await create({
      accountId: CONFLICT_ACCOUNT,
      amountCents: 100,
      type: 'expense',
      date: PAST,
    }).expect(409);

    expect(response.body).toEqual({ version: 'v1', error: 'transaction-conflict' });
    expect(await countOwnTransactions(pool, USER_A)).toBe(2);
    expect((await balanceOf(pool, CONFLICT_ACCOUNT)).currentCents).toBe(1000);
  });

  it('whenTwoCreatesRaceOnTheSameAccount_thenNoLostUpdate', async () => {
    const [first, second] = await Promise.all([
      create({ accountId: A_CONCURRENT, amountCents: 100, type: 'expense', date: PAST }),
      create({ accountId: A_CONCURRENT, amountCents: 100, type: 'expense', date: PAST }),
    ]);

    expect([first.status, second.status]).toEqual([201, 201]);
    expect((await balanceOf(pool, A_CONCURRENT)).currentCents).toBe(800);
    const sum = await pool.query<{ total: string }>(
      'SELECT COALESCE(SUM(amount_cents), 0)::text AS total FROM cliente.transactions WHERE account_id = $1',
      [A_CONCURRENT],
    );
    expect(Number(sum.rows[0]?.total)).toBe(200);
  });

  it('whenTwoUpdatesMoveValuesBetweenTheSamePair_thenNoDeadlockAndConsistentBalances', async () => {
    const [first, second] = await Promise.all([
      update(TX_ONE, { accountId: B_ONE }),
      update(TX_B, { accountId: A_ONE }),
    ]);

    expect([first.status, second.status]).toEqual([200, 200]);
    expect((await balanceOf(pool, A_ONE)).currentCents).toBe(900);
    expect((await balanceOf(pool, B_ONE)).currentCents).toBe(900);
  });
});
