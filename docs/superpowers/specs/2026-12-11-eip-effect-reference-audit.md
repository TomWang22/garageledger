# EIP / upgrade reference effect audit (read-only)

**Date:** 2026-12-11  
**Main tip at audit:** `fff81cb` (PR #43 Collection toolbar merged)  
**Scope:** Design support for Workstream G (Custom Build & EIP Editor) — **no product mutation**, no live 5545 writes, no tw5126 credential changes  
**Catalog under audit:** `private/asec-cohort-normalized.json` (277 cars) plus matching A9 details / lite shapes  
**Related:** `docs/superpowers/specs/2026-12-10-config-calculation-feasibility-audit.md`, `docs/ACQUISITION.md`, `docs/QUICK-CONFIG.md`

---

## Executive verdict

Acquired ASEC and A9Garage **details** data already supply **cumulative** per-star stage / common / rare / epic **slot limits**, credit schedules, and stock / star-profile / no-EIP / gold-max **performance endpoints**.

They do **not** retain exact **per-EIP** (or per-stage / per-common / per-rare) performance or rank effects. Catalog `epic_effects` / `rank_effects` are **null garage-wide**. Validated coverage is **0**. Partial-EIP calculation remains API-ready and **data-blocked**.

Operator Kimera EVO37 screenshot package deltas match catalog **no_eip → gold-max** endpoints. Those deltas are **combined 8-slot package differences**, not proven individual EIP effects. Equal increments are **not** validated (rank 138 / 8 = 17.25).

---

## 1. Source encoding

### Packed upgrade pattern (ASEC `upg_patterns` / A9 details)

Seven-tuple per star: `[stage, u0, u1, r0, r1, e0, e1]` decoded in `src/asec-json.js` (`decodeAsecPartPattern`) and reused by `src/a9-details.js`:

| Field | Meaning |
|---|---|
| `stage` | Regular upgrade stage **cap** at that star (cumulative) |
| `u0,u1` | Common import caps → `{top_speed:u0, acceleration:u1, handling:u1, nitro:u0}` |
| `r0,r1` | Rare import caps (same palindrome) |
| `e0,e1` | Epic / EIP slot caps (same palindrome) |

### Normalized `star_profiles[N]`

Per star `1..max_stars`:

```text
{
  stats: { rank, top_speed_mph, acceleration, handling, nitro },
  stage: number,
  common: { top_speed, acceleration, handling, nitro },
  rare:   { ... },
  epic:   { ... },
  cumulative_cost: null   // unused in acquired payloads
}
```

`stats` is the **full published package at that star**, including all EIP slots available when `epic` counts are non-zero.

### Performance endpoints

| Endpoint | Field | Meaning |
|---|---|---|
| Stock | `stock_stats` | Unupgraded |
| Star N full | `star_profiles[N].stats` | Full regulars + all EIPs available at N |
| No-EIP max | `no_eip_stats` | Max regulars at **max stars**, epic 0 |
| Gold-max | `max_stats` ≡ `star_profiles[max_stars].stats` | Full package including all EIPs |

**A9 lite** supplies stock + no-EIP only — **insufficient** for Custom Build limits/costs.

### Costs

`upg_cost` expands to rows `{ metric, kind: stage|common|rare|epic, slot, credits, required_stars }`. Only **newly unlocked** slots vs the prior star are emitted (`slot > before`). Installed caps remain **cumulative** slot indices.

### Incremental vs cumulative

| Domain | Semantics |
|---|---|
| Stage / common / rare / epic **counts** in profiles | **Cumulative** across stars |
| Cost schedule rows | Incremental unlock events (`required_stars` = first unlock star) |
| Blueprint BP costs (separate feature) | Incremental transitions — **not** this audit |

Evidence: decreases rejected in cost builders; Kimera stage `3→6→8→10→12`; docs in `QUICK-CONFIG.md` / `CONFIGURATION-SOLVER-NOTES.md`.

### Assumptions rejected by data

- EIPs only at maximum stars — **false** (179 cars unlock earlier).
- Equal EIP slot limits across attributes at a given star — **false** at mid-stars for 129 cars.
- Equal per-EIP performance increments — **unproven**; not present as validated effects.

---

## 2. Coverage tallies (ASEC cohort 277)

| Metric | Count |
|---|---:|
| Cars in cohort | **277** |
| Cars with EIP unlock **below** max stars | **179** |
| First EIP at 3★ / 4★ / 5★ (subset of below-max) | **27 / 137 / 15** |
| Cars with **asymmetric mid-star** epic maps | **129** |
| Cars with **zero** EIP at all stars | **9** |
| Cars with non-null populated `epic_effects` | **0** |
| Attributes with `stat_validated: true` | **0** |
| Attributes with `rank_validated: true` | **0** |

Schedules: representative cars below report `upgrade_costs_complete: true`. Some cars (e.g. Manifesto) have a `no_eip_stats` object whose **metric fields are null** — package EIP deltas are **not computable** until a real no-EIP endpoint exists.

Grep of acquired `private/*.json` payloads: no populated `stat_validated` / `rank_validated` objects.

---

## 3. Representative vehicles

### Kimera EVO37 (`kimera-evo37`) — operator screenshot car

| | no_eip | gold-max | package Δ |
|---|---:|---:|---:|
| Rank | 2970 | 3108 | **+138** |
| Top speed mph | 184.050 | 185.044 | **+0.994** (~0.9 rounded) |
| Acceleration | 80.18 | 80.98 | **+0.80** |
| Handling | 77.00 | 78.18 | **+1.18** |
| Nitro | 55.39 | 57.43 | **+2.04** |

- Max stars **5**; EIP **0** @1–4★; **2 per attribute** @5★ (8 slots).
- Matches operator “two available epics per attribute” and rounded package deltas.
- `epic_effects`: null. Equal per-EIP split **not** validated.

### EIP already applicable below max stars

| Car | Max ★ | First EIP ★ | Mid-star epic example | Max epic |
|---|---:|---:|---|---|
| Jaguar F-Type SVR | 4 | 3 | TS/Nitro **1**, Acc/Hand **0** | 2 each |
| McLaren Elva | 5 | 4 | Acc/Hand **1**, TS/Nitro **0** | 2 each |
| Lotus E-R9 | 6 | 5 | TS1 Acc2 Hand2 Nitro1 | 3 each |
| Lamborghini Manifesto | 6 | 4 | Acc/Hand **1** @4★; then 1/3/3/1 @5★ | 4 each |

### No EIP

| Car | Max ★ | Notes |
|---|---:|---|
| Chevrolet Camaro LT | 3 | All epic maps 0; no_eip ≡ max package delta 0 |

### EIP only at max (like Kimera)

| Car | Max ★ | First EIP | Package Δ (no_eip → gold) |
|---|---:|---|---|
| Alfa Romeo Giulia GTAm | 5 | 5★ · 2/attr | rank +134 · TS +0.746 · Acc +0.86 · Hand +1.28 · Nitro +2.04 |

### Incomplete no-EIP endpoint

| Car | Issue |
|---|---|
| Lamborghini Manifesto | `no_eip_stats` keys present but rank/stats **null** — do not invent package EIP deltas |

---

## 4. Adapter / engine retention status

| Path | Role | Retains per-EIP effects? |
|---|---|---|
| `src/asec-json.js` | ASEC carSingle normalize | **No** — endpoints + patterns + costs only |
| `src/a9-details.js` | A9 details normalize | **No** — same; header notes effects not derived from deltas |
| `src/a9-lite.js` | Lite feed | Stock + no-EIP only |
| `tools/asec_json_import.mjs` / `a9_details_import.mjs` | Import | Do not synthesize `epic_effects` |
| `src/upgrade-effects.js` | Calculator | Accepts validated effects; fail-closed without them |
| `src/quick-config.js` `effectsFromReference` | Catalog → effect records | Requires `stat_validated` / `rank_validated` independently |
| `src/rank-ingest.js` | Pipe-table ingest | May write `rank_validated: false` only |
| `src/effect-evidence.js` | Private observations | Never auto-promotes to catalog |
| `src/catalog-merge.js` | Merge | Demotes validation flags without agreeing provenance |

**Conclusion:** Exact per-EIP effects are **not present in acquired source JSON** and are **not dropped by a bug in retention** — they were never supplied. Optional catalog fields exist for a future reviewed ingest.

---

## 5. Normalization model (when exact effects appear)

Proposed provenance-aware shape (additive to existing snake_case catalog fields):

```text
epic_effects[attr] = {
  // Prefer per-slot when source provides it:
  slots: [
    {
      slot: 1,
      required_stars: 5,
      stat_gain: number,
      rank_gain: integer | null,
      stat_validated: boolean,
      rank_validated: boolean,
      provenance: { source, method, acquired_at, game_version }
    }
  ],
  // Attribute-level only when source has no per-slot split — document explicitly:
  // stat_gain, rank_gain, stat_validated, rank_validated, provenance
}
```

Rules:

1. `stat_validated` and `rank_validated` are **independent**.
2. Calculator subtracts stats only when `stat_validated === true`; rank only when every applied effect has `rank_validated === true` and integer `rank_gain` (PR #31 gate).
3. Merge demotes flags when provenance sources disagree (`catalog-merge.js`).
4. Uniform averages from package deltas remain **`validated: false`** candidates (`deriveEpicPackageCandidates`) — never production verified coefficients.
5. No speculative rank solver.

---

## 6. Interpolation estimate (endpoints only)

When only endpoints exist, UI may offer an **optional, explicitly labeled** estimate:

```text
estimate_per_eip[attr] = (gold_max[attr] − no_eip[attr]) / total_eip_slots_at_max
```

or, when a true current-star no-EIP endpoint exists (today usually only max-star `no_eip_stats`):

```text
(current_star_full[attr] − current_star_no_eip[attr]) / slots_at_owned
```

Constraints:

- Default **off**.
- Label: **interpolation estimate (unvalidated)**.
- **Never** drives production rank calculation or `verified` status.
- Refuse estimate when no-EIP metrics are null/missing or slot total is 0.
- Kimera example: TS ≈ 0.994/8 ≈ 0.124 mph per slot if forced equal — **not** claimed as truth.

---

## 7. Experimental before/after observation format (future)

Keep **private** and separate from production coefficients until reviewed:

```text
{
  schema: "garageledger.eip_observation.v1",
  car_id: string,
  owned_stars: integer,
  attribute: "top_speed" | "acceleration" | "handling" | "nitro",
  eip_before: integer,
  eip_after: integer,
  performance_before: { rank, top_speed_mph, acceleration, handling, nitro },
  performance_after:  { rank, top_speed_mph, acceleration, handling, nitro },
  attestation: {
    no_unrelated_configuration_change: true,
    observed_in_game: true
  },
  game_version: string | null,
  observed_at: iso8601,
  screenshot_ref: string | null,
  notes: string | null
}
```

Ingest path: extend `effect-evidence.js` / acquisition-review proposals only. **No** auto-write into `epic_effects`.

---

## 8. Implications for Workstream G

1. Player editor can honestly edit **EIP counts** and show **installed vs missing** from `star_profiles[owned].epic` today.
2. Exact **calculated** stats for partial EIP builds remain unavailable until validated effects exist.
3. Observed performance must be **independently editable** and must not be overwritten by EIP edits.
4. Dual cost targets (finish @ current stars vs gold-max) can use existing schedules when `upgrade_costs_complete`.
5. Test matrix must include: Kimera (EIP @ max only), Jaguar/Elva/Lotus/Manifesto (EIP below max / asymmetric), Camaro (no EIP), unknown limits, partial EIP, current-star complete, gold-max.

---

## Non-goals of this audit

- No live catalog publish, personal-garage write, or migration 005  
- No inventing validated coefficients from package deltas  
- No Auction ETL / 5545 changes  
- No Workstream C / D / E / F scope expansion  
