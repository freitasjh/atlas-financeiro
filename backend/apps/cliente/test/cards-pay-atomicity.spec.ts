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
  installTransferFault,
  invoiceRow,
  removeTransferFault,
  seedAccount,
  seedCardTransactions,
  seedCards,
  seedInvoices,
  snapshotInvoice,
  startCardsApp,
  transactionRow,
  transfersFor,
} from './support/cards-fixture';

/** RF-04 — liquidação atômica: valor no servidor, 1 transferência e quitação juntos. */
const USER_A = randomUUID();
const USER_B = randomUUID();
const USERS = [USER_A, USER_B];
const ACCOUNT_A = randomUUID();
const ACCOUNT_B = randomUUID();
const CARD_A = randomUUID();
const INVOICE_A = randomUUID();
const EMPTY_INVOICE = randomUUID();

describe('RF-04 — atomicidade da liquidação', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  let tokenA: string;

  function pay(invoiceId: string, accountId: string, token = tokenA) {
    return request(app.getHttpServer())
      .post(`/invoices/${invoiceId}/pay`)
      .set('Authorization', `Bearer ${token}`)
      .send({ accountId, date: '2026-12-05' });
  }

  async function seed(): Promise<void> {
    await removeTransferFault(pool);
    await deleteCardsData(pool, USERS);
    await seedAccount(pool, ACCOUNT_A, USER_A, 100000);
    await seedAccount(pool, ACCOUNT_B, USER_B, 100000);
    await seedCards(pool, [cardRow({ id: CARD_A, userId: USER_A, accountId: ACCOUNT_A })]);
    await seedInvoices(pool, [
      invoiceRow({
        id: INVOICE_A,
        userId: USER_A,
        creditCardId: CARD_A,
        totalCents: 1000,
      }),
      invoiceRow({
        id: EMPTY_INVOICE,
        userId: USER_A,
        creditCardId: CARD_A,
        periodStart: '2026-12-11',
        periodEnd: '2027-01-10',
        dueDate: '2027-01-17',
      }),
    ]);
    await seedCardTransactions(pool, [
      transactionRow({
        userId: USER_A,
        accountId: ACCOUNT_A,
        invoiceId: INVOICE_A,
        amountCents: 1000,
        date: '2026-12-01',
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
    await removeTransferFault(pool);
    await app?.close();
    if (pool) {
      await deleteCardsData(pool, USERS);
      await pool.end();
    }
  });

  it('whenInvoiceHasDebt_thenOneTransferDebitsAccountAndMarksPaidTogether', async () => {
    const response = await pay(INVOICE_A, ACCOUNT_A).expect(200);
    expect(response.body.data.transferId).toBeTruthy();
    expect(response.body.data.invoiceId).toBe(INVOICE_A);

    const transfers = await transfersFor(pool, INVOICE_A);
    expect(transfers).toHaveLength(1);
    expect(transfers[0]).toMatchObject({
      amountCents: 1000,
      isTransfer: true,
      hasCategory: false,
    });
    const invoice = await snapshotInvoice(pool, INVOICE_A);
    expect(invoice).toMatchObject({ status: 'paid', totalCents: 1000, paidCents: 1000 });
    expect(invoice.paidAt).not.toBeNull();
    const account = await pool.query<{ current: string }>(
      'SELECT current_balance_cents::text AS current FROM cliente.accounts WHERE id = $1',
      [ACCOUNT_A],
    );
    expect(Number(account.rows[0]?.current)).toBe(99000);
  });

  it('whenNewTransactionFollowsPay_thenSettlementDebitSurvivesRecalc', async () => {
    // Fatura sem compras: o débito da quitação é a única saída de caixa.
    // Fatura sem linhas de compra: o débito da quitação é a única saída de
    // caixa. Sem ele, o recalc chegaria a 99500 em vez de 98700.
    await pool.query('DELETE FROM cliente.transactions WHERE invoice_id = $1', [INVOICE_A]);
    await pool.query('UPDATE cliente.invoices SET total_cents = 800 WHERE id = $1', [
      EMPTY_INVOICE,
    ]);
    await pay(EMPTY_INVOICE, ACCOUNT_A).expect(200);
    const afterPay = await pool.query<{ current: string }>(
      'SELECT current_balance_cents::text AS current FROM cliente.accounts WHERE id = $1',
      [ACCOUNT_A],
    );
    expect(Number(afterPay.rows[0]?.current)).toBe(99200);

    await request(app.getHttpServer())
      .post('/transactions')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        accountId: ACCOUNT_A,
        amountCents: 500,
        type: 'expense',
        description: 'Compra posterior',
        date: '2026-12-02',
      })
      .expect(201);

    const after = await pool.query<{ current: string }>(
      'SELECT current_balance_cents::text AS current FROM cliente.accounts WHERE id = $1',
      [ACCOUNT_A],
    );
    expect(Number(after.rows[0]?.current)).toBe(98700);
  });

  it('whenSettlementDateIsFuture_then400AndNoTransfer', async () => {
    const response = await request(app.getHttpServer())
      .post(`/invoices/${INVOICE_A}/pay`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ accountId: ACCOUNT_A, date: '2999-01-01' })
      .expect(400);
    expect(JSON.stringify(response.body)).toContain('date');
    expect(await transfersFor(pool, INVOICE_A)).toEqual([]);
    expect((await snapshotInvoice(pool, INVOICE_A)).status).toBe('open');
  });

  it('whenSmokeSequenceRuns_thenBalanceDerivesOncePerWrite', async () => {
    // Caminho real do smoke: compra via API → quitação → lançamento comum.
    await pool.query('DELETE FROM cliente.transactions WHERE invoice_id = $1', [INVOICE_A]);
    await pool.query(
      `UPDATE cliente.invoices SET total_cents = 0, paid_cents = 0,
        status = 'open', paid_at = NULL WHERE id = $1`,
      [INVOICE_A],
    );
    const balance = async (): Promise<number> => {
      const result = await pool.query<{ current: string }>(
        'SELECT current_balance_cents::text AS current FROM cliente.accounts WHERE id = $1',
        [ACCOUNT_A],
      );
      return Number(result.rows[0]?.current);
    };
    expect(await balance()).toBe(100000);

    const purchase = await request(app.getHttpServer())
      .post('/credit-cards/purchases')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        cardId: CARD_A,
        description: 'Compra do smoke',
        totalCents: 800,
        date: '2026-12-01',
      })
      .expect(201);
    expect(purchase.body.data.invoiceId).toBe(INVOICE_A);
    // Compra no cartão não debita caixa (MOD-07/F2).
    expect(await balance()).toBe(100000);

    await pay(INVOICE_A, ACCOUNT_A).expect(200);
    // Quitação debita UMA vez: 100000 - 800.
    expect(await balance()).toBe(99200);

    await request(app.getHttpServer())
      .post('/transactions')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        accountId: ACCOUNT_A,
        amountCents: 500,
        type: 'expense',
        description: 'Lançamento após quitação',
        date: '2026-12-02',
      })
      .expect(201);
    // Nenhuma dupla contagem: 99200 - 500.
    expect(await balance()).toBe(98700);
  });

  it('whenSubIsInvalidAndDateIsFuture_then404BeforeDateValidation', async () => {
    const legacy = 'legacy-sem-uuid';
    const response = await request(app.getHttpServer())
      .post(`/invoices/${INVOICE_A}/pay`)
      .set('Authorization', `Bearer ${signToken(env, { sub: legacy, role: 'admin' })}`)
      .send({ accountId: ACCOUNT_A, date: '2999-01-01' })
      .expect(404);
    expect(JSON.stringify(response.body)).not.toContain(legacy);
    expect(JSON.stringify(response.body)).not.toContain('date');
  });

  it('whenTwoSessionsPaySameInvoice_thenSecondGetsNamedConflictAndNoSecondDebit', async () => {
    const [first, second] = await Promise.all([
      pay(INVOICE_A, ACCOUNT_A),
      pay(INVOICE_A, ACCOUNT_A),
    ]);
    const statuses = [first.status, second.status].sort();
    expect(statuses).toEqual([200, 409]);
    const rejected = first.status === 409 ? first : second;
    expect(rejected.body).toEqual({ version: 'v1', error: 'invoice-already-paid' });

    expect(await transfersFor(pool, INVOICE_A)).toHaveLength(1);
    const account = await pool.query<{ current: string }>(
      'SELECT current_balance_cents::text AS current FROM cliente.accounts WHERE id = $1',
      [ACCOUNT_A],
    );
    expect(Number(account.rows[0]?.current)).toBe(99000);
  });

  it('whenNothingIsOwed_then409WithoutTransfer', async () => {
    const response = await pay(EMPTY_INVOICE, ACCOUNT_A).expect(409);
    expect(response.body).toEqual({ version: 'v1', error: 'invoice-nothing-to-pay' });
    expect(await transfersFor(pool, EMPTY_INVOICE)).toEqual([]);
    expect((await snapshotInvoice(pool, EMPTY_INVOICE)).status).toBe('open');
  });

  it('whenAccountBelongsToOtherOwner_then404NamedWithoutId', async () => {
    const response = await pay(INVOICE_A, ACCOUNT_B).expect(404);
    expect(response.body).toEqual({ version: 'v1', error: 'account-not-found' });
    expect(await transfersFor(pool, INVOICE_A)).toEqual([]);
  });

  it('whenInsertFailsBeforeCommit_thenNoPaidInvoiceAndNoOrphanTransfer', async () => {
    await installTransferFault(pool, INVOICE_A);
    try {
      const response = await pay(INVOICE_A, ACCOUNT_A).expect(500);
      expect(JSON.stringify(response.body)).not.toContain(USER_A);
      expect(await transfersFor(pool, INVOICE_A)).toEqual([]);
      expect((await snapshotInvoice(pool, INVOICE_A)).status).toBe('open');
      const account = await pool.query<{ current: string }>(
        'SELECT current_balance_cents::text AS current FROM cliente.accounts WHERE id = $1',
        [ACCOUNT_A],
      );
      expect(Number(account.rows[0]?.current)).toBe(100000);
    } finally {
      await removeTransferFault(pool);
    }
  });

  it('whenAmountIsSentInPayload_then400AndNoWrite', async () => {
    const response = await request(app.getHttpServer())
      .post(`/invoices/${INVOICE_A}/pay`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ accountId: ACCOUNT_A, date: '2026-12-05', amountCents: 1 })
      .expect(400);
    expect(JSON.stringify(response.body)).toContain('amountCents');
    expect(await transfersFor(pool, INVOICE_A)).toEqual([]);
  });
});
