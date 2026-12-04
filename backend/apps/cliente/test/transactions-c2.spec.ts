import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool, type PoolClient } from 'pg';
import { loadB2Env } from './support/b2-gate';
import { applyClienteMigration } from './support/migrate';
import { createC2TestRole, dropC2TestRole, type C2TestRole } from './support/c2-role';
import {
  deleteTransactionsByUsers,
  seedTransactions,
  transactionRow,
} from './support/transactions-fixture';

/**
 * Prova LOCAL E1, não produção (E2 aberto). C2 = role de login
 * NOSUPERUSER/NOBYPASSRLS, membro INHERIT de `cliente_app_role`, sem `SET ROLE`;
 * o sujeito vai em `app.cliente_sub` por transação. GUC ausente = default-deny;
 * após a `005`, o dono PODE escrever e o INSERT cross-owner cai no `WITH CHECK`.
 */
const USER_A = randomUUID();
const USER_B = randomUUID();
const ACCOUNT = randomUUID();

describe('transactions sob C2 (prova local E1, não produção)', () => {
  let admin: Pool;
  let c2Pool: Pool;
  let c2: C2TestRole;

  beforeAll(async () => {
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    const dsn = b2.CLIENTE_DATABASE_URL as string;
    admin = new Pool({ connectionString: dsn });
    await applyClienteMigration(admin);
    await deleteTransactionsByUsers(admin, [USER_A, USER_B]);
    await seedTransactions(admin, [
      transactionRow({ userId: USER_A, accountId: ACCOUNT, date: '2026-01-01' }),
      transactionRow({ userId: USER_A, accountId: ACCOUNT, date: '2026-01-02' }),
      transactionRow({ userId: USER_B, accountId: randomUUID(), date: '2026-01-03' }),
    ]);
    c2 = await createC2TestRole(admin, dsn);
    c2Pool = new Pool({ connectionString: c2.connectionString });
  });

  afterAll(async () => {
    await c2Pool?.end();
    if (admin) {
      await deleteTransactionsByUsers(admin, [USER_A, USER_B]);
      if (c2) await dropC2TestRole(admin, c2.roleName).catch(() => undefined);
      await admin.end();
    }
  });

  async function asC2<T>(work: (client: PoolClient) => Promise<T>, sub?: string): Promise<T> {
    const client = await c2Pool.connect();
    try {
      await client.query('BEGIN');
      if (sub !== undefined) {
        await client.query("SELECT set_config('app.cliente_sub', $1, true)", [sub]);
      }
      const result = await work(client);
      await client.query('ROLLBACK');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  it('whenC2Connects_thenLoginIsNobjBypassMemberWithoutSetRole', async () => {
    const attrs = await c2Pool.query<{
      current_user: string;
      rolsuper: boolean;
      rolbypassrls: boolean;
      member: boolean;
    }>(
      `SELECT current_user,
              (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS rolsuper,
              (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) AS rolbypassrls,
              pg_has_role(current_user, 'cliente_app_role', 'MEMBER') AS member`,
    );
    expect(attrs.rows[0]).toMatchObject({
      current_user: c2.roleName,
      rolsuper: false,
      rolbypassrls: false,
      member: true,
    });
  });

  it('whenSubjectIsSet_thenPolicyReturnsOnlyOwnRows', async () => {
    const own = await asC2(
      (client) => client.query<{ user_id: string }>('SELECT user_id FROM cliente.transactions'),
      USER_A,
    );
    expect(own.rowCount).toBe(2);
    expect(new Set(own.rows.map((row) => row.user_id))).toEqual(new Set([USER_A]));

    const foreign = await asC2(
      (client) => client.query('SELECT 1 FROM cliente.transactions WHERE user_id = $1', [USER_B]),
      USER_A,
    );
    expect(foreign.rowCount).toBe(0);
  });

  it('whenGucIsAbsent_thenDefaultDenyReturnsZeroRowsWithoutError', async () => {
    const result = await asC2((client) =>
      client.query('SELECT 1 FROM cliente.transactions'),
    );
    expect(result.rowCount).toBe(0);
  });

  it('whenC2Writes_thenOwnerPassesAndCrossOwnerIsDeniedByWithCheck', async () => {
    const own = await asC2(
      (client) =>
        client.query(
          `INSERT INTO cliente.transactions (user_id, account_id, amount_cents, type, date)
           VALUES ($1, $2, 1, 'expense', '2026-01-01') RETURNING id`,
          [USER_A, ACCOUNT],
        ),
      USER_A,
    );
    expect(own.rowCount).toBe(1);

    await expect(
      asC2(
        (client) =>
          client.query(
            `INSERT INTO cliente.transactions (user_id, account_id, amount_cents, type, date)
             VALUES ($1, $2, 1, 'expense', '2026-01-01')`,
            [USER_B, ACCOUNT],
          ),
        USER_A,
      ),
      'WITH CHECK deve negar user_id != app.cliente_sub',
    ).rejects.toMatchObject({ code: '42501' });
  });
});
