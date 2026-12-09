# Quick configuration (0.6 alpha)

Owned stars and upgrade profile are independent. Profile 0 is stock. Profiles 1..owned stars represent all regular and non-epic upgrades at the selected level, adjusted by missing EIPs per attribute. Imported profile settings are hints. EVO/OC bypass this calculation. No external API has been established; the engine reads the existing PostgreSQL catalog cache and can run offline. Candidate records do not overwrite observed performance or imported ownership. Bulk edit can load candidates for explicit game verification. Comparisons still use verified observations only.

## Catalog contract
Extend the existing normalized catalog car record with `star_profiles` and `epic_effects`. The existing publisher retains these in `car_versions.raw`; no schema migration is needed for this milestone. Keys for attributes are `top_speed`, `acceleration`, `handling`, `nitro`; stats use `top_speed_mph` (convert source km/h once), `rank`, `acceleration`, `handling`, `nitro`. `star_profiles` maps integer star strings to `{stats, epic}` where `epic` maps attributes to cumulative slot counts. `epic_effects` maps attributes to `{stat_gain, stat_validated, rank_gain, rank_validated}`. Validation flags must be set only after establishing uniform additive gains and testing endpoints/in-game examples. Missing fields remain null/absent. This initial engine does not model slot-specific or nonlinear effects. Zero current-profile slots does not imply the car has no EIPs at maximum stars.

## Evidence and acquisition
- https://asec.tools/cars/363 demonstrates star-specific stage and part requirements but also missing intermediate stats marked `?`; do not fill those by interpolation.
- https://a9garage.pages.dev/car/lamborghini-sesto-elemento exposes rank-per-import-part data in its indexed page. This is not proof of an exact additive game rank model.
- Obtain permission before bulk acquisition or redistribution. Inspect public browser resources; do not bypass access controls. Preserve source URLs, original units, timestamps, field-level provenance and coverage. Current publisher retains entire raw record but does not validate all nested profile semantics yet; finish this before publishing real data.

## Next gates
1. Capture real provider fixtures and implement parsers with schema drift tests; reconcile each star cost and endpoint. No full catalog is bundled.
2. Extend effects to per-slot gains and rounding tolerances; support total-only EIP counts as ambiguous candidates. Add no-EIP and future-locked state distinction in collection cards.
3. Add batch preview/confirmation, persisted configuration (separate from candidates), and profile-derived comparison mode with source labels. Current comparison intentionally remains observed-only.
4. Test browser, database, authentication and two-account isolation; see V1-GATES.md. Do not publish until all gates pass.

Audit locally: `node tools/audit_profiles.mjs /path/to/ownership.json /path/to/normalized-catalog.json`. Omit catalog to see baseline coverage. Output contains personal vehicle IDs; keep private.
