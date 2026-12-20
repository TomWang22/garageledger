#!/usr/bin/env bash
# Durable isolated acceptance stack: UI 5191 · API 8791 · Postgres 5556.
# NEVER targets live GarageLedger 5545 or Auction ETL 5544.
# Designed to survive agent session death via launchd KeepAlive.
#
# Usage:
#   gl-isolated-accept-stack.sh ensure|status|stop|supervisor
#
set -euo pipefail

# launchd's default PATH omits /usr/sbin, so `lsof` is missing and every port
# looks DOWN. That made the supervisor restart a healthy UI/API every 15s.
export PATH="/usr/sbin:/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin:${PATH:-}"

UI_PORT=5191
API_PORT=8791
DB_PORT=5556
FORBIDDEN_LIVE=5545
FORBIDDEN_ETL=5544

REPO_ROOT="${GL_ISOLATED_REPO_ROOT:-/Users/tom/garageledger-rc}"
ENV_FILE="${GL_ISOLATED_ENV_FILE:-/Users/tom/GarageLedger-Backups/ops/isolated-accept-stack.env}"
LOG_DIR="${GL_ISOLATED_LOG_DIR:-/Users/tom/Library/Logs/GarageLedger}"
RUN_DIR="${GL_ISOLATED_RUN_DIR:-/Users/tom/Library/Application Support/GarageLedger}"
API_LOG="$LOG_DIR/isolated-api-8791.log"
UI_LOG="$LOG_DIR/isolated-ui-5191.log"
SUPERVISOR_LOG="$LOG_DIR/isolated-supervisor.log"
API_PID_FILE="$RUN_DIR/isolated-api-8791.pid"
UI_PID_FILE="$RUN_DIR/isolated-ui-5191.pid"
DB_CONTAINER="${GL_ISOLATED_DB_CONTAINER:-gl-ci-accept-pg}"

mkdir -p "$LOG_DIR" "$RUN_DIR"

ts() { date -Iseconds; }
log() { echo "$(ts) $*" | tee -a "$SUPERVISOR_LOG" >&2; }

die() {
  log "ERROR: $*"
  exit 1
}

port_pids() {
  if command -v lsof >/dev/null 2>&1; then
    lsof -nP -iTCP:"$1" -sTCP:LISTEN -t 2>/dev/null || true
    return 0
  fi
  # Fallback when lsof is unavailable: TCP connect probe has no PID list.
  if nc -z 127.0.0.1 "$1" >/dev/null 2>&1; then
    echo "unknown"
  fi
}

port_listening() {
  local pids
  pids="$(port_pids "$1")"
  if [[ -n "$pids" ]]; then
    return 0
  fi
  nc -z 127.0.0.1 "$1" >/dev/null 2>&1
}

assert_safe_ports() {
  [[ "$UI_PORT" != "$FORBIDDEN_LIVE" && "$UI_PORT" != "$FORBIDDEN_ETL" ]] || die "refusing unsafe UI port"
  [[ "$API_PORT" != "$FORBIDDEN_LIVE" && "$API_PORT" != "$FORBIDDEN_ETL" ]] || die "refusing unsafe API port"
  [[ "$DB_PORT" != "$FORBIDDEN_LIVE" && "$DB_PORT" != "$FORBIDDEN_ETL" ]] || die "refusing unsafe DB port"
  [[ "$DB_PORT" == "5556" ]] || die "isolated stack must use DB 5556 (got $DB_PORT)"
}

load_env() {
  [[ -f "$ENV_FILE" ]] || die "missing env file: $ENV_FILE"
  set -a
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  set +a
  export GL_DB_PORT="$DB_PORT"
  export GL_API_PORT="$API_PORT"
  export GL_API_BIND=127.0.0.1
  export GL_ALLOWED_ORIGINS="http://127.0.0.1:${UI_PORT},http://localhost:${UI_PORT}"
  export VITE_GL_API_URL="http://127.0.0.1:${API_PORT}"
  export GL_PERSONAL_STORE="${GL_PERSONAL_STORE:-jsonb}"
  export GL_AUTH_MODE="${GL_AUTH_MODE:-local_account}"
  export GL_ENV="${GL_ENV:-development}"
  export GL_DEV_TOOLS="${GL_DEV_TOOLS:-false}"
  export GL_DB_HOST="${GL_DB_HOST:-127.0.0.1}"
  export GL_DB_NAME="${GL_DB_NAME:-garageledger}"
  export GL_DB_USER="${GL_DB_USER:-garageledger}"
}

db_ready() {
  docker exec "$DB_CONTAINER" pg_isready -U garageledger -d garageledger >/dev/null 2>&1
}

docker_ready() {
  docker info >/dev/null 2>&1
}

ensure_docker() {
  if docker_ready; then
    return 0
  fi
  if command -v colima >/dev/null 2>&1; then
    log "Docker unreachable — starting Colima (not restarting a running VM)"
    colima start >/dev/null
    for _ in $(seq 1 40); do
      docker_ready && return 0
      sleep 1
    done
  fi
  die "Docker is not reachable — start Colima, then re-run ensure"
}

ensure_db() {
  ensure_docker
  if db_ready; then
    return 0
  fi
  if docker ps -a --format '{{.Names}}' | grep -qx "$DB_CONTAINER"; then
    log "starting existing DB container $DB_CONTAINER"
    docker start "$DB_CONTAINER" >/dev/null
    for _ in $(seq 1 40); do
      db_ready && return 0
      sleep 1
    done
    die "DB container $DB_CONTAINER failed to become ready on :$DB_PORT"
  fi
  die "DB container $DB_CONTAINER missing — restore/create isolated 5556 before ensure (never use 5545/5544)"
}

