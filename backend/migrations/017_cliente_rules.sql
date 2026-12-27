-- frontend-supabase-removal-nest ADR-001 / D-05 (fatia 6) — DDL ADITIVA de
-- `cliente.rules`, destino de leitura de `GET /rules`. NÃO edita `001..016`,
-- NÃO copia o schema legado (backfill é task bloqueada por HITL/Q-02), NÃO cria
-- FK cross-schema nem FK de categorias antes de Q-02. Sem dado semeado.
-- RLS por `app.cliente_sub`: prova local E1; E2 aberto, não é produção.
BEGIN;

CREATE TABLE IF NOT EXISTS cliente.rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  keyword text NOT NULL CHECK (char_length(btrim(keyword)) BETWEEN 1 AND 120),
  target_category_id uuid NOT NULL,
  priority integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_rules_user_priority_keyword
  ON cliente.rules (user_id, priority, keyword);

ALTER TABLE cliente.rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE cliente.rules FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rules_own ON cliente.rules;
CREATE POLICY rules_own ON cliente.rules
  FOR SELECT TO cliente_app_role
  USING (user_id = NULLIF(current_setting('app.cliente_sub', true), '')::uuid);

-- Menor privilégio: o runtime desta fatia só lê; não há CRUD de regra.
GRANT SELECT ON cliente.rules TO cliente_app_role;

COMMIT;
