# PR #74 Rank + EVO usability Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (or implement directly in-session).

**Goal:** One canonical Rank, EVO gold-max deltas on Collection, editor readiness + all-stock preset, disposable acceptance on releases 42/43.

**Architecture:** Drive presentation from `resolveGarageRank` + `saved.evo` (no parallel resolver). Align `statRows` Rank with garage rank; suppress Imported-rank attribute row; add Collection delta plan from existing evaluator outputs; editor checklist + stock preset in `evo-editor` / `EvoTuningPanels`.

## File map

| Area | Files |
|---|---|
| Rank alignment | `stat-display.js`, `StatDisplay.jsx`, `collection-rank.js`, `collection-display.js`, `VehicleCard.jsx`, `CollectionTable.jsx`, `compare-resolution.js`, `CompareWorkspace.jsx` |
| EVO deltas | `collection-display.js`, `VehicleCard.jsx`, `collection-evo.js`, CSS |
| Editor | `evo-editor.js`, `evo-configuration.js`, `EvoTuningPanels.jsx`, `ConfigurationEditor.jsx` |
| Tests | `stat-display`, `collection-rank`, `collection-evo`, `evo-editor`, `evo-configuration`, Kimera/Shelby e2e, new disposable activated workflow |

## Tasks

1. **Canonical Rank** — failing tests then implement: Auto import fills Rank; no Imported rank row; Calculated withhold stays blank; badge provenance-only or non-duplicating.
2. **EVO deltas** — Collection shows signed TS/Accel/Handling/Nitro/Rank vs gold-max when calculable; flag ≠ equipped.
3. **Editor UX** — readiness summary + Set all to stock + prominent live comparison.
4. **Acceptance** — unit/build/PG/Playwright/visual; disposable 4★ Shelby vs 42/43; screenshots; open PR; stop before merge.
