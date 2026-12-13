-- 013_control_plane_admin_reads.sql — ADR-001 reads-borda (RF-03), reserva TS.
--
-- Spike S1 (RF-01) executado em staging local em 2026-12-10 refutou P-R1:
-- a conexão do control-plane enxerga apenas o schema `control_plane`
-- (public.tenants e auth.users não existem nesse banco; o catálogo legado
-- vive no banco Supabase local, em outro listener). Pelo ADR §4 linha 7,
-- o ramo cópia SQL está descartado SEM novo HITL e vale a reserva TS no
-- adapter do módulo `admin-reads` (SQL parametrizado com a mesma matriz
-- de paridade §3.1, trilha `admin_audit` gravada pelo adapter com o ator
-- do token). Nenhuma função é criada aqui; esta migration é aditiva e
-- no-op intencional, para o runner do control-plane não ver lacuna entre
-- 012 e futuras migrations.
--
-- Nenhum backfill, nenhum dado, nenhum grant novo. Migrations legadas
-- (`supabase/migrations/**`, `backend/migrations/001..012`) intactas.
BEGIN;

COMMIT;
