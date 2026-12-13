# EVO acquisition parity — Stream C research

**Decisions in** `docs/superpowers/specs/2026-12-12-evo-decision-ready-report.md`. This note is the Shelby-first pass that report extends.

**Status:** research only. No catalog publish, no personal mutation, no editor wiring.  
**Base:** main `1f20df5`.  
**Date:** 2026-12-12.  
**Design context:** `docs/superpowers/specs/2026-12-12-performance-import-evo-design.md`.

Raw provider responses stayed outside the repo (`/tmp/evo-research-src/` during this session). This note records schemas, rules, and residuals. The offline evaluator stores only the tuples its tests assert.

Authorized reads:

| Source | What was read |
|---|---|
| `https://asec.tools/data/evo/21_evo.json` | Shelby stock, archetypes, parts |
| `https://asec.tools/cars/evo?car=21` | Viewer bundle calculation order |
| `https://asec.tools/news/EVO_Tuning_and_EVO_Viewer_Guide` | Gold-max prerequisite, five groups, archetype rules, air-speed and graph accuracy claims |
| `https://a9garage.pages.dev/evo` | Lab page and `evo.js` (primary-bar formula, km/h→mph constant) |
| `https://pub-17b83e02b03a4406bf13accc3041b480.r2.dev/api_evo.json` | 17-car `evo_data`, preset `evo_builds`, `mini_images` |

Other ASEC `{id}_evo.json` files were outside this URL list. Cross-car ASEC field coverage is therefore Shelby-only. A9 coverage below is all 17 Lab cars.

---

## 1. Acquisition coverage

### 1.1 Who publishes which cars

A9 `evo_data` has 17 cars, every one with 29 parts (stock included) and four contiguous archetype bands. Reachable min/max weight, summing the lightest and heaviest part in each group, lands exactly on the outer band endpoints for all 17. Shelby ASEC matches that car: 4/5/7/7/6 parts, bands 1391–2231 kg, stock weight 1661.

The guide’s “24 parts” is the approximate non-stock count. Bind editors to the per-car lists.

| Car | Class | A9 stock rank | Cohort `evo_supported` | A9 `eip` / `ticket` | A9 `stock.accelTableMph` |
|---|---|---:|---|---|---|
| Chevrolet Camaro LT | D | 1546 | true | present | present |
| Ford Shelby GT350R | D | 2548 | true | present | present |
| Porsche 911 Carrera RS 3.8 | D | 2339 | **false** | null | absent |
| BMW 3.0 CSL Hommage | C | 1826 | true | present | present |
| Acura 2017 NSX | C | 3199 | true | present | present |
| Italdesign Zerouno | B | 3245 | true | present | present |
| Lamborghini Murciélago LP 640 Roadster | B | 3792 | true | present | present |
| Ferrari Enzo Ferrari | B | 4009 | true | present | present |
| Chevrolet Corvette ZR1 | A | 3876 | true | present | present |
| McLaren P1 | A | 3602 | **false** | null | absent |
| McLaren Senna GTR | A | 4025 | true | present | present |
| Mercedes-Benz C11 | S | 4506 | **false** | null | absent |
| Lamborghini Centenario | S | 3709 | true | present | present |
| W Motors Lykan Hypersport | S | 4083 | true | present | present |
| Ferrari SF90 Stradale | S | 4395 | true | present | present |
| Aston Martin Valkyrie | S | 4488 | true | present | present |
| Bugatti Chiron | S | 4755 | true | present | present |

Cohort flags are from the read-only check in §6. Stock ranks for Camaro, Hommage, NSX, P1, Centenario, and Chiron match the design’s Lab spot check.

`evo_builds` (A9 only) publishes 22 named presets per car. Shelby `max_rank` is 3048. Porsche `max_rank` is 2939. P1 `max_rank` is 4152. `mini_images` is an A9 UI map (four keys) with no stat payload.

### 1.2 Shelby field retention — ASEC `21_evo.json` vs A9

`info` is identical: name, stars 4, class D, blueprint counts `[20, 12, 18, 28]`, `eip` 4, `ticket` `[350, 35]` (buy, sell).

Archetype rows are identical (Light / Normal / Heavy / Overload, inclusive kg bounds, handling and rank deltas).

