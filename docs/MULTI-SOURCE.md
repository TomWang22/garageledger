# Multi-source catalog integration (v0.8.4)

The application selects the latest record per provider and canonical car ID, then merges complementary fields. A conflict is retained with alternatives and source release IDs; the conflicting field is null. Performance conflicts block automatic calculations conservatively. Cost arrays are atomic; completeness and effect validation must accompany their values from the same source. Exact equality is intentional: unit/rounding differences require review, not silent averaging. Provider releases must be reviewed for compatible game versions before publication; the merger does not infer compatibility from timestamps.

Canonical identity uses `src/identity-map.js`: exact canonical IDs, reviewed aliases, ASEC numeric IDs, A9Garage slugs. Fuzzy `suggestIdentities` never auto-publishes.

```mermaid
flowchart LR
 A[ASEC carSingle] --> C[Normalize and validate]
 B[A9Garage cars_lite] --> D[Unpack stock / no-EIP]
 C --> E[(Versioned PostgreSQL releases)]
 D --> E
 E --> F[Field-level merge]
 F --> G[Coverage and conflicts]
 F --> H[Quick configuration candidates]
 H --> I[User verification]
 J[Manual observations] --> I
```

## Local workflow

1. Confirm terms/reuse posture. Fetch observed public endpoints into `private/` or capture rendered pages. Map identities explicitly (`REVIEWED_ALIASES` / `resolveIdentity`).
2. Import:
```sh
node tools/asec_json_import.mjs private/asec private/asec-normalized.json
node tools/a9_lite_import.mjs private/api_cars_lite.json private/a9-lite-normalized.json
node tools/merge_audit.mjs private/garage.json private/asec-normalized.json private/a9-lite-normalized.json
node tools/coverage_audit.mjs private/garage.json private/asec-normalized.json private/a9-lite-normalized.json
```
3. Only after review, attest local reuse and publish with `tools/catalog.mjs --publish`. Rank/stat EIP gains remain unvalidated unless independent evidence sets `*_validated: true`.

## Limits
- A9 lite provides stock/no-EIP endpoints for many cars but not full star profiles or cost schedules.
- ASEC `carSingle` supplies profiles/costs for acquired IDs; game-version labels are still missing.
- Manifesto is ASEC-only in the v0.8.4 map.
- Publishing a new provider release must not erase complementary fields from other providers (merger keeps per-provider latest).
