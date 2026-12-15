# Sequential merge prep — #103 then #104

**Status:** Stop before merge authorization. Independent reviews in progress.

## Order

1. Merge **#103** (`feat/rank-conflict-isolation` @ `0cc4e6f`) into `main`.
2. Rebase **#104** (`feat/a9-packed-v1-adapter` @ `0c8d617`) onto cumulative `main`.
3. Rerun integration gates on rebased #104 (CI + GitGuardian + unit packed/guard tests + read-only rev-78 check).
4. Only then seek merge authorization for #104.

## Freezes (unchanged)

- tw5126 workspace revision **78**
- Personal configurations
- EVO releases **42/43**
- Standard-extended inactivity
- #80, Tier A, infrastructure freezes

## Why this order

#103 is rank eligibility only and restores Venom configured rank without touching packed import. #104 adds packed-v1 decode + preview tooling on the same base (`962779a`); rebasing after #103 avoids dual-landing conflicts in docs/evidence and keeps rank isolation available when previewing configured-performance impact.
