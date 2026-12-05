import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { Pool } from 'pg';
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
  snapshotInvoice,
  startCardsApp,
  transactionRow,
} from './support/cards-fixture';

/** RF-03/RF-05 — faturas por coluna, provisão, recalc só no servidor e guards. */
const USER_A = randomUUID();
const USER_B = randomUUID();
const USERS = [USER_A, USER_B];
const ACCOUNT_A = randomUUID();
const CARD_A = randomUUID();
const CARD_B = randomUUID();
const INVOICE_A = randomUUID();
const INVOICE_B = randomUUID();

describe('RF-03/RF-05 — faturas', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  let tokenA: string;

  function auth(req: request.Test, token = tokenA) {
    return req.set('Authorization', `Bearer ${token}`);
  }

  async function seed(): Promise<void> {
    await deleteCardsData(pool, USERS);
    await seedAccount(pool, ACCOUNT_A, USER_A, 100000);
    await seedCards(pool, [
      cardRow({ id: CARD_A, userId: USER_A, accountId: ACCOUNT_A }),
      cardRow({ id: CARD_B, userId: USER_B, accountId: randomUUID() }),
    ]);
    await seedInvoices(pool, [
      invoiceRow({
        id: INVOICE_A,
        userId: USER_A,
        creditCardId: CARD_A,
        periodStart: '2026-11-11',
        periodEnd: '2026-12-10',
        dueDate: '2026-12-17',
      }),
      invoiceRow({
        id: INVOICE_B,
        userId: USER_A,
        creditCardId: CARD_A,
        periodStart: '2026-12-11',
        periodEnd: '2027-01-10',
        dueDate: '2027-01-17',
        status: 'closed',
      }),
    ]);
  }

  beforeAll(async () => {
    env = configureEnv();
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    pool = new Pool({ connectionString: b2.CLIENTE_DATABASE_URL });
    await applyClienteMigration(pool);
    await applyCardsMigration(pool);
    app = await startCardsApp(env, pool);
    tokenA = signToken(env, { sub: USER_A, role: 'admin' });
  });

  beforeEach(seed);

  afterAll(async () => {
    await app?.close();
    if (pool) {
      await deleteCardsData(pool, USERS);
      await pool.end();
    }
  });

  it('whenInvoiceIsCreated_thenOnlySixColumnsAndOpenZeroNull', async () => {
    const response = await auth(
      request(app.getHttpServer())
        .post('/invoices')
        .send({
          creditCardId: CARD_A,
          periodStart: '2027-01-11',
          periodEnd: '2027-02-10',
          dueDate: '2027-02-17',
        }),
    ).expect(201);
    expect(response.body.data).toMatchObject({
      creditCardId: CARD_A,
      status: 'open',
      totalCents: 0,
      paidCents: 0,
      paidAt: null,
    });
    const snapshot = await snapshotInvoice(pool, response.body.data.id);
    expect(snapshot).toEqual({ status: 'open', totalCents: 0, paidCents: 0, paidAt: null });
  });

  it('whenCreateCarriesStatusOrTotal_then400NamesField', async () => {
    for (const field of ['status', 'total_cents', 'paid_cents', 'paid_at']) {
      const response = await auth(
        request(app.getHttpServer())
          .post('/invoices')
          .send({
            creditCardId: CARD_A,
            periodStart: '2027-02-11',
            periodEnd: '2027-03-10',
            dueDate: '2027-03-17',
            [field]: 'x',
          }),
      ).expect(400);
      expect(JSON.stringify(response.body), field).toContain(field);
    }
  });

  it('whenCardBelongsToOtherOwner_then409TenantMismatch', async () => {
    const response = await auth(
      request(app.getHttpServer())
        .post('/invoices')
        .send({
          creditCardId: CARD_B,
          periodStart: '2027-03-11',
          periodEnd: '2027-04-10',
          dueDate: '2027-04-17',
        }),
    ).expect(409);
    expect(response.body).toEqual({ version: 'v1', error: 'invoice-tenant-mismatch' });
  });

  it('whenListIsFilteredByCard_thenOnlyOwnInvoicesOfThatCard', async () => {
    const response = await auth(
      request(app.getHttpServer()).get('/invoices').query({ cardId: CARD_A }),
    ).expect(200);
    expect(response.body.data.map((item: { id: string }) => item.id).sort()).toEqual(
      [INVOICE_A, INVOICE_B].sort(),
    );
    const foreign = await auth(
      request(app.getHttpServer()).get('/invoices').query({ cardId: CARD_B }),
    ).expect(200);
    expect(foreign.body.data).toEqual([]);
  });

  it('whenRecalc_thenTotalIsSumOfNonTransfersOnly', async () => {
    await seedCardTransactions(pool, [
      transactionRow({
        userId: USER_A,
        accountId: ACCOUNT_A,
        invoiceId: INVOICE_A,
        amountCents: 100,
        date: '2026-12-01',
      }),
      transactionRow({
        userId: USER_A,
        accountId: ACCOUNT_A,
        invoiceId: INVOICE_A,
        amountCents: 250,
        date: '2026-12-02',
      }),
      transactionRow({
        userId: USER_A,
        accountId: ACCOUNT_A,
        invoiceId: INVOICE_A,
        amountCents: 999,
        date: '2026-12-03',
        isTransfer: true,
      }),
    ]);

    const response = await auth(
      request(app.getHttpServer()).post(`/invoices/${INVOICE_A}/recalc`),
    ).expect(200);
    expect(response.body).toEqual({ version: 'v1', data: { totalCents: 350 } });
    expect((await snapshotInvoice(pool, INVOICE_A)).totalCents).toBe(350);
  });

  it('whenClosedInvoiceIsReopened_thenPaidCentsIsPreserved', async () => {
    await pool.query(
      `UPDATE cliente.invoices SET status = 'closed', paid_cents = 40
        WHERE id = $1`,
      [INVOICE_A],
    );
    await auth(request(app.getHttpServer()).post(`/invoices/${INVOICE_A}/reopen`)).expect(200);
    const snapshot = await snapshotInvoice(pool, INVOICE_A);
    expect(snapshot.status).toBe('open');
    expect(snapshot.paidCents).toBe(40);
  });

  it('whenPaidInvoiceIsEdited_thenPaidCentsImmutableAndRecalcLocked', async () => {
    await pool.query(
      `UPDATE cliente.invoices SET status = 'paid', total_cents = 350,
        paid_cents = 350, paid_at = now() WHERE id = $1`,
      [INVOICE_A],
    );
    const response = await auth(
      request(app.getHttpServer()).post(`/invoices/${INVOICE_A}/recalc`),
    ).expect(409);
    expect(response.body).toEqual({ version: 'v1', error: 'invoice-paid-locked' });
    const snapshot = await snapshotInvoice(pool, INVOICE_A);
    // Guarda de aplicação: recalc/recusa não pode apagar uma quitação real.
    expect(snapshot).toMatchObject({ status: 'paid', totalCents: 350, paidCents: 350 });
    expect(snapshot.paidAt).not.toBeNull();
  });

  it('whenRecalcTargetsForeignInvoice_then404WithoutValue', async () => {
    const response = await auth(
      request(app.getHttpServer()).post(`/invoices/${randomUUID()}/recalc`),
    ).expect(404);
    expect(response.body).toEqual({ version: 'v1', error: 'invoice-not-found' });
  });
});
