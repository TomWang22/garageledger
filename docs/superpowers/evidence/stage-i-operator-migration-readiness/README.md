# Stage I — Operator migration readiness package

**Status: STOP — awaiting explicit authorization before any operator DB migration, private reference registration, or tw5126 conversion.**

**Cumulative main:** `c584782` (merge of #120). Stage I gates through I5 plus the finish-line audit are on this main.  
**#119 / #120 clearance:** audit head `7a66d0c` merged; readiness refresh merged. #80 held.  
**Finish-line inspection:** read-only unlocked export, A/B/C variants, and missing-data audit — [FINAL.md](FINAL.md), [RECONCILIATION-57.md](RECONCILIATION-57.md), [VARIANT-COMPARISON.md](VARIANT-COMPARISON.md). It did not convert, migrate, enable flags, or redeploy.  
**Deployed accept stack (unchanged):** `7f94e20`.  
**Operator disposable PG 5556:** still **pre-008** (`performance_catalog_payloads` absent). Re-read 2026-12-16: revision **78**, `md5` `45bf8d6dfaa1caf7c2bf57a3de652eca`, **300** cars, **276** unlocked, legacy embedded, EVO **42 / 43**.  
**Both storage flags:** inactive (`GL_DROP_DURABLE_CATALOG_MIRROR` unset/false, `GL_WORKSPACE_PINS_ONLY` unset/false).

This package is documentation and evidence only. It does not migrate, register, publish, attest, convert, or redeploy.

---

## 1. Database targeting checks (run before anything)

```sh
# Confirm host/port/user before any DDL
psql "host=127.0.0.1 port=5556 dbname=garageledger user=garageledger" -c \
  "SELECT current_database(), inet_server_port(), current_user;"

# Refuse Auction ETL / operator accept ports for Stage I DDL
test "$(psql … -Atc 'SHOW port')" = "5556" || exit 2

# Confirm 008 not yet applied (expected today)
psql … -c "SELECT to_regclass('performance_catalog_payloads') IS NOT NULL AS has_008;"
# Expect: f

# Confirm EVO pointers untouched (expected 42 / 43)
psql … -c "SELECT provider, release_id FROM evo_reference_pointers ORDER BY provider;"
```

Forbidden targets for this package: ports **5544**, **5545**, sealed RC rewrite, live publication.

---

## 2. Current frozen workspace fingerprint (read-only, 2026-12-16)

| Field | Value |
|---|---|
| Owner | `account:fdd44f8b-123a-4997-b455-e47e9743ed88` (tw5126) |
| Revision | **78** |
| `md5(state::text)` | `45bf8d6dfaa1caf7c2bf57a3de652eca` |
| UTF-8 bytes | 37,034,125 (~35.3 MiB) |
| TOAST `pg_column_size` | 5,227,708 (~5.0 MiB) |
| Cars (array length) | 300 (includes locked; unlocked cohort separately audited) |
| `workspace_storage` / `reference_pins` | absent (legacy embedded) |
| `catalog` | present (object) |
| EVO pointers | `asec-evo` → **42**, `a9garage-evo` → **43** |
| `catalog_releases` kinds | `catalog`×1, `evo_reference`×2 (no `performance` rows) |
| 008 payloads table | **absent** |

Re-check before any conversion:

```sql
SELECT id, revision,
       md5(state::text) AS state_md5,
       octet_length(state::text) AS utf8_bytes,
       pg_column_size(state) AS toast_bytes
FROM workspaces
WHERE id = 'account:fdd44f8b-123a-4997-b455-e47e9743ed88';
```

---

## 3. Exact migration / rollback commands (NOT executed)

### Forward (008 only — disposable or authorized operator PG)

```sh
set -a; source /Users/tom/GarageLedger-Backups/ops/isolated-accept-stack.env; set +a
export GL_DB_PORT=5556   # or authorized operator port after explicit approval
# Snapshot first
pg_dump -Fc -h 127.0.0.1 -p "$GL_DB_PORT" -U garageledger -d garageledger \
  -f "/Users/tom/GarageLedger-Backups/pre-008-$(date -u +%Y%m%dT%H%M%SZ).dump"

psql "host=127.0.0.1 port=$GL_DB_PORT dbname=garageledger user=garageledger" \
  -v ON_ERROR_STOP=1 \
  -f db/008_performance_catalog_releases.sql
```

### Rollback (refuses while performance releases or retention holds exist)

```sh
psql "host=127.0.0.1 port=$GL_DB_PORT dbname=garageledger user=garageledger" \
  -v ON_ERROR_STOP=1 \
  -f db/008_performance_catalog_releases_rollback.sql
```

### Workspace-form rollback (after pins conversion; not schema)

Explicit expanded legacy save (clear `workspace_storage` / re-embed trees from expand). Rehearsed in I4d; do **not** delete `catalog_releases` rows.

### Flags (remain off until separately authorized)

| Flag | Default | Operator enable |
|---|---|---|
| `GL_DROP_DURABLE_CATALOG_MIRROR` | false | Hard-blocked for tw5126 / fdd44f8b |
| `GL_WORKSPACE_PINS_ONLY` | false | Hard-blocked for same owners; cannot stack with I1 flag |

---

## 4. Fresh recovery artifacts (create only when authorized)

1. `pg_dump -Fc` of the target DB **before** 008.  
2. `/workspace/export` JSON for tw5126 (expanded garageledger-1) stored under `~/GarageLedger-Backups/` (private; not git).  
3. Optional: register Standard asec/a9 trees into `performance` releases **only after** 008 and with explicit registration authorization (no attestation / publication).  
4. Keep sealed RC1 / offline sets untouched.

---

## 5. Parity / bench evidence index (already on main)

| Stage | Evidence | Hard gate |
|---|---|---|
| I4b | `docs/superpowers/specs/2026-12-16-stage-i4b-raw-sql-consumer-inventory.md` | Raw-SQL expand |
| I4c | `docs/superpowers/evidence/stage-i2-performance-pins/` | **276/276** calculation parity |
| I4d | `docs/superpowers/evidence/stage-i4d-integrated-rehearsal/` | Migration/restore/CAS/rollback/restart |
| I5 | `docs/superpowers/evidence/stage-i5-pins-only/` | Pins-only durable **8,696 B** TOAST vs dual-write; GET still ~35.8 MB; **276/276** |

I5 disposable measurements (flag on vs dual-write off):

| Measure | Dual-write (flag off) | Pins-only (flag on) |
|---|---:|---:|
| Durable UTF-8 | 21.51 MiB | 0.14 MiB |
| TOAST | 3.21 MiB | 8,696 bytes |
| HTTP GET (expanded) | ~35.8 MB | ~35.8 MB |
| Calculation parity | 276/276 | 276/276 |

---

## 6. Merged PR chain (Phase 1–3)

| PR | Stage | Merge SHA |
|---|---|---|
| #112 | I3d overlays | `05931bf` |
| #113 | I4a portable backup | `643ff9d` |
| #114 | I4b raw-SQL expand | `463f7f0` |
| #115 | I4c 276 parity + bench | `59ae79f` |
| #116 | I4d integrated rehearsal | `761e687` (branch `8dbd787`, fully green, merged; no sequential merge still open, #80 held) |
| #117 | I5 pins-only flag | `516cc03` |
| #118 | Operator migration readiness | `edf41fb` |

---

## 7. Explicit stop line

**Do not proceed** with any of the following without a new, explicit authorize message naming the target DB and owner:

- Apply `db/008_performance_catalog_releases.sql` on operator PG  
- Register real private Standard references into `performance` releases  
- Convert tw5126 / `fdd44f8b` to dual-write or pins-only  
- Enable either storage flag on the deployed accept stack  
- Redeploy off `7f94e20`  
- Treat the finish-line analysis export as a portable `garageledger-1` recovery or as permission to convert  

The read-only finish-line inspection against the existing pre-008 PG 5556 row is recorded in [FINAL.md](FINAL.md). Counts live in `docs/superpowers/evidence/stage-final-garage-audit/summary.json`. Personal JSON/CSV payloads stay under `~/GarageLedger-Backups/final-acceptance/` and are not in git. That inspection is not a newly accepted deployment and it is not authorization to convert.
