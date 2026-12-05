import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import type { Pool } from 'pg';
import { AppModule } from '../../src/app.module';
import { SESSION_STORE, createInMemorySessionStore } from '../../src/auth/session-store';
import { CLIENTE_DB } from '../../src/database/database.tokens';
import { namedDbFor } from './c2-role';
import { createTestApp, type TestEnv } from './setup';

/** App Nest real da borda `cliente`, com a conexão de teste injetada. */
export async function startCardsApp(env: TestEnv, pool: Pool): Promise<INestApplication> {
  return createTestApp(AppModule, CLIENTE_DB, namedDbFor(pool), [
    { token: SESSION_STORE, value: createInMemorySessionStore() },
  ]);
}

export interface CardSeed {
  readonly id?: string;
  readonly userId: string;
  readonly accountId: string;
  readonly name?: string;
  readonly limitCents?: number;
  readonly closingDay?: number;
  readonly dueDay?: number;
  readonly last4?: string | null;
  readonly theme?: string;
  readonly isDefault?: boolean;
}

export interface InvoiceSeed {
  readonly id?: string;
  readonly userId: string;
  readonly creditCardId: string;
  readonly periodStart?: string;
  readonly periodEnd?: string;
  readonly dueDate?: string;
  readonly status?: string;
  readonly totalCents?: number;
  readonly paidCents?: number;
  readonly paidAt?: string | null;
}

export interface CardTransactionSeed {
  readonly id?: string;
  readonly userId: string;
  readonly accountId: string;
  readonly invoiceId?: string | null;
  readonly categoryId?: string | null;
  readonly installmentPlanId?: string | null;
  readonly installmentNumber?: number | null;
  readonly amountCents: number;
  readonly date: string;
  readonly type?: string;
  readonly isTransfer?: boolean;
  readonly description?: string;
}

export function cardRow(overrides: CardSeed): CardSeed {
  return { id: randomUUID(), ...overrides };
}

export function invoiceRow(overrides: InvoiceSeed): InvoiceSeed {
  return { id: randomUUID(), ...overrides };
}

export function transactionRow(overrides: CardTransactionSeed): CardTransactionSeed {
  return { id: randomUUID(), ...overrides };
}

/** Semeia pela conexão de teste/owner — nunca pela API. */
export async function seedCards(pool: Pool, rows: readonly CardSeed[]): Promise<void> {
  for (const row of rows) {
    await pool.query(
      `INSERT INTO cliente.credit_cards
         (id, user_id, account_id, name, limit_cents, closing_day, due_day,
          last4, holder_name, expiry_mm_aa, theme, is_default)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [
        row.id ?? randomUUID(),
        row.userId,
        row.accountId,
        row.name ?? 'Cartao',
        row.limitCents ?? 100000,
        row.closingDay ?? 10,
        row.dueDay ?? 17,
        row.last4 ?? null,
        null,
        null,
        row.theme ?? 'platinum',
        row.isDefault ?? false,
      ],
    );
  }
}

export async function seedInvoices(pool: Pool, rows: readonly InvoiceSeed[]): Promise<void> {
  for (const row of rows) {
    await pool.query(
      `INSERT INTO cliente.invoices
         (id, user_id, credit_card_id, period_start, period_end, due_date,
          status, total_cents, paid_cents, paid_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        row.id ?? randomUUID(),
        row.userId,
        row.creditCardId,
        row.periodStart ?? '2026-11-11',
        row.periodEnd ?? '2026-12-10',
        row.dueDate ?? '2026-12-17',
        row.status ?? 'open',
        row.totalCents ?? 0,
        row.paidCents ?? 0,
        row.paidAt ?? null,
      ],
    );
  }
}

