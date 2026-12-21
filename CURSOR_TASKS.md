# Cursor handoff — next milestone

Continue this repository, not a rewrite. First inspect README, src/model.js, src/display-capture.js, tools/capture_garage.js, db/001.sql and k8s/. Preserve existing pages, current-only comparisons, green/red deltas, star counts, backups and local API. Do not fabricate catalog data or claim production readiness.

## P0 — establish a working baseline
- Install dependencies, generate lockfile, run tests and build. Start React and inspect in browser; fix compilation/runtime issues. Use isolated Postgres `gl-ci-accept-pg` on host port **5556** (`make boot`). Do not start retired Compose project `garageledger` on **5545**. Do not enable Kubernetes/K3s or restart Colima. Never touch Auction ETL containers, networks, volumes or port 5544. Run `./db/migrate.sh --target=isolated` and verify health, save/restore, volume persistence and revision conflicts. Never delete the GarageLedger volume or reset credentials blindly.
- Use the actual A9Garage ownership export provided locally (not committed). Capture one class first, inspect real DOM and record redacted HTML fixtures for representative cards. Update selectors from evidence, not guesses. Match stable IDs where exposed; otherwise unique names with explicit ambiguity review. Ensure no hidden credentials or private storage are collected.
- Implement robust extraction of rendered per-row columns, units, rank roles, stars, class, max stars and extra nitro badges only when semantically identified. Preserve raw values and labels; reject unknown layouts. Test virtualized or filtered card coverage; add batch capture merge/report. Do not promote website data to verified observations. Make candidate review explicit and class-wide; show counts and unresolved records.
- Run full 276-car acceptance test and report actual coverage. Validate import, draft use, correction, verify, comparison and JSON round-trip in browser. Check no verified values overwritten or silently lost.

## P1 — public catalog acquisition
- Investigate public car list/detail resources and EVO/upgrade calculator network requests. Record exact source URLs, schemas, units, version, attribution and authorization. Prefer maintainer-provided structured dataset. No recursive collection until permissions confirmed. Build isolated adapter and tests only for observed shapes. Costs and EVO effects must preserve raw semantics, not assume additive stats.
- Publish a staged catalog transactionally; report differences and completeness. Maintain stable car IDs and versioned reference records. Add class/max-star enrichment without changing personal observations. Test new game updates and missing records.

## P2 — production data model and UX
- Refactor large main.jsx into routes, shared design components and feature modules. Keep comparison visualizations in tabs; default two-car cards, larger selections table. No arbitrary comparison cap. Preserve keyboard focus during bulk edits.
- Normalize personal records, upgrade stages, EIP slots, EVO owned/equipped parts, observations and comparison lists; migration from JSONB must be lossless and tested. Implement authentication and OAuth with proper user isolation, least privilege and cross-user tests before deployment. Do not expose unauthenticated local API.

## Deliverables per milestone
Actual code changes, automated test evidence, browser screenshots with synthetic or consented data, measured capture coverage, known failures, migration/rollback instructions. Do not mark a feature completed merely because source code exists. No personal export, credentials, HARs or database dumps in Git. Update README and architecture docs to describe implemented behavior only. Keep A9Garage complementary, not a simulator clone.

## v0.5 alpha handoff
Start with docs/V1-GATES.md and docs/AUTH.md. Test the MV3 extension against the actual garage before changing selectors. Report extraction coverage and include sanitized DOM fixtures. Test optional account mode against real Supabase using two accounts and verify the account UUID is server-derived; do not expose local mode. Verify the Investment page against an authorized complete cost schedule. Split main.jsx only after regression tests preserve current behavior. Do not tag 1.0 until every V1 gate has measured evidence.

## v0.6 handoff
Read docs/QUICK-CONFIG.md first. Preserve the new Quick configuration page and tests. Implement source acquisition and strict nested profile validation before publishing real data. Test stock at six owned stars, intermediate star profiles, no EIP vehicles, locked EIP slots, partial EIPs, missing effects, EVO/OC and stale observations. Finish batch confirmation and individual slot effects before release. Do not treat reference candidates as verified. Run the profile audit on the user's private export and report actual coverage. Keep Colima namespace and credentials intact.

## v0.7 priority handoff
Read docs/ASEC-INGESTION.md. Obtain permission and capture real rendered fixtures for at least one vehicle per class, including no-EIP, asymmetric requirements and missing stats. Confirm units and car identity; compare each cumulative total. Test actual browser text against the adapter before bulk acquisition. Implement a field-level multi-provider merge with explicit conflict reporting and provenance; acquire and validate A9Garage rank and stat effects. Run npm install, npm run build, browser tests, existing Colima database tests, and authenticated isolation tests. Keep existing namespace and volume. Do not publish or mark V1 complete until launch gates pass.

