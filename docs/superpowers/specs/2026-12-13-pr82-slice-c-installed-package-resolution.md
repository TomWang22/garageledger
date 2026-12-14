# PR #82 Slice C — Installed upgrade package resolution (design only)

**Status:** Proposal before broad resolver/estimator changes.  
**Baseline:** `d022928` + audit [owned vs upgStar path](c90ed027-602b-4305-99a2-98f9840508f3).  
**Depends on:** Slice A/B UX/persistence; bars (D) wait on this.

## Problem

`raw.star` (owned) and `raw.upgStar` (installed package) already persist separately. Custom Build estimates and Collection calculated stats still call `profileAt(reference, ownedStars)`, so a FXX K **5★ owned / 4★ package** is stored correctly then calculated as a **5★** build. Main-tab presets force profile = stepper stars. Advanced alone exposes package selection.

## Dimensions (keep separate)

| Context | Source | Use |
|---|---|---|
| **Owned stars** | `raw.star` / draft ownedStars | Legal unlock, slot caps, star-up availability |
| **Installed package profile** | `raw.upgStar` when recorded; else draft.profile after explicit package choice | Which reference star-package the parts are meant to match |
| **Installed components** | `parts` (stages/common/rare/epic) | Actual calculator input |
| **Historical import** | Import-time `upgStar` + optional `manualRank` | Provenance only — never invent stages from rank |
| **Current-owned-star target** | `profileAt(ref, ownedStars)` full package | Bars / remaining at current unlock |
| **Ultimate max-star target** | `profileAt(ref, maxStars)` or `max_stats` | Optional secondary comparison |

## Shared resolution algorithm (proposed)

```
resolveInstalledBuild(car, reference):
  owned = raw.star
  packageProfile = integer(raw.upgStar) ? raw.upgStar : null   // null ≠ owned
  parts = car.parts

  if parts unknown/absent:
    if packageProfile == 0: kind = stock_declared
    else if packageProfile != null: kind = historical_package_unknown_parts
    else: kind = unknown
    performance: do not invent stages from packageProfile or rank

  if parts present (including confirmed zeros):
    kind = classifyParts(parts, reference, owned, packageProfile)
      stock | package_fill(N) | regulars_complete_custom_eip | arbitrary_custom
    installedProfileForCalc = packageProfile if parts match package N fill
                            else 'custom' (still keep raw.upgStar history)
    calculateConfiguration(parts, reference)  // always from parts when present
    // NEVER profileAt(owned) solely because owned > packageProfile

  targets:
    currentOwnedStarFull = profileAt(ref, owned)   // bars / remaining
    ultimateMax = profileAt(ref, maxStars)         // optional
    installedPackageFull = packageProfile != null
      ? profileAt(ref, packageProfile) : null
```

### Package kinds

1. **Stock** — all stages/imports 0; `upgStar` 0 or explicit Stock.
2. **Fully installed compatible lower-star package** — parts equal reference fill at N &lt; owned (e.g. FXX K 4★ fill @ 5★ owned).
3. **Fully installed current-owned-star package** — parts equal fill at owned.
4. **Complete regulars + custom EIPs** — regulars at package/owned schedule; epics ≠ package default.
5. **Arbitrary custom** — stages/imports do not match any single package fill.
6. **Historical imported profile, unknown parts** — `upgStar` set, parts empty/missing — show package label + Imported rank; do **not** fabricate stages.

### Editor (HCI)

1. Owned stars selector (must not rewrite package on step alone).
2. Installed package: Stock · 1★ … ownedStars · Custom.
3. Explicit package pick → **confirm** → fill draft parts from compatible reference package (epic inclusion per source). Clear that this establishes draft counts, not historical rewrite.
4. Optional stage/EIP customization → switches to Custom if diverge.
5. Performance source + live preview.
6. Preserve original import `upgStar` in history/raw provenance; new explicit config updates working `upgStar` only via save (no silent migration of 112 cohort).

### #81 estimator note

`estimateCustomBuildStats` / endpoints currently baseline at **owned** full. When installed regulars match a **lower** package (or parts incomplete at owned), using owned-full − missing×per-EIP is wrong if “missing” is measured against owned-full while parts are a 4★ fill.

**Proposal:** estimator inputs become:

- `installedParts` + `packageProfile` (or custom)
- `ownedFullTarget` for “finish current stars” remaining
- Cross-star EIP estimate only when regulars are complete **at the package being estimated** (usually owned when operator is filling toward current-star gold)

Do not change #81 formula constants in this slice’s first landing — gate estimator profile choice behind the shared resolver once A/B land.

### Call sites to retarget (implementation later)

| Call site | Today | After |
|---|---|---|
| `custom-build-estimate.js` `profileAt(..., ownedStars)` | owned | installed package / parts-driven |
| `custom-build-view.js` endpoints | owned full | owned full = **target**; current = parts |
| `saved-build-resolution.js` | null upgStar → owned | null → Stock/unknown per editor parity |
| `applyPlayerPreset` | profile = stepper | profile = selected package |
| `retargetOwnedStars` | unused by stepper | keep unused for write path |
| Compare / Quick Config | already use upgStar | align labels |

### Acceptance fixtures

| Vehicle | Owned / package | Expect |
|---|---|---|
| Ferrari FXX K | 5 / 4 | Calc from 4★ parts or historical; target 5★ full |
| Terzo Millennio | 6 / 2 | Same |
| Fully upgraded 2★/6★ | 2 / 2 full | Bars complete vs 2★ |
| Stock 2★/6★ | 2 / 0 | Stock stats |
| Devel 5★/6★ partial EIP | 5 / 5 regulars | #81 estimate vs 5★ full |

### Non-goals

Silent cohort migration; inferring stages from rank; treating Advanced-only forever; implementing Collection bars before this lands.

---

## Mosler / metric-scoped conflicts (reference)

From [Mosler conflict audit](16969bd3-1e40-47d6-b7b9-9f7ed2de35cd):

**Mosler:** sole conflict `star_profiles.1.stats.acceleration` (79.04 vs 79.40). All five `stock_stats` agree. Stock@3★ needs no `rk`. Keep `calculation_blocked`; stock-only metric reader when profile 0 + confirmed zeros + both-provider provenance.

**12 Cilindri:** 23 conflicts; stock rank/speed/accel agree; stock handling/nitro disagree → withhold those on merged; full row only via explicit asec_only/a9_only.

Slice E implements that reader; not part of C’s package-resolution design.
