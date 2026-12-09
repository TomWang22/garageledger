# Release acceptance matrix

Current tracked release line: **1.0.0-rc.1** (local-first). This is not V1 and no public hosted service is deployed. See [RELEASE-ACCEPTANCE.md](RELEASE-ACCEPTANCE.md) for the consolidated matrix.

| Milestone | Source included | Exit gate still required |
|---|---|---|
| 0.4 extraction | ownership import, capture parser, raw candidate review | actual DOM capture, independent identity and field-role validation, coverage report on 276 cars |
| 0.5 application | class cards/editor, review queue, compare cards/table/charts/heatmap, investment tabs, account forms | npm install/build, browser smoke and keyboard/mobile accessibility tests |
| 0.6 persistence | PostgreSQL snapshot API, revision checks, account-key derivation; Compose (primary) or optional K8s examples | run migrations, restore after GarageLedger-only container restart, two-account HTTP isolation tests, least privilege DB roles |
| 0.7 catalog | reference normalizer, publication script, cost calculation | authorized data acquisition, complete cost schedules, EVO definitions/effects, validated updates |
| 0.8 accounts | Supabase email/password, Google OAuth, reset wiring; provider-verified identity | configure provider, validate sessions and redirects, email delivery, deletion and backup workflows; verify tenant isolation |
| 0.9 production | architecture and deployment runbook | normalized personal records or explicit reviewed snapshot tradeoff, row-level isolation, HTTPS, secrets, rate limits, monitoring, automated backups, restore drill |
| 1.0 | scope defined | all gates passed, no unresolved critical defects, privacy and attribution reviewed |

## Browser acceptance checklist
- Import actual file: 300 unique records, 276 active, 24 locked. Repeat import and confirm unchanged verified observations persist.
- Capture representative normal, partial, no-EIP and EVO cars, similar names, two-/three-column stats and nitro-speed badges. Inspect extracted identity and role. Rejected rows stay raw.
- Edit a class with keyboard; confirm invalid entries cannot partially commit a batch. Test reload, unsaved navigation, import preview conflicts.
- Select all unlocked cars, change baseline, switch tabs, sort both directions, verify missing data stays last and all tabs use same verified values.
- Verify cost totals only for complete catalog schedules; test unknown counts and incomplete schedules.
- Download JSON, restore and compare observations/parts/source history.
- In account mode, use two real accounts; attempt cross-account access and stale revisions; sign out and verify guest and other account caches remain isolated. No production exposure before passing.
- Test mobile and desktop layouts, keyboard focus and contrast. Check console and network errors.

## Remaining design debt
The React alpha still has a large main component. Split it into route-level pages after browser behavior is captured by tests. No URL-based router yet. No authoritative car images, maximum stars or actual EVO part inventory catalog bundled. No screenshot OCR or racing simulation by design. Current investment only covers standard slots. Account snapshots are manually saved/restored; no automatic cloud synchronization. Account deletion and full production deployment are not implemented.

### v0.8 additional gates
- Live provider captures reproduce normalized values; source reuse permission and game version compatibility documented.
- PostgreSQL integration proves complementary fields survive and conflicts are visible; stale candidates cannot be applied after catalog refresh.
- Explicit identity mapping and verified per-slot effects; no automatic use of published but unvalidated gains.

### v0.8.3 infrastructure gate
- Docker Compose on existing Colima Docker is the primary local database path; Auction ETL remains untouched.
- Kubernetes / K3s is not required for development or V1; `k8s/` examples stay optional and untested unless explicitly validated.
- Private GitHub repository, lockfile-based CI (`npm ci`), unit/build/Python checks and isolated Postgres integration tests have measured evidence.
- Snapshot persistence is proven; normalized personal storage and production tenant isolation remain separate gates.

### v0.8.4 acquisition gate
- Live ASEC/A9Garage acquisition methods documented from observation; raw dumps not committed.
- Representative cohort acquired and parsed with identity mapping evidence (including ASEC-only Manifesto).
- Coverage audit run against private 276-car export with measured counts (not aspirational).
- Catalog publish preserves complementary providers; Quick Config leaves verified observations untouched.
- Validated slot-specific EIP effects still required before treating calculated gains as confirmed.

### v0.8.6 personal acquisition gate
- Core onboarding works without an A9Garage account (catalog build path evidenced).
- JSON reimport and screenshot review preserve verified observations; provenance kinds stay distinct.
- Screenshot OCR is not claimed until measured on representative real screenshots.
- Optional extension remains user-initiated with minimal permissions and no credential/cookie collection.
- Catalog-match counts are not treated as usable current-stat coverage.

