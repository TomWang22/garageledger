# Stage I3c — pins-v1 hydration / dual-read (disposable)

**Mode:** pure expand + disposable PG **5556** throwaway schemas (008 applied in-schema).  
**Not done:** overlay apply (I3d), private registration, operator public migrate, pins-only cutover, thin-GET, attestation/activation.

**Baseline:** main `57445cb`. Deployed accept stack remains **`7f94e20`**. Flags inactive.

## Tooling

| Path | Role |
|---|---|
| `src/workspace-reference-pins.js` | `expandPinsV1` / format discrimination / deferred overlays |
| `server/performance-catalog-store.mjs` | `loadPerformanceCatalogRelease` triad loader (returns body) |
| `server/personal-store.mjs` | Dual-read hydrate + atomic pin validation with revision CAS |
| `src/workspace-reference-fingerprint.js` | Pins vs legacy fingerprint dual-ack |

## Reproduce

```sh
GL_DB_PORT=5556 GL_DB_NAME=garageledger GL_DB_PASSWORD=… node --test \
  tests/workspace-reference-pins.test.js \
  tests/integration/performance-pins-dual-read.test.js
```

## Acceptance covered

- Legacy without pins unchanged; pins-v1 expand derives catalogViews via shared `mergeReferences`
- Missing / corrupt / incompatible release rejection; unsupported `workspace_storage` / overlay engine rejection
- Dual-write drift → `REFERENCE_PIN_DRIFT`
- Default-pointer independence (no `evo_reference_pointers` writes)
- Atomic pin validation failure leaves revision unchanged
- Tier A omit-save accepts pins fingerprint; preserves trees + pins + overlays
- Synthetic calculation parity via `performanceGuidance` on expanded vs legacy views
