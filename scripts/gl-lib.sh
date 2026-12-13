#!/usr/bin/env bash
# Shared helpers for GarageLedger backup / verify / restore / safe-start.
# Never target Auction ETL (5544). Live operator DB is Compose project garageledger on 5545.

set -euo pipefail

GL_COMPOSE_PROJECT="${GL_COMPOSE_PROJECT:-garageledger}"
GL_DB_SERVICE="${GL_DB_SERVICE:-db}"
GL_EXPECTED_PORT="${GL_EXPECTED_PORT:-5545}"
GL_FORBIDDEN_PORT="${GL_FORBIDDEN_PORT:-5544}"
GL_EXPECTED_DB="${GL_EXPECTED_DB:-garageledger}"
GL_EXPECTED_USER="${GL_EXPECTED_USER:-garageledger}"
GL_EXPECTED_CONTAINER="${GL_EXPECTED_CONTAINER:-garageledger-db-1}"
GL_BACKUP_ROOT="${GL_BACKUP_ROOT:-/Users/tom/GarageLedger-Backups}"

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

gl_die() {
  echo "❌ $*" >&2
  exit 1
}

gl_info() {
  echo "▸ $*"
}

gl_compose() {
  docker compose -p "$GL_COMPOSE_PROJECT" "$@"
}

gl_psql() {
  # docker compose can mask failures if not checked; require explicit success.
  if ! gl_compose exec -T "$GL_DB_SERVICE" \
    psql -v ON_ERROR_STOP=1 -U "$GL_EXPECTED_USER" -d "$GL_EXPECTED_DB" "$@"; then
    gl_die "psql failed (compose project=$GL_COMPOSE_PROJECT db=$GL_EXPECTED_DB)"
  fi
}

gl_psql_at() {
  # Query against an arbitrary host:port (restore rehearsal).
  local host="$1" port="$2" user="$3" db="$4"
  shift 4
  PGPASSWORD="${GL_DB_PASSWORD:-${PGPASSWORD:-}}" \
    psql -h "$host" -p "$port" -U "$user" -d "$db" -v ON_ERROR_STOP=1 "$@"
}

gl_require_tools() {
  command -v docker >/dev/null 2>&1 || gl_die "docker is required"
  command -v sha256sum >/dev/null 2>&1 || command -v shasum >/dev/null 2>&1 || gl_die "sha256sum or shasum required"
  command -v python3 >/dev/null 2>&1 || gl_die "python3 is required"
}

gl_sha256_file() {
  local f="$1"
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$f" | awk '{print $1}'
  else
    shasum -a 256 "$f" | awk '{print $1}'
  fi
}

gl_validate_live_identity() {
  # Hard refusals
  if [[ "$GL_EXPECTED_PORT" == "$GL_FORBIDDEN_PORT" ]]; then
    gl_die "Refusing: configured port is Auction ETL ($GL_FORBIDDEN_PORT)"
  fi
  if [[ "${GL_DB_PORT:-}" == "$GL_FORBIDDEN_PORT" ]]; then
    gl_die "Refusing: GL_DB_PORT=$GL_FORBIDDEN_PORT (Auction ETL). Use $GL_EXPECTED_PORT."
  fi

  docker inspect "$GL_EXPECTED_CONTAINER" >/dev/null 2>&1 \
    || gl_die "Container $GL_EXPECTED_CONTAINER not found (Compose project $GL_COMPOSE_PROJECT)"

  local mapped
  mapped="$(gl_compose port "$GL_DB_SERVICE" 5432 2>/dev/null | head -1 || true)"
  [[ "$mapped" == *":${GL_EXPECTED_PORT}" ]] \
    || gl_die "Compose port map is '$mapped'; expected host port $GL_EXPECTED_PORT (not $GL_FORBIDDEN_PORT)"

  local host_bindings
  host_bindings="$(docker inspect "$GL_EXPECTED_CONTAINER" --format '{{json .HostConfig.PortBindings}}')"
  echo "$host_bindings" | grep -q "\"HostPort\":\"${GL_EXPECTED_PORT}\"" \
    || gl_die "Container port bindings do not include $GL_EXPECTED_PORT: $host_bindings"
  echo "$host_bindings" | grep -q "\"HostPort\":\"${GL_FORBIDDEN_PORT}\"" \
    && gl_die "Container unexpectedly bound to forbidden port $GL_FORBIDDEN_PORT"

  local dbname
  dbname="$(gl_psql -Atc 'SELECT current_database()')"
  [[ "$dbname" == "$GL_EXPECTED_DB" ]] || gl_die "current_database()=$dbname expected $GL_EXPECTED_DB"

  local pgport
  pgport="$(gl_psql -Atc "SELECT COALESCE(inet_server_port()::text, 'unix')")"
  gl_info "Identity OK: container=$GL_EXPECTED_CONTAINER host_port=$GL_EXPECTED_PORT db=$dbname server_port=$pgport"
}

