import type { Pool } from 'pg';
import {
  accountRow,
  balanceOf,
  countOwnTransactions,
  deleteWriteFixtures,
  seedWriteFixtures,
  startWriteApp,
} from './transactions-write-fixture';

export { accountRow, balanceOf, countOwnTransactions, deleteWriteFixtures, seedWriteFixtures, startWriteApp };

/** Linhas de uma transferência lidas pelo grupo; ordem origem, destino. */
export interface TransferLeg {
  readonly id: string;
  readonly accountId: string;
  readonly type: string;
  readonly amountCents: number;
  readonly description: string;
  readonly date: string;
  readonly isTransfer: boolean;
  readonly reconciled: boolean;
  readonly categoryId: string | null;
  readonly installmentPlanId: string | null;
  readonly splitGroupId: string;
}

export async function readTransferLegs(pool: Pool, splitGroupId: string): Promise<TransferLeg[]> {
  const result = await pool.query<{
    id: string;
    account_id: string;
    type: string;
    amount_cents: string;
    description: string;
    date: string;
    is_transfer: boolean;
    reconciled: boolean;
    category_id: string | null;
    installment_plan_id: string | null;
    split_group_id: string;
  }>(
    `SELECT id, account_id, type, amount_cents::text, description,
            date::text AS date, is_transfer, reconciled,
            category_id, installment_plan_id, split_group_id
       FROM cliente.transactions WHERE split_group_id = $1 ORDER BY account_id`,
    [splitGroupId],
  );
  return result.rows.map((row) => ({
    id: row.id,
    accountId: row.account_id,
    type: row.type,
    amountCents: Number(row.amount_cents),
    description: row.description,
    date: row.date,
    isTransfer: row.is_transfer,
    reconciled: row.reconciled,
    categoryId: row.category_id,
    installmentPlanId: row.installment_plan_id,
    splitGroupId: row.split_group_id,
  }));
}

export async function countGroupLegs(pool: Pool, splitGroupId: string): Promise<number> {
  const result = await pool.query<{ n: number }>(
    'SELECT count(*)::int AS n FROM cliente.transactions WHERE split_group_id = $1',
    [splitGroupId],
  );
  return result.rows[0]?.n ?? 0;
}
