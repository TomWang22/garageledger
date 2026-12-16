# Stage I3b — performance catalog register / verify (disposable)

**Mode:** synthetic fixtures only on throwaway schemas (PG **5556** + migration 008 applied in-schema).  
**Not done:** private dataset import, operator public migrate, pointer activation, attestation, personal conversion.

**Baseline:** main `572a726`. Deployed accept stack remains **`7f94e20`**. Flags inactive.

## Tooling

| Path | Role |
|---|---|
| `server/performance-catalog-store.mjs` | `dryRun` / `register` / `verify`; strips attestation fields; no body in summaries |
| `tools/register-performance-catalog-release.mjs` | CLI (metadata JSON only; refuses 5545/5544) |
| `tests/fixtures/performance-catalog/synthetic-*.json` | Synthetic Standard trees |

## Reproduce

```sh
GL_DB_PORT=5556 GL_DB_PASSWORD=… node --test \
  tests/performance-catalog-store.test.js \
  tests/integration/performance-catalog-register.test.js
```

## Acceptance covered

- Canonical hash stability (key reorder)
- Dry-run → register → idempotent re-register → identity conflict
- Concurrent identical → single release; concurrent conflicting → one win + error
- Payload/header sha mismatch refused by DB trigger; surrounding txn rolled back in test
- Verify returns `verified` on stored rows; deliberately altered synthetic trees diverge by hash (in-memory)
- Merged lineage provenance; `redistribution_authorized` forced false; no `reuse_attested`
- Immutability of stored payloads

`--lineage-json` for the CLI is a full provenance object (`{ "merged_lineage": { … } }`), not the lineage object alone.
