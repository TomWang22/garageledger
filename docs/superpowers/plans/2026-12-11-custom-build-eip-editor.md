# Custom Build & EIP Editor (Workstream G) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Evolve Collection Edit into the primary player-oriented Custom Build sheet where installed EIP counts and observed performance are independently editable, with current-star vs gold-max cost targets (installable vs future slots), while preserving Advanced Configuration and failing closed without validated per-EIP effects.

**Architecture:** New focused modules for presets, observation freshness, dual costs, and optional equal-increment estimates; wire into `ConfigurationEditor.jsx` as primary UX with Advanced retained. Confirm via parts-only or parts+draft-stats paths that never clobber `manualRank`, never assume unknown parts are installed, and never auto-verify. Estimates OFF by default; withheld without same-star compatible endpoints. Experimental EIP evidence reuses `effect-evidence` patterns privately.

**Tech Stack:** Vite/React, existing configuration/evidence modules, Node test runner, Playwright on isolated 5191/8791/5556.

**Spec:** `docs/superpowers/specs/2026-12-11-custom-build-eip-editor-design.md`  
**Audit:** `docs/superpowers/specs/2026-12-11-eip-effect-reference-audit.md`

## Global Constraints

- Branch from verified main (`fff81cb` or later): `feat/custom-build-eip-editor`. Report **actual** GitHub PR number when opened.
- Workstream **G only** — do not modify Collection toolbar (C), artwork (D), Compare (E), or Analytics (F) beyond Edit entry wiring.
- Acceptance: isolated **5191 / 8791 / 5556** only. Never live **5545** or Auction ETL **5544**.
- **Credential freeze:** tw5126 UUID `fdd44f8b-123a-4997-b455-e47e9743ed88`; `password_changed_at` `2026-12-11T09:34:55.687Z` — no rotate/reset/CLI recovery against tw5126; mutation tests use disposable accounts only.
- Preserve live revisions **4 / 9 / 1**, verified backups, RC1, Colima.
- No DDL / live migration 005 / personal-garage claim.
- No speculative rank solver; no equal-EIP increments as verified truth; no auto-`verified` on manual stats.
- GitGuardian reported independently (queued ≠ pass).
- Open PR after acceptance; **do not merge** until reviewed.

## Baseline (reconfirm on 5556 before PR)

300 ownership · 276 unlocked · 24 locked · 226 at max · 50 below · 13 EVO · 227 pending · 0 operator-confirmed · BP inventory preserved · tw5126 freeze fingerprint match.

## File map

| File | Responsibility |
|---|---|
| `src/custom-build-presets.js` (new) | Player presets: stock, regulars_maxed_current, maxed_custom_eip, fully_upgraded_current, gold_max; profile change must not discard recorded parts |
| `src/custom-build-observation.js` (new) | Observation draft prefill, freshness/incompatibility flags, source disclosure |
| `src/custom-build-costs.js` (new) | Dual targets; currently installable vs future slots; no double-count; unknown → not exact |
| `src/custom-build-estimate.js` (new) | Optional equal-increment estimate OFF by default; same-star compatibility gates; no rank; no invented mid-star no_eip |
| `src/eip-observation.js` (new) | Private experimental before/after schema validate helpers |
| `src/configuration-editor.js` | Wire new presets into `presetDraft` / `presetOptions`; keep legacy kinds working |
| `src/ConfigurationEditor.jsx` | Player UI: presets, EIP panel, observed editors, comparison, dual costs, Advanced |
| `src/model.js` | Confirm helper for parts + draft observation without verifying or clobbering `manualRank` |
| `src/style.css` | Installed vs missing EIP colors; Custom Build layout |
| `tools/eip_effect_coverage_audit.mjs` (new) | Report epic_effects coverage by car/attr/star from a catalog path |
| `tests/custom-build-*.test.js` (new) | Presets, observation, costs, estimate, evidence schema |
| `e2e/custom-build-eip.spec.js` (new) | Playwright sheet flows on disposable data / offline fixture |

