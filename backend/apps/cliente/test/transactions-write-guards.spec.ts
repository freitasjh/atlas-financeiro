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
  categoryRow,
  countOwnTransactions,
  deleteWriteFixtures,
  seedWriteFixtures,
  startWriteApp,
} from './support/transactions-write-fixture';

/**
 * RF-09 — guards de posse de conta/categoria ANTES da escrita, 404 fixo sem
 * PII; campos de fatura/plano/transferência/dono caem no `strictObject`; toda
 * escrita filtra `user_id` explicitamente.
 */
const USER_A = randomUUID();
const USER_B = randomUUID();
const USERS = [USER_A, USER_B];
const A_ACCOUNT = randomUUID();
const A_CATEGORY = randomUUID();
const B_ACCOUNT = randomUUID();
const B_CATEGORY = randomUUID();
const A_TX = randomUUID();
const PAST = '2020-01-01';
const SERVICE = path.resolve(process.cwd(), 'apps/cliente/src/transactions/transactions.service.ts');

describe('RF-09 — guards de posse e campos proibidos', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  let tokenA: string;

  async function seed(): Promise<void> {
    await deleteWriteFixtures(pool, USERS);
    await seedWriteFixtures(pool, {
      accounts: [
        accountRow({ id: A_ACCOUNT, userId: USER_A, initialBalanceCents: 1000 }),
        accountRow({ id: B_ACCOUNT, userId: USER_B, initialBalanceCents: 1000 }),
      ],
      categories: [
        categoryRow({ id: A_CATEGORY, userId: USER_A }),
        categoryRow({ id: B_CATEGORY, userId: USER_B }),
      ],
      transactions: [
        { id: A_TX, userId: USER_A, accountId: A_ACCOUNT, amountCents: 100, date: PAST },
      ],
    });
  }

  function create(body: Record<string, unknown>, token: string = tokenA) {
    return request(app.getHttpServer())
      .post('/transactions')
      .set('Authorization', `Bearer ${token}`)
      .send(body);
  }

  function update(id: string, body: Record<string, unknown>) {
    return request(app.getHttpServer())
      .patch(`/transactions/${id}`)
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
      await deleteWriteFixtures(pool, USERS);
      await pool.end();
    }
  });

  it('whenForeignAccountOrCategoryIsUsedOnCreate_then404WithoutPiiAndNoWrite', async () => {
    const forAccount = await create({
      accountId: B_ACCOUNT,
      amountCents: 10,
      type: 'expense',
      date: PAST,
    }).expect(404);
    expect(JSON.stringify(forAccount.body)).toContain('account-not-found');
    expect(JSON.stringify(forAccount.body)).not.toContain(B_ACCOUNT);

    const forCategory = await create({
      accountId: A_ACCOUNT,
      categoryId: B_CATEGORY,
      amountCents: 10,
      type: 'expense',
      date: PAST,
    }).expect(404);
    expect(JSON.stringify(forCategory.body)).toContain('category-not-found');
    expect(JSON.stringify(forCategory.body)).not.toContain(B_CATEGORY);

    expect(await countOwnTransactions(pool, USER_A)).toBe(1);
    expect(await countOwnTransactions(pool, USER_B)).toBe(0);
  });

  it('whenForeignAccountIsUsedOnUpdate_then404AndRowUnchanged', async () => {
    const response = await update(A_TX, { accountId: B_ACCOUNT }).expect(404);

    expect(JSON.stringify(response.body)).toContain('account-not-found');
    const stored = await pool.query<{ account_id: string }>(
      'SELECT account_id FROM cliente.transactions WHERE id = $1',
      [A_TX],
    );
    expect(stored.rows[0]?.account_id).toBe(A_ACCOUNT);
  });

  it('whenForbiddenFieldsAreSent_then400NamingEachOne', async () => {
    const forbidden: Record<string, unknown> = {
      user_id: USER_A,
      tenant_id: USER_A,
      isTransfer: true,
      transferDestinationAccountId: B_ACCOUNT,
      splitGroupId: randomUUID(),
      invoiceId: randomUUID(),
      installmentPlanId: randomUUID(),
      reconciled: true,
    };
    for (const [key, value] of Object.entries(forbidden)) {
      const response = await create({
        accountId: A_ACCOUNT,
        amountCents: 10,
        type: 'expense',
        date: PAST,
        [key]: value,
      }).expect(400);
      expect(response.body, key).toMatchObject({ version: 'v1', field: key });
    }
    expect(await countOwnTransactions(pool, USER_A)).toBe(1);
  });

  it('whenSubIsNotUuid_then404BeforeAnyWriteWithoutEcho', async () => {
    const token = signToken(env, { sub: 'legacy-user', role: 'admin' });
    const response = await create(
      { accountId: A_ACCOUNT, amountCents: 10, type: 'expense', date: PAST },
      token,
    ).expect(404);

    expect(JSON.stringify(response.body)).toContain('transaction-not-found');
    expect(JSON.stringify(response.body)).not.toContain('legacy-user');
  });

  it('whenWriteStatementsAreInspected_thenEachOneCarriesTheOwnerPredicate', () => {
    const source = readFileSync(SERVICE, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, ' ')
      .replace(/(^|[^:])\/\/.*$/gm, '$1 ');
    const statements = [...source.matchAll(/\.(insert|update|delete)\(/g)];
    expect(statements.length).toBeGreaterThanOrEqual(3);
    for (const match of statements) {
      const window = source.slice(match.index ?? 0, (match.index ?? 0) + 900);
      expect(window, `statement em ${SERVICE} sem user_id`).toContain('userId');
    }
  });
});
