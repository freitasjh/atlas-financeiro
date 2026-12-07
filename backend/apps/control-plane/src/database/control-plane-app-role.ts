import type { Pool, PoolClient } from 'pg';

/**
 * Toda leitura/escrita de auth do control-plane roda sob
 * `control_plane_app_role`: a conexão do provider pode ser superuser
 * (BYPASSRLS), então `SET LOCAL ROLE` é obrigatório para a RLS morder em
 * runtime. `sub` define a policy de linha; `undefined` = só resolução por
 * funções SECURITY DEFINER (antes de saber o sub).
 */
export async function withControlPlaneAppRole<T>(
  pool: Pool,
  sub: string | undefined,
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL ROLE control_plane_app_role');
    if (sub !== undefined) {
      await client.query("SELECT set_config('app.control_plane_sub', $1, true)", [sub]);
    }
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
