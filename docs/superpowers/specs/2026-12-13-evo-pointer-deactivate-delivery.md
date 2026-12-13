# EVO pointer deactivate-to-inactive (pre-activation)

**Status:** Tooling + migration 007. Does **not** activate releases 42/43 on public 5556.
**Branch:** `feat/pr73-evo-deactivate-isolation`

## Behavior

| Operation | Meaning |
|---|---|
| `--activate` | Set runtime **default** pointer for one provider |
| `--rollback` | Move default pointer to previous (or named) **retained** release — unchanged |
| `--deactivate` | Clear default pointer → **inactive** |

Deactivate does **not** delete `catalog_releases` / `evo_parts`, does **not** mutate personal `evo_configuration` or saved `reference_selection` pins. Explicit pins still load with `?asec_release=` / `?a9garage_release=`.

## CLI

```bash
# Preview (read-only): current pointer or already inactive
GL_DB_PORT=5556 node tools/evo-catalog-publish.mjs --deactivate --provider=asec

# Apply
GL_DB_PORT=5556 node tools/evo-catalog-publish.mjs \
  --deactivate --provider=asec --confirm-deactivate

GL_DB_PORT=5556 node tools/evo-catalog-publish.mjs \
  --deactivate --provider=a9garage --confirm-deactivate
```

Confirmation flag is `--confirm-deactivate` (parallel to `--confirm-activate`). Target guards unchanged (5556 default; 5544 refused; non-5556 needs `--operator-db`).

## Schema

`db/007_evo_pointer_deactivate.sql` allows event `action='deactivate'` and nullable `to_release_id` (NULL = inactive).

## Disposable regression (5556 isolated schema)

`tests/integration/evo-catalog-publication.test.js` — both providers independently:

1. Publish → zero active pointers  
2. Activate → reference lookup ok  
3. Deactivate → no default active reference; immutable release still loads via pin  
4. Reactivate → deactivate → second deactivate `already_inactive`  
5. Publish v2 → activate/rollback between retained releases  
6. Event history includes `deactivate` with `to_release_id IS NULL` and `rollback`  
7. Personal workspace / pins not mutated by deactivate  

Cross-account: `tests/integration/evo-cross-account-isolation.test.js` (disposable accounts + orphan fixture peek).