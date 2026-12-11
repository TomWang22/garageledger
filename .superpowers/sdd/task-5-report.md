# Task 5 report — Compare Auto best-available default

## Status

Complete. Compare now defaults universally to `auto_vs_auto` when no saved preference
exists and persists every explicit valid mode in localStorage. Each Auto side delegates to
Collection's `resolveCollectionStats(..., {mode: 'Auto'})`, preserving one coherent source
per vehicle, null unknowns, and manual rank as a separate imported value.

Cards, tables, and heatmaps disclose the friendly evidence source, in-game verification
status, and configuration-confirmation status as separate axes. Numeric deltas remain
available across different Auto sources with an explicit warning that they are not
independently verified in-game differences. All prior modes remain available.

## Commit

- `bdf6abb feat(compare): default to best available evidence`

## TDD and verification

- RED: focused tests failed for the missing Auto mode, preference helpers, evidence axes,
  and mixed-source disclosure.
- GREEN: focused Compare suite — 21 passed, 0 failed.
- Full sequential unit suite — 541 passed, 0 failed.
- Production build — passed; existing >500 kB chunk advisory only.
- `git diff --check` — passed before commit.

## Concerns

The default parallel `npm test` run intermittently crashed two concurrent headless Chromium
processes with `SIGSEGV`; both browser tests passed focused, and the complete suite passed
with `--test-concurrency=1`. No product-code failure remains.
