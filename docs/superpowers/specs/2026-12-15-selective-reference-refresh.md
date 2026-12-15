# Selective reference refresh — contract (preview wave)

**Status:** preview / dry-run only. Apply, catalog publication, and reuse attestation remain separately authorized.

## Goals

- Import both legacy list-shaped and packed `v:1` A9Garage `api_cars_details.json` documents.
- Diff retained vs live normalized rows at field level.
- Classify impact before any personal catalog mutation.
- Emit rollback stubs with before/after fingerprints.
- Fail closed on unknown formats and unclean concurrent working copies.

## Denominators (nitro audit)

| Label | Count | Meaning |
|---|---:|---|
| Historical umbrella | **49** | Prior plan wording for the live-vs-retained delta set — **not** an authoritative row count |
| Star-delta rows | **45** | Rows in `live-vs-retained-audit.json` → `star_nitro_deltas` |
| Unique vehicle identities | **23** | Distinct `id` values among those 45 rows |
| Unlocked workspace configs | **276** | Preview surface for personal impact (read-only) |

Do not invent a 49-row list. Re-count from the audit artifact when non-nitro metrics are attached.

## Impact classes

- `configured_performance_change`
- `target_only_change`
- `newly_resolved_field`
- `genuine_conflict`
- `noise_rounding` (`|round(a·100) − round(b·100)| ≤ 1`)

## Apply gates (future authorization only)

Before any mutating refresh/overlay:

1. Server revision matches operator-expected revision.
2. Catalog fingerprint matches expected before-image (when supplied).
3. Concurrent-tab / dirty-session handshake proves a clean working copy — **or** explicit operator ack.
4. `skipped_over_budget` / empty localStorage sentinel is **insufficient** as clean-copy proof.
5. Full reference save path (`omitUnchangedReferences: false`) when catalogs change.
6. Per-vehicle rollback artifact retained before write.

This PR wave stops at preview CLI + guards + docs. No `--publish`, no workspace write, no attestation.
