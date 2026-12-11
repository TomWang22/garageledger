# Custom Build HCI follow-up (recorded; not in Workstream D)

**Date:** 2026-12-11  
**Status:** Functionally accepted on PR #44 / main `c8e45d4`. Visual layout refinements deferred to a focused follow-up PR.  
**Scope boundary:** Workstream D (artwork) must **not** rewrite the configuration engine or implement these layout changes.

## Accepted functional behavior (preserve)

- Player presets, dual observation saves, dual costs, optional estimate (off by default), Advanced Configuration
- Unknown / explicit zero / N/A distinctions
- Profile change does not discard recorded parts
- Estimates never overwrite observations; no speculative rank

## Recorded visual refinements (follow-up)

1. Organize EIP counts and editable observed stats **by attribute in aligned rows** (not a 3+1 EIP card grid with large empty regions).
2. Avoid the 3+1 EIP card arrangement and excessive empty space.
3. Simplify verbose preset controls (group / overflow secondary presets).
4. Keep reference estimates and technical comparisons **secondary** (collapsed / muted).
5. Compact cost summary + **persistent save/cancel footer**.
6. Preserve unknown, zero, and N/A distinctions.

## Identity note — Kimera EVO37 class

Synthetic visual fixtures for Custom Build previously labeled Kimera as Class **S**.  
ASEC cohort catalog identity is Class **D** (`car_id: kimera-evo37`, `max_stars: 5`).  

Do not treat fixture `class` metadata as catalog truth. Collection display must continue to resolve class from catalog / car state independently of artwork or offline screenshot harnesses.
