# Assisted EVO component reconstruction (PR #76)

**Status:** Implementation authorized after #75 merge  
**Base:** cumulative main `c3e32e6` (pointers 42/43)

## Decisions

- On-demand reverse match via production evaluator + provider catalogs.
- ASEC and A9Garage results stay independent (never merged).
- Classifications: unique / multiple / approximate / none / unsupported.
- Candidates are **suggestions** — not confirmed installed equipment.
- Explicit **Apply this equipment to draft** fills equipped ids only.
- Ownership never inferred. Manual/Imported performance unchanged.
- Switching to Calculated remains an explicit performance-source choice.
- No automatic search on every render; memoize by provider/release/gold/target.
- No personal enrichment, rank_validated, RC2, or pointer changes.

## Shelby Manual target (reference)

Multiple exact matches (6) on both providers: Titanium + Lightweight DT + Heavyweight Reduction Pack; nitro ×3 × nitro-gain ×2.
