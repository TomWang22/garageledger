# Stage I3a — performance catalog releases DDL (disposable)

**Mode:** schema only on disposable isolated schemas (PG **5556**). No register of private datasets, no pointer activation, no personal conversion, no merge authorization in this evidence pack.

**Baseline:** main `8a19c74`. Flags remain `GL_DROP_DURABLE_CATALOG_MIRROR=false`; `GL_WORKSPACE_PINS_ONLY` not introduced as enabled.

## What landed

| Artifact | Role |
|---|---|
| `db/008_performance_catalog_releases.sql` | `kind=performance`, `(kind,provider,version)` unique, payloads, retention holds, immutability + sha-match triggers |
| `db/008_performance_catalog_releases_rollback.sql` | Refuses while performance rows/holds exist; restores pre-008 kind check + `(provider,version)` unique |
| `src/performance-catalog-release.js` | Canonical `stableStringify` sha256 + merged lineage provenance helpers (no DB writes) |
| `tools/setup_app_role.mjs` | SELECT-only grants on payloads/holds when present |

## Access-control matrix

| Principal | `catalog_releases` (performance) | `performance_catalog_payloads` | `performance_catalog_retention_holds` |
|---|---|---|---|
| Owner / migrate role (`garageledger`) | INSERT; identity UPDATE refused by trigger; DELETE only if no payload/holds | INSERT; UPDATE refused; DELETE if no holds | full |
| `garageledger_app` | SELECT (existing) | **SELECT only** | **SELECT only** |
| Tenant via API | no direct SQL | no direct SQL | no direct SQL |

## Constraints (summary)

- `kind IN ('catalog','evo_reference','performance')`
- EVO exclusivity unchanged: `(kind='evo_reference')=(provider IN ('asec-evo','a9garage-evo'))`
- Performance providers: `asec` \| `a9garage` \| `merged`
- Unique `(kind, provider, version)`; unique `sha256` among `kind=performance`
- Payload `content_sha256` must equal parent `catalog_releases.sha256` and parent must be `performance`

## Rollback limitations

- Rollback **refuses** if any `kind=performance` row or any retention hold exists.
- Does not drop EVO tables/pointers.
- After clean rollback, `kind=performance` inserts are rejected again.

## Reproduce (disposable)

```sh
GL_DB_PORT=5556 GL_DB_PASSWORD=… node --test \
  tests/performance-catalog-release.test.js \
  tests/integration/performance-catalog-releases-ddl.test.js
```

Do **not** run `./db/migrate.sh --target=isolated` against the operator public schema as part of I3a acceptance (avoids touching tw5126 / EVO 42/43 operator state). Disposable tests apply 008 inside throwaway schemas only.
