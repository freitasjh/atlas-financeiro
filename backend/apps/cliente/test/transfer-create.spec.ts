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
  countOwnTransactions,
  deleteWriteFixtures,
  readTransferLegs,
  seedWriteFixtures,
  startWriteApp,
} from './support/transfer-fixture';

/**
 * RF-01 — `POST /transactions/transfer`: 201 `transferEnvelope`, 2 linhas no
 * modelo P4 com grupo do servidor + 2 saldos recalculados no mesmo commit.
 * (prova local, não produção; E2 aberto)
 */
const USER_A = randomUUID();
const USER_B = randomUUID();
const USERS = [USER_A, USER_B];
const A_SOURCE = randomUUID();
const A_TARGET = randomUUID();
const B_ACCOUNT = randomUUID();
const PAST = '2020-01-01';

describe('RF-01 — transferência atômica em 1 transação', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  let tokenA: string;

  async function seed(): Promise<void> {
    await deleteWriteFixtures(pool, USERS);
    await seedWriteFixtures(pool, {
      accounts: [
        accountRow({ id: A_SOURCE, userId: USER_A, initialBalanceCents: 1000 }),
        accountRow({ id: A_TARGET, userId: USER_A, initialBalanceCents: 0 }),
        accountRow({ id: B_ACCOUNT, userId: USER_B, initialBalanceCents: 500 }),
      ],
    });
  }

  function transfer(body: Record<string, unknown>, token: string = tokenA) {
    return request(app.getHttpServer())
      .post('/transactions/transfer')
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

  it('whenTransferIsValid_then201WithTwoLegsAndBothBalancesInTheSameCommit', async () => {
    const response = await transfer({
      sourceAccountId: A_SOURCE,
      targetAccountId: A_TARGET,
      amountCents: 100,
      description: 'mesada',
      date: PAST,
    }).expect(201);

    const parsed = transferEnvelope.parse(response.body);
    const { outId, inId, splitGroupId } = parsed.data;

    const legs = await readTransferLegs(pool, splitGroupId);
    expect(legs).toHaveLength(2);
    expect(new Set(legs.map((leg) => leg.id))).toEqual(new Set([outId, inId]));
    const outLeg = legs.find((leg) => leg.accountId === A_SOURCE);
    const inLeg = legs.find((leg) => leg.accountId === A_TARGET);
    expect(outLeg).toMatchObject({
      id: outId,
      accountId: A_SOURCE,
      type: 'expense',
      amountCents: 100,
      description: 'mesada',
      date: PAST,
      isTransfer: false,
      reconciled: true,
      categoryId: null,
      installmentPlanId: null,
      splitGroupId,
    });
    expect(inLeg).toMatchObject({
      id: inId,
      accountId: A_TARGET,
      type: 'income',
      amountCents: 100,
      description: 'mesada',
      date: PAST,
      isTransfer: false,
      reconciled: true,
      categoryId: null,
      installmentPlanId: null,
      splitGroupId,
    });

    expect((await balanceOf(pool, A_SOURCE)).currentCents).toBe(900);
    expect((await balanceOf(pool, A_TARGET)).currentCents).toBe(100);
  });

  it('whenDescriptionIsAbsent_thenPersistedAsEmptyStringOnBothLegs', async () => {
    const response = await transfer({
      sourceAccountId: A_SOURCE,
      targetAccountId: A_TARGET,
      amountCents: 30,
      date: PAST,
    }).expect(201);

    const legs = await readTransferLegs(pool, transferEnvelope.parse(response.body).data.splitGroupId);
    expect(legs.map((leg) => leg.description)).toEqual(['', '']);
  });

  it('whenBalanceEqualsAmount_thenTransferSucceedsAtTheLimit', async () => {
    await transfer({
      sourceAccountId: A_SOURCE,
      targetAccountId: A_TARGET,
      amountCents: 1000,
      date: PAST,
    }).expect(201);

    expect((await balanceOf(pool, A_SOURCE)).currentCents).toBe(0);
    expect((await balanceOf(pool, A_TARGET)).currentCents).toBe(1000);
  });

  it('whenForeignAccountIsUsed_then404WithoutPiiOrWrite', async () => {
    const response = await transfer({
      sourceAccountId: A_SOURCE,
      targetAccountId: B_ACCOUNT,
      amountCents: 10,
      date: PAST,
    }).expect(404);

    expect(JSON.stringify(response.body)).toContain('account-not-found');
    expect(JSON.stringify(response.body)).not.toContain(B_ACCOUNT);
    expect(await countOwnTransactions(pool, USER_A)).toBe(0);
    expect(await countOwnTransactions(pool, USER_B)).toBe(0);
  });
});
