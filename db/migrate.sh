#!/bin/sh
# Apply numbered forward migrations in lexical order. Skip *rollback*.sql.
#
# Target selection is REQUIRED. Ambiguous or frozen targets fail closed.
#
#   ./db/migrate.sh --target=isolated     # gl-ci-accept-pg on host port 5556 only
#   ./db/migrate.sh --target=compose      # docker compose project garageledger (5545) —
#                                         # requires GL_MIGRATE_ALLOW_COMPOSE=1
#
# Env overrides for isolated: GL_ISOLATED_CONTAINER (default gl-ci-accept-pg),
# GL_ISOLATED_PORT (fixed 5556). Auction ETL 5544 is always refused.
set -eu
cd "$(dirname "$0")/.."

ISOLATED_PORT=5556
ISOLATED_CONTAINER="${GL_ISOLATED_CONTAINER:-gl-ci-accept-pg}"
FORBIDDEN_PORT=5544
COMPOSE_PROJECT="${GL_COMPOSE_PROJECT:-garageledger}"
COMPOSE_SERVICE="${GL_DB_SERVICE:-db}"
COMPOSE_CONTAINER="${GL_EXPECTED_CONTAINER:-garageledger-db-1}"
COMPOSE_PORT="${GL_EXPECTED_PORT:-5545}"

usage() {
  echo "Usage: $0 --target=isolated|compose" >&2
  echo "  isolated  → container $ISOLATED_CONTAINER host port $ISOLATED_PORT (acceptance)" >&2
  echo "  compose   → retired compose project $COMPOSE_PROJECT port $COMPOSE_PORT (requires GL_MIGRATE_ALLOW_COMPOSE=1)" >&2
  exit 2
}

TARGET=""
for arg in "$@"; do
  case "$arg" in
    --target=isolated) TARGET=isolated ;;
    --target=compose) TARGET=compose ;;
    -h|--help) usage ;;
    *) echo "Unknown argument: $arg" >&2; usage ;;
  esac
done
[ -n "$TARGET" ] || usage

die() { echo "❌ $*" >&2; exit 1; }

assert_not_forbidden_bindings() {
  container="$1"
  bindings="$(docker inspect "$container" --format '{{json .HostConfig.PortBindings}}')"
  echo "$bindings" | grep -q "\"HostPort\":\"${FORBIDDEN_PORT}\"" \
    && die "Refusing: $container is bound to Auction ETL port $FORBIDDEN_PORT"
}

apply_via_docker_exec() {
  container="$1"
  label="$2"
  echo "▸ Migrating $label (container=$container)"
  for f in db/[0-9][0-9][0-9]*.sql; do
    case "$f" in
      *rollback*) continue ;;
    esac
    echo "Applying $f"
    docker exec -i "$container" \
      psql -v ON_ERROR_STOP=1 -U garageledger -d garageledger < "$f"
  done
}

case "$TARGET" in
  isolated)
    docker inspect "$ISOLATED_CONTAINER" >/dev/null 2>&1 \
      || die "Isolated container $ISOLATED_CONTAINER not found"
    bindings="$(docker inspect "$ISOLATED_CONTAINER" --format '{{json .HostConfig.PortBindings}}')"
    echo "$bindings" | grep -q "\"HostPort\":\"${ISOLATED_PORT}\"" \
      || die "$ISOLATED_CONTAINER is not bound to $ISOLATED_PORT: $bindings"
    for forbidden in "$COMPOSE_PORT" "$FORBIDDEN_PORT"; do
      echo "$bindings" | grep -q "\"HostPort\":\"${forbidden}\"" \
        && die "$ISOLATED_CONTAINER unexpectedly bound to $forbidden"
    done
    docker exec "$ISOLATED_CONTAINER" pg_isready -U garageledger -d garageledger >/dev/null 2>&1 \
      || die "Isolated Postgres on $ISOLATED_PORT is not ready"
    dbname="$(docker exec "$ISOLATED_CONTAINER" psql -U garageledger -d garageledger -Atc 'SELECT current_database()')"
    [ "$dbname" = "garageledger" ] || die "current_database()=$dbname expected garageledger"
    apply_via_docker_exec "$ISOLATED_CONTAINER" "isolated:$ISOLATED_PORT"
    ;;
  compose)
    [ "${GL_MIGRATE_ALLOW_COMPOSE:-}" = "1" ] \
      || die "Refusing compose/5545 target without GL_MIGRATE_ALLOW_COMPOSE=1 (retired Compose DB)"
    [ "$COMPOSE_PORT" != "$FORBIDDEN_PORT" ] || die "Refusing Auction ETL port $FORBIDDEN_PORT"
    docker inspect "$COMPOSE_CONTAINER" >/dev/null 2>&1 \
      || die "Compose container $COMPOSE_CONTAINER not found"
    assert_not_forbidden_bindings "$COMPOSE_CONTAINER"
    mapped="$(docker compose -p "$COMPOSE_PROJECT" port "$COMPOSE_SERVICE" 5432 2>/dev/null | head -1 || true)"
    case "$mapped" in
      *":${COMPOSE_PORT}") ;;
      *) die "Compose port map is '$mapped'; expected host port $COMPOSE_PORT" ;;
    esac
    apply_via_docker_exec "$COMPOSE_CONTAINER" "compose:$COMPOSE_PORT"
    ;;
  *)
    die "Unknown target $TARGET"
    ;;
esac

echo "▸ Migrations complete (target=$TARGET)"
