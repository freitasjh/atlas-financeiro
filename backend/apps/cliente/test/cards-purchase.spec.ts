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
  installInstallmentFault,
  installRecalcFault,
  invoiceRow,
  removeInstallmentFault,
  removeRecalcFault,
  seedAccount,
  seedCards,
  seedInvoices,
  snapshotInvoice,
  startCardsApp,
} from './support/cards-fixture';

/** RF-06/RF-07 — compra à vista e parcelas com vínculo de fatura e compensação. */
const USER_A = randomUUID();
const USER_B = randomUUID();
const USERS = [USER_A, USER_B];
const ACCOUNT_A = randomUUID();
const CARD_A = randomUUID();
const CARD_B = randomUUID();
const CATEGORY_B = randomUUID();
const PAID_INVOICE = randomUUID();

describe('RF-06/RF-07 — compras e parcelas', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  let tokenA: string;

  function auth(body: Record<string, unknown>, path: string) {
    return request(app.getHttpServer())
      .post(path)
      .set('Authorization', `Bearer ${tokenA}`)
      .send(body);
  }

  async function seed(): Promise<void> {
    await removeRecalcFault(pool);
    await removeInstallmentFault(pool);
    await deleteCardsData(pool, USERS);
    await pool.query('DELETE FROM cliente.categories WHERE id = $1', [CATEGORY_B]);
    await seedAccount(pool, ACCOUNT_A, USER_A, 100000);
    await pool.query(
      `INSERT INTO cliente.categories (id, user_id, name, type) VALUES ($1,$2,'B','expense')`,
      [CATEGORY_B, USER_B],
    );
    await seedCards(pool, [
      cardRow({ id: CARD_A, userId: USER_A, accountId: ACCOUNT_A, closingDay: 10, dueDay: 17 }),
      cardRow({ id: CARD_B, userId: USER_B, accountId: randomUUID() }),
    ]);
    await seedInvoices(pool, [
      invoiceRow({
        id: PAID_INVOICE,
        userId: USER_A,
        creditCardId: CARD_A,
        periodStart: '2026-01-01',
        periodEnd: '2026-01-10',
        dueDate: '2026-01-17',
        status: 'paid',
        totalCents: 100,
        paidCents: 100,
        paidAt: '2026-12-01T00:00:00Z',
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
    await removeRecalcFault(pool);
    await removeInstallmentFault(pool);
    await app?.close();
    if (pool) {
      await deleteCardsData(pool, USERS);
      await pool.query('DELETE FROM cliente.categories WHERE id = $1', [CATEGORY_B]);
      await pool.end();
    }
  });

  it('whenPurchaseIsCreated_thenOneExpenseRowCarriesInvoiceIdAndTotalIsRecalculated', async () => {
    const response = await auth(
      {
        cardId: CARD_A,
        description: 'Compra',
        totalCents: 1234,
        date: '2026-12-01',
      },
      '/credit-cards/purchases',
    ).expect(201);
    expect(response.body.data.invoiceId).toBeTruthy();
    expect(response.body.data).toMatchObject({
      amountCents: 1234,
      isTransfer: false,
      type: 'expense',
    });
    const rows = await pool.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM cliente.transactions WHERE invoice_id = $1 AND is_transfer = false',
      [response.body.data.invoiceId],
    );
    expect(rows.rows[0]?.n).toBe(1);
    expect((await snapshotInvoice(pool, response.body.data.invoiceId)).totalCents).toBe(1234);
  });

  it('whenCategoryBelongsToOtherOwner_then409BeforeProvisioning', async () => {
    const response = await auth(
      {
        cardId: CARD_A,
        description: 'Compra',
        totalCents: 100,
        date: '2026-12-01',
        categoryId: CATEGORY_B,
      },
      '/credit-cards/purchases',
    ).expect(409);
    expect(response.body).toEqual({ version: 'v1', error: 'category-tenant-mismatch' });
    const invoices = await pool.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM cliente.invoices WHERE user_id = $1',
      [USER_A],
    );
    expect(invoices.rows[0]?.n).toBe(1);
  });

  it('whenTargetInvoiceIsPaid_then409Named', async () => {
    const response = await auth(
      {
        cardId: CARD_A,
        description: 'Compra',
        totalCents: 100,
        date: '2026-12-01',
        targetInvoiceId: PAID_INVOICE,
      },
      '/credit-cards/purchases',
    ).expect(409);
    expect(response.body).toEqual({ version: 'v1', error: 'purchase-invoice-paid' });
  });

  it('whenRecalcFails_thenRowIsCompensatedAndNoOrphanRemains', async () => {
    const invoiceId = randomUUID();
    await seedInvoices(pool, [
      invoiceRow({
        id: invoiceId,
        userId: USER_A,
        creditCardId: CARD_A,
        periodStart: '2026-11-11',
        periodEnd: '2026-12-10',
        dueDate: '2026-12-17',
      }),
    ]);
    await installRecalcFault(pool, invoiceId);
    try {
      await auth(
        {
          cardId: CARD_A,
          description: 'Compra',
          totalCents: 100,
          date: '2026-12-01',
          targetInvoiceId: invoiceId,
        },
        '/credit-cards/purchases',
      ).expect(500);
      const rows = await pool.query<{ n: number }>(
        'SELECT count(*)::int AS n FROM cliente.transactions WHERE invoice_id = $1',
        [invoiceId],
      );
      expect(rows.rows[0]?.n).toBe(0);
    } finally {
      await removeRecalcFault(pool);
    }
  });

  it('whenTwoPurchasesShareCycle_thenProvisionReusesTheWinner', async () => {
    const [a, b] = await Promise.all([
      auth(
        { cardId: CARD_A, description: 'A', totalCents: 100, date: '2026-12-01' },
        '/credit-cards/purchases',
      ).expect(201),
      auth(
        { cardId: CARD_A, description: 'B', totalCents: 200, date: '2026-12-01' },
        '/credit-cards/purchases',
      ).expect(201),
    ]);
    expect(a.body.data.invoiceId).toBe(b.body.data.invoiceId);
    expect((await snapshotInvoice(pool, a.body.data.invoiceId)).totalCents).toBe(300);
  });

  it('whenInstallmentsAreCreated_thenPlanAndExactRowsAreWritten', async () => {
    const response = await auth(
      {
        cardId: CARD_A,
        description: 'Parcelada',
        totalCents: 100,
        count: 3,
        firstDate: '2026-12-01',
      },
      '/credit-cards/installments',
    ).expect(201);
    expect(response.body.data.planId).toBeTruthy();
    expect(response.body.data.rows.map((row: { amountCents: number }) => row.amountCents)).toEqual([
      34, 33, 33,
    ]);
    expect(
      response.body.data.rows.map((row: { installmentNumber: number }) => row.installmentNumber),
    ).toEqual([1, 2, 3]);
    const rows = await pool.query<{ n: number; total: string }>(
      `SELECT count(*)::int AS n, sum(amount_cents)::text AS total
         FROM cliente.transactions WHERE installment_plan_id = $1`,
      [response.body.data.planId],
    );
    expect(rows.rows[0]?.n).toBe(3);
    expect(Number(rows.rows[0]?.total)).toBe(100);
  });

  it('whenThirdInstallmentFails_thenRowsAreDeletedBeforePlan', async () => {
    await installInstallmentFault(pool);
    try {
      await auth(
        {
          cardId: CARD_A,
          description: 'Parcelada',
          totalCents: 30,
          count: 3,
          firstDate: '2026-12-01',
        },
        '/credit-cards/installments',
      ).expect(500);
      const rows = await pool.query<{ n: number }>(
        'SELECT count(*)::int AS n FROM cliente.transactions WHERE user_id = $1',
        [USER_A],
      );
      const plans = await pool.query<{ n: number }>(
        'SELECT count(*)::int AS n FROM cliente.installment_plans WHERE user_id = $1',
        [USER_A],
      );
      expect(rows.rows[0]?.n).toBe(0);
      expect(plans.rows[0]?.n).toBe(0);
    } finally {
      await removeInstallmentFault(pool);
    }
  });

  it('whenCountIsOutOfRange_then400', async () => {
    await auth(
      {
        cardId: CARD_A,
        description: 'Parcelada',
        totalCents: 30,
        count: 1,
        firstDate: '2026-12-01',
      },
      '/credit-cards/installments',
    ).expect(400);
  });
});
