import type { Pool } from 'pg';
import { applyGuardedSql } from './migrate';

/** Nome do registro do DDL de uso no guard de teste. */
export const CATEGORIES_USAGE_SCHEMA_NAME = 'categories-usage-schema';

/**
 * DDL de TESTE — cria apenas `cliente.transactions`, a fonte lógica de uso
 * (SPEC §5.1/R3). NÃO é migration: `cliente.categories` vem da `002`; a tabela
 * real `transactions` continua no Supabase (D4). Grants/RLS/policy também são
 * de teste, para a prova C2 conseguir contar uso sem `42501`.
 */
const CATEGORIES_USAGE_SQL = `
  CREATE SCHEMA IF NOT EXISTS cliente;
  CREATE TABLE IF NOT EXISTS cliente.transactions (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL,
    category_id uuid
  );
  GRANT SELECT, INSERT, UPDATE, DELETE ON cliente.transactions TO cliente_app_role;
  ALTER TABLE cliente.transactions ENABLE ROW LEVEL SECURITY;
  ALTER TABLE cliente.transactions FORCE ROW LEVEL SECURITY;
  DROP POLICY IF EXISTS transactions_uso_own ON cliente.transactions;
  CREATE POLICY transactions_uso_own ON cliente.transactions
    FOR ALL TO cliente_app_role
    USING (user_id = NULLIF(current_setting('app.cliente_sub', true), '')::uuid)
    WITH CHECK (user_id = NULLIF(current_setting('app.cliente_sub', true), '')::uuid);
`;

export async function applyCategoriesUsageSchema(pool: Pool): Promise<void> {
  await applyGuardedSql(pool, CATEGORIES_USAGE_SCHEMA_NAME, CATEGORIES_USAGE_SQL);
}
