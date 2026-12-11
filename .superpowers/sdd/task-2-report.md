# Task 2 report — Blueprint adapters, merge, and saved-catalog refresh

Status: complete. Commit subject: `feat(catalog): retain and refresh blueprint schedules`.

## Handoff

- Adapter rows expose `row.blueprint_schedule`; policy-selected references expose `ref.raw.blueprint_schedule`. Source-specific raw strings, totals, and patterns survive reconciliation. A9 details joins lite KEY evidence to its own pattern. Legacy normalized ASEC and lite rows are also supported.
- Catalog merges attach the selected BP releases to `schedule.provenance.releaseIds`. Slot disputes stay in `schedule.conflicts`, separate from the existing global performance/cost conflict indicators. A separately published A9 lite row disagreeing with the lite copy in a details release is not silently discarded.
- `refreshCatalogBlueprints(state, {asecDoc, a9Doc})` overlays only blueprint schedules on existing catalog entries and policy views. It does not replace reference releases or mutate any car, revision, or candidate. A missing policy view stays missing. The strict view reads the workspace's actual captured BPS line, whether inline or on the next line. Source-only views do not incorporate tracker observations.
- `tools/refresh_catalog_blueprints.mjs` accepts a saved backup, two normalized provider documents, and a new output backup. Restore the output through the standard workspace import/save path. See `docs/CATALOG.md` for offline commands. Historical A9 details normalizations lacking BP require re-running the adapter on the existing acquired lite + details files; no new fetch is needed.

## TDD and verification

- Watched adapter/merge tests fail on absent normalized evidence, refresh tests fail on the missing CLI and multiline capture, and stale/partial input tests fail on silent evidence loss. All 12 new tests now pass.
- Full unit suite: 568 passed, 0 failed. Production build passed (existing large-chunk advisory). `git diff --check` passed.
- Offline smoke test used the original private acquisitions and 276 captured cards. Reconstructed pre-retention reference rows (identity, max stars and releases) in memory, then applied the real refresh to the default catalog and policy views. No database or workspace was mutated.
- In the 300-car ownership cohort, strict source availability: ASEC 276, A9 296, tracker 276. Complete applicable-slot evidence: 299; conflict-free: 299. Two unresolved unlocks: Bentley Mulliner Batur (zero without KEY evidence) and Ford GT (catalog 30 vs tracker 35). Ford's 18/24/36 transitions remained usable; its source-only totals were 108, tracker reported 113, and the strict total was withheld.

## Concerns

No Task 2 blockers. This is an explicit reference upgrade, not an automatic database migration. The isolated persisted-workspace acceptance run remains separate; no DB, UI, inventory, password, or DDL work was performed.
