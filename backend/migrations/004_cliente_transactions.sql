-- ADR-001 RF-01/SPEC §5.3 — DDL versionada de `cliente.transactions` (recorte de
-- leitura: 12 colunas). Aditiva e idempotente; a tabela nasce VAZIA (P6). O
-- legado `public.transactions` permanece no Supabase (D4) e não é copiado.
-- ZERO escrita nesta fatia: o único grant é `SELECT` (RF-05).
BEGIN;

CREATE TABLE IF NOT EXISTS cliente.transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  account_id uuid NOT NULL,
  category_id uuid,
  installment_plan_id uuid,
  amount_cents bigint NOT NULL CHECK (amount_cents >= 0),
  type text NOT NULL CHECK (type IN ('income', 'expense')),
  description text NOT NULL DEFAULT '',
  date date NOT NULL,
  is_transfer boolean NOT NULL DEFAULT false,
  reconciled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_transactions_user_list
  ON cliente.transactions (user_id, date DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS ix_transactions_user_category
  ON cliente.transactions (user_id, category_id);

REVOKE ALL ON cliente.transactions FROM PUBLIC;
-- Somente leitura: nenhum INSERT/UPDATE/DELETE é concedido (RF-05).
GRANT SELECT ON cliente.transactions TO cliente_app_role;

-- FORCE cobre o dono da tabela; superuser/BYPASSRLS continua fora por definição
-- do Postgres (prova local E1, não produção — E2 aberto).
ALTER TABLE cliente.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE cliente.transactions FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS transactions_read_own ON cliente.transactions;
CREATE POLICY transactions_read_own ON cliente.transactions
  FOR SELECT TO cliente_app_role
  USING (user_id = NULLIF(current_setting('app.cliente_sub', true), '')::uuid);

-- Asserção de contrato (P7): colisão com o stub de 3 colunas falha alto em vez
-- de `IF NOT EXISTS` silencioso. Banco de teste com stub deve ser resetado pelo
-- operador — nunca "consertado" por ALTER automático.
DO $$
DECLARE actual text[];
BEGIN
  SELECT array_agg(column_name::text ORDER BY column_name) INTO actual
  FROM information_schema.columns
  WHERE table_schema = 'cliente' AND table_name = 'transactions';
  IF actual IS DISTINCT FROM ARRAY[
    'account_id','amount_cents','category_id','created_at','date',
    'description','id','installment_plan_id','is_transfer',
    'reconciled','type','user_id'
  ] THEN
    RAISE EXCEPTION 'cliente.transactions schema divergente: %', actual;
  END IF;
END $$;

COMMIT;
