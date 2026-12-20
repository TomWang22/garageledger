# GarageLedger

**Import. Reconcile. Compare. Preserve.**

GarageLedger is an independent, local-first data management companion for Asphalt Legends. Its engineering goal is to reconcile incomplete third-party exports, versioned reference datasets and human observations without inventing values or destroying provenance. The game provides a concrete case study in ETL, schema drift, identity resolution, human-in-the-loop validation, persistent state, analytical interfaces and deployment automation.

## Why build it?

An A9Garage export records ownership and progression but omits performance measurements, maximum stars, classes, component selections and costs. A rank is not a unique description of an upgrade configuration. The public catalog and rendered personal cards are distinct data sources; neither is proof of actual in-game performance. GarageLedger maintains these boundaries and lets a user review candidates before committing verified values.

```mermaid
flowchart LR
  A[Ownership JSON] --> I[Identity reconciliation]
  B[User-visible garage capture] --> P[Strict parser]
  P --> I
  C[Authorized public reference data] --> V[Versioned catalog validator]
  V --> D[(PostgreSQL catalog)]
  D --> I
  I --> Q[Review candidates / reject ambiguities]
  Q --> H[Human confirmation against game]
  H --> S[Personal workspace]
  S --> E[Comparison and analytics]
  S --> X[Lossless JSON backup]
  S --> R[(PostgreSQL snapshot)]
```

## Architecture and runtime

```mermaid
flowchart TB
  subgraph Personal[Accepted personal stack]
    V1UI[Vite 5191 HTTP/1.1]
    V1API[Node API 8791 HTTP/1.1]
    Browser1[Browser] --> V1UI
    Browser1 --> V1API
    V1API --> PG[Postgres 127.0.0.1:5556]
  end
  subgraph V2[Parallel v2 origin]
    Browser2[Browser] -->|TLS HTTP/2| Caddy[Caddy 8444]
    Caddy -->|HTTP/1.1| Dist[dist files]
    Caddy -->|HTTP/1.1| V2API[Node API 8792]
    V2API --> PG
  end
  subgraph Colima[Colima Docker runtime]
    ISO[gl-ci-accept-pg :5556]
    Live[Compose live :5545 untouched]
    ETL[Auction ETL :5544 untouched]
  end
  PG --> ISO
```

```mermaid
flowchart LR
  Overview --> Garage[My Garage]
  Garage --> Compare
  Garage --> Investment
  Import[Import and Review] --> Garage
  Settings --> API[Loopback API / Postgres]
```

React/Vite for interaction; Node and PostgreSQL for local snapshot persistence and normalized personal tables with optional dual-write; Python and JavaScript for extraction/validation. Primary UI workspaces are Overview, My Garage, Compare, Investment, Import & Review, and Settings. Local-mode API remains loopback-only. Production multi-user isolation requires live Supabase two-account acceptance (not claimed until evidenced).

Kubernetes / K3s is **not** a development or V1 dependency. Optional example manifests remain under `k8s/` and are untested.

## Accepted isolated stack (one-command boot)

Personal garage on this Mac: **http://127.0.0.1:5191** · API **8791** · Postgres **5556**. If a port is dead:

```sh
make boot
make status
make backup
```

Equivalent scripts: `./scripts/gl-boot.sh` and `./scripts/gl-backup-postgres.sh`. Restore stays gated: `GL_RESTORE_CONFIRM=restore-5556 make restore BACKUP=/path/to/pg-5556-<ts>`.

See [backup, wake, and recovery](docs/BACKUP-AND-RECOVERY.md). Never point these scripts at 5545 or 5544.

v2 product origin (TLS HTTP/2, production UI, API 8792, same Postgres 5556):

```sh
make v2
make v2-status
```

See [v2 infrastructure](docs/V2-INFRA.md), [ADR 0001](docs/adr/0001-http2-at-the-v2-origin.md), and the [v2 bug runbook](docs/V2-RUNBOOK.md). Browsers speak HTTP/2 to Caddy **8444**; API **8792** stays HTTP/1.1. v1 **5191 / 8791** stays up.

## Quick start (Colima Docker + Compose)

**v0.8.3 primary path: Docker Compose.** Host PostgreSQL port **5545** avoids Auction ETL **5544**, **5440** and standard **5432**. Availability must still be checked. Do not restart Colima or touch other containers. See [deployment and GitHub runbook](docs/DEPLOYMENT.md).

```sh
cp .env.example .env   # set GL_DB_PASSWORD and GL_BOOTSTRAP_TOKEN (openssl rand -hex 32); see docs/AUTH.md
lsof -nP -iTCP:5545 -sTCP:LISTEN
docker compose -p garageledger up -d db
./db/migrate.sh
npm ci
```

