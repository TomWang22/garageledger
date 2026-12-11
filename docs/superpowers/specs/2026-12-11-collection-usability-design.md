# Collection usability — Design (audit + proposal)

**Status:** Design **approved** (2026-12-11). Implementation plan: `docs/superpowers/plans/2026-12-11-collection-usability.md`.
**GitHub PR:** expected **#39** (after merged GitHub **#38** Home/nav).
**Branch:** `feat/pr39-collection-usability`
**Base:** cumulative main `e6a6ced`.
**Acceptance surface:** isolated `tw5126` · UI `5191` · API `8791` · Postgres `5556` (never live `5545`).

**Independent of:** administrative password recovery / admin reset (**never opened**; **not complete**).

**GitGuardian (independent):** product CI reported separately; GitGuardian remains **queued / no conclusion** unless a completed result is obtained.

### Locked decisions (approval)
- Compare: `auto_vs_auto` is the **universal** initial default when no saved compare preference exists (not only zero-verified garages). Explicit mode persists across reload/navigation.
- Collection: dedicated garage-rank precedence (verified → imported manual → installed calc → exact reference → estimate → unknown); default **Garage rank descending**; **All** defaults to class grouping D/C/B/A/S with rank desc within; missing last both ways; deterministic name+id ties; prefs persist.
- Freshness: a stale imported observation must not automatically override a **newer supported current** rank when existing freshness/provenance is available — do not invent timestamps.
- EVO v1: `raw.evo === true` only; label recorded/import, not personally confirmed.
- Layout: centered Home; functional pages use available width; sticky offsets; preserve focus rings.
- Investment: wording/presentation only.

---

## 1. PR numbering reconciliation

| Planned name (docs) | Actual GitHub | State |
|---|---|---|
| PR #32–#37 auth/landing/overview stack | #32–#37 | Merged |
| Planned “PR #39” authenticated Home + nav | **GitHub #38** | **Merged** `e6a6ced` (`2026-12-11T06:13:42Z`) |
| Planned “PR #38” password recovery | *(never opened)* | **Not implemented** — keep independently tracked |
| **This Collection usability workstream** | **Next GitHub PR → treat as #39** | Design only |

**Cumulative main SHA:** `e6a6cedf2c36b3d22a3f9d8898550b0130554e39`
**Product CI on merge:** workflow `checks` run `48726654515` — **success** (unit, build, PG integration, Playwright).
**Live guard (reconfirmed during audit):** `personal-garage=4` · `validation-rc1-276=9` · `local=1` · no `public.accounts` on 5545.

Roadmap language going forward should prefer **GitHub PR numbers**, with a one-line note that merged GitHub #38 was the Home/nav workstream formerly planned as “PR #39”.

---

## 2. Audit — Collection rank sorting (today)

**Implementation:** `src/collection-page.js` `sortCollectionCars` + `CollectionPage.jsx` `SORTS`.

| Sort key (UI) | Behavior today | Gaps vs request |
|---|---|---|
| Garage order | Stable import/list order | — |
| Name | `raw.car` localeCompare | OK |
| Class | Class order then name | Not “group by class then rank within” |
| Rank | Ascending only via `resolveCollectionStats(...).stats.rank`; missing → `+Infinity` (last in ASC only) | No DESC; no gold-max rank; no speed/accel/handling/nitro; no owned stars; no source disclosure; ASC/DESC missing-last rule incomplete for DESC |

**Evidence coupling today:** “Rank” sorts the **active Collection display-mode resolution** (Auto/Calculated/Tracker/Verified/Stock/Gold-max). It does **not**:

- Prefer imported `raw.manualRank` when Auto shows a performance-only candidate without rank.
- Expose which source produced the sorted value.
- Offer gold-max reference rank as its own key.
- Sort by individual performance metrics or owned stars (`raw.star`).

Class filter (All/D/C/B/A/S in `main.jsx`) runs **before** Collection sort on the filtered list — composition works for name/class/rank ASC, but there is no “All → group by class, sort by rank inside group” mode.

---

## 3. Proposed evidence-aware garage-rank policy

### 3.1 Sort keys to add/extend

Primary select (direction toggle or paired options):

1. **Garage rank ↓ / ↑** — evidence-aware display rank (below).
2. **Gold-max reference rank ↓ / ↑** — catalog gold-max preview rank only; label source `gold_max_reference`.
3. **Name A–Z / Z–A**.
4. **Top speed / Acceleration / Handling / Nitro** ↓/↑ — from the **same display-mode resolution** as Collection cards (never invent).
5. **Owned stars** ↓/↑ — `raw.star` (import observation), disclosed as owned-stars not performance.

Optional secondary: **Group by class** checkbox (default off). When on and class filter is All: stable class order D→S→Unknown, then apply the primary key within each class. When a single class is filtered, grouping is a no-op.

**Missing values:** always sort **last in both directions** (use signed sentinel: missing → after all numbers for ASC and DESC).

