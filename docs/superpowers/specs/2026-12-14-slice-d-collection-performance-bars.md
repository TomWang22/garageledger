# Slice D — Compact Collection performance bars (design only)

**Status:** Approved for implementation (PR #85).  
**Depends on:** Slice C shared resolver (merged #84 @ `322064a` / main `829beec`).  
**Out of scope:** rank-reference publication, reuse attestation, enrichment, `rank_validated` promotion, RC2, cutover, silent migration.

**Implementation notes (authorized):** Rank is included in bars; muted current fill + gold remaining; completion semantics from package/parts (not metric equality alone); EVO keeps original-gold-max signed deltas (no standard gold-max as EVO ceiling on the default card).

## Goal

On Collection (and aligned surfaces that already share `resolveSavedBuild`), show a **compact** performance bar per metric that compares:

- **Current configured performance** (installed package / parts / validated / estimated when authorized)
- against the **compatible current-owned-star target** (`profileAt(ref, ownedStars)` full package)

Fully upgraded **at current owned stars** must read as complete **without** implying maximum possible stars (gold-max / ultimate) are unlocked.

## Inputs (from Slice C — do not re-infer)

| Signal | Source | Role for bars |
|---|---|---|
| Owned stars | `resolveInstalledBuild.owned` | **Target** endpoint = current-owned-star full |
| Installed profile | `installedProfileForCalc` / kind | Configured baseline (stock · package N · custom) |
| Parts | `car.parts` | Actual configured build when complete |
| Targets | `targets.currentOwnedStarFull`, `targets.ultimateMax` | Primary bar target vs optional secondary only if later approved |
| Metric provenance | saved-build / stock reader / estimate / Manual / Imported | Whether a bar may render |

Bars **must** use the same shared resolver as editor, Collection, Compare, Investment, and Analytics. No parallel “bar-only” star math.

## Display rules

1. **Numerator** = current configured metric value when provenance is known and compatible:
   - validated / exact endpoint / compatible stock / authorized #81 estimate
2. **Denominator** = current-owned-star full endpoint for that metric (not ultimate max)
3. **Complete at current stars** when numerator matches (within existing equality rules) the owned-star full for that metric → bar filled / “complete” affordance
4. **Do not** fill to 100% against gold-max unless owned === maxStars
5. **Do not** fabricate progress % or deltas when:
   - metric unknown / withheld / `calculation_blocked` without compatible stock publish
   - historical package with unknown parts
   - incompatible custom vs disputed references
   - Manual/Imported selected and calculated bar would overwrite source semantics (respect source: show Manual/Imported as the configured value; bars vs owned target only when comparison is defined)
6. Lower installed package (e.g. FXX K 5★ owned / 4★ installed): bar progresses toward **5★ owned full**, with current value from **4★ installed** (or parts), never pretends current equals owned-full
7. Stock @ N★ owned: stock metrics vs owned-star full (Mosler: only agreeing stock metrics; withheld stay empty/gated)
8. Devel #81: estimated intermediates remain valid numerators when estimate preference and prerequisites hold

## Compact UI (proposal)

- One thin bar row per speed/accel/handling/nitro (rank optional / separate — default omit rank bar unless approved)
- Label: short metric name; tooltip: `configured → owned-star target` with provenance chip (Calculated / Estimated / Manual / Imported / Stock)
- Complete state: filled bar + muted “At current stars” (never “Maxed” unless owned === max)
- Unknown: empty track, no % text, no fake delta
- Density: Collection card + table column variants; no hero cards, no stat strips of invented percentages

## Non-goals

- Implementing bars before design approval
- Using ultimate max as the primary Collection bar target
- Inferring installed parts from rank or auto-migrating `upgStar`
- Disabling global conflict protection
- Changing durable Save / EVO retention / Manual Shelby behavior

## Acceptance fixtures (post-approval)

| Case | Expect |
|---|---|
| Fully upgraded 2★ (max 6) | Bars complete vs 2★; not gold-max |
| Stock 2★ / 6★ | Stock numerators vs owned full; incomplete |
| FXX K 5/4 | Current ≈ 4★ package; target 5★ full |
| Terzo 6/2 | Current ≈ 2★ package; target 6★ full |
| Devel 5/6 zero EIP | Estimated numerator; target 5★ full |
| Mosler stock blocked | Agreeing metrics bar; disputed remain gated |
| Manual / Imported | Source value respected; no silent Calculated overwrite |
| Historical unknown parts | No fabricated % |

## Delivery after approval

Focused PR (expected follow-on to #84), CI + GG + independent review, disposable e2e screenshots, no deploy until authorized.
