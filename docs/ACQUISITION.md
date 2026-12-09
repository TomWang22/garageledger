# v0.8.1 — acquisition and effect evidence

## Goal
Turn authorized browser captures into reviewable evidence without assuming a public API exists. The capture script is deliberately manual and local; it does not crawl, make network requests or read cookies. Confirm source permissions before capturing or redistributing data. No third-party catalog is bundled.

```mermaid
flowchart LR
 A[Authorized public car page] --> B[Local browser capture]
 B --> C[Raw text and tables with SHA-256]
 C --> D[Human review and canonical mapping]
 D --> E[ASEC or A9Garage adapter]
 E --> F[Provider release]
 F --> G[Merge audit]
 G --> H[Reviewed catalog publication]
 I[Before and after game observations] --> J[Scoped effect evidence report]
 J --> D
```

## Capture and review
1. On an authorized public ASEC `/cars/<id>` or A9Garage `/car/<slug>` page, expand all relevant reference sections and confirm the displayed speed unit. Review `tools/capture_reference_page.js`, then run it in the browser console. It downloads a JSON file containing visible page text and tables. Inspect locally for unintended personal content before sharing; do not commit raw captures.
2. Run `node tools/capture_review.mjs private/capture.json private/review`. It produces text, table JSON and metadata named by the SHA-256 of the original capture. This is a reproducible staging step, not a normalized release.
3. Inspect real captured layouts. Map the canonical ID and confirm units/attribute order. Adapt text to the explicit parser format in ASEC-INGESTION.md or MULTI-SOURCE.md; preserve the original capture unchanged. Add sanitized minimal regression fixtures for layout variations. Do not claim a raw capture parses until tested.
4. Run the existing adapters and merge audit. Obtain reuse permission, review game-version compatibility and conflicts before publishing. The catalog publisher is not a complete version-compatibility enforcement mechanism.

## Per-EIP evidence
Capture the full displayed before/after stats and rank for a single installed EIP on a standard vehicle with all non-epic upgrades through the chosen profile confirmed and modifiers inactive. Record car identity, game version, profile, attribute and missing count before installation. All speed values in the input must be mph. Do not convert already rounded displays and claim unrounded accuracy. Record raw observations separately. Example synthetic input:

```json
[{"carId":"fixture","gameVersion":"test","evidenceId":"trial-1","profile":5,"attribute":"handling","missingBefore":2,"standardBaselineConfirmed":true,"modifiersInactive":true,"before":{"rank":1000,"top_speed_mph":200,"acceleration":80,"handling":70,"nitro":60},"after":{"rank":1010,"top_speed_mph":200,"acceleration":80,"handling":71,"nitro":60}}]
```

Run `node tools/evidence_audit.mjs private/observations.json private/effect-report.json`. The report groups observations by car, game version, profile, attribute and missing-before count; repeated conflicting increments are withheld independently for stat and rank. All outputs remain unvalidated, even when repeated observations agree. The report is not a catalog release and is not wired into the calculator. It cannot establish uniform gains, exact underlying precision or independence from other installed parts. Review other configuration context and compare full endpoint sums before enabling a model. Future slot-specific calculator must use compatible evidence and documented rounding rules; the current quick calculator only supports validated uniform additive gains.

## Acceptance and next steps
- Capture actual Lotus E-R9 stock, Temerario intermediate profile, no-EIP-slot car, asymmetric EIP car, partial-EIP car and EVO car. Verify real DOM layout and source units; measure actual coverage on the private 276-car export.
- Add live DOM fixtures and regression tests; do not use synthetic values as production reference data.
- Implement a source-version compatibility gate, individual stage-rank parser and slot-specific calculator with evidence provenance.
- Run npm ci/build/browser tests and PostgreSQL Compose integration locally. Do not delete the GarageLedger Compose volume or touch Auction ETL.
- Continue normalized persistence and tenant isolation only with migrations and tests; no public deployment until V1 gates pass.
