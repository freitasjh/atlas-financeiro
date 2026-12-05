-- ADR-001 (transferência) RF-01/SPEC §5.3 — DDL aditiva e idempotente da
-- transferência conta→conta. NÃO recria `cliente.transactions` (a `004` é a
-- fonte única das 12 colunas) e NÃO edita/remove a `004`/`005`/`006`.
-- Somente `split_group_id uuid NULL` (só a transferência preenche; linhas de
-- CRUD comum ficam NULL) + índice parcial por dono/grupo. Sem GRANT/policy
-- novo: os grants table-level da `004`/`005` e as policies existentes cobrem a
-- coluna nova. Sem default/FK/UNIQUE/CHECK. A tabela nasce vazia (P6).
BEGIN;

ALTER TABLE cliente.transactions
  ADD COLUMN IF NOT EXISTS split_group_id uuid;

CREATE INDEX IF NOT EXISTS ix_transactions_user_split_group
  ON cliente.transactions (user_id, split_group_id)
  WHERE split_group_id IS NOT NULL;

COMMIT;
