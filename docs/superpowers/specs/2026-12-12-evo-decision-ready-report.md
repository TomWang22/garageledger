# EVO decision-ready report — Stream C

**Status:** research only. No catalog ingest, no `tw5126` mutation, no editor wiring, no `rank_validated`.  
**Branch:** `research/pr60-evo-engine` (draft PR #62).  
**Date:** 2026-12-12.  
**Extends:** `docs/superpowers/specs/2026-12-12-evo-acquisition-parity-report.md` (Shelby-first pass).  
**Evaluator:** `tools/evo-research/evaluate.js`.

Raw provider JSON stayed in `/tmp/evo-research-src/` and is not in this repo. The committed `recorded-upstream-cases.json` file holds only the stock blocks, archetype rows, and equipped-part leaves needed to re-check the captures below.

## Decision

Use the offline evaluator as the primary-bar model for a later editor. Give it one catalog at a time. The result is meaningful only for that catalog’s gold-max stock block.

Adopt these rules:

1. The published `stock` block is the gold-max baseline. The function does not read stars, EIP counts, or personal `raw.evo`.
2. Each build has exactly one id in `engine`, `drivetrain`, `nitroSys`, `nitroGainSys`, and `specialPack`. A missing id, a null slot, or an id from another category withholds rank.
3. Numeric effect leaves add onto a numeric base. Drivetrain `speedCoeff`, `accelTable`, and `accelCurve` replace the curve. They do not enter rank.
4. Weight selects the single archetype band with `minWeight ≤ weight ≤ maxWeight`. That band’s `rank` and `handling` are added once.
5. A side leaf whose stock base is missing or not a number is skipped and listed. It does not withhold rank. A missing numeric base on `weight`, `rank`, `topSpeed.ground`, `accel.ground`, `handling.main`, or `nitro.basic` still fails closed.
6. Corrected air speed is a display value. It does not feed rank or the ground-speed bar.

Do not blend ASEC and A9 numbers into one car record. Do not treat a personal `manualRank` as an equipped part list. Do not mark McLaren P1, Porsche 911 Carrera RS 3.8, or Mercedes-Benz C11 eligible from `carSingle` on the strength of the A9 Lab list. Those three have full A9 catalogs and no ASEC `{id}_evo.json`.

## What was actually compared

Three different kinds of evidence are in this note. They are not interchangeable.

| Layer | What ran | What it can support |
|---|---|---|
| Synthetic unit tests | `evaluate.test.js` on hand-built Shelby and P1 fragments | The evaluator’s own branches: edges, naïve rejection, missing ids, air formula, Lab fallback |
| Upstream function captures | A9 `_evoComputeBuildStats` from `https://a9garage.pages.dev/evo.js`, and the ASEC viewer combine statements from `https://asec.tools/assets/index-CC3GMf2c.js`, both run in Node against the public catalogs | Primary-bar parity for every published preset and the representative mixes below |
| Live UI | A9 Lab and the ASEC viewer, loaded in a browser with the tunes named below | What those pages paint. On C11 the paint function throws before weight and archetype, so the on-screen weight is not the compute result |

No in-game session was recorded. Upstream preset parity is not `rank_validated`.

Authorized reads:

| Source | What was read |
|---|---|
| `https://asec.tools/data/evo/{id}_evo.json` | Ids 1–450 probed. JSON returned for 14 ids only |
| `https://asec.tools/cars/evo?car=21` | Viewer car list inside `index-CC3GMf2c.js`, plus the live stock Shelby page |
| `https://asec.tools/data/news/EVO_Tuning_and_EVO_Viewer_Guide.md` | Gold prerequisite, groups, archetype prose, ticket prose, air and graph tolerances |
| `https://a9garage.pages.dev/evo.js` | `_evoComputeBuildStats`, `updateEvoSimUI`, `evoTimeToTopSpeed` |
| `https://pub-17b83e02b03a4406bf13accc3041b480.r2.dev/api_evo.json` | 17-car `evo_data` and 22 presets per car |
| Live Lab | Shelby `tune=3,3,0,0,0`, Porsche `tune=1,1,1,1,3`, NSX `tune=1,3,5,4,2`, C11 `tune=1,2,5,4,4` |

The cohort file at the main checkout was read for eligibility flags and `asec_id`s only. It was not copied. Header: `version` `live-netlify-carSingle-2026-12-09`, `reuse_authorized: true`, `redistribution_authorized: false`. `acquisition.redistribution` still says redistribution is not established and needs operator attestation. This pass did not ingest.

---

## 1. Acquisition coverage

### ASEC EVO files

The viewer hardcodes these 14 cars and loads `/data/evo/${id}_evo.json`. Probing ids 1–450 returned JSON for these ids and HTML for every other id, including 14, 179, and 328.

| `asec_id` | Viewer brand + model | Class | Cohort `evo_supported` |
|---:|---|---|---|
| 3 | Chevrolet Camaro LT | D | true |
| 21 | Ford Shelby GT350R | D | true |
| 45 | BMW 3.0 CSL Hommage | C | true |
| 63 | Acura NSX 2017 | C | true |
| 116 | Italdesign Zerouno | B | true |
| 130 | Lamborghini Murcielago LP 640 Roadster | B | true |
| 140 | Ferrari Enzo Ferrari | B | true |
| 185 | Chevrolet Corvette ZR1 | A | true |
| 190 | McLaren Senna GTR | A | true |
| 234 | Lamborghini Centenario | S | true |
| 238 | W Motors Lykan Hypersport | S | true |
| 249 | Ferrari SF90 Stradale | S | true |
| 256 | Aston Martin Valkyrie | S | true |
| 272 | Bugatti Chiron | S | true |

Cohort `evo_supported` is `!!row.evo` from carSingle (`src/asec-json.js`). The 14 true flags are exactly this list. The other 263 cohort cars are false. No other `{id}_evo.json` was discoverable in the probed range.

### A9 Lab

`evo_data` has 17 cars. Each has `info`, `stock`, four archetype bands, and the same five part categories. Each has 29 part rows: 5 stock + 24 non-stock. The guide’s “24 parts” matches that non-stock count on every Lab car. Per-category sizes are not uniform (C11 nitro has 8 rows; Centenario drivetrain has 6; several special packs have 5). Bind editors to the per-car lists.

The three Lab cars absent from ASEC:

| Car | Cohort `asec_id` | `{id}_evo.json` | Cohort flag | A9 stock rank | A9 `eip` / `ticket` |
|---|---:|---|---|---:|---|
| Porsche 911 Carrera RS 3.8 | 14 | HTML, not JSON | false | 2339 | null / null |
| McLaren P1 | 179 | HTML, not JSON | false | 3602 | null / null |
| Mercedes-Benz C11 | 328 | HTML, not JSON | false | 4506 | null / null |

`evo_builds` publishes 22 named presets per Lab car (374 presets). `mini_images` has no stat payload.

---

## 2. Vehicle and component identity

Map a car by source, then by id. Display strings are not a stable key.

| Join | Rule |
|---|---|
| Cohort car | `car_id` + `asec_id`. P1 is `mclaren-p1` / 179. Porsche is `porsche-911-carrera-rs-3-8` / 14. C11 is `mercedes-benz-c11` / 328 |
| ASEC EVO file | `{asec_id}_evo.json`. `info.name` for NSX is `Acura NSX 2017` |
| ASEC viewer label | `brand + " " + model`, so the dropdown string is `Acura NSX 2017` |
| A9 key | `Acura 2017 NSX`. The Lab heading reads “2017 NSX” |

Part identity is `(source, category, id)`. These index-aligned rows share a display name and differ in the id string. Selecting by index keeps the primary bars; selecting by the other source’s id is a missing ref.

| Car | Category index | ASEC id | A9 id | Shared name |
|---|---|---|---|---|
| BMW 3.0 CSL Hommage | engine 3 | `engine_overlaod` | `engine_overload` | L8 3.0 Biturbo Cast Iron |
| Acura 2017 NSX | nitroSys 6 | `nitroSys_overload6` | `nitroSys_overload2` | Heavycore - Perfect Nitro |
| Ferrari Enzo Ferrari | drivetrain 4 | `drivetrain_overload4` | `drivetrain_overload2` | Cast Iron Early Gearbox |
| Ferrari Enzo Ferrari | nitroGainSys 7 | `nitroGainSys_overload7` | `nitroGainSys_overload2` | Heavyweight Gain Kit |
| Bugatti Chiron | nitroSys 6 | `nitroSys_overload6` | `nitroSys_overload2` | Heavycore - Shockwave |

Murciélago `nitroSys_light3` keeps that id and changes the name from ASEC “Featherlite - Universal” to A9 “Nextspeed - Universal”. Primary numeric leaves on that row match.

Archetype ids in both JSON catalogs are `light`, `normal`, `heavy`, `overload`. A9’s UI capitalizes them (`Normal`). The ASEC viewer’s label map shows `normal` as **Neutral**. Published presets use `Normal`. Store the lowercase id. Do not store the label as the id.

Every part object’s keys are `id`, `type`, `name`, `description`, `effects`. No `requires`, `excludes`, or per-part price field exists. Stock rows have `type: "stock"` and empty `effects` on all 17 cars.

---

## 3. Supported component categories

Every ASEC file and every A9 car uses exactly these categories, in this order:

| Data key | Guide / viewer name | What the primary bars read |
|---|---|---|
| `engine` | Engine | `weight`, `rank`, `topSpeed.ground`. Air speed is a side leaf |
| `drivetrain` | Transmission | `weight`, `rank`, `accel.ground`, plus a replacement curve |
| `nitroSys` | Nitro | `weight`, `rank`, `nitro.basic`. Nested nitro leaves are side stats |
| `nitroGainSys` | Nitro gain | `weight`, `rank`, `nitro.basic`, and `nitroGain.*` side leaves |
| `specialPack` | Special pack | `weight`, `rank`, and whatever other leaves that part carries (handling, air, steer, `realAirBuff`) |

The guide’s special-pack subtypes (lightweight, turbo, air, tires) are descriptions of effect shapes. They are not fields. One part from each category is active. The stock id means that category is unmodified.

Effect keys observed across the 17 A9 catalogs: `weight`, `rank`, `topSpeed.ground`, `topSpeed.air`, `accel.ground`, `accel.air`, `handling.main`, `handling.steer`, `nitro.basic`, the twelve nested nitro leaves (`nitro.{nitro,explosive,perfect,shock}.{accelBoost,topSpeedBoost,time}`), twelve `nitroGain.*` leaves, and `accelCurve`. ASEC adds `topSpeed.time`, `speedCoeff`, `accelTable`, and `realAirBuff`, and omits `accelCurve`. A9 omits `speedCoeff`, `accelTable`, `realAirBuff`, and, on many rows, `topSpeed.air` and `topSpeed.time`.

---

## 4. Gold-max baseline

The guide defines Gold as all stars obtained, all standard upgrades applied, and all standard parts installed. EVO is the layer after that. The simulators still evaluate every mix against the published `stock` block. That block is the gold-max baseline. Stock parts contribute no deltas.

The evaluator does not inspect personal star counts, EIP, or blueprint progress, and it does not set `rank_validated`. Running it on a car that is not gold describes the gold-max EVO outcome, not the player’s current rank.

Personal `fixtures/tw5126-evo-recorded.json` stores `raw.evo: true` and, for some cars, a `manualRank`. Those fields do not identify components. Several published presets share one `final_rank`:

| Car | Recorded `manualRank` | Presets with that rank | A9 `max_rank` |
|---|---:|---|---:|
| Ford Shelby GT350R | 3048 | 5, including Light, Heavy, and Overload | 3048 |
| Porsche 911 Carrera RS 3.8 | 2939 | 7, one in each archetype plus three Light builds | 2939 |
| Ferrari SF90 Stradale | 4895 | 7, all four archetypes | 4895 |
| BMW 3.0 CSL Hommage | 2526 | 4, Light, Normal, and Overload | 2526 |
| Acura 2017 NSX | 3699 | 2 Light builds (`all_rounder`, `arch_light`) | 3749 |
| Chevrolet Camaro LT | 2046 | 1 (`lightest`, Light, 1100 kg) | 2246 |
| Italdesign Zerouno | 3845 | 2 (`arch_heavy`, `arch_overload`) | 3895 |
| McLaren P1 | absent | — | 4152 |

Porsche 2939 equals the max-rank preset and also equals Heavy and Overload presets with different parts, handling, and weight. The number is a headline match. It is not an installed build.

---

## 5. Calculation order and archetype selection

Both simulators do this, and the evaluator follows it:

1. Start from `stock`.
2. For each of the five equipped parts, add numeric leaves. A9’s rank function only reads `topSpeed.ground`, `accel.ground`, `handling.main`, `nitro.basic`, `weight`, and `rank`, and it skips `type === "stock"`. The ASEC combine adds every leaf whose parent object exists, including stock rows (their effects are empty).
3. Keep the equipped drivetrain curve as a replacement (`accelTable` / `speedCoeff` on ASEC, `accelCurve` on A9). The ASEC `+=` loop also writes array leaves onto the stat object. That write is not what the rank or the bars read.
4. Weight is the summed mass.
5. Select the unique band with inclusive bounds.
6. Add that band’s `rank` and `handling` once.
7. ASEC then overwrites `topSpeed.realAir` with the piecewise air display. A9’s rank function does not.

A9’s out-of-range branch was executed on a Shelby catalog whose stock weight was set to 1390 (one kilogram under the published light floor) and whose part effects were cleared. No new part coefficients were introduced. `_evoComputeBuildStats` returned archetype `Normal`, handling `58.97`, rank `2548`. The exact ASEC statements, on the same kind of probe, throw `TypeError: Cannot read properties of undefined (reading 'rank')`. The evaluator’s default returns `out_of_range` and a null rank. `{outOfRange:'lab'}` reproduces the A9 fallback.

No legal combination needs that branch. Across all 17 cars, 100,665 part combinations were enumerated. Zero weights fell outside the four bands. Zero bands overlap. Zero gaps sit between a band’s max and the next band’s min. Every car’s lightest combination equals `light.minWeight`, and the heaviest equals `overload.maxWeight`.

The internal edge kilogram is often unoccupied because part weights jump by more than 1 kg. Shelby’s Normal max 1781 is reachable. Shelby’s Heavy min 1782 is not an exact combination, and heavier legal weights are still Heavy. Selection is containment in the inclusive range, not “land on the boundary.”

Displayed time is not `stock.topSpeed.time + topSpeed.time`. A9 `evoTimeToTopSpeed` matched the published `time_to_top_speed` on all 374 presets (residual 0). That function scales `accelCurve.timeToTopSpeed` when final top speed moves. `round(speedCoeff[2], 2)` matches A9’s `timeToTopSpeed` within 0.01 s. The additive `topSpeed.time` leaf matches that curve on Shelby (Heavyweight DT differs by 0.02 s) and diverges by seconds on Zerouno, Enzo, Centenario, Lykan, Valkyrie, and Chiron. Rank ignores both numbers. The guide’s graph tolerance is ±0.03 s and ±3 km/h for air speed.

A9’s hub sort for “best handling” sums the largest `handling.main` in each category and, by its own label, leaves archetype bonuses out. That sort is not the build rank.

---

## 6. Weight thresholds, boundaries, and restrictions

Bands are inclusive. `handling` and `rank` on the band are the archetype deltas, applied once. Camaro’s guide table says Light “up to 1370”, Neutral “1371–1760”, Heavy “1761–2250”, Overload “2251 and above”. The JSON matches the three interior edges and closes Overload at 2360, which is also the heaviest reachable Camaro weight. Light’s floor is 1100, not an open bottom. The guide’s “Neutral” is the data id `normal`.

| Class | Car | Light | Normal | Heavy | Overload |
|---|---|---|---|---|---|
| D | Shelby GT350R | 1391–1541, +7 / +200 | 1542–1781, 0 / 0 | 1782–2051, −7 / −200 | 2052–2231, −12 / −350 |
| D | Camaro LT | 1100–1370, +10 / +300 | 1371–1760, 0 / 0 | 1761–2250, −10 / −300 | 2251–2360, −17.5 / −450 |
| D | Porsche 911 Carrera RS 3.8 | 990–1180, +12 / +200 | 1181–1420, 0 / 0 | 1421–1630, −12 / −200 | 1631–1780, −21 / −350 |
| C | CSL Hommage | 1000–1150, +7.75 / +300 | 1151–1410, 0 / 0 | 1411–1730, −7.75 / −300 | 1731–1810, −11.75 / −450 |
| C | 2017 NSX | 1425–1605, +8.5 / +200 | 1606–1830, 0 / 0 | 1831–2115, −6.5 / −150 | 2116–2310, −13 / −300 |
| B | Zerouno | 1150–1450, +9 / +250 | 1451–1780, 0 / 0 | 1781–2140, −9 / −250 | 2141–2305, −14.5 / −450 |
| B | Murciélago | 1320–1440, +12 / +200 | 1441–1815, 0 / 0 | 1816–2220, −12 / −200 | 2221–2445, −21 / −350 |
| B | Enzo | 985–1090, +5 / +200 | 1091–1390, 0 / 0 | 1391–1675, −5 / −200 | 1676–1960, −9.5 / −400 |
| A | Corvette ZR1 | 1204–1414, +11.75 / +300 | 1415–1774, 0 / 0 | 1775–2149, −11.75 / −300 | 2150–2329, −17.75 / −450 |
| A | Senna GTR | 988–1098, +6 / +200 | 1099–1258, 0 / 0 | 1259–1398, −4.5 / −150 | 1399–1498, −9 / −300 |
| A | P1 | 1050–1365, +4 / +150 | 1366–1575, 0 / 0 | 1576–1845, −4 / −150 | 1846–1935, −6.5 / −250 |
| S | C11 | 725–795, +7.5 / +200 | 796–995, 0 / 0 | 996–1185, −7.5 / −200 | 1186–1375, −15 / −400 |
| S | Centenario | 1145–1400, +9.75 / +300 | 1401–1745, 0 / 0 | 1746–2120, −9.75 / −300 | 2121–2270, −14.75 / −450 |
| S | Lykan | 1120–1370, +2.97 / +200 | 1371–1610, 0 / 0 | 1611–1820, −2.97 / −200 | 1821–1970, −5.2 / −350 |
| S | SF90 | 1285–1495, +7 / +100 | 1496–1675, 0 / 0 | 1676–1960, −14 / −200 | 1961–2140, −24.5 / −350 |
| S | Valkyrie (A9) | 990–1140, +13 / +175 | 1141–1365, 0 / 0 | 1366–1575, −13 / −175 | 1576–1830, −28 / **−375** |
| S | Chiron | 1600–1800, +4 / +200 | 1801–2300, 0 / 0 | 2301–2800, −4 / −200 | 2801–3200, −8.75 / −350 |

Valkyrie’s ASEC file uses the same kilogram bounds and the same handling column. Its Overload `rank` is **−250**, not −375. See §9.

Restrictions the data enforces: one row per category; ids do not resolve across categories; there is no cross-part exclusion list. The evaluator keeps rank withheld when the selection is incomplete, because a future personal record can omit a slot. The Lab and the viewer always have five selections on screen. If a part object is missing, A9’s compute skips it and still returns a rank (a Shelby call with the engine omitted returned stock rank 2548). That is simulator behavior for a broken selection, not the rule for an unknown personal slot.

---

## 7. Signed performance effects and rank interactions

Part `rank` can be positive while the archetype `rank` is negative. Final rank is `stock.rank + Σ part.rank + archetype.rank`. Handling is the same shape. A part that adds rank can lower the final rank when it pushes the car into a heavier band.

Operator case, confirmed again on A9’s function, on ASEC’s combine, and on the live Lab page. Shelby stock is 2548 / 58.97 / 1661 kg / Normal. Equipped parts: Cast Iron engine (`engine_overload`, +120 kg, +200 rank, +3.3 km/h) and Heavyweight DT (`drivetrain_overload1`, +105 kg, +150 rank, +4.5 accel). Other three slots stock.

| | Weight | Archetype | Rank | Handling | Accel | Ground km/h | Nitro |
|---|---:|---|---:|---:|---:|---:|---:|
| Upstream A9 and ASEC | 1886 | heavy | 2698 | 51.97 | 79.56 | 303.2 | 52.93 |
| Evaluator | 1886 | heavy | 2698 | 51.97 | 79.56 | 303.2 | 52.93 |
| Naïve sum (archetype omitted) | 1886 | — | 2898 | 58.97 | 79.56 | 303.2 | 52.93 |
| Residual, evaluator vs upstream | 0 | 0 | 0 | 0 | 0 | 0 | 0 |

`2548 + 200 + 150 + (−200) = 2698`. `58.97 + (−7) = 51.97`. Heavyweight DT alone stays Normal at 1766 kg and is also rank 2698, with handling still 58.97. Same headline rank, different archetype.

Other executed transitions, evaluator residual 0 against `_evoComputeBuildStats`:

| Car | Change | Upstream result | Naïve rank / handling |
|---|---|---|---|
| Camaro | `lightest` preset, 1100 kg | Light 2046 / 58.39 | 1746 / 48.39 |
| Camaro | swap that drivetrain for Heavyweight DT (+225 part rank) | Normal 1971 / 48.39 at 1415 kg | 1971 / 48.39 |
| NSX | Cast Iron engine alone | Heavy 3249 / 56.52 at 1845 kg | 3399 / 63.02 |
| NSX | published `max_rank` | Heavy 3749 / 56.52 at 2115 kg | (band penalty included in 3749) |
| Enzo | Street Drag Tires, `handling.main` −2.5 | Normal 4159 / 62.45 | 4159 / 62.45 |
| ZR1 | `max_handling` (Heavyweight Reduction Pack only) | Light 4176 / 71.84 at 1414 kg | 3876 / 60.09 |
| P1 | `max_handling` | Light 4052 / 55.53 at 1350 kg | 3902 / 51.53 |
| Porsche | `max_rank` | Light 2939 / 83.24 at 1140 kg | 2739 / 71.24 |
| Porsche | `arch_heavy` | Heavy 2939 / 59.24 at 1620 kg | 3139 / 71.24 |
| C11 | `arch_heavy` | Heavy 4956 / 52.48 at 1165 kg | 5156 / 59.98 |
| Valkyrie A9 | `arch_overload` | Overload 4938 / 53.71 at 1830 kg | 5313 / 81.71 |
| Chiron | stock | Normal 4755 / 45.62 at 2000 kg | 4755 / 45.62 |

Camaro’s swap adds 225 part rank and the final rank falls by 75, because the Light bonus of +300 is removed (`2046 + 225 − 300 = 1971`). NSX Cast Iron adds 200 part rank and the Heavy band removes 150 (`3199 + 200 − 150 = 3249`). Porsche’s two builds share rank 2939 with different handling because the archetype handling delta absorbs the part handling.

Negative leaves are real published numbers, not a sign-encoding artifact: Enzo Street Drag Tires `handling.main: -2.5`, and the Heavy / Overload archetype deltas in the table above. Nested nitro signs are a separate encoding problem (§9) and do not enter these bars.

The acceleration bar in both simulators is `accel.ground` only. The guide says an air-acceleration part adds to the in-game acceleration bar. Neither `_evoComputeBuildStats` nor the ASEC viewer’s “Acceleration:” line adds `accel.air`. The viewer prints air acceleration on its own line. No coefficient for folding air accel into the ground bar was published. The evaluator does not invent one.

---

## 8. Acquisition costs and currencies

The guide says the first four EVO tickets are free and the rest are bought with tokens or earned from events and passes. Installing and swapping parts is free. The JSON does not encode the free count, and it has no currency code. The ASEC viewer label, confirmed on the live Shelby page, is `Ticket Cost: {ticket[0]} Buy / {ticket[1]} Sell` and `Epic Import Parts: {eip}`.

| Cars | `eip` | `ticket` as published |
|---|---|---|
| Camaro LT | 0 | `[350, 35]` |
| Shelby, CSL Hommage, 2017 NSX | 4 | `[350, 35]` |
| Zerouno, Murciélago, Enzo | 8 | `[1000, "??"]` |
| ZR1, Senna GTR | 12 | `[1000, "??"]` |
| Centenario, SF90, Chiron | 12 or 16 | `[1500, "??"]` (Centenario and Lykan are 12; SF90, Valkyrie, Chiron are 16) |
| Lykan and Valkyrie on A9 | 12 and 16 | bare number `1500` |
| Lykan and Valkyrie on ASEC | same eip | `[1500, "??"]` |
| P1, Porsche, C11 | null | null |

`"??"` is the published sell price, meaning unpublished, not a second currency. A bare `1500` does not have a sell slot. The viewer’s `ticket[0]` / `ticket[1]` read assumes a pair; the ASEC files for Lykan and Valkyrie are pairs, so the live viewer is consistent with those files.

---

## 9. Source disagreements and unsupported configurations

### Primary bars, one catalog at a time

All **374** A9 presets: `_evoComputeBuildStats` versus the published preset, and the evaluator versus that function, maximum absolute residual **0** on rank, handling, acceleration, ground top speed, nitro bar, weight, and archetype. The same evaluator versus the ASEC combine, on the 14 ASEC catalogs, residual **0** on those bars whenever the catalog under test is the ASEC file.

Before this pass the evaluator withheld the whole build when any numeric leaf lacked a numeric base. C11 `specialPack` “full slick tire” has `handling.steer: -15`, and C11 `stock.handling.steer` is the string `"40.0%"`. That withheld `arch_heavy` and `arch_overload` even though A9’s rank function never reads steer and matches the published ranks. The evaluator now skips that leaf, records `{key: "handling.steer", reason: "no numeric base"}`, and still returns rank 4956. It does not parse `"40.0%"` into 40. `stock.accel.air` on C11 is the string `"2.34"`. No C11 part writes `accel.air`, so that string is left in place and the air-accel output is null.

### Where the two catalogs disagree

Index-aligned presets, evaluator on each file versus the other file. Eleven of the fourteen overlapping cars: residual 0 on every primary bar for all 22 presets (Camaro, Shelby, Hommage, NSX, Zerouno, Enzo, ZR1, Senna GTR, Centenario, Lykan). The other three, plus one SF90 handling leaf:

| Car | What differs | Effect on a shared preset |
|---|---|---|
| Murciélago | Stock rank 3934 (ASEC) vs 3792 (A9). Every other stock leaf matches | All 22 presets: rank residual +142. Handling, weight, accel, top speed, nitro, archetype residual 0. Published presets match A9 |
| Valkyrie | Overload band rank −250 (ASEC) vs −375 (A9). Bounds and handling −28 match | `speed_accel` and `arch_overload`: rank residual +125 (5063 vs 4938 on `arch_overload`, same 1830 kg and handling 53.71). Other presets residual 0 |
| Chiron | Lightweight DT Pack: ASEC `weight +40`, `rank +100`; A9 `weight −120`, `rank +50`. Same accel +1.25 and the same mph table | Alone, both stay Normal: A9 1880 kg / 4805, ASEC 2040 kg / 4855. In `max_handling` the 160 kg gap changes the band: ASEC Normal 4880, A9 Light 5030 |
| Chiron | Three nitro-gain rows (`Advanced Flywheel Kit`, `Nitro Intake Kit`, `Advanced KERS Kit`): `nitro.basic` 5.75 vs 5.25 | Nitro bar residual 0.5 on presets that equip them. Rank can still match |
| SF90 | Street Drag Tires: ASEC `handling.main −11`, `handling.steer +20`; A9 omits `handling.main` and stores `handling.steer −20`. Rank and weight match | `max_top_speed` handling residual −11 (ASEC 11 points lower). Rank residual 0 |

Treat any of those rows as an unsupported cross-source configuration. Do not average them.

### Nitro detail encoding

On the 14 overlapping cars, 263 nested nitro leaves differ as raw numbers. 254 follow `A9 = sign(ASEC delta) × (stock + ASEC delta)` at the published precision. Adding an A9 nested leaf onto stock double-counts. Rank does not read these leaves. Nine leaves break the rule:

| Car | Part | Leaf | ASEC delta | Predicted | A9 | Residual |
|---|---|---|---:|---:|---:|---:|
| Shelby | `nitroSys_heavy1` | `nitro.shock.topSpeedBoost` | 11.2 | 24.3 | 24.2 | −0.1 |
| Shelby | `nitroSys_heavy3` | `nitro.shock.accelBoost` | −300 | −7005 | −7055 | −50 |
| Lykan | `nitroSys_overload3` | `nitro.explosive.topSpeedBoost` | 19.8 | 37.6 | 38.6 | +1 |
| Valkyrie | `nitroSys_heavy1` | `nitro.perfect.topSpeedBoost` | 3.4 | 18.8 | 19.1 | +0.3 |
| Chiron | `nitroSys_normal2` | `nitro.shock.accelBoost` | 200 | 6110 | 6160 | +50 |
| Camaro | `nitroSys_overload3` | `nitro.perfect.time` | −0.99 | −4.24 | +4.24 | sign dropped |
| Hommage | `nitroSys_light2` | `nitro.shock.time` | 0.34 | 2.44 | 2.34 | −0.1 |
| Hommage | `nitroSys_heavy1` | `nitro.perfect.topSpeedBoost` | 9.8 | 22.8 | 22.2 | −0.6 |
| Hommage | `nitroSys_overload2` | `nitro.nitro.time` | 2.39 | 7.78 | 7.98 | +0.2 |

### Display formulas that are not rank

A9’s nitro-mode speed line is `finalTop + storedBoost + 0.72 × (finalTop − stockTop)`. The coefficient is in `evo.js`. It is absent from the ASEC bundle. On the live Shelby Cast Iron + Heavyweight DT page (mph mode) every nitro mode read **198.0 mph**, which is `(303.2 + 13.1 + 3.3 × 0.72) × 0.621371`. The primary nitro bar on that page was **52.93**. ASEC’s stock Shelby page shows nitro speed **313.0 km/h**, which is `299.9 + 13.1` with no 0.72 factor. Do not put 0.72 into rank. On A9 data the stored boost is often a pre-baked absolute, so this display adds that absolute on top of ground speed.

ASEC corrected air speed for stock Shelby computes to **400.32** km/h. The live viewer prints **400 Km/H**. Stored `realAir` is 400. The +0.32 gap is inside the guide’s ±3 km/h claim. Speed Aero (`realAirBuff` 1.02) computes to 411.03. `400 × 1.02 = 408`, which is a different number. Rank does not use either.

Description spelling differs on a handful of rows (Shelby “significant” / “sagnificant”, Camaro “landing” / “loading”, Valkyrie “F1” / “Fl”). Those strings are not stats.

### C11 live paint versus C11 compute

C11 `arch_heavy` parts were loaded in the Lab (`tune=1,2,5,4,4`). The page showed the right parts and the right primary bars: rank **4956**, handling **52.48**, acceleration **81.24**, nitro **73.95**, top speed **259.7 mph** (417.9 km/h). Weight stayed **905 KG** and the archetype label stayed **Normal**. Calling `updateEvoSimUI` on that page throws `TypeError: (stockAirAcc + dAirAcc).toFixed is not a function` because `stock.accel.air` is the string `"2.34"`. The throw happens after the bars are written and before weight and archetype are written, so those two labels remain the HTML defaults (stock weight and the hardcoded word Normal). `_evoComputeBuildStats` on the same page state returns archetype **Heavy**, and the weight sum is **1165**. The evaluator matches that compute result and records the skipped steer leaf. The on-screen weight is not the simulator result for this car.

---

## 10. P1 and Porsche eligibility

| | Porsche 911 Carrera RS 3.8 | McLaren P1 | Mercedes-Benz C11 (same pattern) |
|---|---|---|---|
| Cohort `asec_id` | 14 | 179 | 328 |
| Cohort `evo_supported` | false | false | false |
| ASEC `{id}_evo.json` and viewer list | absent | absent | absent |
| A9 catalog | 29 parts, 4 bands, 22 presets | same | same |
| A9 costs | `eip` null, `ticket` null | same | same |
| Personal fixture `raw.evo` | true, `manualRank` 2939 | true, no `manualRank` | not in the fixture |
| Formula on A9 presets | residual 0 | residual 0 | residual 0, with steer skipped |

`carSingle` agrees with the ASEC EVO file list and disagrees with the Lab list. The calculator is not the blocker: the same primary-bar function fits P1 and Porsche when the input is the A9 catalog. The blocker is eligibility. Enabling an editor for either car still needs an operator choice between “follow carSingle / ASEC files” and “follow the Lab list,” plus an ingest decision under the cohort’s redistribution note. This pass does not flip the flags and does not copy either catalog into `evo_parts`.

C11 is the third car in that split. Its A9 record is usable for rank only with the side-stat rule in §5, and its Lab page does not finish painting weight or archetype.

---

## Representative parity cases

Inputs are equipped part names. Unlisted categories are the stock row. Upstream is the executed simulator function for that source. Evaluator residual is against that upstream result. Published is the A9 preset object when the case is one.

| Case | Inputs | Upstream | Evaluator | Residual |
|---|---|---|---|---|
| Shelby stock | five stock parts | 2548, Normal, 58.97, 75.06, 299.9, 52.93, 1661 kg | same | 0 |
| Shelby Cast Iron + Heavyweight DT | those two parts | 2698, Heavy, 51.97, 79.56, 303.2, 52.93, 1886 kg | same on A9 and on ASEC | 0. Naïve 2898 / 58.97 rejected |
| Shelby live Lab `tune=3,3,0,0,0` | Cast Iron, Heavyweight DT, three stock | page: 2698, Heavy, 51.97, 79.56, 52.93, 1886 kg, 188.4 mph | 2698 / 51.97 / 1886 | 0 on the bars. 188.4 mph is `303.2 × 0.621371` |
| Camaro stock | five stock parts | 1546, Normal, 48.39, 64.81, 284.1, 63.29, 1520 kg | same | 0 |
| Camaro `lightest` | Titanium, Magnesium gearbox, Quicklaunch, Combined KERS, Heavyweight Reduction | 2046, Light, 58.39, 65.53, 284.6, 66.89, 1100 kg | same | 0 vs preset |
| Camaro leave Light | same, drivetrain swapped to Heavyweight DT | 1971, Normal, 48.39, 71.96, 284.6, 66.89, 1415 kg | same | 0. Final rank fell while part rank rose |
| NSX stock | five stock parts | 3199, Normal, 63.02, 84.32, 323.5, 54.67, 1725 kg | same | 0 |
| NSX Cast Iron only | Cast Iron engine | 3249, Heavy, 56.52, 84.32, 329.5, 54.67, 1845 kg | same | 0. Naïve rank 3399 |
| NSX live Lab `tune=1,3,5,4,2` | `max_rank` parts | page: 3749, Heavy, 56.52, 88.07, 73.42, 2115 kg, 202.0 mph | matches preset `final_rank` 3749 | 0. 202.0 mph is `325.1 × 0.621371` |
| Enzo stock | five stock parts | 4009, Normal, 64.95, 75.29, 364.8, 72.26, 1255 kg | same | 0 |
| Enzo Street Drag Tires | that special pack | 4159, Normal, 62.45, 75.29, 371, 72.26, 1375 kg | same | 0 |
| ZR1 `max_handling` | Heavyweight Reduction Pack | 4176, Light, 71.84, 82.03, 355.4, 76.33, 1414 kg | same | 0 vs preset |
| Chiron stock | five stock parts | 4755, Normal, 45.62, 84.4, 443.4, 63.63, 2000 kg | same | 0 |
| Chiron Lightweight DT, A9 | that part | 4805, Normal, 45.62, 85.65, 443.4, 63.63, 1880 kg | same | 0 |
| Chiron Lightweight DT, ASEC | same id on file 272 | 4855, Normal, 45.62, 85.65, 443.4, 63.63, 2040 kg | same | 0 against ASEC. Residual vs the A9 row: rank +50, weight +160 |
| P1 stock | five stock parts | 3602, Normal, 47.53, 83.64, 364.6, 62.89, 1395 kg | same | 0 |
| P1 `max_handling` | Lightweight DT, Longshot, Barrel-Roll flywheel, Semi-Slick | 4052, Light, 55.53, 85.14, 364.6, 65.89, 1350 kg | same | 0 vs preset. Naïve 3902 / 51.53 |
| Porsche stock | five stock parts | 2339, Normal, 65.24, 70.52, 296.9, 35.55, 1210 kg | same | 0 |
| Porsche `max_rank` | Titanium, Lightweight DT, Longshot, Air Time flywheel, Full Suck Tire | 2939, Light, 83.24, 72.27, 301.2, 41.05, 1140 kg | same | 0 vs preset |
| Porsche live Lab `tune=1,1,1,1,3` | those parts | page: 2939, Light, 83.24, 72.27, 41.05, 1140 kg, 187.2 mph | same | 0 |
| Porsche `arch_heavy` | different five parts | 2939, Heavy, 59.24, 77.27, 301.2, 54.8, 1620 kg | same | 0. Same rank as `max_rank`, different archetype |
| C11 stock | five stock parts | 4506, Normal, 56.98, 79.49, 414.7, 58.2, 905 kg | same | 0. Steer base remains the string |
| C11 `arch_heavy` | Titanium, Titanium Early Gearbox, Heavycore explosive, Advanced KERS, full slick tire | compute: 4956, Heavy, 52.48, 81.24, 417.9, 73.95, 1165 kg | same, `skipped` includes `handling.steer` | 0 vs compute and vs the preset. Live page bars match; live weight label stayed 905 and the archetype label stayed Normal because `updateEvoSimUI` throws |
| Murciélago stock, A9 | five stock parts | 3792, Normal, 67.18, 1665 kg | same | 0 |
| Murciélago stock, ASEC | five stock parts on file 130 | 3934, Normal, 67.18, 1665 kg | same | 0 against ASEC. Residual vs A9 rank: +142 |
| Valkyrie `arch_overload`, A9 | preset indexes | 4938, Overload, 53.71, 1830 kg | same | 0 vs preset. Naïve rank 5313 |
| Valkyrie `arch_overload`, ASEC | same indexes on file 256 | 5063, Overload, 53.71, 1830 kg | same | 0 against ASEC. Residual vs A9 rank: +125 |
| ASEC live Shelby stock | five stock parts, `?car=21` | page: Neutral, 1661 kg, 2548, 299.9, 75.06, 58.97, 52.93, Epic Import Parts 4, Ticket Cost 350 Buy / 35 Sell, nitro speed 313.0 km/h, air speed 400 Km/H | rank 2548, handling 58.97, weight 1661 | 0 on the primary bars. Air formula 400.32 vs the painted 400 |
| Missing engine id | any of the cars above | A9 compute skips the missing part and still returns the stock rank | `status: unknown`, `reason: missing_ref`, rank null | intentional rule difference |

Illegal and missing-ref rows were executed, not inferred. Out-of-range behavior in §5 was a control-flow probe below the published floor, not a claim that any real part mix leaves the bands.

---

## Tests

Synthetic tests stay in `tools/evo-research/evaluate.test.js`. They build a small Shelby catalog and a small P1 catalog by hand. They do not load provider files.

Recorded upstream tests are `tools/evo-research/recorded-upstream.test.js`. They replay the 26 captures in `recorded-upstream-cases.json` and check the source splits (Murciélago +142, Chiron Lightweight DT weight, Valkyrie +125, Porsche 2939 on two archetypes, C11 skipped steer, Shelby naïve 2898).

```
node --test tools/evo-research/evaluate.test.js tools/evo-research/recorded-upstream.test.js
```

Result this session: **38 passed, 0 failed** (10 synthetic, 28 recorded).

Nothing in `src/` imports the evaluator. ConfigurationEditor, Collection, and Compare are unchanged.

## Left untouched

- `tw5126` working copy and sealed snapshots: not opened for mutation.
- No catalog refresh, no carSingle refetch, no `rank_validated`, no `evo_parts` ingest.
- No raw ASEC or A9 JSON committed.
