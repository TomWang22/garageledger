# Configuration-calculation feasibility audit (read-only)

**Date:** 2026-12-10  
**Scope:** Investigation only — **no PR #31**, no implementation, no personal-garage writes  
**Live personal-garage:** revision **4** (unchanged)  
**Representative case:** `alfa-romeo-giulia-gtam`  
**Reference sources:** [ASEC cars](https://asec.tools/cars) · [A9Garage](https://a9garage.pages.dev/)

---

## Executive verdict

GarageLedger can already compute **exact star-profile / stock / gold-max / no-EIP endpoints** and **credit schedules**. It cannot yet compute arbitrary installed stage/common/rare/EIP configurations as exact performance, because acquired ASEC/A9 catalogs provide **part counts and costs**, not validated **per-stage or per-EIP performance increments**.

The Giulia calculated card (**191.9 mph**) is the **4★ profile endpoint** with empty parts — not a parts-driven build. Operator A9Garage five-star max evidence (**195.1 / 77.28 / 48.23 / 49.35 / rank 2895 / 8.61M**) matches catalog **gold-max** exactly. Tracker **194.8** is a separate unverified display capture.

---

## 1. Giulia case-study table

| Evidence source | Rank | Top speed | Accel | Handling | Nitro | Notes |
|---|---:|---:|---:|---:|---:|---|
| Operator A9Garage 5★ max reference | **2895** | **195.1** | **77.28** | **48.23** | **49.35** | Best nitro speed **203.2** (not a GL metric); cost **8.61M** |
| Catalog `max_stats` / star profile 5 (ASEC=A9) | 2895 | 195.110… | 77.28 | 48.23 | 49.35 | Exact match to operator max |
| Catalog `no_eip_stats` (5★ regular, 0 EIP) | 2761 | 194.365… | 76.42 | 46.95 | 47.31 | Direct endpoint available |
| Catalog star profile **4** (current calculated) | 2386 | **191.942…** | **74.24** | **43.66** | **39.97** | `direct_endpoint` · Collection shows **191.9** |
| Catalog stock | 1406 | 186.411… | 67.6 | 33.8 | 25.34 | Direct endpoint |
| Tracker capture (rev-aligned) | — | **194.8** | 76.95 | 47.74 | 48.53 | Unverified website display; ≈ no-EIP / near-max band |
| Imported manual rank | **2844** | — | — | — | — | Preserved; not applied as calculated rank |
| QuickCandidate calculated rank (unused) | 2386 | — | — | — | — | `performanceOnly`; rankReview notes discrepancy |

### Recorded Giulia configuration (personal-garage rev 4)

| Field | Value |
|---|---|
| Owned stars | **5** |
| Selected / imported profile (`upgStar`) | **4** |
| Max stars | **5** |
| `parts` | **`{}` (empty)** — no stage/common/rare/epic counts recorded |
| `evoParts` | `{}` |
| Build | Unknown |
| Confirmation | none (status `missing`) |
| Candidate provenance | `direct_endpoint` → `star_profile_4` |
| Candidate EIP slots at profile 4 | all **0** |
| Profile 5 EIP slot limits | 2 per attribute |
| Profile 4 package counts (catalog) | stage 10; common TS5/A7/H7/N5; rare 2 each |
| Profile 5 package counts (catalog) | stage 12; common 8 each; rare 4 each; epic 2 each |
| Sum of catalog `upgrade_costs` | **8,607,360** credits (= **8.61M**) |

**Interpretation:** Collection “Calculated” for Giulia is **not** “installed parts → performance”. It is “selected star profile 4 endpoint with zero missing EIPs”. Empty `parts` means Parts UI has no recorded installed counts. Manual rank 2844 sits between no-EIP (2761) and gold (2895), so a real operator build is likely **richer than profile 4**, possibly near gold with some EIPs — but that is **not** what the candidate encodes.

### Profile / Parts / Refresh / Collection interaction (Giulia path)

```
Ownership import → raw.star=5, raw.upgStar=4, parts={}
        │
        ├─ Quick Config preview(profile, missingEIPs)
        │     └─ upgrade-effects.calculateConfiguration
        │           └─ prefers direct endpoints (stock / star_N / no_eip)
        │
        ├─ Refresh candidates (ASEC-only)
        │     └─ writes quickCandidate {profile:4, performanceOnly, direct_endpoint}
        │           (does not invent parts; preserves manualRank)
        │
        ├─ Parts tab (updateParts)
        │     └─ writes parts{}, bumps revision, marks verified current stale
        │           └─ does NOT auto-regenerate quickCandidate
        │                 (revision mismatch → Auto falls through until refresh)
        │
        └─ Collection Auto
              └─ compatibleQuickCandidate → shows 191.9 Calculated
```

Editing Parts **invalidates** revision-aligned candidates by bumping `revision`; it does **not** regenerate stats. Refresh / Quick Config Save must be run explicitly afterward.

---

## 2. Reference data granularity

### Available for Giulia (ASEC ≡ A9 details on this car)

| Data | Present? | Role |
|---|---|---|
| Stock / max / no-EIP performance endpoints | **Yes** | Exact calculation |
| Intermediate star profiles 1–5 with stats | **Yes** | Exact calculation at those packages |
| Per-star EIP **slot limits** (`epic` counts) | **Yes** (0 until 5★; then 2/attr) | Limits only |
| Per-star stage / common / rare **package counts** | **Yes** | Configuration identity / cost scaffolding — **not** performance deltas |
| Complete `upgrade_costs` schedule (stage/common/rare/epic credits) | **Yes** (104 rows) | Remaining credits |
| `epic_effects` (per-EIP stat/rank gains) | **No (null)** | Required for partial EIP exact calc |
| `rank_effects` | **No (null)** | Required for exact rank under partial EIP |
| Best nitro / nitro-boosted speed (203.2) | **Not modeled** | A9Garage UI metric outside GL five-stat model |
| Per-stage performance increments | **No** | Not in acquired records |

Source URLs on catalog:  
`https://asec.tools/cars/34` · `https://a9garage.pages.dev/car/alfa-romeo-giulia-gtam`

### Garage-wide (276 unlocked, live ASEC view vs RC1 coverage snapshot)

| Capability | Live ASEC view (rev 4) | RC1 coverage report |
|---|---:|---:|
| Unlocked garage cars | **276** | **276** |
| Catalog-matched / complete stock+profiles+costs | **276** (ASEC present) | **272** (`completeStock` / `costSchedulesComplete`) |
| `no_eip_stats` present | **276** | (bundled in stock/profile coverage) |
| Known EIP requirement sets | **267** cars with max EIP slots > 0 | **263** |
| Distinct no-EIP vs max (stats differ) | **266** | — |
| Star profiles carrying stage package counts | **257** | **272** profiles present (snapshot basis) |
| Complete EIP **stat** effects | **0** | **0** |
| Complete EIP **rank** effects | **0** | **0** |
| Current candidates using `direct_endpoint` | **263** | eligible **259** (snapshot) |
| Candidates with other provenance methods | **0** | — |
| Cars with empty `parts` | **49** | — |
| Cars with recorded part counts (mostly acceptance tooling) | **227** | — |

Live tallies are SELECT-only against personal-garage revision 4 under `asec_only`. The RC1 snapshot (`private/coverage-report-rc1-final.json`) uses a stricter catalog-match denominator (**272**) and still records **zero** complete EIP effect sets — same blocking conclusion.

**Source shape (ASEC / A9):** Raw ASEC `carSingle` and A9 details expose stock, per-star, max, and no-EIP endpoints plus packed `upg_patterns` / `upg_cost` schedules. A9 Lite alone supplies stock + no-EIP only (no star profiles/costs). Normalized catalogs preserve optional `epic_effects` / `rank_effects` when supplied; acquisition never derives them from costs or endpoint deltas. Endpoint-to-endpoint differences are **aggregate package deltas**, not evidence of equal per-stage or per-EIP increments.

**Cost vs performance:** Costs are first-class schedules only. Performance effects for individual EIP/stage installs are **not** in the acquired catalogs. Same incompleteness is already stated in `docs/QUICK-CONFIG.md`, `docs/CONFIGURATION-SOLVER-NOTES.md`, and `docs/ACQUISITION.md`.

---

## 3. Calculation feasibility classification

Engine: `src/upgrade-effects.js` → `calculateConfiguration` / `src/quick-config.js` → `preview`.

There is **no single three-value enum** in code. Exact / estimate / unsupported are encoded via provenance (`direct_endpoint`, `profile_endpoint_minus_validated_effects`), `fieldStatus`, blockers, and unvalidated `candidates`.

| Class | Supported today? | When | Giulia example |
|---|---|---|---|
| **Exact reference endpoint** | **Yes** | Stock; star profile N with missing EIP = 0; max stars with all EIP missing → `no_eip`; gold with missing = 0 | Profile 4 → 191.9; gold → 195.1/2895; no-EIP → 194.4/2761 |
| **Validated additive part calculation** | **API yes / data no** | Partial EIP starts from full profile endpoint and subtracts only `validated: true` effects; stage/common/rare are **never** additive inputs | Catalog effects empty → partial EIP stats/rank **unknown**; uniform averages stay in `candidates` only |
| **Supported performance-only calculation** | **Yes (endpoint-bound)** | Refresh/Quick Config can write performance stats while preserving manual rank (`performanceOnly` / `manual_rank_preserved`) | Current Giulia candidate |
| **Unsupported arbitrary configuration** | **Yes (correctly refused)** | Partial stages between profiles; stage/common/rare mixes that are not a published endpoint; unvalidated EIP subtraction; EVO/OC; ambiguous total-only EIP | “10 stages @ 4★ but only half commons” — no exact path |
| **Unknown rank effects** | **Default for partial EIP** | Rank null without validated rank contributions; see `rank_validated` gap below | Partial EIP preview sets `rank: null` |

### Engine input contract (accepted vs ignored)

- Calculator inputs: selected profile `0..owned`, per-attribute **missing** EIP counts, optional effects/version/total EIP count.
- Parts UI stores `stage` / `common` / `rare` / `epic`, but **only epic counts** feed Refresh via `deriveMissingEpics` (as missing = slots − installed).
- Stage/common/rare are assumed complete through the selected profile; they are not performance calculator inputs.
- **Empty / absent `parts` ⇒ treated as all EIPs installed** (`missing: {}`). Giulia’s `{}` therefore means “full EIPs for the profile,” which at profile 4 is vacuously true (0 EIP slots).
- Partially present parts with **unknown** EIP fields **fail closed** (no candidate), preserving unknown≠zero.

### Explicit non-goals already encoded

- Do **not** invent equal per-EIP effects as confirmed values (`deriveEpicPackageCandidates` → `validated: false` / `uniform_package_average` only).
- Do **not** infer installed parts from manual rank.
- Do **not** interpolate missing intermediate stats.
- Total-only EIP count is ambiguous → enumerate distributions, do not calculate unique stats.

### Effect pipeline nuances (future-facing)

- Lower-level effect API supports car/version/profile/attribute/**slot**-specific gains; the normal catalog path (`effectsFromReference`) repeats one attribute-level `epic_effects` gain across every slot when present.
- Evidence validation (`effect-evidence.js`) can propose private observations; promotion into catalog is a separate reviewed step (`acquisition-review.js`) — never automatic.
- **Gap:** `effectsFromReference` checks stat validation but does **not** require catalog `rank_validated`; once a stat-validated effect carries an integer `rank_gain`, rank can be subtracted. Any future effect ingest must close or document this before relying on partial-EIP ranks.

### What editing parts does today

`updateParts` (`src/model.js`): writes `parts` / `evoParts`, **increments revision**, archives prior configuration, marks verified current **stale**. Stock / gold-max / no-EIP / selected-profile / manual confirmation paths likewise bump revision when they change parts. Existing `quickCandidate` is retained but becomes unusable (revision mismatch). Collection Auto then falls through until explicit Refresh / Quick Config Save. Refresh writes a candidate at the **current** revision and does **not** alter parts or bump revision again. **No automatic regeneration.**

---

## 4. HCI design assessment

### Existing surfaces

| Surface | What it does | Gap vs desired workflow |
|---|---|---|
| **Quick Config** | Select profile + missing EIP counts; preview endpoint/partial; save **candidate** only | Assumes full regular package through profile; does not edit stage/common/rare; does not write installed parts |
| **Parts** | Enter stage/common/rare/epic (or EVO); save installed counts | No performance preview; no remaining-cost preview tied to calc; unknown vs zero is supported via blank→null |
| **Completion / confirmations** | Stock / gold-max / no-EIP / selected-profile tooling | Confirms configurations; not a free-form editor |
| **Collection / Compare** | Displays candidates, tracker, references | Read-side only for this problem |
| **Refresh candidates** | Batch endpoint candidates under catalog policy | Same endpoint model as Quick Config |

### Desired workflow vs engine

| Desired step | Feasible with existing model? |
|---|---|
| Select owned stars | Yes (`raw.star` / save) |
| Select or edit regular installed stages / common / rare | Parts already stores them; **calc ignores them for performance** |
| Enter EIP counts by attribute | Parts + Quick Config missing-EIP (inverse) |
| Preview supported calculated performance | **Only** for endpoint-equivalent configs; else show unknown + blockers |
| Preview remaining credits/parts | **Yes** from `upgrade_costs` + recorded parts (cost side already exists in investment/completion helpers) |
| Compare vs tracker / calculated / gold-max | Yes via Collection/Compare modes |
| Explicit confirm before writing installed configuration | Pattern exists in Completion; unify UX |

### Recommendation (HCI only — not building yet)

Expose **one per-car Configuration editor** that **composes** Quick Config + Parts + cost preview + confirmation:

1. Owned stars / selected profile.  
2. Installed stage/common/rare/EIP with **blank = unknown**, **0 = zero**.  
3. Live **feasibility badge**: Exact endpoint · Partial EIP unsupported · Arbitrary package unsupported.  
4. Preview pane: only fill metrics the engine can resolve; leave others “—”.  
5. Side-by-side: Tracker · Current candidate · Gold-max · No-EIP.  
6. Confirm writes parts (and optionally triggers candidate refresh) — never silent.

Do **not** build a new solver or duplicate the parts/catalog schema. Do **not** show unvalidated EIP averages as if they were exact.

---

## 5. Capability / gap analysis

### Already capable

- Exact stock / star-profile / gold-max / no-EIP performance.
- Complete credit schedules and remaining-cost style accounting.
- Recording installed parts with unknown≠zero.
- Performance-only candidates preserving manual ranks.
- Refusing unvalidated EIP math for confirmed stats.

### Gaps blocking “adjustable installed configuration → exact performance”

1. **No acquired per-EIP / per-stage performance increments** (`epic_effects` / `rank_effects` empty garage-wide).  
2. **Calculator assumes full regular package** at the selected star profile — cannot price performance for mid-package stage/common/rare mixes.  
3. **Parts and Quick Config are split** — operator must reconcile two UIs mentally; empty parts silently means “all EIPs installed” for Refresh.  
4. **Parts edits do not refresh candidates** — revision mismatch hides Calculated until explicit Refresh.  
5. **`rank_validated` not gated** in `effectsFromReference` (latent once effects exist).  
6. **Best nitro speed** and similar A9Garage extras are outside the GL metric model.

### Minimal proposed integration plan (post-review, future PR)

1. **Unify HCI** around one Configuration editor (compose existing modules).  
2. **Feasibility classifier** in UI: map any proposed parts+profile to Exact / Performance-only / Unsupported / Unknown-rank.  
3. **On confirm:** write parts via `updateParts`; optionally offer Refresh candidate for the nearest exact endpoint (do not invent).  
4. **Data acquisition track (separate):** obtain/validate true per-slot EIP effects before enabling partial-EIP exact calc; until then keep derived averages off the confirmation path.  
5. **No solver / no simulator / no parts-from-rank inference.**

---

## 6. Preservation checks (this audit)

| Item | Status |
|---|---|
| personal-garage revision | **4** (read-only SELECT) |
| Acceptance-tooling confirmations | **227** |
| Calculated candidates | **263** untouched |
| Verified observations | **0** |
| Raw captures / manual ranks / parts | Untouched |
| validation / local | Untouched |
| PostgreSQL 5545 / Auction ETL 5544 | Untouched |
| PR #31 | **Not opened** |

---

## Appendix — Engine touchpoints

| Concern | Location |
|---|---|
| Configuration calculator | `src/upgrade-effects.js` (`calculateConfiguration`, `deriveEpicPackageCandidates`) |
| Quick Config preview/save | `src/quick-config.js` (`effectsFromReference`, `preview`), `src/QuickConfig.jsx` |
| Candidate refresh / missing EIP derivation | `src/refresh-candidates.js` (`deriveMissingEpics`, plan/apply) |
| Parts write + revision bump | `src/model.js` `updateParts` |
| Collection candidate acceptance | `src/collection-display.js` (`compatibleQuickCandidate`, revision + release) |
| Manual / stock / gold / no-EIP confirmations | `src/manual-config.js`, `stock-config.js`, `gold-max-config.js`, `no-eip-config.js` |
| Effect evidence / private proposals | `src/effect-evidence.js`, `src/acquisition-review.js` |
| ASEC / A9 normalization | `src/asec-json.js`, `src/a9-details.js`, `src/a9-lite.js` |
| Effect merge (never derived from costs) | `src/catalog-merge.js` |
| Contract / research notes | `docs/QUICK-CONFIG.md`, `docs/CONFIGURATION-SOLVER-NOTES.md`, `docs/ACQUISITION.md` |
| RC1 coverage snapshot | `private/coverage-report-rc1-final.json` |
| Giulia ASEC raw sample | `private/asec/carSingle-34.json` |
