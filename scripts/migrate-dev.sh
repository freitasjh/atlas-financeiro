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
  psql "$url" -v ON_ERROR_STOP=1 -f "$file" >/dev/null
  echo "[migrate] OK: $label"
}

apply "$ROOT/backend/migrations/001_cliente_auth.sql" "$CLIENTE_DATABASE_URL" "001_cliente_auth.sql"
apply "$ROOT/backend/migrations/002_cliente_categories.sql" "$CLIENTE_DATABASE_URL" "002_cliente_categories.sql"
apply "$ROOT/backend/migrations/003_cliente_accounts.sql" "$CLIENTE_DATABASE_URL" "003_cliente_accounts.sql"

echo "[migrate] migrations aplicadas."

# seed de usuários default (cliente.credenciais)
echo "[migrate] rodando seed de usuários default..."
node "$ROOT/scripts/seed-dev.mjs"
