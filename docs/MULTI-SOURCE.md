# Multi-source catalog integration (v0.8 alpha)

The application selects the latest record per provider and canonical car ID, then merges complementary fields. A conflict is retained with alternatives and source release IDs; the conflicting field is null. Performance conflicts block automatic calculations conservatively. Cost arrays are atomic; completeness and effect validation must accompany their values from the same source. Exact equality is intentional: unit/rounding differences require review, not silent averaging. Provider releases must be reviewed for compatible game versions before publication; the merger does not infer compatibility from timestamps. Canonical identity mappings must be explicitly established before ingestion. No fuzzy auto-join.

```mermaid
flowchart LR
 A[ASEC authorized captures] --> C[Normalize and validate]
 B[A9Garage authorized rank tables] --> D[Parse published contributions]
 C --> E[(Versioned PostgreSQL releases)]
 D --> E
 E --> F[Field-level merge]
 F --> G[Coverage and conflicts]
 F --> H[Quick configuration candidates]
 H --> I[User verification]
 J[Manual observations] --> I
 I --> K[Current stats and analytics]
```

## Local workflow

1. Obtain permission, confirm canonical mapping, capture public reference pages locally. ASEC capture format is documented in ASEC-INGESTION.md. For A9Garage use a reviewed pipe-table text representation of the Rank per Import Part section. The adapter expects rows labelled Top Speed, Acceleration, Handling, Nitro and three columns (uncommon, rare, epic), each beginning with `+N rank`. This is not a live DOM scraper. The published ranks remain unvalidated.
2. Create a private manifest for the rank adapter (example only):

```json
{"version":"local-001","captures":[{"file":"private/rank.txt","carId":"example-car","name":"Example car","sourceUrl":"https://a9garage.pages.dev/car/example-car"}]}
```

```sh
node tools/a9_rank_import.mjs private/rank-manifest.json private/rank-normalized.json
node tools/merge_audit.mjs /path/to/garage.json private/asec-normalized.json private/rank-normalized.json
```

3. Inspect all conflicts, verify game-release compatibility and provenance. Only after authorization and review set reuse_authorized=true for each provider release and publish using the existing tools/catalog.mjs --publish command (with environment configured). Do not mark rank or stat gains validated without independent evidence. Individual stage rank tables and per-slot stat contributions still need acquisition and validation. No third-party catalog is distributed in this archive.
4. Restart local API, load reference catalog in Settings. Data sources now includes a per-owned-car coverage table and expandable conflicts. Old quick candidates are hidden from bulk loading when their catalog release changes. Existing verified observations are preserved. The final no-EIP reference endpoint is used directly when the entire final-star EIP allocation is missing; intermediate no-EIP profiles still require effects.

## Limits
- No automated live acquisition, persistent manual conflict resolution, cross-source alias registry or compatibility gate implemented. Latest provider release per car is selected; old records for absent cars can persist. Review source versions before publishing.
- Exact individual stat gains and slot-specific/nonlinear effects remain unknown. The rank parser handles only the import-part table; rank gains are stored but deliberately not enabled for calculation.
- PostgreSQL and browser integration untested in this environment. Existing account and snapshot storage limitations remain. Catalog coverage counts are diagnostic, not proof of verified game stats.
