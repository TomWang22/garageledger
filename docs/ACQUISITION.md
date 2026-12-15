# v0.8.4 — live reference acquisition

## Goal
Acquire reviewed reference evidence for GarageLedger without inventing APIs, bypassing access controls, or redistributing third-party catalogs. Prefer observed public structured endpoints and explicit browser captures. Raw payloads stay under `private/` (gitignored).

```mermaid
flowchart LR
 A[ASEC carSingle / carsList] --> C[Normalize + identity map]
 B[A9Garage api_cars_lite.json] --> C
 D[Browser capture text] --> E[normalizeAsecCaptureText]
 E --> F[parseAsec]
 C --> G[Merge audit / coverage]
 F --> G
 G --> H[Operator-attested local publish]
 H --> I[(PostgreSQL catalog)]
 I --> J[Quick Config / Batch]
```

## Observed acquisition methods

### ASEC (`https://asec.tools/`)
- Robots: `Allow: /`.
- Public Netlify functions observed from page network activity (not invented):
  - `GET /.netlify/functions/carsList`
  - `GET /.netlify/functions/carSingle?carID=<n>`
- Rendered car pages remain the human-validation surface (`tools/capture_reference_page.js`).
- Units on pages/JSON: **km/h**. Convert with `/ 1.609344` for workspace mph.
- Part patterns: `[stage,u0,u1,r0,r1,e0,e1]` expands to palindrome attribute counts `(u0,u1,u1,u0)`.
- Credits: `upg_cost.lvl_cost` + `parts_cost` (uncommon/rare/epic). Epic price may be null when no EIP slots exist.
- Game version / patch label is **not** present on `carSingle`; treat releases as acquisition-dated until a version field is observed.
- Reuse / redistribution rights are **not established**. Local catalog publish uses operator attestation only (`--attest-local`), not a legal license claim.

### A9Garage (`https://a9garage.pages.dev/`)
- Robots allow public pages; admin paths disallowed.
- `app.js` loads structured JSON via `fetchWithFallback`:
  - primary `https://pub-17b83e02b03a4406bf13accc3041b480.r2.dev`
  - backup `https://cdn.jsdelivr.net/gh/LostKnight-hz/a9garage-backup-data@main`
  - paths include `/api_cars_lite.json`, `/api_cars_details.json`, …
- `cars_lite` v1 packed rows expose stock / no-EIP endpoints (km/h). Rank-per-import-part tables still need page captures for the dedicated rank adapter.
- Homepage credits ASEC / community partners. Redistribution rights are **not established**. Keep raw JSON private.

## Capture workflow (HTML)
1. Open an authorized public car page. Confirm km/h vs mph.
2. Run `tools/capture_reference_page.js` in the console (or equivalent local capture).
3. Stage with `node tools/capture_review.mjs` / `node tools/asec_from_capture.mjs`.
4. Normalize live DOM whitespace with `normalizeAsecCaptureText` before `parseAsec`.

## Structured import tools
```sh
# Resumable local fetch of observed public carSingle bodies for owned garage IDs (private cache only)
node tools/asec_acquire_car_singles.mjs --dry-run
node tools/asec_acquire_car_singles.mjs --delay-ms=350
# Build garage-scoped reviewed identity overlay (private) when normalizing beyond the committed alias table
node tools/asec_build_garage_identities.mjs
# ASEC cohort from private carSingle files
node tools/asec_json_import.mjs private/asec private/asec-cohort-normalized.json
# optional local attestation for personal DB publish only
node tools/asec_json_import.mjs private/asec private/asec-cohort-normalized.json --attest-local
# optional overlay for full-garage normalization (overlay file is gitignored under private/)
node tools/asec_json_import.mjs private/asec private/asec-cohort-normalized.json --attest-local --identities=private/validation-rc1/garage-reviewed-identities.json
node --env-file=.env tools/catalog.mjs private/asec-cohort-normalized.json --publish

node tools/a9_lite_import.mjs private/api_cars_lite.json private/a9-lite-normalized.json
# Intermediate star profiles + upgrade costs (join details to lite; keep raw private)
node tools/a9_details_import.mjs private/api_cars_lite.json private/api_cars_details.json private/a9-details-normalized.json --attest-local
node tools/coverage_audit.mjs private/garage.json private/asec-cohort-normalized.json private/a9-details-normalized.json
```

