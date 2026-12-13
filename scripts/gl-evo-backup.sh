#!/usr/bin/env bash
# Stage G: authenticated EVO recovery backup of the isolated acceptance
# PostgreSQL (5556) → durable directory outside the Git repo.
#
# Usage:
#   ./scripts/gl-evo-backup.sh                 # label "manual"
#   ./scripts/gl-evo-backup.sh pre-stage-g
#
# Read-only against 5556 (pg_dump + a READ ONLY recovery snapshot). Never
# targets live 5545 or Auction ETL 5544, never moves an EVO pointer, never
# deletes older backups.
#
# Output: $GL_BACKUP_ROOT/evo-recovery-<label>-<ts>/
#   postgres/garageledger.dump  custom-format dump: accounts, sessions, workspaces
#                               (incl. personal evo_configuration), catalog releases
#   postgres/roles.sql          role snapshot (sensitive; keep private)
#   evo/snapshot.json           accounts, workspace fingerprints, evo_configuration
#                               pointers, EVO releases + pointers, pin metadata,
#                               reference-selection / component recovery checks
#   evo/releases/*.json         canonical EVO release content (when published)
#   evo-reference/              private normalized EVO document + publish dry-run
#                               fingerprints (versioned release recovery source)
#   manifest.json · CHECKSUMS.sha256 · BACKUP_STATUS · RECOVERY.md

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=gl-lib.sh
source "$SCRIPT_DIR/gl-lib.sh"

gl_require_tools
command -v node >/dev/null 2>&1 || gl_die "node is required"

LABEL="${1:-manual}"
LABEL="$(echo "$LABEL" | tr -c 'A-Za-z0-9._-' '-' | sed 's/-\{1,\}/-/g; s/^-//; s/-$//')"
[[ -n "$LABEL" ]] || gl_die "empty backup label"
TS="${BACKUP_TIMESTAMP:-$(date +%Y%m%d-%H%M%S)}"
OUTDIR="${GL_BACKUP_ROOT}/evo-recovery-${LABEL}-${TS}"
EVO_REFERENCE_DIR="${GL_EVO_REFERENCE_DIR:-$HOME/GarageLedger-Backups/evo-reference}"

[[ -e "$OUTDIR" ]] && gl_die "Refusing to overwrite existing backup directory: $OUTDIR"

gl_isolated_validate
gl_isolated_load_env

umask 077
mkdir -p "$OUTDIR"/{postgres,evo,evo-reference,meta}
chmod 700 "$OUTDIR"
trap 'echo INCOMPLETE > "$OUTDIR/BACKUP_STATUS"; echo "❌ backup incomplete: $OUTDIR" >&2' ERR

gl_info "=== GarageLedger EVO recovery backup (isolated $GL_ISOLATED_PORT) ==="
gl_info "Output: $OUTDIR"

gl_info "pg_dump -Fc → postgres/garageledger.dump"
docker exec "$GL_ISOLATED_CONTAINER" \
  pg_dump -U garageledger -d garageledger -Fc --no-owner --no-acl > "$OUTDIR/postgres/garageledger.dump"
[[ -s "$OUTDIR/postgres/garageledger.dump" ]] || gl_die "empty custom dump"
docker exec -i "$GL_ISOLATED_CONTAINER" pg_restore -l < "$OUTDIR/postgres/garageledger.dump" > "$OUTDIR/postgres/toc.txt"
[[ "$(wc -l < "$OUTDIR/postgres/toc.txt")" -gt 10 ]] || gl_die "pg_restore TOC too short"

gl_info "Roles → postgres/roles.sql"
docker exec "$GL_ISOLATED_CONTAINER" pg_dumpall -U garageledger --roles-only > "$OUTDIR/postgres/roles.sql"
docker exec "$GL_ISOLATED_CONTAINER" psql -U garageledger -d garageledger -Atc "SELECT version()" > "$OUTDIR/meta/postgres-version.txt"

gl_info "Read-only EVO recovery snapshot → evo/"
node "$REPO_ROOT/tools/evo-release-recovery.mjs" --snapshot --database=garageledger --out="$OUTDIR/evo" \
  > "$OUTDIR/evo/snapshot-summary.json"

if [[ -f "$EVO_REFERENCE_DIR/evo-reference-normalized.json" ]]; then
  gl_info "Private EVO reference artifacts → evo-reference/"
  for f in evo-reference-normalized.json acquisition-coverage-matrix.json source-conflict-matrix.json; do
    if [[ -f "$EVO_REFERENCE_DIR/$f" ]]; then
      cp -p "$EVO_REFERENCE_DIR/$f" "$OUTDIR/evo-reference/$f"
    fi
  done
  node "$REPO_ROOT/tools/evo-catalog-publish.mjs" --reference="$OUTDIR/evo-reference/evo-reference-normalized.json" \
    > "$OUTDIR/evo-reference/publish-dry-run.json"
