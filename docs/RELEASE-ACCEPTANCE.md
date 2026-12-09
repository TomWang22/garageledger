# Release acceptance matrix — GarageLedger 1.0.0-rc.1

This matrix replaces older “0.5.0-alpha” wording for release planning. **No public hosted service is claimed.** Local-first use is the supported path.

## Status legend

| Label | Meaning |
|---|---|
| Implemented | Code shipped on `main` / this release branch |
| Synthetic tested | Automated fixtures / CI |
| Private garage tested | Measured against Dec 8 private export (300 / 276) |
| Independently validated | Third-party or in-game confirmation beyond provider totals |
| Environmentally blocked | Cannot run without operator credentials / external setup |
| Deferred | Explicitly out of scope for this RC |

## Capability matrix

| Capability | Status |
|---|---|
| Six-workspace React UI (Overview, My Garage, Compare, Investment, Import & Review, Settings) | Implemented · Synthetic tested (Playwright 7) |
| Ownership JSON import / backup round-trip | Implemented · Synthetic tested · Private garage tested |
| Catalog build onboarding without A9Garage account | Implemented · Synthetic tested |
| Local Tesseract OCR (A9Garage card layouts) | Implemented · Synthetic tested · Private sample (2 images) — **not** general reliability |
| Owned-star glyph OCR | Deferred — insufficient representative samples |
| Quick config / batch reference candidates | Implemented · Synthetic tested · Private garage tested |
| Compare modes (current/stock/gold-max/reference) without gold-max stand-in | Implemented · Synthetic tested |
| Investment exact cost only when schedule complete | Implemented · Synthetic tested |
| Normalized personal PostgreSQL + dual-write | Implemented · Synthetic tested · Private garage tested (`acceptance-v093`) |
| Incremental sync / soft remove / per-metric provenance | Implemented · Synthetic tested · Private garage tested |
| DB tenant RLS (`garageledger_app`) | Implemented · Synthetic tested (CI) |
| Manual-rank performance-only batch candidates | Implemented · Synthetic tested · Private garage tested |
| Live Supabase two-account HTTP isolation | Environmentally blocked (empty project keys; `GL_AUTH_MODE=local`) |
| Guest→account migration auto-merge | Deferred by design — preview only |
| Validated slot-specific EIP effects | Deferred — **0** independently validated |
| Third-party catalog redistribution | Deferred — not authorized; raw payloads stay private |
| Public production deployment | Deferred |

## Dec 8 coverage (v0.9.3 vs v0.8.8)

Using private `a9-details-normalized.json` (lite+details join) + ASEC cohort:

| Metric | v0.8.8 | v0.9.3 |
|---:|---:|---:|
| Catalog matched | 272 | 272 |
| Stock calculable | 259 | 259 |
| Requested profile calculable | 71 | **259** |
| Batch eligible | 70 → 225 (v0.9.3) | **259** (v1.0.0-rc.1) |
| Manual review (batch) | 206 → 51 (v0.9.3) | **17** (v1.0.0-rc.1) |
| Star profiles present | 8 | **272** |
| Cost schedules complete | 8 | **272** |
| Validated EIP effects | 0 | **0** |

### Primary exclusive blockers (requested profile / batch)

| Reason | Count |
|---|---:|
| Calculable requested profile | 225 |
| Manual rank override | 34 |
| EVO / overclock modifier | 13 |
| Missing identity (absent from A9 lite/details) | 4 |

### Overlapping secondary notes

- Unknown game-version compatibility: 259 (providers expose no patch label — never auto-compatible)
- Missing validated EIP effects remain for cars that need per-slot gains beyond published totals
- Unmatched IDs: `bentley-mulliner-batur`, `ferrari-849-testarossa`, `ferrari-f80`, `mitsubishi-lancer-evolution-x-tekken-ed` (Tekken Ed has a reviewed alias but is absent from the acquired A9 dump)

## Operator acceptance (isolated `acceptance-v093`)

Harness: `tools/operator_acceptance_v093.mjs` — does **not** overwrite owner `local`.

Recorded 2026-12-09: **16/16 steps passed** (import, identity, class views, stock + intermediate samples, EIP slot review, manual observation, compare modes, investment disclosure, history preservation, export reingest, normalized backfill/parity). Private report: `private/operator-acceptance-v093.json`.

Browser HCI screenshots remain under `private/` only.

## Local-first vs hosted blockers

**Local-first RC may proceed** when CI is green, private coverage/acceptance reports exist, and limitations above are documented — even if Supabase is unset.

**Hosted/public release remains blocked** until live two-account auth, HTTPS/secrets/monitoring, redistribution review, and production bind policy pass.

## Tags

Do not retroactively tag historical commits as v0.9.0–v0.9.2. Latest historic tag at branch start: `v0.8.8`. Tag this RC only after merge + explicit operator approval.


## Architecture (local-first RC)

```mermaid
erDiagram
  personal_garages ||--o{ owned_vehicles : contains
  owned_vehicles ||--o{ configuration_revisions : has
  configuration_revisions ||--o{ metric_observations : records
  configuration_revisions ||--o{ upgrade_slot_states : tracks
  owned_vehicles ||--o{ acquisition_candidates : reviews
  catalog_releases ||--o{ car_versions : publishes
  cars ||--o{ car_versions : versions
```

Public GitHub repository ≠ publicly hosted service. API remains loopback-only for this RC.
