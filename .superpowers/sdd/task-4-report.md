# Task 4 — Blueprint inventory persistence and freshness

Status: complete. Commit subject: `fix(persistence): round-trip blueprint wallets without changing evidence`.

## Handoff

- For wallet-only edits, commit the state returned by `updateBlueprintInventory(state, carId, edits, recordedAt?)` in `src/model.js`. It supports locked cars, rejects missing IDs, and leaves configuration revisions, confirmations, tracker captures, and performance candidates alone. Do not route wallet edits through the manual stat or configuration editors.
- The wallet and `blueprintInventoryObservedLocked` round-trip as a pair through backups and normalized `owned_vehicles.legacy_payload`. Restore preserves a stale `null` snapshot; no path manufactures a balance or key for a car without an entry. Reimports and ownership/star/lock changes use the existing `replaceOwnershipRaw` path from Task 3.
- Normalized reads retain the selected-policy catalog views and restore candidates to their original fields with their original releases and revisions. The normalized read falls back to the actual JSONB snapshot and revision if the relational copy is missing, older, or predates the wallet-aware projection at the same revision. Migration parity flags differences in either wallet field.

## TDD and verification

The red tests reproduced silent wallet differences in parity, a missing-revision candidate stamped current, loss of a catalog view, and an empty normalized read after a JSONB-only save. PostgreSQL also exposed two ways an unrelated save could alter evidence: JSONB key reordering replaced candidate rows, and writing normalized observations changed their timestamps (including sub-millisecond precision).

- Full unit suite: **610 passed**, no skips. Coverage includes backup/restore, ownership reimport, configuration/manual saves, offline catalog refresh, stale context, and absent/false/zero distinctions.
- Isolated PostgreSQL `127.0.0.1:5556`: **4 targeted integration tests passed**. JSONB, dual and normalized account workspace paths preserved the wallet and compatible evidence through save, reload, revision conflict and retry protection. Tests compare candidate IDs/status/revisions, per-metric timestamps and confirmations, and a switch between storage modes. Only disposable synthetic tenant data was used and removed.
- Production build passed (existing Vite chunk-size advisory). No schema changes, migrations, password files, live-account writes or Collection UI changes. The migration-running integration suite and browser acceptance were not run for this task.

## Review follow-up — roster removal and clean PostgreSQL setup

- Roster replacement in JSON import and catalog onboarding now invalidates an omitted car's ownership snapshot, including a locked car that was already inactive. Its balance, timestamp, and key are preserved across backup and re-add. A key-only edit does not reaffirm the balance. Reactivating an unlocked car from an older backup also invalidates a surviving snapshot, including when re-added through acquisition review.
- The personal persistence test file now applies its fixture migrations in a `before` hook, so all four blueprint cases and their cleanup can run independently of other tests.
- Red: all seven new roster regressions failed before the fix. On PostgreSQL 17 with zero public tables, all four blueprint integration cases failed with `relation "personal_garages" does not exist`.
- Green: all seven regressions passed, and the four blueprint cases passed in isolation starting with zero public tables. The full unit suite passed (617/617), the full integration suite passed on a second empty PostgreSQL 17 database (20/20), and the production build passed with the existing chunk-size advisory. Both disposable databases were removed.
