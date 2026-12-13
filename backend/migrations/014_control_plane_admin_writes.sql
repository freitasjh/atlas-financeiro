-- 014_control_plane_admin_writes.sql — ADR-001 writes-borda (RF-05), reserva B transacional.
--
-- Spike S-W1 (RF-01) executado em PG local de staging em 2026-12-13 provou:
-- com grants mínimos concedidos ao papel da app e policies por tabela para
-- o papel, 1 override e 1 repair rodam sob `SET LOCAL ROLE
-- control_plane_app_role` com papel efetivo conferido, GUCs legadas
-- aceitas pela guarda `tenants_write_guard`, espelho atualizando `tenants`
-- e linhas de auditoria explícitas (ator do adapter) + de trigger (ator
-- nulo declarado, DV-04). Sem essa lista, o papel não enxerga as linhas
-- (RLS das tabelas legadas não tem policy para o papel da app).
--
-- Esta migration é aditiva e idempotente. Ela contém SOMENTE:
--   1) grants mínimos de escrita/leitura por tabela tocada pelas 4 escritas;
--   2) policies `control_plane_writes_all` para o papel da app nas mesmas
--      tabelas, no comando mínimo de cada grant (FOR ALL onde há escrita;
--      FOR SELECT onde o papel só lê: tenants, plan_catalog e
--      contract_acceptances — o v1 nunca insere aceite, pois
--      `p_contract_version` ficou fora) — o guard do control-plane é a
--      autorização; o papel é mecanismo de execução, nunca fonte de identidade.
-- Nenhuma função nova (reserva B: SQL parametrizado no adapter TS), nenhum
-- `ALTER ROLE`, nenhuma mudança de atributo de papel, nenhum dado.
--
-- Blocos guardados por `to_regclass`: na topologia local separada (banco do
-- control-plane sem o catálogo legado), a migration é no-op efetivo, como
-- a 013 — os grants/policies de staging local vivem na fixture do IT.
-- Em topologia unificada (mesmo banco), aplica sobre as tabelas presentes.
-- Concessão em staging/produção é ato de ops (E2 aberto): nenhum grant de
-- produção é afirmado por esta fatia. Migrations legadas intactas.
BEGIN;

DO $$
BEGIN
  IF to_regclass('public.tenant_subscriptions') IS NOT NULL THEN
    GRANT USAGE ON SCHEMA public TO control_plane_app_role;
    GRANT SELECT, UPDATE, INSERT ON public.tenant_subscriptions TO control_plane_app_role;
    DROP POLICY IF EXISTS control_plane_writes_all ON public.tenant_subscriptions;
    CREATE POLICY control_plane_writes_all ON public.tenant_subscriptions
      FOR ALL TO control_plane_app_role USING (true) WITH CHECK (true);
  END IF;

  IF to_regclass('public.tenants') IS NOT NULL THEN
    GRANT SELECT ON public.tenants TO control_plane_app_role;
    DROP POLICY IF EXISTS control_plane_writes_all ON public.tenants;
    CREATE POLICY control_plane_writes_all ON public.tenants
      FOR SELECT TO control_plane_app_role USING (true);
  END IF;

  IF to_regclass('public.tenant_members') IS NOT NULL THEN
    GRANT SELECT, INSERT ON public.tenant_members TO control_plane_app_role;
    DROP POLICY IF EXISTS control_plane_writes_all ON public.tenant_members;
    CREATE POLICY control_plane_writes_all ON public.tenant_members
      FOR ALL TO control_plane_app_role USING (true) WITH CHECK (true);
  END IF;

  IF to_regclass('public.contract_acceptances') IS NOT NULL THEN
    GRANT SELECT ON public.contract_acceptances TO control_plane_app_role;
    DROP POLICY IF EXISTS control_plane_writes_all ON public.contract_acceptances;
    CREATE POLICY control_plane_writes_all ON public.contract_acceptances
      FOR SELECT TO control_plane_app_role USING (true);
  END IF;

  IF to_regclass('public.admin_audit') IS NOT NULL THEN
    GRANT SELECT, INSERT ON public.admin_audit TO control_plane_app_role;
    DROP POLICY IF EXISTS control_plane_writes_all ON public.admin_audit;
    CREATE POLICY control_plane_writes_all ON public.admin_audit
      FOR ALL TO control_plane_app_role USING (true) WITH CHECK (true);
  END IF;

  IF to_regclass('public.plan_catalog') IS NOT NULL THEN
    GRANT SELECT ON public.plan_catalog TO control_plane_app_role;
    DROP POLICY IF EXISTS control_plane_writes_all ON public.plan_catalog;
    CREATE POLICY control_plane_writes_all ON public.plan_catalog
      FOR SELECT TO control_plane_app_role USING (true);
  END IF;

  IF to_regclass('private.plan_quota_overrides') IS NOT NULL THEN
    GRANT USAGE ON SCHEMA private TO control_plane_app_role;
    GRANT INSERT, SELECT ON private.plan_quota_overrides TO control_plane_app_role;
    DROP POLICY IF EXISTS control_plane_writes_all ON private.plan_quota_overrides;
    CREATE POLICY control_plane_writes_all ON private.plan_quota_overrides
      FOR ALL TO control_plane_app_role USING (true) WITH CHECK (true);
  END IF;
END
$$;

COMMIT;
