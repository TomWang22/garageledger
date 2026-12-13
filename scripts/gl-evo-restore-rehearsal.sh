#!/usr/bin/env bash
# Stage G: disposable EVO restore rehearsal on the isolated 5556 server ONLY.
#
# Usage:
#   ./scripts/gl-evo-restore-rehearsal.sh "$GL_BACKUP_ROOT/evo-recovery-<label>-<ts>"
#   KEEP_REHEARSAL=1 ...            # leave the rehearsal databases for inspection
#   GL_EVO_REHEARSE_RELEASES=0 ...  # skip the release republish / round-trip phases
#
# Phases (each writes evidence under <backup>/rehearsals/<ts>/):
#   0  read-only source snapshot of 5556 garageledger (drift vs backup is reported)
#   1  restore the dump into gl_restore_rehearsal_<ts>_a; compare with evo/snapshot.json
#   2  apply 006 there, republish EVO releases from the backed-up private document
#      (fingerprints must equal the backup's dry run), seed one synthetic account
#      pinning every recovery outcome; no pointer is activated
#   3  dump _a, restore into gl_restore_rehearsal_<ts>_b, compare (releases, pins,
#      evo_configuration pointers, recovery checks, fingerprints)
#   4  re-snapshot the 5556 source and require it unchanged since phase 0
# Rehearsal databases are dropped on exit. 5545 / 5544 are never addressed.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=gl-lib.sh
source "$SCRIPT_DIR/gl-lib.sh"

gl_require_tools
command -v node >/dev/null 2>&1 || gl_die "node is required"

BACKUP="${1:-}"
[[ -n "$BACKUP" && -d "$BACKUP" ]] || gl_die "Usage: $0 /path/to/evo-recovery-backup"
BACKUP="$(cd "$BACKUP" && pwd)"
[[ "$(tr -d '[:space:]' < "$BACKUP/BACKUP_STATUS" 2>/dev/null)" == "COMPLETE" ]] || gl_die "Backup not COMPLETE: $BACKUP"
[[ -f "$BACKUP/evo/snapshot.json" && -s "$BACKUP/postgres/garageledger.dump" ]] || gl_die "Not an EVO recovery backup: $BACKUP"

KEEP_REHEARSAL="${KEEP_REHEARSAL:-0}"
REHEARSE_RELEASES="${GL_EVO_REHEARSE_RELEASES:-1}"
STAMP="$(date +%Y%m%d_%H%M%S)"
RUN_DIR="$BACKUP/rehearsals/$STAMP"
DB_A="${GL_REHEARSAL_DB_PREFIX}${STAMP}_a"
DB_B="${GL_REHEARSAL_DB_PREFIX}${STAMP}_b"
RECOVERY="$REPO_ROOT/tools/evo-release-recovery.mjs"

gl_isolated_validate
gl_isolated_load_env
umask 077
mkdir -p "$RUN_DIR"

cleanup() {
  rm -f "$RUN_DIR/rehearsal-a.dump"
  if [[ "$KEEP_REHEARSAL" == "1" ]]; then
    gl_info "KEEP_REHEARSAL=1 — leaving $DB_A / $DB_B on $GL_ISOLATED_PORT"
    return 0
  fi
  gl_rehearsal_db_drop "$DB_A" || true
  gl_rehearsal_db_drop "$DB_B" || true
}
trap cleanup EXIT

restore_into() {
  local db="$1" dump="$2"
  gl_rehearsal_db_create "$db"
  docker exec -i "$GL_ISOLATED_CONTAINER" \
    pg_restore -U garageledger -d "$db" --no-owner --no-acl --exit-on-error < "$dump"
}

phase() { gl_info "── Phase $1: $2"; }

gl_info "=== EVO restore rehearsal (isolated $GL_ISOLATED_PORT) ==="
gl_info "Backup: $BACKUP"
gl_info "Evidence: $RUN_DIR"

phase 0 "verify backup checksums"
(
  cd "$BACKUP"
  shasum -a 256 -c CHECKSUMS.sha256 --quiet
) || gl_die "Checksum verification failed"
echo "checksums_verified=$(wc -l < "$BACKUP/CHECKSUMS.sha256" | tr -d ' ')" > "$RUN_DIR/phases.env"

phase 0 "read-only source snapshot (5556 garageledger)"
node "$RECOVERY" --snapshot --database=garageledger --no-release-content --out="$RUN_DIR/source-before" \
  > "$RUN_DIR/source-before.summary.json"
if node "$RECOVERY" --compare --database=garageledger --baseline="$BACKUP/evo" > "$RUN_DIR/source-drift-since-backup.json"; then
  echo "source_drift_since_backup=none" >> "$RUN_DIR/phases.env"
else
  echo "source_drift_since_backup=present" >> "$RUN_DIR/phases.env"
  gl_info "Source 5556 changed since the backup (reported in source-drift-since-backup.json; rehearsal compares against the backup)"
fi

phase 1 "restore dump → $DB_A and compare with backup snapshot"
restore_into "$DB_A" "$BACKUP/postgres/garageledger.dump"
node "$RECOVERY" --compare --database="$DB_A" --baseline="$BACKUP/evo" --out="$RUN_DIR/phase1-restore" \
  > "$RUN_DIR/phase1-compare.json" || gl_die "Phase 1: restored database differs from backup (see phase1-compare.json)"
echo "phase1_restore_compare=ok" >> "$RUN_DIR/phases.env"

