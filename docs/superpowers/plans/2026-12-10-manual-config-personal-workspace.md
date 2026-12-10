# Manual Configuration Assistance + Personal Workspace (PR #26)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or execute task-by-task with TDD. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Enable explicit manual installed-configuration entry (EIP counts / custom stages) for remaining manual-rank and deferred cars, correct mislabeled stock acceptance provenance, and add an authorized personal-garage workspace copy — without inverse rank solving.

**Architecture:** Mirror existing `*-config.js` presets with `manual-config.js` (parts + four EIP counts, provenance kinds). Auditable stock provenance correction only rewrites `kind` with `corrected_from` evidence. Named-workspace copy module + extended `/dev/workspace` allowlist for `personal-garage` (preview then authorize). Garage Completion UI + Settings copy controls. Acceptance on isolated copies only.

**Tech Stack:** React/Vite, node:test, Playwright, Postgres workspaces on 5545.

## Global Constraints

- Baseline main `5b99f0b`; validation rev 8 baseline coverage ASEC 227 / merged 220 / A9 223
- Preserve local rev 1; RC1 immutable; no V1 tag; no private payloads in Git
- No inverse rank solver; no invented EIP effects; no forced speed units; no verified-current promotion
- Independent in-game validation remains 0/276; Auction ETL 5544 untouched
- Do not invent installed configurations on the real validation/operator workspaces

---

### Task 1: Stock provenance correction (TDD)

**Files:** `src/stock-config.js`, `src/confirmation-provenance.js`, `tests/stock-config.test.js`, `tools/correct_stock_acceptance_provenance_276.mjs`

- [ ] Add `STOCK_ACCEPTANCE_PROVENANCE` + `provenanceKind` option (parity with gold-max)
- [ ] `correctMislabeledStockAcceptanceProvenance(state, ids)` — only `user_confirmed_stock` → `acceptance_tooling_stock` when stock zeros match; record `corrected_from`, `corrected_at`, `correction_reason`; never rewrite parts
- [ ] Unit tests for option, correction, idempotence, rejection of non-stock
- [ ] Tool writes private audit report; applies to validation slot only with explicit flag
- [ ] Commit

### Task 2: Manual configuration helper (TDD)

**Files:** `src/manual-config.js`, `tests/manual-config.test.js`, `src/garage-completion.js`, `src/analytics.js`

- [ ] Eligibility for 34 manual-rank + CLK GTR + C7.R (schedules complete; modifiers excluded)
- [ ] Build parts from profile stages/common/rare + per-attribute EIP counts (null = unknown; 0 = confirmed zero; N/A when applicable=0)
- [ ] Confirm with operator/acceptance provenance; preserve `manualRank`; residual diagnostic only
- [ ] `planManualConfigurationAssistances`; investment counters for manual confirmed
- [ ] Commit

### Task 3: Workspace copy (TDD)

**Files:** `src/workspace-copy.js`, `src/workspace-slot.js`, `server/local.mjs`, `tests/workspace-copy.test.js`

- [ ] `previewWorkspaceCopy` / `authorizeWorkspaceCopy` — dest `personal-garage`; refuse overwrite unless `allowOverwrite`; deep clone state; keep acceptance_tooling kinds
- [ ] Extend named-workspace regex + list endpoint for `personal-garage` / `personal-garage-*` and validation ids
- [ ] Commit

### Task 4: UI + e2e

**Files:** `src/GarageCompletion.jsx`, `src/main.jsx` (DatabasePanel / Settings), `e2e/primary-workspaces.spec.js`

- [ ] Manual configuration assist section (EIP inputs, residuals diagnostic, deferred note)
- [ ] Workspace copy preview + authorize controls
- [ ] Playwright: manual assist + copy controls visible; Investment KPI still shows exact remaining
- [ ] Commit

### Task 5: Acceptance isolation + PR

**Files:** `tools/accept_manual_config_workspace_copy_276.mjs`, docs status/design, modifier prep note

- [ ] Isolated acceptance copy: stock correction, representative manual confirms (EIP / zero-EIP / partial / unknown / custom / CLK / C7.R), workspace copy, reconfirm — **do not** invent parts on real validation beyond auditable stock provenance correction
- [ ] Report measured coverage on acceptance copy; document modifier separable standard costs
- [ ] Open PR #26
