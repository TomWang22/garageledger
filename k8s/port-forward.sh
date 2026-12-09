#!/bin/sh
set -eu
: "${GL_KUBE_CONTEXT:?Set GL_KUBE_CONTEXT to your Colima context}"
cd "$(dirname "$0")/.."
port=${GL_DB_PORT:-$(sed -n 's/^GL_DB_PORT=//p' .env 2>/dev/null | tail -n 1)}
port=${port:-5545}
case "$port" in ''|*[!0-9]*) echo 'Invalid GL_DB_PORT' >&2; exit 1;; esac
[ "$port" -ge 1024 ] && [ "$port" -le 65535 ] || exit 1
if command -v lsof >/dev/null 2>&1 && lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "Port $port is occupied; choose another free port in .env. No process will be stopped." >&2; exit 1
fi
exec kubectl --context "$GL_KUBE_CONTEXT" -n garageledger port-forward --address 127.0.0.1 svc/postgres "$port:5432"
