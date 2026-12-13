# Design & feasibility — performance-source-first, Imported workflow, EVO tuning

**Status:** design review gate — **no implementation** until operator acceptance.  
**Base:** cumulative main `1f20df5` (PR #58 + #59). Do **not** reopen those PRs.  
**Freeze:** preserve PR #52–59 calculation/persistence/Collection/Compare/Home/Analytics; preserve tw5126 working copy, credentials, 5191/8791/5556, live 5545, Auction ETL 5544, Colima, RC1, research `de8f2b5`, sealed backups. No auto catalog refresh, `rank_validated` promotion, RC2, or cutover.

Three independently reviewable workstreams (may later ship as one PR):

| Stream | Intent |
|---|---|
| **A** | Performance-source-first Custom Build workflow |
| **B** | Functional Imported configuration vs performance |
| **C** | Dedicated EVO tuning configuration + calculation |

---

## 0. Current-state findings (code + data)

### Performance mode today
- Modes already exist: `calculated` | `imported` | `manual` (`src/performance-source.js`).
- UI: `PerformanceSourceSection` sits **below** Owned stars + Upgrade status (`ConfigurationEditor.jsx`), not under vehicle identity.
- Mode is **session-only**: `useState('calculated')` — every open silently forces Calculated. No persisted explicit selection.
- Catalog policy remains correctly separate.
- Imported channel = revision-aligned tracker / `displayCapture` + `manualRank`; disclosure already says it is **not** personal live performance.
- Ordinary save does not overwrite imported; Calculated is derive-at-read via `resolveSavedBuild` (PR #58).

### Imported / A9Garage export surface
Authorized garage JSON (`a9garage_export: 1`) car fields only:

`car`, `carId`, `star`, `upgStar`, `oc`, `evo`, `manualRank`, `noEip`, `locked`

**Not present:** parts / EIP counts, EVO component IDs, owned-stars attestation beyond `star`, personal displayed multi-stats, capture timestamp inside the export row (timestamp is document-level `exported_at`; tracker card capture is a separate `displayCapture` path).

### EVO today
- Catalog: `evo_supported` boolean; merge allow-list includes empty `evo_parts` (never populated in retained cohort).
- Personal: `raw.evo === true` Boolean; `evoParts` object exists but **all empty** for tw5126 sealed snapshot.
- Legacy Parts tab: free-text slots `engine|transmission|nitro|nitro_gain|special_pack` — no catalog IDs, no calc.
- Calculator: EVO/OC remain **unsupported** (fail-closed); do not invent coefficients / do not promote `rank_validated`.
- `collection-evo.js`: `evoRecordedInstalled` ≡ `raw.evo === true` only.

### Upstream public EVO sources (authorized read-only)
| Source | Access | Notes |
|---|---|---|
| ASEC EVO Viewer | `https://asec.tools/cars/evo?car={asec_id}` | Shelby = `car=21` (operator URL `?car=238` is Lykan, not Shelby) |
| ASEC EVO JSON | `https://asec.tools/data/evo/{asec_id}_evo.json` | Full stock + archetypes + parts/effects |
| ASEC Guide | `/news/EVO_Tuning_and_EVO_Viewer_Guide` | Rules: gold-max prerequisite; 5 groups; one active each; archetype from weight |
| A9Garage EVO Lab | `https://a9garage.pages.dev/evo` | 17 supported cars; credits ASEC/miser_roman/bholla64 |
| A9Garage `api_evo.json` | public R2 | Same conceptual schema; Shelby part IDs match ASEC; ASEC retains richer `speedCoeff` / `accelTable` / some `topSpeed.air` deltas |
| Fandom Shelby page | requested | **403** via fetch — not used |

**Redistribution:** public schema research only. Do not commit raw third-party dumps. Catalog ingest still requires operator `reuse_authorized` attestation per `docs/CATALOG.md`.

---

## Stream A — Performance-source-first workflow

### A.1 Wireframes (player-facing)

**A1 — First open, no explicit saved selection**

```
┌ Custom Build — {Car} · Class {X} · {n}★ / {max}★ ─────────────┐
│ Artwork / identity                                             │
│                                                                │
│ How should performance be shown?                               │
│   ○ Calculated   — from the upgrade counts you record          │
│   ○ Imported     — last tracker / import snapshot (historical) │
│   ○ Manual       — numbers you type                            │
│                                                                │
│ [ Continue ]   (disabled until one choice)                     │
│                                                                │
│ — independently editable below after choice —                  │
│ Owned stars · Standard upgrades / EIPs · EVO tuning (if any)   │
└────────────────────────────────────────────────────────────────┘
```

Copy rules: concise; no “observation attestation” language in the chooser; do not say catalog policy here.

**A2 — Returning open with explicit saved selection**

```
┌ Custom Build — {Car} … ────────────────────────────────────────┐
│ identity                                                       │
│ Performance: [ Calculated | Imported | Manual ]  ← restored    │
│ Owned stars …                                                  │
│ (mode-specific panels)                                         │
└────────────────────────────────────────────────────────────────┘
```

**A3 — Placement change**
1. Vehicle identity header  
2. **Performance source** (chooser or restored chips)  
3. Owned stars  
4. Standard upgrade / EIP configuration (always independently editable)  
5. EVO Tuning section/tab when capable (Stream C)  
6. Mode-specific performance readout / calculator  
7. Save  

Upgrade-status presets and Advanced stay reachable; catalog policy stays in Collection/Compare chrome, not this chooser.

### A.2 Persistence model (proposed)
- New explicit field, e.g. `car.raw.performance_source` ∈ `{calculated,imported,manual}` **or** omit = unset.
- **Unset ≠ Calculated.** Unset → first-open chooser (A1). Never silently write Calculated on open.
- Saving configuration while a mode is active may persist that explicit selection (operator confirms in acceptance).
- Do **not** reinterpret historical tracker / `manualRank` / observations when setting the field.
- `normalizePerformanceMode` today defaults unknown → `calculated`; that default must apply only to **UI chip state after an explicit choice**, not to “no saved selection.”

### A.3 Acceptance criteria (A)
1. Performance source control is directly under identity, above Owned stars.  
2. Vehicles with saved explicit selection restore it.  
3. Vehicles without selection show chooser; no silent Calculated.  
4. Stars, EIP/regulars, and EVO selections remain editable regardless of mode.  
5. Catalog policy unchanged and separate.  
6. No rewrite of imported/manual/observation channels on mode switch.  
7. PR #58 derive-at-read + PR #59 taxonomy labels still hold after save.

---

## Stream B — Imported configuration vs performance

### B.1 Problem
Imported mode currently surfaces **historical tracker / manualRank** values that often do **not** describe the installed parts mix. Operator confusion is expected: e.g. Shelby `manualRank` **3048** equals A9Garage EVO Lab **max EVO rank**, not gold-max **2548**, and components are unknown.

### B.2 Capability matrix — what can be acquired

| Field | A9Garage JSON export | Tracker card / `displayCapture` | ASEC/A9 **catalog** endpoints | Manual entry | Notes |
|---|---|---|---|---|---|
| Owned stars (`star`) | Yes | Sometimes inferred | No (not personal) | Yes | Ownership roster, not gold-max proof |
| `upgStar` | Yes | No | No | Yes | Profile hint only — **not** full regular/EIP config |
| Regular upgrade counts | **No** | **No** | No | Yes | Must stay manual / Custom Build |
| Individual EIP counts | **No** | **No** | No | Yes | |
| EVO-enabled Boolean | Yes (`evo`) | Indirect | Catalog `evo_supported` ≠ personal | Yes | Do not infer parts from flag |
| EVO components selected | **No** | **No** | Catalog lists possibles only | Yes (structured) | |
| EVO components owned | **No** (Lab “Owned Parts” is local sim UI) | **No** | No | Yes | |
| Personal displayed stats | Partial via tracker card | Yes (rank/speed/accel/handling/nitro when parsed) | **Forbidden as personal import** | Yes | Catalog gold-max ≠ personal |
| Personal rank | `manualRank` and/or tracker | Yes | No | Yes | Often equals **max EVO** headline, not installed |
| Capture timestamp | Export `exported_at`; card `captured_at` | Yes | N/A | N/A | |
| Configuration context | Weak (`star`/`upgStar`/`evo`) | Card text / revision | N/A | Operator notes | Never fabricate installed parts |

**Policy:** ASEC/A9Garage **catalog** endpoints are reference only — never treat as personal imported performance (already disclosed in `readImportedPerformance`).

### B.3 Proposed split

**Import configuration** (new explicit path inside Import & Review)
- Apply roster fields that are actually present: stars, locked, `evo`/`oc` flags, `upgStar` as profile hint only.
- Never invent `parts` / `evoParts` from those flags.
- If `evo === true` and standard parts unknown → surface discrepancy; offer reconcile (do not auto-fill gold-max).

**Import performance** (existing Imported channel, clarified)
- Read-only historical snapshot: tracker + `manualRank`.
- Label as **Historical import**, not “installed performance.”
- Keep Refresh via Import & Review (already linked from Imported panel).
- Reconcile workflow: re-capture / re-import → review candidates → confirm; **do not overwrite** prior imports silently; version/history remains.

**Manual** remains available for any unsupported field without observation attestation.

### B.4 Wireframe — Imported mode (functional)

```
┌ Performance: Imported ─────────────────────────────────────────┐
│ Historical import · captured {timestamp or unknown}            │
│ Rank / stats from tracker or imported rank                     │
│ Disclosure: not your current installed setup                   │
│                                                                │
│ Configuration (separate):                                      │
│   Stars: {n} · EVO flag: {yes/no} · Parts: unknown|partial|…   │
│   EVO components: unknown                                      │
│   [ Refresh / reconcile in Import & Review ]                   │
│   [ Enter parts manually ]  [ Enter EVO components ]           │
└────────────────────────────────────────────────────────────────┘
```

### B.5 Acceptance criteria (B)
1. UI copy separates **Import configuration** vs **Import performance**.  
2. Capability matrix enforced — no fabricated parts/EIPs/EVO components.  
3. Catalog endpoints never feed Imported performance.  
4. Refresh uses existing Import & Review; no silent overwrite of historical imports.  
5. Manual entry available without attestation.  
6. `evo === true` without gold-max parts → discrepancy + explicit reconcile, not auto-fill.

---

## Stream C — EVO tuning

### C.1 EVO state model

| State | Definition | Inference ban |
|---|---|---|
| EVO-capable | Catalog / authorized EVO dataset `evo_supported` (or equivalent release field) | Not from name containing “Evo/EVO” |
| EVO unlocked | Personal `raw.evo === true` (import/manual) | Not from capability alone |
| Components owned | Explicit owned-set when recorded | Not from unlocked flag |
| Components equipped | Explicit per-category selection (incl. stock) | Not from Boolean EVO |
| Configuration unknown | No equipped IDs | Default for tw5126 today |
| Standard gold-max | Max stars **and** complete standard parts at gold-max caps | Not from EVO flag |
| Active EVO-tuned | Gold-max baseline + equipped non-all-stock EVO set + computable tuned stats when catalog present | |

**Prerequisite:** EVO tuning requires compatible **gold-max standard baseline**. Missing standard parts while EVO imported → report discrepancy; offer reconcile; do not silently fill parts.

### C.2 Acquisition coverage matrix

| Data | Published directly (ASEC `{id}_evo.json` / A9 `api_evo.json`) | Requires calculation | GarageLedger retained today |
|---|---|---|---|
| Vehicle identity + eligibility | Yes (`info`, Lab list) | — | `evo_supported` (partial vs Lab 17) |
| Original gold-max performance + rank | Yes (`stock` block = gold-max EVO baseline) | — | `max_stats` / star profile max (standard) |
| Engine / drivetrain / nitro / nitro gain / special parts | Yes (`parts.*`, incl. stock) | — | empty `evo_parts` |
| Signed stat effects | Yes (`effects` deltas; may include negatives) | Combine + archetype | No |
| Weight + archetype thresholds | Yes (`stock.weight`, `archetypes[]`) | Sum weights → band | No |
| Prerequisites / one-per-category | Guide + UI | Enforce in editor | Free-text only |
| Ticket buy/sell costs | Yes (`info.ticket`) | Remaining tickets if owned-set known | No |
| Tuned performance | Partial bars in simulators | Full combine + archetype + curve replace | Unsupported |
| Tuned rank | Simulator output | Part rank Σ + **archetype rank** | Unsupported |
| Provenance | URL / file version | Store release id + source | Not acquired |

**Part counts vary by car** (Shelby: 4/5/7/7/6 including stock = 29 rows; Acura engines 5). Guide’s “24 parts” is approximate excluding some stock accounting — bind to per-car lists, not a constant.

### C.3 Component schema (proposed catalog `evo_parts` / personal equipped)

```
evo_catalog_car:
  source, source_car_key, version
  info: { name, stars, class, bp[], eip, ticket:[buy,sell] }
  stock: { weight, rank, topSpeed, accel, handling, nitro, nitroGain, ... }
  archetypes: [{ id, minWeight, maxWeight, handling, rank }]
  parts: {
    engine[], drivetrain[], nitroSys[], nitroGainSys[], specialPack[]
  }
  # each part: { id, type, name, description, effects: { ... } }

personal_evo:
  equipped: {
    engine: partId | null,          # null = unknown (not stock)
    drivetrain: partId | null,
    nitroSys: partId | null,
    nitroGainSys: partId | null,
    specialPack: partId | null
  }
  owned: partId[] | unknown         # optional; Lab-style
  baseline: 'gold_max' | 'unknown'
  updated_at, source
```

**Compatibility rules**
1. Exactly one equipped id per category when configuration known; stock id means no modification.  
2. Unknown (`null`) ≠ stock — withhold tuned stats.  
3. Effects: numeric leaf deltas may sum; **`speedCoeff` / `accelTable` replace**, not add; `realAirBuff` is multiplicative (ASEC).  
4. After weight sum, apply **exactly one** archetype band’s handling/rank modifiers.  
5. Do **not** assume independent additivity of final rank/handling across parts.  
6. Standard EIP/regulars remain underneath and independent.  
7. Returning to gold-max reference = equip all stock ids (or “view original”) **without deleting** saved non-stock selections (keep last equipped set).

### C.4 Proposed editor

```
┌ EVO Tuning ────────────────────────────────────────────────────┐
│ Baseline: Original gold-max  Rank 2548  …                      │
│ Tuned:    {rank or unknown}  Archetype {Light|Normal|Heavy|…}  │
│ Weight {w} kg · limits {min–max per band}                      │
│                                                                │
│ Engine          [ Stock ▾ | Titanium | Apex | Cast Iron ]      │
│ Drivetrain      [ Stock ▾ | … ]                                │
│ Nitro system    [ Stock ▾ | … ]                                │
│ Nitro gain      [ Stock ▾ | … ]                                │
│ Special pack    [ Empty ▾ | … ]                                │
│                                                                │
│ Δ Top speed  +0.6 mph (green)   Δ Handling  -7.00 (red) …      │
│ Remaining ticket cost: {if owned-set known} / unknown          │
│ [ View original gold-max ]  (keeps selections)                 │
│                                                                │
│ Standard upgrades (EIP / regulars) — preserved below/tab       │
└────────────────────────────────────────────────────────────────┘
```

Collection / Compare: when EVO-tuned configuration is the selected performance basis, label **Original** vs **Tuned**. If tuned rank cannot be computed, show **unknown** — never substitute standard rank. Do not mark `rank_validated`.

### C.5 Calculator validation — Shelby GT350R (upstream simulator parity)

**Inputs (ASEC `21_evo.json`):** stock weight 1661, rank 2548, ground 299.9, accel 75.06, handling 58.97, nitro 52.93; archetypes Light/Normal/Heavy/Overload with handling/rank ±.

| Configuration | Model (Σ effects + archetype) | A9Garage EVO Lab UI | Residual |
|---|---|---|---|
| All stock | 2548 / Normal / 1661 / 75.06 / 58.97 | 2548 / Normal / 1661 / 75.06 / 58.97 | 0 |
| Engine Titanium only | 2598 / Normal / 1586 / TS +0.6 mph | 2598 / Normal / 1586 / 186.9 mph | 0 on rank/weight/TS |
| Engine Cast Iron only | 2748 / Normal / 1781 | 2748 / Normal / 1781 / 188.4 mph | 0 |
| Cast Iron + Heavyweight DT | weight 1886 → **Heavy**; rank 2548+200+150**(−200)** = **2698**; handling 58.97**(−7)** = **51.97**; accel 79.56 | 2698 / Heavy / 1886 / 79.56 / 51.97 | **0** |
| Naïve part-rank sum without archetype (same mix) | 2898 / handling 58.97 | Lab 2698 / 51.97 | **−200 rank, −7 handling** |

**Conclusion:** weight, handling, and rank **are coupled through archetype**. Transmission curves are **replacements**. Nitro/gain/special packs add signed multi-field effects; some include negative tradeoffs. **Do not** treat EVO as independent additive buffs.

ASEC vs A9Garage Shelby: identical `info`, `archetypes`, part **ids**; A9 adds `stock.accelTableMph`; ASEC keeps drivetrain `speedCoeff`/`accelTable` and some `topSpeed.air` effect leaves A9 omits. Rank/weight/primary bar parity observed on Lab for tested mixes.

**Multi-class spot check (Lab stock ranks):** Camaro 1546, Hommage 1826, NSX 3199, P1 3602, Centenario 3709, Chiron 4755 — same cars appear across classes D–S. Extend formal parity harness per class after authorization (still upstream-sim parity ≠ in-game validation).

**In-game validation:** out of scope until operator supplies observations; keep separate from upstream parity.

### C.6 Personal coverage (read-only sealed tw5126 `pr52-pre-refresh-…/workspace-state.json`)

| Metric | Count |
|---|---:|
| Unlocked | 276 |
| `raw.evo === true` | **13** |
| `raw.evo === false` | 263 |
| Non-empty `evoParts` | **0** |
| Parts-complete gold-max | **0** (all 13: max stars, **parts unknown**) |
| Catalog `evo_supported` among the 13 | **11** (missing flags: McLaren P1, Porsche 911 Carrera RS 3.8) |
| ASEC cohort `evo_supported` | **14** |
| A9Garage Lab supported | **17** (+ Valhalie, Lykan, Senna GTR, C11 vs personal set) |

**manualRank vs Lab gold→maxEVO headlines (where both exist):**  
exact max-EVO match: Shelby 3048, Porsche 2939, SF90 4895, Hommage 2526;  
near/other: NSX 3699 (max 3749), Camaro 2046 (max 2246), Zerouno 3845 (max 3895);  
null manualRank: Chiron, ZR1, Enzo, Centenario, Murciélago, P1.

**Recoverable coverage (proposed, no mutation now)**  
- 11/13: catalog-capable for structured EVO editor once `evo_parts` acquired under reuse authorization.  
- 2/13 (P1, Porsche): Lab/ASEC data exist publicly; workspace catalog flags false — eligibility reconcile needed before editor enablement.  
- 0/13: equipped components known — all start as **configuration unknown**.  
- 0/13: standard gold-max parts recorded — EVO calc blocked until baseline reconcile.  
- Historical `manualRank` must not be treated as equipped tuned rank.

No tw5126 mutation; no automatic import/catalog refresh performed.

### C.7 Acceptance criteria (C)
1. State model distinctions enforced in UI and data.  
2. No inference of parts from Boolean / name.  
3. Gold-max baseline required; missing parts → discrepancy + reconcile.  
4. Editor: one component per category incl. stock; green/red signed deltas; weight/constraints; costs when known.  
5. Preserve standard EIP config; return to original without wiping saved EVO selections.  
6. Collection/Compare distinguish original vs tuned; unknown tuned rank stays unknown.  
7. Shelby upstream parity cases above green in a future harness; no invented coefficients; no `rank_validated`.

---

## Implementation plan (post-approval only)

Ship as **three reviewable commits/PRs** (or clearly separated sections in one PR):

### Phase A — Performance-source-first (low data risk)
1. Persist explicit `performance_source`; unset → chooser.  
2. Move section under identity; player copy.  
3. Tests: restore / chooser / no silent calculated / independence of stars·EIP·EVO.

### Phase B — Imported clarity (no new acquisition required)
1. Split copy + panels: configuration vs performance.  
2. Import & Review: configuration apply path that never fabricates parts; discrepancy banners.  
3. Strengthen Imported disclosure when `manualRank` matches catalog/Lab max-EVO headline (label historical / possible max-EVO, not installed).  
4. Tests for non-overwrite + matrix gates.

### Phase C — EVO (acquisition-gated)
1. Design catalog envelope for `evo_parts` (schema above); operator-authorized ingest only.  
2. Personal equipped/owned model; migrate empty free-text carefully (no silent reinterpret).  
3. Pure functions: weight → archetype → tuned stats/rank; fail-closed on unknown/missing baseline.  
4. Editor section/tab; Collection/Compare labels.  
5. Shelby parity fixtures from **recorded upstream outputs** (not committed raw dumps — store expected tuples in tests).  
6. Extend multi-class parity; keep in-game validation separate.

**Non-goals for all phases:** reopen #58/#59 math; auto refresh; RC2; cutover; inventing EVO coefficients; treating catalog as personal performance.

---

## Feasibility summary

| Stream | Feasible now? | Blockers |
|---|---|---|
| A | Yes | UX + small persistence field only |
| B | Yes (clarity + gates) | True “import installed config” **not** available from A9Garage export — manual/Custom Build required |
| C | Yes for editor/calc **after** authorized `evo_parts` ingest | No retained component payloads today; gold-max parts missing on all personal EVO cars; P1/Porsche flag gaps; redistribution/reuse attestation |

---

## Review checklist for operator

- [ ] Approve Stream A wireframes + unset-vs-calculated persistence rule  
- [ ] Approve Stream B matrix and historical-vs-installed copy  
- [ ] Approve Stream C state model, schema, Shelby parity interpretation (archetype non-additivity)  
- [ ] Authorize (or defer) EVO catalog acquisition / `reuse_authorized` for `evo_parts`  
- [ ] Confirm no tw5126 mutation until a later explicit task  

**Stop — awaiting design review before any implementation.**
