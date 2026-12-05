import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { Pool } from 'pg';
import { accountWriteConflictEnvelope } from '@shared/v1';
import { loadB2Env } from './support/b2-gate';
import { applyClienteMigration } from './support/migrate';
import { configureEnv, signToken, type TestEnv } from './support/setup';
import {
  accountExists,
  accountRow,
  deleteAccounts,
  seedAccounts,
  startAccountsApp,
} from './support/accounts-fixture';
import { seedTransactions } from './support/transactions-fixture';

/**
 * RF-04 — `DELETE /accounts/:id`: 204 sem corpo; lock + `EXISTS` em
 * `cliente.transactions` do dono na MESMA transação; histórico ⇒ 409
 * `account-has-history` e 0 remoção; ausente/estrangeira ⇒ 404; sem cascata.
 */
const USER_A = randomUUID();
const USER_B = randomUUID();
const USERS = [USER_A, USER_B];
const FREE_ACCOUNT = randomUUID();
const HISTORY_ACCOUNT = randomUUID();
const FOREIGN_ACCOUNT = randomUUID();
const PAST = '2020-01-01';

describe('RF-04 — delete transacional com account-has-history', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  let tokenA: string;

  async function seed(): Promise<void> {
    await deleteAccounts(pool, USERS);
    await seedAccounts(pool, [
      accountRow({ id: FREE_ACCOUNT, userId: USER_A, name: 'livre' }),
      accountRow({
        id: HISTORY_ACCOUNT,
        userId: USER_A,
        name: 'com historico',
        initialBalanceCents: 1000,
        currentBalanceCents: 900,
      }),
      accountRow({ id: FOREIGN_ACCOUNT, userId: USER_B, name: 'de b' }),
    ]);
    await seedTransactions(pool, [
      {
        id: randomUUID(),
        userId: USER_A,
        accountId: HISTORY_ACCOUNT,
        amountCents: 100,
        type: 'expense',
        date: PAST,
      },
    ]);
  }

  function remove(id: string, token: string = tokenA) {
    return request(app.getHttpServer())
      .delete(`/accounts/${id}`)
      .set('Authorization', `Bearer ${token}`);
  }

  beforeAll(async () => {
    env = configureEnv();
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    pool = new Pool({ connectionString: b2.CLIENTE_DATABASE_URL });
    await applyClienteMigration(pool);
    app = await startAccountsApp(env, pool);
    tokenA = signToken(env, { sub: USER_A, role: 'admin' });
  });

  beforeEach(seed);

  afterAll(async () => {
    await app?.close();
    if (pool) {
      await deleteAccounts(pool, USERS);
      await pool.end();
    }
  });

  it('whenAccountHasNoHistory_then204WithoutBodyAndRowGone', async () => {
    const response = await remove(FREE_ACCOUNT).expect(204);

    expect(response.text).toBe('');
    expect(await accountExists(pool, FREE_ACCOUNT)).toBe(false);
  });

  it('whenAccountHasTransaction_then409AndNothingRemoved', async () => {
    const response = await remove(HISTORY_ACCOUNT).expect(409);

    expect(response.body).toEqual({ version: 'v1', error: 'account-has-history' });
    expect(accountWriteConflictEnvelope.parse(response.body).error).toBe('account-has-history');
    expect(await accountExists(pool, HISTORY_ACCOUNT)).toBe(true);
    const transactions = await pool.query(
      'SELECT 1 FROM cliente.transactions WHERE account_id = $1',
      [HISTORY_ACCOUNT],
    );
    expect(transactions.rowCount).toBe(1);
  });

  it('whenForeignAccount_then404WithoutPiiAndUntouched', async () => {
    const response = await remove(FOREIGN_ACCOUNT).expect(404);

    const serialized = JSON.stringify(response.body);
    expect(serialized).toContain('account-not-found');
    expect(serialized).not.toContain(FOREIGN_ACCOUNT);
    expect(serialized).not.toContain(USER_B);
    expect(await accountExists(pool, FOREIGN_ACCOUNT)).toBe(true);
  });

  it('whenAccountIsAbsent_then404AndNoSideEffect', async () => {
    const response = await remove(randomUUID()).expect(404);
    expect(JSON.stringify(response.body)).toContain('account-not-found');
  });

  it('whenIdIsNotUuid_then404WithoutEcho', async () => {
    const response = await remove('legacy-id').expect(404);
    expect(JSON.stringify(response.body)).toContain('account-not-found');
    expect(JSON.stringify(response.body)).not.toContain('legacy-id');
  });

  it('whenOnlyAnotherOwnerReferencesTheAccount_thenDeleteSucceeds', async () => {
    await seedTransactions(pool, [
      {
        id: randomUUID(),
        userId: USER_B,
        accountId: FREE_ACCOUNT,
        amountCents: 10,
        type: 'expense',
        date: PAST,
      },
    ]);

    await remove(FREE_ACCOUNT).expect(204);
    expect(await accountExists(pool, FREE_ACCOUNT)).toBe(false);
  });

  it('whenTokenIsMissing_then401AndRowSurvives', async () => {
    await request(app.getHttpServer()).delete(`/accounts/${FREE_ACCOUNT}`).expect(401);
    expect(await accountExists(pool, FREE_ACCOUNT)).toBe(true);
  });
});
