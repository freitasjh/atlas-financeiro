import type { Pool } from 'pg';
import { applyGuardedSql } from './migrate';

/** Nome do registro do DDL de accounts no guard de teste. */
export const ACCOUNTS_SCHEMA_NAME = 'accounts-schema';

/**
 * DDL de teste — espelha as colunas da promoção decidida (RF-02) e o índice
 * parcial único da 0045. Não é migration: nada é gerado/copiado para produção;
 * a criação da tabela em produção depende do dono de Q4 (fora desta fatia).
 * Passa pelo guard de versão (mesmo lock de sessão da migration): com o hash
 * já registrado, o DDL não é reexecutado a cada arquivo, evitando a corrida
 * entre `CREATE SCHEMA`/`CREATE TABLE` de workers paralelos.
 */
const ACCOUNTS_SCHEMA_SQL = `
  CREATE SCHEMA IF NOT EXISTS cliente;
  CREATE TABLE IF NOT EXISTS cliente.accounts (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL,
    is_default boolean NOT NULL DEFAULT false
  );
  CREATE UNIQUE INDEX IF NOT EXISTS ux_accounts_user_default
    ON cliente.accounts (user_id) WHERE is_default;
`;

export async function applyAccountsSchema(pool: Pool): Promise<void> {
  await applyGuardedSql(pool, ACCOUNTS_SCHEMA_NAME, ACCOUNTS_SCHEMA_SQL);
}
