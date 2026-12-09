# Constrained configuration solver — research notes (post-RC1)

**Status:** research only. No solver shipped. RC1 remains immutable.

## Question

Can validated regular stage and part contributions support a constrained solver that explains imported `manualRank` values?

## What acquired references provide

ASEC `carSingle` / A9 details star profiles expose, per star endpoint:

- Endpoint performance + rank
- Cumulative **stage** count
- Cumulative **common / rare / epic** part counts per attribute

These describe **requirements at a star endpoint**, not independently validated per-slot rank contributions for arbitrary partial installs.

## What is missing for a unique solver

- Independently validated per-slot **stage** and **import-part** rank/stat gains
- Independently validated **EIP** slot effects (`*_validated: true` remains **0**)
- Confirmation that `manualRank` is current in-game rank (not stale tracker override)

Without those, rank residuals are **configuration uncertainty**, not solvable part inventories.

## Manual-rank policy (unchanged)

- Preserve `manualRank` independently
- Performance-only candidates may fill performance fields; **calculated rank is not applied**
- If multiple standard star endpoints match a manual rank, **retain alternatives** — do not pick one arbitrarily
- Do **not** infer exact installed parts from rank alone
- Do **not** fabricate EIP/stage gains to close residuals

## Least-effort player inputs (when residuals remain)

1. Confirm current in-game rank, owned stars, and upgrade stage  
2. If the profile requires epic slots, record installed EIP counts per attribute  
3. For EVO/OC cars, document modifier state separately  
4. Optional: tracker-displayed capture vs in-game screenshot (keep evidence classes separate)

## Implementation stance

A future solver may enumerate **feasible** configurations consistent with validated gains and player constraints. It must surface ambiguity sets. Shipping a guessing solver is out of scope for this campaign.