## v0.8 continuation (supersedes earlier multi-source merger task)

Read docs/MULTI-SOURCE.md. Verify live captures on a small authorized sample, explicitly map IDs and game versions, compare the actual rendered formats against the parsers, and run the merge audit with the private garage export. Resolve discrepancies before publishing; do not loosen validation to increase coverage. Test actual PostgreSQL GET /catalog with two complementary releases and a conflicting release; verify coverage UI and stale candidate protection in browser. Acquire independent evidence of stat and rank increments, including intermediate-star EIPs, and implement slot-specific effects only when supported. Next priorities: normalized personal storage and tenant isolation, browser accessibility and production acceptance. Keep the existing garageledger namespace and database volume; do not reset credentials. No V1 tag until documented acceptance gates pass.

## v0.8.1 immediate handoff
Read docs/ACQUISITION.md. Run the existing test suite, then capture authorized real public car pages using tools/capture_reference_page.js and stage them with tools/capture_review.mjs. Compare actual layouts to the offline parsers, add sanitized fixtures, and measure batch enrichment against the private export. Do not invent API endpoints or mark effect evidence validated merely because repeated deltas agree. Implement source compatibility and slot-specific effect handling after evidence is obtained. Preserve the v0.8 functionality and existing Colima database.

## v0.8.2 deployment and repository checkpoint

Packaged K3s handoff. Superseded for local development by v0.8.3 Compose baseline.

## v0.8.3 Compose and GitHub baseline

Read docs/DEPLOYMENT.md. Primary database path is Docker Compose project `garageledger` on Colima Docker (Postgres 17, host 127.0.0.1:5545, dedicated network/volume). Do not enable K3s, restart Colima, or interfere with Auction ETL. Kubernetes files under `k8s/` are optional untested examples only. Verify database persistence and API health. Preserve git history in `/Users/tom/garageledger-rc`, review staged files for private data and secrets, keep `package-lock.json`, and maintain the public GitHub repository `garageledger` (initially private; now public after the v0.8.4 merge). CI must use `npm ci`, unit tests, Vite build, Python normalization and isolated Postgres integration tests. After the baseline, continue acquisition, slot-specific effects, normalized persistence and auth — not additional infrastructure. Do not claim CI success without Actions evidence.

## v0.8.4 live reference acquisition

Read docs/ACQUISITION.md and docs/MULTI-SOURCE.md. Use observed ASEC Netlify `carSingle`/`carsList` and A9Garage `api_cars_lite.json` plus browser captures — do not invent endpoints or commit private dumps. Keep Auction ETL and Compose Postgres untouched. Expand `src/identity-map.js` with reviewed aliases only; fuzzy matches stay suggestions. Measure coverage with `tools/coverage_audit.mjs` against the private 276-car export. Publish only operator-attested local releases. Slot-specific EIP effect validation, game-version gates, normalized personal storage and auth remain outstanding. Do not mark v0.8.4 complete without acquisition evidence and CI.

## v0.8.5 upgrade effects and catalog integrity

Read docs/QUICK-CONFIG.md and docs/ACQUISITION.md. Continue from tagged `v0.8.4` / `main`. Feature branch: `feature/upgrade-effects-engine`. Implement configuration-driven performance/rank calculation using acquired reference endpoints and **validated** slot effects only. Do not auto-promote derived averages. Preserve catalog release metadata (acquisition time, game-version compatibility, reuse vs redistribution). Expand reviewed identity registry with conflict detection; keep fuzzy matching suggestion-only. Update existing Quick Config / Batch pages. Measure actual coverage against the private Dec 8 export. Keep Auction ETL (5544) and GarageLedger Compose Postgres (5545) untouched. Do not claim normalized personal storage or tenant isolation. Open PR #2; merge only after CI and acceptance checks pass.

## v0.8.6 independent personal acquisition

Read docs/PERSONAL-ACQUISITION.md. Continue from tagged `v0.8.5` / `main`. Feature branch: `feature/personal-garage-acquisition`. GarageLedger must work without an A9Garage account. Ship Onboarding paths (optional JSON, screenshot intake + manual correction, catalog build) and acquisition review that preserves verified observations. Do not claim OCR until evidenced. Keep extension optional, user-initiated, no credential/cookie collection. Reuse upgrade-effects engine. Open PR #3; merge only after CI. OCR automation is a separate milestone if unfinished.

