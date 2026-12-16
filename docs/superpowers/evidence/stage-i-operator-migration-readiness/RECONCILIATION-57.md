# Non-blueprint actionable gap reconciliation (57)

**Stop before personal conversion.** Revision **78**, fingerprint `45bf8d6dfaa1caf7c2bf57a3de652eca`, both storage flags off, pre-008. Audit defaults: `merged_strict`, endpoint preference unset (`withhold`), estimates off. Collection localStorage preferences are not in the durable row.

Private detail tables (not git):

- `~/GarageLedger-Backups/final-acceptance/reconciliation-57.csv`
- `~/GarageLedger-Backups/final-acceptance/reconciliation-57.json`
- `~/GarageLedger-Backups/final-acceptance/missing-data-audit.csv`
- `~/GarageLedger-Backups/final-acceptance/coverage-summary.json`

Blueprints (276 `missing_personal`) stay optional personal inventory and are **not** a release blocker.

## Verdict rollup

| Verdict | Count | Meaning |
|---|---:|---|
| `reference_conflict` | 18 | Catalog disagreement correctly withholds the metric |
| `missing_configuration_or_calc_gap` | 32 | UI `displayCapture` shows a value; calculated export stays unavailable for the installed package |
| `missing_configuration` | 7 | No calculated value; OCR rank not in parsed metrics or parts incomplete |

No confirmed product defect required a code change for final acceptance. Estimates on/off and forcing `asec` endpoint preference did not materialize the withheld calculated values for the P0 set.

## P0 vehicles

### `devel-sixteen` (Devel Sixteen)

| Metric | Classification | Blocking reason | Verdict | Resolution |
|---|---|---|---|---|
| top_speed | missing_personal | No configured ground top speed available | calc gap vs displayCapture 345.1 | Keep null in export. Operator may confirm a verified personal absolute later; do not auto-copy OCR. |
| ground_top_speed | missing_personal | same | same | same |
| acceleration | missing_personal | configured_value_unavailable | calc gap vs displayCapture 80.45 | same |
| handling | missing_personal | configured_value_unavailable | calc gap vs displayCapture 54.58 | same |
| nitro | missing_personal | configured_value_unavailable | calc gap vs displayCapture 35.78 | same |

Package: `regulars_complete_custom_eip`, 5★, parts recorded, no endpoint stored, estimates unchanged.

### `hennessey-venom-f5` (Hennessey Venom F5)

| Metric | Classification | Blocking reason | Verdict | Resolution |
|---|---|---|---|---|
| top_speed / ground_top_speed | missing_personal | No configured ground top speed available | calc gap vs displayCapture 316.8 | Keep null; do not invent. |
| acceleration / handling | missing_personal | configured_value_unavailable | calc gap vs displayCapture | same |
| nitro | **provider_conflict** | catalog_metric_conflict | **reference_conflict** | Catalog nitro disagreement; withhold until reference reconciliation. |

### `ferrari-f40` (Ferrari F40)

| Metric | Classification | Blocking reason | Verdict | Resolution |
|---|---|---|---|---|
| rank | missing_personal | configured_value_unavailable | missing_configuration | Raw OCR shows rank text, but `displayCapture.parsed.metrics` has no rank field. Calculated rank unavailable for `regulars_complete_custom_eip`. Do not manufacture rank. |

### `peugeot-onyx` (Peugeot Onyx)

| Metric | Classification | Blocking reason | Verdict | Resolution |
|---|---|---|---|---|
| rank | missing_personal | configured_value_unavailable | missing_configuration | Same pattern as F40 for `package_fill` at 6★. Keep null. |

## Cohort: 12 upgrade-cost conflicts

All `provider_conflict` / `upgrade_cost_conflict` / verdict `reference_conflict`:

`aston-martin-db11`, `exotic-rides-w70`, `ferrari-fxx-k`, `ferrari-laferrari`, `icona-vulcano-titanium`, `lamborghini-aventador-sv-coupe`, `lamborghini-centenario`, `mclaren-p1`, `porsche-911-gts-coupe`, `porsche-918-spyder`, `vlf-force-1-v10`, `w-motors-lykan-hypersport`

**Resolution:** Keep exact installed/remaining credits withheld until catalog upgrade-cost paths agree. Not a personal-config defect.

Related: `chevrolet-corvette-c7-r` — `upgrade_costs` / `installed_parts_incomplete_for_schedule` plus four `parts_*_epic` gaps — **missing_configuration** (record epic counts).

## Cohort: 3 owned-star rank targets

| car_id | Rank-affecting paths (abbrev.) | Verdict |
|---|---|---|
| `ferrari-12-cilindri` | `star_profiles.1..5.stats.rank` | reference_conflict |
| `lamborghini-aventador-svj-roadster` | `max_stats.rank`, `star_profiles.1..6.stats.rank`, `no_eip_stats.rank` | reference_conflict |
| `lamborghini-murcielago-lp-640-roadster` | `max_stats.rank`, `star_profiles.1..5.stats.rank`, `no_eip_stats.rank` | reference_conflict |

`calculationBlockedAffectsRank` is true for all three. Handling/nitro conflicts on `ferrari-12-cilindri` and nitro on `hennessey-venom-f5` are separate metric-scoped reference conflicts.

## Remaining non-P0 configured-value gaps

Same pattern as Devel/Venom: calculated export unavailable while `displayCapture` often shows Collection OCR values. Cars include (non-exhaustive): Acura NSX GT3 Evo, Alfa Romeo Giulia GTAm, Ferrari 599XX Evo / Daytona SP3 / FXX K / LaFerrari, Ford GT MK II, Formula E Gen 2 Asphalt Edition, Icona Vulcano Titanium, Kimera EVO37, Lamborghini Aventador SV Coupe / Veneno, Maserati MC12, McLaren 600LT Spider / Senna, Pagani Zonda Cinque / HP Barchetta, Porsche 911 GT3 R rennsport.

**Resolution:** Operator data-completion or future verified personal absolutes — not silent invention, not automatic config mutation.

## Export settings captured

| Setting | Value |
|---|---|
| Catalog policy | `merged_strict` (app default; not durable) |
| Endpoint preference | unset → withhold |
| Estimates | off (`GL_AUDIT_ESTIMATE` unset) |
| Standard-extended | inactive / permission_gated |
| EVO pointers | asec-evo **42**, a9garage-evo **43** |
| JSON/CSV identity parity | 276/276 identical order |

## Completion boundaries

- Blueprint inventory optional — not a blocker.
- Permission-gated extended references remain inactive.
- Unsupported calculations remain explicitly withheld.
- No manufactured values; no automatic personal-config changes.
- No conversion / 008 / flag enable / redeploy.
