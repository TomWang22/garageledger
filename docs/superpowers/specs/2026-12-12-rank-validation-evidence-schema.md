# Rank-validation evidence schema (research)

**Date:** 2026-12-12  
**Schema id:** `garageledger.rank_validation_evidence.v1`  
**Template (tracked):** `docs/superpowers/templates/rank-validation-evidence.template.json`  
**Working copies (private, gitignored):** `private/rank-validation/*.json`  
**Evaluator:** `src/rank-additive-research.js` (`compareEvidence`, `compareSingleComponentDelta`), CLI `tools/rank_additive_research_eval.mjs`  
**Posture:** Research only. A record is an observation, not a validation. Nothing in this schema sets `rank_validated`, and the evaluator always returns `validation.status: "unset"`.

## File shape

```json
{
  "schema": "garageledger.rank_validation_evidence.v1",
  "operator": "optional initials",
  "notes": "free text",
  "records": [ /* one record per observation */ ]
}
```

## Record fields

| Field | Type | Required | Meaning |
|---|---|---|---|
| `car_id` | string | yes | Canonical GarageLedger car id (same as A9 details `car_id`). |
| `owned_stars` | integer ≥ 0 | yes | Stars owned in game. Drives owned-star caps through `resolveOwnedStarSlotLimits`. |
| `installed.<attr>.stage` | integer ≥ 0 | yes | Regular stages installed for `top_speed`, `acceleration`, `handling`, `nitro`. |
| `installed.<attr>.common` / `.rare` / `.epic` | integer ≥ 0 | yes | Imported parts installed per attribute. |
| `installed_counts_source` | string | yes | Where the counts came from. Use `in_game_upgrade_screen`. Not independent: `inferred_from_rank`, `catalog_package_assumed`, `acceptance_tooling`. |
| `actual_in_game_rank` | integer | yes | Rank shown in game for exactly this configuration. |
| `observed_stats` | object | no | `top_speed_kmh` or `top_speed_mph`, `acceleration`, `handling`, `nitro` as displayed. Kept for later stat research. Not evaluated. |
| `evo` | boolean | yes | `true` if any EVO part is installed. Must be explicitly `false` to evaluate. |
| `oc` | boolean | yes | `true` if overclocked. Must be explicitly `false` to evaluate. |
| `game_version` | string | yes | Game build shown in settings. |
| `observed_at` | ISO-8601 string | yes | When the rank was read. |
| `screenshot_path` | string \| null | no | Path under `private/` only. Never commit screenshots. |
| `single_component_delta` | object \| null | no | Before/after pair. See below. |

`null` in any required count withholds the prediction (`installed_counts_unknown`). There is no partial evaluation.

## Single-component delta

```json
"single_component_delta": {
  "before": {"installed": { /* full 4×4 counts */ }, "actual_in_game_rank": 0, "evo": false, "oc": false, "observed_at": "", "screenshot_path": null},
  "after":  {"installed": { /* full 4×4 counts */ }, "actual_in_game_rank": 0, "evo": false, "oc": false, "observed_at": "", "screenshot_path": null}
}
```

The changed component is derived by diffing `before.installed` and `after.installed`. It is usable only if exactly one attribute/kind moved by exactly +1 and EVO/OC are `false` on both sides. The source-reported delta is `rk[from][attr]` for a stage, or `pr[attr][kind]` for a part. The residual is `observed_delta − predicted_delta`.

## Independence rules

`evidenceIndependenceIssues(record)` returns an empty list only when all of these hold:

1. `car_id` is set and is not a source-conflict car (`lamborghini-murcielago-lp-640-roadster`, `lamborghini-aventador-svj-roadster`).
2. `owned_stars` and all 16 installed counts are non-negative integers.
3. `installed_counts_source` is set and is not one of the non-independent sources.
4. `actual_in_game_rank` is an integer.
5. `evo === false` and `oc === false`.
6. `game_version` and `observed_at` are set.

Installed counts must never be inferred from the rank being tested. That would make the residual zero by construction.

## Prediction gates (`evaluateAdditiveRank`)

The prediction is withheld, with every applicable reason listed, under any of these conditions:

| Reason | Trigger |
|---|---|
| `source_conflict` | ASEC/A9 conflict car, or the caller passes `sourceConflict: true` |
| `evo_unsupported` / `oc_unsupported` / `evo_oc_unknown` | EVO or OC is present, or either flag is not explicitly `false` |
| `missing_rk` / `missing_pr` / `missing_stock_rank` | Rank reference rows or the stock rank are missing or malformed |
| `owned_stars_unknown` / `installed_counts_unknown` | Required inputs are missing |
| `stage_exceeds_rk` | An installed stage is beyond the `rk` rows |
| `regular_caps_unknown` / `regular_exceeds_cap` | Stage, common, or rare is unknown or over the owned-star cap |
| `epic_cap_conflict` / `epic_cap_unknown` / `epic_exceeds_cap` | `resolveOwnedStarSlotLimits` reports a conflict or unknown cap, or installed EIPs exceed the cap |

## Output provenance

Every prediction carries this provenance:

```json
{
  "research_only": true,
  "source": "source_reported",
  "model": "additive_incremental_rk_pr",
  "reference_release": {"provider": null, "rank_table_version": null, "details_version": null, "details_acquired_at": null, "game_version": null, "game_version_compatible": false},
  "endpoint_reconciliation": {"scope": "published_full_packages_only", "status": "endpoint_reconciled | not_reconciled | insufficient_data | not_checked", "points": 0, "exact": 0},
  "validation": {"status": "unset", "rank_validated": false}
}
```

`reference_release` fields are placeholders until the caller supplies them. The CLI fills them from the A9 rank table and details metadata. The game version stays `unknown`/incompatible until a pinned release exists.

Provenance classes stay distinct (see `2026-12-11-a9-rank-reference-audit.md`): `source_reported` → `endpoint_reconciled` → `independently_validated`. Only an operator-reviewed promotion outside this module may ever use the last one.
