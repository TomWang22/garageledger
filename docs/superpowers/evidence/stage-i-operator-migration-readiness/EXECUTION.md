# Operator migration execution package

**Status: STOP — single final authorization gate.**  
Do not apply migration 008, convert tw5126 / `fdd44f8b`, enable storage flags, register/attest private Standard references, or redeploy, without a new explicit authorize message that names the **target database** and **owner**.

This is the execution package, not a new planning stage. Calculation-correctness investigation is **closed**. Variant **C** (prefer A9Garage / estimates on) is the practical garage analysis baseline; Variant **A** (withhold / estimates off) remains the conservative comparison.

---

## 1. SHAs

| Role | SHA |
|---|---|
| **Cumulative main** | `f07f892` (merge of #121; includes #112–#121 Stage I + finish-line audit/docs) |
| **Deployed accept stack (frozen)** | `7f94e20` |
| **Proposed redeploy (only when authorized)** | `f07f892` (or later main that still matches this package’s gates) |

#80 remains held. Both storage flags stay inactive on the deployed stack until separately authorized.

---

## 2. Completed disposable evidence (already on main)

| Gate | Evidence | Result |
|---|---|---|
| I4c 276-car calculation parity | `docs/superpowers/evidence/stage-i2-performance-pins/` | **276/276** |
| I4d migration / restore / CAS / rollback / restart | `docs/superpowers/evidence/stage-i4d-integrated-rehearsal/` | Pass on disposable 5556; EVO pointers untouched in rehearsal schemas |
| I5 pins-only persistence | `docs/superpowers/evidence/stage-i5-pins-only/` | Pins-only durable row; GET expands; **276/276** parity; flags refuse to stack; tw5126 hard-blocked |
| Finish-line audit + A/B/C | `FINAL.md`, `VARIANT-COMPARISON.md`, private `~/GarageLedger-Backups/final-acceptance/` | Rev 78 fingerprint match; JSON/CSV 276/276 parity |

### Measured storage / performance (I5 disposable bench)

| Measure | Dual-write (flag off) | Pins-only (flag on) |
|---|---:|---:|
| Durable UTF-8 `workspaces.state` | 21.51 MiB | **0.14 MiB** |
| PG TOAST `pg_column_size` | 3.21 MiB | **8,696 B** |
| HTTP GET (expanded) | ~35.8 MB | ~35.8 MB (expand still attaches trees) |
| Server heap (parsed durable) | 35.86 MiB | **0.21 MiB** |
| PG PUT DB time (p50 class) | 640–892 ms | **20–22 ms** |
| Calculation parity | 276/276 | 276/276 |

Operator row today (pre-conversion, legacy embedded): UTF-8 **37,034,125** (~35.3 MiB), TOAST **5,227,708** (~5.0 MiB).

---

## 3. Analysis baseline (pre-conversion garage data)

| Variant | Settings | Role |
|---|---|---|
| **C** | `GL_AUDIT_ENDPOINT_PREF=a9garage`, `GL_AUDIT_ESTIMATE=1` | **Practical baseline** |
| **A** | withhold, estimates off | **Conservative comparison** |
| B | a9garage, estimates off | Intermediate |

Private trees: `~/GarageLedger-Backups/final-acceptance/variant-{A-withhold,B-a9garage,C-a9garage-estimates}/` plus `variant-comparison.json`.

### 43 gross vs 38 net

| | Count | What |
|---|---:|---|
| Gross cells newly present A→B→C | **43** | 10 provider preference + 33 authorized estimates |
| Of those, outside the A “57 actionable” set | **5** | Extended air/nitro-mode cells that were `permission_gated` on A (operator_choice), not in the 57 |
| Net reduction in the A actionable set | **38** | 57 − 19 |
| Check | 5 + 33 = **38** | The five primary/rank provider wins (12 Cilindri handling+nitro, three rank targets) plus 33 estimates |

### Exact remaining 19 field-level gaps (Variant C)

| car_id | metric | classification | reason |
|---|---|---|---|
| aston-martin-db11 | upgrade_costs | provider_conflict | upgrade_cost_conflict |
| exotic-rides-w70 | upgrade_costs | provider_conflict | upgrade_cost_conflict |
| ferrari-fxx-k | upgrade_costs | provider_conflict | upgrade_cost_conflict |
| ferrari-laferrari | upgrade_costs | provider_conflict | upgrade_cost_conflict |
| icona-vulcano-titanium | upgrade_costs | provider_conflict | upgrade_cost_conflict |
| lamborghini-aventador-sv-coupe | upgrade_costs | provider_conflict | upgrade_cost_conflict |
| lamborghini-centenario | upgrade_costs | provider_conflict | upgrade_cost_conflict |
| mclaren-p1 | upgrade_costs | provider_conflict | upgrade_cost_conflict |
| porsche-911-gts-coupe | upgrade_costs | provider_conflict | upgrade_cost_conflict |
| porsche-918-spyder | upgrade_costs | provider_conflict | upgrade_cost_conflict |
| vlf-force-1-v10 | upgrade_costs | provider_conflict | upgrade_cost_conflict |
| w-motors-lykan-hypersport | upgrade_costs | provider_conflict | upgrade_cost_conflict |
| ferrari-f40 | rank | missing_personal | configured_value_unavailable |
| peugeot-onyx | rank | missing_personal | configured_value_unavailable |
| chevrolet-corvette-c7-r | parts_acceleration_epic | missing_personal | part_count_missing |
| chevrolet-corvette-c7-r | parts_handling_epic | missing_personal | part_count_missing |
| chevrolet-corvette-c7-r | parts_nitro_epic | missing_personal | part_count_missing |
| chevrolet-corvette-c7-r | parts_top_speed_epic | missing_personal | part_count_missing |
| chevrolet-corvette-c7-r | upgrade_costs | missing_personal | installed_parts_incomplete_for_schedule |

Blueprints (276) remain optional personal inventory — not blockers. F40/Onyx OCR ranks inspected only (not applied). Venom **4787/4889** and Devel **4932/5038** match fixtures. **No confirmed product defect / no implementation PR.**

---

## 4. Migration 008 preflight and database targeting

```sh
set -a; source /Users/tom/GarageLedger-Backups/ops/isolated-accept-stack.env; set +a
export GL_DB_PORT=5556   # must match the authorized target; never 5544/5545

psql "host=127.0.0.1 port=$GL_DB_PORT dbname=garageledger user=garageledger" -c \
  "SELECT current_database(), inet_server_port(), current_user;"

test "$(psql "host=127.0.0.1 port=$GL_DB_PORT dbname=garageledger user=garageledger" -Atc 'SHOW port')" = "5556" || exit 2

psql "host=127.0.0.1 port=$GL_DB_PORT dbname=garageledger user=garageledger" -c \
  "SELECT to_regclass('performance_catalog_payloads') IS NOT NULL AS has_008;"
# Expect before migrate: f

psql "host=127.0.0.1 port=$GL_DB_PORT dbname=garageledger user=garageledger" -c \
  "SELECT provider, release_id FROM evo_reference_pointers ORDER BY provider;"
# Expect: a9garage-evo 43, asec-evo 42
```

Forbidden without retargeting authorization: **5544**, **5545**, sealed RC rewrite, live publication hosts.

---

## 5. Existing reference-use authorization checks

| Check | Current state |
|---|---|
| Standard-extended published absolutes | **Inactive** / permission_gated until reuse authorized **and** attested |
| Image / artwork reuse | Per-asset `authorized` in private image-registry; not a catalog conversion gate |
| EVO pointers | asec-evo **42**, a9garage-evo **43** — do not mutate in this cutover |
| Storage flags | Both **off**; tw5126 / fdd44f8b hard-blocked until explicitly unblocked by product policy + authorize |
| Analysis export schema | `garageledger-export-1` is **not** a portable recovery / re-import |

---

## 6. Fresh pre-migration backup and restore verification

Run only after authorization names the target:

```sh
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
DUMP="$HOME/GarageLedger-Backups/pre-008-${STAMP}.dump"
pg_dump -Fc -h 127.0.0.1 -p "$GL_DB_PORT" -U garageledger -d garageledger -f "$DUMP"

# Expanded portable workspace (garageledger-1), private — not git
# Use the authorized /workspace export path for owner account:fdd44f8b-…
# Store under ~/GarageLedger-Backups/pre-conversion-${STAMP}/

# Verify dump lists
pg_restore -l "$DUMP" | head
```

Restore drill (disposable clone only unless restore is the authorized rollback):

```sh
# Create empty verify DB / schema, then:
pg_restore -h 127.0.0.1 -p "$GL_DB_PORT" -U garageledger -d garageledger_verify --clean --if-exists "$DUMP"
# Confirm revision/md5 of owner row matches pre-dump fingerprint
```

---

## 7. Current workspace revision and fingerprint

| Field | Value |
|---|---|
| Owner | `account:fdd44f8b-123a-4997-b455-e47e9743ed88` |
| Revision | **78** |
| `md5(state::text)` | `45bf8d6dfaa1caf7c2bf57a3de652eca` |
| Cars | 300 stored / expanded; **276** unlocked |
| Storage | Legacy embedded (`workspace_storage` / `reference_pins` absent) |
| 008 payloads table | **Absent** |

Re-read immediately before cutover:

```sql
SELECT id, revision, md5(state::text) AS state_md5,
       octet_length(state::text) AS utf8_bytes,
       pg_column_size(state) AS toast_bytes
FROM workspaces
WHERE id = 'account:fdd44f8b-123a-4997-b455-e47e9743ed88';
```

---

## 8. Exact sequence (NOT executed)

1. **Authorize** — message names DB (host/port), owner, and whether redeploy to `f07f892` is included.  
2. **Redeploy** accept stack to proposed SHA (if authorized); keep flags **off** until step 6.  
3. **Preflight** §4 targeting + fingerprint §7.  
4. **Backup** §6 (`pg_dump` + expanded garageledger-1).  
5. **Apply 008** forward SQL on the authorized port only.  
6. **Optional register** private Standard performance trees (separate authorize; no attest/publish unless named).  
7. **Convert** workspace form (dual-write then pins-only only if authorized; never enable both flags).  
8. **Verify** §9.  
9. **Rollback paths** if verification fails:  
   - Schema: `db/008_performance_catalog_releases_rollback.sql` (refuses while performance releases / retention holds exist).  
   - Workspace: explicit expanded legacy save (clear pins-only / re-embed) as rehearsed in I4d — does **not** delete `catalog_releases`.  
   - Disaster: `pg_restore` from §6 dump on an authorized verify/restore target.

Forward 008:

```sh
psql "host=127.0.0.1 port=$GL_DB_PORT dbname=garageledger user=garageledger" \
  -v ON_ERROR_STOP=1 -f db/008_performance_catalog_releases.sql
```

---

## 9. Post-conversion JSON/CSV export and parity acceptance

After conversion (still read-only audit posture unless writes are authorized):

```sh
set -a; source /Users/tom/GarageLedger-Backups/ops/isolated-accept-stack.env; set +a
export GL_DB_PORT=5556   # authorized port
export GL_AUDIT_SUMMARY=0
# Practical baseline = Variant C settings
export GL_AUDIT_ENDPOINT_PREF=a9garage
export GL_AUDIT_ESTIMATE=1
export GL_AUDIT_OUT="$HOME/GarageLedger-Backups/post-conversion-${STAMP}-variant-C"
node scripts/garage-unlocked-export-audit.mjs

# Conservative cross-check
unset GL_AUDIT_ESTIMATE
unset GL_AUDIT_ENDPOINT_PREF
export GL_AUDIT_OUT="$HOME/GarageLedger-Backups/post-conversion-${STAMP}-variant-A"
node scripts/garage-unlocked-export-audit.mjs
```

**Accept when:**

- `fingerprint` / revision policy agreed in the authorize message (expect revision bump after conversion saves; md5 will change).  
- Unlocked roster still **276**; JSON/CSV identity parity **276/276**.  
- Calculation parity still **276/276** against expand of durable pins (I4c/I5 method).  
- EVO pointers still **42 / 43** unless authorize says otherwise.  
- Residual field gaps ⊆ the 19 listed above (plus optional blueprints); no new `defect` class.  
- Variant C remains the practical baseline; A retained for conservative diff.

---

## 10. Authorization gate (stop)

**Awaiting one authorize message** that includes at least:

1. Target `host` + `port` + `database` + `owner`  
2. Whether to redeploy to `f07f892` (or named SHA)  
3. Whether to apply **008**, **convert** workspace form, and/or **enable** which storage flag  
4. Whether to register/attest any Standard-extended / performance references  

Until that message: **no DDL, no conversion, no flag enable, no redeploy.**
