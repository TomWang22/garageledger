#!/usr/bin/env bash
# Restore a gl-backup-postgres.sh dump into isolated 5556 ONLY.
# Destructive: replaces objects in database garageledger on 5556.
# Never targets 5545 or 5544.
#
# Wake (non-destructive start of a stopped container) is ./scripts/gl-boot.sh.
# This script is restore-from-backup, not wake.
#
# Usage:
#   GL_RESTORE_CONFIRM=restore-5556 ./scripts/gl-restore-postgres.sh /path/to/pg-5556-<ts>
#
set -euo pipefail

export PATH="/usr/sbin:/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin:${PATH:-}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=gl-lib.sh
source "$SCRIPT_DIR/gl-lib.sh"

gl_require_tools

BACKUP="${1:-}"
[[ -n "$BACKUP" && -d "$BACKUP" ]] || gl_die "Usage: GL_RESTORE_CONFIRM=restore-5556 $0 /path/to/pg-5556-backup"
BACKUP="$(cd "$BACKUP" && pwd)"
DUMP="$BACKUP/garageledger.dump"
[[ -s "$DUMP" ]] || gl_die "Missing dump: $DUMP"

[[ "${GL_RESTORE_CONFIRM:-}" == "restore-5556" ]] \
  || gl_die "Refusing restore. Re-run with GL_RESTORE_CONFIRM=restore-5556 after confirming 5556 is the intended target."

[[ "$GL_ISOLATED_PORT" == "5556" ]] || gl_die "isolated port helper is not 5556"

# Wake container if needed, then validate identity before any write.
if ! docker exec "$GL_ISOLATED_CONTAINER" pg_isready -U garageledger -d garageledger >/dev/null 2>&1; then
  gl_info "Waking isolated container $GL_ISOLATED_CONTAINER"
  docker start "$GL_ISOLATED_CONTAINER" >/dev/null
  for _ in $(seq 1 40); do
    docker exec "$GL_ISOLATED_CONTAINER" pg_isready -U garageledger -d garageledger >/dev/null 2>&1 && break
    sleep 1
  done
fi

gl_isolated_validate
gl_isolated_load_env

# Fingerprint current workspace so the operator can see what will be replaced.
gl_info "Current 5556 workspace revisions (will be replaced by the dump):"
gl_isolated_psql garageledger -Atc "SELECT id||E'\t'||revision::text FROM workspaces ORDER BY 1" || true

gl_info "Restoring $DUMP into $GL_ISOLATED_CONTAINER / garageledger on host port 5556"
docker exec -i "$GL_ISOLATED_CONTAINER" \
  pg_restore -U garageledger -d garageledger --clean --if-exists --no-owner --no-acl < "$DUMP"

gl_info "Post-restore revisions:"
gl_isolated_psql garageledger -Atc "SELECT id||E'\t'||revision::text FROM workspaces ORDER BY 1"

echo "✅ Restore complete on isolated 5556. Live 5545 and Auction ETL 5544 were not targeted."
echo "   Boot UI/API: ./scripts/gl-boot.sh"
