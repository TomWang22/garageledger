# Custom Build & EIP Editor design (Workstream G)

**Date:** 2026-12-11  
**Base:** cumulative main `fff81cb` (PR #43 Collection toolbar) or later verified main  
**Workstream:** **G** — Custom Build & EIP Editor (independent of C/D/E/F)  
**Acceptance surface (implementation later):** isolated `tw5126` · UI `5191` · API `8791` · PG `5556`  
**Prior art:** PR #31 configuration editor (`ConfigurationEditor`), feasibility audit 2026-12-10, EIP effect audit `2026-12-11-eip-effect-reference-audit.md`  
**Status:** Operator-approved for Subagent-Driven implementation (2026-12-11 refinements below incorporated)

---

## Problem

Asphalt players think in **stock / maxed / custom epics / gold-max**, not in internal upgrade-accounting grids first.

Today Collection **Edit** opens a parts-first `ConfigurationEditor`: stage/common/rare/epic drafts and endpoint presets. Observed performance (rank, top speed, acceleration, handling, nitro) lives mainly in Bulk edit / Manual stats. Operators must leave the build sheet to record what the car **actually shows in-game**.

Additionally:

- EIP slot limits vary by **vehicle, attribute, and owned stars** (many cars unlock EIPs below max; mid-star maps are often asymmetric).
- Acquired catalogs have **no validated per-EIP effects** — only package endpoints — so partial custom builds cannot honestly invent calculated stats.
- Current-star completion and full gold-max completion are different player goals and must stay separate in cost and presentation.

---

## Goals

1. Player-oriented Custom Build sheet where **installed EIP counts** and **current observed performance** are **independently editable**.
2. Presets: Stock · Maxed at current stars · Maxed with custom EIPs · Fully upgraded at current stars · Full gold-max · Advanced configuration.
3. Derive limits from **owned stars** + selected supported configuration; never assume equal EIP limits or max-star-only EIPs.
4. Show installed vs missing epics with distinct colors; per-attribute and total EIP counts; unknown ≠ explicit zero.
5. Changing EIP/parts **must not** auto-overwrite observed performance; freshness confirmation required when config changes.
6. Preserve Advanced Configuration, `manualRank`, raw tracker evidence, and existing Parts / Quick Config surfaces in v1.
7. Dual cost targets with disclosure; optional labeled interpolation estimates only; experimental evidence format kept private.

---

## Non-goals

- Speculative solver or auto-`verified` labeling of manual stats  
- Treating equal EIP increments as truth  
- Unauthorized artwork (Workstream D)  
- Expanding merged Collection toolbar (Workstream C) or bundling Compare/Analytics (E/F)  
- Live migration 005, account claim, 5545 / 5544 mutation, tw5126 password rotation  
- Removing Advanced Configuration or Quick Config in v1  
- Auto-promotion of experimental EIP observations into production `epic_effects`

---

## Architecture

```mermaid
flowchart TB
  subgraph ui [Custom Build sheet]
    Presets[Player presets]
    EipPanel[EIP counts UI]
    PerfPanel[Observed performance editors]
    Compare[Per-attribute presentation]
    Cost[Dual cost targets]
    Adv[Advanced parts grid]
  end
  subgraph drafts [Dual draft]
    PartsDraft[parts + profile draft]
    ObsDraft[observation draft + source + freshness]
  end
  subgraph commit [Confirm paths]
    SaveParts[Save parts only]
    SaveBoth[Save parts + confirmed stats]
    Stale[Mark current stale]
    DraftObs[Write draft observation]
  end
  Presets --> PartsDraft
  EipPanel --> PartsDraft
  Adv --> PartsDraft
  PerfPanel --> ObsDraft
  PartsDraft --> SaveParts
  PartsDraft --> SaveBoth
  ObsDraft --> SaveBoth
  SaveParts --> Stale
  SaveBoth --> DraftObs
  SaveBoth --> Stale
```

**Primary surface:** evolve `ConfigurationEditor` / `configuration-editor.js` opened from Collection Edit.  
**Advanced:** existing 4×4 parts grid remains behind **Advanced configuration**.  
**Quick Config / Parts tab:** remain; link from Custom Build; Quick Config stays **candidate-only**.

---

## 1. Star-specific configuration limits

### Source of truth

- Cumulative caps from `star_profiles[ownedStars]` (and cost rows’ `required_stars` for unlock gating).
- Adapters: `src/asec-json.js`, `src/a9-details.js` (see effect audit).
- Epic limit `0` ⇒ attribute EIP control shows **N/A** (not editable as a positive count).
- Missing / incomplete profiles ⇒ limits **unknown**; refuse presets that need them.

### Owned stars vs selected profile

- Default limits use **owned stars** (`raw.star`).
- Selected reference profile (`upgStar` / draft profile) may be ≤ owned; epic caps for the draft use the profile’s `star_profiles` entry when the preset is profile-scoped, otherwise owned-star caps for “at current stars” presets.
- Never use max-star epic maps when the player does not own max stars.
- **Never sum cumulative caps across star levels** — use the single applicable star’s caps only.
- Derive stage/common/rare/epic limits by **canonical vehicle id, attribute, and applicable star**. Never hardcode “2” or “3” epics per attribute universally.
- **Changing selected reference profile must not silently discard previously recorded installed parts.** Profile changes update *limits and comparison targets*; recorded `parts` remain until the operator explicitly edits or applies a preset that overwrites the draft. On confirm, unknown fields stay unknown — never treat empty/`{}` parts as “all installed.”

### Completion notions (keep separate)

| Concept | Definition |
|---|---|
| Current-star complete (full EIP) | Installed stage/common/rare/epic equal caps at **owned** stars |
| Current-star regulars complete | Stage/common/rare at owned caps; epic **0** |
| Gold-max complete | Full package at `max_stars` (requires owning max) |

---

## 2. Player presets

Custom Build is the **primary** editing experience. Advanced Configuration is retained.

| Control | Draft meaning | Gate |
|---|---|---|
| **Stock** | All stage/common/rare/epic = **0**; profile **0** | Reference present |
| **Regular upgrades maxed at current stars** | Stage/common/rare filled to owned-star caps; **epic unchanged** if already recorded, else **unknown** (not forced to max EIP) | Owned ≥ 1; `star_profiles[owned]` known |
| **Maxed with custom EIPs** | Regulars filled from schedule through owned stars; **EIP counts independently editable** (primary workflow). Prefill: recorded installed epic if known; else leave **unknown** (blank) — do not force zero or assume installed | Owned ≥ 1; per-attr epic limits from owned profile (0 → N/A) |
| **Fully upgraded at current stars** | Regulars maxed through owned stars; **epic = 0** (current-star no-EIP). **Not** identical to catalog `no_eip_stats` unless owned = max | Owned ≥ 1 |
| **Full gold-max** | Max package at `max_stars` (regulars + all EIPs) | Must **own max stars** + complete schedule |
| **Advanced configuration** | Reveal existing attribute × kind grid | Always |

Preset application is **draft-only** until confirm (same as PR #31).

**Note:** “Regular upgrades maxed at current stars” is distinct from “Fully upgraded at current stars” (epic forced 0) and from a full current-star package including all EIPs (available via Maxed with custom EIPs set to full slots, or Advanced).

### Maxed with custom EIPs workflow

1. Apply regular stage/common/rare from applicable reference schedule at owned stars as an **explicit draft**.
2. Show EIP steppers / slot chips per attribute within owned-star limits.
3. Display installed (filled) vs missing (distinct muted color) slots; per-attribute `installed/available` and **overall completion**.
4. Support unknown, explicit zero, asymmetric limits, and vehicles with **no currently available EIPs** (all N/A).
5. Performance fields remain independent (section 3).

---

## 3. Editable current performance

### Fields

Independently editable on the same sheet:

- Current top speed (mph storage; display per prefs)
- Acceleration, handling, nitro
- Rank

### Prefill + disclosure

Prefill priority (disclose source label):

1. Existing `car.current` values (note status: verified / draft / stale / missing)
2. Else compatible tracker / `displayCapture` fields
3. Else `raw.manualRank` for rank only
4. Else blank (unknown)

### Independence rules

1. Changing EIP or other parts **never** copies calculated, reference, or estimate stats into observation fields.
2. When installed parts / profile become incompatible with the configuration context of an existing observation, flag the observation (**stale** / freshness required). Do not silently keep treating old values as applicable.
3. Saving observed values as applicable to the new configuration requires explicit reconfirmation:  
   **“I confirm these values were freshly observed in-game for this configuration.”**
4. Saved observations use status **`draft`** (operator-recorded). **Never** auto-`verified`.
5. Preserve `raw.manualRank` and raw tracker captures; do not overwrite import evidence.
6. Confirm paths:
   - **Save parts only** → parts write; mark prior `current` stale when present; do not mutate observation numbers.
   - **Save parts + confirmed stats** → parts write + observation write as `draft` with freshness attestation.
7. Newly saved draft observations remain usable through Collection and Compare under **existing evidence policies** (draft ≠ verified; Auto must not silently promote). Historical observations in `history[]` are not rewritten.
8. Preserve units (`top_speed_mph` storage) and source provenance labels on prefill.

---

## 4. Individual EIP effects and optional interpolation

See `docs/superpowers/specs/2026-12-11-eip-effect-reference-audit.md`.

Audit acceptance: **277** vehicles · **179** EIP below max · **129** asymmetric mid-star · validated `epic_effects` coverage **0**.

### Exact effects

- Engine fail-closed without `stat_validated` / `rank_validated`.
- No speculative rank solver; no auto-promotion of experimental evidence.

### Optional experimental estimate (OFF by default)

When **all** compatibility gates pass for a given attribute at the applicable star:

```text
estimated_stat = no_eip_stat + (full_eip_stat − no_eip_stat) × (installed_eips / applicable_eip_slots)
estimated_missing_gain = full_eip_stat − estimated_stat
estimated_per_eip = (full_eip_stat − no_eip_stat) / applicable_eip_slots
```

Use highest available reference precision; apply existing display rounding only in UI.

**Compatibility gates (all required):**

- Same canonical vehicle
- Compatible catalog source/release
- Same star level for both endpoints and slot caps
- Same regular-upgrade baseline (full regulars at that star; estimate assumes regulars complete)
- No unsupported EVO/OC modifier mixing
- Nonzero applicable EIP slots at that star
- Both endpoints available and compatible

**Never invent missing mid-star no-EIP endpoints.** If `no_eip_stats` is only defined at max stars, estimates at lower stars are **withheld** unless a true same-star no-EIP endpoint exists.

**Label:** equal-increment assumption — **not** validated effects.  
**Never** replace observed values, exact candidates, or verified stats with estimates.  
**Never** produce speculative **rank** estimates.

---

## 5. Performance and missing-part presentation

Primary row (always visible) per attribute:

| Field | Content |
|---|---|
| Actual observed | Editable; never replaced by estimates |
| Supported calculated | Exact endpoint or validated installed calc only; else unsupported |
| Installed / missing EIP | Distinct colors; per-attr + overall completion |

**Reference details** (collapsed by default — expandable):

| Field | Content |
|---|---|
| Current-star full-EIP target | `star_profiles[owned].stats` when present |
| Full gold-max target | `max_stats` when relevant |
| Observed gap to reference | Reference − observed — labeled **observed gap** (not interchangeable with missing-EIP gain) |
| Experimental estimated missing EIP gain | Only when estimate enabled **and** compatibility passes |
| Estimated per-EIP contribution | Shown separately when estimate enabled |

Rules:

- An observed gap to a reference endpoint is **not** necessarily attributable entirely to missing EIPs — never present those quantities as interchangeable.
- Do **not** hide observed stats when custom-build calculation is unsupported.
- Unknown vs explicit zero preserved for parts and stats.

### Color semantics (design tokens; fit existing CSS variables)

- Installed EIP slots: saturated accent (existing positive/complete token if available)
- Missing EIP slots: distinct muted warning/incomplete token — **not** the same as installed
- Observed gap: neutral emphasis
- Estimate chips: warning-style “estimate” label

---

## 6. Cost accounting

Two separate targets, always labeled:

1. **Finish current owned stars** — missing vs owned-star cumulative caps; only slots with `required_stars ≤ owned` (currently installable).
2. **Reach full standard gold-max** — missing vs max-star package, including **future** slots (`required_stars > owned`) listed separately from currently installable.

Rules:

- Use existing cumulative schedules; **do not double-count** cumulative parts across stars.
- Unknown installed counts must **not** produce falsely exact remaining costs → show unknown.
- Disclosure: schedule source + `upgrade_costs_complete`.

Reuse / extend `remainingCost` / `investment` with `target: 'current_stars' | 'gold_max'` and a `futureSlots` breakdown for gold-max.

---

## 7. Experimental evidence

Audit and **reuse** the existing per-EIP acquisition / `effect-evidence` format where possible. Retain configuration context, game version, units, modifier state, installed counts before/after, and observed stat/rank changes.

- Evidence stays **private**.
- **No** automatic promotion to production validated coefficients.
- **No** speculative rank solver.
- Schema helpers + coverage CLI ship in implementation; full capture UI may remain Advanced/deferred.

---

## 8. Wireframes

### 8.1 Primary Custom Build sheet

```text
┌─────────────────────────────────────────────────────────────────┐
│ Custom Build — Kimera EVO37 · 5★ / 5★ · Class S                 │
│ [Stock] [Regulars maxed @ current] [Maxed + custom EIPs]        │
│ [Fully upgraded @ current] [Gold-max] [Advanced…]               │
├─────────────────────────────────────────────────────────────────┤
│ Epic imports @ current stars                                    │
│  Top speed  [■ ■] 2/2     Acceleration [■ ■] 2/2                │
│  Handling   [■ □] 1/2     Nitro        [□ □] 0/2                │
│  Total installed 5 / 8 available · missing 3                    │
│  legend: ■ installed  □ missing                                 │
├─────────────────────────────────────────────────────────────────┤
│ Current performance (observed)     source: Tracker · stale?     │
│  Rank [3064]  TS [___]  Acc [___]  Hand [___]  Nitro [___]      │
│  ☐ I confirm these are freshly observed after this configuration│
├─────────────────────────────────────────────────────────────────┤
│ Attribute comparison                                            │
│          Observed  Calculated  @current+EIP  Gold-max  EIP Δ*   │
│  TS      …         unsupported  185.0        185.0     est off  │
│  …                                                              │
│  * EIP Δ only if validated or estimate enabled                  │
├─────────────────────────────────────────────────────────────────┤
│ Cost                                                            │
│  Finish @ current stars:  N common · N rare · N epic · credits  │
│  Reach gold-max:          … (same if already at max)            │
│  Schedule: ASEC · complete                                      │
├─────────────────────────────────────────────────────────────────┤
│ [Cancel]     [Save parts only]     [Save parts + confirmed stats]│
└─────────────────────────────────────────────────────────────────┘
```

### 8.2 Advanced panel (existing grid preserved)

```text
┌ Advanced configuration ─────────────────────────────────────────┐
│ Profile / upgStar: [0..owned]                                   │
│            stage   common   rare   epic                         │
│ Top speed  [  ]    [  ]     [  ]   [  ]   limits shown; N/A ok  │
│ Acceleration …                                                  │
│ blank = unknown · 0 = explicit zero                             │
│ [Hide advanced]                                                 │
└─────────────────────────────────────────────────────────────────┘
```

### 8.3 EIP-below-max example (Jaguar F-Type SVR @ 3★)

```text
Owned 3★ / max 4★
Epic available @ 3★: TS 1 · Acc 0 (N/A) · Hand 0 (N/A) · Nitro 1
Maxed @ current → epic TS=1, Nitro=1, Acc/Hand N/A→0
Gold-max gated until owned 4★
Cost target “finish @ current” ≠ “gold-max”
```

### 8.4 Flow

```mermaid
stateDiagram-v2
  [*] --> Edit
  Edit --> Review: Review
  Review --> Edit: Back
  Review --> SavedParts: Save parts only
  Review --> SavedBoth: Save parts + confirmed stats
  SavedParts --> [*]: parts written current stale
  SavedBoth --> [*]: parts + draft observation
```

---

## 9. Data / API contracts (no DDL)

- Continue JSONB workspace car shape: `parts`, `current`, `history`, `raw.manualRank`, `displayCapture`, `quickCandidate`.
- Observation save uses existing `save` / history patterns with status `draft`.
- Optional estimate remains UI-only or candidate annotation — not `verified`.
- Experimental observations: private files / evidence store only.

---

## 10. Test matrix (implementation acceptance)

| Fixture | Assert |
|---|---|
| Kimera EVO37 @5★ | 2 EIP/attr; package Δ matches audit; custom EIP edit 0..2 |
| Jaguar F-Type SVR @3★ | Asymmetric EIP; Acc/Hand N/A |
| Lotus E-R9 @5★ | 1/2/2/1 mid-star map |
| Manifesto @4★ | Acc/Hand EIP only; null no_eip metrics → no false package Δ |
| Camaro LT | All EIP N/A; presets still work for regulars |
| Unknown parts `{}` | Prefill epic unknown under custom-EIP preset |
| Partial EIP | Calculated unsupported without validated effects; observed still editable |
| Gold-max below max stars | Preset disabled with reason |
| Parts-only save | `manualRank` preserved; current stale; stats not overwritten |
| Parts+stats save | Requires freshness checkbox; status draft not verified |

Automated: unit (presets, limits, dual draft, cost targets) + Playwright on 5191/8791/5556. Mutation tests use **disposable** accounts; tw5126 freeze unchanged.

---

## 11. Constraints

- Isolated **5191 / 8791 / 5556** only; durable LaunchAgent stack may remain up.
- Preserve live revisions **4 / 9 / 1**, verified backups, PostgreSQL **5545**, Auction ETL **5544**, RC1, Colima.
- GitGuardian reported independently on any future PR.
- Open implementation PR after acceptance; **do not merge** until reviewed.

---

## 12. Deliverables checklist

| Deliverable | Path |
|---|---|
| Effect / reference audit | `docs/superpowers/specs/2026-12-11-eip-effect-reference-audit.md` |
| This design + wireframes | `docs/superpowers/specs/2026-12-11-custom-build-eip-editor-design.md` |
| Implementation plan | `docs/superpowers/plans/2026-12-11-custom-build-eip-editor.md` |

---

## Spec self-review

- No TBD placeholders left for preset semantics, independence rules, or effect policy.  
- Workstream G explicitly separated from C/D/E/F.  
- Current-star vs gold-max completion and cost targets called out twice (limits + cost) intentionally.  
- Interpolation estimate optional and non-authoritative.  
