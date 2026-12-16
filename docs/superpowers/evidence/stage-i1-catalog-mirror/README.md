# Stage I1 — Option A catalog-mirror flag (disposable)

**Mode:** flag default-off. No tw5126 activation. No migration / cutover / I2–I5.

## What was measured

Synthetic 276-car fixture sized to rev-78 class slices (~34.65 MiB UTF-8). Bench runs on disposable PG **5556** only (`gl_account_test_*` schemas). Frozen owners (`tw5126`, `fdd44f8b`) refuse compaction regardless of the flag.

Artifact: `disposable-bench.json`.

**Provenance (do not conflate):**
| Label | SHA | Meaning |
|---|---|---|
| Planning baseline | `90de26d` | Stage H/I authorize baseline |
| Measured implementation | `90de26d` | Commit the bench actually ran against |
| PR implementation tip | `aa13569` (+ follow-ups) | Code under review; H1/H2 after the bench did not touch save/fingerprint/mirror paths |

Re-run on tip is optional hygiene, not required to interpret the size-class results.

## Size classes (do not conflate)

| Class | Flag off | Flag on | Notes |
|---|---:|---:|---|
| Serialized durable `workspaces.state` (UTF-8) | 34.65 MiB | 24.68 MiB | **~28.8% smaller** when mirror omitted |
| HTTP GET `/workspace` body | 34.65 MiB | 34.65 MiB | Server re-expands; wire size unchanged |
| Encoded browser cache | 34.65 MiB | 34.65 MiB | Client caches expanded working copy; still over 2 MiB budget |
| Server heap (parsed row) | ~48 MiB | ~34 MiB | Compact row aliases `catalog` → `merged` |
| Client heap after hydrate | ~48 MiB | ~48 MiB | Parses expanded GET body |

## Fingerprint / restore

- Canonical fingerprint identical for full vs compact durable rows (`parity: true`).
- GET/export/Backup JSON stay expanded; omit-save and restore round-trips verified in unit + disposable integration tests.

## Reproduce

```sh
# Unit
node --test tests/catalog-mirror.test.js

# Disposable PG 5556 (requires isolated stack)
node --test tests/integration/catalog-mirror-flag.test.js
node scripts/bench-catalog-mirror-disposable.mjs
```

## Non-goals (this PR)

- Do not set `GL_DROP_DURABLE_CATALOG_MIRROR=true` on tw5126 / live 5545.
- No I2–I5, no Option D implementation, no reference publication.
