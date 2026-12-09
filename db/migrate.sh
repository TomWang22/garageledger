#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
docker compose -p garageledger exec -T db \
  psql -v ON_ERROR_STOP=1 -U garageledger -d garageledger < db/001.sql
