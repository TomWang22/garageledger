# EVO editor simplification (PR #77)

**Status:** Authorized for scoped implementation after #76 (`ad6ba5c`)  
**Freeze:** pointers 42/43, tw5126 Manual Shelby, no enrichment/RC2/cutover

## Problem

The editor treats logical consequences of an explicitly confirmed actual EVO configuration as separate manual tasks (gold-max package, unlock, ownership, EIP counters, performance impact).

## Decisions

### A — EVO Tuned ⇒ compatible gold-max (explicit only)

- Historical `raw.evo` never auto-installs parts.
- Explicit confirm of **actual EVO Tuned** explains gold-max requirement, then (on confirm) reuses PR #75 `presetDraft('gold_max')` + unlock + active mode.
- Disclose star-ownership conflicts before apply.
- Once gold-max OK under EVO: collapse EIP/stage editors into **Gold-max complete** summary; edit only after returning to Standard.
- Switching Standard↔EVO preserves the gold-max package when returning to Standard.
- Cancel discards draft.

### B — Equipped non-stock ⇒ owned (actual config only)

- Invariant: equipped non-stock component is owned.
- Equip path sets ownership; prior equipped keeps owned when replaced.
- Stock never invents acquisition cost.
- Compact inventory for unequipped owned parts.
- Hypothetical / search / preview: **no** ownership mutation.
- Match Apply as **actual installed**: may set equipped + owned in draft; still no auto-persist; Manual source unchanged.
- Update PR #76 tests: search/preview preserve ownership; explicit actual acceptance updates draft.

### C — Live performance impact

- Prominent: Original gold-max | Effective tuned | signed delta (TS/Accel/Handling/Nitro/Rank/weight/archetype).
- Tuned from `evaluateProductionEvo` / saved-build only — no independent effect stacking.
- Human labels/units; reuse formatters; keep #75 Manual deltas when incomplete.

### D — Layout priority (confirmed EVO)

1 Performance source → 2 Active config → 3 Gold-max summary → 4 Provider → 5 Five equipped selectors → 6 Live impact → 7 Unequipped inventory → 8 Save. Advanced keeps provenance.

## Non-goals

Auto migration, catalog refresh, provider auto-switch, rank_validated, RC2, cutover.
