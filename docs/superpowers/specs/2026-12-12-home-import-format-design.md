# Home hydration, imported provenance, Asphalt formatting (PR #56)

**Status:** Approved for implementation (operator plan 2026-12-12).  
**Base:** main `b1e904b` (PR #55).

## Confirmed defects

1. **Home 0/0 flash** — Authenticated Home paints ownership tallies from `empty()` cars during async PostgreSQL hydrate; no loading/empty/error gate. Quota makes cold hydrate the operator default.
2. **Imported vs Calculated Kimera stats** — Expected historical A9Garage card snapshot vs catalog draft preview (not a mapping bug). Capture time not shown because `candidateFields` omits `captured_at`. Refresh not discoverable from Imported mode.
3. **Inconsistent number formatting** — Ad-hoc `toFixed` / embedded `≈`; need shared Asphalt display rules without mutating stored precision.

## Approach

- Always fetch PG when a server path exists; gate Home metrics on hydrate status; optional LS cache as optimistic paint only.
- Enrich Imported disclosure + Import & Review CTA; never overwrite imports to match Calculated.
- New `asphalt-format.js` for display digits; estimate markers stay outside the number.

## Non-goals

No calculator-engine rewrite; no silent personal refresh; no IndexedDB persistence redesign; no RC2/cutover; preserve tw5126 / 5545 / 5544 / research `de8f2b5`.
