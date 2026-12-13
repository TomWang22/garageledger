# Stage G delivery — EVO release stabilization and recovery

**Stacked on:** `feat/pr69-evo-personal-reconciliation` (Stage F, `5574d1f`)  
**Branch:** `feat/pr71-evo-release-stabilization`  
**Status:** Recovery tooling, rehearsal evidence, isolation and regression tests, measurements, HCI capture. **No RC2 tag. No permanent cutover. No pointer activated anywhere. No writes to 5545 / 5544. tw5126 read only (revision 4, unchanged).**

## Scope shipped

| Requirement | Delivered | Location |
|---|---|---|
| Authenticated PostgreSQL recovery backup incl. personal `evo_configuration` | `pg_dump -Fc` + roles + read-only recovery snapshot (configs, fingerprints, pins, checks) | `scripts/gl-evo-backup.sh`, `tools/evo-release-recovery.mjs` |
| Versioned EVO catalog release backup + pin metadata | private reference document + publish dry-run fingerprints; release rows re-hashed into `evo/releases/*.json` when 006 is present | same |
| Reference-selection + component recovery checks | nine statuses mirroring the runtime loader | `tools/evo-release-recovery.mjs` |
| Disposable restore rehearsal, 5556 only | four-phase rehearsal into prefix-guarded `gl_restore_rehearsal_*` databases | `scripts/gl-evo-restore-rehearsal.sh`, `tools/evo-restore-rehearsal-seed.mjs`, `scripts/gl-lib.sh` |
| Cross-account isolation verification | two-account API test + snapshot isolation summary | `tests/integration/evo-cross-account-isolation.test.js` |
| Browser regression D + E + F | 4 Playwright tests + manual checklist | `e2e/evo-stage-g-regression.spec.js`, `tests/helpers/evo-stage-g-fixture.js` |
| Startup and payload measurements | build assets + API cold start / lazy-load timings | `tools/evo-release-measure.mjs` |
| Desktop / mobile HCI capture | 5 screens × 2 viewports with metrics | `tools/evo-stage-g-hci-capture.mjs` |
| Runbook | | `docs/EVO-RELEASE-RECOVERY.md` |

### Existing untracked scripts

`scripts/gl-lib.sh` is committed and extended with isolated-stack helpers
(`GL_ISOLATED_PORT=5556` is fixed, not read from the environment; rehearsal DB
create/drop require the `gl_restore_rehearsal_` prefix). `scripts/gl-isolated-accept-stack.sh`
is committed unchanged because the runbook depends on the 5556 stack it
starts. `gl-backup.sh`, `gl-verify-backup.sh`, `gl-restore-rehearsal.sh` and
`gl-safe-start.sh` stay untracked: they encode the RC1 freeze on 5545
(pre-auth, `garageledger-db-1`, rehearsal on 5560). Committing them would imply
they are valid for the post-auth stack, which they are not.

## Rehearsal on 5556 (2026-12-13)

Backup `~/GarageLedger-Backups/evo-recovery-stage-g-20261213-141425` (`BACKUP_STATUS=COMPLETE`, 15 checksummed files, dump 1,970,011 bytes).