### 3.2 Garage-rank source precedence (recommended)

Resolve one numeric rank + one source label per car (do **not** blend sources into one number):

| Priority | Source | When usable |
|---:|---|---|
| 1 | `verified_current` | Complete verified `current` with numeric `rank` |
| 2 | `imported_manual_rank` | `raw.manualRank` is a finite number (**not** treated as verified performance) |
| 3 | `installed_calculation` / `exact_reference_endpoint` | Compatible calculated candidate class from existing `configuration-evidence` / Auto path that includes rank |
| 4 | `reference_estimate` | Reference-profile estimate rank only when display mode would show it; disclose incomplete install |
| 5 | *(missing)* | No honest rank — sort last |

**Explicit non-equivalence:** manual rank ≠ verified rank ≠ reference endpoint rank. UI must show a compact source chip on the card (and optionally in the sort control helper text), e.g. `Rank 3699 · imported`.

**Tracker cards:** tracker display never invents rank from position (existing rule). Tracker mode does not promote positional rank into garage-rank priority 1–4 unless a separate imported manual rank exists.

**Gold-max sort key** is independent and never fills garage-rank priority.

### 3.3 Approaches considered

| Approach | Pros | Cons |
|---|---|---|
| **A. Sort only Auto resolution.rank** | Minimal code | Hides manualRank when Auto is performance-only; weak disclosure |
| **B. Dedicated garage-rank resolver (recommended)** | Honest precedence; works across modes; testable | Slightly more API surface |
| **C. Separate “Imported rank” vs “Display rank” menus** | Very explicit | Heavier UI; operators asked for one garage-rank control |

**Recommendation:** **B**.

---

## 4. Audit — Actual EVO installation (tw5126 @ 5556)

Queried authenticated `GET /workspace` for `account:fdd44f8b-123a-4997-b455-e47e9743ed88` (revision **1**, 300 cars / **276** unlocked).

### 4.1 Distinctions (code + data)

| State | Definition used in audit | Count (unlocked) |
|---|---|---:|
| **EVO supported** | Catalog `evo_supported` (or equivalent) true | **14** |
| **EVO recorded installed** | Import flag `raw.evo === true` | **13** |
| **EVO parts recorded** | Non-empty string values in `evoParts` | **0** |
| **EVO operator-confirmed** | Dedicated confirmation provenance on car | **0** (no confirmation object present) |
| **Overclock only** | `raw.oc && !raw.evo` | **0** |
| **EVO unknown** | Not supported and not recorded | remainder |

**Independently verified current configurations:** **0** (`status === 'verified'` with current observation).

### 4.2 Recorded EVO-installed vehicles (`raw.evo === true`)

All have `status: missing`, empty `evoParts`, and are **not** operator-confirmed:

1. Acura 2017 NSX (`acura-2017-nsx`) · C · manualRank 3699
2. BMW 3.0 CSL Hommage (`bmw-3-0-csl-hommage`) · C · 2526
3. Bugatti Chiron (`bugatti-chiron`) · S
4. Chevrolet Camaro LT (`chevrolet-camaro-lt`) · D · 2046
5. Chevrolet Corvette ZR1 (`chevrolet-corvette-zr1`) · A
6. Ferrari Enzo Ferrari (`ferrari-enzo-ferrari`) · B
7. Ferrari SF90 Stradale (`ferrari-sf90-stradale`) · S · 4895
8. Ford Shelby GT350R (`ford-shelby-gt350r`) · D · 3048
9. Italdesign Zerouno (`italdesign-zerouno`) · B · 3845
10. Lamborghini Centenario (`lamborghini-centenario`) · S
11. Lamborghini Murcielago LP 640 Roadster (`lamborghini-murcielago-lp-640-roadster`) · B
12. McLaren P1 (`mclaren-p1`) · A
13. Porsche 911 Carrera RS 3.8 (`porsche-911-carrera-rs-3-8`) · D · 2939

**Filter rule for v1 (recommended):** “EVO installed” = `raw.evo === true` only.
Do **not** include cars merely because `evo_supported`, gold-max, or manualRank exists.
Badge may show substates: `Installed (import)` vs `Parts recorded` vs `Operator-confirmed` when those exist later.

Keep EVO/OC performance calculations **fail-closed** (existing `upgrade-effects` / config helpers).

---

## 5. Collection filter wireframe

```
┌ Collection toolbar ──────────────────────────────────────────────────────┐
│ [Auto|Calculated|Tracker|Verified|Stock|Gold-max]  Catalog ▾  Sort ▾ [↓↑] │
│ [ ] Group by class     Density [Comfortable|Compact]                     │
│ Class: [All][D][C][B][A][S][Unknown]     Search ………………                    │
│ [ EVO installed (13) ]   ← prominent toggle; count from current filter   │
└──────────────────────────────────────────────────────────────────────────┘
│ 42 cars · Auto · ASEC-only · sorted Garage rank ↓ · source disclosed     │
│ ┌──────────────┐ ┌──────────────┐ ┌──────────────┐                       │
│ │ [EVO] badge  │ │              │ │              │                       │
│ │ artwork/silh │ │              │ │              │                       │
│ │ Rank 3699    │ │              │ │              │                       │
│ │ · imported   │ │              │ │              │                       │
│ └──────────────┘ └──────────────┘ └──────────────┘                       │
```

