# v0.8.7 — Screenshot OCR layouts and limits

## Supported layouts (narrow)
| Layout | Category | Observation kind | Evidenced on real private screenshots |
|---|---|---|---|
| A9Garage vehicle card / compare | `a9garage_vehicle_card` | `tracker_displayed_value` | Yes (2026-11 samples) |
| In-game vehicle detail (labeled) | `in_game_vehicle_detail` | `game_screenshot_observation` | Synthetic / labeled-text fixtures only so far |

## Engine
- **tesseract.js** (Apache-2.0), loaded locally via npm
- Images processed in-browser or Node — **not uploaded** to external OCR APIs
- Adapter interface: `src/ocr-adapter.js` (replaceable)

## Field rules
- Preserve displayed precision and declared speed units (`mph` / `km/h`)
- Do **not** infer owned stars solely from unreliable OCR glyphs; URL star hints (compare links) are marked ambiguous
- Catalog assist may suggest identities and warn on suspicious ranks — never overwrite OCR values with reference values
- Unsupported layouts → manual intake

## Privacy
Private screenshots stay under `private/` (gitignored). CI uses synthetic OCR text fixtures only.

## v0.9.3 corpus note (2026-12-09)
Private benchmark still contains **2** A9Garage tracker screenshots (Teorema card; Jesko/Bolide compare). Field-level results: ranks recovered; multiple ambiguous fields per card; **no reliable owned-star glyph recognition**. No additional in-game detail screenshots were available for this RC. Owned-star visual OCR remains deferred. Do not claim general OCR reliability.
