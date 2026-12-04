import { randomBytes } from 'node:crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';
import { CLIENTE_DB, type NamedDatabase } from '../../src/database/database.tokens';
import { withClienteMigrationLock } from './migrate';

/**
 * Perfil C2 de TESTE (E1): role de LOGIN dedicada, NOSUPERUSER/NOBYPASSRLS,
 * membro INHERIT de `cliente_app_role`, sem `SET ROLE` por request. Nome e
 * senha são efêmeros e nunca versionados; NÃO é o nome de produção (decisão
 * de ops; DECISAO-Q4 §3). Prova local E1, não produção (E2 aberto).
 */
export interface C2TestRole {
  readonly roleName: string;
  readonly connectionString: string;
}

const C2_ROLE_LOCK_KEY = 881234568;

function quoteIdentifier(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

/** Cria/reusa a role de login de teste e devolve o DSN com a credencial efêmera. */
export async function createC2TestRole(adminPool: Pool, dsn: string): Promise<C2TestRole> {
  const roleName = `cliente_c2_${randomBytes(6).toString('hex')}`;
  const password = randomBytes(24).toString('hex');
  await withClienteMigrationLock(adminPool, async (client) => {
    await client.query('SELECT pg_advisory_lock($1)', [C2_ROLE_LOCK_KEY]);
    try {
      await client.query(
        `CREATE ROLE ${quoteIdentifier(roleName)} LOGIN NOSUPERUSER NOBYPASSRLS INHERIT PASSWORD '${password}'`,
      );
      await client.query(`GRANT cliente_app_role TO ${quoteIdentifier(roleName)}`);
    } finally {
      await client.query('SELECT pg_advisory_unlock($1)', [C2_ROLE_LOCK_KEY]);
    }
  });

  const url = new URL(dsn);
  url.username = roleName;
  url.password = password;
  return { roleName, connectionString: url.toString() };
}

/** Cleanup best-effort: revoga a membership e remove a role efêmera. */
export async function dropC2TestRole(adminPool: Pool, roleName: string): Promise<void> {
  await withClienteMigrationLock(adminPool, async (client) => {
    await client.query('SELECT pg_advisory_lock($1)', [C2_ROLE_LOCK_KEY]);
    try {
      await client.query(
        `REVOKE cliente_app_role FROM ${quoteIdentifier(roleName)}`,
      );
      await client.query(`DROP ROLE IF EXISTS ${quoteIdentifier(roleName)}`);
    } finally {
      await client.query('SELECT pg_advisory_unlock($1)', [C2_ROLE_LOCK_KEY]);
    }
  });
}

/** Adaptador `NamedDatabase` para injetar um Pool (admin ou C2) no AppModule. */
export function namedDbFor(pool: Pool): NamedDatabase {
  return {
    token: CLIENTE_DB,
    schema: 'cliente',
    role: 'cliente_app_role',
    url: '',
    pool,
    db: drizzle(pool),
    probe: async () => true,
  } as unknown as NamedDatabase;
}
