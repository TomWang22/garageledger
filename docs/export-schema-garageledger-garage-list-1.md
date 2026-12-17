# garageledger-garage-list-1

Default consumer-facing garage list from the toolbar **Export** action when **Simplified garage list** is selected (the dialog default).

This is separate from:

- **Backup JSON** (`schema: garageledger-1`) — workspace recovery
- **Full analysis export** (`schema: garageledger-export-1`) — structured allowlisted analysis document

Nothing in the product imports `garageledger-garage-list-1` back into a garage. Export is read-only: it does not save the working copy, clear dirty state, or write PostgreSQL.

## Document

```json
{
  "schema": "garageledger-garage-list-1",
  "title": "GarageLedger garage list · 276 vehicles",
  "exported_at": "2026-12-16T00:00:00.000Z",
  "scope": "roster",
  "source": "working_copy",
  "workspace_revision": 81,
  "workspace_id": "workspace-id",
  "summary_as_shown": {},
  "cars": [],
  "notes": []
}
```

`summary_as_shown` is always computed from the exported `cars` rows (never hardcoded):

| Field | Meaning |
| --- | --- |
| `total_cars` | Row count |
| `unique_car_names` | Distinct `car_name_as_visible` |
| `class_counts` | Counts for D, C, B, A, S |
| `top_5_combined_rank` | Sum of the five highest `current_rank` values |
| `top_5_cars` | Names for those five ranks |
| `average_acceleration` | Mean of available acceleration values (nulls excluded), 2 decimal places |
| `cars_with_rank` / `cars_missing_rank` | Rank coverage |
| `cars_with_best_nitro_speed` | Rows with a finite `best_nitro_speed_mph` |

## Vehicle fields

| Field | Meaning |
| --- | --- |
| `class` | Vehicle class |
| `car_name_as_visible` | Exact garage display name |
| `current_rank` | Configured / calculated current rank — **not** clamped to the target |
| `max_rank_as_shown` | Owned-star **reference** rank target — **not** the absolute maximum achievable EVO rank |
| `stars` | Owned stars |
| `top_speed_mph` | Prefer ground top speed; else primary top speed (1 decimal) |
| `acceleration` / `handling` / `nitro` | Primary metrics (2 decimals) |
| `best_nitro_speed_mph` | Maximum available absolute MPH across nitro modes; `null` when unavailable — never fabricated |
| `eip_*` | Per-attribute epic part counts; `0` preserved; missing → `null` |

Unknown numbers are `null` in JSON and empty CSV cells. Known zeros stay `0`.

## Ordering

Class order D → C → B → A → S → Unknown. Within a class, `current_rank` descending; missing ranks last; stable tie-break by `car_id` then name.

## CSV

Same field headers in `GARAGE_LIST_COLUMNS` order. RFC 4180 quoting via the shared `escapeCsvCell` helper (including spreadsheet formula guards). JSON and CSV are built from the same `projectGarageListRows` projection.

## Filenames

- Simplified: `garageledger-garage-list-YYYY-MM-DD.json` / `.csv`
- Full analysis: `garageledger-export-YYYY-MM-DD.json` / `.csv` (unchanged)