export async function seedCardTransactions(
  pool: Pool,
  rows: readonly CardTransactionSeed[],
): Promise<void> {
  for (const row of rows) {
    await pool.query(
      `INSERT INTO cliente.transactions
         (id, user_id, account_id, invoice_id, category_id, installment_plan_id,
          installment_number, amount_cents, type, description, date, is_transfer)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [
        row.id ?? randomUUID(),
        row.userId,
        row.accountId,
        row.invoiceId ?? null,
        row.categoryId ?? null,
        row.installmentPlanId ?? null,
        row.installmentNumber ?? null,
        row.amountCents,
        row.type ?? 'expense',
        row.description ?? 'Compra',
        row.date,
        row.isTransfer ?? false,
      ],
    );
  }
}

export async function seedPlans(
  pool: Pool,
  rows: readonly { id: string; userId: string; description?: string; totalCents: number; count: number }[],
): Promise<void> {
  for (const row of rows) {
    await pool.query(
      `INSERT INTO cliente.installment_plans
         (id, user_id, description, total_amount_cents, total_installments)
       VALUES ($1,$2,$3,$4,$5)`,
      [row.id, row.userId, row.description ?? 'Plano', row.totalCents, row.count],
    );
  }
}

/** Limpeza por dono: linhas → fatura/plano → cartão/conta (respeita FKs). */
export async function deleteCardsData(pool: Pool, userIds: readonly string[]): Promise<void> {
  await pool.query('DELETE FROM cliente.transactions WHERE user_id = ANY($1::uuid[])', [userIds]);
  await pool.query('DELETE FROM cliente.invoices WHERE user_id = ANY($1::uuid[])', [userIds]);
  await pool.query('DELETE FROM cliente.installment_plans WHERE user_id = ANY($1::uuid[])', [userIds]);
  await pool.query('DELETE FROM cliente.credit_cards WHERE user_id = ANY($1::uuid[])', [userIds]);
  await pool.query('DELETE FROM cliente.accounts WHERE user_id = ANY($1::uuid[])', [userIds]);
}

export async function seedAccount(
  pool: Pool,
  id: string,
  userId: string,
  cents: number,
): Promise<void> {
  await pool.query(
    `INSERT INTO cliente.accounts
       (id, user_id, name, type, initial_balance_cents, current_balance_cents)
     VALUES ($1,$2,$3,'checking',$4,$5)`,
    [id, userId, 'Conta', cents, cents],
  );
}

export async function snapshotInvoice(
  pool: Pool,
  invoiceId: string,
): Promise<{ status: string; totalCents: number; paidCents: number; paidAt: string | null }> {
  const result = await pool.query<{
    status: string;
    total: string;
    paid: string;
    paid_at: string | null;
  }>(
    `SELECT status, total_cents::text AS total, paid_cents::text AS paid, paid_at
       FROM cliente.invoices WHERE id = $1`,
    [invoiceId],
  );
  const row = result.rows[0];
  if (!row) throw new Error('fatura ausente');
  return {
    status: row.status,
    totalCents: Number(row.total),
    paidCents: Number(row.paid),
    paidAt: row.paid_at,
  };
}

export async function transfersFor(pool: Pool, invoiceId: string): Promise<
  Array<{ id: string; amountCents: number; isTransfer: boolean; hasCategory: boolean }>
> {
  const result = await pool.query<{
    id: string;
    amount: string;
    is_transfer: boolean;
    has_category: boolean;
  }>(
    `SELECT id, amount_cents::text AS amount, is_transfer, category_id IS NOT NULL AS has_category
       FROM cliente.transactions WHERE invoice_id = $1 AND is_transfer`,
    [invoiceId],
  );
  return result.rows.map((row) => ({
    id: row.id,
    amountCents: Number(row.amount),
    isTransfer: row.is_transfer,
    hasCategory: row.has_category,
  }));
}

const FAULT_SUFFIX = `_${process.pid}`;
const FAULT_FUNCTION = `cliente.__test_cards_recalc_fault${FAULT_SUFFIX}`;
const FAULT_TRIGGER = `__test_cards_recalc_fault${FAULT_SUFFIX}`;

/** Falha injetada no recalc: aborta o UPDATE da fatura sentinela. */
export async function installRecalcFault(pool: Pool, sentinelInvoiceId: string): Promise<void> {
  await pool.query(`
    CREATE OR REPLACE FUNCTION ${FAULT_FUNCTION}() RETURNS trigger
    LANGUAGE plpgsql AS $fn$
    BEGIN
      IF NEW.total_cents IS DISTINCT FROM OLD.total_cents
         AND OLD.id = '${sentinelInvoiceId.replace(/'/g, "''")}'::uuid THEN
        RAISE EXCEPTION 'injected recalc fault' USING ERRCODE = 'P0001';
      END IF;
      RETURN NEW;
    END
    $fn$;
    DROP TRIGGER IF EXISTS ${FAULT_TRIGGER} ON cliente.invoices;
    CREATE TRIGGER ${FAULT_TRIGGER}
      BEFORE UPDATE ON cliente.invoices
      FOR EACH ROW EXECUTE FUNCTION ${FAULT_FUNCTION}();
  `);
}

export async function removeRecalcFault(pool: Pool): Promise<void> {
  await pool.query(`
    DROP TRIGGER IF EXISTS ${FAULT_TRIGGER} ON cliente.invoices;
    DROP FUNCTION IF EXISTS ${FAULT_FUNCTION}();
  `);
}

const INSERT_FAULT_FUNCTION = `cliente.__test_cards_insert_fault${FAULT_SUFFIX}`;
const INSERT_FAULT_TRIGGER = `__test_cards_insert_fault${FAULT_SUFFIX}`;

/** Falha injetada entre o débito e o commit: aborta a escrita da transferência. */
export async function installTransferFault(pool: Pool, sentinelInvoiceId: string): Promise<void> {
  await pool.query(`
    CREATE OR REPLACE FUNCTION ${INSERT_FAULT_FUNCTION}() RETURNS trigger
    LANGUAGE plpgsql AS $fn$
    BEGIN
      IF NEW.invoice_id = '${sentinelInvoiceId.replace(/'/g, "''")}'::uuid
         AND NEW.is_transfer THEN
        RAISE EXCEPTION 'injected transfer fault' USING ERRCODE = 'P0001';
      END IF;
      RETURN NEW;
    END
    $fn$;
    DROP TRIGGER IF EXISTS ${INSERT_FAULT_TRIGGER} ON cliente.transactions;
    CREATE TRIGGER ${INSERT_FAULT_TRIGGER}
      BEFORE INSERT ON cliente.transactions
      FOR EACH ROW EXECUTE FUNCTION ${INSERT_FAULT_FUNCTION}();
  `);
}

export async function removeTransferFault(pool: Pool): Promise<void> {
  await pool.query(`
    DROP TRIGGER IF EXISTS ${INSERT_FAULT_TRIGGER} ON cliente.transactions;
    DROP FUNCTION IF EXISTS ${INSERT_FAULT_FUNCTION}();
  `);
}

const PLAN_FAULT_FUNCTION = `cliente.__test_cards_plan_fault${FAULT_SUFFIX}`;
const PLAN_FAULT_TRIGGER = `__test_cards_plan_fault${FAULT_SUFFIX}`;

/** Falha na 3ª parcela: força a compensação na ordem linhas → plano. */
export async function installInstallmentFault(pool: Pool): Promise<void> {
  await pool.query(`
    CREATE OR REPLACE FUNCTION ${PLAN_FAULT_FUNCTION}() RETURNS trigger
    LANGUAGE plpgsql AS $fn$
    BEGIN
      IF NEW.installment_number = 3 THEN
        RAISE EXCEPTION 'injected installment fault' USING ERRCODE = 'P0001';
      END IF;
      RETURN NEW;
    END
    $fn$;
    DROP TRIGGER IF EXISTS ${PLAN_FAULT_TRIGGER} ON cliente.transactions;
    CREATE TRIGGER ${PLAN_FAULT_TRIGGER}
      BEFORE INSERT ON cliente.transactions
      FOR EACH ROW EXECUTE FUNCTION ${PLAN_FAULT_FUNCTION}();
  `);
}

export async function removeInstallmentFault(pool: Pool): Promise<void> {
  await pool.query(`
    DROP TRIGGER IF EXISTS ${PLAN_FAULT_TRIGGER} ON cliente.transactions;
    DROP FUNCTION IF EXISTS ${PLAN_FAULT_FUNCTION}();
  `);
}
