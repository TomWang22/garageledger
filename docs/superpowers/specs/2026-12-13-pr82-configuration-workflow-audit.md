# PR #82 — Player-facing configuration workflow audit

**Status:** Findings + designs only. No production implementation.  
**Baseline:** main `d022928` (PR #81).  
**Evidence:** read-only tw5126 workspace + live EVO pointers **42/43** on 5556.  
**Artifacts:** `tmp/pr82-audit/` (cohort, EVO inventory/parts TSV, Mosler/Senna/12 Cilindri snippets, `evo-coverage.json`, `evo-personal-crosswalk.json`).

Freezes respected: no personal migration, no new EVO publish/activation, no #80 coupling, no RC2, no tw5126 WC mutation.

Design previews (generated):

- Desktop Collection bars: `…/assets/pr82-collection-bars-desktop.jpg`
- Desktop package editor: `…/assets/pr82-package-editor-desktop.jpg`
- Mobile package editor: `…/assets/pr82-package-editor-mobile.jpg`

---

## Priority findings

### 1) Persistence — not a bulk PostgreSQL defect

| Probe | Result |
|---|---|
| Disposable auth PUT → reload → hydrate | **Pass** for `performance_source`, `raw.star` / `raw.upgStar`, parts (FXX K 5★/4★ + rank retained) |
| Cohort `evo_configuration` | **0 / 276** |
| Cohort `performance_source` in export | All unset (export ≠ live dirty WC) |

**Likely operator-facing causes (distinct bugs):**

1. **Dual save** — Custom Build “Save configuration” ≠ “Save to PostgreSQL”.
2. **Draft discard on Cancel**.
3. **Resolver Unknown misread as lost save** (Mosler/blocked).
4. **Main-tab preset at current stepper stars** — upgrade-status chips set profile to owned stars on save; star stepper alone does not. Estimates still use owned stars even when `upgStar` is lower ([owned vs upgStar path](c90ed027-602b-4305-99a2-98f9840508f3)).
5. **EVO confirm note is red** (below) while draft may not have reached PG.

**Next:** UI-path e2e (not raw PUT) across Cancel / Save configuration / Save to PostgreSQL / reopen. Do not auto-reload tw5126 WC.

### 2) EVO — Senna is in catalog; personal tuned state is missing; equipped parts never persisted

Confirmed by live read-only probe at `d022928` with pointers unchanged ([EVO coverage audit](8bce6041-6088-4118-bb19-69771cf73491)); artifact `tmp/pr82-audit/evo-coverage.json`.

#### Senna GTR

| Check | Result |
|---|---|
| Canonical id | `mclaren-senna-gtr` (ASEC **190**); road `mclaren-senna` is a **different** car, absent from 42/43; no `identity-map` alias |
| In asec-evo **42** + a9garage-evo **43** | Yes — 29 parts each side |
| Live `GET /catalog/evo-reference/…` | **200**, both bundles |
| Compatibility | `primary_aligned` (encoding-only diffs) |
| A9-only gate | No |
| Workspace `evo_supported` | true → **editor-capable** (EVO release column stores null on purpose; DB has no standard catalog to re-read) |
| Personal `raw.evo` | **false** |
| `evo_configuration` | **absent** |
| `parts` / `evoParts` | **empty `{}`** |
| Historical `manualRank` | 4475 (imported history only) |

**Not a missing-catalog bug.** Do not hard-code Senna. Failure class: **personal unlock/config retention + empty parts**, with confirm UX friction.

#### Cohort crosswalk (17 catalog cars, all present in workspace)

| Bucket | Cars |
|---|---|
| `raw.evo === true` | **13** |
| Saved `evo_configuration` | **0** |
| Non-empty equipped `evoParts` | **0** |
| Capable + unlocked + **not** flagged | **Valkyrie, Senna GTR, Lykan** |
| Flagged + A9-gated (collection-capable, **not** editor-capable) | **P1, 911 Carrera RS 3.8** (+ **C11** indexed/gated, unflagged stock 2★) |

**“Golded out / not counted” (accuracy):**

- **Lykan:** 5/5, regulars **12/3 on all four metrics**, EVO-capable, `raw.evo=false`, no equipped EVO parts → gold-max standard without EVO record.
- **All 13 flagged cars:** `raw.evo=true` but **empty `evoParts`** → flags without the part trees that determine tuned accuracy.
- **Senna:** max stars, capable, unflagged, empty parts, historical rank only.

#### Parts accuracy — releases 42 vs 43 (full dump: `evo-parts-full.tsv`, 899 rows)

| Class | Count (approx) | Meaning |
|---|---|---|
| A9-only cars (no ASEC tree) | P1, C11, 911 | Policy-gated; editor blocks reference selection |
| Part-id alias / typo | e.g. BMW `engine_overlaod` (ASEC) vs `engine_overload` (A9); nitro overload2 vs overload6 | Identity mismatch risk |
| Schema (transmission) | Widespread | A9 `accelCurve` vs ASEC `accelTable`+`speedCoeff` |
| ASEC extra `topSpeed.air` only | Many engines | Often encoding-only |
| **Numeric nitro/boost magnitude diffs** | Widespread (Senna included) | **Accuracy-critical** — same part name, different boost scales (e.g. Senna Perfect Nitro accelBoost A9 **955** vs ASEC **150**) |
| Name mismatch | Murcielago `nitroSys_light3` | A9 “Nextspeed - Universal” vs ASEC “Featherlite - Universal” |

**7 / 17** cars are live-compat `incompatible` (full effect tree / primary calculation bundle differs). Senna/Lykan/Camaro/ZR1/Shelby are `primary_aligned` with encoding-only kinds — safer for ASEC-preferred calc, but **operator-selected A9Garage still matters for tuned rank truth**.

Pointers **42/43 unchanged** during audit. No new release acquired/activated.

#### Red “success” footer (confirmed root cause)

`ConfigurationEditor` writes confirm notes into shared `message` and always renders:

`role="alert" className="config-error"` → `--gl-negative` (#ff8585).

Affects “Actual EVO Tuned confirmed…”, stock preset notes, etc. In-panel gold-max summary is fine (`role="status"`). `.config-warn` is used in EVO panels but **has no CSS rule**.

#### Provider labels

Workspace preference radios still say **“Prefer primary/secondary catalog”** while values are `asec` / `a9garage`. Explicit vehicle source radios already say ASEC / A9Garage. Rename preference labels only; preserve stored values + gates + equipped-implies-owned.

### 3) Owned stars vs installed package

Confirmed by read-only path audit at `d022928` ([owned vs upgStar path](c90ed027-602b-4305-99a2-98f9840508f3)).

| Cohort | Count |
|---|---|
| Unlocked | 276 |
| `upgStar < star` | **112** |
| `upgStar === star` | 164 |
| FXX K | **5 / 4**, stock-zero parts, historical rank 3753 |
| Terzo | **6 / 2** |
| One:1 | **2 / 0** |
| Mosler | **3 / 0**, blocked |

**Storage is already correct.** `raw.star` and `raw.upgStar` stay separate through import, Custom Build save (`replaceOwnershipRaw`), PostgreSQL (`owned_stars` / `upgrade_profile`), and hydrate. No load/PUT path silently migrates `upgStar = star`. Parity fails on mismatch. Tests already use Giulia/Kimera `star: 5, upgStar: 4`.

**The defect is calculation + primary UX, not persistence of the pair.**

| Behavior | Detail |
|---|---|
| Draft open | Profile from `raw.upgStar` (missing → Stock `0`, not owned stars) |
| Main-tab presets | `applyPlayerPreset` fills from **stepper owned stars** and sets profile to that star (except Stock→0, Gold-max→max). Clicking a chip at 5★ then save writes `upgStar: 5` |
| Star stepper | Does **not** call `retargetOwnedStars`; raising stars after a 4★ fill can keep `upgStar: 4` (e2e pattern). `retargetOwnedStars` only lists cap conflicts |
| Advanced | Only explicit package control (“Selected reference profile” / Full N★). Easy to miss |
| Estimates / Collection calculated | `profileAt(reference, ownedStars)` — **`draft.profile` / `upgStar` ignored**; a 5★/4★ car is stored correctly then calculated as a 5★ build |
| Null `upgStar` hole | Editor treats as Stock `0`; `resolveSavedBuild` falls back to **owned stars** — first save can persist `0` |
| Other overwrites | Re-import omitting `upgStar`; acquisition review coercing missing upgrade → `0`; acquisition reconcile assigning `upgradeProfile` without revision bump |

So FXX K-style configs **are retained** until a main-tab preset save or acquisition/import write replaces them; meanwhile Collection/estimate math may still show the wrong package endpoint.

### 4) Mosler / metric-specific conflicts

Confirmed by read-only merge re-run on `validation-rc1-276` / `merged_strict` at `d022928` ([Mosler conflict audit](16969bd3-1e40-47d6-b7b9-9f7ed2de35cd)).

**Providers (both cars):** merged (`multi-source`, blocked) vs asec `live-netlify-carSingle-2026-12-09` and a9garage-details `observed-details-v1` (each unblocked alone). Neither car is in `SOURCE_CONFLICT_CAR_IDS`. Class/`max_stars` agree. `evo_supported` false. Missing `rk` (`rank_stages`) on both providers — stock path does **not** need it (`calculateConfiguration` at profile 0 reads `stock_stats` directly).

**How the flag is set:** `catalog-merge.js` nulls disagreeing leaves and sets `calculation_blocked` when any conflict path matches `class|max_stars|stock_stats|max_stats|star_profiles|epic_effects|no_eip_stats` (excluding `cumulative_cost`). `upgrade-effects.js` then fails the **entire** car before the stock branch: `"Conflicting catalog fields require review"`.

#### Mosler Super GT — one blocking leaf

Garage: **3★ owned**, `upgStar` 0, all parts 0, stock confirmation, no EVO/OC.

| Path | ASEC | A9 | Delta |
|---|---:|---:|---:|
| `star_profiles.1.stats.acceleration` | 79.04 | 79.40 | 0.36 |

That is a maxed **1★** profile — not stock and not the owned 3★ package.

**Agreeing (both providers on provenance):**

- `stock_stats`: rank **3944**, top speed **305.093 mph**, accel **78.40**, handling **39.41**, nitro **27.64**
- Full `star_profiles[3]` also agrees (rank 4492…) but is stage-8/common-6/rare-2 — **not** this stock build
- `max_stats`, `no_eip_stats`, other star stats (except the 1★ accel leaf), part patterns, `upgrade_costs` (116 rows, complete)

ASEC/A9-only `preview(..., 0)` each return the identical stock tuple; merged returns all-null solely because of the car-wide flag.

#### Ferrari 12 Cilindri — 23 blocking leaves

Garage: **1★ owned**, stock zeros. Conflicts are handling/nitro (and ranks 1–5); **acceleration and top speed never conflict**. Star 6 rank agrees.

**Agreeing stock leaves:** rank **2265**, top speed **211.266 mph**, accel **73.90**.  
**Disagreeing stock leaves:** handling 48.14 vs 55.63; nitro 51.63 vs 47.64 → merged nulls; `stockStatsPresent` fails. Card capture matching ASEC handling/nitro must **not** silently prefer ASEC on merged.

#### Config-scoped stock gating design (Slice E — no code yet)

Keep `raw.calculation_blocked === true`. Add a **stock-only** reader when profile is explicitly 0, parts confirmed zero, EVO/OC off. Publish one metric only when:

1. Merged `stock_stats.<metric>` is finite (conflict already nulls the leaf).
2. No `conflicts[]` path `stock_stats.<metric>`.
3. `field_provenance` lists both releases.
4. Label: “published stock endpoint, both providers agree” — not verified current, not a star-profile endpoint, not an EIP estimate.

Do not require `rank_stages` or the other four metrics. Do not treat `star_profiles[owned]` as stock. Leave gold-max / no-EIP / selected-profile / estimates / reference rank on the car-level flag.

Under that rule: **Mosler** can expose all five stock metrics; **Ferrari** can expose stock rank/speed/accel only — handling/nitro stay Unknown on `merged_strict` (use explicit `asec_only` / `a9_only` for a full provider-attributed row).

### 5) Collection bars

Design only (previews above). Current-star full target; respect source provenance; no clamp when imported/manual exceeds target; EVO/OC use EVO targets; current-star complete ⇒ full bars even if more stars locked.

---

## Proposed editor (Slice C)

1. Owned stars (must not rewrite package).  
2. Installed package: Stock · 1★…ownedStars · Custom.  
3. Package details when epic inclusion differs.  
4. Individual stages/EIPs.  
5. Performance source + live preview (keep PR #81 Estimated).

Map package ↔ `upgStar` / draft.profile. No silent migration of the 112 mismatches.

## Proposed Collection card (Slice D)

Compact bars: current → current-star target, signed remaining, MPH-first, rank, optional credits. Provenance chip per metric.

---

## Implementation slices (ordered)

| Slice | Scope |
|---|---|
| **A** | Footer success styling (`config-ok` / positive); dual-save copy; UI-path persistence e2e |
| **B** | Rename primary/secondary → ASEC/A9Garage; EVO equipped-parts persist path; Senna/Valkyrie/Lykan unlock workflow **without** new publish; parts-accuracy QA from TSV (unit/schema vs real value); preserve A9 gates |
| **C** | Owned vs package primary selector (promote Advanced profile control); stop main-tab presets from forcing profile=owned stars; make estimates/`resolveSavedBuild` honor installed package when set; unify null-`upgStar` semantics |
| **D** | Collection current-star bars (flagged rollout) |
| **E** | Stock-only metric reader while keeping car-level `calculation_blocked` (Mosler: all five stock; 12 Cilindri: rank/speed/accel only); explicit `asec_only`/`a9_only` for disagreed leaves |

Out of scope: #80, rank-ref publish, personal auto-migration, RC2, global merged_strict weakening, speculative calc changes, PR #81 regression.

---

## Whole-garage snapshot (276)

| Signal | Value |
|---|---|
| Owned ≠ upgStar | 112 (all upg &lt; owned) |
| Stock-zero parts | 119 |
| Regulars complete at owned | 148 |
| Epics incomplete, regulars complete | 8 |
| Current-star full EIP candidates | 140 |
| `raw.evo` true | 13 |
| `evo_configuration` | 0 |
| calculation_blocked | 5 (incl. Mosler, 12 Cilindri) |
| performance_source set (export) | 0 |

Distinguish **missing evidence** (empty evoParts, unset source) from **defects** (red success footer, profile overwrite, over-broad block, ASEC/A9 numeric part diffs).
