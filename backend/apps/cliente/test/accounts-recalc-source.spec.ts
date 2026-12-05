import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { Pool } from 'pg';
import { accountEnvelope, accountListEnvelope } from '@shared/v1';
import { loadB2Env } from './support/b2-gate';
import { applyClienteMigration } from './support/migrate';
import { configureEnv, signToken, type TestEnv } from './support/setup';
import {
  deleteAccounts,
  snapshotAccount,
  startAccountsApp,
} from './support/accounts-fixture';

/**
 * RF-05 — escritor único de `current_balance_cents`: o `create` semeia
 * `current = initial`; o `update` não lê/recalcula/escreve saldo; a evolução
 * posterior vem do recalc de `transactions` já entregue. Nenhuma segunda
 * fórmula em `apps/cliente/src/accounts`.
 */
const USER_A = randomUUID();
const USERS = [USER_A];
const PAST = '2020-01-01';
const SRC = path.resolve(process.cwd(), 'apps/cliente/src/accounts');

describe('RF-05 — seed no create e zero fórmula em accounts', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  let tokenA: string;

  function create(body: Record<string, unknown>) {
    return request(app.getHttpServer())
      .post('/accounts')
      .set('Authorization', `Bearer ${tokenA}`)
      .send(body);
  }

  function writeTransaction(body: Record<string, unknown>) {
    return request(app.getHttpServer())
      .post('/transactions')
      .set('Authorization', `Bearer ${tokenA}`)
      .send(body);
  }

  async function readBalance(accountId: string): Promise<number> {
    const response = await request(app.getHttpServer())
      .get('/accounts')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    const parsed = accountListEnvelope.parse(response.body);
    return parsed.data.find((item) => item.id === accountId)?.currentBalanceCents ?? -1;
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

  beforeEach(async () => {
    await deleteAccounts(pool, USERS);
  });

  afterAll(async () => {
    await app?.close();
    if (pool) {
      await deleteAccounts(pool, USERS);
      await pool.end();
    }
  });

  it('whenCreateSeedsBalance_thenCurrentEqualsInitial', async () => {
    const response = await create({
      name: 'saldo',
      type: 'checking',
      initialBalanceCents: 12345,
    }).expect(201);

    const item = accountEnvelope.parse(response.body).data;
    expect(item.currentBalanceCents).toBe(12345);
    expect(item.initialBalanceCents).toBe(12345);
    expect((await snapshotAccount(pool, item.id)).currentCents).toBe(12345);
  });

  it('whenTransactionsAreWritten_thenBalanceEvolvesOnlyByTheDeliveredRecalc', async () => {
    const response = await create({
      name: 'recalc',
      type: 'checking',
      initialBalanceCents: 10000,
    }).expect(201);
    const accountId = accountEnvelope.parse(response.body).data.id;

    await writeTransaction({
      accountId,
      amountCents: 3000,
      type: 'expense',
      date: PAST,
    }).expect(201);
    await writeTransaction({
      accountId,
      amountCents: 500,
      type: 'income',
      date: PAST,
    }).expect(201);

    expect(await readBalance(accountId)).toBe(7500);
  });

  it('whenMetadataIsUpdated_thenBalanceIsIdenticalBeforeAndAfter', async () => {
    const response = await create({
      name: 'metadados',
      type: 'checking',
      initialBalanceCents: 9000,
    }).expect(201);
    const accountId = accountEnvelope.parse(response.body).data.id;

    await request(app.getHttpServer())
      .patch(`/accounts/${accountId}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ name: 'novo nome', type: 'wallet' })
      .expect(200);

    expect((await snapshotAccount(pool, accountId)).currentCents).toBe(9000);
    expect(await readBalance(accountId)).toBe(9000);
  });

  it('whenAccountsSourceIsScanned_thenNoSecondBalanceFormulaExists', () => {
    const service = readFileSync(path.join(SRC, 'accounts.service.ts'), 'utf8');
    expect(service).not.toMatch(/\bSUM\s*\(/i);
    expect(service).not.toMatch(/initialBalanceCents\s*\+/);
    expect(service).not.toMatch(/transactions\.service|recalcBalances|recalcAccount/);
    expect(service).not.toMatch(/\.set\(\s*\{[^}]*currentBalanceCents/s);
  });

  it('whenTransactionsRecalcSpecIsRead_thenTheDeliveredRecalcRemainsTheOwner', () => {
    const recalc = readFileSync(
      path.resolve(process.cwd(), 'apps/cliente/test/transactions-write-recalc.spec.ts'),
      'utf8',
    );
    expect(recalc).toContain('recalc');
  });
});
