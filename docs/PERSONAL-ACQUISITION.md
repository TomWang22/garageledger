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
| B. Screenshots | Optional | Local Tesseract OCR for supported layouts + manual correction |
| C. Catalog build | Primary independent path | Search/filter/select from local catalog cache |
| Extension capture | Optional | User-initiated, `activeTab`+`scripting` only; no cookies/tokens |

## Provenance kinds
Keep these distinct and never auto-promote:
- `manual_observation`
- `game_screenshot_observation`
- `tracker_displayed_value`
- `published_reference`
- `calculated_candidate`

## Screenshot OCR (v0.8.7)
Local **tesseract.js** extraction is wired into Onboarding for supported layouts. See [SCREENSHOT-OCR.md](SCREENSHOT-OCR.md).

Private benchmark (2026-12-09, 2 A9Garage screenshots): 3 vehicle cards detected; single-card name/rank/stats exact on Teorema sample; compare view recovered both ranks/speeds after parser hardening. Owned stars remain ambiguous without reliable glyph OCR. In-game detail layouts still lack real private samples — labeled synthetic fixtures only. Do not claim general OCR reliability from this set.

## Extension permissions
`extension/manifest.json` uses only `activeTab` and `scripting`. Capture requires the player to open A9Garage themselves and explicitly click Capture with a matching ownership JSON. Passwords, cookies, auth headers and tokens are never collected.

## Effect evidence
Optional before/after proposals can be built locally. Sharing into a shared reference catalog requires separate consent and remains unpublished by default (`buildPrivateEffectEvidenceProposal`).

## v0.8.8 garage enrichment and reconciliation

Unified acquisition candidates (`src/acquisition-reconcile.js`) cover JSON import, catalog build, screenshot OCR, display capture, manual entry, quick config and batch sources. Verified observations are never overwritten; conflicting calculated values land in `importCandidate` / `quickCandidate`. Configuration revision mismatches are skipped.

**Garage completion** lives under My Garage → Completion (`src/garage-completion.js`, `src/GarageCompletion.jsx`). Vehicles are prioritized into actionable review categories (stock confirmation → EIP review → identity → already complete). Batch save of ready candidates, keyboard navigation, skip-and-return, and Save & Next are supported. No A9Garage account is required.

Quick Configuration treats total-only EIP counts as ambiguous (enumerates distributions; does not save a unique candidate). Partial EIP calculations still require validated effects.

Coverage audit (`tools/coverage_audit.mjs`) now emits calculation-blocker taxonomy and garage-completion category counts. Success metric remains usable current-stat coverage and review effort — not identity matches alone.

### Measured Dec 8 re-audit (v0.8.8, private report)
Unlocked **276**. Catalog matched **272**. Stock calculable **259**. Requested-profile fully calculable **71**. Batch eligible **70**. Manual review (batch) **206**. Validated EIP stat/rank effects **0** (unchanged).

Garage completion categories (fresh garage, zero verified current stats): stock confirmation **66**; standard upgrade confirmation **2**; EIP configuration review **11**; missing performance fields **181**; EVO/OC **13**; identity resolution **3**; reference conflicts **0**; already complete **0**; automatically calculable queue **71**.

Blocker taxonomy highlights: missing identities **4**; missing intermediate profiles **188**; unknown version compatibility **259**; manual rank overrides **34**; EVO/OC **13**; missing validated EIP effects **1**. These are measured counts, not hypothetical improvements.

Normalized personal persistence design is documented in [NORMALIZED-PERSISTENCE.md](NORMALIZED-PERSISTENCE.md) for v0.9.0; JSONB workspaces are not replaced in this milestone.

## v0.9.2 Import & Review workspace

Acquisition entry points are unified under **Import & Review** (Acquire, Review queue, File import, Sources, History). Onboarding, OCR, catalog build and file import remain the same code paths; only navigation changed. A9Garage accounts stay optional. Guest→account migration remains preview-only (never auto-overwrite).

## Still open
- Broader real in-game screenshot corpus and star glyph recognition
- Broader identity registry beyond reviewed aliases
- Live Supabase two-account acceptance (credentials blocker — see AUTH.md)
- Independently validated EIP slot effects
- Interrupted review session resume beyond browser localStorage drafts