### A9Garage details (v0.9.3)
Observed `api_cars_details.json` rows expose per-star performance (`stars.star_N`), ASEC-compatible part patterns (`upg_patterns.stars`), and `upg_cost` schedules. GarageLedger normalizes these via `src/a9-details.js` / `tools/a9_details_import.mjs`. The importer accepts **legacy list-shaped** details arrays and current R2 **packed `v:1`** `{v:1,cars:[]}` documents (`detectA9DetailsFormat` / `expandPackedV1Details`); unknown `v` values fail closed. **EIP slot effects are still not validated** from total deltas. Newer live values are **not** assumed universally correct — selective refresh stays preview-only until separately authorized (`tools/a9-reference-refresh-preview.mjs`). Redistribution remains unauthorized — keep raw JSON under `private/`.

## v0.8.4 cohort (measured 2026-12-09)
| Vehicle | ASEC id | A9 slug | Garage |
|---|---:|---|---|
| Lotus E-R9 | 170 | lotus-e-r9 | yes |
| Lamborghini Temerario | 169 | lamborghini-temerario | yes |
| Devel Sixteen | 306 | devel-sixteen | yes |
| Mitsubishi Lancer Evolution X | 1 | mitsubishi-lancer-evolution-x | yes (ASEC title “Lancer X Evolution”) |
| Lamborghini Sesto Elemento | 158 | lamborghini-sesto-elemento | yes |
| Lamborghini Manifesto | 363 | — | **ASEC-only** (absent from A9Garage sitemap + Dec 8 export) |
| Aston Martin Victor | 206 | aston-martin-victor | yes |
| Arash AF10 | 110 | arash-af10 | yes (`noEip=true`) |
| Chevrolet Camaro LT | 3 | chevrolet-camaro-lt | yes (EVO flagged → manual calc) |

All nine ASEC `carSingle` records produced complete star profiles; cost schedules completed after null-epic handling. Slot-specific EIP **stat/rank effect validation remains 0** — gains stay unknown until independent evidence is reviewed.

## Private garage coverage (Dec 8 export: 300 / 276 unlocked)
See `tools/coverage_audit.mjs` output (private). Representative measured buckets after merging ASEC cohort + A9 lite:
- Complete stock references: high (lite endpoints cover most owned cars)
- Complete star profiles / EIP requirements / cost schedules: limited to acquired ASEC depth
- Validated EIP stat/rank effects: **0**
- Automatic batch candidates vs manual-review: eligibility ≠ confirmed in-game performance

Do not claim complete garage coverage.

## v0.8.5 calculator notes
- `src/upgrade-effects.js` implements slot-specific effect records and deterministic configuration calculation.
- Direct endpoints preferred; partial EIP subtraction requires `validated=true` effects.
- Catalog publication (`src/catalog-release.js`, `tools/catalog.mjs`) records acquisition timestamps, game-version compatibility and reuse vs redistribution authorization.
- Measured Dec 8 coverage after ASEC cohort + A9 lite merge (unlocked denominator 276): catalog matched 272; stock calculable 259; requested-profile fully calculable 71; validated EIP stat/rank effects still **0**; automatic batch eligible 70.
- Synthetic fixtures exercise algorithm edges; live cohort endpoints confirm stock / star / no-EIP paths for Lotus, Temerario, Devel, Manifesto (asymmetric requirements), Camaro (zero EIP / EVO bypass).

## Personal acquisition (v0.8.6)
See [PERSONAL-ACQUISITION.md](PERSONAL-ACQUISITION.md). Shared reference acquisition (this document) is separate from private player onboarding. Catalog build + review do not require an A9Garage account. Screenshot OCR remains unclaimed until measured.

## v0.8.8 enrichment coverage
Re-run against private Dec 8 export + ASEC cohort + A9 lite:

```sh
node tools/coverage_audit.mjs private/garage-2026-12-08.json private/asec-cohort-normalized.json private/a9-lite-normalized.json
```

Report now includes `calculationBlockers` and `garageCompletion` category counts. Prior measured baseline (v0.8.5/v0.8.7): unlocked 276; matched 272; stock 259; requested-profile 71; batch eligible 70; manual review 206; validated EIP effects 0. Re-measure before claiming improvement. Usable current-stat completion is the success metric.

## Still open
- Maintainer export / explicit reuse license
- Independently validated slot-specific EIP effects (derived averages remain candidates only)
- Broader in-game OCR corpus and owned-star glyph recognition
- Full identity registry beyond reviewed aliases + provisional A9 slugs
- Normalized personal storage and production tenant isolation (design: NORMALIZED-PERSISTENCE.md)
- Production authentication / two-account isolation evidence
