# Simplified garage list export design

Date: 2026-12-16  
Status: implemented in product Export dialog  
Schema: `garageledger-garage-list-1`

## Intent

Make the Gauntlet-style human-readable garage JSON/CSV the **default** Export download, while preserving `garageledger-export-1` as an explicitly labeled full analysis path. Backup JSON remains unchanged.

## UI

- Detail radios: Simplified garage list (default) · Full analysis export (`garageledger-export-1`)
- Format default: JSON
- Scope default: Entire roster
- Extended speed/nitro checkbox: Full analysis and Print only
- Print / Save as PDF: always full analysis path

## Shared projection

`src/garage-list-export.js` projects allowlisted fields from in-memory `buildExportVehicle(..., { includeExtended: true })` rows so `best_nitro_speed_mph` can read nitro-mode absolutes without shipping the full document. JSON and CSV both call `projectGarageListRows` — one field contract, no divergent calculation rules.

## Safety

Read-only export. No database mutation, catalog refresh, pin changes, calculation formula changes, or synthetic performance fabrication. Null stays null; zero stays zero; current rank is never clamped to the owned-star reference target.

## Acceptance fixture

`tests/fixtures/export/rev81-variant-c-garage-list.json` encodes the Rev 81 Variant C simplified snapshot expectations (276 cars, class mix, rank coverage, top-five sum, average acceleration). Those numbers are fixture expectations, not production constants.
