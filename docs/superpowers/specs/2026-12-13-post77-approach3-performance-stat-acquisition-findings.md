# Performance-stat acquisition findings (Workstream C)

**Status:** Investigation only. No new restricted acquisition. No performance effects derived from rank points.  
**Initial case:** Devel Sixteen, 5 of 6 stars · then all 50 below-max personal cars.

## Newly checked permitted/public surfaces

| Source | Access | Finding for same-star no-EIP / per-EIP effects |
| --- | --- | --- |
| jsDelivr `LostKnight-hz/a9garage-backup-data@main/api_cars_details.json` | Public CDN (same family as retained details) | Devel `id=306`: `stars.star_5` has full package only (`rank`, `stats`, `tr`…). **0** cars have nested per-star `no_eip`. **0** cars mention `epic_effect` / `stat_gain` / `eip_effect`. OC family has `oc_boosted.star_5` and `oc_boosted.no_eip` (overclock — not standard EIP). |
| Same repo `api_rank.json` | Public CDN | `rk`/`pr` rank points only — **not** performance deltas |
| A9Garage site / Discord bot marketing | Public pages | Bot advertises Stock / Gold / **No-EIPs** / Overclocked at star levels ([top.gg](https://top.gg/bot/1532213293131759828)). That UI capability is **not** present as same-star `no_eip` objects in the published JSON mirrors checked here. |
| ASEC Terms | Public | Personal non-commercial site use; reproduction/redistribution without permission and large-scale scraping forbidden — do not expand ASEC acquisition without written permission |
| A9Garage Privacy / robots | Public | No API reuse grant; robots allow public pages |

**Conclusion:** Fresh public mirrors do **not** unlock class-1 or class-2 performance calculations beyond the retained class-4 result. Discord “No-EIPs at star N” is a product claim without a matching retained/public JSON field for mid-star no-EIP packages.

## Devel Sixteen (5★) — still class 4

Compatible packages on authorized retained + CDN details:

| Package | Present | Notes |
| --- | --- | --- |
| 5★ full-EIP endpoint | Yes | rank 5038; stats km/h-based speed + acc/hand/nitro |
| 5★ no-EIP endpoint | **No** | Missing in details `stars.star_5` and in normalized `star_profiles.5` |
| Max-star / top-level no-EIP | Yes (lite/details family) | Different regular build vs 5★ — **must not** pair with 5★ EIP counts |
| Per-EIP performance effects | **No** | Absent |
| Regular stage performance effects | **No** as per-stage stat rows | Only cumulative package endpoints + upgrade patterns (slot caps) |

## Coverage counts (50 below-max)

After checking retained catalogs **and** re-reading the public details mirror:

| Class | Count |
| --- | --- |
| Exact reference-based EIP performance effects | **0 / 50** |
| Same-star full + no-EIP endpoint pairs | **0 / 50** |
| Compatible labelled equal-share estimates | **0 / 50** |
| Unsupported configurations (class 4) | **50 / 50** |

## Player-controlled observation model (design only — not implemented)

If provider acquisition remains unavailable, a separate design option:

1. Operator records **before** package: owned stars, stage/common/rare/epic counts, observed TS/Acc/Hand/Nitro (and unit).
2. Install **exactly one** EIP on one attribute (or a documented multi-step protocol).
3. Record **after** package under the same star and regulars.
4. Store as personal observation with provenance `player_observation`, never auto-promote to `rank_validated` or catalog `epic_effects`.
5. UI shows observed delta only for that car/config; garage-wide inference stays withheld until enough compatible observations exist.

**Not implemented** in this workstream.

## Stop line

No new bulk acquisition. No bypass of access restrictions. No combining 6★ baselines with 5★ EIP configs. Rank tables remain rank-only.
