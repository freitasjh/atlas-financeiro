-- 016_control_plane_admin_invites.sql — ADR-001 invite-borda (RF-07), reserva B.
--
-- Spikes S-I1/S-I2 executados em PG/Auth real local em 2026-12-15 provaram:
-- sob `SET LOCAL ROLE control_plane_app_role`, as réplicas de resolução
-- (auth.users), cota/registro e cancelamento (admin_audit) produzem as
-- linhas do legado com `p_actor`; o convite via API Admin do provedor cria
-- `profiles` no mesmo catálogo (trigger de auth.users) e o delete distingue
-- ausente (user_not_found). Canal concedível existe ⇒ lista abaixo fecha.
--
-- Esta migration é aditiva e idempotente. Ela contém SOMENTE grants/policies
-- mínimos do papel da app sobre o catálogo legado tocado pelo convite e
-- pela exclusão (auth.users e profiles são novos sobre a 014; admin_audit,
-- tenants e tenant_members já foram concedidos pela 014 e são re-grant
-- inócuo). Nenhuma função nova (reserva B: SQL parametrizado no adapter TS),
-- nenhum `ALTER ROLE`, nenhum dado, nenhuma edição de 001..015 ou do legado.
--
-- Blocos guardados por `to_regclass`: na topologia local separada (banco do
-- control-plane sem o catálogo legado), a migration é no-op efetivo — os
-- grants/policies de staging local vivem na fixture do IT. Em topologia
-- unificada (mesmo banco), aplica sobre as tabelas presentes. Concessão em
-- staging/produção é ato de ops (E2 aberto): nenhum grant de produção é
-- afirmado por esta fatia. Migrations legadas intactas.
BEGIN;

DO $$
BEGIN
  IF to_regclass('auth.users') IS NOT NULL THEN
    GRANT USAGE ON SCHEMA auth TO control_plane_app_role;
    GRANT SELECT ON auth.users TO control_plane_app_role;
    DROP POLICY IF EXISTS control_plane_invites_all ON auth.users;
    CREATE POLICY control_plane_invites_all ON auth.users
      FOR SELECT TO control_plane_app_role USING (true);
  END IF;

  IF to_regclass('public.profiles') IS NOT NULL THEN
    GRANT USAGE ON SCHEMA public TO control_plane_app_role;
    GRANT SELECT ON public.profiles TO control_plane_app_role;
    DROP POLICY IF EXISTS control_plane_invites_all ON public.profiles;
    CREATE POLICY control_plane_invites_all ON public.profiles
      FOR SELECT TO control_plane_app_role USING (true);
  END IF;

  IF to_regclass('public.admin_audit') IS NOT NULL THEN
    GRANT SELECT, INSERT ON public.admin_audit TO control_plane_app_role;
  END IF;

  IF to_regclass('public.tenants') IS NOT NULL THEN
    GRANT SELECT ON public.tenants TO control_plane_app_role;
  END IF;

  IF to_regclass('public.tenant_members') IS NOT NULL THEN
    GRANT SELECT ON public.tenant_members TO control_plane_app_role;
  END IF;
END
$$;

COMMIT;
