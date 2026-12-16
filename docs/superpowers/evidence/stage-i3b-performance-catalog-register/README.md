# Stage I3b — performance catalog register / verify (disposable)

**Mode:** synthetic fixtures only on throwaway schemas (PG **5556** + migration 008 applied in-schema).  
**Not done:** private dataset import, operator public migrate, pointer activation, attestation, personal conversion.

**Baseline:** main `572a726`. Deployed accept stack remains **`7f94e20`**. Flags inactive.

## Tooling

| Path | Role |
|---|---|
| `server/performance-catalog-store.mjs` | `dryRun` / `register` / `verify`; disposable-target gate on mutations; strips/rejects authorization-bearing provenance; no body in summaries |
| `tools/register-performance-catalog-release.mjs` | CLI (metadata JSON only). Register requires `GL_DB_PORT=5556`, `GL_DB_NAME`, `--schema`, and `GL_ALLOW_PERFORMANCE_CATALOG_DISPOSABLE_WRITE=1` |
| `tests/fixtures/performance-catalog/synthetic-*.json` | Synthetic Standard trees |

## Reproduce

```sh
GL_DB_PORT=5556 GL_DB_NAME=garageledger GL_DB_PASSWORD=… node --test \
  tests/performance-catalog-store.test.js \
  tests/integration/performance-catalog-register.test.js
```

Register CLI example (disposable schema only):

```sh
GL_DB_PORT=5556 GL_DB_NAME=garageledger GL_DB_PASSWORD=… \
GL_ALLOW_PERFORMANCE_CATALOG_DISPOSABLE_WRITE=1 \
  node tools/register-performance-catalog-release.mjs register \
  --fixture=tests/fixtures/performance-catalog/synthetic-asec-tree.json \
  --provider=asec --version=synth-1 --source-url=fixture://synthetic \
  --schema=gl_account_test_example
```

## Acceptance covered

- Canonical hash stability (key reorder)
- Explicit disposable target + allow flag; public/5544/5545 rejected even with allow flag
- Direct store register without target rejected; search_path pinned to disposable schema only
- Dry-run → register → idempotent re-register (payload + hash verified) → identity conflict
- Concurrent identical → single release; concurrent conflicting → one win + error
- Injected failure after header insert → full rollback (no orphan header/payload)
- Header-only / missing payload never reports `already_registered`; verify reports `missing_payload` for header-only rows (`corrupt` path is code-covered via hash compare; not separately integration-asserted)
- Verify returns `verified` on stored rows; deliberately altered synthetic trees diverge by hash (in-memory)
- Merged lineage provenance; authorization-bearing grants rejected; `redistribution_authorized` stored false; no `reuse_attested`
- Immutability of stored payloads; dry-run/verify leave no release rows or pointer/workspace side effects

`--lineage-json` for the CLI is a full provenance object (`{ "merged_lineage": { … } }`), not the lineage object alone.
