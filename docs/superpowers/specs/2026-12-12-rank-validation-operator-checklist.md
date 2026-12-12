# Rank-validation operator checklist (research)

**Date:** 2026-12-12  
**Schema:** `2026-12-12-rank-validation-evidence-schema.md`  
**Cohort:** `private/rank-validation/cohort.json` (from `tools/rank_validation_cohort.mjs`)  
**Posture:** No spend required. Observations go to `private/rank-validation/` only. Nothing here sets `rank_validated` or changes a workspace.

## Before you start

- [ ] Note the game version from in-game settings and use it for every record in the session.
- [ ] Copy `private/rank-validation/evidence.template.json` to `private/rank-validation/evidence-YYYY-MM-DD.json`.
- [ ] Open `cohort.json`. Work in this order: `kimera_evo37`, then the cars already upgraded in game (`imported_profile_hint_upgStar ≥ 1`), then the remaining categories.
- [ ] Skip every car under `excluded`. The two `source_conflict_endpoint_research` cars are for endpoint-disagreement research only.

## Per car: record the current configuration (no spend)

Read the installed counts **before** you look at the rank. Never derive counts from the rank, and never assume a catalog package ("it's gold-max") without checking each slot.

- [ ] Confirm owned stars. Enter `owned_stars`.
- [ ] Confirm no EVO parts and no overclock. Set `evo: false`, `oc: false`. If either is present, stop, because the car is out of scope.
- [ ] For each of top speed, acceleration, handling, and nitro, read the upgrade screen and record `stage`, `common`, `rare`, and `epic`.
- [ ] Set `installed_counts_source: "in_game_upgrade_screen"`.
- [ ] Read the rank shown in game. Enter `actual_in_game_rank`.
- [ ] Optional: record the displayed stats in `observed_stats` and save a screenshot under `private/` (`screenshot_path`).
- [ ] Set `observed_at` (ISO time) and `game_version`.

## Optional single-component step (only if you already planned the upgrade)

- [ ] Record the full "before" configuration and rank as above.
- [ ] Buy or install exactly **one** stage, common, rare, or EIP on **one** attribute. Change nothing else.
- [ ] Record the full "after" configuration and rank.
- [ ] Put both in `single_component_delta`.

## After the session

- [ ] Run `node tools/rank_additive_research_eval.mjs --evidence=private/rank-validation/evidence-YYYY-MM-DD.json --private-dir=<private>`.
- [ ] Check every record shows `independent: true`. Fix or drop records that list `independence_issues`.
- [ ] Do not edit counts to match a prediction. A non-zero residual is a finding, not a typo to fix.
- [ ] Residuals stay research output. `validation.status` stays `unset`. Any promotion needs a separate operator-reviewed decision.

## Coverage goal before any product review

- At least one independent configuration for each cohort category.
- At least one usable single-component delta per component kind (stage, common, rare, epic).
- EIP coverage on more than one attribute, and on an owned star below max.
- All observations on one pinned game version.
