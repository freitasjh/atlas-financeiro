import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';

export interface TransactionSeedRow {
  readonly id: string;
  readonly userId: string;
  readonly accountId: string;
  readonly categoryId?: string | null;
  readonly installmentPlanId?: string | null;
  readonly amountCents?: number;
  readonly type?: 'income' | 'expense';
  readonly description?: string;
  readonly date: string;
  readonly isTransfer?: boolean;
  readonly reconciled?: boolean;
  readonly createdAt?: string;
}

/** `008` acrescenta FK de plano: fixture com id arbitrário precisa do plano. */
async function ensurePlanStub(pool: Pool, userId: string, planId: string): Promise<void> {
  const table = await pool.query<{ reg: string | null }>(
    "SELECT to_regclass('cliente.installment_plans') AS reg",
  );
  if (!table.rows[0]?.reg) return;
  await pool.query(
    `INSERT INTO cliente.installment_plans
       (id, user_id, description, total_amount_cents, total_installments)
     VALUES ($1, $2, 'fixture', 0, 2) ON CONFLICT (id) DO NOTHING`,
    [planId, userId],
  );
}

/** Semeia pela conexão de teste/owner — nunca pela API (RF-05). */
export async function seedTransactions(
  pool: Pool,
  rows: readonly TransactionSeedRow[],
): Promise<void> {
  for (const row of rows) {
    if (row.installmentPlanId) await ensurePlanStub(pool, row.userId, row.installmentPlanId);
    await pool.query(
      `INSERT INTO cliente.transactions
        (id, user_id, account_id, category_id, installment_plan_id, amount_cents,
         type, description, date, is_transfer, reconciled, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [
        row.id,
        row.userId,
        row.accountId,
        row.categoryId ?? null,
        row.installmentPlanId ?? null,
        row.amountCents ?? 0,
        row.type ?? 'expense',
        row.description ?? '',
        row.date,
        row.isTransfer ?? false,
        row.reconciled ?? false,
        row.createdAt ?? `${row.date}T12:00:00Z`,
      ],
    );
  }
}

export async function deleteTransactionsByUsers(
  pool: Pool,
  userIds: readonly string[],
): Promise<void> {
  await pool.query(
    'DELETE FROM cliente.transactions WHERE user_id = ANY($1::uuid[])',
    [userIds],
  );
}

/** Linha completa com UUIDs efêmeros; sobrescreva só o que o caso mede. */
export function transactionRow(
  overrides: Omit<TransactionSeedRow, 'id' | 'accountId'> &
    Partial<Pick<TransactionSeedRow, 'id' | 'accountId'>>,
): TransactionSeedRow {
  return {
    id: randomUUID(),
    accountId: randomUUID(),
    ...overrides,
  };
}