## v0.8.7 automatic screenshot extraction

Read docs/SCREENSHOT-OCR.md. Continue from tagged `v0.8.6` / `main`. Feature branch: `feature/screenshot-extraction`. Integrate local Tesseract OCR into existing onboarding/review — not a disconnected OCR app. Evidence parsers on private screenshots; keep CI on synthetic fixtures; never commit private images. Do not invent EIP gains. Open PR #4; merge only after CI.

## v0.8.8 garage-wide enrichment and reconciliation

Read docs/PERSONAL-ACQUISITION.md and docs/NORMALIZED-PERSISTENCE.md. Continue from tagged `v0.8.7` / `main`. Feature branch: `feature/garage-enrichment-reconciliation`. Unify acquisition candidates, ship My Garage → Completion review mode, improve Quick Config total-EIP ambiguity handling, remeasure coverage against the private Dec 8 export, document normalized persistence for v0.9.0 without destructive migration. Preserve 95+ JS tests and 3 Postgres integration tests; add reconcile/completion coverage. Open PR #5; do not merge or tag until CI and acceptance pass. Keep Auction ETL (5544) and GarageLedger Compose (5545) untouched.

## v0.9.0 normalized PostgreSQL persistence

Read docs/NORMALIZED-PERSISTENCE.md and docs/AUTH.md. Continue from tagged `v0.8.8` / `main`. Feature branch: `feature/normalized-personal-persistence`. Ship additive personal tables, dual-write API (`GL_PERSONAL_STORE`), idempotent backfill, rollback docs. Do not destroy JSONB workspaces, restart Colima, or touch Auction ETL. Preserve prior JS + integration tests; add personal persistence coverage. Open PR #6; do not merge/tag until CI and persistence walkthrough pass. Production RLS / tenant isolation remain v0.9.1.

## v0.9.1 split delivery

1. **Persistence hardening** — `feature/persistence-hardening` / PR #7: nonempty Dec 8 acceptance, incremental stable sync, per-metric provenance. Do not tag v0.9.0 until nonempty acceptance passes.
2. **Auth + tenant isolation** — `feature/auth-tenant-isolation` / PR #8: Supabase hardening, RLS + runtime role, two-account tests, guest migration, local-mode safeguards. Do not claim production isolation until DB + real two-account acceptance pass.

After both merge: operator walkthrough (dual-write save/load/export + optional live Supabase two-account denial). Keep Auction ETL 5544 and GarageLedger 5545 untouched.

## v0.9.2 product HCI refinement

Continue from merged PR #7 + #8 / `main`. Feature branch: `feature/product-hci-refinement`. Prefer six primary workspaces; keep React/Vite. Ship Compare modes (`src/compare-modes.js`), Import & Review unification, My Garage tabs for Quick config/Parts, design tokens, Playwright e2e (`e2e/`). Live Supabase acceptance is blocked without credentials — document accurately in AUTH.md; do not invent success. Open PR #9; do not merge/tag until CI (including Playwright) and acceptance walkthroughs pass. Auction ETL 5544 and GarageLedger 5545 remain untouched. Outstanding research: validated slot-specific EIP effects, intermediate-profile coverage, larger OCR benchmark, owned-star glyph recognition, third-party redistribution authorization.

## v0.9.3 data quality and local-first RC

Continue from merged PR #9 / `main`. Feature branch: `feature/release-acceptance-data-quality`. Rerun Dec 8 coverage; consume authorized local A9 `api_cars_details` via `src/a9-details.js` (no redistribution). Run isolated operator acceptance (`tools/operator_acceptance_v093.mjs`). Auth: ship `docs/AUTH-SETUP.md`; live two-account remains blocked without credentials. Consolidate [RELEASE-ACCEPTANCE.md](docs/RELEASE-ACCEPTANCE.md). Open PR #10; do not merge/tag until CI + applicable acceptance pass. Do not retroactively tag v0.9.0–v0.9.2. Auction ETL 5544 / GarageLedger 5545 untouched.


## v1.0.0-rc.1 local-first release candidate

Continue from merged PR #10 / `main`. Branch: `feature/local-first-release-candidate`. No major features — coverage polish (manual-rank performance-only), clean-install probe, synthetic demo, docs/evidence, package `1.0.0-rc.1`. Open PR #11. Tag `v1.0.0-rc.1` only after merge + verification. Do not auto-tag `v1.0.0` final. Auction ETL 5544 / GarageLedger 5545 untouched.
