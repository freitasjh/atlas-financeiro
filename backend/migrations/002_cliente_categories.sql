-- ADR-001 RF-04/SPEC §5.3 — DDL versionada de `cliente.categories` em CLIENTE_DB.
-- Aditiva e idempotente; 0 dado migrado, 0 segredo, 0 coluna fora do contrato.
-- O legado `public.categories` permanece no Supabase para os 4 consumidores (D4)
-- e para o trigger de 12 defaults (D7): esta migration NÃO copia linhas.
BEGIN;

CREATE TABLE IF NOT EXISTS cliente.categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  name text NOT NULL,
  type text NOT NULL CHECK (type IN ('income', 'expense')),
  color_hex text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_categories_user_id ON cliente.categories (user_id);

REVOKE ALL ON cliente.categories FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON cliente.categories TO cliente_app_role;

-- FORCE cobre o dono da tabela; superuser/BYPASSRLS continua fora por definição
-- do Postgres (prova local E1, não produção — E2 aberto).
ALTER TABLE cliente.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE cliente.categories FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS categories_own ON cliente.categories;
CREATE POLICY categories_own ON cliente.categories
  FOR ALL TO cliente_app_role
  USING (user_id = NULLIF(current_setting('app.cliente_sub', true), '')::uuid)
  WITH CHECK (user_id = NULLIF(current_setting('app.cliente_sub', true), '')::uuid);

COMMIT;
