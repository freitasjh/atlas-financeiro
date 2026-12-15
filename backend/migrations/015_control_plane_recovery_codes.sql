-- 015_control_plane_recovery_codes.sql — ADR-001 edge-auth-borda (fat4, RF-05/D-05).
-- Aditiva e idempotente; aplica SOMENTE em CONTROL_PLANE_DATABASE_URL.
-- Espelho das tabelas legadas de códigos de recuperação SEM a tabela de
-- grants de aal: a promoção pós-consume vive em
-- control_plane.operator_refresh_families.mfa_verified_em (012).
-- Somente DDL de tabelas novas + policies/grants do papel da app sob
-- SET LOCAL ROLE com GUC de sub (molde 012). Nenhuma função nova
-- (reserva B transacional), nenhum dado, nenhum backfill: códigos
-- emitidos no legado ficam órfãos por padrão (RF-13 bloqueada por Q-01).
BEGIN;

CREATE SCHEMA IF NOT EXISTS control_plane;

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

-- ============ conjuntos de códigos (1 ativo por dono) ============
CREATE TABLE IF NOT EXISTS control_plane.operator_recovery_code_sets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sub uuid NOT NULL REFERENCES control_plane.operators (sub) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS operator_recovery_code_sets_active_sub_uq
  ON control_plane.operator_recovery_code_sets (sub) WHERE revoked_at IS NULL;

-- ============ códigos (só sha256 hex; usado é autoridade de uso único) ============
CREATE TABLE IF NOT EXISTS control_plane.operator_recovery_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  set_id uuid NOT NULL REFERENCES control_plane.operator_recovery_code_sets (id) ON DELETE CASCADE,
  code_hash text NOT NULL CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  used_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT operator_recovery_codes_set_hash_uq UNIQUE (set_id, code_hash)
);

-- ============ tentativas/lockout (5 falhas em 15 min p/ dono) ============
CREATE TABLE IF NOT EXISTS control_plane.operator_recovery_attempts (
  sub uuid PRIMARY KEY REFERENCES control_plane.operators (sub) ON DELETE CASCADE,
  failed_count int NOT NULL DEFAULT 0 CHECK (failed_count >= 0 AND failed_count <= 5),
  locked_until timestamptz NULL
);

-- ============ auditoria append-only (sem código nem hash) ============
CREATE TABLE IF NOT EXISTS control_plane.operator_recovery_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sub uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('generate', 'consume', 'invalid', 'reuse-denied', 'locked', 'regenerate')),
  set_id uuid NULL,
  session_ref text NULL,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

-- ============ RLS FORCE por GUC de sub (molde 012) ============
ALTER TABLE control_plane.operator_recovery_code_sets ENABLE ROW LEVEL SECURITY;
ALTER TABLE control_plane.operator_recovery_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE control_plane.operator_recovery_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE control_plane.operator_recovery_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE control_plane.operator_recovery_code_sets FORCE ROW LEVEL SECURITY;
ALTER TABLE control_plane.operator_recovery_codes FORCE ROW LEVEL SECURITY;
ALTER TABLE control_plane.operator_recovery_attempts FORCE ROW LEVEL SECURITY;
ALTER TABLE control_plane.operator_recovery_audit FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS operator_recovery_code_sets_own ON control_plane.operator_recovery_code_sets;
CREATE POLICY operator_recovery_code_sets_own ON control_plane.operator_recovery_code_sets
  FOR ALL TO control_plane_app_role
  USING (sub = NULLIF(current_setting('app.control_plane_sub', true), '')::uuid)
  WITH CHECK (sub = NULLIF(current_setting('app.control_plane_sub', true), '')::uuid);

DROP POLICY IF EXISTS operator_recovery_codes_own ON control_plane.operator_recovery_codes;
CREATE POLICY operator_recovery_codes_own ON control_plane.operator_recovery_codes
  FOR ALL TO control_plane_app_role
  USING (EXISTS (
    SELECT 1 FROM control_plane.operator_recovery_code_sets AS s
    WHERE s.id = set_id AND s.sub = NULLIF(current_setting('app.control_plane_sub', true), '')::uuid
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM control_plane.operator_recovery_code_sets AS s
    WHERE s.id = set_id AND s.sub = NULLIF(current_setting('app.control_plane_sub', true), '')::uuid
  ));

DROP POLICY IF EXISTS operator_recovery_attempts_own ON control_plane.operator_recovery_attempts;
CREATE POLICY operator_recovery_attempts_own ON control_plane.operator_recovery_attempts
  FOR ALL TO control_plane_app_role
  USING (sub = NULLIF(current_setting('app.control_plane_sub', true), '')::uuid)
  WITH CHECK (sub = NULLIF(current_setting('app.control_plane_sub', true), '')::uuid);

DROP POLICY IF EXISTS operator_recovery_audit_own ON control_plane.operator_recovery_audit;
CREATE POLICY operator_recovery_audit_own ON control_plane.operator_recovery_audit
  FOR ALL TO control_plane_app_role
  USING (sub = NULLIF(current_setting('app.control_plane_sub', true), '')::uuid)
  WITH CHECK (sub = NULLIF(current_setting('app.control_plane_sub', true), '')::uuid);

REVOKE ALL ON control_plane.operator_recovery_code_sets FROM PUBLIC;
REVOKE ALL ON control_plane.operator_recovery_codes FROM PUBLIC;
REVOKE ALL ON control_plane.operator_recovery_attempts FROM PUBLIC;
REVOKE ALL ON control_plane.operator_recovery_audit FROM PUBLIC;

GRANT SELECT, INSERT, UPDATE ON control_plane.operator_recovery_code_sets TO control_plane_app_role;
GRANT SELECT, INSERT, UPDATE ON control_plane.operator_recovery_codes TO control_plane_app_role;
GRANT SELECT, INSERT, UPDATE ON control_plane.operator_recovery_attempts TO control_plane_app_role;
-- Append-only por grant: papel da app nunca atualiza nem apaga a trilha.
GRANT SELECT, INSERT ON control_plane.operator_recovery_audit TO control_plane_app_role;

COMMIT;
