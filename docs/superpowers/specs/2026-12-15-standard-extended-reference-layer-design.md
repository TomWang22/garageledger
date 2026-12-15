# Standard-extended reference layer — design

**Status:** Operator-authorized for integration development (2026-12-15).  
**Base:** deployed `ce1b4d0`.  
**Hard stops:** no merge/activation of recovered dataset; no reuse attestation; no operator PG migration; no network acquisition; synthetic fixtures only in public Git.

## Problem

Standard primary catalogs discarded `speed.air` / `speed.nitro[4]`. Private recovery bake proved 271/276 unlocked cars have published absolute air + four nitro modes. Product must integrate a **permission-gated** reference layer without activating real recovered artifacts until provider permission + attestation.

## Goals

1. Schema `garageledger-standard-extended-1` with provider-separated vehicles, fingerprints, package context, units, availability, conflict metadata, reuse/redistribution flags.
2. Wire through `resolvePerformanceSnapshot` for max air + four nitro mode absolutes.
3. Separate **configured/actual** vs **published gold-max-class reference**; never silent substitute.
4. Synthetic fixtures for CI/public repo; permission gate blocks real private load by default.
5. Details / Compare / Correct values / Export share the snapshot.

## Non-goals

- Activating recovered private bake on operator PG 5556.
- Publishing/attesting recovered provider data.
- Lab formulas on Standard nitro absolutes.
- Schema migration of Standard primary or EVO 42/43.
- Network refresh of cache-gap cars.

## Architecture (recommended)

**Approach: separately versioned reference document + permission-gated loader + resolver overlay.**

- `src/standard-extended-reference.js` — validate/normalize schema; compare providers; package compatibility helpers.
- `src/standard-extended-loader.js` — loads only when `reuse_authorized === true` **and** explicit runtime opt-in (e.g. test inject / `options.standardExtendedDocument`). Default: empty/disabled. Never reads `private/standard-extended-recovery/*` from server public paths.
- Synthetic fixture under `tests/fixtures/standard-extended/` with invented car_ids and non-provider values.
- Resolver: corrections → calculated (EVO/established) → published Standard-extended reference (when package compatible) → unavailable.
- Stock/partial: actual extended unavailable; expose `publishedGoldMaxReference` section on snapshot.
- EVO: Standard-extended as original baseline only when package compatibility established; never overwrite tuned.
- Boost display only when ground baseline compatible with the reference package.

### Alternatives considered

1. **Mutate Standard primary catalogs** — rejected; freezes EVO/Standard releases.
2. **Always-on private file read in production** — rejected; permission/attestation not granted.
3. **Separate versioned layer + gate** — chosen.

## Configuration semantics

| Config | Actual extended | Published reference section |
| --- | --- | --- |
| Compatible gold-max Standard | Resolve published absolutes w/ provenance | Same values; labeled |
| Stock / partial | Unavailable | Show gold-max-class reference separately |
| EVO tuned | Tuned from EVO path | Baseline only if compatible; no overwrite |

## Conflicts / anomalies

- Silver Lightning / Skyline R34: keep both; honor saved provider; strict agreement withholds disputed metrics.
- GT-R Nismo: preserve raw published; suppress misleading boost if baseline incompatible.
- Venom F5: air-only; nitro modes unavailable.
- Cache gaps: unavailable; no fetch.

## Permission

Document flags remain `reuse_authorized: false`, `reuse_attested: false`, redistribution unauthorized. Loader refuses activation without both authorized flag **and** explicit inject for tests.

## Acceptance

Synthetic unit/e2e tests; Details/Compare/Export consistency; screenshots on synthetic data; PR open; **stop before merge and dataset activation**. Report potential recovered coverage separately from authorized active coverage (active = 0 until permission).
