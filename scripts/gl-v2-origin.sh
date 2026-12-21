#!/usr/bin/env bash
# GarageLedger v2 origin: production UI + TLS HTTP/2 and HTTP/3 on 8444.
# API upstream 8792 talks to isolated Postgres 5556.
# Does not stop or replace 5191 / 8791. Never 5545 or 5544.
#
# Usage:
#   ./scripts/gl-v2-origin.sh ensure|status|stop
#
set -euo pipefail

export PATH="/usr/sbin:/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin:${PATH:-}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
# shellcheck source=gl-lib.sh
source "$SCRIPT_DIR/gl-lib.sh"

V2_PORT="${GL_V2_PORT:-8444}"
V2_API_PORT="${GL_V2_API_PORT:-8792}"
FORBIDDEN_PORTS=(5191 8791 5545 5544 8501 8521 5556)
TLS_DIR="${GL_V2_TLS_DIR:-$GL_BACKUP_ROOT/ops/v2-tls}"
CERT="$TLS_DIR/gl-v2-cert.pem"
KEY="$TLS_DIR/gl-v2-key.pem"
RUN_DIR="${GL_V2_RUN_DIR:-/Users/tom/Library/Application Support/GarageLedger}"
LOG_DIR="${GL_V2_LOG_DIR:-/Users/tom/Library/Logs/GarageLedger}"
API_PID_FILE="$RUN_DIR/v2-api-8792.pid"
API_CODE_FILE="$RUN_DIR/v2-api-8792.code"
CADDY_PID_FILE="$RUN_DIR/v2-caddy-8444.pid"
API_LOG="$LOG_DIR/v2-api-8792.log"
CADDY_LOG="$LOG_DIR/v2-caddy-8444.log"
DIST="$REPO_ROOT/dist"

mkdir -p "$RUN_DIR" "$LOG_DIR" "$TLS_DIR"
chmod 700 "$TLS_DIR"

die() { echo "ERROR: $*" >&2; exit 1; }

for p in "${FORBIDDEN_PORTS[@]}"; do
  [[ "$V2_PORT" != "$p" && "$V2_API_PORT" != "$p" ]] || die "refusing forbidden port in v2 origin"
done

need_caddy() {
  command -v caddy >/dev/null 2>&1 || die "caddy is required for the v2 HTTPS origin"
}

cert_is_mkcert() {
  [[ -s "$CERT" && -s "$KEY" ]] || return 1
  openssl x509 -in "$CERT" -noout -issuer 2>/dev/null | grep -q 'mkcert'
}

ensure_tls() {
  if command -v mkcert >/dev/null 2>&1; then
    if cert_is_mkcert; then
      return 0
    fi
    mkcert -cert-file "$CERT" -key-file "$KEY" 127.0.0.1 localhost
    chmod 600 "$KEY"
    chmod 644 "$CERT"
    return 0
  fi
  if [[ -s "$CERT" && -s "$KEY" ]]; then
    return 0
  fi
  command -v openssl >/dev/null 2>&1 || die "openssl is required to create local v2 TLS files"
  openssl req -x509 -newkey rsa:2048 -sha256 -days 30 -nodes \
    -keyout "$KEY" -out "$CERT" \
    -subj '/CN=127.0.0.1' \
    -addext 'subjectAltName=IP:127.0.0.1,DNS:localhost' >/dev/null 2>&1
  chmod 600 "$KEY"
  chmod 644 "$CERT"
}

build_ui() {
  cd "$REPO_ROOT"
  VITE_GL_API_URL= npm run build
  [[ -f "$DIST/index.html" ]] || die "production build missing $DIST/index.html"
  grep -q '/assets/' "$DIST/index.html" || die "production index.html is not a hashed asset build"
  if grep -q '/@vite/client' "$DIST/index.html"; then
    die "production index.html still references the Vite dev client"
  fi
}

api_healthy() {
  curl -sf "http://127.0.0.1:${V2_API_PORT}/health" >/dev/null 2>&1
}

api_code_id() {
  (
    cd "$REPO_ROOT"
    find server src -type f \( -name '*.mjs' -o -name '*.js' \) | LC_ALL=C sort | while IFS= read -r file; do
      shasum -a 256 "$file"
    done | shasum -a 256 | awk '{print $1}'
  )
}

