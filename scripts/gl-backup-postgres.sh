#!/usr/bin/env bash
# GarageLedger isolated Postgres backup — one DB on host port 5556.
# Not the Record Platform 11-DB layout (5433–5443). Never 5545 or 5544.
#
# Usage:
#   ./scripts/gl-backup-postgres.sh
#
# Output: $GL_BACKUP_ROOT/pg-5556-YYYYMMDD-HHMMSS/
#   garageledger.dump, garageledger.sql.gz,
#   garageledger-extensions.tsv, -pg_settings.tsv, -table-counts.tsv, -schemas.tsv
#   manifest.txt
#
# Read-only against 5556. Does not stop the API/UI.

set -euo pipefail

export PATH="/usr/sbin:/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin:${PATH:-}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=gl-lib.sh
source "$SCRIPT_DIR/gl-lib.sh"

gl_require_tools

TS="${BACKUP_TIMESTAMP:-$(date +%Y%m%d-%H%M%S)}"
OUTDIR="${BACKUP_DIR:-$GL_BACKUP_ROOT}/pg-5556-$TS"
DB_PORT=5556
DB_NAME=garageledger
FORBIDDEN_LIVE=5545
FORBIDDEN_ETL=5544

[[ "$DB_PORT" != "$FORBIDDEN_LIVE" && "$DB_PORT" != "$FORBIDDEN_ETL" ]] || gl_die "refusing forbidden port $DB_PORT"
[[ "$GL_ISOLATED_PORT" == "5556" ]] || gl_die "isolated port helper is not 5556"

# Wake the existing container if it is stopped; never create a replacement DB.
if ! docker info >/dev/null 2>&1; then
  if command -v colima >/dev/null 2>&1; then
    gl_info "Docker unreachable — starting Colima"
    colima start >/dev/null
  fi
fi
docker info >/dev/null 2>&1 || gl_die "Docker is not reachable"
if ! docker exec "$GL_ISOLATED_CONTAINER" pg_isready -U garageledger -d garageledger >/dev/null 2>&1; then
  gl_info "Isolated DB not ready — starting existing container $GL_ISOLATED_CONTAINER"
  docker start "$GL_ISOLATED_CONTAINER" >/dev/null
  for _ in $(seq 1 40); do
    docker exec "$GL_ISOLATED_CONTAINER" pg_isready -U garageledger -d garageledger >/dev/null 2>&1 && break
    sleep 1
  done
fi

gl_isolated_validate
gl_isolated_load_env

umask 077
mkdir -p "$OUTDIR"
chmod 700 "$OUTDIR"
trap 'echo "❌ backup incomplete: $OUTDIR" >&2' ERR

gl_info "=== GarageLedger Postgres backup — 5556 / $DB_NAME ==="
gl_info "Output: $OUTDIR"

MANIFEST="$OUTDIR/manifest.txt"
{
  echo "GarageLedger Postgres backup — isolated 5556 — $TS"
  echo "Host: 127.0.0.1"
  echo "Port: $DB_PORT"
  echo "Database: $DB_NAME"
  echo "Container: $GL_ISOLATED_CONTAINER"
  echo "Started: $(date -Iseconds)"
  echo "Never targeted: 5545 5544"
  echo ""
} > "$MANIFEST"

gl_info "pg_dump -Fc"
docker exec "$GL_ISOLATED_CONTAINER" \
  pg_dump -U garageledger -d "$DB_NAME" -Fc --no-owner --no-acl > "$OUTDIR/garageledger.dump"
[[ -s "$OUTDIR/garageledger.dump" ]] || gl_die "empty custom dump"

gl_info "pg_dump plain | gzip"
docker exec "$GL_ISOLATED_CONTAINER" \
  pg_dump -U garageledger -d "$DB_NAME" -Fp --no-owner --no-acl | gzip -9 > "$OUTDIR/garageledger.sql.gz"
[[ -s "$OUTDIR/garageledger.sql.gz" ]] || gl_die "empty sql.gz"

gl_isolated_psql "$DB_NAME" -Atc "SELECT name||E'\t'||setting||E'\t'||source FROM pg_settings ORDER BY name" \
  > "$OUTDIR/garageledger-pg_settings.tsv"
gl_isolated_psql "$DB_NAME" -Atc "SELECT extname||E'\t'||extversion FROM pg_extension ORDER BY 1" \
  > "$OUTDIR/garageledger-extensions.tsv"
gl_isolated_psql "$DB_NAME" -Atc "SELECT schemaname||E'\t'||tablename FROM pg_tables WHERE schemaname NOT IN ('pg_catalog','information_schema') ORDER BY schemaname, tablename" \
  > "$OUTDIR/garageledger-schemas.tsv"
gl_isolated_psql "$DB_NAME" -Atc "SELECT schemaname||E'\t'||relname||E'\t'||n_live_tup FROM pg_stat_user_tables ORDER BY schemaname, relname" \
  > "$OUTDIR/garageledger-table-counts.tsv"

for f in garageledger.dump garageledger.sql.gz garageledger-pg_settings.tsv garageledger-extensions.tsv garageledger-schemas.tsv garageledger-table-counts.tsv; do
  [[ -s "$OUTDIR/$f" ]] || gl_die "missing or empty $f"
done

echo "ok 5556-garageledger db=$DB_NAME garageledger.dump garageledger.sql.gz" >> "$MANIFEST"
echo "Finished: $(date -Iseconds)" >> "$MANIFEST"

(
  cd "$OUTDIR"
  find . -type f ! -name 'CHECKSUMS.sha256' -print0 | sort -z | xargs -0 shasum -a 256
) > "$OUTDIR/CHECKSUMS.sha256"
chmod -R go-rwx "$OUTDIR"
trap - ERR

echo ""
echo "✅ Backup complete: $OUTDIR"
echo "   Dump: $(wc -c < "$OUTDIR/garageledger.dump" | tr -d ' ') bytes"
echo "   Wake/boot: ./scripts/gl-boot.sh"
echo "   Restore (destructive, 5556 only): GL_RESTORE_CONFIRM=restore-5556 ./scripts/gl-restore-postgres.sh \"$OUTDIR\""
echo "   Live 5545 and Auction ETL 5544 were not targeted"