Part ids, types, and names match across all 29 rows. One description spelling differs on Heavyweight Reduction Pack (`significant` on ASEC, `sagnificant` on A9).

Stock blocks match after removing A9-only `accelTableMph`. That array equals the ASEC stock-drivetrain `accelTable`.

| Leaf | ASEC Shelby | A9 Shelby | How the simulators use it |
|---|---|---|---|
| `weight`, `rank` | additive deltas | same numbers | summed, then one archetype delta |
| `topSpeed.ground`, `accel.ground`, `nitro.basic` | additive deltas | same numbers | primary bars |
| `handling.main` | no Shelby part carries it | no Shelby part carries it | bar is stock + part sum + archetype |
| `topSpeed.air` | engines and aero/turbo packs | **omitted on Shelby engines**; special-pack air leaves match ASEC | ASEC adds them onto interface air speed. Lab’s air row adds the leaf when the part still carries it |
| `topSpeed.time` | drivetrain deltas | omitted | ASEC data has the delta. The viewer graph then overwrites displayed time from `accelTable` |
| `speedCoeff`, `accelTable` | on every drivetrain, including stock | omitted | graph reads the equipped part’s `accelTable` directly |
| `accelCurve` `{timeToTopSpeed, topSpeedKmh, accelTableMph}` | absent | on non-stock drivetrains | Lab replaces the stock mph table. `timeToTopSpeed` matches ASEC `speedCoeff[2]` rounded to 0.01 s |
| `realAirBuff` | 1.02 Speed Aero, 1.05 Max Speed Aero | omitted | multiplier inside ASEC’s piecewise air-speed display. Lab’s script only labels the key |
| Nested nitro `time` / `accelBoost` / `topSpeedBoost` | signed deltas | signed absolute results (see §1.3) | primary nitro **bar** uses only `nitro.basic` |
| `handling.steer`, `accel.air`, extra `nitroGain.*` | not on this Shelby file | present on other cars’ special packs (tires, aero) | steer and air accel are side stats. They do not enter the handling bar except `handling.main` |
| `stock.accelTableMph` | absent (table lives on the stock part) | present on 14 cars | Lab stock curve when the equipped drivetrain has no `accelCurve.timeToTopSpeed` |

Across all 17 A9 cars the effect-key union adds `handling.main`, `handling.steer`, `accel.air`, `accelCurve`, and nitro-gain leaves (`yBottle`, `bBottle`, `drift`, `kd`, `perfectRun`, `trafficControl`, `trafficDown`) that the Shelby ASEC file does not use. ASEC’s Shelby-only union adds `speedCoeff`, `accelTable`, `realAirBuff`, and `topSpeed.time`.

### 1.3 A9 nested nitro leaves are pre-baked

On Shelby, `nitro.basic` matches. The nested nitro leaves do not. For 25 of 27 differing leaves:

`A9 value = sign(ASEC delta) × (stock + ASEC delta)`

rounded to the published precision. Positive deltas therefore look like absolute results (`13.1 + 2.3 = 15.4`). Negative deltas keep a minus on the absolute result (`5.56 + (−0.43) = 5.13`, stored as `−5.13`).

Two leaves miss that rule:

| Part | Leaf | Stock + ASEC delta | A9 stored magnitude | Residual |
|---|---|---:|---:|---:|
| `nitroSys_heavy1` | `nitro.shock.topSpeedBoost` | 24.3 | 24.2 | 0.1 |
| `nitroSys_heavy3` | `nitro.shock.accelBoost` | 7005 | 7055 | 50 |

Adding an A9 nested leaf onto stock double-counts. The Lab primary-bar function never reads those leaves. Preset `nitro_breakdown` objects copy the A9 encoding, so a negative `time` there is the encoded magnitude, and the duration to display is its absolute value.

Drivetrain time, Shelby:

| Part | ASEC `10.23 + topSpeed.time` | ASEC `speedCoeff[2]` / A9 `timeToTopSpeed` | Residual |
|---|---:|---:|---:|
| Lightweight | 9.93 | 9.93 | 0 |
| Titanium Early Gearbox | 9.64 | 9.64 | 0 |
| Heavyweight DT | 9.36 | 9.34 | **0.02 s** |
| Cast Iron Late Gearbox | 9.19 | 9.19 | 0 |