if [[ "$REHEARSE_RELEASES" == "1" ]]; then
  DOC="$BACKUP/evo-reference/evo-reference-normalized.json"
  [[ -f "$DOC" ]] || gl_die "Backup has no private EVO reference document; rerun with GL_EVO_REHEARSE_RELEASES=0"

  phase 2 "apply 006 and republish EVO releases into $DB_A (no pointer)"
  HAS_006="$(gl_isolated_psql "$DB_A" -Atc "SELECT to_regclass('evo_reference_pointers') IS NOT NULL")"
  if [[ "$HAS_006" != "t" ]]; then
    gl_isolated_psql "$DB_A" -q < "$REPO_ROOT/db/006_evo_catalog_publication.sql"
  fi
  GL_DB_NAME="$DB_A" node "$REPO_ROOT/tools/evo-catalog-publish.mjs" --publish --confirm-publish --attest-reuse \
    --reference="$DOC" --actor=stage-g-restore-rehearsal > "$RUN_DIR/phase2-publish.json"
  node - "$BACKUP/evo-reference/publish-dry-run.json" "$RUN_DIR/phase2-publish.json" > "$RUN_DIR/phase2-fingerprints.json" <<'NODE'
const fs = require('node:fs');
const [expectedFile, actualFile] = process.argv.slice(2);
const expected = JSON.parse(fs.readFileSync(expectedFile, 'utf8'));
const actual = JSON.parse(fs.readFileSync(actualFile, 'utf8'));
const want = Object.fromEntries(expected.releases.map((r) => [r.provider, r.sha256]));
const rows = actual.results.map((r) => ({provider: r.provider, release_id: r.release_id, status: r.status, sha256: r.sha256, matches_backup: want[r.provider] === r.sha256}));
const ok = actual.pointer_changed === false && rows.length === expected.releases.length && rows.every((r) => r.matches_backup);
console.log(JSON.stringify({ok, source_document_sha256: actual.source_document.sha256, backup_document_sha256: expected.source_document.sha256, releases: rows}, null, 2));
if (!ok || actual.source_document.sha256 !== expected.source_document.sha256) process.exit(1);
NODE
  echo "phase2_release_fingerprints=ok" >> "$RUN_DIR/phases.env"

  node "$REPO_ROOT/tools/evo-restore-rehearsal-seed.mjs" --seed --database="$DB_A" --confirm-disposable \
    --out="$RUN_DIR/phase2-seed.json" > /dev/null
  node "$RECOVERY" --snapshot --database="$DB_A" --out="$RUN_DIR/phase2-published" > "$RUN_DIR/phase2-snapshot.summary.json"
  node "$REPO_ROOT/tools/evo-restore-rehearsal-seed.mjs" --verify \
    --snapshot="$RUN_DIR/phase2-published/snapshot.json" --expect="$RUN_DIR/phase2-seed.json" \
    > "$RUN_DIR/phase2-recovery-checks.json" || gl_die "Phase 2: recovery checks differ from expectations"
  node --input-type=module - "$RUN_DIR/phase2-published" > "$RUN_DIR/phase2-release-content.json" <<NODE
import {readBaseline, verifyReleaseContentFiles} from '$RECOVERY';
const dir = process.argv[2];
const snapshot = readBaseline(dir);
const files = verifyReleaseContentFiles(dir, snapshot);
const ok = files.length > 0 && files.every((f) => f.ok) && snapshot.pins.pointer_activated === false
  && snapshot.catalog.releases.every((r) => r.sha256_verified);
console.log(JSON.stringify({ok, pointer_activated: snapshot.pins.pointer_activated, files}, null, 2));
if (!ok) process.exit(1);
NODE
  echo "phase2_recovery_checks=ok" >> "$RUN_DIR/phases.env"

  phase 3 "dump $DB_A → restore $DB_B and compare"
  docker exec "$GL_ISOLATED_CONTAINER" pg_dump -U garageledger -d "$DB_A" -Fc --no-owner --no-acl > "$RUN_DIR/rehearsal-a.dump"
  restore_into "$DB_B" "$RUN_DIR/rehearsal-a.dump"
  node "$RECOVERY" --compare --database="$DB_B" --baseline="$RUN_DIR/phase2-published" --out="$RUN_DIR/phase3-roundtrip" \
    > "$RUN_DIR/phase3-compare.json" || gl_die "Phase 3: release round-trip differs (see phase3-compare.json)"
  echo "phase3_release_roundtrip=ok" >> "$RUN_DIR/phases.env"
fi

phase 4 "source 5556 unchanged by the rehearsal"
node "$RECOVERY" --compare --database=garageledger --baseline="$RUN_DIR/source-before" \
  > "$RUN_DIR/phase4-source-unchanged.json" || gl_die "Phase 4: 5556 source changed during rehearsal"
echo "phase4_source_unchanged=ok" >> "$RUN_DIR/phases.env"
echo "pointer_activated=false" >> "$RUN_DIR/phases.env"
echo "finished=$(date -Iseconds)" >> "$RUN_DIR/phases.env"

cleanup
trap - EXIT
LEFT="$(gl_isolated_psql postgres -Atc "SELECT count(*) FROM pg_database WHERE datname LIKE '${GL_REHEARSAL_DB_PREFIX}%'")"
echo "rehearsal_databases_remaining=$LEFT" >> "$RUN_DIR/phases.env"
chmod -R go-rwx "$RUN_DIR"

echo ""
echo "✅ EVO restore rehearsal passed on isolated $GL_ISOLATED_PORT"
cat "$RUN_DIR/phases.env"
echo "   Evidence: $RUN_DIR"
echo "   Live 5545 and Auction ETL 5544 were not addressed; no EVO pointer was activated"
