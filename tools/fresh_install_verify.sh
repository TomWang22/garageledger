#!/bin/sh
# Isolated clean-installation verification for local-first RC.
# Compose project: garageledger-fresh · host port 5546 (default).
# Never touches garageledger (5545) or Auction ETL (5544).
# Fresh DB uses loopback trust auth only (ephemeral probe; no real secrets in Git).
set -eu
cd "$(dirname "$0")/.."

PORT="${GL_FRESH_DB_PORT:-5546}"
API_PORT="${GL_FRESH_API_PORT:-8797}"
# Application role password used only in this process environment (not committed).
APP_PASS="${GL_FRESH_APP_PASSWORD:-fresh-app-$(date +%s)}"
export GL_FRESH_DB_PORT="$PORT"
COMPOSE="docker compose -p garageledger-fresh -f compose.fresh-install.yaml"
REPORT=private/fresh-install-v100rc1.json
mkdir -p private

API_PID=""
cleanup() {
  if [ -n "$API_PID" ]; then kill "$API_PID" 2>/dev/null || true; wait "$API_PID" 2>/dev/null || true; fi
  if [ "${FRESH_CLEANUP:-1}" = "1" ]; then
    $COMPOSE down -v >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT

echo "== Auction ETL must remain untouched =="
AUCTION_BEFORE=$(docker inspect auction-etl-db-1 --format '{{.State.StartedAt}}' 2>/dev/null || echo missing)
echo "Auction startedAt=$AUCTION_BEFORE"

echo "== Start fresh DB on 127.0.0.1:$PORT (trust auth, loopback only) =="
$COMPOSE up -d db
for i in $(seq 1 60); do
  if $COMPOSE exec -T db pg_isready -U garageledger -d garageledger >/dev/null 2>&1; then
    break
  fi
  sleep 1
done
$COMPOSE exec -T db pg_isready -U garageledger -d garageledger

echo "== Apply migrations to empty database =="
for f in db/[0-9][0-9][0-9]*.sql; do
  case "$f" in
    *rollback*) continue ;;
  esac
  echo "Applying $f"
  $COMPOSE exec -T db psql -v ON_ERROR_STOP=1 -U garageledger -d garageledger < "$f"
done

echo "== Set owner login password in running probe DB + runtime role =="
# Owner role needs a password for node-pg from the host; kept out of Compose/Git.
$COMPOSE exec -T db psql -U garageledger -d garageledger -v ON_ERROR_STOP=1 \
  -c "ALTER USER garageledger WITH PASSWORD '$APP_PASS';"

GL_DB_PASSWORD="$APP_PASS" GL_DB_PORT="$PORT" GL_DB_APP_PASSWORD="$APP_PASS" \
  node tools/setup_app_role.mjs

echo "== API health against fresh DB =="
GL_DB_PASSWORD="$APP_PASS" \
GL_DB_PORT="$PORT" \
GL_DB_APP_USER=garageledger_app \
GL_DB_APP_PASSWORD="$APP_PASS" \
GL_API_PORT="$API_PORT" \
GL_API_BIND=127.0.0.1 \
GL_AUTH_MODE=local \
GL_PERSONAL_STORE=dual \
GL_ENV=development \
  node server/local.mjs > /tmp/gl-fresh-api.log 2>&1 &
API_PID=$!
for i in $(seq 1 40); do
  if curl -fsS "http://127.0.0.1:$API_PORT/health" >/tmp/gl-fresh-health.json 2>/dev/null; then
    break
  fi
  sleep 0.25
done
test -s /tmp/gl-fresh-health.json
cat /tmp/gl-fresh-health.json
echo

echo "== Workspace put/get on fresh DB =="
curl -fsS -X PUT "http://127.0.0.1:$API_PORT/workspace" \
  -H 'Content-Type: application/json' \
  -d '{"revision":"0","state":{"schema":"garageledger-1","cars":[],"imports":[],"catalog":{}}}' \
  >/tmp/gl-fresh-put.json
curl -fsS "http://127.0.0.1:$API_PORT/workspace" >/tmp/gl-fresh-get.json

echo "== Restart fresh DB only; verify persistence =="
$COMPOSE restart db
for i in $(seq 1 60); do
  if $COMPOSE exec -T db pg_isready -U garageledger -d garageledger >/dev/null 2>&1; then break; fi
  sleep 1
done
# Re-apply owner password after restart (trust still allows local exec)
$COMPOSE exec -T db psql -U garageledger -d garageledger -v ON_ERROR_STOP=1 \
  -c "ALTER USER garageledger WITH PASSWORD '$APP_PASS';" >/dev/null
GL_DB_PASSWORD="$APP_PASS" GL_DB_PORT="$PORT" node -e "
import pg from 'pg';
const p=new pg.Pool({host:'127.0.0.1',port:Number(process.env.GL_DB_PORT),database:'garageledger',user:'garageledger',password:process.env.GL_DB_PASSWORD});
const r=await p.query(\"SELECT id, revision::text FROM workspaces WHERE id='local'\");
console.log(JSON.stringify(r.rows));
await p.end();
" >/tmp/gl-fresh-persist.json

AUCTION_AFTER=$(docker inspect auction-etl-db-1 --format '{{.State.StartedAt}}' 2>/dev/null || echo missing)
test "$AUCTION_BEFORE" = "$AUCTION_AFTER"

node -e "
const fs=require('fs');
const health=JSON.parse(fs.readFileSync('/tmp/gl-fresh-health.json','utf8'));
const put=JSON.parse(fs.readFileSync('/tmp/gl-fresh-put.json','utf8'));
const get=JSON.parse(fs.readFileSync('/tmp/gl-fresh-get.json','utf8'));
const persist=JSON.parse(fs.readFileSync('/tmp/gl-fresh-persist.json','utf8'));
const report={
  ok: !!(health && health.mode==='local' && Array.isArray(persist) && persist[0] && persist[0].id==='local'),
  port: '$PORT',
  apiPort: '$API_PORT',
  health,
  putRevision: put.revision,
  getRevision: get.revision,
  persist,
  auctionStartUnchanged: true,
  auctionStartedAt: '$AUCTION_BEFORE',
  migrations: 'db/001..004 applied on empty volume',
  authNote: 'compose uses POSTGRES_HOST_AUTH_METHOD=trust on loopback ephemeral probe only'
};
fs.writeFileSync('$REPORT', JSON.stringify(report,null,2));
console.log(JSON.stringify(report,null,2));
if(!report.ok) process.exit(1);
"

echo "Fresh install verification OK → $REPORT"
