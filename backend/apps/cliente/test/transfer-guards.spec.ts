import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { Pool } from 'pg';
import { loadB2Env } from './support/b2-gate';
import { applyClienteMigration } from './support/migrate';
import { configureEnv, signToken, type TestEnv } from './support/setup';
import {
  accountRow,
  countOwnTransactions,
  deleteWriteFixtures,
  seedWriteFixtures,
  startWriteApp,
} from './support/transfer-fixture';

/**
 * RF-06 — guards e erros fixos: mesma conta ⇒ 400 `transfer-same-account`;
 * estrangeira/não-UUID ⇒ 404 `account-not-found` sem PII; valor/data ⇒ 400 com
 * campo; `sub` não-UUID ⇒ 404 sem eco; 403 nunca para ownership; 0 PII/SQL.
 * (prova local, não produção; E2 aberto)
 */
const USER_A = randomUUID();
const USER_B = randomUUID();
const USERS = [USER_A, USER_B];
const A_SOURCE = randomUUID();
const A_TARGET = randomUUID();
const B_ACCOUNT = randomUUID();
const PAST = '2020-01-01';
const FUTURE = '2999-01-01';
const SERVICE = path.resolve(process.cwd(), 'apps/cliente/src/transactions/transactions.service.ts');

describe('RF-06 — guards e erros fixos sem PII', () => {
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
        accountRow({ id: B_ACCOUNT, userId: USER_B, initialBalanceCents: 1000 }),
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

  it('whenSourceEqualsTarget_then400NamingTargetBeforeAnyQuery', async () => {
    const response = await transfer({
      sourceAccountId: A_SOURCE,
      targetAccountId: A_SOURCE,
      amountCents: 10,
      date: PAST,
    }).expect(400);

    expect(response.body).toMatchObject({ version: 'v1', field: 'targetAccountId' });
    expect(JSON.stringify(response.body)).toContain('transfer-same-account');
    expect(await countOwnTransactions(pool, USER_A)).toBe(0);
  });

  it('whenAccountBelongsToAnotherOwner_then404WithoutPiiAndNoWrite', async () => {
    for (const body of [
      { sourceAccountId: B_ACCOUNT, targetAccountId: A_TARGET, amountCents: 10, date: PAST },
      { sourceAccountId: A_SOURCE, targetAccountId: B_ACCOUNT, amountCents: 10, date: PAST },
    ]) {
      const response = await transfer(body).expect(404);
      expect(JSON.stringify(response.body)).toContain('account-not-found');
      expect(JSON.stringify(response.body)).not.toContain(B_ACCOUNT);
    }
    expect(await countOwnTransactions(pool, USER_A)).toBe(0);
    expect(await countOwnTransactions(pool, USER_B)).toBe(0);
  });

  it('whenAmountIsNotPositive_then400NamingAmountCentsAndNoWrite', async () => {
    for (const amountCents of [0, -5, 1.5]) {
      const response = await transfer({
        sourceAccountId: A_SOURCE,
        targetAccountId: A_TARGET,
        amountCents,
        date: PAST,
      }).expect(400);
      expect(response.body).toMatchObject({ version: 'v1', field: 'amountCents' });
    }
    expect(await countOwnTransactions(pool, USER_A)).toBe(0);
  });

  it('whenDateIsFutureOrInvalid_then400NamingDateAndNoWrite', async () => {
    const future = await transfer({
      sourceAccountId: A_SOURCE,
      targetAccountId: A_TARGET,
      amountCents: 10,
      date: FUTURE,
    }).expect(400);
    expect(future.body).toMatchObject({ version: 'v1', field: 'date' });

    const invalid = await transfer({
      sourceAccountId: A_SOURCE,
      targetAccountId: A_TARGET,
      amountCents: 10,
      date: 'ontem',
    }).expect(400);
    expect(invalid.body).toMatchObject({ version: 'v1', field: 'date' });
    expect(await countOwnTransactions(pool, USER_A)).toBe(0);
  });

  it('whenForbiddenFieldsAreSent_then400NamingEachOneAndNoWrite', async () => {
    const forbidden: Record<string, unknown> = {
      user_id: USER_A,
      tenant_id: USER_A,
      isTransfer: true,
      transferDestinationAccountId: B_ACCOUNT,
      splitGroupId: randomUUID(),
      invoiceId: randomUUID(),
      installmentPlanId: randomUUID(),
      categoryId: randomUUID(),
      type: 'expense',
      reconciled: true,
    };
    for (const [key, value] of Object.entries(forbidden)) {
      const response = await transfer({
        sourceAccountId: A_SOURCE,
        targetAccountId: A_TARGET,
        amountCents: 10,
        date: PAST,
        [key]: value,
      }).expect(400);
      expect(response.body, key).toMatchObject({ version: 'v1', field: key });
    }
    expect(await countOwnTransactions(pool, USER_A)).toBe(0);
  });

  it('whenSubIsNotUuid_then404WithoutEchoAndNoWrite', async () => {
    const token = signToken(env, { sub: 'legacy-user', role: 'admin' });
    const response = await transfer(
      { sourceAccountId: A_SOURCE, targetAccountId: A_TARGET, amountCents: 10, date: PAST },
      token,
    ).expect(404);

    expect(JSON.stringify(response.body)).toContain('account-not-found');
    expect(JSON.stringify(response.body)).not.toContain('legacy-user');
    expect(await countOwnTransactions(pool, USER_A)).toBe(0);
  });

  it('whenTokenIsAbsent_then401WithoutTouchingTheDatabase', async () => {
    await request(app.getHttpServer())
      .post('/transactions/transfer')
      .send({ sourceAccountId: A_SOURCE, targetAccountId: A_TARGET, amountCents: 10, date: PAST })
      .expect(401);
    expect(await countOwnTransactions(pool, USER_A)).toBe(0);
  });

  it('whenWriteStatementsAreInspected_thenEachOneCarriesTheOwnerPredicate', () => {
    const source = readFileSync(SERVICE, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, ' ')
      .replace(/(^|[^:])\/\/.*$/gm, '$1 ');
    const statements = [...source.matchAll(/\.(insert|update|delete)\(/g)];
    expect(statements.length).toBeGreaterThanOrEqual(4);
    for (const match of statements) {
      const window = source.slice(match.index ?? 0, (match.index ?? 0) + 900);
      expect(window, `statement em ${SERVICE} sem user_id`).toContain('userId');
    }
  });
});
