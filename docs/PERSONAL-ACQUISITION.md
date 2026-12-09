# v0.8.6 — Independent garage onboarding and personal acquisition

## Goal
GarageLedger must work **without** an A9Garage account. Shared vehicle reference acquisition stays separate from private player garage acquisition.

```mermaid
flowchart LR
  A[Optional A9Garage JSON] --> R[Review / reconcile]
  B[Screenshot intake + manual correction] --> R
  C[Catalog-based garage build] --> R
  D[Optional MV3 capture] --> R
  R --> W[Personal workspace]
  Ref[Published reference catalog] --> C
  Ref --> Q[Quick Config / effects engine]
  W --> Q
```

## Paths
| Path | Required? | Notes |
|---|---|---|
| A. A9Garage JSON export | Optional | Existing `ingest` reconcile; verified observations preserved |
| B. Screenshots | Optional | Intake contract + manual fields; OCR not claimed |
| C. Catalog build | Primary independent path | Search/filter/select from local catalog cache |
| Extension capture | Optional | User-initiated, `activeTab`+`scripting` only; no cookies/tokens |

## Provenance kinds
Keep these distinct and never auto-promote:
- `manual_observation`
- `game_screenshot_observation`
- `tracker_displayed_value`
- `published_reference`
- `calculated_candidate`

## Screenshot OCR milestone (deferred)
v0.8.6 ships the intake contract, file validation, categories, manual correction and review workflow. Local OCR (including browser-based) must be evidenced on representative screenshots before any “automatic extraction” claim. Do not present a nonfunctional upload-as-OCR UX as completed acquisition.

## Extension permissions
`extension/manifest.json` uses only `activeTab` and `scripting`. Capture requires the player to open A9Garage themselves and explicitly click Capture with a matching ownership JSON. Passwords, cookies, auth headers and tokens are never collected.

## Effect evidence
Optional before/after proposals can be built locally. Sharing into a shared reference catalog requires separate consent and remains unpublished by default (`buildPrivateEffectEvidenceProposal`).

## Still open
- Tested local OCR pipeline
- Broader identity registry beyond reviewed aliases
- Normalized personal storage / tenant isolation
- Production authentication gates
