# Workstream C — same-star performance-stat sources

**Status:** Investigation only. No production code was changed. No catalog was published. No acquisition was implemented.  
**Date:** 2026-12-13  
**Rule:** Do not derive top speed, acceleration, handling, or nitro from rank points. Do not treat a max-star no-EIP package as a below-max endpoint.

Retained class-4 facts are unchanged: **0 / 50** same-star `no_eip_stats`, **0** `epic_effects`. Devel Sixteen 5★ full stats already exist. Top-level `no_eip` is the max-star family.

## Verdict

No newly permitted source supplies per-star no-EIP performance packages or per-EIP stat effects.

| Coverage of the 50 below-max cars | Count |
| --- | ---: |
| Exact component-level EIP effects | **0** |
| Compatible same-star no-EIP + full pairs | **0** |
| Explicit equal-share estimates | **0** |
| Unsupported | **50** |

Public A9Garage JSON (live R2, 378 cars, and the GitHub mirror, 354 cars) stores one `no_eip` block per car. Star blocks are full packages at that star. ASEC `carSingle` for Devel Sixteen has the same shape. The website applies the no-EIP block only at max stars.

## What was inspected

Permitted surfaces only. Robots on [a9garage.pages.dev/robots.txt](https://a9garage.pages.dev/robots.txt) disallow `/admin.html`, `/evo-admin.html`, `/hunts-admin.html`, and `/mp-admin.html`. Those URLs were not requested. No access control was bypassed.

| Surface | What it is | Result |
| --- | --- | --- |
| [A9Garage home](https://a9garage.pages.dev/) | Documents `fetchWithFallback`: primary Cloudflare R2, backup jsDelivr | Data paths are the JSON files below. No API reference or reuse grant |
| [Help Center](https://a9garage.pages.dev/showcase.html) | Bug reports and support | Not a data API |
| [Privacy policy](https://a9garage.pages.dev/privacy.html) | Fan-made disclaimer, last updated 18 September 2026 | Credits ASEC Tools, Sreglov’s car database, and MEI. No reproduction or API grant |
| [a9_unpack.js](https://a9garage.pages.dev/a9_unpack.js) | Public script included by the car page. Normal GET returned **200** (11,183 bytes) | Documents the packed schema. Star blocks and the single `no_eip` block share one decoder |
| [car_details.js](https://a9garage.pages.dev/car_details.js), [app.js](https://a9garage.pages.dev/app.js), [compare.js](https://a9garage.pages.dev/compare.js), [calc.js](https://a9garage.pages.dev/calc.js) | Public UI | No-EIP selection is max-star only. Upgrade calculator adjusts part counts and credit cost, not per-EIP stat gains |
| Live R2 `api_cars.json` | `Last-Modified: Thu, 10 Dec 2026 13:37:19 GMT`. 674,012 bytes. sha256 `af1070aa08bfc128b2a9ec72ded03ab4e4e350bca124286307d418852ea71d87`. 378 cars, pack `v: 1` | Every star block is length 8. None is a nested no-EIP package |
| Live R2 `api_cars_details.json`, `api_cars_lite.json` | Same last-modified minute. Pack `v: 1`. 378 rows | Details have star blocks and no `no_eip` field. Lite has one stock vector and one no-EIP vector |
| [GitHub mirror](https://github.com/LostKnight-hz/a9garage-backup-data) | Only public repo matching `a9garage`. License endpoint **404** (`license: null`). Pushed **2026-10-06**. Unpacked `api_cars.json` is 1,710,428 bytes, **354** cars | Star-object keys are only `rank`, `stats`, `tr`, `tr_oc`, `ig_oc`. **0** stars contain `no_eip` |
| [jsDelivr file list](https://data.jsdelivr.com/v1/packages/gh/LostKnight-hz/a9garage-backup-data@main) | Public backup index | Car files are `api_cars.json`, `api_cars_details.json`, `api_cars_lite.json`, `api_rank.json`, `api_evo.json`, `evo_builds.json`, `speed_corrections.json`, `accel_cars.json`. No per-star no-EIP file |
| [ASEC terms](https://asec.tools/terms) | Last updated May 2026 | Personal non-commercial use. Forbids redistribution, large-scale automated extraction, and reverse-engineering |
| [ASEC car page](https://asec.tools/cars/306) and one `carSingle` | Documented public function, one car | Schema keys only. Not a catalog download |
| [ASEC v2.2 notes](https://asec.tools/news/ASEC_Update_v2.2) and [calculator guide](https://asec.tools/news/Calculator_Guide) | Product help | Star compare, EVO viewer, and EIP **counts** for upgrade cost. No per-EIP performance API |
| [Discord bot listing](https://top.gg/bot/1532213293131759828) | Marketing copy | Says the bot can show Stock, any star, Gold, No-EIPs, and Overclocked. The website code does not implement No-EIPs below max stars |

Primary URL pattern, copied from the public homepage script:

`https://pub-17b83e02b03a4406bf13accc3041b480.r2.dev` + path, falling back to `https://cdn.jsdelivr.net/gh/LostKnight-hz/a9garage-backup-data@main` + path.

The October mirror is an older unpacked copy of the same stat shape. The 10 December R2 file is the current public catalog (378 cars versus 354). Schema for performance blocks did not gain a per-star no-EIP field.

## Lite and details vectors

`a9_unpack.js` `carsLite` assigns one row as follows. Confirmed on the live Devel Sixteen row (`id` 306):

| Index | Field | Devel Sixteen value | Meaning |
| --- | --- | --- | --- |
| 0 | id | 306 | Provider id |
| 1–2 | brand, model | Devel, Sixteen | Identity |
| 3 | class index | 4 | `D,C,B,A,S` → **S** |
| 4 | max stars | 6 | |
| 5 | flags | 0 | Not EVO, not upcoming, not elite |
| 6–8 | image, blueprint string, blueprint total | `Devel_Sixteen.webp`, `KEY / 40 / 45 / 60 / 70 / 85`, 300 | Not performance |
| 9 | stock block | `[4071, 552.0, 75.7, 45.52, 25.65, 5137, 5136, 4201]` | `[rank, top km/h, acc, hand, nitro, true rank, true rank with OC, in-game rank with OC]` |
| 10 | no-EIP block | `[5043, 555.7, 80.38, 54.46, 36.19, 5233, 5249, 5173]` | **One** block. Same eight fields. Max-star no-EIP family |
| 11 | overclock | `[20, 105, 130, 0.5, 0.62, 1.19, 1.39]` | Chips for 1 day, chips for 1 week, rank bonus, then flat stat adds |
| 12–14 | EVO max stats / rank / true rank | null | Devel is not an EVO car |
| 15 | max-star full block | `[5255, 556.5, 81.38, 56.38, 38.47, 5258, 5273, 5385]` | **6★ full only.** Not star 1–5, and not no-EIP |
| 16 | nitro speeds | `[559, 556, 559, 556]` | km/h. Car-level. No air speed in lite |

`cars()` / `carsDetails()` decode each `stars[star_1…star_6]` entry with the same block function as stock and `no_eip`:

`[rank, top km/h, acceleration, handling, nitro, true rank, true rank with OC, in-game rank with OC]`

A `0` means that star does not exist. Live R2 has 1,944 length-8 star blocks and no other star shape. The three extra numbers are ranks. `in-game rank with OC` on Devel equals the package rank plus the overclock rank bonus of 130 (5038+130=5168 at 5★, 5043+130=5173 on no-EIP, 5255+130=5385 at 6★). They are not a second performance vector and not a below-max no-EIP package.

`api_cars_details.json` does not carry `no_eip` at all. Its star blocks are the same length-8 full packages. `api_rank.json` is `{v, d}` and each car is `{rk, pr}` only. That remains rank contribution tables, not performance.

`speed_corrections.json` is two overrides: car 296 (SSC Tuatara Striker) `air` 586, car 314 (Tushek Aeon E) `nitro` 496. Not Devel, and not an EIP table.

## How the UI uses no-EIP

On the car sheet, rows are stock, stars 1 through max−1, a single row labeled **No EIPs**, then the max star. For a 6★ car that places No EIPs between 5★ and 6★. The label has no star number.

`getCarStageData` in `app.js` uses `car.no_eip` only when the selected star equals `max_stars` and EIPs are off. Any lower star returns `car.stars.star_N`, ignoring the EIP toggle. Compare mode toggles “No EIPs” only when the max-star button is clicked again. The garage bulk action tells the user: “No EIPs needs owned cars at max stars, fully upgraded, with no-EIP data.”

If a star block is missing, `getCarStageData` linearly blends stock and max by `star / max_stars`. That path is a client fallback for a missing **full** package. Live Devel has all six blocks, so it does not run. It is not a published same-star no-EIP estimate and is not counted below.

Overclock is a flat add on top of whichever package is already selected (`deriveOcb` adds `oc.stats` to stock, to `no_eip`, and to every star). It does not create a zero-EIP package at 5★.

Nitro and air **speeds** render on the max row only. Source unit is km/h (`KMH_TO_MPH = 0.621371` in `car_details.js`). They are not the nitro rating and not per-star no-EIP stats.

## ASEC carSingle

One public request, schema only: [carSingle?carID=306](https://asec.tools/.netlify/functions/carSingle?carID=306). The page shell is [asec.tools/cars/306](https://asec.tools/cars/306). This was not a multi-car download.

Top-level keys: `brand`, `model`, `car_class`, `max_stars`, `stock`, `no_eip`, `stars`, `evo`, `oc`, `speed`, `bp_patterns`, `upg_patterns`, `upg_cost`, `upg_exp`.

`stars.star_1` … `star_6` each contain only `rank` and `stats` (four numbers). There is no per-star `no_eip`. The single `no_eip` object matches the A9 max-star no-EIP numbers. `evo` is false. `oc` is dashes, so ASEC does not publish Devel’s overclock stat adds. `speed` matches A9 (`air` 600 km/h, nitro `[559, 556, 559, 556]` km/h).

The public EVO viewer ([example](https://asec.tools/cars/evo?car=21)) simulates EVO tuning parts (engine, drivetrain, nitro system). That is a different system. Devel Sixteen is not an EVO car. EIP counts on those pages are slot inventory, not stat effects.

## Devel Sixteen — fields found on 13 Dec 2026

Source unit for top speed is **km/h**. Acceleration, handling, and nitro are the game ratings. Rank is in-game rank. True rank is A9Garage’s own effective-rank figure. Configuration is the published package, not an arbitrary partial install.

Miles per hour below use `/ 1.609344`, matching the retained catalog, so these rows can be compared with the numbers already on file.

| Package | Config | Rank | Top speed | Acc | Hand | Nitro | Also on the block |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Stock | 0★ | 4071 | 552.0 km/h (342.99 mph) | 75.70 | 45.52 | 25.65 | true rank 5137; OC true rank 5136; OC in-game rank 4201 |
| 5★ full | stage 12; epic caps 2/2/2/2 (`upg` `[12, 7, 6, 3, 5, 2, 2]`) | **5038** | **555.4 km/h (345.11 mph)** | **80.45** | **54.58** | **35.78** | true rank 5230; OC true rank 5246; OC in-game rank 5168 |
| 6★ full / max | stage 13; epic caps 4 (`[13, 7, 7, 5, 5, 4, 4]`) | **5255** | **556.5 km/h (345.79 mph)** | **81.38** | **56.38** | **38.47** | true rank 5258; OC true rank 5273; OC in-game rank 5385 |
| `no_eip` | **one block, max-star regulars, epic 0** | **5043** | **555.7 km/h (345.30 mph)** | **80.38** | **54.46** | **36.19** | true rank 5233; OC true rank 5249; OC in-game rank 5173 |

A9 and ASEC agree on the four performance numbers and the rank for stock, each star, and `no_eip`. The 5★ and 6★ performance numbers are the ones already retained. They are not new endpoints.

`no_eip` is not 5★ with EIPs removed. Removing parts cannot raise top speed, nitro, and rank at the same time: 5★ full is 555.4 km/h, nitro 35.78, rank 5038; no-EIP is 555.7 km/h, nitro 36.19, rank 5043. Acceleration and handling move the other way (80.45 → 80.38, 54.58 → 54.46). That is a different regular build (stage 13 versus stage 12), which is the max-star no-EIP family already identified.

Other Devel fields, and why they do not fill the gap:

| Field | Value | Context | Usable as same-star no-EIP or per-EIP effect? |
| --- | --- | --- | --- |
| Overclock | +130 rank; +0.5 km/h, +0.62 acc, +1.19 hand, +1.39 nitro. Cost 20 chips (1 day) or 105 chips (1 week). ASEC publishes dashes | Flat add on the selected package, including 5★ full and max no-EIP | **No** |
| Air speed | 600 km/h | Shown on the max row | **No** |
| Nitro speeds | 559 / 556 / 559 / 556 km/h | Car-level max row. Not the nitro rating | **No** |
| `xp_summary`, `exp_details`, `unlock_exp` | Garage XP, including epic **counts** | Not stat gains | **No** |
| `api_rank` `pr` | Rank points per import tier, including the known top-speed 3/5/7, acceleration 11/16/22, handling 5/7/10 series | Rank track only | **No** |

## Coverage of the 50

Nothing in the new pass adds a same-star no-EIP package or an EIP effect row for any car.

The 37 below-max cars whose owned star already has epic caps 0/0/0/0 still have an exact zero-EIP **full** package at that star. That was already known. It is still not a per-EIP effect table, and this pass did not convert it into one.

The 13 cars with a positive epic cap at the owned star, including Devel, still have a full package and a **different-star** no-EIP package. The client will not subtract them.

| Class | Count | Why |
| --- | ---: | --- |
| 1. Exact EIP effects | **0** | No `epic_effects` or per-slot stat deltas in A9 blocks, ASEC `carSingle`, or `api_rank` |
| 2. Same-star no-EIP + full pair | **0** | `no_eip` exists and is max-star only. Star blocks are full packages |
| 3. Explicit equal-share estimate | **0** | No source labels an equal split. The missing-star linear blend is not that estimate and was not applied |
| 4. Unsupported | **50** | Unchanged |

## Player observation option (not implemented)

This is a design outline for a later, separate decision. It was not run. It does not authorize installing a part, writing an observation file, or publishing a catalog row.

### Question it could answer

An ordinary player who already owns a below-max car can read the in-game stat screen twice: once with regulars at that star’s cap and zero EIPs, and once after installing exactly one EIP. The first reading is a same-star no-EIP package. The difference is a candidate effect for that one slot. Both stay private observations until a separate review.

### Devel Sixteen setup, if it were ever authorized

The compatible before-state is **5★, stage 12, common and rare at the 5★ cap, every epic slot empty**.

The 5★ pattern `[12, 7, 6, 3, 5, 2, 2]` means stage 12, common caps top-speed/nitro 7 and acceleration/handling 6, rare caps top-speed/nitro 3 and acceleration/handling 5, epic caps 2/2/2/2. The observation needs those regulars and **zero** epics.

Record the client’s speed unit, then rank, top speed, acceleration, handling, and nitro. That record pairs with the retained 5★ **full** package (rank 5038, 555.4 km/h, 80.45, 54.58, 35.78) only because the regulars match. It does not pair with 6★ full or with top-level no-EIP (rank 5043, stage 13).

Then install one EIP in one known slot and record the same five numbers. The delta is evidence for that slot only, at 5★ with those regulars. The other three attributes, and the second epic slot on an attribute, stay unknown.

### Guards

- Do not convert `pr` rank points into performance.
- Do not subtract the max-star no-EIP row, the 6★ row, true rank, or overclock.
- Epic import parts are not assumed to be removable. The outline is before-then-after because it consumes a part. That is why it was not done here.
- One car does not move the other 49. A future accepted Devel pair would be same-star coverage **1**, exact effects **0** until each slot is observed, estimates **0** unless an operator later labels an equal share. Until then the counts stay **0 / 0 / 0 / 50**.
- `stat_validated` stays false. No `reuse_authorized` change follows from a personal screenshot or stat-screen note.

### What this would not establish

It would not prove a compatible endpoint exists on A9Garage or ASEC. It would be a player measurement, with its own unit and rounding limits. It would not license redistribution of either site’s catalog.

## Stop line

Acquisition was not started. Production adapters were not changed. Nothing was written to the operator catalog, and `reuse_authorized` was not set. Admin paths were not requested. ASEC was sampled as one public `carSingle` response for schema keys, not as a bulk extract.

## Sources

- [A9Garage](https://a9garage.pages.dev/) (fetched 13 Dec 2026)
- [A9Garage robots](https://a9garage.pages.dev/robots.txt)
- [A9Garage privacy policy](https://a9garage.pages.dev/privacy.html) (page date 18 Sep 2026)
- [A9Garage Help Center](https://a9garage.pages.dev/showcase.html)
- [A9Garage Devel Sixteen](https://a9garage.pages.dev/car/devel-sixteen)
- [a9_unpack.js](https://a9garage.pages.dev/a9_unpack.js)
- [Live api_cars.json](https://pub-17b83e02b03a4406bf13accc3041b480.r2.dev/api_cars.json) (Last-Modified 10 Dec 2026)
- [Live api_cars_details.json](https://pub-17b83e02b03a4406bf13accc3041b480.r2.dev/api_cars_details.json)
- [Live api_cars_lite.json](https://pub-17b83e02b03a4406bf13accc3041b480.r2.dev/api_cars_lite.json)
- [Live api_rank.json](https://pub-17b83e02b03a4406bf13accc3041b480.r2.dev/api_rank.json)
- [LostKnight-hz/a9garage-backup-data](https://github.com/LostKnight-hz/a9garage-backup-data) (pushed 6 Oct 2026; license null)
- [jsDelivr package file list](https://data.jsdelivr.com/v1/packages/gh/LostKnight-hz/a9garage-backup-data@main)
- [ASEC terms](https://asec.tools/terms) (page date May 2026)
- [ASEC Devel Sixteen](https://asec.tools/cars/306)
- [ASEC carSingle carID=306](https://asec.tools/.netlify/functions/carSingle?carID=306)
- [ASEC update v2.2](https://asec.tools/news/ASEC_Update_v2.2) (29 May 2026)
- [ASEC calculator guide](https://asec.tools/news/Calculator_Guide)
- [A9Garage Discord bot listing](https://top.gg/bot/1532213293131759828)