gl_workspace_fingerprints() {
  gl_psql -Atc \
    "SELECT id||E'\t'||revision::text||E'\t'||md5(state::text)
     FROM workspaces
     WHERE id IN ('personal-garage','validation-rc1-276','local')
     ORDER BY 1"
}

gl_assert_freeze_fingerprints() {
  local expected_pg="${1:-ddf625a5c3b2eafa2e465c47b71f7257}"
  local expected_val="${2:-14e8effc7c8991f36360576e10a63d6e}"
  local expected_local="${3:-2f6052dd71a6f37a0962502b50ca8cd3}"
  local rows
  rows="$(gl_workspace_fingerprints)"
  echo "$rows" | grep -qx "personal-garage	4	${expected_pg}" \
    || gl_die "personal-garage freeze mismatch:
$rows"
  echo "$rows" | grep -qx "validation-rc1-276	9	${expected_val}" \
    || gl_die "validation-rc1-276 freeze mismatch:
$rows"
  echo "$rows" | grep -qx "local	1	${expected_local}" \
    || gl_die "local freeze mismatch:
$rows"
  gl_info "Freeze fingerprints match cutover runbook (4/9/1)"
}

# --- Isolated acceptance Postgres (5556) — Stage G EVO recovery / rehearsal ---
# The port is fixed: these helpers never address live 5545 or Auction ETL 5544.
GL_ISOLATED_PORT=5556
GL_ISOLATED_CONTAINER="${GL_ISOLATED_CONTAINER:-gl-ci-accept-pg}"
GL_ISOLATED_ENV_FILE="${GL_ISOLATED_ENV_FILE:-/Users/tom/GarageLedger-Backups/ops/isolated-accept-stack.env}"
GL_REHEARSAL_DB_PREFIX="gl_restore_rehearsal_"

gl_isolated_validate() {
  docker inspect "$GL_ISOLATED_CONTAINER" >/dev/null 2>&1 \
    || gl_die "Isolated container $GL_ISOLATED_CONTAINER not found"
  local bindings
  bindings="$(docker inspect "$GL_ISOLATED_CONTAINER" --format '{{json .HostConfig.PortBindings}}')"
  echo "$bindings" | grep -q "\"HostPort\":\"${GL_ISOLATED_PORT}\"" \
    || gl_die "$GL_ISOLATED_CONTAINER is not bound to $GL_ISOLATED_PORT: $bindings"
  for forbidden in "$GL_EXPECTED_PORT" "$GL_FORBIDDEN_PORT"; do
    echo "$bindings" | grep -q "\"HostPort\":\"${forbidden}\"" \
      && gl_die "$GL_ISOLATED_CONTAINER unexpectedly bound to $forbidden"
  done
  docker exec "$GL_ISOLATED_CONTAINER" pg_isready -U garageledger -d garageledger >/dev/null 2>&1 \
    || gl_die "Isolated Postgres on $GL_ISOLATED_PORT is not ready"
  gl_info "Isolated identity OK: container=$GL_ISOLATED_CONTAINER host_port=$GL_ISOLATED_PORT"
}

gl_isolated_load_env() {
  [[ -f "$GL_ISOLATED_ENV_FILE" ]] || gl_die "Missing isolated env file: $GL_ISOLATED_ENV_FILE"
  set -a
  # shellcheck disable=SC1090
  source "$GL_ISOLATED_ENV_FILE"
  set +a
  [[ -n "${GL_DB_PASSWORD:-}" ]] || gl_die "GL_DB_PASSWORD missing from $GL_ISOLATED_ENV_FILE"
  export GL_DB_PORT="$GL_ISOLATED_PORT" GL_DB_HOST=127.0.0.1 GL_DB_USER=garageledger GL_DB_NAME=garageledger
}

gl_isolated_psql() {
  local db="$1"
  shift
  docker exec -i "$GL_ISOLATED_CONTAINER" psql -v ON_ERROR_STOP=1 -U garageledger -d "$db" "$@"
}

gl_require_rehearsal_db() {
  [[ "$1" =~ ^${GL_REHEARSAL_DB_PREFIX}[a-z0-9_]+$ ]] || gl_die "Refusing non-rehearsal database name: $1"
}

gl_rehearsal_db_create() {
  gl_require_rehearsal_db "$1"
  gl_isolated_psql postgres -qc "CREATE DATABASE \"$1\" OWNER garageledger" >/dev/null
}

gl_rehearsal_db_drop() {
  gl_require_rehearsal_db "$1"
  gl_isolated_psql postgres -qc "DROP DATABASE IF EXISTS \"$1\" WITH (FORCE)" >/dev/null
}
