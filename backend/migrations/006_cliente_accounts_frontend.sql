-- ADR-001 (accounts frontend) RF-02/SPEC §5.3 — DDL aditiva e idempotente do
-- recorte de `cliente.accounts` consumido pelo CRUD do dono. NÃO recria a tabela
-- (a `003` é a fonte do enablement e a `005` das colunas de saldo) e NÃO edita
-- `003`/`005`. Sem GRANT/policy novo: a `003:16-26` já cobre DML e `accounts_own`.
-- Nenhum DROP/DELETE/TRUNCATE de dados. A tabela nasce vazia, sem backfill.
BEGIN;

ALTER TABLE cliente.accounts
  ALTER COLUMN id SET DEFAULT gen_random_uuid(),
  ADD COLUMN IF NOT EXISTS name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS type text NOT NULL DEFAULT 'checking'
    CHECK (type IN ('checking','savings','cash','investment','wallet','physical_cash')),
  ADD COLUMN IF NOT EXISTS color text,
  ADD COLUMN IF NOT EXISTS institution text,
  ADD COLUMN IF NOT EXISTS agency text,
  ADD COLUMN IF NOT EXISTS account_number text,
  ADD COLUMN IF NOT EXISTS account_digit text,
  ADD COLUMN IF NOT EXISTS connection_status text NOT NULL DEFAULT 'manual'
    CHECK (connection_status IN ('connected','syncing','error','manual'));

CREATE INDEX IF NOT EXISTS ix_accounts_user_name
  ON cliente.accounts (user_id, name);

COMMIT;
