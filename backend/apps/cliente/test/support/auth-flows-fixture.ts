import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Pool } from 'pg';
import { applyGuardedSql, stripOuterTransaction } from './migrate';

export const AUTH_FLOWS_MIGRATION_NAME = '011_cliente_auth_flows.sql';
export const INVITE_RPC = 'admin_resolve_invited_user';

const AUTH_FLOWS_SQL = path.resolve(process.cwd(), `migrations/${AUTH_FLOWS_MIGRATION_NAME}`);

/** Aplica a 011 pelo mesmo guard das migrations 001..010 (hash + advisory lock). */
export async function applyAuthFlowsMigration(pool: Pool): Promise<void> {
  const sql = stripOuterTransaction(readFileSync(AUTH_FLOWS_SQL, 'utf8'));
  await applyGuardedSql(pool, AUTH_FLOWS_MIGRATION_NAME, sql);
}

/**
 * Fixture de teste para a RPC legada de convite: o DB de dev/test não tem
 * `public.admin_resolve_invited_user` nem o papel `service_role` (medido em
 * 2026-12-06). Nenhuma migration Supabase é editada; se a RPC existir, a
 * fixture não a sobrescreve.
 */
const INVITE_FIXTURE_SQL = `
  DO $$
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
      CREATE ROLE service_role NOLOGIN;
    END IF;
  END
  $$;
  CREATE SCHEMA IF NOT EXISTS public;
  GRANT USAGE ON SCHEMA public TO service_role;
  CREATE TABLE IF NOT EXISTS public.__auth_test_invites (
    email text PRIMARY KEY,
    sub uuid NOT NULL
  );
  GRANT SELECT ON public.__auth_test_invites TO service_role;
  CREATE OR REPLACE FUNCTION public.admin_resolve_invited_user(p_email text)
  RETURNS uuid
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = ''
  AS $$
    SELECT i.sub FROM public.__auth_test_invites AS i
    WHERE pg_catalog.lower(i.email) = pg_catalog.lower(pg_catalog.btrim(p_email))
    LIMIT 1
  $$;
  REVOKE ALL ON FUNCTION public.admin_resolve_invited_user(text) FROM PUBLIC;
  GRANT EXECUTE ON FUNCTION public.admin_resolve_invited_user(text) TO service_role;
`;

export interface InviteFixtureReport {
  readonly rpcExisted: boolean;
  readonly fixtureCreated: boolean;
  readonly serviceRoleReady: boolean;
}

export async function installInviteRpcFixture(pool: Pool): Promise<InviteFixtureReport> {
  const found = await pool.query(
    "SELECT to_regprocedure('public.admin_resolve_invited_user(text)') AS rpc",
  );
  const rpcExisted = found.rows[0]?.rpc !== null && found.rows[0]?.rpc !== undefined;
  if (!rpcExisted) await pool.query(INVITE_FIXTURE_SQL);
  const role = await pool.query("SELECT 1 FROM pg_roles WHERE rolname = 'service_role'");
  return { rpcExisted, fixtureCreated: !rpcExisted, serviceRoleReady: role.rowCount === 1 };
}

export async function seedInvite(pool: Pool, email: string, sub: string): Promise<void> {
  await pool.query(
    `INSERT INTO public.__auth_test_invites (email, sub) VALUES ($1, $2)
     ON CONFLICT (email) DO UPDATE SET sub = EXCLUDED.sub`,
    [email, sub],
  );
}

/** Chamada server-side: mesma RPC, sob o papel `service_role`, sem `supabase.auth`. */
export async function resolveInvitedUserAsServiceRole(
  pool: Pool,
  email: string,
): Promise<string | null> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL ROLE service_role');
    const result = await client.query(
      'SELECT public.admin_resolve_invited_user($1) AS sub',
      [email],
    );
    await client.query('COMMIT');
    const value: unknown = result.rows[0]?.sub;
    return typeof value === 'string' ? value : null;
  } catch {
    try {
      await client.query('ROLLBACK');
    } catch {
      // falha de rollback não substitui o fail-closed abaixo
    }
    return null;
  } finally {
    client.release();
  }
}

export async function cleanupAuthFlows(pool: Pool, prefix: string): Promise<void> {
  const like = `${prefix}%`;
  // `sub` pode ser UUID (convite real) ou texto de fixture: limpeza cobre os dois.
  const subs = await pool.query(
    'SELECT sub FROM cliente.credenciais WHERE sub LIKE $1 OR email LIKE $1',
    [like],
  );
  const owners = subs.rows.map((row: { sub: string }) => row.sub);
  await pool.query('DELETE FROM public.__auth_test_invites WHERE sub::text LIKE $1', [like]);
  for (const sub of owners) {
    await pool.query(
      'DELETE FROM cliente.auth_recovery_tokens WHERE intent_id IN (SELECT intent_id FROM cliente.auth_password_intents WHERE sub = $1)',
      [sub],
    );
    await pool.query('DELETE FROM cliente.auth_password_intents WHERE sub = $1', [sub]);
    await pool.query('DELETE FROM cliente.revogacoes WHERE sub = $1', [sub]);
    await pool.query('DELETE FROM cliente.refresh_tokens WHERE sub = $1', [sub]);
  }
  await pool.query('DELETE FROM cliente.credenciais WHERE sub LIKE $1 OR email LIKE $1', [like]);
}
