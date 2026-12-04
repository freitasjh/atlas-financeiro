-- ADR-001 NFR-02/SPEC §5.3 — enablement C2 de `cliente.accounts`.
-- Pré-requisito do flip: sem esta DDL a role de login C2 recebe `42501` em
-- `accounts` (DECISAO-Q4 §2.1). Aditiva e idempotente; não reescreve o schema
-- Drizzle de recorte nem move dados.
BEGIN;

CREATE TABLE IF NOT EXISTS cliente.accounts (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL,
  is_default boolean NOT NULL DEFAULT false
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_accounts_user_default
  ON cliente.accounts (user_id) WHERE is_default;

REVOKE ALL ON cliente.accounts FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON cliente.accounts TO cliente_app_role;

ALTER TABLE cliente.accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE cliente.accounts FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS accounts_own ON cliente.accounts;
CREATE POLICY accounts_own ON cliente.accounts
  FOR ALL TO cliente_app_role
  USING (user_id = NULLIF(current_setting('app.cliente_sub', true), '')::uuid)
  WITH CHECK (user_id = NULLIF(current_setting('app.cliente_sub', true), '')::uuid);

COMMIT;
