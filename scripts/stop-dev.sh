#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
for name in backend frontend; do
  pidfile="$ROOT/.dev-$name.pid"
  if [[ -f "$pidfile" ]]; then
    pid="$(cat "$pidfile")"
    if kill -0 "$pid" 2>/dev/null; then
      kill "$pid" 2>/dev/null || true
      echo "Parado $name (PID $pid)"
    fi
    rm -f "$pidfile"
  fi
done
# Postgres compartilhado: não derruba por padrão (outros projetos podem usar).
echo "Postgres compartilhado mantido rodando em 127.0.0.1:55432."
echo "Para derrubar: cd /opt/programas/docker/postgresql && docker compose down"
