-- budgets-nest ADR-001 / D-03/D-04 — DDL ADITIVA de tetos no schema `cliente`.
-- NÃO edita `0002`/`004..009`, NÃO copia `public.budgets`, NÃO faz backfill.
-- UNIQUE e CHECK com os nomes legados preservados; FK INTRA-schema com CASCADE.
-- Sem quota/tenant/PSP. RLS por `app.cliente_sub`: prova local E1, E2 aberto.
BEGIN;

CREATE TABLE IF NOT EXISTS cliente.budgets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  category_id uuid NOT NULL,
  month date NOT NULL,
  limit_cents bigint NOT NULL DEFAULT 0 CHECK (limit_cents >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT budgets_month_first_day CHECK (EXTRACT(DAY FROM month) = 1),
  CONSTRAINT budgets_user_category_month_key UNIQUE (user_id, category_id, month),
  CONSTRAINT budgets_category_id_fkey
    FOREIGN KEY (category_id) REFERENCES cliente.categories(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS ix_budgets_user_month ON cliente.budgets (user_id, month);

REVOKE ALL ON cliente.budgets FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON cliente.budgets TO cliente_app_role;

-- FORCE cobre o dono da tabela; superuser/BYPASSRLS continua fora por definição
-- do Postgres (prova local E1, não produção — E2 aberto).
ALTER TABLE cliente.budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE cliente.budgets FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS budgets_own ON cliente.budgets;
CREATE POLICY budgets_own ON cliente.budgets
  FOR ALL TO cliente_app_role
  USING (user_id = NULLIF(current_setting('app.cliente_sub', true), '')::uuid)
  WITH CHECK (user_id = NULLIF(current_setting('app.cliente_sub', true), '')::uuid);

COMMIT;
