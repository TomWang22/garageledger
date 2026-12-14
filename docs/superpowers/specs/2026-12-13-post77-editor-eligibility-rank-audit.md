# Post-#77 audit: EVO eligibility UI, component friction, below-max rank/stats

**Status:** Audit + proposed boundaries only (stop before broad production calculation changes)  
**Base:** cumulative main `6d5c8cd`  
**Roster:** tw5126 personal workspace (read-only export) — 300 cars / **276 unlocked** / 359 catalog keys  
**Evidence:** `docs/superpowers/specs/2026-12-13-pr78-garage-coverage.json`, `…-pr78-incorrect-evo-ui-vehicles.json`  
**Freeze:** pointers 42/43, tw5126, Manual Shelby, 5191/8791/5556, 5545/5544 untouched

---

## Executive verdict

| Area | Root cause | Scope |
|------|------------|--------|
| **A** Non-EVO cars show Standard/EVO Tuned | `ActiveConfigurationSection` mounts whenever `evoEditorEnabled()` is true — **no per-car capability gate** | **Authorized narrow fix** |
| **B** Components unavailable until provider pick | By design: `selectedBundle` requires explicit `reference_selection.provider`. Bundles **do** load (Shelby ASEC+A9, 5 categories each on 42/43). Friction + no workspace preferred provider | **Authorized narrow fix** (+ optional preference) |
| **C–E** Devel-like blank configured rank/stats | Absolute rank needs `rk` **or** max-star no-EIP baseline; mid-star withholds with `missing_rk` + `baseline_unavailable` even when `pr` + same-star full endpoint exist. Relative EIP rank is computable but nulled on withhold. Same-star `no_eip_stats` unpublished → 0/partial EIP configured stats stay Unknown | **Needs design approval** before engine changes |
| **E** Devel 345.1 top speed | Catalog field is already `top_speed_mph` at 5★ full-EIP (**345.11**). Magnitude matches game S-class MPH after normalize (not a latent km/h identity). No blanket conversion indicated | Report only |

---

## A — EVO eligibility UI

### Current predicate (bug)

```696:724:src/ConfigurationEditor.jsx
{evoUiEnabled ? (
  <ActiveConfigurationSection … />
) : null}
```

`evoUiEnabled = evoEditorEnabled()` → frozen `EVO_PRODUCT_GATE.editor === true` for **every** car.

`catalogCapable` / `historicalRawEvo` / `gatedA9Only` are **labels only** — they do not hide the radios.

### Garage-wide incorrect exposure (unlocked)

| Metric | Count |
|--------|------:|
| Incorrectly exposes EVO Tuned controls | **259 / 276** |
| Cohort `evo_supported === true` (expected capable) | **14** |
| Cohort `false` | 261 |
| Cohort unknown | 1 (Mercedes-Benz C11) |
| Historical `raw.evo` | 13 |
| Historical unresolved (flag, cohort ≠ true, no saved EVO config) | **2** (McLaren P1, Porsche 911 Carrera RS 3.8 — both A9-only gated) |
| A9-only gated P1 / Porsche / C11 | 3 (policies preserved) |

**Bentley Continental GT3:** `cohort_evo=false`, no historical flag, no saved EVO config → **incorrect UI** (matches operator screenshot).

**Kimera EVO37:** name contains “EVO” but cohort is **false** — correctly treated as non-capable by catalog; still incorrectly shows ActiveConfiguration today (name never used — good).

**Full vehicle list:** `docs/superpowers/specs/2026-12-13-pr78-incorrect-evo-ui-vehicles.json` (259 rows).

### Capability seed asymmetry (related)

`evoCapabilitySeed` ORs indexed **A9 bundle presence** into capability (`ConfigurationEditor.jsx:228–231`). For gated A9-only cars, retained Lab catalogs can seed `catalog_capability: true` while `reconcileEligibility` correctly keeps capability false. ActiveConfiguration still shows regardless.

### Expected predicate (proposed narrow fix — authorized)

Show ActiveConfiguration only when:

1. **EVO-capable:** cohort `evo_supported === true`, **or** usable non-gated ASEC/A9 bundle; **or**
2. **Historical / saved reconciliation:** `raw.evo === true` or saved `evo_configuration` — show section with explicit unresolved copy, **without** claiming catalog capability; **or**
3. Else (**confirmed non-EVO**): **hide** ActiveConfiguration and all EVO editor chrome.

Never promote capability from vehicle names, `raw.evo` alone, or gated A9-only bundle retention.

Preserve P1/Porsche/C11 `allow_reference_selection === false` gates.

---

## B — EVO reference / component loading

### Reproduction (Shelby 4★, releases 42/43)

Live `GET /catalog/evo-reference/ford-shelby-gt350r` (8791):

