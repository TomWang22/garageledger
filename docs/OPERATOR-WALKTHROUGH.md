# Operator walkthrough — local-first RC

Automated harnesses (`tools/operator_acceptance_v093.mjs`, Playwright) are **not** personal operator approval. Use this checklist in a real browser.

## Setup

1. Use the accepted stack on UI **5191** / API **8791** / Postgres **5556** (`make boot`), **or** import the synthetic demo only. Do not start retired Compose **5545**.
2. Prefer an isolated browser profile / cleared `localStorage` keys starting with `garageledger`.
3. For a no-account evaluation: import `fixtures/demo-workspace.json` via **Import & Review → File import**.

## Walkthrough

| # | Inspect | Pass criteria |
|---|---|---|
| 1 | Overview KPIs / class bars | Counts match imported roster |
| 2 | My Garage → class filters + search | Filters reduce the collection correctly |
| 3 | Collection badges / stars | Status text present (not color-only); owned stars ≠ upgrade profile |
| 4 | Quick config (Individual) | Stock / intermediate profiles load; EIP inputs only when slots apply |
| 5 | Quick config (Batch) | Eligible rows selectable; manual-rank rows show performance-only / rank not applied |
| 6 | Manual rank preservation | Imported `manualRank` unchanged after candidate apply |
| 7 | Import & Review → Screenshots | Local OCR or manual correction; no upload to external OCR |
| 8 | Compare (≥2 cars) | Modes current/stock/gold-max/reference; blanks stay blank |
| 9 | Investment | Exact remaining only when schedule complete; partial bounds labeled |
| 10 | Import & Review → History | Prior observations retained after an edit |
| 11 | Save / reload | Browser reload keeps workspace; optional Postgres save/restore |
| 12 | Export | Backup JSON downloads; re-import preview does not invent stats |

## Record feedback

Write private notes under `private/` (not committed). Distinguish:

- Product defect (fix in RC)
- Reference gap (document; do not invent data)
- Operator preference (backlog)

## Known non-goals for this walkthrough

- Live Supabase sign-in
- Validated slot-specific EIP effect claims
- General OCR reliability claims
- Using private Dec 8 export in public screenshots
