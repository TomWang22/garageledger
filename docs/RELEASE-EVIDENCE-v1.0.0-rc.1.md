# Release evidence — GarageLedger v1.0.0-rc.1

**Scope:** local-first release candidate (public source repository).  
**Not claimed:** publicly hosted multi-user service, live Supabase success, 100% garage coverage, validated slot-specific EIP effects, general OCR reliability.

## Identity

| Item | Value |
|---|---|
| Intended tag | `v1.0.0-rc.1` (create **after** PR merge + post-merge verification) |
| Package version | `1.0.0-rc.1` |
| Branch | `feature/local-first-release-candidate` |
| Base | `main` including PR #10 (`a8cdc8c`) |
| Prior tags | `v0.8.4` … `v0.8.8` only — **no** retroactive v0.9.x tags |

Exact post-merge SHA and main CI URL are filled at tag time.

## Automated tests (pre-PR)

| Suite | Result |
|---|---|
| JavaScript unit | **130** pass |
| PostgreSQL integration | **11** pass |
| Playwright primary workflows | **7** pass |
| Python normalization | pass |
| Vite production build | pass |
| Isolated operator harness (`acceptance-v093`) | **16/16** pass |
| Fresh install probe (`garageledger-fresh` :5546) | **pass** (`private/fresh-install-v100rc1.json`) |

## Dec 8 private coverage (with A9 details + ASEC cohort)

| Metric | v0.9.3 | v1.0.0-rc.1 |
|---|---:|---:|
| Catalog matched | 272 | 272 |
| Stock calculable | 259 | 259 |
| Requested profile calculable | 259 | 259 |
| Batch eligible | 225 | **259** |
| Manual review (batch blockers) | 51 | **17** |
| Validated EIP effects | 0 | **0** |

Primary exclusive reasons (unlocked 276):

- `calculable_requested_profile` 225
- `manual_rank_performance_candidate` 34 (performance candidates; **rank not applied**)
- `evo_or_overclock_modifier` 13
- `missing_identity` 4

## Fresh installation

Documented in [CLEAN-INSTALL.md](CLEAN-INSTALL.md). Probe uses separate Compose project/volume/port; Auction ETL start remained `2026-11-21T22:57:13Z`.

## Synthetic demonstration

Committed fixtures (safe for public repo):

- `fixtures/demo-garage.json`
- `fixtures/demo-catalog.json`
- `fixtures/demo-workspace.json` (from `node tools/seed_demo_workspace.mjs`)

## Operator walkthrough

Checklist: [OPERATOR-WALKTHROUGH.md](OPERATOR-WALKTHROUGH.md).  
Personal operator sign-off is **required before final tag** and is not substituted by this automated evidence file.

## Security / scope

- Local mode: loopback bind, production-profile rejection of local mode
- RLS + `garageledger_app` (`rolbypassrls=false`)
- Live Supabase: **environmentally blocked** without project keys ([AUTH-SETUP.md](AUTH-SETUP.md))
- No private garage/provider dumps in Git
- License/NOTICE: fan project; third-party catalog redistribution not authorized

## Dependency note

`npm audit` may report transitive advisories in the Vite toolchain; review before any hosted deployment. Local-first RC does not require public internet exposure of the API.
