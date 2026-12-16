# Operator migration execution package

**Status: STOP — single final authorization gate.**  
Do not apply migration 008, convert tw5126 / `fdd44f8b`, enable storage flags, register/attest private Standard references, or redeploy, without a new explicit authorize message that names the **target database** and **owner**.

Calculation-correctness investigation is **closed**. Variant **C** (prefer A9Garage / estimates on) is the practical garage analysis baseline; Variant **A** (withhold / estimates off) remains the conservative comparison. The residual **19** field gaps do **not** block storage conversion when unavailable values stay disclosed.

---

## 1. SHAs (pinned)

| Role | SHA |
|---|---|
| **Cumulative main** | `cc7512e` (merge of #122) |
| **Deployed accept stack (frozen)** | `7f94e20` |
| **Pinned proposed redeploy** | **`cc7512e`** |

Do not treat “or later main” as the deploy pin. Re-pin explicitly if main moves. #80 held. Both storage flags stay inactive on the deployed stack until separately authorized.

**Storage qualifications (accepted):** the ~99% durable-row reduction is per-workspace; shared immutable `catalog_releases` / payloads still occupy DB space. Expanded HTTP GET remains ~35.8 MB (cold load / browser cache still constrained). Neither requires another architecture stage.

---

## 2. Completed disposable evidence (already on main)

| Gate | Evidence | Result |
|---|---|---|
| I4c 276-car calculation parity | `docs/superpowers/evidence/stage-i2-performance-pins/` | **276/276** |
| I4d migration / restore / CAS / rollback / restart | `docs/superpowers/evidence/stage-i4d-integrated-rehearsal/` | Pass on disposable 5556 |
| I5 pins-only persistence | `docs/superpowers/evidence/stage-i5-pins-only/` | Durable **0.14 MiB** / TOAST **8,696 B**; GET ~35.8 MB; **276/276**; flags refuse to stack; protected owners hard-blocked |
| Finish-line A/B/C | `VARIANT-COMPARISON.md`, private `~/GarageLedger-Backups/final-acceptance/` | Rev 78; 276/276 JSON/CSV parity |

I5 measured (disposable): durable 21.51→**0.14 MiB** (−99.35%); parsed durable heap 35.86→**0.21 MiB** (−99.41%); PG PUT DB time 640–892 ms → **20–22 ms** (~29–45×). Operator row today (pre-conversion): UTF-8 **37,034,125**, TOAST **5,227,708**.

---

## 3. Analysis baseline and residual 19

| Variant | Settings | Role |
|---|---|---|
| **C** | `a9garage` + estimates on | **Practical baseline** |
| **A** | withhold + estimates off | **Conservative comparison** |

**15/276** vehicles touch the residual 19 fields: **12** provider cost conflicts, **1** Corvette C7.R (5 fields), **2** missing ranks (F40, Onyx). Normal data maintenance — not conversion blockers.

Exact rows: see §3 table in prior package / `residual-gaps-variant-C.csv` (unchanged).

---

## 4. Preflight and database targeting (Docker-aware)

**Topology (verified on this accept stack):** client connects `127.0.0.1:5556` (host publish). Inside the container Postgres reports `inet_server_port() = 5432` and `SHOW port = 5432`.  
**Do not** require `SHOW port = 5556` — that rejects the correct database.

Use the same safeguards as I3b performance-catalog registration: host port from env, live identity probe, Docker 5432 reconciliation only with disposable `application_name` marker when claiming host **5556**.

```sh
set -a; source /Users/tom/GarageLedger-Backups/ops/isolated-accept-stack.env; set +a
export GL_DB_PORT=5556          # host-forwarded port (authorized target)
export GL_DB_HOST=127.0.0.1
export PGPASSWORD="$GL_DB_PASSWORD"
# Never 5544 / 5545
case "$GL_DB_PORT" in 5544|5545) echo "forbidden port"; exit 2 ;; esac
test "$GL_DB_PORT" = "5556" || { echo "host GL_DB_PORT must be 5556 for this package"; exit 2; }

# Identity probe (expect database=garageledger, inet_server_port=5432 under Docker)
psql "host=$GL_DB_HOST port=$GL_DB_PORT dbname=garageledger user=garageledger" -c \
  "SELECT current_database() AS db,
          inet_server_port() AS inet_server_port,
          current_setting('port') AS show_port,
          current_user;"

# Fail closed: refuse live/ETL if Postgres is listening *as* 5544/5545
LIVE=$(psql "host=$GL_DB_HOST port=$GL_DB_PORT dbname=garageledger user=garageledger" -Atc \
  "SELECT inet_server_port()")
case "$LIVE" in
  5544|5545) echo "refusing connected inet_server_port=$LIVE"; exit 2 ;;
  5432) echo "OK Docker-mapped: host $GL_DB_PORT -> inet_server_port 5432" ;;
  5556) echo "OK direct listen on 5556" ;;
  *) echo "unexpected inet_server_port=$LIVE"; exit 2 ;;
esac

psql "host=$GL_DB_HOST port=$GL_DB_PORT dbname=garageledger user=garageledger" -c \
  "SELECT to_regclass('performance_catalog_payloads') IS NOT NULL AS has_008;"
# Expect before migrate: f

psql "host=$GL_DB_HOST port=$GL_DB_PORT dbname=garageledger user=garageledger" -c \
  "SELECT provider, release_id FROM evo_reference_pointers ORDER BY provider;"
# Expect: a9garage-evo 43, asec-evo 42
```

For **registration** writes, additionally require pool `application_name=gl-pcat-disposable:5556` when `inet_server_port=5432` (see `DISPOSABLE_REGISTER_APP_NAME` in `server/performance-catalog-store.mjs`). Host port alone is never enough.

Forbidden without retargeting authorization: host **5544**, **5545**, sealed RC rewrite, live publication hosts.

---

## 5. Reference-use authorization (storage move ≠ reuse grant)

| Check | Rule |
|---|---|
| Standard-extended published absolutes | Stay **inactive** until reuse authorized **and** attested |
| Registering existing Standard primary trees as `performance` releases | **Storage / immutability only** — sha-addressed private payloads |
| Provenance grants | Registration **rejects** authorization-bearing keys; `redistribution_authorized` is always stored **false** (`AUTHORIZATION_PROVENANCE_KEYS` in `performance-catalog-store.mjs`) |
| Attestation / publication / pointer activation | **Out of scope** for this cutover unless the authorize message names them |
| Image/artwork reuse | Separate per-asset gate; not opened by catalog registration |
| EVO pointers | Keep **42 / 43**; do not mutate |

Moving embedded catalog bytes into `catalog_releases` + pins must **not** silently grant redistribution, public reuse, or Standard-extended publication.

---

## 5b. Protected-owner conversion mechanism (required before pins-only)

**Current code (main `cc7512e`):** `isProtectedCatalogMirrorOwner` / `workspacePinsOnlyPersistenceAllowed` hard-block any owner matching `/fdd44f8b/i` or `/tw5126/i`. With `GL_WORKSPACE_PINS_ONLY=true`, saves for `account:fdd44f8b-…` still succeed but keep embedded trees (`workspace_pins_only: refused`). Stacking with `GL_DROP_DURABLE_CATALOG_MIRROR` throws at boot/save.

**Rejected approaches:** global removal of protected-owner checks; direct SQL edits bypassing workspace CAS; enabling conversion for unrelated accounts; enabling both storage flags.

**Supported mechanism (must be reviewed + merged before pins-only conversion of this owner):**

1. Add an **exact-owner allowlist** env, e.g. `GL_WORKSPACE_PINS_ONLY_ALLOW_OWNER=account:fdd44f8b-123a-4997-b455-e47e9743ed88` (single full workspace id; no wildcards).  
2. `workspacePinsOnlyPersistenceAllowed` returns true only when the flag is on **and** (`!isProtected…` **or** `ownerKey === allowlistExact`).  
3. Same pattern for catalog-mirror compaction **only if** that step is authorized (default: leave I1 flag **off**; prefer I5 pins-only alone).  
4. Ship as a tiny reviewed PR with unit tests proving: allowlisted owner projects pins-only; any other protected owner still refused; empty/missing allowlist preserves today’s hard-block; both flags still refuse to stack.  
5. At cutover: set allowlist **only** on the accept-stack process for this owner; never commit the allowlist value as a default `true` for all owners.

**Until that PR is on the pinned deploy SHA, do not authorize pins-only conversion of tw5126 / fdd44f8b.** Dual-write (pins + still-embedded trees) via normal CAS `PUT /workspace` does not require the allowlist, but does **not** deliver the 99% durable-row reduction.

---

## 6. Fresh pre-migration backup commands

Run only after authorization names host/port/owner:

```sh
set -a; source /Users/tom/GarageLedger-Backups/ops/isolated-accept-stack.env; set +a
export GL_DB_PORT=5556 GL_DB_HOST=127.0.0.1 PGPASSWORD="$GL_DB_PASSWORD"
# Re-run §4 targeting probes first

STAMP=$(date -u +%Y%m%dT%H%M%SZ)
OUT="$HOME/GarageLedger-Backups/pre-conversion-${STAMP}"
mkdir -m 700 -p "$OUT"

# 1) Physical DB dump
pg_dump -Fc -h "$GL_DB_HOST" -p "$GL_DB_PORT" -U garageledger -d garageledger \
  -f "$OUT/garageledger-${STAMP}.dump"
pg_restore -l "$OUT/garageledger-${STAMP}.dump" | head -n 40 | tee "$OUT/dump-toc-head.txt"
sha256sum "$OUT/garageledger-${STAMP}.dump" | tee "$OUT/dump.sha256"

# 2) Fingerprint slip (expect rev 78 / md5 45bf8d6d… until a write changes them)
psql "host=$GL_DB_HOST port=$GL_DB_PORT dbname=garageledger user=garageledger" -c \
  "SELECT id, revision, md5(state::text) AS state_md5,
          octet_length(state::text) AS utf8_bytes,
          pg_column_size(state) AS toast_bytes
   FROM workspaces
   WHERE id = 'account:fdd44f8b-123a-4997-b455-e47e9743ed88';" \
  | tee "$OUT/fingerprint-before.txt"

# 3) Expanded portable garageledger-1 (private; not git)
# Prefer authenticated GET /workspace (or /workspace/export) from the accept API
# while flags are still off; write JSON under $OUT/garageledger-1-expanded.json
# chmod 600 that file. Do not commit it.
```

---

## 7. Restore rehearsal procedure

Prefer a **separate verify database/schema**, not an in-place overwrite of the accept DB:

```sh
# Example: new empty DB on the same Postgres instance (authorized disposable only)
psql "host=$GL_DB_HOST port=$GL_DB_PORT dbname=postgres user=garageledger" \
  -v ON_ERROR_STOP=1 \
  -c "CREATE DATABASE garageledger_preconvert_verify;"

pg_restore -h "$GL_DB_HOST" -p "$GL_DB_PORT" -U garageledger \
  -d garageledger_preconvert_verify --no-owner \
  "$OUT/garageledger-${STAMP}.dump"

psql "host=$GL_DB_HOST port=$GL_DB_PORT dbname=garageledger_preconvert_verify user=garageledger" -c \
  "SELECT id, revision, md5(state::text) AS state_md5
   FROM workspaces
   WHERE id = 'account:fdd44f8b-123a-4997-b455-e47e9743ed88';"
# Must match fingerprint-before.txt

# Drop verify DB when satisfied
psql "host=$GL_DB_HOST port=$GL_DB_PORT dbname=postgres user=garageledger" \
  -c "DROP DATABASE garageledger_preconvert_verify;"
```

Disaster rollback to accept DB is §10 — only with explicit restore authorization.

---

## 8. Current workspace fingerprint

| Field | Value |
|---|---|
| Owner | `account:fdd44f8b-123a-4997-b455-e47e9743ed88` |
| Revision | **78** |
| `md5(state::text)` | `45bf8d6dfaa1caf7c2bf57a3de652eca` |
| Unlocked | **276** / 300 stored |
| Storage | Legacy embedded |
| 008 payloads table | **Absent** |

---

## 9. Migration 008 execution commands

```sh
# After §4 + §6 (+ restore rehearsal §7)
psql "host=$GL_DB_HOST port=$GL_DB_PORT dbname=garageledger user=garageledger" \
  -v ON_ERROR_STOP=1 \
  -f db/008_performance_catalog_releases.sql

psql "host=$GL_DB_HOST port=$GL_DB_PORT dbname=garageledger user=garageledger" -c \
  "SELECT to_regclass('performance_catalog_payloads') IS NOT NULL AS has_008;"
# Expect: t

# EVO pointers unchanged
psql "host=$GL_DB_HOST port=$GL_DB_PORT dbname=garageledger user=garageledger" -c \
  "SELECT provider, release_id FROM evo_reference_pointers ORDER BY provider;"
```

Schema rollback SQL (only if no performance releases / retention holds block it):

```sh
psql "host=$GL_DB_HOST port=$GL_DB_PORT dbname=garageledger user=garageledger" \
  -v ON_ERROR_STOP=1 \
  -f db/008_performance_catalog_releases_rollback.sql
```

---

## 10. Reference registration scope (optional; separate authorize line)

If authorized to store existing Standard primary catalogs as immutable private releases:

```sh
export GL_DB_PORT=5556 GL_DB_NAME=garageledger
export GL_ALLOW_PERFORMANCE_CATALOG_DISPOSABLE_WRITE=1
# Pool must use application_name=gl-pcat-disposable:5556 for Docker 5432 reconciliation
# Use tools/register-performance-catalog-release.mjs against a disposable schema OR
# an authorize-named schema that is still fail-closed (never silent public).

node tools/register-performance-catalog-release.mjs dry-run \
  --fixture=<asec-or-a9-tree.json> --provider=asec --version=<label> --source-url=<uri>

# register only after dry-run OK and authorize message allows write
```

**In scope:** sha-stable `performance` release rows + payloads; pin workspace to those shas.  
**Out of scope unless named:** attestation, publication, Standard-extended activation, EVO pointer changes, setting `redistribution_authorized` true.

---

## 11. Protected-owner conversion commands (after allowlist PR on `cc7512e`+)

Assumes accept API redeployed to **pinned** SHA with allowlist support, flags still default off.

```sh
# A) Redeploy accept stack to cc7512e (or newer SHA that contains the allowlist PR)
# B) Process env for THIS stack only:
#    GL_WORKSPACE_PINS_ONLY_ALLOW_OWNER=account:fdd44f8b-123a-4997-b455-e47e9743ed88
#    GL_WORKSPACE_PINS_ONLY=false          # keep off until dual-write verified
#    GL_DROP_DURABLE_CATALOG_MIRROR=false  # stay off (do not stack)

# C) Dual-write (pins + embedded) via normal CAS workspace save
#    Client/API: GET /workspace → ensure reference_pins pins-v1 present → PUT with If-Match revision
#    Expect revision 78 → 79 (or next); md5 changes; catalog still embedded

# D) Enable pins-only for the allowlisted owner only
#    GL_WORKSPACE_PINS_ONLY=true
#    Restart API child; confirm boot did not set GL_DROP_DURABLE_CATALOG_MIRROR=true

# E) One CAS save under pins-only
#    Expect profile.workspace_pins_only = pins_only (not refused)
#    Durable row: no catalog / catalogViews; pins + overlays retained
#    GET still expands; calculation parity 276/276

# F) Confirm unrelated protected-looking ids still refused if tested on disposable clones
```

**Never:** `UPDATE workspaces SET state = …` to strip catalogs; that bypasses CAS and expand invariants.

---

## 12. Rollback sequence

| Layer | Action |
|---|---|
| **Pins-only → embedded** | Explicit expanded legacy save (omit `workspace_storage` / send full trees) as in I4d rollback — revision advances; performance releases **retained** |
| **Disable pins-only** | Set `GL_WORKSPACE_PINS_ONLY=false`, clear allowlist env, restart; next save re-embeds if client sends trees |
| **008 schema** | `db/008_performance_catalog_releases_rollback.sql` if no blocking releases/holds; else leave tables and restore from dump |
| **Disaster** | `pg_restore` of §6 dump onto an authorize-named target; re-check fingerprint |

```sh
# Workspace-form rollback sketch (API path; revision CAS required)
# GET expanded workspace → PUT full legacy document without pins-only projection
# Verify: state has catalog object; revision N+1; EVO pointers unchanged
```

---

## 13. Post-conversion acceptance

```sh
export GL_DB_PORT=5556 GL_AUDIT_SUMMARY=0
STAMP=$(date -u +%Y%m%dT%H%M%SZ)

# Practical baseline = Variant C
export GL_AUDIT_ENDPOINT_PREF=a9garage GL_AUDIT_ESTIMATE=1
export GL_AUDIT_OUT="$HOME/GarageLedger-Backups/post-conversion-${STAMP}-variant-C"
node scripts/garage-unlocked-export-audit.mjs

# Conservative = Variant A
unset GL_AUDIT_ESTIMATE GL_AUDIT_ENDPOINT_PREF
export GL_AUDIT_OUT="$HOME/GarageLedger-Backups/post-conversion-${STAMP}-variant-A"
node scripts/garage-unlocked-export-audit.mjs
```

**Accept when:**

- Unlock roster **276**; JSON/CSV identity parity **276/276**  
- Expand calculation parity **276/276**  
- EVO pointers **42 / 43**  
- Durable size class matches pins-only expectations (MiB→sub-MiB row; GET may remain ~35.8 MB)  
- Residual field gaps ⊆ the 19 listed (plus optional blueprints); unavailable values still disclosed  
- No new `defect` class; F40/Onyx OCR ranks still not auto-applied  

---

## 14. Coordinated cutover sequence (checklist)

1. Authorize (DB host/port/name, owner, redeploy **`cc7512e`**, 008 yes/no, register yes/no, pins-only yes/no, allowlist PR SHA if not yet in pin).  
2. Land allowlist PR if missing; re-pin deploy SHA.  
3. Redeploy accept stack to pinned SHA; flags **off**.  
4. §4 targeting probes.  
5. §6 backup + §7 restore rehearsal.  
6. §9 apply 008.  
7. §10 register Standard primaries as private releases (if authorized).  
8. Dual-write CAS save; verify.  
9. Enable allowlist + `GL_WORKSPACE_PINS_ONLY=true`; CAS save; verify pins-only.  
10. §13 exports + parity.  
11. On failure → §12 rollback.

---

## 15. Authorization gate (stop)

Authorize message must include:

1. Target `host` + **host** `port` (5556) + `database` + `owner`  
2. Redeploy pin **`cc7512e`** (or a newly named SHA)  
3. Confirm Docker targeting rule (host 5556 / inet 5432) is accepted  
4. Allowlist PR merged (for pins-only) **or** explicitly defer pins-only  
5. 008 / register / convert / which flag — each yes/no  
6. Confirmation that reference registration does **not** grant reuse/redistribution  

Until that message: **no DDL, no conversion, no flag enable, no redeploy.**