api_is_stale() {
  local current recorded
  current="$(api_code_id)"
  recorded="$(cat "$API_CODE_FILE" 2>/dev/null || true)"
  [[ -n "$current" && "$current" != "$recorded" ]]
}

origin_healthy() {
  curl -skf "https://127.0.0.1:${V2_PORT}/health" >/dev/null 2>&1
}

start_api() {
  gl_isolated_validate
  gl_isolated_load_env
  export GL_API_PORT="$V2_API_PORT"
  export GL_API_BIND=127.0.0.1
  export GL_ALLOWED_ORIGINS="https://127.0.0.1:${V2_PORT},https://localhost:${V2_PORT}"
  export GL_PERSONAL_STORE="${GL_PERSONAL_STORE:-jsonb}"
  export GL_AUTH_MODE="${GL_AUTH_MODE:-local_account}"
  # local_account is loopback development. HTTPS still requires Secure cookies.
  export GL_ENV=development
  export GL_COOKIE_SECURE=true
  export GL_DEV_TOOLS=false
  cd "$REPO_ROOT"
  nohup node server/local.mjs >>"$API_LOG" 2>&1 &
  echo $! >"$API_PID_FILE"
  for _ in $(seq 1 40); do
    if api_healthy; then
      api_code_id >"$API_CODE_FILE"
      return 0
    fi
    sleep 0.25
  done
  die "v2 API failed to become healthy on :$V2_API_PORT — see $API_LOG"
}

stop_api() {
  stop_pidfile "$API_PID_FILE"
  local pids
  pids="$(lsof -nP -iTCP:"$V2_API_PORT" -sTCP:LISTEN -t 2>/dev/null || true)"
  if [[ -n "$pids" ]]; then
    # Only the v2 API port. Never 8791 / 5191.
    kill $pids 2>/dev/null || true
    sleep 0.4
    kill -9 $pids 2>/dev/null || true
  fi
  rm -f "$API_CODE_FILE"
}

start_caddy() {
  need_caddy
  ensure_tls
  export GL_V2_PORT="$V2_PORT"
  export GL_V2_API_PORT="$V2_API_PORT"
  export GL_V2_CERT="$CERT"
  export GL_V2_KEY="$KEY"
  export GL_V2_DIST="$DIST"
  nohup caddy run --config "$REPO_ROOT/infra/Caddyfile.v2" --adapter caddyfile >>"$CADDY_LOG" 2>&1 &
  echo $! >"$CADDY_PID_FILE"
  for _ in $(seq 1 40); do
    origin_healthy && return 0
    sleep 0.25
  done
  die "v2 Caddy failed to become healthy on :$V2_PORT — see $CADDY_LOG"
}

stop_pidfile() {
  local file="$1"
  if [[ -f "$file" ]]; then
    local pid
    pid="$(cat "$file" || true)"
    if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then
      kill "$pid" 2>/dev/null || true
      sleep 0.4
      kill -9 "$pid" 2>/dev/null || true
    fi
    rm -f "$file"
  fi
}

cmd_status() {
  local api='DOWN' origin='DOWN'
  api_healthy && api="up:$V2_API_PORT"
  origin_healthy && origin="up:$V2_PORT"
  echo "v2_origin api=$api https=$origin dist=$DIST"
  echo "v1_kept ui_5191=$(curl -sf -o /dev/null -w '%{http_code}' http://127.0.0.1:5191/ || echo down) api_8791=$(curl -sf -o /dev/null -w '%{http_code}' http://127.0.0.1:8791/health || echo down)"
}

cmd_ensure() {
  need_caddy
  gl_require_tools
  if ! api_healthy || api_is_stale; then
    stop_api
    start_api
  fi
  build_ui
  if origin_healthy; then
    # Rebuild may have replaced hashed assets; restart Caddy so it serves the new dist.
    stop_pidfile "$CADDY_PID_FILE"
  fi
  start_caddy
  cmd_status
  echo "Open https://127.0.0.1:${V2_PORT}"
}

cmd_stop() {
  stop_pidfile "$CADDY_PID_FILE"
  stop_api
  cmd_status
}

case "${1:-}" in
  ensure|up|start) cmd_ensure ;;
  status) cmd_status ;;
  stop) cmd_stop ;;
  *) echo "Usage: $0 ensure|status|stop" >&2; exit 2 ;;
esac
