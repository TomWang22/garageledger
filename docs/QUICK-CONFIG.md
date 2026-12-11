# Quick configuration (0.8.5 alpha)

Owned stars and upgrade profile are independent. Profile 0 is stock. Profiles 1..owned stars represent all regular and non-epic upgrades at the selected level, adjusted by missing EIPs per attribute. Imported profile settings are hints. EVO/OC bypass this calculation. The engine prefers direct catalog endpoints (stock, star profile, no-EIP) and uses **validated** slot-specific effects only for partial EIP paths. Derived package averages remain unvalidated candidates and never invent confirmed values. A total-only EIP count enumerates distributions or requests per-attribute counts — it never auto-allocates. Candidate records do not overwrite observed performance or imported ownership. Bulk edit can load candidates for explicit game verification. Comparisons still use verified observations only. Manual stats entry remains available at all times.

## Catalog contract
Extend the existing normalized catalog car record with `star_profiles` and optional `epic_effects`. The publisher retains these in `car_versions.raw`; no schema migration is needed for this milestone. Keys for attributes are `top_speed`, `acceleration`, `handling`, `nitro`; stats use `top_speed_mph` (convert source km/h once), `rank`, `acceleration`, `handling`, `nitro`. `star_profiles` maps integer star strings to `{stats, epic}` where `epic` maps attributes to cumulative slot counts. Slot-specific effects (`src/upgrade-effects.js`) carry vehicle identity, game version, attribute, profile, upgrade type/rarity, slot index, stat/rank contribution, installation cost, eligibility, evidence provenance and independent validation status. Catalog envelopes require explicit `acquired_at`, `game_version` / `game_version_compatible` (unknown versions are never auto-compatible), `reuse_authorized` (local research) and separate `redistribution_authorized`. Missing fields remain null/absent. Zero current-profile slots does not imply the car has no EIPs at maximum stars; future locked slots are reported relative to owned stars.

## Evidence and acquisition
- https://asec.tools/cars/363 demonstrates star-specific stage and part requirements but also missing intermediate stats marked `?`; do not fill those by interpolation.
- https://a9garage.pages.dev/car/lamborghini-sesto-elemento exposes rank-per-import-part data in its indexed page. This is not proof of an exact additive game rank model.
- Obtain permission before bulk acquisition or redistribution. Inspect public browser resources; do not bypass access controls. Preserve source URLs, original units, timestamps, field-level provenance and coverage. Current publisher retains entire raw record but does not validate all nested profile semantics yet; finish this before publishing real data.

## v0.8.8 UI notes
- Total-only EIP count input is accepted as ambiguous configuration input: calculation returns blockers + distribution candidates and the Save button stays disabled until per-attribute missing counts are provided.
- Garage completion (My Garage → Completion) consumes the same `preview` / candidate contract for stock and standard upgrade confirmations.
- Field-level blockers continue to surface from `upgrade-effects` without fabricating missing gains.

## Experimental effect evidence (private)
Before/after stage, common, rare and epic observations (`src/effect-evidence.js`, schema `garageledger-effect-observation-1`) are private research records. They always carry `validated: false` and `productionUse: false`, are never read by `upgrade-effects`, `quick-config` or refresh, and **never auto-promote** to catalog effects; promotion is a separate reviewed acquisition step. No solver or coefficient is derived from them.

## Next gates
1. Independently validate per-slot EIP gains (stat and rank) against in-game evidence; do not promote derived averages.
2. Persist configurations separately from candidates; add profile-derived comparison mode with source labels. Current comparison intentionally remains observed-only.
3. Expand the reviewed identity registry beyond the acquisition cohort; keep fuzzy matches suggestion-only.
4. Test browser accessibility, authentication and two-account isolation; see V1-GATES.md. Do not publish until all gates pass.

Audit locally: `node tools/audit_profiles.mjs /path/to/ownership.json /path/to/normalized-catalog.json`. Omit catalog to see baseline coverage. Output contains personal vehicle IDs; keep private.
