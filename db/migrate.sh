#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
# Apply numbered forward migrations in lexical order. Skip *rollback*.sql.
for f in db/[0-9][0-9][0-9]*.sql; do
  case "$f" in
    *rollback*) continue ;;
  esac
  echo "Applying $f"
  docker compose -p garageledger exec -T db \
    psql -v ON_ERROR_STOP=1 -U garageledger -d garageledger < "$f"
done
