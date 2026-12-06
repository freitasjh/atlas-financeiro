-- 011_cliente_auth_flows.sql — auth-flows-nest ADR-001 / D-05.
-- Aditiva e idempotente: 001_cliente_auth.sql e 002..010 permanecem byte-a-byte.
-- Substituta nomeada de pendingPasswordSetup + token opaco de recuperação.
-- Zero DROP de tabela, DELETE, TRUNCATE, backfill, tenant/perfil ou PSP.
BEGIN;

CREATE TABLE IF NOT EXISTS cliente.auth_password_intents (
  intent_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sub text NOT NULL,
  origem text NOT NULL CHECK (origem IN ('convite', 'recuperacao')),
  estado text NOT NULL CHECK (estado IN ('ativo', 'usado', 'revogado')),
  expira_em timestamptz NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT now(),
  consumido_em timestamptz NULL
);

CREATE TABLE IF NOT EXISTS cliente.auth_recovery_tokens (
  token_hash text PRIMARY KEY,
  intent_id uuid NOT NULL REFERENCES cliente.auth_password_intents(intent_id),
  estado text NOT NULL CHECK (estado IN ('ativo', 'usado', 'revogado')),
  criado_em timestamptz NOT NULL DEFAULT now(),
  expira_em timestamptz NOT NULL,
  consumido_em timestamptz NULL,
  CONSTRAINT auth_recovery_tokens_ttl_15min
    CHECK (expira_em <= criado_em + interval '15 minutes')
);

CREATE INDEX IF NOT EXISTS auth_password_intents_sub_estado_expira_idx
  ON cliente.auth_password_intents (sub, estado, expira_em);

ALTER TABLE cliente.auth_password_intents ENABLE ROW LEVEL SECURITY;
ALTER TABLE cliente.auth_recovery_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE cliente.auth_password_intents FORCE ROW LEVEL SECURITY;
ALTER TABLE cliente.auth_recovery_tokens FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS auth_password_intents_own ON cliente.auth_password_intents;
CREATE POLICY auth_password_intents_own ON cliente.auth_password_intents
  FOR ALL TO cliente_app_role
  USING (sub = current_setting('app.cliente_sub', true))
  WITH CHECK (sub = current_setting('app.cliente_sub', true));

DROP POLICY IF EXISTS auth_recovery_tokens_own ON cliente.auth_recovery_tokens;
CREATE POLICY auth_recovery_tokens_own ON cliente.auth_recovery_tokens
  FOR ALL TO cliente_app_role
  USING (intent_id IN (
    SELECT i.intent_id FROM cliente.auth_password_intents AS i
    WHERE i.sub = current_setting('app.cliente_sub', true)
  ))
  WITH CHECK (intent_id IN (
    SELECT i.intent_id FROM cliente.auth_password_intents AS i
    WHERE i.sub = current_setting('app.cliente_sub', true)
  ));

GRANT SELECT, INSERT, UPDATE, DELETE ON
  cliente.auth_password_intents,
  cliente.auth_recovery_tokens
TO cliente_app_role;

-- P-R3: leitura sem sessão por função estreita, uma coluna (sub), search_path
-- fixo e EXECUTE só para cliente_app_role — análoga a sub_por_hash_refresh em 001.
CREATE OR REPLACE FUNCTION cliente.sub_por_hash_recovery(p_token_hash text)
RETURNS text
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = cliente, pg_temp
AS $$
  SELECT i.sub
  FROM auth_recovery_tokens AS r
  JOIN auth_password_intents AS i ON i.intent_id = r.intent_id
  WHERE r.token_hash = p_token_hash
$$;
REVOKE ALL ON FUNCTION cliente.sub_por_hash_recovery(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cliente.sub_por_hash_recovery(text) TO cliente_app_role;

COMMIT;