The guide’s graph tolerance is ±0.03 s. The 0.02 s Heavyweight gap sits inside that claim and outside the rank model.

### 1.4 What GarageLedger retains today

Unchanged by this pass: catalog `evo_supported` boolean, empty `evo_parts`, personal `raw.evo` boolean, empty `evoParts`. No component ids, no archetype table, no ticket costs. `collection-evo.js` still means `raw.evo === true` only.

---

## 2. Component schema and compatibility

Catalog car, acquired under a future `reuse_authorized` ingest (not done here):

```
evo_catalog_car:
  source: 'asec' | 'a9'
  source_car_key          # ASEC numeric id, or A9 display name
  info: { name, stars, class, bp[], eip, ticket:[buy, sell] }
  stock: { weight, rank, topSpeed, accel, handling, nitro, nitroGain }
  archetypes: [{ id, minWeight, maxWeight, handling, rank }]
  parts:
    engine[], drivetrain[], nitroSys[], nitroGainSys[], specialPack[]
  part:
    id, type, name
    effects:
      numeric dotted deltas     # ASEC semantics
      speedCoeff | accelTable | accelCurve    # replacement payload
      realAirBuff               # special pack only; air-display multiplier
```

Store A9 nested nitro only after converting to ASEC deltas (`sign(stored) × abs(stored) − stock`, with the two shock residuals in §1.3 left as source disagreements). Storing the A9 numbers in the same slot as ASEC deltas will corrupt nitro detail. It will not, by itself, change rank, because rank never reads those leaves.

Personal equipped state, when a later editor exists:

```
equipped:
  engine, drivetrain, nitroSys, nitroGainSys, specialPack
  each: part id | null
null means the slot is unknown.
a stock id means that slot is explicitly unmodified.
```

Compatibility rules the evaluator enforces:

1. Every category is present and holds exactly one string id from that category’s list.
2. `null`, a missing key, or a non-string (including a part index) is `missing_selection`. Tuned rank is withheld.
3. An id that is not on that category’s list is `missing_ref`. An engine id placed in another slot does not resolve. Tuned rank is withheld.
4. Numeric leaves add onto an existing numeric base. A missing base is `unsupported_effect` (fail closed).
5. `speedCoeff`, `accelTable`, and `accelCurve` are taken from the equipped drivetrain part as a replacement curve. They are not added elementwise and they do not enter rank.
6. `realAirBuff` is read from the equipped special pack only. Default 1. It feeds corrected air speed and does not add into rank or the ground-speed bar.
7. Weight selects exactly one archetype whose inclusive range contains it. Zero matches → `out_of_range` and no rank. Two matches → `ambiguous_archetype` and no rank.
8. That one archetype then adds its `rank` and `handling` once.
9. Standard EIP / regular upgrades stay outside this function. The stock block is the gold-max baseline the guide describes. The function does not inspect personal star or part counts and does not set `rank_validated`.

The A9 Lab script’s out-of-range branch substitutes `{id:'Normal', handling:0, rank:0}`. The evaluator can reproduce that with `{outOfRange:'lab'}` for comparison. The default withholds the rank. Legal Shelby mixes never need the fallback: every part combination’s weight stays inside 1391–2231.

---

## 3. Interaction model and calculation order

Gold status (all stars, all standard upgrades, all standard parts) is the in-game prerequisite. Simulators still evaluate any mix against the published gold-max stock block.

Order, matching the ASEC viewer combine loop and the Lab functions `_evoComputeBuildStats` / `updateEvoSimUI`:

1. Clone stock.
2. For each of the five equipped parts, add numeric effect leaves onto the stock tree (`weight`, `rank`, `topSpeed.ground`, `topSpeed.air`, `topSpeed.time`, `accel.ground`, `accel.air`, `handling.main`, `handling.steer`, `nitro.basic`, nested nitro and nitro-gain paths).
3. Keep the equipped drivetrain curve as that part’s `accelTable` / `speedCoeff` / `accelCurve`. The ASEC graph reads `effects.accelTable` from the part. The ASEC `+=` loop also pokes array leaves on the stat object; that write is not what the bars or the graph read. The evaluator does not perform it.
4. `weight` is the summed mass.
5. Select the unique archetype with `minWeight ≤ weight ≤ maxWeight`. Bounds are sharp: Shelby 1781 is Normal, 1782 is Heavy, 1541 is Light, 1542 is Normal.
6. `rank = stock.rank + Σ part.rank + archetype.rank`.
7. `handling.main = stock.handling.main + Σ part handling.main + archetype.handling`.
8. Corrected air speed overwrites `topSpeed.realAir` (ASEC `ke`):

