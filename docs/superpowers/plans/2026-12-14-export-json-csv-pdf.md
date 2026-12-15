# Export JSON/CSV/PDF Implementation Plan

> **For agentic workers:** subagent-driven-development or executing-plans.

**Goal:** Toolbar **Export** (distinct from Backup JSON) that emits versioned personal JSON, analysis CSV, and print-ready PDF from the shared `resolvePerformanceSnapshot` contract — never writes WC/PG as a side effect.

**Architecture:** Pure builders in `src/garage-export.js` map filtered cars → snapshots → format payloads. UI dialog chooses scope (roster / unlocked / filters / selection) and dirty-WC source (working copy vs last durable). Download helpers reuse existing blob download patterns.

**Tech Stack:** Existing React shell + `resolvePerformanceSnapshot`; no new native deps — PDF via print-ready HTML document (`window.print` / Save as PDF).

**Base:** #95 merged (`04c7402`). Export is stacked on main. Preserve freezes / EVO 42/43 / Tier A / #80 / tw5126.

## File map

| File | Responsibility |
|------|----------------|
| `src/garage-export.js` | Scope selection, snapshot rows, JSON/CSV builders, print HTML |
| `src/GarageExportDialog.jsx` | Modal: format, scope, dirty-source, confirm download |
| `src/AppShell.jsx` / `main.jsx` | Export toolbar button next to Backup JSON |
| `tests/garage-export.test.js` | Unit coverage for builders + redaction |
| `e2e/pr-export-acceptance.spec.js` (optional later) | Disposable smoke |

## Global constraints

- Backup JSON path unchanged.
- No credentials, other users’ data, raw private provider blobs.
- Dirty WC: explicit WC vs last durable; export never persists.
- Optional detailed speed/nitro in JSON/CSV; ordinary PDF stays compact.
- Availability / provenance preserved; unknown ≠ zero; no gold-max substitution.

### Task 1: Pure export builders + tests

- `buildExportRows(cars, catalog, opts)` → `{carId, name, configuration, provider, source, snapshot}` per car.
- `buildExportJson(rows, meta)` versioned personal document (`garageledger-export-1`).
- `buildExportCsv(rows)` analysis columns including ground/max air/corrected real + four nitro absolutes when calculated.
- Redact: strip session, csrf, passwords, provider raw blobs.
- Tests: ASEC calculated vs A9 reference-only; incomplete EVO withheld; Standard unavailable air.

### Task 2: Print-ready PDF HTML

- `buildExportPrintHtml(rows, meta)` compact table (rank, ground, max air, nitro normal when calculated).
- Open blob URL + `print()`; no dependency.

### Task 3: Export dialog + shell wiring

- Scope: entire roster / unlocked / current Collection filters / Compare selection.
- When dirty: radio WC vs last durable (durable = last GET workspace state passed in).
- Formats: JSON / CSV / PDF.
- Wire `↓ Export` beside Backup JSON; keep Backup label/behavior.

### Task 4: CI + review

- Unit tests green; Bugbot/Security on PR; no merge until authorized.
- Do not replace operator stack; no tw5126.
