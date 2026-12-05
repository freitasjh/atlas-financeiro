import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import type { Pool } from 'pg';
import { AppModule } from '../../src/app.module';
import { SESSION_STORE, createInMemorySessionStore } from '../../src/auth/session-store';
import { CLIENTE_DB } from '../../src/database/database.tokens';
import { namedDbFor } from './c2-role';
import { createTestApp, type TestEnv } from './setup';

export type AccountType =
  | 'checking'
  | 'savings'
  | 'cash'
  | 'investment'
  | 'wallet'
  | 'physical_cash';
export type AccountConnectionStatus = 'connected' | 'syncing' | 'error' | 'manual';

export interface AccountSeedRow {
  readonly id?: string;
  readonly userId: string;
  readonly name?: string;
  readonly type?: AccountType;
  readonly initialBalanceCents?: number;
  readonly currentBalanceCents?: number;
  readonly color?: string | null;
  readonly institution?: string | null;
  readonly agency?: string | null;
  readonly accountNumber?: string | null;
  readonly accountDigit?: string | null;
  readonly isDefault?: boolean;
  readonly connectionStatus?: AccountConnectionStatus;
}

export interface AccountSnapshot {
  readonly name: string;
  readonly type: string;
  readonly initialCents: number;
  readonly currentCents: number;
  readonly color: string | null;
  readonly isDefault: boolean;
  readonly connectionStatus: string;
}

/** App Nest real da borda `accounts`, com a conexão de teste injetada. */
export async function startAccountsApp(
  env: TestEnv,
  pool: Pool,
): Promise<INestApplication> {
  return createTestApp(AppModule, CLIENTE_DB, namedDbFor(pool), [
    { token: SESSION_STORE, value: createInMemorySessionStore() },
  ]);
}

export function accountRow(
  overrides: Partial<AccountSeedRow> & Pick<AccountSeedRow, 'userId'>,
): AccountSeedRow {
  return { id: randomUUID(), ...overrides };
}

/** Semeia pela conexão de teste/owner — nunca pela API. */
export async function seedAccounts(
  pool: Pool,
  rows: readonly AccountSeedRow[],
): Promise<void> {
  for (const row of rows) {
    await pool.query(
      `INSERT INTO cliente.accounts
         (id, user_id, name, type, initial_balance_cents, current_balance_cents,
          color, institution, agency, account_number, account_digit, is_default,
          connection_status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [
        row.id ?? randomUUID(),
        row.userId,
        row.name ?? 'conta',
        row.type ?? 'checking',
        row.initialBalanceCents ?? 0,
        row.currentBalanceCents ?? row.initialBalanceCents ?? 0,
        row.color ?? null,
        row.institution ?? null,
        row.agency ?? null,
        row.accountNumber ?? null,
        row.accountDigit ?? null,
        row.isDefault ?? false,
        row.connectionStatus ?? 'manual',
      ],
    );
  }
}

/** Limpeza por dono na ordem lógica (sem FK entre as tabelas). */
export async function deleteAccounts(
  pool: Pool,
  userIds: readonly string[],
): Promise<void> {
  await pool.query('DELETE FROM cliente.transactions WHERE user_id = ANY($1::uuid[])', [userIds]);
  await pool.query('DELETE FROM cliente.accounts WHERE user_id = ANY($1::uuid[])', [userIds]);
}

export async function snapshotAccount(
  pool: Pool,
  accountId: string,
): Promise<AccountSnapshot> {
  const result = await pool.query<{
    name: string;
    type: string;
    initial_cents: string;
    current_cents: string;
    color: string | null;
    is_default: boolean;
    connection_status: string;
  }>(
    `SELECT name, type, initial_balance_cents::text AS initial_cents,
            current_balance_cents::text AS current_cents, color, is_default,
            connection_status
       FROM cliente.accounts WHERE id = $1`,
    [accountId],
  );
  const row = result.rows[0];
  if (!row) throw new Error(`conta ${accountId} ausente`);
  return {
    name: row.name,
    type: row.type,
    initialCents: Number(row.initial_cents),
    currentCents: Number(row.current_cents),
    color: row.color,
    isDefault: row.is_default,
    connectionStatus: row.connection_status,
  };
}

export async function accountExists(pool: Pool, accountId: string): Promise<boolean> {
  const result = await pool.query('SELECT 1 FROM cliente.accounts WHERE id = $1', [accountId]);
  return (result.rowCount ?? 0) > 0;
}

export async function defaultsOf(pool: Pool, userId: string): Promise<string[]> {
  const result = await pool.query<{ id: string }>(
    'SELECT id FROM cliente.accounts WHERE user_id = $1 AND is_default ORDER BY id',
    [userId],
  );
  return result.rows.map((row) => row.id);
}

// Sufixo por processo: duas execuções no mesmo banco não disputam o trigger.
const FAULT_SUFFIX = `_${process.pid}`;
const FAULT_FUNCTION = `cliente.__test_accounts_guard_fault${FAULT_SUFFIX}`;
const FAULT_TRIGGER = `__test_accounts_guard_fault${FAULT_SUFFIX}`;

/**
 * Falha INJETADA (RF-07): aborta UPDATE/DELETE de contas marcadas pelo nome
 * sentinela. Para `create`, o INSERT passa e a promoção (`UPDATE`) falha depois
 * dele, provando o rollback da linha. Nenhum código de produção é tocado.
 */
export async function installAccountsWriteFault(
  pool: Pool,
  sentinelName: string,
  sqlState: 'P0001' | '40P01' | '23505' = 'P0001',
): Promise<void> {
  const sentinel = sentinelName.replace(/'/g, "''");
  await pool.query(`
    CREATE OR REPLACE FUNCTION ${FAULT_FUNCTION}() RETURNS trigger
    LANGUAGE plpgsql AS $fn$
    BEGIN
      IF TG_OP = 'UPDATE' AND (OLD.name = '${sentinel}' OR NEW.name = '${sentinel}') THEN
        RAISE EXCEPTION 'injected accounts fault' USING ERRCODE = '${sqlState}';
      END IF;
      IF TG_OP = 'DELETE' AND OLD.name = '${sentinel}' THEN
        RAISE EXCEPTION 'injected accounts fault' USING ERRCODE = '${sqlState}';
      END IF;
      RETURN COALESCE(NEW, OLD);
    END
    $fn$;
    DROP TRIGGER IF EXISTS ${FAULT_TRIGGER} ON cliente.accounts;
    CREATE TRIGGER ${FAULT_TRIGGER}
      BEFORE UPDATE OR DELETE ON cliente.accounts
      FOR EACH ROW EXECUTE FUNCTION ${FAULT_FUNCTION}();
  `);
}

export async function removeAccountsWriteFault(pool: Pool): Promise<void> {
  await pool.query(`
    DROP TRIGGER IF EXISTS ${FAULT_TRIGGER} ON cliente.accounts;
    DROP FUNCTION IF EXISTS ${FAULT_FUNCTION}();
  `);
}