```
Y = topSpeed.ground + max(nitro, explosive, perfect, shock topSpeedBoost)
units = piecewiseKmHToUnits(Y)          # last matching threshold wins
units = (units + 1) * 1.19 * realAirBuff
realAir = piecewiseUnitsToKmH(units)
```

Thresholds, in overwrite order: km/h→units at 600, 550, 420, 235, 100; units→km/h at 400, 350, 300, 200, 100. `topSpeed.air` stays the additive interface value and is a different number from `realAir`.

Archetype handling and rank are applied once, after the weight is known. They are not distributed across parts. A part’s own `handling.main` (tires) adds as well, and then the archetype adds again. Steering (`handling.steer`) adds on its own path and is not the handling bar.

Displayed top-speed time in the ASEC viewer is the accel-table integral written back by the graph, not the `topSpeed.time` delta. Lab scales `accelCurve.timeToTopSpeed` by the cumulative mph table when final top speed moves (`evoTimeToTopSpeed`). This research evaluator reports the additive `topSpeed.time` and the replacement curve. It does not reimplement the canvas integrator.

Lab converts displayed speed with `EVO_KMH_TO_MPH = 0.621371`. JSON ground speed stays in km/h. Shelby Titanium `+0.9` km/h is `300.8` km/h, which is `186.9` mph. `0.9 × 0.621371 = 0.559` mph, the “+0.6 mph” figure in the design note.

---

## 4. Simulator parity and residuals

Formula check against all **22** Shelby presets in `evo_builds`: rank, handling, acceleration, ground top speed, nitro bar, weight, and archetype. **Maximum absolute residual 0** on every field. `final_rank = stock.rank + rank_delta`, and `rank_delta` includes the archetype term.

The same formula on ASEC Shelby numbers:

| Mix | Weight | Archetype | Rank | Handling | Accel | Ground km/h | Residual vs design / presets |
|---|---:|---|---:|---:|---:|---:|---|
| All stock | 1661 | Normal | 2548 | 58.97 | 75.06 | 299.9 | 0 |
| Titanium engine | 1586 | Normal | 2598 | 58.97 | 75.06 | 300.8 | 0 (design Lab 2598 / 1586 / 186.9 mph) |
| Cast Iron engine | 1781 | Normal | 2748 | 58.97 | 75.06 | 303.2 | 0 (1781 is the last Normal kilogram) |
| Heavyweight DT only | 1766 | Normal | 2698 | 58.97 | 79.56 | 299.9 | 0 (preset `max_acceleration`) |
| **Cast Iron + Heavyweight DT** | **1886** | **Heavy** | **2698** | **51.97** | **79.56** | 303.2 | **0** |
| Part-rank sum of that mix, archetype omitted | 1886 | (band would be Heavy) | **2898** | **58.97** | 79.56 | 303.2 | **rejected** — rank residual +200, handling residual +7 |
| Cast Iron + Mid Turbo | 1826 | Heavy | 2648 | 51.97 | 75.06 | 304.9 | crosses 1781→1782. Rank is 100 below Cast Iron alone (2748) while the naïve sum is 100 above it |
| Titanium + Lightweight DT | 1541 | Light | 2848 | 65.97 | 76.56 | 300.8 | Light edge. Naïve rank 2648, naïve handling 58.97 |
| P1 preset `max_handling` | 1350 | Light | 4052 | 55.53 | 85.14 | 364.6 | 0 vs the published preset. Handling is `47.53 + 4` tire `+ 4` Light. Naïve handling 51.53, naïve rank 3902. Steer `40 − 15 = 25` |

Cast Iron + Heavyweight DT is `2548 + 200 + 150 + (−200) = 2698` and `58.97 + (−7) = 51.97`. The identical rank 2698 on Heavyweight DT alone is Normal `2548 + 150`. Same headline rank, different archetype and handling.

Corrected air speed versus the stored Shelby `realAir` of 400:

