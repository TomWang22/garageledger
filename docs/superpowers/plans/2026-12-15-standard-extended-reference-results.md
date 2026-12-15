# Standard-extended reference layer — results (pre-merge)

**Branch:** `feat/standard-extended-reference-layer`  
**Base:** `ce1b4d0`  
**Status:** Implementation complete for review; **stop before merge / dataset activation**.

## Coverage reporting (keep separate)

| Layer | Count |
| --- | --- |
| Potential recovered (private bake, inactive) | 271/276 full five-metric; 272 air; Venom air-only; 4 cache gaps |
| **Authorized active coverage** | **0** (`reuse_authorized/attested` false; recovered bake not loaded) |

## Architecture

- `garageledger-standard-extended-1` schema + normalize/select helpers (`src/standard-extended-reference.js`)
- Permission-gated loader (`src/standard-extended-loader.js`) — refuses unauthorized activation; synthetic CI via `syntheticTestInject` or `window.__GL_STANDARD_EXTENDED_DOCUMENT__`
- Resolver overlay in `resolvePerformanceSnapshot` / `performanceGuidance`
- Consumers: Details published section, Compare basis toggle, Export `published_gold_max_reference`

## Verification

- Unit: `tests/standard-extended-*.test.js` + resolver/guidance/export regressions — pass
- E2e disposable schema: `e2e/standard-extended-synthetic.spec.js` — pass
- Screenshots: `docs/superpowers/evidence/standard-extended-synthetic/`

## Not done (blocked by design)

- No recovered dataset activation
- No reuse attestation / flag flips
- No operator migration
- No provider permission send
- No merge