In separate terminals run `npm run api` and `npm run dev`. Open http://localhost:5173. API health: http://127.0.0.1:8787/health. Change `GL_DB_PORT` only if 5545 is occupied. Historical K3s notes: [legacy setup](docs/LEGACY-SETUP.md).

Forgot a `local_account` password? The installation operator can run
`scripts/gl-admin-reset-password.sh`. See [administrative password recovery](docs/AUTH.md#administrative-password-recovery).

## Personal extraction workflow (experimental)

1. Export A9Garage JSON and import it into GarageLedger. Apply preview.
2. Open the corresponding A9Garage garage in Chrome, clear filters and expose all cards. Select mph or km/h consistently.
3. Review `tools/capture_garage.js`; run it as a DevTools Sources snippet on that page and select the exact original export. Download the capture. No external network calls or hidden storage access.
4. Import the capture in GarageLedger. Preview parsed/rejected counts and apply. In My Garage > Bulk edit, expand Website capture and choose Use as draft. Check against the actual game before verifying. Rank is not inferred from a card. Unsupported rows remain raw, not guessed.
5. Download complete JSON backup, optionally save to PostgreSQL in Settings. Comparisons use verified current values only.

See [extraction runbook](docs/EXTRACTION.md) for failure handling, [catalog documentation](docs/CATALOG.md) for reference publication, and [Cursor handoff](CURSOR_TASKS.md) for the next implementation milestone.

## Verification and boundaries

Historical v0.4 baseline: 11 Node tests passed including the December 8 export (300 records, 276 unlocked, 24 locked). Parser tests use synthetic card-text fixtures modeled on supplied screenshots, not a live DOM. The parser retains the first, second and optional third visible values separately; their semantics require validation. Browser capture, React build, PostgreSQL and K3s integration remain untested in this environment. No real upgrade-cost/EVO dataset is bundled; permission and data endpoint discovery remain unresolved. No user garage files are included in the project ZIP. Do not use this as a production multi-user service.

## Attribution

A9Garage is an independent external source, not a partner. Its public catalog and EVO Lab are research references. Check applicable terms and source permissions before automated collection or redistribution. No game images or third-party catalog dump is bundled. GarageLedger is not affiliated with Gameloft or A9Garage.

## v0.5 alpha continuation — towards V1

This release adds a review queue, data-coverage dashboard, sortable current-stat comparisons, reference-cost accounting with coverage, source page, optional Supabase account development integration, and a Chrome MV3 capture extension. It retains the v0.4 importer and K3s deployment. Current personal persistence is explicit snapshot save/restore, not normalized or automatically synchronized.

### Capture without pasting into DevTools

Open Chrome `chrome://extensions`, enable Developer mode, choose **Load unpacked** and select `extension/`. On the visible A9Garage garage, open the extension, choose the matching original JSON, and capture. Import the downloaded candidate file into GarageLedger. The extension uses activeTab and scripting only, makes no network requests, and never collects cookies. It is experimental and its selectors require actual DOM validation. No public extension distribution yet.

### Accounts and release gates

See [account setup](docs/AUTH.md) and [V1 acceptance matrix](docs/V1-GATES.md). The account forms and server identity adapter are implemented but not live-tested. The release is still an alpha; production authentication, database isolation and extraction coverage are not proven.

```mermaid
flowchart LR
 A[Supabase Auth] -->|Bearer token| B[Loopback API]
 B -->|Verify token with provider| A
 B -->|Provider UUID workspace key| C[(PostgreSQL snapshots)]
 D[Guest browser storage] --- E[Separate account browser storage]
 E -->|Explicit save / restore| B
```

19 dependency-free Node tests passed with the actual December 8 export supplied as a private fixture. Identity tests mock the provider; they are not end-to-end security tests. See release gates for remaining runtime checks.

## v0.6 alpha — quick configuration

A new Quick configuration workspace separates ownership stars, upgrade-equivalent profile and missing EIPs by attribute. Stock and star profiles are loaded from the existing catalog cache. Validated uniform additive effects can adjust stats and rank independently. Unsupported values remain unknown. Candidates are stored separately from observations and can be loaded into Bulk edit for verification. See [contract and remaining gates](docs/QUICK-CONFIG.md).

```mermaid
flowchart LR
 A[Ownership JSON] --> B[Owned stars and profile hint]
 C[Versioned catalog] --> D[Quick configuration]
 B --> D
 D --> E[Reference candidate]
 E --> F[Explicit in-game review]
 G[Manual stats] --> F
 F --> H[Verified observations]
 H --> I[Comparison]
```

Verification: 26 Node tests and one Python normalization test passed in the packaging environment. React dependency installation/build, browser and database integration are not verified. Full provider catalog and exact slot effects are not included.

## v0.7 alpha — catalog staging and batch enrichment

The new offline ASEC text adapter (`tools/asec_import.mjs`) normalizes star profiles and asymmetric part requirements, converts speed units, and reconciles cumulative prices before emitting a complete cost schedule. See [ASEC ingestion runbook](docs/ASEC-INGESTION.md). Quick Configuration now has Individual and Batch tabs; batch saves reference candidates, never verified observations. `tools/batch_audit.mjs` reports eligible versus blocked records. This release does not include a live scraper or an acquired external dataset.

```mermaid
flowchart LR
  A[Authorized rendered capture] --> B[Explicit identity and unit mapping]
  B --> C[Parser and cost reconciliation]
  C --> D[Staged catalog JSON]
  D --> E[Reviewed catalog publication]
  E --> F[(PostgreSQL)]
  F --> G[Batch reference candidates]
  H[Ownership export] --> G
  G --> I[Human verification]
```

## v0.8 alpha — multi-source catalog

See [Multi-source integration](docs/MULTI-SOURCE.md) for architecture, acquisition instructions and remaining limitations. The API now merges the latest per-provider reference record for each mapped car, preserving field provenance and conflicts. Data sources includes a coverage matrix. The offline rank adapter retains published gains without claiming validation. A direct final-star no-EIP endpoint avoids unnecessary estimation. Current observations remain independent of reference candidates. 43 JavaScript tests and one Python normalization test pass; browser and database runtime tests are outstanding.

## v0.8.1 acquisition readiness

See [Acquisition and effect evidence](docs/ACQUISITION.md) for the local reference capture, SHA-256 staging and per-EIP observation audit workflow. These utilities preserve raw evidence; they do not establish an authorized live dataset or automatically validate increments. The quick configuration engine now rejects unknown EIP keys and refuses to save fully blocked candidates. No new database migration. Live acquisition, browser build, PostgreSQL and authentication remain unverified.

## v0.8.2 infrastructure handoff

Default host PostgreSQL port standardized to 5545. Packaged K3s examples were introduced; live cluster verification remained outstanding.

## v0.8.3 Compose baseline

Docker Compose on the existing Colima Docker runtime is the primary development database path. Compose project `garageledger`, dedicated network/volume, host port 5545, PostgreSQL 17. Kubernetes manifests are retained only as optional untested examples and are not required for V1. See [deployment/GitHub runbook](docs/DEPLOYMENT.md), [acquisition](docs/ACQUISITION.md) and [Cursor tasks](CURSOR_TASKS.md).

## v0.8.4 live reference acquisition

Observed ASEC Netlify `carSingle`/`carsList` and A9Garage public `api_cars_lite.json` feed reviewed importers (`tools/asec_json_import.mjs`, `tools/a9_lite_import.mjs`) with explicit identity mapping (`src/identity-map.js`). Browser capture normalization remains supported. Raw provider dumps and personal garage exports stay private. Cohort acquisition, coverage measurement and local catalog publish are evidenced in [acquisition](docs/ACQUISITION.md); validated slot-specific EIP effects are still outstanding.

## v0.8.5 upgrade effects engine

Configuration calculation now lives in `src/upgrade-effects.js` with catalog publication safeguards (`src/catalog-release.js`). Direct stock / star / no-EIP endpoints are preferred. Slot-specific effect records support validated additive gains only; derived package averages stay unvalidated candidates. Unknown game versions are never auto-compatible. Reuse authorization (local research) is separate from redistribution permission. Quick Configuration and Batch Enrichment show owned stars, upgrade profile, installed/missing EIPs, future locked slots, field-level status and provenance without overwriting confirmed observations. Measured Dec 8 garage coverage and cohort checks are documented in [acquisition](docs/ACQUISITION.md) and [quick config](docs/QUICK-CONFIG.md). Independently validated EIP effects, normalized personal storage and production tenant isolation remain outstanding.

## v0.8.6 independent onboarding

Core product use does **not** require an A9Garage account. The Onboarding workspace supports optional JSON import, screenshot intake with manual correction (OCR not claimed), and catalog-based garage creation with class filters, owned-star/upgrade-profile independence, presets and review before apply. Acquisition review preserves confirmed observations and keeps tracker/reference/calculated values distinct. See [personal acquisition](docs/PERSONAL-ACQUISITION.md). Optional MV3 capture remains user-initiated with minimal permissions. Local OCR evaluation is a follow-up milestone.

## v0.8.7 screenshot extraction

Local **tesseract.js** OCR extracts labeled A9Garage vehicle-card fields in-browser (no external upload). Unsupported layouts fall back to manual intake. Tracker-displayed values stay distinct from verified in-game observations; owned stars are not inferred from unreliable OCR alone. See [screenshot OCR](docs/SCREENSHOT-OCR.md) and [personal acquisition](docs/PERSONAL-ACQUISITION.md). In-game layout coverage and general OCR reliability remain limited to measured samples.

## v0.8.8 garage enrichment and reconciliation

Unified acquisition candidates and a garage completion review mode reduce manual completion effort without inventing stats. My Garage → Completion prioritizes stock confirmation, upgrade profiles, EIP configuration, missing fields, OCR/manual needs, EVO/OC, identity and reference conflicts. Calculated candidates never overwrite verified observations. Quick Config treats total-only EIP counts as ambiguous. See [personal acquisition](docs/PERSONAL-ACQUISITION.md) and the v0.9.0 [normalized persistence design](docs/NORMALIZED-PERSISTENCE.md). Measured coverage remains the acceptance metric — not catalog identity matches alone.

## v0.9.0 normalized personal persistence

Additive PostgreSQL tables model personal garages, configuration revisions, field-level metric observations, acquisition candidates, slot states and private evidence while **keeping** `workspaces` JSONB snapshots. Default `GL_PERSONAL_STORE=dual` writes both representations transactionally; set `jsonb` to disable normalized reads/writes. Backfill with `tools/workspace_backfill.mjs` (dry-run first). See [normalized persistence](docs/NORMALIZED-PERSISTENCE.md). Production tenant isolation / RLS remain outstanding ([AUTH.md](docs/AUTH.md)).

## v0.9.1 persistence hardening

Incremental normalized sync keeps stable vehicle/revision UUIDs and soft-removes absent cars instead of delete-all reconstruction. Per-metric provenance is stored independently. Nonempty Dec 8 acceptance (`tools/acceptance_backfill.mjs`) must pass before tagging v0.9.0. Authentication, RLS and two-account isolation ship in a separate PR.

## v0.9.1 authentication and tenant isolation

Supabase account mode verifies bearer tokens server-side and scopes personal tables with PostgreSQL RLS under `garageledger_app`. Local mode is loopback-only and rejected in production profiles. Guest→account migration is preview-only (never auto-merge). See [AUTH.md](docs/AUTH.md). Real two-account Supabase HTTP acceptance remains an operator gate before production claims.

## v0.9.2 product HCI refinement

Primary navigation collapses into six workspaces. My Garage hosts Collection, Bulk edit, Completion, Quick config and Parts. Compare supports explicit current/stock/gold-max/reference modes with provenance labels and never substitutes gold-max for missing verified current stats. Import & Review unifies acquire, review queue, file import, sources and history. Investment shows exact remaining cost only for complete schedules and labels partial known-slot bounds. Design tokens live in `src/style.css`. Playwright primary-workflow regression: `npm run test:e2e` (synthetic data only). Live Supabase authentication acceptance remains blocked without project credentials — continue local-mode refinement. Do not publicly deploy until production auth and isolation gates pass.

## v0.9.3 data quality and local-first release candidate

Fresh Dec 8 coverage after joining authorized local A9Garage **details** (intermediate star profiles + upgrade costs) with the existing lite/ASEC cohort: requested-profile calculability **71 → 259**, batch-eligible **70 → 225**, validated EIP effects still **0**. Isolated operator acceptance owner `acceptance-v093` does not overwrite `local`. Auth operator guide: [AUTH-SETUP.md](docs/AUTH-SETUP.md). Consolidated matrix: [RELEASE-ACCEPTANCE.md](docs/RELEASE-ACCEPTANCE.md). Local-first RC is not blocked solely by missing optional Supabase credentials; public hosting remains blocked. Raw provider JSON stays private; redistribution is not authorized.


## v1.0.0-rc.1 — local-first release candidate

Package version `1.0.0-rc.1`. Supported scope is **local-first** operation (loopback API, local PostgreSQL, optional auth config). Hosted multi-user production remains unvalidated while live Supabase acceptance is blocked.

- Fresh install probe: [CLEAN-INSTALL.md](docs/CLEAN-INSTALL.md) (`garageledger-fresh` on port 5546; never touches 5545/5544)
- Synthetic demo: `node tools/seed_demo_workspace.mjs` then import `fixtures/demo-workspace.json`
- Manual-rank vehicles may receive **performance-only** batch candidates; imported rank is preserved and calculated rank is not applied
- Evidence matrix: [RELEASE-EVIDENCE-v1.0.0-rc.1.md](docs/RELEASE-EVIDENCE-v1.0.0-rc.1.md)
- Operator checklist: [OPERATOR-WALKTHROUGH.md](docs/OPERATOR-WALKTHROUGH.md)

Do not tag `v1.0.0` final from this RC automatically. Create `v1.0.0-rc.1` only after PR merge and post-merge verification.