| Provider | Categories with choices |
|----------|-------------------------|
| ASEC (42) | engine 4, drivetrain 5, nitroSys 7, nitroGainSys 7, specialPack 6 |
| A9Garage (43) | same counts |
| Compatibility | `primary_aligned` (encoding differs; explicit provider required) |

**No lazy-load failure of part lists once a provider is selected and the row is fetched.** Operator friction is:

1. Gold-max collapse works (#77).
2. Component editor stays empty until **explicit** provider radio selection (`selectedBundle` null → “Select a compatible reference provider…”).
3. Dual-provider cars always require a click even when preference could default safely for **new** drafts.

### Proposed narrow UX (authorized)

| Change | Rule |
|--------|------|
| Workspace preferred EVO provider | Optional `asec` \| `a9garage` preference in workspace prefs (localStorage / existing pref pattern). Applies only when **no** saved `reference_selection.provider`. |
| Saved selection precedence | Existing personal `evo_configuration.reference_selection` always wins. |
| Single-provider cars | Auto-select the only available non-gated provider into the **draft** (still Cancel-discardable; not a silent catalog switch). |
| Dual-provider | Prefer workspace preference if set and available; else keep explicit pick. Never merge bundles. Keep conflict/compatibility disclosure. |
| After resolution | Show five selectors + effect summaries immediately (already implemented once bundle present). |

Preserve #77 actual-equipment ownership semantics (`equipEvoComponentActual` only when confirmed).

---

## C — Non-max-star EIP rank (Devel-class)

### Operator numbers vs catalog

| Item | Evidence |
|------|----------|
| Owned / max | 5 / 6 |
| EIP caps at 5★ | 2 / 2 / 2 / 2 |
| `pr` epic units | **7, 22, 10, 14** (matches screenshot Rank/EIP) |
| Remaining if 0 installed | **2×(7+22+10+14) = 106** |
| 5★ full-EIP rank endpoint | **5038** (`star_profiles[5].stats.rank`) |
| Max-star no-EIP rank | **5043** (must **not** be used as 5★ baseline) |
| Gold-max rank | **5255** |
| Same-star `no_eip_stats` | **Absent** for all 50 below-max unlocked cars |
| `rank_stages` (`rk`) | **Absent** for all 50 below-max cars |
| `pr` present | 45 / 50 below-max |

**Saved tw5126 Devel parts** currently have `epic: 2` on all attributes (relative remaining **0** on disk). Operator screenshot reflects a **draft with 0 installed EIPs** — relative math still holds for that draft.

### Engine withhold path

`calculateReferenceRank` (`src/reference-rank.js`):

- Full path needs `rk` + `pr` + stock.
- Soft fallback needs `pr` + **`noEipBaselineRank` (max-star only)** + regulars maxed.
- Mid-star → `missing_rk` + `baseline_unavailable` → `withheld()` nulls **predicted, remaining, per_eip, installed_rank**.

So relative EIP rank is **data-available** but **UI-unavailable**.

### Approaches for absolute / relative rank (choose before coding)

**Approach 1 — Soft relative strip (recommended first)**  
When absolute withheld solely for `missing_rk` / `baseline_unavailable`, still emit `per_eip`, `remaining_rank` (epic remaining × `pr`), and Rank/EIP units if `pr` + caps + installed known. Do **not** invent absolute configured rank. Reuse `additiveRankComponents` / existing tables. Lowest risk; matches “do not withhold relative rank because unrelated baseline missing.”

**Approach 2 — Same-star full-endpoint minus missing EIP `pr`**  
When regulars maxed at owned stars **S**, `star_profiles[S].stats.rank` known, and `pr` known:  
`configured_rank = full[S] − Σ (cap−installed)×pr_epic`.  
Implies identity with unpublished same-star no-EIP + installed×pr. Requires explicit acceptance that A9 within-star EIP steps are additive in `pr` (already used at max-star baseline path). **Do not** use 6★ gold-max or max no-EIP as 5★ baseline.

**Approach 3 — Deferred `rk` enrichment**  
Ingest `rank_stages` from already-acquired A9 rank payloads (read-only preview first). Unlocks full additive path garage-wide. No new arithmetic model; larger catalog/ops surface.

**Recommendation:** ship **Approach 1** with A/B UI fixes; gate **Approach 2** behind explicit operator approval after this audit; keep **Approach 3** as enrichment preview (no auto personal refresh).

---

## D — Attribute effects / configured stats

`buildPerformanceRows` / `estimateCustomBuildStats`:

| Draft EIP state below max | Configured stat today |
|---------------------------|------------------------|
| Full (= cap) | Can promote owned-star full-EIP endpoint |
| Zero | Needs same-star `no_eip_stats` → **Unknown** (`missing_same_star_no_eip`) |
| Partial | Estimate needs same-star no-EIP → **Unknown** |

Per-EIP **rank** units already exist in `rank_reference` / `pr` independently of configured stats.

Proposed presentation (after Approach 1 ± 2):

For each attribute: installed/available · configured stat (exact endpoint / estimated / unknown) · owned-star full target · stat remaining · rank gained · rank remaining · EIP cost remaining · provenance. Unknown metrics stay independent (do not blank siblings).

Equal-share estimate only when same-star no-EIP **and** full endpoints exist; label **Estimated**. Never invent stat effects from rank contributions alone.

---

## E — Units (Devel 345.1)

| Source | Value |
|--------|------:|
| `star_profiles[5].stats.top_speed_mph` | **345.109…** |
| `max_stats.top_speed_mph` | 345.793… |
| `stock_stats.top_speed_mph` | 342.997… |
| Max `no_eip_stats.top_speed_mph` | 345.296… |

Fields are already MPH-named after provider normalize. Shelby gold-max **186.35 mph** matches 299.9 km/h ground × conversion. Devel ~345 mph ≈ 555 km/h is consistent with A9 S-class game magnitudes — **not** evidence of double conversion or km/h shown as mph. No blanket conversion; keep canonical MPH storage + formatters.

---

## F — Whole-garage coverage (unlocked)

| Measure | Result |
|---------|--------|
| Correct EVO editor visibility (today) | **17 / 276** would keep controls (14 capable + historical/gated edge); **259 incorrectly shown** |
| Compatible owned-star full targets | 49 / 50 below-max have `star_profiles[owned].stats` |
| Complete `rk` | **0 / 50** below-max |
| Complete `pr` | **45 / 50** below-max |
| Absolute calculated rank below-max | **0 / 50** |
| Relative EIP rank computable from saved parts | **45 / 50** (many 0 because epics already filled) |
| Same-star no-EIP endpoints | **0 / 50** |
| Exact per-EIP **stat** effects (`rank_validated` / validated effects) | Essentially none in personal catalog |
| Estimated per-EIP stats | Blocked below max without same-star no-EIP |
| Unit conflicts flagged | None proven for Devel MPH fields |

### Read-only enrichment preview (no mutation)

Existing acquired A9 rank / star-profile material can improve:

1. **`rank_stages` ingest** → Approach 3 absolute rank for most cars with `pr`.
2. **Same-star `no_eip_stats`** if present in unused provider payloads → unlock 0-EIP configured stats + estimates.
3. Do **not** auto-refresh personal catalog or promote `rank_validated`.

---

## G — Implementation boundaries

### PR-sized slice 1 (authorized now — narrow)

1. Per-car ActiveConfiguration visibility predicate (§A).  
2. Provider friction: single-provider draft auto-select; optional workspace preferred provider; saved selection precedence (§B).  
3. Acceptance: Bentley (no EVO chrome), Shelby (provider→components), P1/Porsche/C11 gates unchanged.

### PR-sized slice 2 (after operator approval of this audit)

1. Approach 1 soft relative rank strip.  
2. Optional Approach 2 same-star subtractive absolute rank (Devel acceptance case).  
3. Configured-stat independence: never blank rank remaining when only absolute baseline missing.  
4. Acceptance matrix: Bentley · Shelby · Kimera max partial EIP · Devel 5/6 zero EIP · asymmetric slot limits · missing-reference cars.

### Out of scope / freezes

No automated personal enrichment, auto component install, provider silent switch, bundle merge, `rank_validated` promotion, RC2, cutover, pointer changes, or touching 5545/5544/Colima/sealed backups.

---

## Mandatory future acceptance examples

| Case | Expectation |
|------|-------------|
| Non-EVO Bentley | Standard editor only |
| EVO Shelby 4★ / 42·43 | Preferred or explicit provider → all 5 category selectors populated |
| Kimera max-star partial EIP | Existing max-star baseline+pr path remains green |
| Devel 5/6 zero EIP | Relative remaining **106**; optional absolute via Approach 2 → **4932** if approved |
| Asymmetric owned-star caps | Per-attribute remaining independent |
| Missing reference | Withhold only affected metrics |

---

## Approaches summary (C) — pick before coding

| # | Idea | Pros | Cons |
|---|------|------|------|
| 1 | Soft relative EIP rank on withhold | Small; matches operator ask; reuses `pr` | No absolute configured rank |
| 2 | Same-star full − missing×pr | Absolute rank without `rk` | New identity assumption; needs approval |
| 3 | Ingest `rk` | Canonical additive engine | Enrichment/ops; not UI-only |

**Recommend:** approve Slice 1 (A+B) immediately; approve Approach 1 (±2) as Slice 2 after review of this doc.