Compose: **class ∩ search ∩ EVO toggle**, then **sort** (with optional class grouping).

---

## 6. Layout investigation

### 6.1 Reproduced / measured (1440×900, isolated UI)

| Finding | Evidence |
|---|---|
| Home content width capped | `.authenticated-home { max-width: 1120px }` → ~320px side gutters at 1440 |
| Collection unused right | Grid ~1354px in 1440 main (~86px) — milder than Home; large **card interior** empty space dominates perception |
| Sticky nav | `.app-topnav { position: sticky; top: 0; z-index: 30 }` |
| H1 obscured at rest | At `scrollY=0`, measured `h1Top=144` > `navBottom=65` → **not obscured** when notice absent / scrolled to top |
| Operator “heading under nav” | Likely **scroll + sticky nav** and/or **quota notice** stacking under sticky bar without `scroll-margin-top` / scroll restoration to account for nav height |

### 6.2 Design response

1. **Home:** keep centered ≤1120–1200px feature hub (brand composition).
2. **Functional workspaces** (Collection, Compare, Investment, Analytics tables): allow **full `app-main` width** (remove accidental max-width; tighten card minmax / compact density defaults if needed).
3. **Sticky offset:** add `scroll-padding-top` on `html`/`app-main` ≈ nav height; ensure route changes scroll to top **below** sticky nav; keep notice in document flow (not `position:fixed`) unless paired with offset.
4. **Collection cards:** reduce empty silhouette budget in compact density; keep focus rings.
5. **Do not** remove accessible keyboard focus indicators.

Audit screenshots: `/Users/tom/GarageLedger-Backups/pr40-collection-audit/` (gitignored operator path).

---

## 7. Compare — verified-only default

**Today:** default mode `current_vs_current` (“Current vs current (verified only)”).
**tw5126 reality:** **0** independently verified current configurations → Compare is empty/unusable by default.

### Recommendation

| Item | Proposal |
|---|---|
| New mode | `auto_vs_auto` — **Auto best-available evidence** using existing `resolveCollectionStats(..., {mode:'Auto'})` per vehicle |
| Labels | Each card/column shows explicit source (`Verified` / `Installed calc` / `Exact reference` / `Tracker` / `Estimate` / `Unavailable`) |
| Default | **Universal** initial default = Auto for all accounts without a saved compare preference (including garages that have verified vehicles) |
| Persistence | Explicitly selected mode persists across reload and navigation (`localStorage` UI pref) |
| Guardrails | No fabricated metrics; deltas across mixed sources allowed only with disclosure they are not independently verified in-game differences; never combine unrelated metric sources into one fabricated profile; manual rank separate from calculated performance rank; unknown/unavailable stay null |

### Approaches

1. **Universal Auto default + persist preference (approved).**
2. ~~Zero-verified-only Auto default~~ — rejected.
3. Verified default + empty-state CTA — rejected.

---

## 8. Investment presentation (wording / charts only)

Audit notes from `Workspaces.jsx` Investment UI:

- “Pending · acceptance tooling” vs “Confirmed by you” can read as if acceptance-prepared configs were operator-confirmed.
- Prefer labels: **Acceptance-prepared (tooling)** vs **Operator-confirmed**.
- Compact credit notation (e.g. `1.2M`) with full exact amount in `title`/detail — **display only**.
- Any installed-vs-remaining chart must use the **same vehicle cohort and denominator** (document cohort in caption).
- **No** change to cost accounting / solvers in this PR.

---

## 9. Out of scope

- Live 005 / bootstrap / permanent account / live password / personal-garage claim
- Schema migration for prefs
- Administrative password recovery
- Unauthorized artwork acquisition
- Speculative EVO/EIP performance solver
- Changing underlying investment math

---

## 10. Approval checklist

- [ ] GitHub numbering: next Collection PR tracked as **#39**; password recovery remains open/unstarted
- [ ] Garage-rank precedence (**§3.2**) accepted
- [ ] EVO filter = `raw.evo` only for v1; badge discloses import vs confirmed
- [ ] Layout: Home stays centered; functional pages widen; sticky scroll-padding
- [ ] Compare default → Auto best-available evidence
- [ ] Investment label polish only
- [ ] Explicit go-ahead to execute implementation plan

---

## 11. Spec self-review

- No placeholders left for required counts (EVO **13**, verified **0**).
- No silent equivalence of rank sources.
- Scope limited to Collection usability + related Compare/Investment presentation; Home hub not redesigned.
- Constraints preserved (5556 only; fail-closed EVO calc).