### v0.8.7 screenshot OCR gate
- Local OCR adapter runs without uploading private images to external services.
- Supported A9Garage card extraction evidenced on real private screenshots with reported accuracy limits.
- Unsupported layouts fall back to manual intake; owned stars not inferred from unreliable OCR alone.
- Tracker-displayed OCR values never auto-verify as in-game observations.
- CI uses synthetic fixtures only; private screenshots remain uncommitted.

### v0.8.8 garage enrichment gate
- Acquisition sources share a candidate contract; verified observations survive reimports and calculated candidates.
- Garage completion prioritizes actionable review categories with measured counts from the private Dec 8 export.
- Quick Config rejects total-only EIP counts as ambiguous; partial calcs require validated effects.
- Comparison/investment continue to use verified (or complete cost) data only — no gold-max substitution.
- Normalized personal schema is documented; JSONB workspaces remain authoritative until v0.9.0 dual-write.
- Do not merge/tag a release until CI and measured coverage evidence pass.

### v0.9.0 normalized persistence gate
- Additive `db/002_personal_normalized.sql` applied; `workspaces` JSONB retained.
- Dual-write / feature flag (`GL_PERSONAL_STORE`) evidenced; revision conflicts roll back atomically.
- Idempotent backfill with dry-run, parity report and unsupported-field capture.
- Import/export parity for supported observations; unresolved identities allowed.
- Rollback path documented without volume deletion.
- Production RLS / tenant isolation explicitly deferred to v0.9.1 (see AUTH.md).
- **Do not tag v0.9.0** until nonempty Dec 8 acceptance parity passes (see NORMALIZED-PERSISTENCE.md).

### v0.9.1 persistence hardening gate
- Incremental sync: stable vehicle/revision/candidate UUIDs; soft-remove instead of delete-all.
- Per-metric provenance/confirmation preserved independently.
- Nonempty Dec 8 acceptance: 300/276 round-trip semantic parity + repeated backfill stable IDs.
- Auth/RLS/two-account isolation tracked separately (auth PR) — not claimed here.

### v0.9.1 authentication and tenant isolation gate
- Local mode rejected in production profile / unsafe binds.
- Server-derived owner keys only; client-supplied owner fields rejected.
- `garageledger_app` runtime role + personal-table RLS; missing tenant context fails closed.
- Guest→account migration preview never auto-overwrites.
- DB two-account isolation tested in CI; real Supabase two-account HTTP isolation required before production claim.

### v0.9.2 product HCI gate
- Six primary workspaces only: Overview, My Garage, Compare, Investment, Import & Review, Settings.
- My Garage centralizes collection, bulk edit, completion, quick config and parts.
- Compare modes are explicit; missing verified current values stay blank (no gold-max stand-in).
- Import & Review unifies acquisition entry points without paid OCR or centralized scraping.
- Investment never claims exact remaining cost on incomplete schedules.
- Design tokens cover badges, empty states, class/star indicators; color is not the sole status cue.
- Playwright primary-workflow e2e passes on synthetic data in CI (`npm run test:e2e`).
- Live Supabase auth acceptance remains a separate blocker when credentials are absent.
- Do not merge/tag a production release until CI, local acceptance walkthrough and (when claimed) live auth evidence pass.

### v0.9.3 data quality / local-first RC gate
- Fresh Dec 8 coverage audit with exclusive primary blockers documented.
- A9 `api_cars_details` intermediate profiles/costs used when locally acquired (no redistribution).
- Isolated operator acceptance harness passes without overwriting `local`.
- Auth setup guide present; live Supabase still environmentally blocked when keys empty.
- Local-first RC not blocked solely by optional hosted auth — hosted/public deploy remains blocked.
- Do not retroactively tag v0.9.0–v0.9.2; tag RC only after merge + operator approval.


### v1.0.0-rc.1 local-first gate
- Package `1.0.0-rc.1`; no retroactive v0.9.x tags.
- Fresh install verified on isolated Compose project/port.
- Synthetic demo fixtures committed and documented.
- Manual-rank performance-only candidates preserve imported rank.
- Operator walkthrough checklist published; personal sign-off required before tag.
- Hosted multi-user / live Supabase still environmentally blocked when unset.
- Tag `v1.0.0-rc.1` only after merge + post-merge verification — not `v1.0.0` final.
