# Simplified garage list evidence

## Verification

- Unit: `tests/garage-list-export.test.js` (projection, null/zero, EVO above target, JSON/CSV parity, Rev 81 fixture)
- Dialog unit: default simplified download filename `garageledger-garage-list-*.json`; full analysis path still `garageledger-export-*.json`
- E2E: `e2e/pr-export-acceptance.spec.js` passed on disposable stack (GL_DB_PORT=5556) — actual dialog downloads for simplified JSON/CSV, full analysis JSON, and print

## Rev 81 fixture expectations (not production constants)

See `tests/fixtures/export/rev81-variant-c-garage-list.json`: 276 cars; D41/C54/B69/A57/S55; 274 ranks; F40 + C7.R missing rank; 15 best-nitro; top-five sum 25240; avg accel 78.47.

## Compatibility

- `garageledger-export-1` full analysis unchanged when Detail = Full
- Backup JSON unchanged
- Print remains full analysis path

## Sample artifacts

- `garageledger-garage-list-sample.json` / `.csv` — 5-car representative slice from the same projection
