# Golden R1 (D-02) — BLOQUEADO

- Data: 2026-12-05 · fatia `dashboard-kpis-nest/01-kpis-borda` · BACKEND.
- Situação: **BLOQUEADO**. Não existe fixture ou baseline reproduzível localizado para o golden R1.
- Consequência: M4 permanece sem número; nenhuma afirmação de divergência zero entre as fórmulas SQL de `0085_dashboard_kpis_rpc.sql:62-131` e a reimplementação Drizzle é feita nesta entrega.
- Dono da decisão: humano/QA, conforme `PRD.md:212` e `ADR.md:165`. Quando a fixture existir, comparar K1/K2/K3/K5 e `mtd_current`/`mtd_previous` em cêntimos com o mesmo mês e `as_of`.
- Escopo desta fatia: endpoint `GET /dashboard/kpis`, contrato v1 aditivo, fórmulas e isolamento local (E1). Nenhuma afirmação de isolamento em produção; E2 permanece aberto.
