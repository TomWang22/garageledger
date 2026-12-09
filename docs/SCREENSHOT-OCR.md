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
