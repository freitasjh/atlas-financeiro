import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool, type PoolClient } from 'pg';
import { CategoriesService } from '../src/categories/categories.service';
import { loadB2Env } from './support/b2-gate';
import { applyClienteMigration } from './support/migrate';
import { createC2TestRole, dropC2TestRole, type C2TestRole } from './support/c2-role';

/**
 * NFR-02 / RF-12 — E2 — role C2; não é afirmação de isolamento em produção; flip não executado. C2 = role de login
 * NOSUPERUSER/NOBYPASSRLS, membro INHERIT de `cliente_app_role`, sem `SET ROLE`;
 * `set_config('app.cliente_sub', ..., true)` por transação; GUC ausente =
 * default-deny.
 */
const USER_A = randomUUID();
const USER_B = randomUUID();
const A_ONE = randomUUID();
const A_FREE = randomUUID();
const B_ONE = randomUUID();
const USERS = [USER_A, USER_B];

describe('NFR-02 — categories sob C2 (E2 — role C2; não é afirmação de isolamento em produção; flip não executado)', () => {
  let admin: Pool;
  let c2Pool: Pool;
  let c2: C2TestRole;
  let service: CategoriesService;

  async function seed(): Promise<void> {
    await admin.query(
      'DELETE FROM cliente.transactions WHERE user_id = ANY($1::uuid[])',
      [USERS],
    );
    await admin.query(
      'DELETE FROM cliente.categories WHERE user_id = ANY($1::uuid[])',
      [USERS],
    );
    await admin.query(
      `INSERT INTO cliente.categories (id, user_id, name, type) VALUES
        ($1, $2, 'A one', 'expense'),
        ($3, $2, 'A free', 'expense'),
        ($4, $5, 'B one', 'expense')`,
      [A_ONE, USER_A, A_FREE, B_ONE, USER_B],
    );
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
    service = new CategoriesService(drizzle(c2Pool) as unknown as NodePgDatabase);
  });

  beforeEach(seed);

  afterAll(async () => {
    await c2Pool?.end();
    if (admin) {
      await admin.query(
        'DELETE FROM cliente.transactions WHERE user_id = ANY($1::uuid[])',
        [USERS],
      );
      await admin.query(
        'DELETE FROM cliente.categories WHERE user_id = ANY($1::uuid[])',
        [USERS],
      );
      if (c2) await dropC2TestRole(admin, c2.roleName).catch(() => undefined);
      await admin.end();
    }
  });

  it('whenC2Connects_thenLoginIsNobjBypassMemberWithoutSetRole', async () => {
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
    expect(code, 'SET ROLE superuser deve falhar').toBe('42501');
  });

  it('whenServiceListsUnderC2_thenSetsGucAndSeesOnlyOwnRows', async () => {
    const list = await service.list(USER_A);

    expect(list.map((item) => item.id).sort()).toEqual([A_FREE, A_ONE].sort());
  });

  it('whenServiceCreatesAndDeletesFreeCategoryUnderC2_thenNoPermissionError', async () => {
    const created = await service.create(USER_A, {
      name: 'Nova C2',
      type: 'expense',
      color: '123456',
    });
    expect(created).toMatchObject({ name: 'Nova C2', color: '123456', usageCount: 0 });

    await service.delete(USER_A, created.id);
    const stored = await admin.query('SELECT 1 FROM cliente.categories WHERE id = $1', [
      created.id,
    ]);
    expect(stored.rowCount).toBe(0);
  });

  it('whenGucIsAbsent_thenSelectIsEmptyAndInsertIsDenied', async () => {
    const visible = await asC2(async (client) => {
      const result = await client.query<{ n: number }>(
        'SELECT count(*)::int AS n FROM cliente.categories',
      );
      return result.rows[0].n;
    });
    expect(visible).toBe(0);

    let code = '';
    try {
      await asC2(async (client) =>
        client.query(
          `INSERT INTO cliente.categories (user_id, name, type)
           VALUES ($1, 'Sem GUC', 'expense')`,
          [USER_A],
        ),
      );
    } catch (error) {
      code = (error as { code?: string }).code ?? '';
    }
    expect(code, 'insert sem GUC deve ser negado pela policy').toBe('42501');
  });

  it('whenGucPointsToB_thenAIsInvisibleAndImmutable', async () => {
    const result = await asC2(async (client) => {
      const visible = await client.query<{ n: number }>(
        'SELECT count(*)::int AS n FROM cliente.categories',
      );
      const updated = await client.query(
        'UPDATE cliente.categories SET name = name WHERE id = $1 RETURNING id',
        [A_ONE],
      );
      const removed = await client.query(
        'DELETE FROM cliente.categories WHERE id = $1 RETURNING id',
        [A_ONE],
      );
      return { visible: visible.rows[0].n, updated: updated.rowCount, removed: removed.rowCount };
    }, USER_B);
    expect(result).toEqual({ visible: 1, updated: 0, removed: 0 });
  });

  it('whenGucPointsToA_thenInsertForBIsDeniedByWithCheck', async () => {
    let code = '';
    try {
      await asC2(
        async (client) =>
          client.query(
            `INSERT INTO cliente.categories (user_id, name, type)
             VALUES ($1, 'Invasora', 'expense')`,
            [USER_B],
          ),
        USER_A,
      );
    } catch (error) {
      code = (error as { code?: string }).code ?? '';
    }
    // GUC=A e user_id=B: USING não se aplica ao INSERT; quem barra é WITH CHECK.
    // Sem a GUC a mesma asserção passaria por default-deny e não provaria nada.
    expect(code, 'WITH CHECK deve negar user_id != app.cliente_sub').toBe('42501');
  });
});
