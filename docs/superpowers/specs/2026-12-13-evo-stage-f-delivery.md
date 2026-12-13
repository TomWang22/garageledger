# Stage F delivery — personal EVO reconciliation

**Stacked on:** `feat/pr68-evo-catalog-publication` (Stage E, `bca790d`)  
**Branch:** `feat/pr69-evo-personal-reconciliation` (PR number may differ — #69 was used by a closed duplicate)  
**Status:** Planner, UI, read-only audit tool and tests for review. **No automatic personal enrichment apply. No credential changes. No tw5126 mutation from automation. No writes to 5545/5544. No RC2.**

## Scope shipped

| Piece | Location |
|---|---|
| Reconciliation planner (pure, shared by UI and audit) | `src/evo-reconciliation.js` |
| Reconciliation queue + focus editor | `src/EvoReconciliationPanel.jsx` |
| Hosted in My Garage → Completion (`EVO configuration review` category) | `src/GarageCompletion.jsx`, `src/main.jsx` |
| Import & Review EVO tab: priority order, next step, deep link | `src/evo-review.js`, `src/ImportReview.jsx` |
| Stage C gold-max reconciliation reused with an explicit EVO path | `src/gold-max-config.js` |
| Read-only personal audit CLI | `tools/evo-personal-reconciliation-audit.mjs` |

No new primary workspace was added. The queue lives inside the existing Completion category and is reachable from Import & Review via **Open EVO reconciliation**.

## Planner semantics (`evoReconciliationRow`)

Per cohort car (`raw.evo === true` or a saved `garageledger-evo-configuration-1`), the row reports:

- **identity** — reference mapped, catalog reference present
- **capability** — indexed, catalog `evo_supported` flag, capable
- **reference** — providers, usable providers, policy gate (`getA9OnlyReferencePolicy`), compatibility status
- **goldMax** — reference available, recorded, confirmable, eligibility reasons
- **unlock** — unknown / locked / unlocked (from the saved configuration only)
- **ownership** — owned / unowned / unknown, counted over recorded slots only
- **equipped** — recorded, stock, non-stock, unknown, not-in-reference, total
- **provider / release / active mode / incomplete** — straight from the saved configuration
- **tuned** — calculable + rank via `resolveSavedBuild({allowEvoProduction: true})`, so the planner never computes a rank the product would withhold

Next-step ladder (first unmet step wins): `reference_unavailable` → `provider_gated` → `gold_max_unrecorded` → `provider_unselected` → `release_unavailable` → `components_unrecorded` → `active_mode_unrecorded` → `evaluation_withheld`.

Statuses: `calculable`, `standard_recorded` (player chose Standard with gold-max recorded), `needs_review`, `blocked` (no reference or policy gated).

Queue tiers (sort order, then step count, then name): `usable_reference` (gold-max recorded or confirmable) → `usable_reference_gold_max_blocked` → `policy_gated` → `no_reference` → `resolved` (hidden unless **Show resolved**).

### Invariants

- **No inference.** Historical EVO flags, imported/manual rank and catalog capability never become components, unlock state, ownership, provider or mode. An unrecorded slot stays `Not recorded`.
- **Unknown ≠ stock.** Stock is a recorded choice (`Stock recorded`); a missing slot is `unknown`.
- **Unknown ownership ≠ unowned.** Ownership is `unknown` by default and only editable once the slot's equipped part is recorded.
- **A9-only gated cars** (`mclaren-p1`, `porsche-911-carrera-rs-3-8`, `mercedes-benz-c11`) are `blocked` / `provider_gated`; the focus editor offers only usable providers.
- **Pinned-release mismatch** surfaces as `release_unavailable` (Stage E withholding is honoured, not bypassed).

## UX

**Completion → EVO configuration review**

- KPI strip: cohort, usable reference, gold-max recorded, equipped complete, calculable tuned, unresolved.
- Gold-max: per-row checkbox + **Confirm gold-max for selected (N)** with a confirm dialog. This calls Stage C `confirmGoldMaxConfigurations` with `{evoReconciliation: true}`.
- **Reconcile** opens a focus editor: unlock, active configuration (EVO Tuned / Standard), provider, per-category equipped part (with an explicit `Not recorded` option and labelled stock), per-slot ownership (Unknown / Owned / Unowned). Switching rows with a dirty draft asks first.
- **Record in working copy** → `recordEvoConfiguration` → `updateParts(..., {evo_configuration})` (revision bump, history entry, stale mark). Unchanged drafts are a no-op.
- Copy states plainly: *Recording updates the browser working copy only. Use Save to PostgreSQL separately to persist it.* The working-copy / PostgreSQL split is unchanged; the panel never issues a save.
- **Open in Custom Build** hands off to the existing Stage C editor.

**Import & Review → EVO review**

- Items carry the reconciliation row and are sorted by the same tier order, so vehicles with usable compatible references come first.
- New **Next step** column and an **Open EVO reconciliation** button that deep-links into the Completion category.

## Gold-max reuse

`goldMaxConfigurationEligibility(car, catalog, {evoReconciliation})`:

- Default (standard path): unchanged — `manual_rank_present` and `evo_modifier` still block.
- EVO path: those two reasons are skipped (they describe the cohort, not a defect); `not_evo_cohort` is added for non-cohort cars. All other checks (stars, `missing_max_stats`, incomplete schedule, conflicting parts, `calculation_blocked`) still apply.
- Confirmation provenance records `evo_reconciliation: true`.

## Audit tool

```bash
# Dry run (default) — prints the plan, touches nothing
node tools/evo-personal-reconciliation-audit.mjs --account=tw5126

# Synthetic / exported fixture — no database
node tools/evo-personal-reconciliation-audit.mjs --fixture=path/to/workspace.json

# Isolated 5556 stack (where tw5126 lives in local_account mode)
node --env-file=$HOME/GarageLedger-Backups/ops/isolated-accept-stack.env \
  tools/evo-personal-reconciliation-audit.mjs --audit --port=5556 --account=tw5126

# Operator runbook (any port other than 5556 needs both flags)
node --env-file=.env tools/evo-personal-reconciliation-audit.mjs \
  --audit --account=tw5126 --confirm-readonly-operator-audit
```

Options: `--workspace-id` (5556 only), `--schema`, `--reference=document|db|none`, `--out`, `--no-write`.

### Guards

- 5544 is refused outright. Any non-5556 port requires `--account` **and** `--confirm-readonly-operator-audit`, and rejects `--workspace-id`.
- Session options `default_transaction_read_only=on`, `statement_timeout=20000`; `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY`; asserts `transaction_read_only = on`; always `ROLLBACK`.
- A second read-only session re-reads revision + fingerprint (`post_check.unchanged`).
- Accounts are resolved only if `to_regclass('accounts')` exists. The operator 5545 DB runs local auth mode with named slots and **no accounts table**, so `--account=tw5126` there fails cleanly; tw5126 is stored on the isolated 5556 stack.
- Reports go to `~/GarageLedger-Backups/evo-reference/reconciliation-audit/` (mode 0600, timestamped + `latest`); writing under the repo tree is refused. Workspace ids are truncated in output.
- A static test asserts the tool contains no `INSERT/UPDATE/DELETE/TRUNCATE/ALTER/CREATE` SQL and no store write functions.

## Live audit (2026-12-13, read-only, isolated 5556)

| | Value |
|---|---|
| Workspace | tw5126 (`account:fdd44f8b…`), revision **4**, fingerprint `dca7caed…a1d8`, updated 2026-12-12T07:35:12Z, 300 cars / 276 active |
| Session | `transaction_read_only=on`, repeatable read, ended with ROLLBACK; post-check unchanged |
| Reference | private document `evo-reference-normalized.json` (sha256 `db3793f5…9e42`, 17 rows). `--reference=db` on 5556 → `not_migrated` (no Stage E releases there) |
| Cohort | 13 (all historical flags), 0 saved EVO configurations |
| Identity / capability | 13/13 mapped; catalog `evo_supported` true 11, false 2 |
| Eligibility | usable reference 11, policy gated 2 (P1, Porsche 911 RS 3.8) |
| Gold-max | reference available 11, recorded 0, confirmable 10 (9 usable + gated Porsche). Blocked: Centenario (`incomplete_reference_schedule`, `cannot_derive_max_parts`), Murciélago LP 640 (`missing_max_stats`, `calculation_blocked`) |
| Unlock / ownership | unlock unknown 13; ownership — no slots recorded |
| Equipped | none recorded on 13 cars (65 unknown slots) |
| Provider / mode | none selected 13; active mode unrecorded 13 |
| Calculable tuned | **0**; unresolved **13** (needs_review 11, blocked 2) |
| Queue tiers | usable_reference 9, usable_reference_gold_max_blocked 2, policy_gated 2 |
| Next step | gold_max_unrecorded 11, provider_gated 2 |

The earlier "13 flags / 0 gold-max / 0 equipped" (Stage A preview, revision 4) is kept in the report as `historical_baseline`. Live data matches it and adds the axes above: the bottleneck is player-recorded gold-max, then provider/components/mode. Nothing was applied.

## Tests (synthetic fixtures only)

- `tests/evo-reconciliation.test.js` (14) — cohort, no inference, Shelby 2,698 calculable, stock vs unknown, ownership, gated / no-reference, release unavailable, standard_recorded, queue order + summary, record invariants, gold-max standard vs EVO path, exhaustive labels, Import & Review order, wiring.
- `tests/evo-reconciliation-audit.test.js` (7) — dry run, port guards, argument validation, report axes with zero mutations, fixture leaves inputs untouched, 0600 + public-tree refusal, static no-write check.
- `tests/integration/evo-reconciliation-audit.test.js` (1, 5556 disposable schema) — read-only session, post-check unchanged, row counts and `updated_at` unchanged, unknown account rejected; schema dropped.
- `e2e/evo-stage-f.spec.js` (3, mocked API + injected index) — queue order and KPIs; explicit gold-max → provider → components → EVO Tuned produces Rank 2,698; Import & Review deep link. Asserts no `/workspace` write request.
- Regression: `npm test` 1084 pass / 0 fail / 1 skip; Stage C/D/F e2e 15 pass (DB-backed on 5556); EVO integration 7 pass / 1 opt-in skip; `vite build` OK.

## Not done (by design)

- No automatic enrichment apply, no batch recording, no inference from flags or historical rank.
- No change to operator configuration, credentials, pointers, or any 5545/5544 data.
- tw5126 was read only; its revision and fingerprint are unchanged.
- No RC2.