| Mix | Formula output | Residual vs stored 400 | `400 × buff` |
|---|---:|---:|---:|
| Stock, buff 1 | 400.32 | **+0.32 km/h** | 400 |
| Speed Aero, buff 1.02 | 411.03 | — | 408 |
| Nextspeed Normal Nitro (boost 15.4 on the max) | 403.06 | — | — |

The +0.32 km/h stock gap is inside the guide’s ±3 km/h air-speed claim. Multiplying the stored 400 by 1.02 produces 408, which is a different number from the viewer formula (411.03). Rank residuals above do not use this display value.

No in-game observation was added. Upstream preset parity is not `rank_validated`.

---

## 5. Offline evaluator

Path: `tools/evo-research/evaluate.js`  
Tests: `tools/evo-research/evaluate.test.js`  
Command: `node --test tools/evo-research/evaluate.test.js`  
Result this session: **10 passed, 0 failed.**

Covered: stock; Titanium, Cast Iron, and one nitro part; Cast Iron + Heavyweight DT versus the naïve 2898 / 58.97 sum; the 1781→Heavy rank drop; the 1541 Light edge; curve replacement versus elementwise addition of `speedCoeff`; piecewise air speed; missing id, null slot, omitted category, numeric index; out-of-range versus the opt-in Lab fallback; P1 tire + Light archetype.

Nothing in `src/` imports this module. ConfigurationEditor, Collection, and Compare are unchanged.

---

## 6. P1 and Porsche eligibility

`private/asec-cohort-normalized.json` is **absent from this worktree** (`private/*` is gitignored and not checked out). The same filename is present on the main checkout at `/Users/tom/garageledger-rc/private/asec-cohort-normalized.json`. It was read only. It was not copied into the worktree. The file’s own header has `redistribution_authorized: false`, so this note keeps eligibility booleans and ids, not car payloads.

| | |
|---|---|
| Cohort version | `live-netlify-carSingle-2026-12-09` |
| Acquired | 2026-12-09T09:11:18.908Z |
| Cars | 277 |
| `evo_supported: true` | **14** |
| `evo_supported: false` | 263 |

`evo_supported` in `src/asec-json.js` is `!!row.evo` from carSingle. It is not derived from `{id}_evo.json` or from the Lab list.

The 14 true flags are Zerouno, Murciélago, Enzo, ZR1, Senna GTR, Shelby (`asec_id` 21), Centenario, Lykan (`238`), SF90, Valkyrie, Chiron, Camaro, Hommage, and NSX.

Lab’s 17 include three cars whose cohort flag is false:

| Car | `car_id` | `asec_id` | Cohort flag | A9 stock rank | A9 `max_rank` preset | Personal fixture `raw.evo` |
|---|---|---:|---|---:|---:|---|
| McLaren P1 | `mclaren-p1` | 179 | false | 3602 | 4152 | `true`, no `manualRank` |
| Porsche 911 Carrera RS 3.8 | `porsche-911-carrera-rs-3-8` | 14 | false | 2339 | **2939** | `true`, `manualRank` **2939** |
| Mercedes-Benz C11 | `mercedes-benz-c11` | 328 | false | 4506 | 4956 | not in the 13-car personal EVO fixture |

P1 and Porsche are the two gaps the design called out among the 13 personal `raw.evo === true` cars. Public `api_evo.json` already contains full 29-part catalogs and archetypes for both, and Porsche’s published max-rank preset equals the recorded `manualRank` 2939. That equality is a headline match. It does not identify installed components.

C11 is a third cohort-versus-Lab miss found in the same read. It is also one of the three A9 records that omit `eip`, `ticket`, and `stock.accelTableMph` (with P1 and Porsche). Valkyrie, Lykan, and Senna GTR are already `evo_supported: true` in the cohort; they are Lab cars outside the personal set of 13, which is the design’s other cut (Lab 17 = personal 13 + those three + C11).

No flag was changed. Enabling an editor for P1 or Porsche still needs an operator reconcile of carSingle `evo` against the public EVO dataset, plus `reuse_authorized` before any `evo_parts` ingest.

---

## 7. Left untouched

- tw5126 working copy and sealed snapshots: not opened for mutation, not rewritten.
- No catalog refresh, no carSingle refetch, no `rank_validated`.
- No ConfigurationEditor, Collection, or Compare changes.
- No raw ASEC or A9 JSON committed.
