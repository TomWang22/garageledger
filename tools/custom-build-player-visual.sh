#!/usr/bin/env bash
# Custom Build player-first e2e + desktop/mobile screenshots.
# Offline tests route-mock the API; the save/reload test creates and drops its own account and
# schema on the isolated PostgreSQL 5556. No real account is used and 5545/5544 are never touched.
#
# Usage: tools/custom-build-player-visual.sh [screenshot-dir]
set -euo pipefail

repo="$(git -C "$(dirname "$0")/.." rev-parse --show-toplevel)"
env_file="${GL_ISOLATED_ENV_FILE:-/Users/tom/GarageLedger-Backups/ops/isolated-accept-stack.env}"
out="${1:-/Users/tom/GarageLedger-Backups/custom-build-player-visual-$(git -C "$repo" rev-parse --short HEAD)}"

[[ -f "$env_file" ]] || { echo "missing $env_file" >&2; exit 1; }
GL_DB_PASSWORD="$(set -a; . "$env_file"; printf %s "${GL_DB_PASSWORD:-}")"
[[ -n "$GL_DB_PASSWORD" ]] || { echo "GL_DB_PASSWORD not set in $env_file" >&2; exit 1; }
export GL_DB_PASSWORD GL_DB_PORT=5556 GL_CUSTOM_BUILD_SCREENSHOTS="$out"

mkdir -p -m 700 "$out"
cd "$repo"
npx playwright test e2e/custom-build-eip.spec.js --reporter=line
echo "screenshots: $out"
