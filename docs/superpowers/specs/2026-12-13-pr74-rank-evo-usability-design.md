# PR #74 — Unified Rank + EVO usability (design)

**Status:** Approved 2026-12-13  
**Base:** cumulative main `aba25b1` (active EVO pointers 42/43 on 5556)

## Problem

1. Collection shows fragmented rank (Rank —, Imported rank, badge Rank N · Imported).
2. Calculable EVO does not surface gold-max→tuned deltas on Collection.
3. EVO editor withholds tuned performance until prerequisites are met, but does not guide the player clearly; no all-stock preset.

## Decisions

- Collection **Auto** shows historical imported rank in the **canonical Rank** field when `resolveGarageRank` selects that import, with Imported provenance.
- One Rank field everywhere (cards, tables, Compare). Visible = sort = disclosure.
- No separate Imported rank attribute; no redundant numeric badges.
- Explicit Calculated must not silently fall back to imports.
- EVO deltas from `saved.evo.deltas` / baseline vs tuned — no new arithmetic; use `resolveGarageRank` + `saved.evo`.
- Readiness summary + explicit all-stock EVO preset (never automatic; ownership unchanged).
- Preserve storage (`manualRank`, imports), Advanced evidence, pointers 42/43, tw5126.

## Acceptance gates

1. Imported Kimera rank 3064 appears in one Rank field when legitimately resolved.
2. Calculated Kimera rank 3081 supersedes the historical imported rank under the appropriate calculated resolution.
3. Historical manualRank 3064 remains preserved.
4. Shelby activated ASEC and A9Garage references load (releases 42 / 43).
5. Exact validated Cast Iron + Heavyweight DT configuration produces rank 2698, Heavy archetype, handling 51.97.
6. Original gold-max rank 2548 and signed +150 change displayed.
7. Handling change -7.00 displayed.
8. Collection card/table, Compare and rank sorting agree.
9. Explicit all-stock preset works without inferring ownership.
10. Unknown and incomplete configurations remain correctly gated.
11. Save configuration → Save to PostgreSQL → reload restores actual selected configuration.
12. Home, Analytics, Investment and Import & Review remain functional.
13. Zero browser pageerror and route-error events.

## Non-goals

Orphan cleanup, rank_validated, RC2, cutover, personal auto-writes, pointer deactivation/republish.
