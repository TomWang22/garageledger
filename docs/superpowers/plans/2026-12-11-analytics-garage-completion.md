# Garage Completion Analytics — Implementation Plan

> **For agentic workers:** Task-by-task; recompute live; never hardcode tallies.

**Goal:** Pure progression aggregation + Analytics-first UI with Collection deep-links and resource summaries.

**Base:** `aa14068` · **Branch:** `feat/analytics-garage-completion` · **PR:** #47 expected

## Global constraints

- 5191 / 8791 / 5556 only; preserve 5545 4/9/1 and 5544
- tw5126 freeze — no rotate/reset/CLI/credential overwrite; disposable fixtures for HCI
- No speculative EIP/EVO effects; Custom Build HCI out of scope
- Sealed backups untouched

## File map

| File | Role |
|---|---|
| `src/garage-progression.js` | Pure tallies, predicates, resource summaries |
| `tests/garage-progression.test.js` | Fixtures + exclusive/overlap invariants |
| `src/OverviewDashboard.jsx` + CSS | Primary progression UI |
| `src/overview-dashboard.js` | Thin adapters / keep legacy tallies for diagnostics |
| `src/CollectionPage.jsx` + `collection-page.js` | Completion filter predicates + URL/prefs |
| `src/main.jsx` | Wire Analytics → Collection with filter payload |
| Docs + e2e screenshots | Design, login diagnosis, acceptance |

## Tasks

### Task 1: `garage-progression` engine + recompute baseline

- [x] Implement classifiers/tallies (ownership, stars, exclusive standard cats, EVO, confirmation, per-class)
- [x] Unit tests: asymmetric EIP, no EIP slots, unknown vs zero, EVO unknown, prepared vs confirmed
- [x] Recompute against a fixture garage and verify deltas vs the historical baseline in `tests/garage-progression.test.js`
- [x] Commit

### Task 2: Analytics presentation

- [ ] Redesign Overview/Analytics primary surface
- [ ] Collapse performance evidence to diagnostics
- [ ] Class colors, compact responsive layout
- [ ] Commit

### Task 3: Actionable dashboard → Collection

- [ ] Shared predicates; CTA opens Collection with matching filter
- [ ] Count ↔ filtered population parity tests
- [ ] Commit

### Task 4: Resource accounting

- [ ] BP shortfall, installable EIPs, future EIP, remaining credits — unknown ≠ 0
- [ ] Disclose denominators / partial coverage
- [ ] Commit

### Task 5: Acceptance, PR, conditional merge

- [ ] Full suites; screenshots desktop/tablet/mobile; disposable HCI
- [ ] Open PR #47; merge if CI+GG+review+visual gates pass; post-merge serve main
