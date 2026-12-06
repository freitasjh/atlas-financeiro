-- ofx-import-nest ADR-001 / COR-01/COR-02 — DDL ADITIVA de dedup para a borda
-- Nest. NÃO recria `cliente.transactions` e NÃO edita `004`/`005`/`007`.
-- `fitid`/`dedup_hash` começam NULL: nenhum backfill é inventado. UNIQUE
-- parcial por dono, SEM account_id (COR-01; paridade com
-- supabase/migrations/0003_ingestao.sql e a chave RN05 já contém a conta).
-- Sem novas concessões, políticas ou chaves estrangeiras: as regras
-- table-level existentes cobrem as colunas novas. Rollback aditivo, sem remoção de dados.
BEGIN;

ALTER TABLE cliente.transactions
  ADD COLUMN IF NOT EXISTS fitid text NULL,
  ADD COLUMN IF NOT EXISTS dedup_hash text NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'ck_cliente_transactions_dedup_hash'
       AND conrelid = 'cliente.transactions'::regclass
  ) THEN
    ALTER TABLE cliente.transactions
      ADD CONSTRAINT ck_cliente_transactions_dedup_hash
      CHECK (dedup_hash IS NULL OR dedup_hash ~ '^[0-9a-f]{64}$');
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_cliente_transactions_user_dedup_partial
  ON cliente.transactions (user_id, dedup_hash)
  WHERE dedup_hash IS NOT NULL;

COMMIT;
