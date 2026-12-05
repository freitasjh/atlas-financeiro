import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool, type PoolClient } from 'pg';
import { AccountsService } from '../src/accounts/accounts.service';
import { loadB2Env } from './support/b2-gate';
import { applyClienteMigration } from './support/migrate';
import { createC2TestRole, dropC2TestRole, type C2TestRole } from './support/c2-role';

/**
 * NFR-02 — E2 — role C2; prova local E1, não produção; E2 aberto. Não é
 * afirmação de isolamento em produção; flip não executado de que `accounts`
 * funciona sob o perfil C2: login NOSUPERUSER/NOBYPASSRLS, membro INHERIT de
 * `cliente_app_role`, sem `SET ROLE`. A `003` + policy `accounts_own` + o
 * `set_config` do serviço fecham o `42501` medido na DECISAO-Q4 §2.1.
 */
const USER_A = randomUUID();
const USER_B = randomUUID();
const A_DEFAULT = randomUUID();
const A_SECOND = randomUUID();
const B_DEFAULT = randomUUID();
const USERS = [USER_A, USER_B];

describe('NFR-02 — accounts sob C2 (E2 — role C2; não é afirmação de isolamento em produção; flip não executado)', () => {
  let admin: Pool;
  let c2Pool: Pool;
  let c2: C2TestRole;
  let service: AccountsService;

  async function seed(): Promise<void> {
    await admin.query('DELETE FROM cliente.accounts WHERE user_id = ANY($1::uuid[])', [USERS]);
    await admin.query(
      `INSERT INTO cliente.accounts (id, user_id, is_default) VALUES
        ($1, $2, true), ($3, $2, false), ($4, $5, true)`,
      [A_DEFAULT, USER_A, A_SECOND, B_DEFAULT, USER_B],
    );
  }

  async function defaultsOf(userId: string): Promise<string[]> {
    const result = await admin.query<{ id: string }>(
      'SELECT id FROM cliente.accounts WHERE user_id = $1 AND is_default ORDER BY id',
      [userId],
    );
    return result.rows.map((row) => row.id);
  }

  async function storedAccount(id: string): Promise<{
    userId: string;
    name: string;
    initialCents: number;
    currentCents: number;
    isDefault: boolean;
  } | null> {
    const result = await admin.query<{
      user_id: string;
      name: string;
      initial_cents: string;
      current_cents: string;
      is_default: boolean;
    }>(
      `SELECT user_id, name, initial_balance_cents::text AS initial_cents,
              current_balance_cents::text AS current_cents, is_default
         FROM cliente.accounts WHERE id = $1`,
      [id],
    );
    const row = result.rows[0];
    return row
      ? {
          userId: row.user_id,
          name: row.name,
          initialCents: Number(row.initial_cents),
          currentCents: Number(row.current_cents),
          isDefault: row.is_default,
        }
      : null;
  }

  async function asC2<T>(
    work: (client: PoolClient) => Promise<T>,
    sub?: string,
  ): Promise<T> {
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

  beforeAll(async () => {
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    admin = new Pool({ connectionString: b2.CLIENTE_DATABASE_URL });
    await applyClienteMigration(admin);
    c2 = await createC2TestRole(admin, b2.CLIENTE_DATABASE_URL as string);
    c2Pool = new Pool({ connectionString: c2.connectionString });
    service = new AccountsService(drizzle(c2Pool) as unknown as NodePgDatabase);
  });

  beforeEach(seed);

  afterAll(async () => {
    await c2Pool?.end();
    if (admin) {
      await admin.query('DELETE FROM cliente.accounts WHERE user_id = ANY($1::uuid[])', [USERS]);
      if (c2) await dropC2TestRole(admin, c2.roleName).catch(() => undefined);
      await admin.end();
    }
  });

  it('whenC2Connects_thenLoginIsNobjBypassAndMember', async () => {
    const attrs = await c2Pool.query<{
      current_user: string;
      rolsuper: boolean;
      rolbypassrls: boolean;
      member: boolean;
      usage: boolean;
      admin_member: boolean;
    }>(
      `SELECT current_user,
              (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS rolsuper,
              (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) AS rolbypassrls,
              pg_has_role(current_user, 'cliente_app_role', 'MEMBER') AS member,
              pg_has_role(current_user, 'cliente_app_role', 'USAGE') AS usage,
              pg_has_role(current_user, 'cliente', 'MEMBER') AS admin_member`,
    );
    expect(attrs.rows[0]).toMatchObject({
      current_user: c2.roleName,
      rolsuper: false,
      rolbypassrls: false,
      member: true,
      usage: true,
      admin_member: false,
    });

    let code = '';
    try {
      await asC2(async (client) => client.query('SET LOCAL ROLE cliente'));
    } catch (error) {
      code = (error as { code?: string }).code ?? '';
    }
    expect(code, 'SET ROLE para a role superuser deve falhar').toBe('42501');
  });

  it('whenC2PromotesOwnedAccount_thenNo42501AndOnlyOwnerChanges', async () => {
    await service.setDefaultAccount(USER_A, A_SECOND);

    expect(await defaultsOf(USER_A)).toEqual([A_SECOND]);
    expect(await defaultsOf(USER_B)).toEqual([B_DEFAULT]);
  });

  it('whenC2PromotesForeignAccount_then404AndNothingChanges', async () => {
    await expect(service.setDefaultAccount(USER_A, B_DEFAULT)).rejects.toMatchObject({
      status: 404,
    });

    expect(await defaultsOf(USER_A)).toEqual([A_DEFAULT]);
    expect(await defaultsOf(USER_B)).toEqual([B_DEFAULT]);
  });

  it('whenC2Lists_thenOnlyOwnRowsWithout42501', async () => {
    const items = await service.list(USER_A);

    expect(items.map((item) => item.id).sort()).toEqual([A_DEFAULT, A_SECOND].sort());
    expect(items.every((item) => item.name === '')).toBe(true);
    expect(items.every((item) => item.connectionStatus === 'manual')).toBe(true);
  });

  it('whenC2CreatesOwnedAccount_thenRowAndSeedCurrentEqualsInitial', async () => {
    const item = await service.create(USER_A, {
      name: 'conta c2',
      type: 'checking',
      initialBalanceCents: 12345,
    });

    expect(item.initialBalanceCents).toBe(12345);
    expect(item.currentBalanceCents).toBe(12345);
    await expect(storedAccount(item.id)).resolves.toMatchObject({
      userId: USER_A,
      name: 'conta c2',
      initialCents: 12345,
      currentCents: 12345,
      isDefault: false,
    });
  });

  it('whenC2UpdatesForeignAccount_then404AndNoMutation', async () => {
    await expect(service.update(USER_A, B_DEFAULT, { name: 'invasao' })).rejects.toMatchObject({
      status: 404,
    });

    await expect(storedAccount(B_DEFAULT)).resolves.toMatchObject({
      userId: USER_B,
      name: '',
      isDefault: true,
    });
  });

  it('whenC2RemovesOwnedAccountWithoutHistory_thenRowGoneWithout42501', async () => {
    await service.remove(USER_A, A_SECOND);

    await expect(storedAccount(A_SECOND)).resolves.toBeNull();
    expect(await defaultsOf(USER_A)).toEqual([A_DEFAULT]);
  });

  it('whenGucIsAbsent_thenDefaultDenyReturnsZeroRows', async () => {
    const count = await asC2(async (client) => {
      const result = await client.query<{ n: number }>(
        'SELECT count(*)::int AS n FROM cliente.accounts',
      );
      return result.rows[0].n;
    });
    expect(count).toBe(0);
  });

  it('whenGucIsAbsent_thenInsertIsDenied', async () => {
    let code = '';
    try {
      await asC2(async (client) =>
        client.query(
          `INSERT INTO cliente.accounts (id, user_id, is_default)
           VALUES ($1, $2, false)`,
          [randomUUID(), USER_A],
        ),
      );
    } catch (error) {
      code = (error as { code?: string }).code ?? '';
    }
    expect(code, 'insert sem GUC deve ser negado pela policy').toBe('42501');
  });

  it('whenGucPointsToA_thenInsertOrReassignToBIsDeniedByWithCheck', async () => {
    // INSERT: USING não se aplica; WITH CHECK barra user_id=B com GUC=A.
    await expect(
      asC2(
        async (client) =>
          client.query(
            `INSERT INTO cliente.accounts (id, user_id, is_default)
             VALUES ($1, $2, false)`,
            [randomUUID(), USER_B],
          ),
        USER_A,
      ),
      'WITH CHECK deve negar insert de outro dono',
    ).rejects.toMatchObject({ code: '42501' });

    // UPDATE de uma linha própria (USING passa) reatribuindo para B também cai
    // no WITH CHECK — sem GUC, o USING vazio esconderia a linha e o teste não
    // provaria o ramo de escrita.
    await expect(
      asC2(
        async (client) =>
          client.query('UPDATE cliente.accounts SET user_id = $1 WHERE id = $2', [
            USER_B,
            A_DEFAULT,
          ]),
        USER_A,
      ),
      'WITH CHECK deve negar reatribuição para outro dono',
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('whenGucPointsToOtherOwner_thenNoRowsAreVisibleOrMutable', async () => {
    const result = await asC2(async (client) => {
      const visible = await client.query<{ n: number }>(
        'SELECT count(*)::int AS n FROM cliente.accounts',
      );
      const updated = await client.query(
        'UPDATE cliente.accounts SET is_default = true WHERE id = $1 RETURNING id',
        [A_DEFAULT],
      );
      return { visible: visible.rows[0].n, updated: updated.rowCount };
    }, USER_B);
    expect(result).toEqual({ visible: 1, updated: 0 });
  });
});