start_api() {
  load_env
  [[ -d "$REPO_ROOT" ]] || die "repo root missing: $REPO_ROOT"
  cd "$REPO_ROOT"
  # Prefer direct node so --env-file=.env cannot silently retarget live 5545.
  # Existing process env from this script wins for GL_DB_PORT=5556.
  nohup node server/local.mjs >>"$API_LOG" 2>&1 &
  echo $! >"$API_PID_FILE"
  for _ in $(seq 1 30); do
    if curl -sf "http://127.0.0.1:${API_PORT}/health" >/dev/null 2>&1; then
      log "API up on :$API_PORT (pid $(cat "$API_PID_FILE"))"
      return 0
    fi
    sleep 0.5
  done
  die "API failed to become healthy on :$API_PORT — see $API_LOG"
}

start_ui() {
  load_env
  cd "$REPO_ROOT"
  nohup npm exec -- vite --host 127.0.0.1 --port "$UI_PORT" --strictPort >>"$UI_LOG" 2>&1 &
  echo $! >"$UI_PID_FILE"
  for _ in $(seq 1 40); do
    if curl -sf "http://127.0.0.1:${UI_PORT}/" >/dev/null 2>&1; then
      log "UI up on :$UI_PORT (pid $(cat "$UI_PID_FILE"))"
      return 0
    fi
    sleep 0.5
  done
  die "UI failed to become ready on :$UI_PORT — see $UI_LOG"
}

ensure_api() {
  if curl -sf "http://127.0.0.1:${API_PORT}/health" >/dev/null 2>&1; then
    return 0
  fi
  if port_listening "$API_PORT"; then
    log "API port :$API_PORT listening but unhealthy — leaving process (manual inspect)"
    return 0
  fi
  log "API down — starting on :$API_PORT (DB :$DB_PORT)"
  start_api
}

ensure_ui() {
  if curl -sf "http://127.0.0.1:${UI_PORT}/" >/dev/null 2>&1; then
    return 0
  fi
  if port_listening "$UI_PORT"; then
    log "UI port :$UI_PORT listening but not responding — leaving process (manual inspect)"
    return 0
  fi
  log "UI down — starting on :$UI_PORT"
  start_ui
}

cmd_ensure() {
  assert_safe_ports
  ensure_db
  # Refuse if something unexpected owns forbidden ports (informational)
  if ! port_listening "$FORBIDDEN_LIVE"; then
    log "note: live :$FORBIDDEN_LIVE not listening (Compose DB may still be up via docker)"
  fi
  ensure_api
  ensure_ui
  cmd_status
}

cmd_status() {
  local db_state api_state ui_state
  if db_ready; then db_state="up:$DB_CONTAINER"; else db_state="DOWN"; fi
  if curl -sf "http://127.0.0.1:${API_PORT}/health" >/dev/null 2>&1; then
    api_state="up:$(port_pids "$API_PORT" | tr '\n' ',' | sed 's/,$//')"
  elif port_listening "$API_PORT"; then
    api_state="LISTEN_UNHEALTHY"
  else
    api_state="DOWN"
  fi
  if curl -sf "http://127.0.0.1:${UI_PORT}/" >/dev/null 2>&1; then
    ui_state="up:$(port_pids "$UI_PORT" | tr '\n' ',' | sed 's/,$//')"
  elif port_listening "$UI_PORT"; then
    ui_state="LISTEN_UNHEALTHY"
  else
    ui_state="DOWN"
  fi
  echo "isolated_stack db=$db_state api_$API_PORT=$api_state ui_$UI_PORT=$ui_state repo=$REPO_ROOT"
  echo "live_${FORBIDDEN_LIVE}=$(port_listening "$FORBIDDEN_LIVE" && echo listen || echo no-listen) etl_${FORBIDDEN_ETL}=$(port_listening "$FORBIDDEN_ETL" && echo listen || echo no-listen)"
}

cmd_stop() {
  # Stop only isolated UI/API — never docker stop live/ETL, never touch 5545/5544.
  for port in "$UI_PORT" "$API_PORT"; do
    local pids
    pids="$(port_pids "$port")"
    if [[ -n "$pids" ]]; then
      log "stopping listeners on :$port ($pids)"
      # shellcheck disable=SC2086
      kill $pids 2>/dev/null || true
      sleep 1
      pids="$(port_pids "$port")"
      if [[ -n "$pids" ]]; then
        # shellcheck disable=SC2086
        kill -9 $pids 2>/dev/null || true
      fi
    fi
  done
  rm -f "$API_PID_FILE" "$UI_PID_FILE"
  cmd_status
}

cmd_supervisor() {
  assert_safe_ports
  log "supervisor start (KeepAlive loop) repo=$REPO_ROOT"
  while true; do
    if ! cmd_ensure >>"$SUPERVISOR_LOG" 2>&1; then
      log "ensure failed — will retry"
    fi
    sleep 15
  done
}

usage() {
  echo "Usage: $0 ensure|status|stop|supervisor" >&2
  exit 2
}

main() {
  local cmd="${1:-}"
  case "$cmd" in
    ensure) cmd_ensure ;;
    status) cmd_status ;;
    stop) cmd_stop ;;
    supervisor) cmd_supervisor ;;
    *) usage ;;
  esac
}

main "$@"
