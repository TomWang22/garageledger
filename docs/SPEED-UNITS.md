# Speed units — MPH-first policy

## Canonical internal representation

| Layer | Convention |
|---|---|
| Storage / calculation / catalog stats | `top_speed_mph` (number) |
| User-facing UI | **MPH** labels |
| Provider raw (ASEC / A9 JSON) | Usually **km/h** at source; adapters convert once via `/ 1.609344` and record `source_speed_unit` |
| Tracker / OCR captures | Preserve **displayed label + native numbers**; convert only with explicit provenance |

**Do not** apply mph/km/h conversion to acceleration, handling, or nitro.

**Do not** double-convert: adapters already emit `top_speed_mph`.

## Tracker capture unit triad

For each card / session:

1. **Requested page unit** — from URL (`?unit=mph` preferred for operator sessions)
2. **Displayed label** — `TOP SPEED (MPH)` / `(KM/H)` on the card
3. **Resolved numerical unit** — used only when comparing to `top_speed_mph` references

If label and page disagree, or magnitude is suspicious, run **dual interpretation** (native-as-mph vs native-as-km/h vs references). Keep **ambiguous** when unresolved — never silent pick.

Shared helpers: `src/speed-units.js`.
