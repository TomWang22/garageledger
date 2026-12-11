# Star & Blueprint Progression Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Retain ASEC/A9Garage blueprint schedules (including into saved catalogs via controlled refresh), add structured JSONB player BP inventory, and replace Collection Owned/Profile/Max prominence with star + next-star BP progression — without auto-starring, DDL, or bundling password work.

**Architecture:** Pure schedule normalize + merge retention + **compatible catalog refresh** that does not restamp performance candidates; pure progression engine with inventory compatibility + carry-forward gate on to-max; JSONB `blueprintInventory`; compact Collection/editor UI; locked progression view; filters/sorts with unknown-last.

**Tech Stack:** Vite/React, Node test runner, workspace JSONB on PostgreSQL 5556, Playwright on 5191/8791.

**Spec:** `docs/superpowers/specs/2026-12-11-star-blueprint-progression-design.md` (approved with refinements)

## Global Constraints

- Base main `a1c703a` or later verified main; descriptive branch `feat/star-blueprint-progression`; report **actual** GitHub PR number when opened (do **not** assume #40).
- Clean worktree/branch — **exclude** Settings Show/Hide password WIP (`LocalAccountForm.jsx` / password-reveal CSS).
- Forgotten-password recovery remains independently incomplete.
- Acceptance only on isolated tw5126 · 5191 / 8791 / 5556 — never live 5545.
- No live migration 005, permanent account, live credentials, personal-garage claim.
- Preserve live revisions 4/9/1, verified backups, 5545, Auction ETL 5544, RC1, Colima.
- No speculative BP balances; no unauthorized artwork; no EVO/EIP performance solver.
- No DDL; JSONB v1 only. Guard normalized dual-store if it cannot preserve inventory.
- Carry-forward unverified ⇒ next-star calcs only; withhold total-to-max.
- Partial conflicts: retain Ford GT unlock discrepancy without blanking agreeing transitions.
- Catalog refresh must deliver BP into **saved** catalogs without blindly restamping candidates.
- GitGuardian reported independently (queued ≠ pass).
- Open PR after acceptance; **do not merge** until reviewed.
- Restore synthetic test inventory afterward.

## Baseline (tw5126 reconfirm)

300 records · 276 unlocked · 24 locked · 226 unlocked at max · 50 unlocked below max · 0 personal BP · 13 EVO · 227 pending confirmations · ASEC-only Auto 227 exact + 49 tracker.

## File map

| File | Responsibility |
|---|---|
| `src/blueprint-schedule.js` | Parse/reconcile schedules; partial conflicts; coverage helpers |
| `src/blueprint-progression.js` | Inventory compatibility, next-star, withheld to-max, bpReady vs keyReady |
| `src/blueprint-inventory.js` | Structured inventory record helpers / stale detection |
| `src/a9-lite.js` / `src/a9-details.js` / `src/asec-json.js` | Emit schedules |
| `src/catalog-merge.js` | Allowlist + transition-level conflicts |
| `src/catalog-blueprint-refresh.js` (or extend refresh path) | Controlled BP field upgrade for saved catalogs; no candidate restamp |
| `src/VehicleIdentity.jsx` / `src/VehicleCard.jsx` | Stars + compact progression; Stock |
| `src/collection-page.js` / `src/CollectionPage.jsx` | Filters/sorts + locked progression view |
| Editor / bulk inventory | Manual + lightweight bulk for 50+24 |
| `server/personal-store.mjs` | Preserve via legacy_payload / guard normalized drop |
| Tests + `e2e/blueprint-progression.spec.js` | Full matrix |

---

### Task 1: Normalize blueprint schedules (pure)

**Files:** Create `src/blueprint-schedule.js`; Test `tests/blueprint-schedule.test.js`

**Interfaces:** `parseBpString`, `scheduleFromPatterns`, `reconcileSchedules` → partial conflicts; coverage counters

- [ ] **Step 1:** Failing tests — Camaro incremental; KEY unlock; Ford GT unlock 30 vs 35 with 18/24/36 still usable; totals 108 vs 113 retained.
- [ ] **Step 2:** Run — FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** PASS + commit.

---

### Task 2: Adapters, merge, **saved-catalog BP refresh**

**Files:** `src/a9-lite.js`, `src/a9-details.js`, `src/asec-json.js`, `src/catalog-merge.js`, new refresh helper; tests

- [ ] **Step 1:** Failing tests — merged schedule retained; saved catalog refresh adds `blueprint_schedule` without rewriting `quickCandidate` release/revision; Ford GT conflict disclosed.
- [ ] **Step 2–4:** Implement adapters + allowlist + refresh; PASS; commit.

---

### Task 3: Inventory record + progression engine

**Files:** `src/blueprint-inventory.js`, `src/blueprint-progression.js`; tests

**Interfaces:** inventory `{ balance, observedStars, recordedAt, provenance:'operator_manual', keyOwned }`; `inventoryCompatible(car)`; `resolveBlueprintProgression` with `bpReady`, `keyUnlockReady`, `readyToStarUp`, `readyToUnlock`; `toMaxShortfall` unsupported until carry-forward flag true (default false).

- [ ] **Step 1:** Failing tests — unknown/zero/partial/sufficient/surplus; stale when stars change; key vs BP ready; to-max withheld.
- [ ] **Step 2–4:** Implement; PASS; commit.

---

### Task 4: Persistence round-trips + freshness

**Files:** model/commit, `server/personal-store.mjs`, export/import paths; tests

- [ ] **Step 1:** Failing tests — PG save/reload, JSON export/import, backup shape, account load, ownership re-import preserve, config edit, catalog refresh, normalized dual-store **guard** (no silent drop).
- [ ] **Step 2:** Inventory-only save bumps workspace revision but leaves observation/candidate fingerprints and confirmations intact (no fake candidate restamp).
- [ ] **Step 3–4:** Implement; PASS; commit.

---

### Task 5: Collection card UI

**Files:** `VehicleIdentity.jsx`, `VehicleCard.jsx`, CSS (not password-reveal); `tests/collection-shell.test.js`

- [ ] Stars filled/unfilled + count; compact next-star; Stock for profile 0; max-star state; preserve class/rank/EVO; no prominent Owned/Profile/Max.
- [ ] PASS + commit.

---

### Task 6: Editor + locked view + lightweight bulk

**Files:** Configuration editor / bulk; Collection locked progression view

- [ ] Manual inventory editor; bulk entry practical for 50+24; locked view without changing unlock status.
- [ ] PASS + commit.

---

### Task 7: Filters and sorting

**Files:** `collection-page.js`, `CollectionPage.jsx`

- [ ] Max / below max / ready / unknown / next shortfall / to-max if supported / locked-key; compose with class/EVO/search/rank; unknown last; BP-ready ≠ key-ready.
- [ ] PASS + commit.

---

### Task 8: tw5126 acceptance, screenshots, restore fixtures

**Files:** `e2e/blueprint-progression.spec.js`

- [ ] Reconfirm baseline counts; synthetic inventory cases; restore afterward.
- [ ] Screenshots: Collection stars, Stock, locked view, editor.
- [ ] Unit + build + PG integration + Playwright.
- [ ] Live guard 4/9/1; password files absent from branch diff.
- [ ] Open PR; do not merge.

---

## Explicit non-work

- No password Show/Hide in this branch.
- No forgotten-password recovery.
- No DDL / live 005 / claim / merge without review.
