# Non-blueprint actionable gap reconciliation (57)

**Stop before personal conversion.** Revision **78**, fingerprint `45bf8d6dfaa1caf7c2bf57a3de652eca`, both storage flags off, pre-008. Audit defaults: `merged_strict`, endpoint preference unset (`withhold`), estimates off. Collection localStorage preferences are not in the durable row.

**#119** merged as `27aeb8b` (head `7a66d0c`) after independent review APPROVE on classification, rank isolation, JSON/CSV parity, settings, and read-only boundaries.

Private detail (not git):

- `~/GarageLedger-Backups/final-acceptance/reconciliation-57.csv`
- `~/GarageLedger-Backups/final-acceptance/reconciliation-57.json`
- `~/GarageLedger-Backups/final-acceptance/p0-reconciliation.json`
- `~/GarageLedger-Backups/final-acceptance/missing-data-audit.csv`
- `~/GarageLedger-Backups/final-acceptance/coverage-summary.json`

Blueprints (276 `missing_personal`) stay optional personal inventory and are **not** a release blocker.

## Verdict rollup

| Verdict | Count | Meaning |
|---|---:|---|
| `reference_conflict` | 18 | Catalog disagreement correctly withholds the metric |
| `missing_configuration_or_calc_gap` | 32 | UI `displayCapture` shows a value; calculated export stays unavailable for the installed package |
| `missing_configuration` | 7 | No calculated value (rank path or incomplete parts) |

No confirmed product defect required a code change for final acceptance beyond #119 audit/CI deliverables. Forcing `asec` / `a9garage` endpoint preference does not fill primary dynamics on Devel/Venom; estimates only affect Devel ground availability stamp, not durable values.

## P0 vehicles (deepened)

### `devel-sixteen` — Devel Sixteen

| Field | Value |
|---|---|
| Package | `regulars_complete_custom_eip`, 5★, EIP `all_installed` confirmation |
| Parts | TS 12/7/3/0 · Acc 12/6/5/0 · Han 12/6/5/0 · Nit 12/7/3/0 |
| Catalog conflicts | none |
| Rank export | **calculated 4932**, target **5038** (`reference`) — not a gap |
| Primary dynamics | top/accel/handling/nitro **unavailable** (`No configured ground top speed available` / configured_value_unavailable) |
| displayCapture | 345.1 / 80.45 / 54.58 / 35.78 (km/h OCR) |
| Endpoint pref | withhold/asec/a9: ground stays unavailable |
| Estimates | can flip ground availability label only — no invented absolute |

**Resolution:** Keep calculated nulls. Optional later: verified personal absolutes or move package onto a published profile. Do not auto-copy OCR.

### `hennessey-venom-f5` — Hennessey Venom F5

| Field | Value |
|---|---|
| Package | `regulars_complete_custom_eip`, 5★ |
| Catalog conflicts | `star_profiles.5.stats.nitro` only (**not** rank-affecting) |
| Rank export | **calculated 4787**, target **4889** |
| Nitro | **provider_conflict** / reference_conflict |
| Other primaries | calc unavailable vs OCR 316.8 / 79.99 / 47.87 |

**Resolution:** Withhold nitro until catalog nitro leaf reconciled. Same OCR/calc gap policy as Devel for the other primaries.

### `ferrari-f40` — Ferrari F40

| Field | Value |
|---|---|
| Package | `regulars_complete_custom_eip`, 5★ (asymmetric epics: nitro epic 0 vs others 2) |
| Ground top speed | **calculated** (~211.6 mph) under withhold/asec/a9 |
| Rank export | **unavailable**; target **3530** (`reference`) |
| OCR raw | RANK 2054 ▸ 3475 (not in `parsed.metrics`) |

**Resolution:** Rank arithmetic does not publish for this asymmetric custom package. Do not manufacture rank from OCR. Not a reference conflict.

### `peugeot-onyx` — Peugeot Onyx

| Field | Value |
|---|---|
| Package | `package_fill`, 6★ |
| Ground top speed | **calculated** (~230.3 mph) |
| Rank export | **unavailable**; target **4145** (`reference`) |
| OCR raw | RANK 2855 ▸ 4085 |

**Resolution:** Same as F40 for rank. Keep null.

## Cohort: 12 upgrade-cost conflicts

All `provider_conflict` / `upgrade_cost_conflict` / `reference_conflict`:

`aston-martin-db11`, `exotic-rides-w70`, `ferrari-fxx-k`, `ferrari-laferrari`, `icona-vulcano-titanium`, `lamborghini-aventador-sv-coupe`, `lamborghini-centenario`, `mclaren-p1`, `porsche-911-gts-coupe`, `porsche-918-spyder`, `vlf-force-1-v10`, `w-motors-lykan-hypersport`

**Resolution:** Keep exact credits withheld until catalog upgrade-cost paths agree.

Related: `chevrolet-corvette-c7-r` — incomplete epic part counts → `missing_configuration` (record epics).

## Cohort: 3 owned-star rank targets

| car_id | Rank-affecting paths (abbrev.) | Verdict |
|---|---|---|
| `ferrari-12-cilindri` | `star_profiles.1..5.stats.rank` | reference_conflict |
| `lamborghini-aventador-svj-roadster` | `max_stats.rank`, `star_profiles.1..6.stats.rank`, `no_eip_stats.rank` | reference_conflict |
| `lamborghini-murcielago-lp-640-roadster` | `max_stats.rank`, `star_profiles.1..5.stats.rank`, `no_eip_stats.rank` | reference_conflict |

`calculationBlockedAffectsRank` is true for all three. Separate metric-scoped conflicts: handling/nitro on 12 Cilindri; nitro on Venom F5 (`star_profiles.5.stats.nitro`).

## Remaining non-P0 configured-value gaps

Same pattern as Devel/Venom primaries: calculated export unavailable while `displayCapture` often shows Collection OCR. Includes (non-exhaustive): Acura NSX GT3 Evo, Alfa Romeo Giulia GTAm, Ferrari 599XX Evo / Daytona SP3 / FXX K / LaFerrari, Ford GT MK II, Formula E Gen 2 Asphalt Edition, Icona Vulcano Titanium, Kimera EVO37, Lamborghini Aventador SV Coupe / Veneno, Maserati MC12, McLaren 600LT Spider / Senna, Pagani Zonda Cinque / HP Barchetta, Porsche 911 GT3 R rennsport.

## Export settings captured

| Setting | Value |
|---|---|
| Catalog policy | `merged_strict` (app default; not durable) |
| Endpoint preference | unset → withhold |
| Estimates | off |
| Standard-extended | inactive / permission_gated |
| EVO pointers | asec-evo **42**, a9garage-evo **43** |
| JSON/CSV identity parity | 276/276 identical order |
| Workspace mutation | none (`wrote_workspace: false`) |

## Completion boundaries

- Blueprint inventory optional — not a blocker.
- Permission-gated extended references remain inactive.
- Unsupported calculations remain explicitly withheld.
- No manufactured values; no automatic personal-config changes.
- No conversion / 008 / flag enable / redeploy.
