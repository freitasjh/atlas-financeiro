-- ADR-001 (escrita) RF-05/SPEC §5.3 — DDL aditiva e idempotente da borda de
-- ESCRITA de `transactions`. NÃO recria `cliente.transactions` (a `004` é a
-- fonte única das 12 colunas) e NÃO edita/remove a `003`.
-- 1) Saldo em `cliente.accounts`: base + cache derivado do recalc.
-- 2) Escrita em `cliente.transactions`: INSERT/UPDATE/DELETE + policy de dono
--    com USING E WITH CHECK sobre `app.cliente_sub` (C2, sem SET ROLE).
BEGIN;

ALTER TABLE cliente.accounts
  ADD COLUMN IF NOT EXISTS initial_balance_cents bigint NOT NULL DEFAULT 0
    CHECK (initial_balance_cents >= 0),
  ADD COLUMN IF NOT EXISTS current_balance_cents bigint NOT NULL DEFAULT 0
    CHECK (current_balance_cents >= 0);

-- Único GRANT desta migration: os verbos de escrita que a `004` não concedeu.
GRANT INSERT, UPDATE, DELETE ON cliente.transactions TO cliente_app_role;

DROP POLICY IF EXISTS transactions_write_own ON cliente.transactions;
CREATE POLICY transactions_write_own ON cliente.transactions
  FOR ALL TO cliente_app_role
  USING (user_id = NULLIF(current_setting('app.cliente_sub', true), '')::uuid)
  WITH CHECK (user_id = NULLIF(current_setting('app.cliente_sub', true), '')::uuid);

COMMIT;
