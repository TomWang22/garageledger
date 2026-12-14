# PR #82 Slice A — UI persistence Implementation Plan

> **For agentic workers:** Implement task-by-task on branch `feat/pr82-slice-a-ui-persistence` from `d022928`. Separate PR; no merge until reviewed.

**Goal:** Make ordinary Custom Build save distinguish working-garage apply vs durable PostgreSQL persistence; instrument UI-path e2e; success only after PG ack for durable path.

**Architecture:** Extract shared PUT helper; ConfigurationEditor gains dual actions + scope disclosure; wire through CollectionPage from workspace persistence chip state.

## File map

| File | Responsibility |
|---|---|
| `src/workspace-postgres.js` (new) | Shared GET/PUT workspace helpers + conflict parse |
| `src/DatabasePanel.jsx` | Use shared PUT |
| `src/ConfigurationEditor.jsx` | Message tone; Apply vs Save changes; durable path |
| `src/CustomBuildPanels.jsx` | SaveConfirmation copy + durable disclosure |
| `src/CollectionPage.jsx` / `src/main.jsx` | Pass persist props |
| `src/style.css` | `.config-ok`, keep `.config-error` |
| `e2e/pr82-slice-a-ui-persistence.spec.js` | Disposable UI path |
| `tests/custom-build-editor.test.js` | Button/copy updates |

## Tasks

1. Shared PUT helper + unit tests for conflict response
2. Footer message tone (error vs success/info) — note: EVO red success fixed in Slice B; A uses tone plumbing
3. Rename primary WC button to “Apply to working garage”; add “Save changes” durable when `onPersistDurable` provided
4. Confirmation: disclose WC-only vs durable; if other dirty cars, list scope
5. Durable flow: apply car → PUT → on success mark savedGen + close; on fail keep WC + error, do not clear dirty
6. E2E: cancel discard; apply-only survives nav not reload; durable survives clear LS + reload; Manual + source + stars + EIP
7. Screenshots + PR

**Out of scope:** Slice B EVO retention, Slice C resolver, bars, Mosler gate.
