#!/usr/bin/env bash
# start-dev.sh — sobe Postgres compartilhado + backend Nest + frontend Vite.
# Uso: ./scripts/start-dev.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
COMPOSE_DIR="/opt/programas/docker/postgresql"
COMPOSE_FILE="$COMPOSE_DIR/docker-compose.yml"

log() { printf '\n\033[1;34m[dev]\033[0m %s\n' "$*"; }
err() { printf '\n\033[1;31m[dev][ERRO]\033[0m %s\n' "$*" >&2; }

# 1. Docker disponível
if ! command -v docker >/dev/null 2>&1; then
  err "docker não encontrado. Instale o Docker antes de continuar."
  exit 1
fi
if ! docker info >/dev/null 2>&1; then
  err "daemon do Docker não está rodando. Inicie o serviço (systemctl start docker) e tente de novo."
  exit 1
fi
log "Docker OK."

# 2. Subir Postgres compartilhado
if [[ ! -f "$COMPOSE_FILE" ]]; then
  err "compose não encontrado em $COMPOSE_FILE"
  exit 1
fi
log "Subindo Postgres compartilhado (porta 55432)..."
docker compose -f "$COMPOSE_FILE" up -d

# 3. Aguardar healthcheck
log "Aguardando Postgres ficar healthy..."
for i in $(seq 1 60); do
  status="$(docker inspect --format='{{.State.Health.Status}}' shared-postgres-dev 2>/dev/null || echo 'starting')"
  if [[ "$status" == "healthy" ]]; then
    log "Postgres healthy."
    break
  fi
  sleep 2
  if [[ $i -eq 60 ]]; then
    err "Postgres não ficou healthy em 120s. Verifique: docker logs shared-postgres-dev"
    exit 1
  fi
done

# 4. Carregar .env.local
if [[ -f "$ROOT/.env.local" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "$ROOT/.env.local"
  set +a
  log "Variáveis de .env.local carregadas."
else
  err ".env.local não encontrado. Copie .env.example e preencha."
  exit 1
fi

# 5. Aplicar migrations do Nest (cliente) + seed de usuários default
log "Aplicando migrations do backend Nest..."
"$ROOT/scripts/migrate-dev.sh"

# 6. Iniciar backend em background
log "Iniciando backend Nest (cliente :3001)..."
cd "$ROOT/backend"
npm run start:dev:cliente > "$ROOT/.dev-backend.log" 2>&1 &
BACKEND_PID=$!
echo $BACKEND_PID > "$ROOT/.dev-backend.pid"

# 7. Iniciar frontend em background
log "Iniciando frontend Vite (:5173)..."
cd "$ROOT"
npm run dev > "$ROOT/.dev-frontend.log" 2>&1 &
FRONTEND_PID=$!
echo $FRONTEND_PID > "$ROOT/.dev-frontend.pid"

log "Ambiente de dev iniciado."
log "Backend PID: $BACKEND_PID  (log: .dev-backend.log)"
log "Frontend PID: $FRONTEND_PID (log: .dev-frontend.log)"
log "Postgres: 127.0.0.1:55432"
log "Para parar: ./scripts/stop-dev.sh"
