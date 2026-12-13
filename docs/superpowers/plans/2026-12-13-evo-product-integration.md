# EVO Product Integration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task after operator approval of Phase 1 readiness. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fully integrate EVO configuration through one production evaluator and `resolveSavedBuild`, so Collection, Compare, Investment, Home, and Analytics share the same Standard / EVO Tuned results — not a standalone calculator.

**Architecture:** Promote validated `tools/evo-research/evaluate.js` rules into `src/` behind explicit availability/reason codes; acquire normalized EVO references from authorized ASEC/A9 sources without committing raw provider JSON; model personal capability/unlock/owned/equipped/active config separately from `raw.evo`; keep performance-source taxonomy (`calculated`/`imported`/`manual`) independent of Standard vs EVO Tuned; feed all workspaces via `resolveSavedBuild` only.

**Tech Stack:** Existing Node/React GarageLedger modules, catalog merge/publish pipeline, disposable PG 5556, Playwright on 5191/8791, offline evaluator regressions.

## Global Constraints

- Cumulative main baseline: `eb70753` (PR #62 research merged). Do not reopen #60/#61/#63 product behavior except as regression gates.
- Preserve tw5126 credentials/identity, working copy, imports, observations, Manual, ownership, standard parts, BP inventory, artwork.
- Isolated stack only: UI 5191 / API 8791 / PG 5556. Never mutate 5545 / 5544. Preserve Colima, RC1, research `de8f2b5`, sealed backups.
- No automatic catalog refresh; no operator workspace mutation; no credential changes; no `rank_validated`; no RC2; no permanent cutover.
- One catalog source per evaluation — never average ASEC+A9. Gate unresolved interactions.
- Boolean `raw.evo` ≠ equipped parts. Unknown ≠ unowned. Stock ≠ unknown slot.
- Raw provider JSON stays outside the public repo unless explicitly permitted.
- Do not merge a PR that exposes incomplete or misleading EVO calculation UX.

**Readiness companion:** `docs/superpowers/specs/2026-12-13-evo-product-integration-readiness.md`

---

## File / module map (intended)

| Area | New / primary files | Responsibility |
|---|---|---|
| Acquisition | `tools/` ingest helpers + normalized writer (exact paths TBD in Stage A) | Fetch authorized ASEC/A9 EVO; normalize; provenance; conflict records |
| Normalized catalog | Schema under catalog publish / `evo_parts` population | Stable vehicle id, eligibility, stock, components, archetypes, costs |
| Personal model | e.g. `src/evo-configuration.js` | Capability / flag / unlock / owned / equipped / active / unknown |
| Production evaluator | e.g. `src/evo-evaluate.js` (promoted from research) | Gold-max + components → tuned bars, deltas, reasons, provenance |
| Saved-build | `src/saved-build-resolution.js` | Call evaluator when active EVO + compatible; else withhold with reason |
| Taxonomy | `src/collection-source-taxonomy.js` + exhaustive consumers | New source ids only after full switch coverage |
| Editor | `ConfigurationEditor.jsx` / panels | Source-first + Standard/EVO + Tuning section |
| Workspaces | Collection / Compare / Investment / Home / Analytics | Consume resolver only |

---

## Stage A — Catalog acquisition and normalized reference schema

**PR theme:** EVO reference acquisition (read-only enrichment preview).  
**Must not ship:** editor, personal apply, Collection EVO ranks.

- [x] **A1.** Document authorized source URLs, cohort redistribution attestation status, and local raw-cache policy (outside repo).
- [x] **A2.** Define normalized schema: vehicle identity (`car_id` + `asec_id` + source), eligibility, gold-max stock block, categories, component ids/names/descriptions, signed effects, weight, archetypes, rank contributions, ticket/eip costs, prerequisites (none published today — encode absence), provenance/version.
- [x] **A3.** Implement acquisition for the **14** ASEC `{id}_evo.json` cars + optional A9 Lab path; unit tests on Shelby field retention vs research tables.
- [x] **A4.** Record P1 / Porsche / C11 as **explicit conflicts** (A9 present, ASEC absent, cohort false); do not flip `evo_supported` without operator policy.
- [x] **A5.** Record Murciélago / Valkyrie / Chiron / SF90 cross-source splits as unsupported blended configs.
- [x] **A6.** Produce **read-only** personal catalog enrichment preview for the recorded EVO cohort; do not apply to operator workspace.
- [x] **A7.** Wire into existing merge allow-list (`evo_parts`) without breaking non-EVO merge; conflict → null / blocked calc flags as designed.
- [x] **A8.** CI: unit + no `src/` consumer yet importing production evaluator.

**Exit:** Normalized fixtures/tests green; preview artifact reviewed; no personal mutation.

**Stage A delivery note:** `docs/superpowers/specs/2026-12-13-evo-stage-a-delivery.md`  
**Modules:** `src/evo-reference.js`, `tools/evo-acquire.mjs`, `tools/evo-enrichment-preview.mjs`  
**Private artifacts:** `$HOME/GarageLedger-Backups/evo-reference/` (mode 600; not in git)

---

## Stage B — Personal configuration model + production evaluator

**PR theme:** Config model + `src` evaluator.  
**Must not ship:** Collection Auto EVO ranks for incomplete configs; full editor.

- [x] **B1.** TDD personal model distinguishing: catalog capability, imported flag, unlock, owned components, equipped components, active Standard vs EVO, unknown/incomplete.
- [x] **B2.** Preserve `raw.evo` + legacy `evoParts`; no silent free-text → catalog id mapping; unknown ownership ≠ unowned; stock selectable and distinct from unknown.
- [x] **B3.** Require compatible gold-max standard configuration for calculable EVO; reconciliation action when flag set but gold-max parts missing — no auto-install-all.
- [x] **B4.** Promote evaluator to `src/` (API compatible with research); keep ordinary EIP/rank engines separate.
- [x] **B5.** Mandatory tests: Shelby Cast Iron + Heavyweight DT → 2698 / Heavy / 51.97; reject 2898 / 58.97; recorded upstream cases from #62; missing slot withhold; out_of_range modes; side-stat skip (C11 steer).
- [x] **B6.** Gate A9-only cars behind per-vehicle policy default gated (not blanket enable).
- [x] **B7.** Integration: disposable schema round-trip of new personal fields without touching tw5126.

**Exit:** Evaluator + model green; still no misleading Collection numbers.

**Stage B modules:** `src/evo-configuration.js`, `src/evo-evaluate-core.js`, `src/evo-evaluate.js`, reference selection/policy extensions in `src/evo-reference.js`  
**Architecture note:** `docs/superpowers/specs/2026-12-13-evo-catalog-publication-architecture.md`

---

## Stage C — Editor + shared saved-build resolver

**PR theme:** Player-facing EVO tuning + single arithmetic path.  
**Must not ship:** Incomplete cross-workspace surfaces.

- [ ] **C1.** Keep performance-source-first chooser; add independent Standard / EVO Tuned selector where capable.
- [ ] **C2.** EVO Tuning section/tab: five categories, catalog choices with signed effects, ownership vs equipped, stock vs unknown, original vs tuned side-by-side (TS/accel/handling/nitro/rank/weight/archetype + extras), green/red/neutral deltas; weight signed but not moralized.
- [ ] **C3.** Show reason codes when calculation unavailable; preserve EVO selections when switching to Standard; Manual/Imported allowed for unsupported EVO; no ordinary observation attestation.
- [ ] **C4.** `resolveSavedBuild`: active compatible Standard → existing path; active compatible EVO → production evaluator; unknown/incomplete → withhold (not silent gold-max); fingerprint equipped ids + catalog version.
- [ ] **C5.** Update `collection-source-taxonomy` and **every** exhaustive performance-source / display-mode switch before new identifiers; verify rank = sort = disclosure.
- [ ] **C6.** Unit + component tests for Cancel, revert, source-only matrix (#63), Kimera #58 paths still non-EVO.

**Exit:** Editor save/restore + resolver agreement in unit tests.

---

## Stage D — Cross-workspace integration + acceptance

**PR theme:** End-to-end product acceptance.

- [ ] **D1.** Collection: Standard/EVO indicator; effective stats/rank; baseline vs tuned; unknown disclosed.
- [ ] **D2.** Compare: baseline vs tuned; signed deltas; provenance; existing estimate behavior.
- [ ] **D3.** Investment: separate standard remaining vs EVO acquisition; count only known unowned required components; unknown cost → incomplete; separate currencies; no “buy every part” assumption.
- [ ] **D4.** Home / Analytics: recognize EVO calculated sources; distinguish capability / unlock / equipped / calculable; no verification promotion.
- [ ] **D5.** Playwright disposable workflow (operator Phase 8 Shelby path) on 5191/8791/5556; zero pageerror/route-error; Standard switch preserves EVO config; PG reload restores source + equipped.
- [ ] **D6.** Regression battery: unknown imported EVO; legacy free-text; partial ownership; stock vs unknown; invalid archetype/weight; missing baseline; conflicting refs; P1/Porsche gated; Cancel; account isolation; non-EVO EIP; Kimera #58; #59 routes; #60–63 source-only.
- [ ] **D7.** Units, build, disposable PG, Playwright, visual desktop/mobile, product CI, GitGuardian, independent review.

**Exit:** Operator acceptance of integrated EVO system.

---

## Immediate next action (after operator approval)

1. Operator reviews readiness + this plan (and optional Stage A enrichment preview scope).
2. Open Stage **A** branch from `eb70753`.
3. No production wiring until Stage A review passes redistribution/eligibility decisions for P1/Porsche/C11.
