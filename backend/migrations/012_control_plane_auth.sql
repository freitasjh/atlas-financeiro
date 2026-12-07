-- 012_control_plane_auth.sql — ADR control-plane-auth-nest / SPEC-001 RF-02 (D-04/D-02).
-- Aditiva e idempotente; 0 segredo, 0 URL, 0 backfill, 0 dado de operador.
-- Aplica SOMENTE em CONTROL_PLANE_DATABASE_URL (nunca em CLIENTE_DATABASE_URL).
-- `operator_password_intents` é N/A: nenhum reset/troca de senha migra nesta
-- fatia (recuperação permanece no Supabase, RF-11); a única mutação de senha é
-- o re-hash transparente no login (RF-03).
BEGIN;

CREATE SCHEMA IF NOT EXISTS control_plane;

-- Corrida de catálogo entre bancos do mesmo cluster: papel já existente não é erro.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'control_plane_app_role') THEN
    BEGIN
      CREATE ROLE control_plane_app_role NOLOGIN;
    EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL;
    END;
  END IF;
END
$$;

REVOKE ALL ON SCHEMA control_plane FROM PUBLIC;
GRANT USAGE ON SCHEMA control_plane TO control_plane_app_role;

-- ============ identidade/credencial do operador (D-02) ============
CREATE TABLE IF NOT EXISTS control_plane.operators (
  sub uuid PRIMARY KEY,
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  role text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS operators_email_idx ON control_plane.operators (email);

-- ============ refresh opaco com família (D-04) ============
CREATE TABLE IF NOT EXISTS control_plane.operator_refresh_families (
  family_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sub uuid NOT NULL REFERENCES control_plane.operators (sub) ON DELETE CASCADE,
  estado text NOT NULL CHECK (estado IN ('ativo', 'revogado')),
  motivo text NULL,
  -- Prova de MFA DESTA sessão (família): só rotate posterior a verify emite aal2.
  mfa_verified_em timestamptz NULL,
  criado_em timestamptz NOT NULL DEFAULT now(),
  revogado_em timestamptz NULL
);

-- Idempotência sobre banco já criado pela 1ª aplicação.
ALTER TABLE control_plane.operator_refresh_families
  ADD COLUMN IF NOT EXISTS mfa_verified_em timestamptz NULL;

CREATE TABLE IF NOT EXISTS control_plane.operator_refresh_tokens (
  token_hash text PRIMARY KEY,
  family_id uuid NOT NULL REFERENCES control_plane.operator_refresh_families (family_id) ON DELETE CASCADE,
  sub uuid NOT NULL,
  jti uuid NOT NULL UNIQUE,
  estado text NOT NULL CHECK (estado IN ('ativo', 'usado', 'revogado')),
  expira_em timestamptz NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT now(),
  usado_em timestamptz NULL
);
CREATE INDEX IF NOT EXISTS operator_refresh_tokens_family_idx
  ON control_plane.operator_refresh_tokens (family_id, estado);

-- ============ revogação de access por jti ============
CREATE TABLE IF NOT EXISTS control_plane.operator_revocations (
  jti text PRIMARY KEY,
  sub uuid NOT NULL,
  motivo text NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT now()
);

-- ============ MFA TOTP (D-03) ============
CREATE TABLE IF NOT EXISTS control_plane.operator_mfa_secrets (
  sub uuid NOT NULL REFERENCES control_plane.operators (sub) ON DELETE CASCADE,
  factor_id uuid NOT NULL,
  secret_ciphertext bytea NOT NULL,
  iv bytea NOT NULL,
  tag bytea NOT NULL,
  key_id text NOT NULL,
  algorithm text NOT NULL,
  digits integer NOT NULL,
  period integer NOT NULL,
  verified_at timestamptz NULL,
  last_used_step bigint NULL,
  criado_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (sub, factor_id)
);

-- No máximo 1 fator verificado por operador.
CREATE UNIQUE INDEX IF NOT EXISTS operator_mfa_secrets_one_verified_idx
  ON control_plane.operator_mfa_secrets (sub) WHERE verified_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS control_plane.operator_mfa_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sub uuid NOT NULL,
  factor_id uuid NOT NULL,
  expira_em timestamptz NOT NULL,
  consumido_em timestamptz NULL
);
CREATE INDEX IF NOT EXISTS operator_mfa_challenges_owner_idx
  ON control_plane.operator_mfa_challenges (sub, factor_id, expira_em);

