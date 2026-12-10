# Gold-Max Configuration Confirmation Implementation Plan

> **For agentic workers:** Implement task-by-task with TDD. Steps use checkbox syntax.

**Goal:** Explicit Garage Completion confirmation of gold-max (standard-max) installed parts for the audited max-star cohort, enabling configuration-confirmed remaining-cost coverage without verified-current promotion.

**Architecture:** Mirror `stock-config.js` with `gold-max-config.js` (max counts from complete reference schedule / star_profiles), Garage Completion queue UI, investment counters, acceptance tooling provenance separate from operator UI provenance. Extend `updateParts` history to archive configuration even when `current` is null.

**Tech Stack:** Existing React/Vite app, node:test, Playwright, Postgres workspace on 5545.

## Global Constraints

- Baseline main `b7144e5`; RC1 immutable; local revision 1 untouched
- Private payloads gitignored; ports 5545 / 5544 unchanged
- No verified-current promotion; no EIP effect invention; CLK GTR out of bulk
- Eight zero-EIP-slot cars may use standard-max path when catalog confirms zero epic slots
- Independent in-game validation remains 0/276

## Tasks

### Task 1: Gold-max helper (TDD)

- [ ] Failing tests for maxPartsFromSchedule, eligibility, confirm, conflict, idempotency, provenance kinds
- [ ] Implement `src/gold-max-config.js`
- [ ] History: `updateParts` always archives prior configuration

### Task 2: Garage Completion + analytics + e2e

- [ ] `planGoldMaxConfigurationConfirmations` + UI section
- [ ] Investment coverage for gold-max confirmed
- [ ] Playwright regression

### Task 3: Acceptance + PR #23

- [ ] `tools/accept_gold_max_confirm_276.mjs` on validation workspace / acceptance copy
- [ ] Measure subset then full eligible; write private report
- [ ] Open PR #23
