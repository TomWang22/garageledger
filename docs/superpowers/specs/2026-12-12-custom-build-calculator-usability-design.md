# Custom Build calculator usability (PR #55)

**Status:** Operator-approved for implementation (2026-12-12).  
**Base:** main `c60ab60` (PR #54).  
**Constraint:** Reuse PR #52–54 engines. No rank/cost/endpoint arithmetic duplication. No Collection rank integration.

## Goals

1. Calculated mode defaults to clearly labeled planning estimates (`≈`) when interpolation is supported.
2. One attribute-oriented calculator (EIP controls + stats + rank contribution + remaining cost).
3. Prominent live build summary (rank, target, remaining rank, missing EIPs, remaining credits).
4. Compact desktop rows / stacked mobile; no horizontal overflow.

## Estimate preference

- Workspace-scoped browser `localStorage` (same isolation pattern as catalog policy prefs).
- Default **enabled** only when no valid stored preference exists.
- Preserve explicit `true` / `false`.
- Presentation-only: never mutates PostgreSQL, revision, candidates, or saved performance.
- Toggle label: planning estimates vs published endpoints only.
- Imported / Manual modes unaffected.

## Layout

1. Owned stars + upgrade status (unchanged).
2. Performance source modes (unchanged).
3. **Build summary** (Calculated only): rank / gold-max / remaining rank / missing EIPs / remaining credits; concise provenance; details expandable.
4. **Attribute calculator** (Calculated): per attribute — EIP stepper + slots, configured/≈ stat, target, remaining gain, rank/EIP, installed & remaining rank, remaining EIP credits.
5. Cost targets panel retained only if it still adds gold-max / current-star totals not fully covered by summary; otherwise fold into summary.
6. Observations collapsed (unchanged semantics).

## Non-goals

No editor redesign beyond calculator consolidation; no `rank_validated` player chrome; no RC2 / live cutover / tw5126 mutation.
