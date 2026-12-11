# Star & Blueprint Progression — Design

**Status:** Approved with refinements — implementation in progress  
**Workstream name:** Star & Blueprint Progression (descriptive; report actual GitHub PR number when opened — do not assume #40)  
**Base:** cumulative main `a1c703af35e8633d0379cf3c41b869f90a1b83ee` or later verified main  
**Acceptance surface:** isolated `tw5126` · UI `5191` · API `8791` · PostgreSQL `5556` (never live `5545`)  
**Decision locked:** Option B — manual player blueprint inventory in v1; ASEC + A9Garage supply reference requirements

**Out of band (do not bundle):**
- Local uncommitted Settings Show/Hide password controls (`src/LocalAccountForm.jsx`, `src/style.css`) — preserve on main working tree; never include in this branch/PR
- Administrative forgotten-password recovery — independently incomplete (do not mark complete)

---

## 1. Problem

Collection cards prominently show **Owned / Profile / Max** as three integers. That exposes internal upgrade-profile terminology (`Profile 0`) and hides Asphalt star progression and blueprint (BP) shortfall.

Operators need:

1. Intuitive **star** presentation (filled/unfilled + `owned/max`).
2. **Catalog-derived** incremental BP requirements from already-acquired ASEC and A9Garage data.
3. **Manual** recording of personal BP inventory (unknown ≠ zero).
4. Derived next-star / to-max shortfall, filters, and sorts — without inventing balances or auto-starring.

---

## 2. Audit summary (evidence)

Audited read-only against main + tw5126 workspace on `5556` and private acquired catalogs. No live mutation.

### 2.1 Ownership / stars (300/300)

| Field | Source | Coverage |
|---|---|---|
| Owned stars | A9 ownership export → `car.raw.star` | 300/300 |
| Upgrade profile | export → `car.raw.upgStar` | 300/300 (0 = stock) |
| Max stars | catalog match → `car.maxStars` | 300/300; agrees with matched catalogs |
| Locked | `car.raw.locked` | 24 locked · 276 unlocked |

**Cohort:** 226 unlocked at max stars · **50 unlocked below max** · **24 locked** → primary inventory review cohort **74**.

Profile differs from owned on 135 cars; 90 profiles are stock; none exceed owned. Locked cars still carry 2–5 owned stars — stars ≠ unlocked.

### 2.2 Blueprint schedules already acquired

| Source | Fields | Retention today | Garage match |
|---|---|---|---|
| **A9Garage lite** | packed `[7]=bp_string`, `[8]=bp_total` → adapter `raw_lite.bp_string` / `bp_total` | Kept on adapter row; **dropped by catalog merge** | 296/300 (all except 4 ASEC-only identities) |
| **A9Garage details** | `bp_patterns.{unlock,star2…star6}` (+ exp_* ignored for BP) | Adapter historically drops structured BP from merged catalog path | Aligns with lite on matched cars |
| **ASEC JSON** | `bp_patterns` under `raw_provider` (+ normalized cohort) | Kept on adapter; **dropped by merge allowlist** | 277 schedules; covers all **276 unlocked**; not the 24 locked |
| **Tracker captures** | `BPS :` then schedule line e.g. `35 / 18 / 24 / 36 (113)` | Display parser does **not** persist BPS; layout breaks same-line regex | 276 unlocked have lines; 24 locked have no capture |

**Merge allowlist** (`src/catalog-merge.js`) currently:  
`class, max_stars, stock_stats, max_stats, evo_supported, star_profiles, no_eip_stats, epic_effects, rank_effects, upgrade_costs, upgrade_costs_complete, evo_parts` — **no blueprint schedule fields**.

### 2.3 Schedule semantics

Catalog BP numbers are **incremental transition costs**, not cumulative thresholds and not player inventory.

Example Camaro LT: `5 / 12 / 30 (47)` → unlock 5, 1→2 costs 12, 2→3 costs 30; cumulative thresholds would be 5 / 17 / 47.

Across matched A9 lite∪details: string slots agree with `bp_patterns`; numeric sum agrees with `bp_total` (296/296). ASEC∪A9 agree on 272 overlapping garage cars.

**Completeness for the 300 ownership records (union ASEC∪A9):**

| Transition | Populated where applicable |
|---|---|
| Unlock | 300/300 |
| →2★ | 300/300 |
| →3★ | 300/300 |
| →4★ | 281/281 (cars with max≥4) |
| →5★ | 209/209 |
| →6★ | 118/118 |

Tiers above a car’s max are not “missing.”

### 2.4 Key unlock vs key ownership

- A9 lite uses literal **`KEY`** in the unlock slot (74 of 75 zero-unlock cases among the 300, including all 24 locked).
- Details often encode `unlock: 0` for key cars — **0 is not free unlock** when lite says `KEY`.
- Bentley Mulliner Batur: ASEC `unlock: 0`, no A9 lite row, blank tracker first slot → key requirement **inferred**, disclose as unresolved.
- **Player key possession:** not present on any of the 300 records.

### 2.5 Player BP inventory

**0/300** observed balances. Ownership export has no BP field. Normalized `owned_vehicles` / `configuration_revisions` have no BP columns. Catalog totals must **never** backfill personal inventory.

### 2.6 Ford GT conflict (transition-level)

| Observation | Unlock | →2 | →3 | →4 | Total |
|---|---|---|---|---|---|
| A9 lite | 30 | 18 | 24 | 36 | 108 |
| A9 details `bp_patterns` | 30 | 18 | 24 | 36 | 108 |
| ASEC `bp_patterns` | 30 | 18 | 24 | 36 | 108 |
| Tracker capture (`BPS` line) | **35** | 18 | 24 | 36 | **113** |

**Only the unlock slot disagrees.** A9 and ASEC agreement is **not** independent corroboration (A9Garage credits ASEC). Strict-merged policy must **retain all three** and mark unlock as conflict / review — do not silently prefer 108.

Ford GT on tw5126 is already **4/4 stars** (maxed); conflict still matters for catalog honesty and any re-import.

---

## 3. Goals / non-goals

### Goals

- Retain and normalize blueprint schedules from existing ASEC + A9Garage acquisitions into explicit star transitions.
- Respect catalog policy (ASEC-only / A9-only / strict merged) with conflict disclosure.
- Manual optional player BP inventory + separate optional key ownership; unknown ≠ zero.
- Compact Collection star + BP progression UI; Upgrade reference secondary; Profile 0 → **Stock**.
- Filters/sorts for progression cohort; compose with class / EVO / search / rank.
- Blueprint-only edits must not invalidate performance observations.

### Non-goals (v1)

- New live acquisition crawls or artwork redistribution.
- Auto star-up when BP ≥ requirement.
- Speculative balances or treating unknown as 0.
- Equating max stars with gold-max, fully installed upgrades, or EVO.
- DDL / migration 005 / live claim / bundling password-recovery or Show/Hide password PR.
- Performance / EIP / credit solvers (already separate).

---

## 4. Reference catalog model

### 4.1 Normalized schedule shape (per car, per source + reconciled view)

```ts
/** Incremental BP costs. null = not applicable above max; undefined/missing = unknown. */
type BlueprintSchedule = {
  maxStars: number; // 1..6 from catalog
  unlock: { kind: 'bp'; cost: number } | { kind: 'key' } | { kind: 'unknown' };
  /** cost to go from (star) to (star+1); index star in 1..5 */
  transitions: Partial<Record<2 | 3 | 4 | 5 | 6, number | null>>;
  totalBp: number | null; // sum of numeric BP costs only; null if incomplete
  raw: {
    a9?: { bp_string?: string; bp_total?: number; bp_patterns?: object };
    asec?: { bp_patterns?: object };
    tracker?: { scheduleText?: string; total?: number };
  };
  conflicts: Array<{ path: string; values: unknown; sources: string[] }>;
  provenance: { sources: string[]; releaseIds?: string[] };
};
```

Parsing rules:

- Lite `KEY` → `unlock.kind = 'key'` (not cost 0).
- Details/ASEC `unlock: 0` **with** lite `KEY` → key.
- Details/ASEC `unlock: 0` **without** KEY evidence → unresolved (`unknown`), not free.
- `starN: null` above maxStars → not applicable.
- Tracker schedule observation stored under `raw.tracker` only; never overwrites catalog silently.

### 4.2 Merge / policy

Extend merge allowlist with structured blueprint fields, e.g. `blueprint_schedule` (normalized) plus retention of provider raw under provider-specific views.

| Policy | Behavior |
|---|---|
| ASEC-only | Use ASEC schedule when valid; else unknown |
| A9Garage-only | Use A9 lite∪details (lite KEY wins over details 0) |
| Strict merged | Equal numeric transitions → accept; any disagreement → keep both, mark `conflicts`, calculation for that transition = unknown |
| Missing | Unknown, **not** zero |
| Tracker | Side observation for disclosure / review; not an automatic winner |

**Partial conflicts (Ford GT rule):** A disagreement on **one** transition must **not** blank agreeing transitions. Ford GT unlock conflict (catalog 30 vs tracker 35) leaves →2/→3/→4 (18/24/36) usable. Only the conflicting path is unknown/review; others remain available for next-star math when they are the next step.

**Readiness blocking:** conflicting or unknown **next** transition ⇒ next-star shortfall unknown (not ready). Conflicting **later** transitions ⇒ withhold **total-to-max** even if next is known. Never treat ASEC∩A9 agreement as independent verification.

**Coverage reporting (report separately in acceptance):**
1. Source availability (which sources present per car).
2. Complete schedule coverage (all applicable transitions known from at least one policy-selected source).
3. Conflict-free coverage (no unresolved conflicts on applicable transitions).
4. Unresolved transition counts (by path: unlock / starN).

### 4.3 Adapter / merge / **saved-catalog refresh** (implementation intent)

Fixing adapters for *future* acquisition alone is **insufficient**.

1. Promote A9 lite `bp_string`/`bp_total` and details `bp_patterns` into a structured schedule on A9 catalog rows.  
2. Keep ASEC `bp_patterns` on ASEC rows (already in `raw_provider`).  
3. Add `blueprint_schedule` (or equivalent) to merge allowlist with conflict paths.  
4. Optionally parse tracker BPS lines into observational `raw.tracker` — never silent overwrite.  
5. Reuse private acquired catalogs — no new scrape for v1 coverage of the 300.  
6. **Controlled reference refresh / compatible release upgrade** so **existing saved workspace catalogs** (`state.catalog`, `catalogViews`) actually receive retained BP fields.  
7. Refresh must **preserve** existing performance/cost candidates and their **release provenance** — do **not** blindly restamp `quickCandidate` (or equivalent) against a new catalog release when only blueprint schedules were added.

---

## 5. Player inventory model (Option B)

### 5.1 JSONB structured inventory (v1 — no DDL)

```ts
car.blueprintInventory = {
  /** null = unknown; 0 = explicitly zero; never infer from catalog */
  balance: number | null,
  /** Star level observed when this balance was recorded */
  observedStars: number | null,
  /** ISO timestamp */
  recordedAt: string | null,
  /** Operator/manual provenance */
  provenance: 'operator_manual',
  /** Tri-state key ownership: null unknown, true/false recorded */
  keyOwned: boolean | null,
  note?: string,
};
```

- Absent object or `balance: null` ⇒ **unknown** (never sort/ready as zero).
- Never initialize from catalog totals.
- Do **not** auto-increase owned stars, unlock a vehicle, or consume inventory.
- Editing inventory alone does **not** change `raw.star`, `raw.upgStar`, parts, observations, or confirmation kinds.

### 5.2 Inventory semantics (calculation contract)

**v1 definition:** `balance` is the operator-recorded **current in-game blueprint wallet** for that car.

**Carry-forward validation gate:** Do **not** treat total-to-max shortfall as supported until carry-forward (unused BP remains after starring up) is validated. Until validated:

- Support **next-star** shortfall / ready when inputs justify it.
- **Withhold** total-to-max calculations (return unknown / unsupported), even if summing incremental costs looks tempting.

GarageLedger never auto-decrements balance on star change.

**Compatibility when owned stars or unlock status change:**

- Compare current `raw.star` / locked state to `blueprintInventory.observedStars` (and unlock context).
- If stars/unlock diverged since recording ⇒ inventory is **stale/incompatible** — do **not** silently reuse the obsolete balance for ready/shortfall; show “re-record inventory” / treat as unknown for calculations until the operator confirms or updates.
- Operator may explicitly re-affirm or edit to refresh `observedStars` + `recordedAt`.

**Readiness — distinguish two flags:**

| Flag | Meaning |
|---|---|
| `bpReady` | Next BP cost known ∧ balance compatible ∧ `balance >= nextCost` ∧ not at max |
| `keyUnlockReady` | Unlock requires key ∧ `keyOwned === true` (separate from BP) |
| `readyToStarUp` | Unlocked car ready for next star via BP (`bpReady` ∧ unlocked ∧ …) |
| `readyToUnlock` | Locked car: unlock path satisfied (BP unlock cost met **or** key path with `keyUnlockReady`) — **never** imply unlock from BP alone when `unlock.kind === 'key'` |

### 5.3 Persistence / round-trip (mandatory)

JSONB-only is acceptable **only if** `blueprintInventory` survives every supported round trip:

- PostgreSQL save/reload  
- JSON export/import  
- Backup/restoration  
- Account workspace loading  
- Ownership re-import (preserve if present; never invent)  
- Configuration editing  
- Catalog refresh (BP schedule upgrade must not strip inventory)  
- Normalized dual-storage modes  

**Normalized guard:** If normalized-only mode cannot preserve the field through projection/reconstruction, **document and fail closed / warn** — never silently drop while pretending full compatibility. Prefer stashing in `legacy_payload` for dual/normalized writes when columns do not exist. **No DDL** in this workstream.

---

## 6. Progression engine (pure module)

New pure module (planned): `src/blueprint-progression.js`

Inputs: car, catalog schedule (policy-selected), inventory.  
Outputs: stars display model, next/to-max shortfall, ready flags, sort keys with explicit nulls for unknown.

Sorting rules:

- Unknown shortfall / unknown progress sorts **last** (never as 0).
- `readyToStarUp === false` when any input unknown.
- Do not use rank, profile, or owned stars to infer balance.

---

## 7. Collection card redesign

Replace primary Owned/Profile/Max strip with compact progression:

```
★★☆☆  2/4
Next 3★  23/60 BP · 37 short
Upgrade reference · Stock
```

States:

| State | Card |
|---|---|
| Below max, inventory known, not ready | shortfall text |
| Ready to star up | distinct “Ready” chip (not auto action) |
| Max stars | “Maximum stars reached” · no fake BP shortfall |
| Inventory unknown | “BP balance unknown” (not 0/N) |
| Requirement unknown/conflict | “BP requirement review” |
| Locked / key | lock + key disclosure; not ready without keyOwned |

**Upgrade reference:** map `upgStar === 0` → label **Stock**; otherwise `Profile {n}` or `n★ reference` — secondary, smaller than stars.

Preserve existing performance metrics, garage-rank disclosure, EVO chip, confirmation badges. Comfortable + compact densities both required. Avoid a second large technical block — one compact progression row + optional one-line shortfall.

Wireframe reference: operator mock “Blueprint progression” (2/4 ★, inventory 23, next 23/60, 37 more, to-max 112) — Collection card is a **compressed** form of that editor section.

---

## 8. Editor workflow

Integrated vehicle editor gains a **Blueprint progression** section:

- Star display + owned/max (ownership editing stays separate).
- Recorded blueprint inventory (integer ≥ 0 or clear → unknown) with `observedStars` stamped from current owned stars on save.
- Key owned tri-state where unlock is key/unknown.
- Read-only per-transition schedule + provenance + conflict callouts (Ford GT unlock).
- Next-star figures when justified; total-to-max only if carry-forward validated (otherwise withheld).

**Bulk inventory (lightweight, in scope if practical):** prioritize entry for the **50** unlocked below-max and **24** locked records.

**Locked-vehicle progression view:** dedicated filter/view so the **24 locked** records are reachable for inventory/key editing **without** changing unlock status.

Saving inventory: workspace persistence revision may increment; **must not** invalidate compatible performance candidates or tracker observations; **must not** clear confirmations; **no fake revision restamping** of candidates. Configuration/performance freshness stays independent of unrelated inventory edits.

Changing **owned stars** / unlock: run inventory compatibility assessment (§5.2); existing profile-cap / candidate rules still apply on the star path only.

---

## 9. Filters and sorting

| Filter | Definition |
|---|---|
| Maximum stars | owned ≥ max (both known) |
| Below maximum stars | owned < max · unlocked |
| Ready to star up | `readyToStarUp` (BP path) only |
| Unknown inventory | balance unknown or incompatible |
| Locked / key-required progression | locked and/or unlock.kind === 'key' (accessible view) |

| Sort | Notes |
|---|---|
| Next-star shortfall | ascending; unknown last |
| Total-to-max shortfall | only when supported; else exclude / unknown last |
| Closest to next star | progress; unknown last |

Compose with class, EVO, search, garage-rank. Unknown never ready; distinguish **BP-ready** vs **key/unlock-ready** in UI copy.

---

## 10. Evidence freshness / revisions

| Edit | Observations | Candidates | Confirmation | Rank |
|---|---|---|---|---|
| BP inventory / keyOwned only | unchanged | unchanged | unchanged | unchanged |
| Owned stars change | existing compatibility / stale rules | existing | unchanged unless product already ties them | unchanged |
| Upgrade profile change | existing | existing | existing | — |
| Catalog BP retention refresh | N/A (reference) | may refresh calculated candidates only via existing catalog release path | — | — |

Workspace `revision` still increments on save. Fingerprint audits for “no evidence mutation” in acceptance tests should allow `blueprintInventory` while asserting raw performance fields / candidates unchanged for inventory-only edits.

Export/import and Backup JSON must round-trip `blueprintInventory`.

---

## 11. Approaches considered

| Approach | Pros | Cons |
|---|---|---|
| A. Catalog-only UI, no inventory | Fast | Cannot compute remaining/ready |
| **B. Manual inventory + catalog requirements (chosen)** | Matches operator workflow; reuses acquired schedules | Requires editor + unknown-honest UI |
| C. Scrape player BP from tracker | Attractive | No evidence schedules≠inventory; parser gaps |

Recommended architecture: pure progression module + catalog schedule retention + JSONB inventory + compact card/editor.

---

## 12. Security / ops constraints

- Isolated tw5126 only for acceptance.
- No live migration 005, permanent account, live credentials, personal-garage claim.
- Preserve live revisions **4 / 9 / 1**, verified backups, PostgreSQL **5545**, Auction ETL **5544**, RC1, Colima.
- No unauthorized asset redistribution; no speculative balances; no EVO/EIP performance solver in this workstream.
- GitGuardian reported independently (queued ≠ pass).

---

## 13. Acceptance criteria (when implemented)

**Baseline reconfirm (tw5126):** 300 records · 276 unlocked · 24 locked · 226 unlocked at max · 50 unlocked below max · 0 personal BP balances · 13 EVO · 227 pending confirmations · ASEC-only Auto 227 exact + 49 tracker.

1. Structured BP schedules under ASEC-only / A9-only / strict merged; Ford GT unlock discrepancy retained; agreeing transitions usable; coverage metrics reported separately.  
2. Saved catalogs receive BP via controlled refresh without blindly restamping performance/cost candidates.  
3. Cards: stars + compact progression; Stock for profile 0; max ≠ gold-max/EVO; class colors / rank / EVO preserved.  
4. Inventory structured record; unknown vs 0; compatibility on star change; no auto star/unlock/consume; to-max withheld until carry-forward validated.  
5. Locked progression view; filters/sorts; BP-ready ≠ key-ready.  
6. Round-trips preserve inventory; normalized limitation guarded. Inventory-only edits do not invalidate compatible candidates/observations.  
7. Synthetic/isolated test inventory restored afterward; Collection + editor screenshots including locked + Stock.  
8. Unit + build + PostgreSQL + Playwright green. Password Show/Hide and forgotten-password **not** in this PR. No DDL. Open PR; **do not merge** until reviewed.

---

## 14. Open items (non-blocking for design approval)

1. Confirm in-game wallet carry-forward vs consume with a live starring experiment on one non-critical car (operator).  
2. Whether tracker BPS should appear as a third conflict source in Collection UI or only in catalog review.  
3. Exact placement: progression block on Comfortable cards vs Compact one-liner density.  
4. Normalized dual-write strategy timing (legacy_payload vs approved migration).

---

## 15. Spec self-review

- No TBD left for core Option B behavior; open items are operator validations.  
- Merge omission, Ford GT unlock-only conflict, and 0/300 inventory are explicit.  
- Password workstream explicitly excluded.  
- No DDL required for JSONB v1; normalized gap documented.  
- Scope is one workstream: catalog retention + inventory + card/editor + filters — suitable for one implementation plan with sequenced tasks.
