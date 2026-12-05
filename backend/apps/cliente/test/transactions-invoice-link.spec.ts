import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { Pool } from 'pg';
import { transactionListEnvelope } from '@shared/v1';
import { loadB2Env } from './support/b2-gate';
import { applyCardsMigration, applyClienteMigration } from './support/migrate';
import { configureEnv, signToken, type TestEnv } from './support/setup';
import {
  cardRow,
  deleteCardsData,
  invoiceRow,
  seedAccount,
  seedCardTransactions,
  seedCards,
  seedInvoices,
  startCardsApp,
  transactionRow,
} from './support/cards-fixture';

/** Leitura: `invoiceId`/`installmentNumber` projetados para a tela de fatura. */
const USER = randomUUID();
const ACCOUNT = randomUUID();
const CARD = randomUUID();
const INVOICE = randomUUID();
const LINKED = randomUUID();
const PLAIN = randomUUID();

describe('RF-01 — leitura de vínculo de fatura/parcela', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  let token: string;

  beforeAll(async () => {
    env = configureEnv();
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    pool = new Pool({ connectionString: b2.CLIENTE_DATABASE_URL });
    await applyClienteMigration(pool);
    await applyCardsMigration(pool);
    await deleteCardsData(pool, [USER]);
    await seedAccount(pool, ACCOUNT, USER, 10000);
    await seedCards(pool, [cardRow({ id: CARD, userId: USER, accountId: ACCOUNT })]);
    await seedInvoices(pool, [invoiceRow({ id: INVOICE, userId: USER, creditCardId: CARD })]);
    await seedCardTransactions(pool, [
      transactionRow({
        id: LINKED,
        userId: USER,
        accountId: ACCOUNT,
        invoiceId: INVOICE,
        installmentNumber: 2,
        amountCents: 100,
        date: '2026-12-01',
      }),
      transactionRow({
        id: PLAIN,
        userId: USER,
        accountId: ACCOUNT,
        amountCents: 50,
        date: '2026-12-02',
      }),
    ]);
    app = await startCardsApp(env, pool);
    token = signToken(env, { sub: USER, role: 'admin' });
  });

  afterAll(async () => {
    await app?.close();
    if (pool) {
      await deleteCardsData(pool, [USER]);
      await pool.end();
    }
  });

  it('whenListIsRead_thenLinkedRowExposesInvoiceAndOrdinalAndPlainRowHasNulls', async () => {
    const response = await request(app.getHttpServer())
      .get('/transactions?pageSize=100')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const parsed = transactionListEnvelope.parse(response.body);
    const linked = parsed.data.items.find((item) => item.id === LINKED);
    const plain = parsed.data.items.find((item) => item.id === PLAIN);

    expect(linked).toMatchObject({ invoiceId: INVOICE, installmentNumber: 2 });
    expect(plain).toMatchObject({ invoiceId: null, installmentNumber: null });
  });

  it('whenItemIsSerialized_thenOnlyContractKeysAreExposed', async () => {
    const response = await request(app.getHttpServer())
      .get('/transactions?pageSize=100')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const raw = JSON.stringify(response.body.data.items);
    expect(raw).toContain('invoiceId');
    expect(raw).toContain('installmentNumber');
    expect(raw).not.toContain('tenant_id');
    expect(raw).not.toContain('user_id');
    expect(raw).not.toContain('invoice_id');
  });
});