-- ============ RLS FORCE por GUC de sub (padrão 001_cliente_auth.sql) ============
ALTER TABLE control_plane.operators ENABLE ROW LEVEL SECURITY;
ALTER TABLE control_plane.operator_refresh_families ENABLE ROW LEVEL SECURITY;
ALTER TABLE control_plane.operator_refresh_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE control_plane.operator_revocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE control_plane.operator_mfa_secrets ENABLE ROW LEVEL SECURITY;
ALTER TABLE control_plane.operator_mfa_challenges ENABLE ROW LEVEL SECURITY;

ALTER TABLE control_plane.operators FORCE ROW LEVEL SECURITY;
ALTER TABLE control_plane.operator_refresh_families FORCE ROW LEVEL SECURITY;
ALTER TABLE control_plane.operator_refresh_tokens FORCE ROW LEVEL SECURITY;
ALTER TABLE control_plane.operator_revocations FORCE ROW LEVEL SECURITY;
ALTER TABLE control_plane.operator_mfa_secrets FORCE ROW LEVEL SECURITY;
ALTER TABLE control_plane.operator_mfa_challenges FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS operators_own ON control_plane.operators;
CREATE POLICY operators_own ON control_plane.operators
  FOR ALL TO control_plane_app_role
  USING (sub = NULLIF(current_setting('app.control_plane_sub', true), '')::uuid)
  WITH CHECK (sub = NULLIF(current_setting('app.control_plane_sub', true), '')::uuid);

DROP POLICY IF EXISTS operator_refresh_families_own ON control_plane.operator_refresh_families;
CREATE POLICY operator_refresh_families_own ON control_plane.operator_refresh_families
  FOR ALL TO control_plane_app_role
  USING (sub = NULLIF(current_setting('app.control_plane_sub', true), '')::uuid)
  WITH CHECK (sub = NULLIF(current_setting('app.control_plane_sub', true), '')::uuid);

DROP POLICY IF EXISTS operator_refresh_tokens_own ON control_plane.operator_refresh_tokens;
CREATE POLICY operator_refresh_tokens_own ON control_plane.operator_refresh_tokens
  FOR ALL TO control_plane_app_role
  USING (sub = NULLIF(current_setting('app.control_plane_sub', true), '')::uuid)
  WITH CHECK (sub = NULLIF(current_setting('app.control_plane_sub', true), '')::uuid);

DROP POLICY IF EXISTS operator_revocations_own ON control_plane.operator_revocations;
CREATE POLICY operator_revocations_own ON control_plane.operator_revocations
  FOR ALL TO control_plane_app_role
  USING (sub = NULLIF(current_setting('app.control_plane_sub', true), '')::uuid)
  WITH CHECK (sub = NULLIF(current_setting('app.control_plane_sub', true), '')::uuid);

DROP POLICY IF EXISTS operator_mfa_secrets_own ON control_plane.operator_mfa_secrets;
CREATE POLICY operator_mfa_secrets_own ON control_plane.operator_mfa_secrets
  FOR ALL TO control_plane_app_role
  USING (sub = NULLIF(current_setting('app.control_plane_sub', true), '')::uuid)
  WITH CHECK (sub = NULLIF(current_setting('app.control_plane_sub', true), '')::uuid);

DROP POLICY IF EXISTS operator_mfa_challenges_own ON control_plane.operator_mfa_challenges;
CREATE POLICY operator_mfa_challenges_own ON control_plane.operator_mfa_challenges
  FOR ALL TO control_plane_app_role
  USING (sub = NULLIF(current_setting('app.control_plane_sub', true), '')::uuid)
  WITH CHECK (sub = NULLIF(current_setting('app.control_plane_sub', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE, DELETE ON
  control_plane.operators,
  control_plane.operator_refresh_families,
  control_plane.operator_refresh_tokens,
  control_plane.operator_revocations,
  control_plane.operator_mfa_secrets,
  control_plane.operator_mfa_challenges
TO control_plane_app_role;

-- ============ resolução sem sub conhecido (SECURITY DEFINER estreita) ============
CREATE OR REPLACE FUNCTION control_plane.sub_por_email(p_email text)
RETURNS uuid
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = control_plane, pg_temp
AS $$
  SELECT sub FROM control_plane.operators WHERE email = p_email
$$;
REVOKE ALL ON FUNCTION control_plane.sub_por_email(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION control_plane.sub_por_email(text) TO control_plane_app_role;

CREATE OR REPLACE FUNCTION control_plane.sub_por_hash_refresh(p_token_hash text)
RETURNS uuid
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = control_plane, pg_temp
AS $$
  SELECT sub FROM control_plane.operator_refresh_tokens WHERE token_hash = p_token_hash
$$;
REVOKE ALL ON FUNCTION control_plane.sub_por_hash_refresh(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION control_plane.sub_por_hash_refresh(text) TO control_plane_app_role;

COMMIT;
