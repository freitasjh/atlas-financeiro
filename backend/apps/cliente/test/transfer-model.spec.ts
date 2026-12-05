import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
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
  deleteWriteFixtures,
  readTransferLegs,
  seedWriteFixtures,
  startWriteApp,
} from './support/transfer-fixture';

/**
 * RF-03 — modelo P4 exato: exatamente 2 linhas `is_transfer=false`, mesmo
 * `split_group_id` gerado no servidor, origem `expense`/destino `income`,
 * `category_id=NULL`, `reconciled=true`, sem `invoice_id`; 0 híbrido, 0 coluna
 * de destino. (prova local, não produção; E2 aberto)
 */
const USER_A = randomUUID();
const USERS = [USER_A];
const A_SOURCE = randomUUID();
const A_TARGET = randomUUID();
const PAST = '2020-01-01';
const SERVICE = path.resolve(process.cwd(), 'apps/cliente/src/transactions/transactions.service.ts');
const MIGRATION_007 = path.resolve(process.cwd(), 'migrations/007_cliente_transferencia.sql');

describe('RF-03 — modelo P4 exato, 0 híbrido', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  let tokenA: string;

  beforeAll(async () => {
    env = configureEnv();
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    pool = new Pool({ connectionString: b2.CLIENTE_DATABASE_URL });
    await applyClienteMigration(pool);
    app = await startWriteApp(env, pool);
    tokenA = signToken(env, { sub: USER_A, role: 'admin' });
    await deleteWriteFixtures(pool, USERS);
    await seedWriteFixtures(pool, {
      accounts: [
        accountRow({ id: A_SOURCE, userId: USER_A, initialBalanceCents: 1000 }),
        accountRow({ id: A_TARGET, userId: USER_A, initialBalanceCents: 0 }),
      ],
    });
  });

  beforeEach(async () => {
    await pool.query('DELETE FROM cliente.transactions WHERE user_id = $1', [USER_A]);
  });

  afterAll(async () => {
    await app?.close();
    if (pool) {
      await deleteWriteFixtures(pool, USERS);
      await pool.end();
    }
  });

  it('whenTransferIsStored_thenExactlyTwoLegsShareTheServerGeneratedGroup', async () => {
    const response = await request(app.getHttpServer())
      .post('/transactions/transfer')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ sourceAccountId: A_SOURCE, targetAccountId: A_TARGET, amountCents: 50, date: PAST })
      .expect(201);

    const { splitGroupId } = transferEnvelope.parse(response.body).data;
    const legs = await readTransferLegs(pool, splitGroupId);
    expect(legs).toHaveLength(2);
    expect(new Set(legs.map((leg) => leg.splitGroupId))).toEqual(new Set([splitGroupId]));
    for (const leg of legs) {
      expect(leg.isTransfer).toBe(false);
      expect(leg.reconciled).toBe(true);
      expect(leg.categoryId).toBeNull();
      expect(leg.installmentPlanId).toBeNull();
    }
    expect(legs.find((leg) => leg.accountId === A_SOURCE)?.type).toBe('expense');
    expect(legs.find((leg) => leg.accountId === A_TARGET)?.type).toBe('income');

    const invoice = await pool.query(
      'SELECT count(*)::int AS n FROM cliente.transactions WHERE user_id = $1 AND installment_plan_id IS NOT NULL',
      [USER_A],
    );
    expect(invoice.rows[0]?.n).toBe(0);
  });

  it('whenDestinationColumnIsSearched_thenNoSingleLegModelExists', () => {
    for (const [file, source] of [
      ['transactions.service.ts', readFileSync(SERVICE, 'utf8')],
      ['007_cliente_transferencia.sql', readFileSync(MIGRATION_007, 'utf8')],
    ] as const) {
      expect(source, file).not.toMatch(/transfer_destination_account_id/i);
    }
  });
});
