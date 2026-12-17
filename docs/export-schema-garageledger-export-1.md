# garageledger-export-1

Full analysis export from the toolbar **Export** action when **Full analysis export (garageledger-export-1)** is selected. The dialog default is the simplified consumer list (`garageledger-garage-list-1`); see [export-schema-garageledger-garage-list-1.md](./export-schema-garageledger-garage-list-1.md).

This document is separate from **Backup JSON**.

This document is **not** a full workspace recovery or re-import format. Nothing in the product imports `garageledger-export-1` back into a garage. Use Backup JSON (`schema: garageledger-1`) to recover a workspace. Do not treat an Export file as a backup.

Export reads performance only through `resolvePerformanceSnapshot`. It does not save the working copy, clear dirty state, or write PostgreSQL.

## Document

```json
{
  "schema": "garageledger-export-1",
  "exported_at": "2026-12-14T12:00:00.000Z",
  "scope": "roster",
  "source": "working_copy",
  "workspace_revision": 3,
  "workspace_id": "workspace-id",
  "vehicle_count": 1,
  "include_extended": false,
  "vehicles": [],
  "notes": []
}
```

| Field | Meaning |
| --- | --- |
| `scope` | `roster` (active cars only — soft-removed locked cars are excluded), `unlocked` (active and `raw.locked !== true`), `filtered` (current Collection filters), or `selection` (Compare selection) |
| `source` | `working_copy` or `durable`. Durable is the last PostgreSQL snapshot kept in the session. If it is missing, export fails instead of silently using the working copy. |
| `workspace_revision` | Last durable revision when that revision describes the exported cars. Null when a dirty working copy is exported. |
| `include_extended` | When true, each vehicle may include ground / air / corrected real air and nitro-mode rows. |
| `notes` | Includes the non-recovery disclaimer and the unknown-is-not-zero rule. |

When the working copy is dirty, the dialog requires an explicit choice of working copy or durable snapshot. Confirm does not PUT, commit, or apply drafts.

## Vehicle allowlist

Each vehicle is built field by field. The exporter does not copy a car, workspace, catalog, or provider object and then delete secrets.

Included:

- Identity: `car_id`, `name`, `class`, `owned_stars`, `max_stars`, `locked`
- Package: kind, package profile, installed profile, package endpoint, and recorded part counts (`stage`, `common`, `rare`, `epic` numbers only)
- Completion tone and label from the Collection package-completion helpers (EVO Tuned is additive under `evo`, not a replacement completion kind)
- `performance_source.recorded` (`manual`, `calculated`, `imported`, or null) and `performance_source.snapshot` from the shared snapshot
- Rank: configured value from the snapshot, plus the current-owned-star target rank when the installed-build helper has one (`target_availability: reference`, not an installed absolute)
- Primary top speed, acceleration, handling, and nitro, each with `value`, `availability`, and `provenance`
- Optional extended speeds and nitro modes
- Optional EVO identity: active mode, provider, release id, incomplete flag, equipped component ids, archetype, and effect deltas only when availability is `calculated`
- Optional investment credit totals from `analytics.investment` (`installed` / `remaining` stay null when the schedule is incomplete)
- Optional blueprint balance, observed stars, recorded time, provenance, and key flag

Never included: CSRF tokens, passwords, sessions, catalog raw documents, EVO reference bundles, provider raw docs, or other users' data.

## Unknown versus zero

A missing number is `null` in JSON and an empty CSV cell. It is not `0`.

`reference_only` rows (A9Garage nested nitro absolutes and corrected real air) keep `availability: reference_only` and null magnitudes. They are not promoted to calculated absolutes. Gold-max is not written into an installed or tuned value when that value is unavailable.

A real recorded zero, such as a part count of 0 or a known investment sum of 0, stays 0.

## CSV

`CSV_COLUMNS` in `src/garage-export.js` is the stable header order. Extended columns are omitted when detailed speed and nitro is off. They stay in the constant so the full header does not drift.

Headers carry units (`ground_top_speed_mph`, `nitro_mode_normal_boost_mph`). Each magnitude has a matching `*_availability` column, and speed rows also have `*_provenance`.

Cells follow RFC 4180 quoting. Text that starts with `=`, `+`, `-`, `@`, tab, or carriage return is prefixed with an apostrophe so a spreadsheet does not treat it as a formula. Signed numeric text such as `-7.00`, and actual numbers such as `-7`, are left unchanged.

Nitro mode slugs: `normal`, `triple_tap`, `perfect`, `shockwave`.

## Print / Save as PDF

Print format opens an HTML report and asks the browser to print it. The page says **Print / Save as PDF**. GarageLedger does not generate a PDF file.

The report groups cars by class (D, C, B, A, S, then unknown) and orders each class by configured rank, highest first. Unknown ranks sort last. Primary tables repeat their header on each printed page (`thead { display: table-header-group }` and `@media print`). The detailed speed and nitro section is included only when extended detail is requested. All interpolated text is HTML-escaped.

If the browser blocks the window, export returns `popup_blocked` and does not claim the report was printed.
