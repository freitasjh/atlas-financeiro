import type { Pool } from 'pg';
import { CLIENTE_MIGRATION_LOCK_KEY } from './migrate';

/**
 * DDL de teste — espelha as colunas da promoção decidida (RF-02) e o índice
 * parcial único da 0045. Não é migration: nada é gerado/copiado para produção;
 * a criação da tabela em produção depende do dono de Q4 (fora desta fatia).
 * Usa o mesmo lock de sessão da migration: `CREATE SCHEMA IF NOT EXISTS` não é
 * seguro contra concorrência com as outras suítes que rodam em paralelo.
 */
export async function applyAccountsSchema(pool: Pool): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [CLIENTE_MIGRATION_LOCK_KEY]);
    await client.query(`
      CREATE SCHEMA IF NOT EXISTS cliente;
      CREATE TABLE IF NOT EXISTS cliente.accounts (
        id uuid PRIMARY KEY,
        user_id uuid NOT NULL,
        is_default boolean NOT NULL DEFAULT false
      );
      CREATE UNIQUE INDEX IF NOT EXISTS ux_accounts_user_default
        ON cliente.accounts (user_id) WHERE is_default;
    `);
  } finally {
    try {
      await client.query('SELECT pg_advisory_unlock($1)', [CLIENTE_MIGRATION_LOCK_KEY]);
    } finally {
      client.release();
    }
  }
}