| | Source 5556 `garageledger` |
|---|---|
| Migrations | 002–005 (no 006 → `catalog.status = not_migrated`, no releases, no pointers) |
| Accounts / workspaces | 3 / 7 (4 `account:` + 3 legacy integration slots) |
| Saved `evo_configuration` | 0 (tw5126 has 13 EVO-flagged cars and no saves, consistent with the Stage F audit) |
| Isolation summary | `ok: false` — `account:aaaaaaaa…` and `account:bbbbbbbb…` have no account row. These are fixtures written by the existing `tests/integration/tenant-rls.test.js` into the 5556 public schema, not real accounts. Left in place (not Stage G's to delete) |
| Private reference | `evo-reference-normalized.json` sha256 `db3793f5…9e42`; dry-run releases `asec-evo` `18081fb2…db30` (14 vehicles / 406 parts), `a9garage-evo` `e72cc13c…5b241` (17 / 493) |

Rehearsal `rehearsals/20261213_141450`:

| Check | Result |
|---|---|
| Checksums | 15 verified |
| Source drift since backup | none |
| Phase 1 — restore + compare with backup | ok (0 differences across accounts, workspaces, configs, releases, pointers, events, pins, checks) |
| Phase 2 — republish from backed-up document | releases 38 / 39 published; **fingerprints equal the backup** for both providers |
| Phase 2 — seeded recovery checks (7) | all as expected: `recoverable`, `recoverable_incomplete`, `component_missing`, `release_unavailable` (retired id), `pointer_inactive`, `release_vehicle_missing`, cross-provider pin → `release_unavailable` |
| Phase 2 — release content files | both re-hash; `pointer_activated=false` |
| Phase 3 — dump/restore round trip | ok |
| Phase 4 — source unchanged | ok |
| Rehearsal databases remaining | 0 |

Workspace revisions and `md5(state)` for all 7 source workspaces were recorded
before the runs and diffed after backup, rehearsal, measurement, and the
integration and e2e suites: identical (tw5126 `account:fdd44f8b…` revision 4, `ee7a50a3…5e75`).

## Measurements (2026-12-13)

`~/GarageLedger-Backups/evo-stage-g-measure-20261213.json`

| Metric | Value |
|---|---|
| Production build | 1.25 s; JS 825,405 B (243,174 B gzip), main chunk 807,987 B / 235,773 B gzip; CSS 60,894 B |
| Private reference in bundle | no (12 sentinel strings checked) |
| Publish into throwaway schema | 141 ms; `evo_parts` 1.56 MB, `car_versions` 106 KB on disk |
| API cold start (spawn → `/health`) | 113 ms |
| Release list | 526 B, 8.9 ms, `activated: false` |
| Per-car lazy load, 17 vehicles pinned | mean 63.6 KB (min 31.5 KB A9-only, max 76.9 KB); mean 11.3 ms, p95 21.9 ms |
| Unpinned, no pointer | 66 B, `row: null` |
| tw5126 cohort (13 cars, Stage F audit ids) | 13 requests, 830,845 B, 150 ms sequential |

The reference index is not part of startup: no EVO bytes load until a cohort
car renders, and each load is one car. The main JS chunk exceeds Vite's 500 kB
warning; that predates Stage G.

## HCI capture (2026-12-13)

`~/GarageLedger-Backups/evo-stage-g-hci-5574d1f/` (synthetic fixture, mocked API)

| Viewport | Steps captured | Horizontal overflow | Page errors / writes |
|---|---|---|---|
| Desktop 1440×900 | 5 / 5 | 0 px everywhere | 0 / 0 |
| Mobile 390×844 touch | 5 / 5 | 0 px everywhere | 0 / 0 |

Mobile controls under 44 px: Collection 42 (section tabs and filter chips at
37 px tall), Compare 28 (class chips 35×37), reconciliation 8 (native 13 px
checkboxes, 29 px **Reconcile** buttons), focus editor 18 (native radios, 39 px
selects), Import & Review 1. Most come from the shared button and form styles;
the 29 px **Reconcile** button and the bare checkboxes and radios are specific to
the EVO panel. Recorded as an HCI follow-up; not fixed in Stage G.

## Findings (not fixed here)

1. **Retired pin next step is generic.** When a saved pin points at a retired
   release and no other bundle is served, reconciliation shows next step
   `reference_unavailable` ("No EVO reference catalog is loaded for this
   vehicle"), while the Tuned column correctly says the saved release is no
   longer available. Withholding is correct; the copy should point to
   `release_unavailable`. Pinned by `e2e/evo-stage-g-regression.spec.js` so a fix shows up as a deliberate test change.
2. **Orphan fixture workspaces on 5556** (above). Harmless; the snapshot's isolation summary reports them, and a future cleanup belongs with the tenant-RLS test.
3. **Mobile touch targets** (above).

## Tests

- `tests/evo-release-recovery.test.js` (13) — plan guards (5544 refused, non-5556 snapshot needs confirmation, compare 5556 only), inventory, pins, all recovery statuses, isolation summary, drift detection, private writes + content re-hash, seed and measure guards, static read-only and script-safety checks.
- `tests/integration/evo-release-recovery.test.js` (2, disposable schema on 5556) — two accounts, v1/v2 releases, statuses, no pointers, row counts unchanged, drift sections; pre-006 → `catalog_not_migrated`.
- `tests/integration/evo-cross-account-isolation.test.js` (1, disposable schema on 5556) — see runbook.
- `e2e/evo-stage-g-regression.spec.js` (4) — pinned lazy loads once per cohort car; Collection + Compare from the pinned release; reconciliation tiers (calculable Rank 2,698, retired withheld, flag-only unmapped); Import & Review deep link; mobile overflow.
- Regression: `npm test` 1,097 pass / 0 fail / 1 skip; EVO integration 9 pass / 1 opt-in skip; Stage C/D/F/G e2e 19 pass (DB-backed ones on 5556); `vite build` OK. No leftover `gl_%` schemas or rehearsal databases.

## Release readiness (stacked tip)

| Gate | Status |
|---|---|
| Recovery backup of the post-auth stack incl. EVO saves | ✅ rehearsed on 5556 |
| EVO releases reproducible from the private document | ✅ same fingerprints after restore + republish |
| Pins / component checks survive restore | ✅ (synthetic account; no real saves exist yet) |
| Cross-account isolation of EVO pins and catalog | ✅ |
| D + E + F browser regression | ✅ automated; manual checklist in runbook |
| Payload / startup budget | ✅ lazy per-car ≤ 77 KB; no startup cost |
| Desktop HCI | ✅ |
| Mobile HCI | ⚠️ touch-target follow-up |
| Retired-pin copy | ⚠️ finding 1 |
| Live catalog pointer | ⛔ not activated (out of scope; needs operator authorization) |
| Permanent cutover / RC2 tag | ⛔ not performed; needs explicit operator authorization |

## Not done (by design)

- No RC2 tag, no cutover, no pointer activation (including in disposable databases).
- No reads or writes against 5545 or 5544. tw5126 was read only through read-only sessions and `pg_dump`.
- No change to credentials, operator configuration, or existing backups.
