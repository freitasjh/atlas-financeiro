#!/usr/bin/env bash
# migrate-dev.sh — aplica migrations SQL do backend Nest no Postgres compartilhado (55432).
# Uso: ./scripts/migrate-dev.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="$ROOT/.env.local"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "ERRO: .env.local não encontrado." >&2; exit 1
fi
set -a; source "$ENV_FILE"; set +a

if ! command -v psql >/dev/null 2>&1; then
  echo "ERRO: psql não encontrado. Instale postgresql-client." >&2; exit 1
fi

apply() {
  local file="$1" url="$2" label="$3"
  echo "[migrate] aplicando $label em $url"
  # remove BEGIN/COMMIT externos para rodar como script único
  if psql "$url" -v ON_ERROR_STOP=1 -f "$file" >/dev/null 2>/tmp/migrate-dev-err.log; then
    echo "[migrate] OK: $label"
    return 0
  fi
  # A assert da 004 e ponto-no-tempo (12 colunas). Se a 007 ja evoluiu a
  # tabela (split_group_id presente), a falha da assert e esperada.
  if [[ "$label" == "004_cliente_transactions.sql" ]] \
    && grep -q "schema divergente" /tmp/migrate-dev-err.log \
    && psql "$url" -Atc "SELECT 1 FROM information_schema.columns WHERE table_schema='cliente' AND table_name='transactions' AND column_name='split_group_id'" | grep -q 1; then
    echo "[migrate] OK (evoluida pela 007): $label"
    return 0
  fi
  cat /tmp/migrate-dev-err.log >&2
  return 1
}

for migration in "$ROOT"/backend/migrations/*.sql; do
  name="$(basename "$migration")"
  # 012 é do control-plane: schema/role próprios, nunca no banco do cliente.
  if [[ "$name" == "012_control_plane_auth.sql" ]]; then
    continue
  fi
  apply "$migration" "$CLIENTE_DATABASE_URL" "$name"
done

if [[ -n "${CONTROL_PLANE_DATABASE_URL:-}" ]]; then
  apply "$ROOT/backend/migrations/012_control_plane_auth.sql" "$CONTROL_PLANE_DATABASE_URL" "012_control_plane_auth.sql (control-plane)"
else
  echo "[migrate] AVISO: CONTROL_PLANE_DATABASE_URL ausente; 012_control_plane_auth.sql não aplicada."
fi

echo "[migrate] migrations aplicadas."

# D1 — sync do guard de teste: registra o hash atual (stripOuterTransaction+sha256,
# cf. backend/apps/cliente/test/support/migrate.ts) de cada migration em
# cliente.__test_migrations para que o próximo test:run seja no-op.
echo "[migrate] sincronizando guard de teste..."
node "$ROOT/scripts/sync-test-guard.mjs"

# seed de usuários default (cliente.credenciais)
echo "[migrate] rodando seed de usuários default..."
node "$ROOT/scripts/seed-dev.mjs"
