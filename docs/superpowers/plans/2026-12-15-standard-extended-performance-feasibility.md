# Standard extended-performance feasibility (Phases 1–4)

**Authorized:** discovery / feasibility only.  
**Deployed baseline preserved:** `ce1b4d0` (#98).  
**Out of scope this pass:** UI PR, bulk acquisition, enrichment, reference publication, schema migration, reuse attestation, RC2, cutover. Venom F5 separate. Freezes: tw5126, WC, Manual Shelby, BP, artwork, Tier A, EVO 42/43, #80.

## Verdict

A viable path for the non-EVO garage majority exists in **already-retained** A9Garage `api_cars_details` / `api_cars_lite` and ASEC `carSingle` payloads: `speed.air` + `speed.nitro[4]`. Those leaves were **present at source and discarded during Standard normalization** (primary-only `stock_stats` / `max_stats`). They are **not** EVO-endpoint-only.

They are **gold-max (or single published) absolute km/h reference speeds**, not partial-config curves. They do **not** supply corrected real air, steering, weight, or air acceleration.

---

## Phase 1 — Retained source inventory

| Artifact | Role | Extended leaves |
| --- | --- | --- |
| `private/api_cars_details.json` | Raw A9 details (354 cars) | `speed.air` number on 347; `speed.nitro` length-4 on 354 (7 dash-only) |
| `private/api_cars_lite.json` | Raw A9 lite (354) | Primary packed arrays only for TS/Acc/Han/Nitro; **index 16 duplicates `speed.nitro`**; **no air** |
| `private/a9-details-normalized.json` | Normalized Standard catalog | Primary only — **air/nitro modes discarded** (`reuse_authorized: true`, `redistribution_authorized: false`) |
| `private/asec/carSingle-*.json` | Raw ASEC (277) | `speed.air` + `speed.nitro[4]` on all; **242 numeric**, **35 dash placeholders** |
| `private/asec-cohort-normalized.json` | Normalized ASEC cohort (277) | Primary only — same discard (`reuse_authorized: true`, `redistribution_authorized: false`) |
| `private/captures/` | Rendered-page captures | Empty (`.gitkeep` only) |
| Lab / calculator evidence | Prior audits | ASEC compare/detail UI publishes Nitro/Explosive/Perfect/Shockwave + Air from `carSingle.speed`; A9 `/calc` does not expose these stats; A9 car sheets load details JSON |
| EVO authorized sources | Unchanged | ASEC `…/data/evo/{id}_evo.json`; A9 `api_evo.json` — full auxiliary leaves for EVO cohort only |

**Absent at source vs discarded:** for air + four nitro-mode absolutes → **discarded in normalization**, not absent in raw Standard provider caches.

---

## Phase 2 — Source discovery

### Exact candidate sources (non-EVO)

1. **Primary recover path (no new fetch):** retained `private/api_cars_details.json` → `speed`.
2. **Cross-check / alternate:** retained `private/asec/carSingle-*.json` → `speed` (ASEC UI labels confirm semantics).
3. **Nitro-only lite mirror:** `api_cars_lite` packed field `[16]` === details `speed.nitro` (354/354 agree in retained cache).
4. **Public endpoints still reachable (headers only this pass):**  
   - `https://pub-17b83e02b03a4406bf13accc3041b480.r2.dev/api_cars_details.json`  
   - `https://asec.tools/.netlify/functions/carSingle?carID=<id>`  
   Existing EVO URLs remain EVO-only and do **not** cover the other ~259.

### Field map (required → actual)

| Required field | Present in Standard raw? | Location / semantics | Published vs derived |
| --- | --- | --- | --- |
| Maximum air speed | **Yes** | `speed.air` (km/h) | **Directly published** absolute |
| Normal nitro speed | **Yes** | `speed.nitro[0]` | **Directly published** absolute |
| Triple-tap nitro speed | **Yes** | `speed.nitro[1]` (`explosive` / export `triple_tap`) | **Directly published** absolute |
| Perfect nitro speed | **Yes** | `speed.nitro[2]` | **Directly published** absolute |
| Shockwave speed | **Yes** | `speed.nitro[3]` (`shock`) | **Directly published** absolute |
| Corrected real air speed | **No** | EVO/ASEC viewer formula inputs not in Standard `speed` | Would be **derived** only if boost/buff inputs established — not in these leaves |
| Steering | **No** | EVO `handling.steer` only | Unsupported for Standard |
| Weight | **No** | EVO weight leaves only | Unsupported for Standard |
| Air acceleration | **No** | EVO `accel.air` unsupported fold | Unsupported for Standard |

ASEC UI order (Kimera EVO37 audit): **Nitro / Explosive / Perfect / Shockwave** + **Air** — matches retained `speed: { air: 397, nitro: [310,310,310,310] }` exactly.

### Units and configuration semantics

- **Units:** catalog-native **km/h** (same as primary `stats[0]`; Standard adapters convert with `/1.609344` for mph display).
- **Configuration:** **single published package per car** (not per-star, not partial EIP). Empirically aligned with **gold-max ground** (e.g. Jesko Absolut max ground 541 → nitro modes 551 → air 600). Label as **gold-max / provider reference absolutes**, never as installed partial performance.
- **Provider split:** do not silently blend ASEC vs A9Garage when they disagree (2 air + 2 nitro disagreements in matched unlocked set). Honor saved compatible endpoint provider.
- **Stock vs gold-max:** these extended leaves are **not** stock; keep distinct from actual partial configurations and from primary stock chips.

### Vehicle coverage evidence (tw5126 unlocked = 276)

| Bucket | Count |
| --- | ---: |
| Matched to retained A9 details norm | 272 |
| A9 numeric air + 4 numeric nitro modes | **271** |
| ASEC numeric air + 4 nitro (overlap) | 242 |
| **Either provider full air+4 modes** | **271** |
| Of which non-`evo_supported` | **256** |
| `evo_supported` in matched set | 15 |
| Missing from Dec-9 norm/details map | **4** (`bentley-mulliner-batur`, `ferrari-849-testarossa`, `ferrari-f80`, `mitsubishi-lancer-evolution-x-tekken-ed`) |
| Venom F5 | air `600`, nitro `["-","-","-","-"]` — **separate; nitro modes unsupported** |

Path for “the other 259”: recover discarded Standard `speed.*` leaves for ~256 non-EVO cars already in cache; address 4 cache gaps via authorized refresh; keep Venom separate; leave steering/weight/air-accel/corrected-real-air on EVO or Correct-values paths.

---

## Phase 3 — Permission and acquisition proposal (draft — not sent)

Existing local EVO attestation / EVO catalog reuse does **not** authorize a new Standard extended dataset. Normalized headers already mark `redistribution_authorized: false`. Public availability ≠ reuse permission.

| Use | A9Garage (`api_cars_details` / lite) | ASEC (`carSingle`) |
| --- | --- | --- |
| Personal local use of retained `speed.*` | Ask: confirm local decode/use of already-held payload for personal garage analysis | Same |
| Automated acquisition / refresh | Ask: re-fetch public JSON for catalog currency (esp. 4 missing cars); no auth bypass | Ask: per-id `carSingle` refresh under existing observed public GET |
| Retention (private cache) | Ask: continue off-repo private retention; no public repo commit of raw dumps | Same |
| Derived performance calculations | Ask: allow labeling gold-max absolute air/nitro modes as reference-only (or calculated only if additive boost from published absolute−ground is attested) | Same; ASEC additive boost path already used for EVO |
| Personal exports | Ask: include reference-only extended speeds in personal `garageledger-export-1` with provenance | Same |
| Public redistribution / published Standard-extended catalog | **Separate explicit attestation** — default refuse; mirror EVO `--attest-reuse` bar | Same |

Do **not** send provider requests without operator authorization.

---

## Phase 4 — Conditional implementation planning (no code this pass)

If permission granted for **local recovery of retained leaves** only:

1. Prefer a **separately versioned `standard-extended` reference layer** (e.g. `garageledger-standard-extended-1`) keyed by `car_id` + `provider` + `acquired_at`, holding `top_speed_air_kmh` + four mode absolutes + provenance — **do not** mutate existing Standard/EVO release catalogs.
2. Wire through existing `resolvePerformanceSnapshot` / per-metric correction + guidance as **reference-only gold-max** suggestions (stock/gold-max chips stay distinct; no silent ASEC↔A9 blend).
3. Do **not** migrate schema or invent mid-upgrade air/nitro curves.
4. Corrected real air / steer / weight / air accel remain unavailable for Standard until a real source exists; Correct values stays the override path.
5. Venom F5: air may be reference-only; nitro modes stay unavailable.

---

## Required report summary

| Item | Finding |
| --- | --- |
| Exact candidate source | Retained A9 `api_cars_details.speed` (+ ASEC `carSingle.speed` cross-check); public URLs above for future authorized refresh |
| Actual available fields | Max air + Normal / Triple-tap / Perfect / Shockwave absolutes (km/h) |
| Vehicle coverage | **271/276** unlocked with full air+4 modes in retained caches; **256** non-EVO; 4 cache gaps; Venom nitro dashed |
| Units / config | km/h; single gold-max-class published package; not partial |
| Acquisition / reuse | Need scoped permission matrix above; no send yet; redistribution still false |
| Existing-data recovery | **High** — leaves discarded by `parseA9DetailsCar` / ASEC cohort normalize, still in raw private JSON |
| Remaining unsupported | Corrected real air; steering; weight; air acceleration; Venom nitro modes; 4 cars until refresh |
| Next executable acquisition step | **Done (private bake):** see `private/standard-extended-recovery/DELIVERY.md` — sample `standard-extended-sample-v1.json` + coverage `standard-extended-coverage-v1.json`. Stopped for integration authorization. |
