#!/usr/bin/env bash
# One-command boot / wake for the accepted isolated GarageLedger stack.
#
# Ports (fixed):
#   UI       127.0.0.1:5191
#   API      127.0.0.1:8791
#   Postgres 127.0.0.1:5556   (container gl-ci-accept-pg)
#
# Never targets retired Compose 5173/8787/5545 or Auction ETL 5544.
#
# Usage:
#   ./scripts/gl-boot.sh           # wake DB + UI + API if any port is dead
#   ./scripts/gl-boot.sh status
#   ./scripts/gl-boot.sh wake      # same as default
#
set -euo pipefail

export PATH="/usr/sbin:/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin:${PATH:-}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
STACK="$SCRIPT_DIR/gl-isolated-accept-stack.sh"

cmd="${1:-wake}"
case "$cmd" in
  status)
    bash "$STACK" status
    ;;
  wake|ensure|boot|start|"")
    echo "=== GarageLedger isolated boot — UI 5191 · API 8791 · DB 5556 ==="
    bash "$STACK" ensure
    echo "Open http://127.0.0.1:5191"
    ;;
  *)
    echo "Usage: $0 [wake|status]" >&2
    exit 2
    ;;
esac