else
  gl_info "No private EVO reference document at $EVO_REFERENCE_DIR (release recovery source not captured)"
  echo '{"status":"absent"}' > "$OUTDIR/evo-reference/publish-dry-run.json"
fi

git -C "$REPO_ROOT" rev-parse HEAD > "$OUTDIR/meta/git-sha.txt"
git -C "$REPO_ROOT" status --porcelain > "$OUTDIR/meta/git-status-porcelain.txt"

node - "$OUTDIR" "$LABEL" "$TS" <<'NODE'
const fs = require('node:fs');
const path = require('node:path');
const [out, label, ts] = process.argv.slice(2);
const files = [];
const walk = (dir) => {
  for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else files.push({path: path.relative(out, full), bytes: fs.statSync(full).size});
  }
};
walk(out);
const summary = JSON.parse(fs.readFileSync(path.join(out, 'evo', 'snapshot-summary.json'), 'utf8'));
const dryRun = JSON.parse(fs.readFileSync(path.join(out, 'evo-reference', 'publish-dry-run.json'), 'utf8'));
const doc = {
  schema: 'garageledger-evo-recovery-backup/1',
  label,
  timestamp: ts,
  git_sha: fs.readFileSync(path.join(out, 'meta', 'git-sha.txt'), 'utf8').trim(),
  source: {port: 5556, database: 'garageledger', container: process.env.GL_ISOLATED_CONTAINER || 'gl-ci-accept-pg'},
  never_targeted: [5545, 5544],
  snapshot: summary,
  evo_reference: dryRun.source_document
    ? {source_document: dryRun.source_document, releases: dryRun.releases.map(({provider, version, sha256, vehicles, parts}) => ({provider, version, sha256, vehicles, parts}))}
    : {status: 'absent'},
  files: files.sort((a, b) => a.path.localeCompare(b.path)),
};
fs.writeFileSync(path.join(out, 'manifest.json'), `${JSON.stringify(doc, null, 2)}\n`, {mode: 0o600});
NODE

cat > "$OUTDIR/RECOVERY.md" <<EOF
# GarageLedger EVO recovery backup — $LABEL ($TS)

Source: isolated acceptance PostgreSQL **$GL_ISOLATED_PORT** (\`$GL_ISOLATED_CONTAINER\`), read-only.
**Never restore into live 5545 or Auction ETL 5544.** Never activate an EVO pointer as part of recovery.

## Contents
- \`postgres/garageledger.dump\` — accounts, sessions, workspaces (personal \`evo_configuration\` pointers), catalog
- \`postgres/roles.sql\` — role snapshot (sensitive)
- \`evo/snapshot.json\` — fingerprints, EVO pointers, releases, pin metadata, recovery checks
- \`evo/releases/\` — canonical EVO release content (SHA-256 = release fingerprint)
- \`evo-reference/\` — private normalized EVO document + publish dry-run fingerprints

## Disposable restore rehearsal (5556 only)
\`\`\`sh
./scripts/gl-evo-restore-rehearsal.sh "$OUTDIR"
\`\`\`
Restores into throwaway \`${GL_REHEARSAL_DB_PREFIX}*\` databases on 5556, compares against
\`evo/snapshot.json\`, republishes EVO releases from \`evo-reference/\` without touching pointers,
round-trips them through a second dump/restore, proves the source is unchanged, and drops the databases.

See \`docs/EVO-RELEASE-RECOVERY.md\` in the repository for the full runbook.
EOF

echo "COMPLETE" > "$OUTDIR/BACKUP_STATUS"
trap - ERR

gl_info "Writing CHECKSUMS.sha256"
(
  cd "$OUTDIR"
  find . -type f ! -name 'CHECKSUMS.sha256' ! -path './rehearsals/*' -print0 | sort -z | xargs -0 shasum -a 256
) > "$OUTDIR/CHECKSUMS.sha256"
chmod -R go-rwx "$OUTDIR"

echo ""
echo "✅ EVO recovery backup complete: $OUTDIR"
echo "   Dump: $(wc -c < "$OUTDIR/postgres/garageledger.dump" | tr -d ' ') bytes · checksummed files: $(wc -l < "$OUTDIR/CHECKSUMS.sha256" | tr -d ' ')"
echo "   Rehearse: ./scripts/gl-evo-restore-rehearsal.sh \"$OUTDIR\""
echo "   Live 5545 and Auction ETL 5544 were not targeted"
