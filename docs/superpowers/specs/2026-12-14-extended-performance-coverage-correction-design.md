# Extended performance coverage + focused correction (Option C)

**Base:** deployed main `287520b`.  
**Status:** Design locked (operator approved Option C).  
**Freeze:** tw5126 WC/credentials, Manual Shelby, BP, artwork, Tier A, EVO 42/43, #80, no migration/publication/enrichment/RC2/cutover. Venom F5 separate.

## Goals

1. Recover whole-garage extended performance for all unlocked personal vehicles via retained ASEC/A9Garage references and established derivations — not Shelby-only patches.
2. Add a focused **Correct values…** panel (Option C) for per-metric overrides with A9/ASEC guidance fills.
3. Keep Details read-only by default; all surfaces share `resolvePerformanceSnapshot`.

## Non-goals

- Full Configuration Editor replacement.
- Forcing whole-vehicle Manual mode for one metric.
- Silently switching A9 ↔ ASEC packages.
- Counting reference-only as calculated coverage.
- Fabricating partial-upgrade air/nitro interpolation.
- Productizing unsupported Lab semantics as calculated without fixtures.

## Architecture

### Shared snapshot (Approach 1, retained)

`resolvePerformanceSnapshot(car, catalog, options)` remains the single read model for Details, Compare, Export, and Collection-facing extended consumers.

Resolution order per metric (after this work):

1. **Active per-metric correction** bound to current configuration fingerprint (if valid).
2. Established **calculated** path (ASEC additive nitro; ASEC corrected real air; EVO tuned when calculable; Standard ground from installed/manual/imported resolution).
3. Explicit **reference-only** provider guidance (e.g. A9 Lab absolute nitro until productized; gold-max air under saved provider when not installed).
4. **Unavailable** (unknown ≠ zero).

### Per-metric corrections store

New personal field (allowlisted, Tier A–persisted with the car):

```text
car.raw.performance_corrections = {
  schema: 'garageledger-perf-corrections-1',
  entries: {
    [metricKey]: {
      value,              // canonical internal (mph for speeds, raw for bars)
      unit,               // 'mph' | 'kmh' | 'scalar'
      source: 'manual_entry' | 'provider_guidance',
      provider?: 'asec' | 'a9garage',
      configuration_fingerprint,  // hash of active_mode + parts + evo equipped/selection
      recorded_at,
      note?: string
    }
  }
}
```

- Only explicitly corrected metrics appear.
- `resetMetric(key)` removes the entry → automatic resolution resumes.
- On configuration change (fingerprint mismatch): entry retained in history list but **not** applied as current (disclosure: “Correction saved for a previous configuration”).
- Rank continues via existing Manual rank architecture when corrected; does not force `performance_source: 'manual'` for the whole car.

### Focused correction panel (Option C)

- Entry: Details → **Correct values…**
- Panel: metric rows with current resolved value, availability, ASEC suggestion, A9 suggestion (when compatible), editable field, Use ASEC / Use A9 / Reset.
- Actions: **Apply to working garage**, **Save changes** (Tier A durable when signed in), **Cancel** (effect-free).
- Guidance chips never claim in-game verification.
- Stock/gold-max suggestions labeled as reference packages, never as partial installed performance.

### A9Garage Lab semantics

Documented Lab nitro absolute:

\[
V_{mode} = V_{ground} + B_{stored} + 0.72 \times (V_{ground} - V_{stock})
\]

(with mph conversion as established). Productize only with deterministic fixtures against retained provider outputs. Until fixtures pass for a given vehicle/mode, keep **reference-only**.

ASEC remains Option 1: \(V = V_{ground} + topSpeedBoost\).

Corrected real air: ASEC viewer formula when inputs present; A9 path stays reference-only / unavailable until established.

### Standard extended recovery

For Standard cars, resolve air/nitro from the **saved compatible endpoint provider** (workspace preference + per-vehicle selection) against stock / current-owned-star / gold-max reference evaluations — labeled by configuration. Do not invent mid-upgrade air/nitro curves.

### Details polish

Wider desktop dialog; prominent identity + configured rank; speed cards; four nitro modes with absolute/boost/EVO Δ; dynamics; familiar mode colors; collapsible **Source & calculation details** (hide `a9_lab_unproductized` jargon from primary UI).

## Acceptance

- Coverage matrix before/after for 276 unlocked vehicles.
- Per-metric calculated / reference-only / unavailable counts.
- Correction: edit, guidance fill, reset, save/reload, invalidation, precedence, unknown≠zero.
- Details/Compare/Export consistency.
- Disposable accounts only for mutation tests.
- No merge without authorization.
