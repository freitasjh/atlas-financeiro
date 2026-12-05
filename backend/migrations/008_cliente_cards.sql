-- ADR-001 cards-invoices-nest RF-03/RF-07 — DDL aditiva e idempotente de
-- cartões, faturas e planos em `cliente`. `004..007` NÃO são editadas:
-- `installment_plan_id` já existe em `004:12`; só `invoice_id` e
-- `installment_number` são acrescentados à tabela de transações.
-- UNIQUE viva replicada de `0002:64`: (credit_card_id, period_start).
-- `0001:34` (UNIQUE account_id) foi removida por `0002:40-54` e NÃO volta;
-- nunca existiu UNIQUE (user_id, last4) — não é inventada.
-- Sem backfill, sem deleção, sem DROP de tabela/coluna. Dinheiro segue
-- BIGINT cents; RLS/C2 por `app.cliente_sub` no padrão de `003`/`004`/`005`.
BEGIN;

ALTER TABLE cliente.transactions
  ADD COLUMN IF NOT EXISTS invoice_id uuid,
  ADD COLUMN IF NOT EXISTS installment_number integer;

CREATE TABLE IF NOT EXISTS cliente.installment_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  description text NOT NULL DEFAULT '',
  total_amount_cents bigint NOT NULL CHECK (total_amount_cents >= 0),
  total_installments integer NOT NULL CHECK (total_installments > 1),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS cliente.credit_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  account_id uuid NOT NULL,
  name text NOT NULL,
  limit_cents bigint NOT NULL CHECK (limit_cents > 0),
  closing_day integer NOT NULL CHECK (closing_day BETWEEN 1 AND 31),
  due_day integer NOT NULL CHECK (due_day BETWEEN 1 AND 31),
  last4 text,
  holder_name text,
  expiry_mm_aa text,
  theme text NOT NULL DEFAULT 'platinum'
    CHECK (theme IN ('midnight','emerald','violet','platinum','rose_gold')),
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS cliente.invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  credit_card_id uuid NOT NULL,
  period_start date NOT NULL,
  period_end date NOT NULL,
  due_date date NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed','paid')),
  total_cents bigint NOT NULL DEFAULT 0 CHECK (total_cents >= 0),
  paid_cents bigint NOT NULL DEFAULT 0 CHECK (paid_cents >= 0),
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- UNIQUE como CONSTRAINT (visível em pg_constraint), nome estável da `0002:64`.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'invoices_credit_card_period_key'
       AND conrelid = 'cliente.invoices'::regclass
  ) THEN
    ALTER TABLE cliente.invoices
      ADD CONSTRAINT invoices_credit_card_period_key
      UNIQUE (credit_card_id, period_start);
  END IF;
END $$;

-- No máximo um principal por dono, sem UNIQUE em account_id nem user_id+last4.
CREATE UNIQUE INDEX IF NOT EXISTS ux_credit_cards_user_default
  ON cliente.credit_cards (user_id) WHERE is_default;

CREATE INDEX IF NOT EXISTS ix_cards_user_id ON cliente.credit_cards (user_id);
CREATE INDEX IF NOT EXISTS ix_invoices_user_card ON cliente.invoices (user_id, credit_card_id, period_start DESC);
CREATE INDEX IF NOT EXISTS ix_installment_plans_user_id ON cliente.installment_plans (user_id);

-- Vínculo imutável no serviço; FK only, sem ação destrutiva: linhas órfãs
-- perdem o vínculo (SET NULL) em vez de apagar histórico (padrão `0001:78`).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'transactions_invoice_fk'
       AND conrelid = 'cliente.transactions'::regclass
  ) THEN
    ALTER TABLE cliente.transactions
      ADD CONSTRAINT transactions_invoice_fk
      FOREIGN KEY (invoice_id) REFERENCES cliente.invoices (id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'transactions_installment_plan_fk'
       AND conrelid = 'cliente.transactions'::regclass
  ) THEN
    ALTER TABLE cliente.transactions
      ADD CONSTRAINT transactions_installment_plan_fk
      FOREIGN KEY (installment_plan_id) REFERENCES cliente.installment_plans (id) ON DELETE SET NULL;
  END IF;
END $$;

-- Um grant table-level por tabela cobre colunas novas; `cliente.transactions`
-- já tem SELECT/INSERT/UPDATE/DELETE da `004`/`005` — nenhum grant novo lá.
REVOKE ALL ON cliente.credit_cards FROM PUBLIC;
REVOKE ALL ON cliente.invoices FROM PUBLIC;
REVOKE ALL ON cliente.installment_plans FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON cliente.credit_cards TO cliente_app_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON cliente.invoices TO cliente_app_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON cliente.installment_plans TO cliente_app_role;

ALTER TABLE cliente.credit_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE cliente.credit_cards FORCE ROW LEVEL SECURITY;
ALTER TABLE cliente.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE cliente.invoices FORCE ROW LEVEL SECURITY;
ALTER TABLE cliente.installment_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE cliente.installment_plans FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS cards_own ON cliente.credit_cards;
CREATE POLICY cards_own ON cliente.credit_cards
  FOR ALL TO cliente_app_role
  USING (user_id = NULLIF(current_setting('app.cliente_sub', true), '')::uuid)
  WITH CHECK (user_id = NULLIF(current_setting('app.cliente_sub', true), '')::uuid);

DROP POLICY IF EXISTS cards_own ON cliente.invoices;
CREATE POLICY cards_own ON cliente.invoices
  FOR ALL TO cliente_app_role
  USING (user_id = NULLIF(current_setting('app.cliente_sub', true), '')::uuid)
  WITH CHECK (user_id = NULLIF(current_setting('app.cliente_sub', true), '')::uuid);

DROP POLICY IF EXISTS cards_own ON cliente.installment_plans;
CREATE POLICY cards_own ON cliente.installment_plans
  FOR ALL TO cliente_app_role
  USING (user_id = NULLIF(current_setting('app.cliente_sub', true), '')::uuid)
  WITH CHECK (user_id = NULLIF(current_setting('app.cliente_sub', true), '')::uuid);

COMMIT;
