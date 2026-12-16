# Finish-line unlocked garage export and missing-data audit

**Stop before personal conversion.** This inspection read the existing operator row. It did not apply `008`, enable `GL_DROP_DURABLE_CATALOG_MIRROR` or `GL_WORKSPACE_PINS_ONLY`, redeploy off `7f94e20`, register private references, or write `workspaces`.

## Clearance already on main

| Gate | State |
|---|---|
| #116 I4d | Commit `8dbd787`, merge `761e687`, fully green. |
| #117 I5 | Merge `516cc03`. Pins-only disposable gate is on main. |
| #118 readiness | Merge `edf41fb`. |
| #119 final audit | Head `7a66d0c`, merge `27aeb8b`. Independent review APPROVE; CI+GG green including PostgreSQL integration. |
| #120 readiness refresh | Merge `c584782`. |
| #121 A/B/C comparison docs | Merge `f07f892`. |
| A/B/C variant comparison | Read-only withhold vs A9Garage vs A9Garage+estimates on rev 78 — [VARIANT-COMPARISON.md](VARIANT-COMPARISON.md). |
| Execution package | [EXECUTION.md](EXECUTION.md) — single authorization gate. |
| Disposable migration / recovery | I4d and I5 are on main. Operator PG 5556 is still pre-008. |
| Flags | Both off. #80 held. |

The audit process recorded `git_head` `edf41fb` because that was HEAD when it read PostgreSQL. The script in this change is what produced the summary.

## What was read

`scripts/garage-unlocked-export-audit.mjs` against `GL_DB_PORT=5556` only (client port 5556; the server reports listen port 5432 inside the mapped container). Session forced read-only. Workspace loaded with `expandDurableWorkspaceFromClient`. Catalog selected with `selectCatalog` at the app default `merged_strict` (the Collection policy lives in browser localStorage and is not in the durable row). Vehicles built with `buildExportVehicle` (`includeExtended`, investment, blueprints). EVO index warmed from `server/evo-catalog-store` releases **42** (`asec-evo`, 14 vehicles) and **43** (`a9garage-evo`, 17 vehicles), **17** unlocked rows indexed. No attested Standard-extended document was activated.

| Check | Result |
|---|---|
| Owner | `account:fdd44f8b-123a-4997-b455-e47e9743ed88` |
| Revision | 78 |
| `md5(state::text)` | `45bf8d6dfaa1caf7c2bf57a3de652eca` (matches the readiness fingerprint) |
| Cars | 300 stored = 300 expanded |
| Unlocked (`active && !locked`) | **276** (roster unchanged) |
| Inactive | 24 |
| Locked active | 0 |
| Storage | Legacy embedded. No `workspace_storage` / `reference_pins`. |
| 008 payloads table | Absent |
| Workspace mutation during the read | None (`md5` and revision matched on the post-check) |

## Analysis export versus portable recovery

The files below are a `garageledger-export-1` personal analysis export plus a missing-data audit. The product does not import that schema. Unknown values are null, not zero. A portable recovery is still a `garageledger-1` workspace backup or a database dump. This run created neither.

Private outputs (not in git):

- `~/GarageLedger-Backups/final-acceptance/garageledger-export-1.json`
- `~/GarageLedger-Backups/final-acceptance/garageledger-export-1-extended.csv`
- `~/GarageLedger-Backups/final-acceptance/missing-data-audit.json`

Counts only: `docs/superpowers/evidence/stage-final-garage-audit/summary.json`.

## Coverage (276 unlocked)

Configured Collection values are largely present. Every unlocked car has a catalog row. Parts are recorded on 275 cars. Exact upgrade installed/remaining credits are present for 263. All 14 EVO-active cars resolved a reference bundle and none are incomplete. Endpoint selection is `withhold` on all 276 because no per-car provider is stored and no workspace preference was applied.

| Metric | Present | Missing |
|---|---:|---:|
| Top speed | 272 | 4 |
| Acceleration | 268 | 8 |
| Handling | 268 | 8 |
| Nitro | 265 | 11 |
| Rank | 274 | 2 |
| Owned-star rank target | 273 | 3 |
| Parts block | 275 | 1 partial |
| Upgrade costs exact | 263 | 13 |
| Blueprints | 0 | 276 |
| Maximum air speed calculated | 14 | 262 |
| Corrected real air calculated | 0 | 276 (14 `reference_only`, 262 unavailable) |
| EVO status | 14 resolved | 262 not applicable |

Gap rows by class: `provider_conflict` 18, `missing_personal` 315, `permission_gated` 816, `unsupported_calc` 770. No per-car defect class remained after treating empty acceleration/handling/nitro provenance as the exporter contract (dynamics rows do not carry a provenance string; rank and speed rows do).

Prioritized actionable groups:

- **Upgrade-cost conflicts (12).** Schedule conflict blocks exact installed/remaining credits.
- **Configured value unavailable.** Top speed 4, acceleration 8, handling 7, nitro 9, rank 2. Mostly custom configurations. Named rows are in the private audit, not here.
- **Catalog metric conflicts.** Handling on 1 car, nitro on 2, owned-star rank target on 3. Six cars are `calculation_blocked`; 19 cars carry at least one catalog conflict even where a metric still publishes.
- **One partial parts row.** Epic counts missing on one car, so its upgrade schedule cannot close.
- **Blueprints (276).** No blueprint inventory is recorded. `missing_personal`.

Operator-choice and expected product behavior, not data defects:

- **136 gold-max cars** withhold air and nitro-mode speeds because no endpoint provider is selected (`permission_gated`). The other **126** non-gold-max packages do not interpolate those speeds (`unsupported_calc`).
- **14 EVO** cars calculate maximum air speed. Their corrected real air stays `reference_only`.
- Standard-extended published absolutes stay **permission_gated** until reuse is authorized and attested. That is one report-level gate, not 276 rows.

## 57 → residual gaps after A/B/C variants

Baseline (variant **A** withhold / estimates off): [RECONCILIATION-57.md](RECONCILIATION-57.md).

After prefer-A9Garage (**B**) and authorized estimates (**C**): [VARIANT-COMPARISON.md](VARIANT-COMPARISON.md).

| Lens | Non-blueprint actionable |
|---|---:|
| A (withhold, estimates off) | 57 |
| Resolved by A9Garage preference | 10 cells (incl. 3 rank targets + 12 Cilindri handling/nitro) |
| Resolved by estimates (B→C) | 33 cells (incl. Devel/Venom primaries as `estimated`) |
| Residual on C | **19** (12 upgrade-cost conflicts + F40/Onyx rank + Corvette epic parts) |

Fixture checks: Venom **4787/4889** and Devel **4932/5038** match. F40/Onyx OCR ranks inspected only — **not applied**. **No confirmed product defect**; no implementation PR.

Private exports: `variant-A-withhold/`, `variant-B-a9garage/`, `variant-C-a9garage-estimates/`, plus `variant-comparison.json` and `residual-gaps-variant-C.csv` under `~/GarageLedger-Backups/final-acceptance/`.

## Stop line

See [EXECUTION.md](EXECUTION.md). Do not convert tw5126 / `fdd44f8b`, apply `db/008_performance_catalog_releases.sql` on operator PG, enable either storage flag, or redeploy, without a new explicit authorization naming the target database and owner.
