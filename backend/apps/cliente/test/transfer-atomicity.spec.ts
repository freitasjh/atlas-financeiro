import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { Pool } from 'pg';
import { transferEnvelope } from '@shared/v1';
import { loadB2Env } from './support/b2-gate';
import { applyClienteMigration } from './support/migrate';
import { configureEnv, signToken, type TestEnv } from './support/setup';
import {
  accountRow,
  balanceOf,
  countGroupLegs,
  countOwnTransactions,
  deleteWriteFixtures,
  seedWriteFixtures,
  startWriteApp,
} from './support/transfer-fixture';
import {
  installAccountsUpdateFault,
  removeAccountsUpdateFault,
} from './support/transactions-write-fixture';

/**
 * RF-07 — atomicidade, ordem de lock e concorrência (prova local E1, não produção;
 * E2 aberto): falha após os inserts e antes do commit ⇒ 0 linha e
 * saldos anteriores; pares invertidos sem deadlock exposto; concorrência sem
 * lost update; `40P01`/`40001` ⇒ 409, nunca 500 com detalhe.
 */
const USER_A = randomUUID();
const USERS = [USER_A];
const FAULT_SOURCE = randomUUID();
const FAULT_TARGET = randomUUID();
const A_ONE = randomUUID();
const B_ONE = randomUUID();
const PAST = '2020-01-01';

describe('RF-07 — atomicidade, ordem de lock e concorrência', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  let tokenA: string;

  async function seed(): Promise<void> {
    await deleteWriteFixtures(pool, USERS);
    await seedWriteFixtures(pool, {
      accounts: [
        accountRow({ id: FAULT_SOURCE, userId: USER_A, initialBalanceCents: 1000 }),
        accountRow({ id: FAULT_TARGET, userId: USER_A, initialBalanceCents: 200 }),
        accountRow({ id: A_ONE, userId: USER_A, initialBalanceCents: 1000 }),
        accountRow({ id: B_ONE, userId: USER_A, initialBalanceCents: 1000 }),
      ],
    });
  }

  function transfer(body: Record<string, unknown>) {
    return request(app.getHttpServer())
      .post('/transactions/transfer')
      .set('Authorization', `Bearer ${tokenA}`)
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
      await removeAccountsUpdateFault(pool).catch(() => undefined);
      await deleteWriteFixtures(pool, USERS);
      await pool.end();
    }
  });

  it('whenRecalcFailsAfterTheInserts_thenNoOrphanLegAndPreviousBalances', async () => {
    await installAccountsUpdateFault(pool, FAULT_TARGET);
    try {
      const response = await transfer({
        sourceAccountId: FAULT_SOURCE,
        targetAccountId: FAULT_TARGET,
        amountCents: 100,
        date: PAST,
      });
      expect(response.status).toBe(500);
      expect(await countOwnTransactions(pool, USER_A)).toBe(0);
      expect((await balanceOf(pool, FAULT_SOURCE)).currentCents).toBe(1000);
      expect((await balanceOf(pool, FAULT_TARGET)).currentCents).toBe(200);
    } finally {
      await removeAccountsUpdateFault(pool);
    }
  });

  it('whenInvertedPairsRunConcurrently_thenNoDeadlockAndBalancesStayConsistent', async () => {
    const forward = {
      sourceAccountId: A_ONE,
      targetAccountId: B_ONE,
      amountCents: 100,
      date: PAST,
    };
    const backward = {
      sourceAccountId: B_ONE,
      targetAccountId: A_ONE,
      amountCents: 100,
      date: PAST,
    };
    const [first, second] = await Promise.all([transfer(forward), transfer(backward)]);

    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    const groups = [
      transferEnvelope.parse(first.body).data.splitGroupId,
      transferEnvelope.parse(second.body).data.splitGroupId,
    ];
    expect(groups[0]).not.toBe(groups[1]);
    for (const group of groups) expect(await countGroupLegs(pool, group)).toBe(2);
    expect((await balanceOf(pool, A_ONE)).currentCents).toBe(1000);
    expect((await balanceOf(pool, B_ONE)).currentCents).toBe(1000);
  });

  it('whenDeadlockIsInjected_then409WithoutDetail', async () => {
    await installAccountsUpdateFault(pool, A_ONE, '40P01');
    try {
      const response = await transfer({
        sourceAccountId: A_ONE,
        targetAccountId: B_ONE,
        amountCents: 50,
        date: PAST,
      }).expect(409);
      expect(response.body).toEqual({ version: 'v1', error: 'transaction-conflict' });
    } finally {
      await removeAccountsUpdateFault(pool);
    }
  });
});
