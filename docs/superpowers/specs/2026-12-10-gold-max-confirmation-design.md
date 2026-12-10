# Design — Gold-max installed-configuration confirmation

**Status:** approved and implemented (PR #23)  
**Baseline:** main `b7144e5` (PR #22 merged)  
**Related measurements:** `private/validation-rc1/maxstar-configuration-audit-276.json`

## Intent

Allow explicit batch confirmation that all applicable **standard** stages and import parts are installed for gold-max configurations, inside the existing Garage Completion workspace — same pattern as stock confirmation — without inferring parts from ownership stars or tracker MAXED labels.

## Measured context (acceptance)

| Cohort | Count | Notes |
|--------|------:|-------|
| Stock upg=0 (already confirmed in validation slot) | 70 | acceptance tooling; not personal in-game approval |
| Max-star standard (owned=upg=max; no EVO/OC/no-EIP/manual) | 139 | audit target |
| Gold-max-compatible tracker evidence (distinct from no-EIP) | 130 | endpoints echo gold-max reference |
| Gold-max ≡ no-EIP (indistinguishable) | 8 | cannot separate EIP install from tracker alone |
| Insufficient evidence | 1 | `mercedes-benz-clk-gtr` |
| No-EIP at max | 9 | separate preset later |
| Intermediate owned>upg>0 | 9 | part entry required |
| Owned=upg below max | 2 | intentional mid-max or missing upgrades |

Independent in-game validation remains **0/276**.

## Approaches considered

### A — Garage Completion gold-max queue (recommended)

Mirror `stock_profile_confirmation`:

- New completion category `gold_max_configuration_confirmation`
- Eligibility helper + `confirmGoldMaxConfigurations` beside `confirmStockConfigurations` / `updateParts`
- Explicit select / select-eligible / class filter / preview / confirm
- Provenance `user_confirmed_gold_max_configuration`
- Conflict rejection when nonzero or contradictory confirmed parts/stages exist
- Idempotent when already confirmed and counts unchanged

**Pros:** Matches shipped stock UX; clear authorization boundary; atomic update path known.  
**Cons:** Requires defining “max applicable counts” from reference schedules carefully (stage vs import-part fields).

### B — Per-vehicle Quick Config “fully_upgraded” apply

Reuse onboarding/quick-config preset writes.

**Pros:** Less new UI.  
**Cons:** Easy to conflate calculated candidates with confirmed installs; weaker batch preview/conflict gates; mixes with candidate-only BatchConfig risk.

### C — Suggestion-only queue (no writes)

Surface 130 compatible cars for manual part entry.

**Pros:** Safest.  
**Cons:** Does not deliver configuration-confirmed remaining-cost coverage; high operator cost.

**Recommendation:** Approach A.

## Eligibility (proposed)

Require all of:

- Unlocked, active vehicle
- `owned_stars == upgrade_stars == max_stars`
- No EVO / overclock
- No contradictory manual rank (imported manual rank out of bulk preset)
- Complete applicable reference schedule under selected source policy
- No conflicting existing installed-stage or part observations
- Not already confirmed gold-max with identical counts (→ idempotent path)

**Suggest but do not authorize:**

- Tracker MAXED label
- Tracker endpoints matching gold-max reference
- `owned == upg == max` alone

**Exclude from bulk eligibility (require individual resolution):**

- Gold-max ≡ no-EIP indistinguishable (8)
- Insufficient / conflicting evidence (e.g. CLK GTR)
- No-EIP-flagged cars (separate preset)
- Any vehicle with nonzero or partially known parts that are not already exact gold-max counts

## Atomic update behavior

On explicit confirm:

1. Set all applicable standard stage and import-part fields to the **reference max schedule counts** (not inferred from stars).
2. Distinguish confirmed values vs unknown vs not-applicable (cars/slots without schedule rows stay unknown/N/A — never silent zero).
3. Record `user_confirmed_gold_max_configuration` provenance (timestamp, revision, prior revision, note that this is not independently verified spending/performance).
4. Preserve ownership stars; preserve independently observed rank/performance if present; mark incompatible current observations stale via existing revision mechanism; preserve configuration history through `updateParts` (or dedicated helper beside it).
5. Atomic multi-id apply; idempotent re-confirm when unchanged.
6. Contradictory confirmed data → reject for conflict resolution (no bulk overwrite).

## Investment after confirmation

- Confirmed installed amounts from user-confirmed gold-max parts
- Remaining standard credits / import parts / EIPs / trade-coin where supported
- For a genuine gold-max confirm, **remaining standard requirements may be zero**
- Keep unknown and not-applicable distinct
- Do **not** include EVO/overclock costs in standard gold-max conclusions without separate evidence
- Describe as configuration-confirmed, reference-based remaining — not independently verified spending
- Do not promote tracker/reference performance to verified current

## Source-policy compatibility

Same rules as stock:

- Switching merged_strict / asec_only / a9_only must not erase confirmed installed parts or gold-max confirmation status
- Recalculate source-dependent costs; withhold conflicting/incomplete schedules
- Do not store provider-specific assumptions as universal observed facts

## Acceptance plan (validation workspace only)

- Exercise on `validation-rc1-276` or a dedicated acceptance copy
- Small subset before any larger cohort
- Measure eligible / confirmed / rejected / installed fields / remaining-cost coverage / revisions / persistence / idempotency / undo
- Report actual coverage (theoretical upper bound if all 130 distinct gold-max-compatible were confirmed would be additive with the existing 70 stock — do not quote theory alone)
- **Do not** mark operator `local` cars as personally confirmed because automated acceptance passed

## Out of scope

- Automatic no-EIP confirmation
- Inferring parts from manual rank or ownership stars
- Unsupported individual EIP effects
- Resolving 62 ambiguous speed endpoints
- Verified-current promotion
- Public hosting / final V1 tag
- Changing RC1, private gitignore, ports 5545/5544, or local revision 1

## PR framing (when approved)

Focused **PR #23**: gold-max confirmation helper + Garage Completion UI + unit/persistence/browser coverage. No V1 release.