---

### Task 1: Player presets and star-specific limits

**Files:**
- Create: `src/custom-build-presets.js`
- Modify: `src/configuration-editor.js` (export/bridge `presetDraft` kinds)
- Test: `tests/custom-build-presets.test.js`

**Interfaces:**
- Produces: `PLAYER_PRESET_KINDS`, `playerPresetOptions(car, reference, draftProfile)`, `applyPlayerPreset(kind, {car, reference, profile})` → `{ok, draft, reason?}`
- Consumes: existing `slotLimits`, `validateDraft`, `draftFromCar`, star profile helpers

- [ ] **Step 1: Write failing tests** for Kimera @5 (epic 2/attr), Jaguar @3 (TS/Nitro 1, Acc/Hand 0), Camaro (all epic 0 → N/A), Lotus @5 (1/2/2/1), gold-max gated when owned &lt; max, custom-EIP leaves unknown epic blank when `parts` empty.

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import {applyPlayerPreset} from '../src/custom-build-presets.js';

test('jaguar at 3 stars: asymmetric EIP in maxed_custom_eip when filling full slots', () => {
  const {ok, draft} = applyPlayerPreset('maxed_custom_eip', {car: jaguar3KnownParts, reference: jaguarRef, profile: 3});
  assert.equal(ok, true);
  // regulars maxed; epic limits asymmetric — Acc/Hand N/A → 0 when explicitly completing custom to full available
  assert.equal(draft.parts.top_speed.stage > 0, true);
});

test('limitsAtStar never sums cumulative caps across stars', () => {
  const at3 = limitsAtStar(jaguarRef, 3);
  const at4 = limitsAtStar(jaguarRef, 4);
  assert.equal(at3.top_speed.epic, 1);
  assert.equal(at4.top_speed.epic, 2);
  assert.notEqual(at3.top_speed.epic + at4.top_speed.epic, at4.top_speed.epic);
});

test('custom EIP preserves unknown when parts empty', () => {
  const {draft} = applyPlayerPreset('maxed_custom_eip', {car: emptyPartsCar, reference: kimeraRef, profile: 5});
  assert.equal(draft.parts.top_speed.epic, null);
  assert.equal(draft.parts.top_speed.stage, 12); // regulars filled
});
```

- [ ] **Step 2: Run tests — expect FAIL** (module missing)

Run: `node --test tests/custom-build-presets.test.js`

- [ ] **Step 3: Implement** `applyPlayerPreset` mapping:

| Kind | Behavior |
|---|---|
| `stock` | delegate existing stock |
| `regulars_maxed_current` | stage/common/rare through owned; epic preserved if recorded else unknown |
| `maxed_custom_eip` | regulars through owned; epic null if unknown else clamp to per-attr limits (never hardcode 2/3) |
| `fully_upgraded_current` | regulars through owned; epic 0 |
| `gold_max` | existing gold_max gate (owned must be max) |

Also test: changing draft profile updates limits only and **does not** clear recorded installed parts; never sum cumulative caps across stars; empty `parts` is unknown not installed.

- [ ] **Step 4: Run tests — expect PASS**

- [ ] **Step 5: Commit** `feat(custom-build): player presets and current-star limits`

---

### Task 2: Dual observation draft + freshness

**Files:**
- Create: `src/custom-build-observation.js`
- Modify: `src/model.js` (add `confirmCustomBuild({state, carId, partsDraft, observationDraft, mode})`)
- Test: `tests/custom-build-observation.test.js`

**Interfaces:**
- Produces: `prefillObservationDraft(car)`, `markFreshnessRequired(obsDraft)`, `observationSourceLabel(car)`, `confirmCustomBuild(...)`
- `mode`: `'parts_only' | 'parts_and_stats'`
- Observation save status: always `'draft'` when stats written; never `'verified'`

- [ ] **Step 1: Failing tests**

```js
test('parts-only save stales current and keeps manualRank', () => {
  const next = confirmCustomBuild({state, carId, partsDraft, observationDraft, mode: 'parts_only'});
  const car = next.cars.find(c => c.raw.carId === carId);
  assert.equal(car.raw.manualRank, 3064);
  assert.equal(car.current.status, 'stale');
  assert.deepEqual(car.current.data.rank, priorRank); // not overwritten
});

test('parts_and_stats requires freshnessConfirmed', () => {
  assert.throws(() => confirmCustomBuild({..., mode: 'parts_and_stats', observationDraft: {...obs, freshnessConfirmed: false}}));
});

test('parts_and_stats writes draft not verified', () => {
  const car = confirmCustomBuild({..., mode: 'parts_and_stats', observationDraft: {...obs, freshnessConfirmed: true}}).cars.find(...);
  assert.equal(car.current.status, 'draft');
});
```

- [ ] **Step 2: Run — expect FAIL**

- [ ] **Step 3: Implement** prefill (current → tracker → manualRank) + confirm paths using existing `updateParts` / `save` primitives without clobbering import fields

- [ ] **Step 4: Run — expect PASS**

- [ ] **Step 5: Commit** `feat(custom-build): independent observation draft and confirm modes`

---

### Task 3: Dual cost targets

**Files:**
- Create: `src/custom-build-costs.js`
- Test: `tests/custom-build-costs.test.js`

**Interfaces:**
- Produces: `customBuildRemaining(carParts, reference, {target: 'current_stars' | 'gold_max', ownedStars})` → `{credits, parts: {common,rare,epic}, futureParts?, complete, disclosure}`

- [ ] **Step 1: Failing tests** — current_stars = currently installable only (`required_stars ≤ owned`); gold_max separates future slots; no double-count of cumulative caps; incomplete schedule or unknown installed → `credits: null` + disclosure (never falsely exact)

- [ ] **Step 2–4: Implement via existing upgrade_costs rows filtered by `required_stars` and slot vs installed; PASS**

- [ ] **Step 5: Commit** `feat(custom-build): current-star vs gold-max cost targets`

---

### Task 4: Interpolation estimate helper (off by default)

**Files:**
- Create: `src/custom-build-estimate.js`
- Test: `tests/custom-build-estimate.test.js`

**Interfaces:**
- Produces: `estimateCustomBuildStats({reference, ownedStars, installedEpics, enabled})` → `{ok, attributes: {attr: {estimatedStat, estimatedMissingGain, estimatedPerEip}}, label, reason?}`
- Formula: `noEip + (fullEip − noEip) × installed/slots`; missing gain = `fullEip − estimated`; per-eip = `(fullEip − noEip)/slots`
- Label: equal-increment assumption (unvalidated); **OFF** unless `enabled === true`
- Gates: same vehicle/source/release/star/regular baseline; no EVO/OC mix; nonzero slots; both endpoints; **never invent mid-star no_eip**; **no rank estimates**

- [ ] **Step 1: Failing tests** — Kimera @5★ TS estimate with 1/2 installed; Manifesto withheld; estimate at 4★ withheld without same-star no_eip; disabled → ok withheld; never returns rank

- [ ] **Step 2–4: Implement; never set validated flags; PASS**

- [ ] **Step 5: Commit** `feat(custom-build): optional equal-increment EIP estimate helper`

---

### Task 5: ConfigurationEditor UI

**Files:**
- Modify: `src/ConfigurationEditor.jsx`, `src/style.css`
- Optionally thin wrappers: `src/CustomBuildEipPanel.jsx`, `src/CustomBuildPerformancePanel.jsx` if JSX grows unwieldy
- Test: extend `tests/configuration-editor.test.js` + DOM tests if helpers exist

**Interfaces:**
- Consumes: Tasks 1–4 exports; existing `previewConfiguration`, `comparisonColumns`

- [ ] **Step 1: Failing Playwright or component test** asserting preset button labels and Save parts only vs Save parts + confirmed stats

- [ ] **Step 2: Implement UI** as **primary** Edit experience per wireframe — presets (including Regular upgrades maxed), EIP installed/missing colors + overall completion, observed editors + reconfirm checkbox, expandable **Reference details**, dual costs with future-slot disclosure, Advanced 4×4 preserved

- [ ] **Step 3: Ensure** EIP/parts edits never overwrite observation inputs; estimate toggle OFF by default; estimates never replace observed/exact/verified; no rank estimate UI

- [ ] **Step 4: Unit + targeted e2e green**

- [ ] **Step 5: Commit** `feat(custom-build): player Custom Build sheet UI`

---

### Task 6: Experimental EIP observation schema + coverage tool

**Files:**
- Create: `src/eip-observation.js`
- Create: `tools/eip_effect_coverage_audit.mjs`
- Test: `tests/eip-observation.test.js`

**Interfaces:**
- Produces: `validateEipObservation(record)` → `{ok, errors[]}`; schema id `garageledger.eip_observation.v1`
- Tool prints JSON summary: cars with epic_effects, validated stat/rank counts (expect 0 on current private cohort)

- [ ] **Step 1: Failing validation tests** (missing attestation, bad attribute, eip_after &lt; 0)

- [ ] **Step 2–4: Implement validate + CLI audit against `private/asec-cohort-normalized.json`; PASS**

- [ ] **Step 5: Commit** `feat(custom-build): experimental EIP observation schema and coverage audit CLI`

---

### Task 7: Acceptance, freeze, screenshots, PR

Fixtures / browser coverage must include: Kimera (2 EIP/attr), asymmetric mid-star, EIP below max, zero EIP slots, unknown limits/missing endpoints, partial and full custom builds, independent observed edits, parts-only confirm, parts+observation confirm, freshness after config change, current-star vs gold-max costs, estimates OFF by default, estimates withheld without compatibility, cancel without mutation, save/reload and export/import persistence. Disposable fixtures only for mutation.

- [ ] **Step 1:** Full `npm test`, `npm run build`, PostgreSQL integration, Playwright

- [ ] **Step 2:** Reconfirm baseline + tw5126 freeze (read-only; no recovery CLI)

- [ ] **Step 3:** Actual screenshots — Custom Build, Advanced, asymmetric mid-star, observed-stat editing, missing EIP visualization, optional estimate mode (desktop + mobile as feasible)

- [ ] **Step 4:** Commit sanitized design/plan docs on the feature branch; open GitHub PR; report **actual** PR number; **do not merge**

- [ ] **Step 5:** Report CI + GitGuardian independently

---

## Spec coverage check

| Spec section | Task |
|---|---|
| Cumulative per-star limits; no cross-star sum; no hardcoded 2/3; profile ≠ discard parts | Task 1 |
| Player presets incl. regulars maxed + custom EIP; unknown ≠ installed | Task 1 + 5 |
| Independent observed performance + freshness + evidence policies | Task 2 + 5 |
| Optional equal-increment estimate gates; no rank; no invented mid-star no_eip | Task 4 + 5 |
| Expandable reference details; observed gap ≠ missing EIP gain | Task 5 |
| Dual costs; installable vs future; unknown not exact | Task 3 + 5 |
| Reuse effect-evidence; private; no auto-promotion | Task 6 |
| Acceptance matrix + freeze + PR | Task 7 |

## Execution handoff

Plan complete and saved to `docs/superpowers/plans/2026-12-11-custom-build-eip-editor.md`.

**Two execution options (after operator review of the design/audit):**

1. **Subagent-Driven (recommended)** — fresh subagent per task, review between tasks  
2. **Inline Execution** — execute in-session with executing-plans checkpoints  

Which approach?
