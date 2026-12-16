# Stage I2 — Performance release pins (architecture + storage contract)

**Status:** design refinement + disposable implementation planning only. **No schema migration. No product implementation. No cutover.**  
**Baseline:** cumulative main `7f94e20` · tw5126 / personal rev **78** · `GL_DROP_DURABLE_CATALOG_MIRROR=false` (must stay false).  
**Parents:** `2026-12-15-catalog-storage-separation-design.md` (Option D end-state), `2026-12-15-catalog-mirror-dependency-inventory.md` (I0 inventory + Option D appendix), I1 Option A (inactive).  
**Remap note:** Earlier Stage I tables labeled “I2” as Option A; that work shipped as **I1**. This I2 is the Option D design spike authorized here.

## Freezes (non-negotiable)

- tw5126 revision **78**; all personal configurations read-only for this stage  
- EVO pointers **42 / 43** (providers `asec-evo` / `a9garage-evo`) untouched  
- Standard-extended inactive; #80; Tier A; live **5545**; Auction ETL **5544**; Colima; RC1; sealed backups  
- No acquisition, attestation, publication, H3 apply, personal storage conversion, or production flag enablement  
- Disposable fixtures / schemas only for any future I3+ prototypes

---

## 1. Release storage assessment

### 1.1 Existing `catalog_releases` infrastructure

| Piece | Role today |
|---|---|
| `catalog_releases(id, provider, version, source_url, sha256, kind, provenance, imported_at)` | Immutable release registry. Unique `(provider, version)`. |
| `kind` CHECK | `'catalog' \| 'evo_reference'` |
| Provider exclusivity CHECK | `(kind = 'evo_reference') = (provider IN ('asec-evo', 'a9garage-evo'))` |
| `car_versions` / `evo_parts` / `upgrade_costs` | Normalized body for EVO releases only |
| `evo_reference_pointers` | Runtime default per EVO provider; publication never writes it; personal `reference_selection.release_id` is independent |
| Loader contract | Missing / unverified pin → unavailable; **no silent fallback** (`EVO_RELEASE_UNAVAILABLE`) |

Fixture row `id=2` (`provider=fixture`, `kind=catalog`) proves non-EVO rows already coexist without touching pointers 42/43.

### 1.2 Can it represent immutable Standard provider releases?

**Yes**, without affecting EVO 42/43, if and only if:

1. New `kind = 'performance'` (do **not** overload `evo_reference`).  
2. Providers are **disjoint** from EVO: `asec`, `a9garage`, and optionally `merged` (derived). Never `asec-evo` / `a9garage-evo`.  
3. Body storage is **separate** from `evo_parts` (performance trees are star-profile maps, not EVO part graphs).  
4. No writes to `evo_reference_pointers` / `evo_reference_pointer_events`.  
5. App grants remain SELECT-only for tenants; publish remains operator-only.

The existing exclusivity CHECK already rejects mixing EVO providers with non-`evo_reference` kinds. Extending the kind CHECK is additive; rollback drops only `performance` rows.

### 1.3 Recommended body storage (schema proposal — not applied)

Prefer a **single verified JSONB payload per release** for I3 (content-addressed, fingerprint-aligned). Normalize to `car_versions` later only if query patterns demand it.

```text
-- PROPOSAL ONLY (I3). Do not apply in I2.
ALTER TABLE catalog_releases
  DROP CONSTRAINT catalog_releases_kind_check,
  ADD CONSTRAINT catalog_releases_kind_check
    CHECK (kind IN ('catalog', 'evo_reference', 'performance'));

-- Keep evo exclusivity as-is. Add performance provider allow-list:
ALTER TABLE catalog_releases
  ADD CONSTRAINT catalog_releases_performance_provider_check
    CHECK (
      (kind <> 'performance')
      OR provider IN ('asec', 'a9garage', 'merged')
    );

CREATE TABLE performance_catalog_payloads (
  release_id bigint PRIMARY KEY
    REFERENCES catalog_releases(id) ON DELETE CASCADE,
  body jsonb NOT NULL,                 -- map car_id → reference row (provider tree)
  content_sha256 text NOT NULL,        -- must equal catalog_releases.sha256
  byte_length integer NOT NULL
);

CREATE UNIQUE INDEX performance_catalog_sha_uq
  ON catalog_releases (sha256)
  WHERE kind = 'performance';

-- I3a: enforce payloads.content_sha256 = catalog_releases.sha256 via store assert
-- and/or an AFTER INSERT/UPDATE trigger that joins the parent row (CHECK cannot
-- see other tables without a trigger function).
```

**Header ↔ payload sha:** `performance_catalog_payloads.content_sha256` **must equal** `catalog_releases.sha256`. I3 store rejects mismatches; prefer a write-time trigger once DDL lands. Do not treat equality as documentation-only.

**`UNIQUE(provider, version)` vs legacy `kind='catalog'`:** `db/001.sql` uniqueness is `(provider, version)` across **all** kinds. Acquisition-style `kind=catalog` rows that already use provider `asec` / `a9garage` would collide with `performance` versions of the same label. I3a must either (a) namespace versions (`performance:<label>`), (b) migrate/forbid overlapping `kind=catalog` rows for those providers on disposable schemas first, or (c) replace the unique key with `(kind, provider, version)`. Choose (c) if disposable inspection shows colliding catalog-kind rows; otherwise (a) is enough for the first disposable register tool.

**Why not reuse `car_versions` first:** EVO assembly is part-centric; Standard performance trees are already the wire shape resolvers consume (`star_profiles`, conflicts, costs). A verified blob expands 1:1 into `catalogViews.{asec|a9|merged}` without a second packing format.

### 1.4 Release identities, fingerprints, provider compatibility, provenance

**Supersedes** Option D appendix §1 in `2026-12-15-catalog-mirror-dependency-inventory.md` on id shape: that appendix sketched a human-readable `release_id` label. **I2 locks** the EVO-consistent model — bigint surrogate `catalog_releases.id`, pins store string-decimal `release_id`, and **content identity is `sha256`**. Do not reintroduce label IDs in I3.

| Field | Definition |
|---|---|
| `id` | Surrogate bigint (same as today). Workspace pins store this as string decimal. |
| `provider` | `asec` \| `a9garage` \| `merged` |
| `version` | Operator label (ISO timestamp or import label). Subject to uniqueness rules in §1.3. **Not** the content identity. |
| `sha256` | **Content identity.** `sha256Hex(stableStringify(body))` using the same canonicalization as `workspace-reference-fingerprint.js` / EVO `sha256_verified`. |
| `kind` | `performance` |
| `source_url` | Provenance locator (file path, retained import URI, or `operator://…`). Required by column NOT NULL; not a live fetch. |
| `provenance` | JSON: `{ imported_from, imported_at, tree_car_count, tool, notes, authorized_source: true/false }`. |

**Load filter triad (I3c):** `loadRelease(pin)` must resolve by **`id` + `provider` + `kind='performance'`** and then verify **`sha256`** (and payload `content_sha256`) before returning the body. Id alone is insufficient — mirrors EVO’s `id + provider + kind=evo_reference` loader.

**Provider compatibility**

- `asec` and `a9garage` trees are independent releases.  
- `merged` is optional: either (a) **derived at read time** via existing `mergeReferences` + workspace policy, or (b) a stored release keyed by `(asec_sha, a9_sha, policy_id, policy_version)` when derivation cost exceeds the Tier A budget. Default plan: **derive first**; promote to stored `merged` only after disposable benches prove need.  
- Cross-provider conflicts stay inside row `raw.conflicts` exactly as today — no new conflict store.

**No new reuse attestations**

Importing already-authorized reference trees into `catalog_releases` is a **storage registration**:

- Records hash + provenance of bytes already accepted under prior Stage H/I gates.  
- Does **not** create publication events, reuse-attestation rows, or change “authorized for product reuse” status.  
- Does **not** replace H3 apply / selective refresh authorization.  
- Personal overlays remain personal; they are never promoted into shared releases by this path.

### 1.5 Representing existing authorized reference data and personal overlays

| Material | Representation |
|---|---|
| Current embedded `catalogViews.asec` / `.a9` | Registered as `performance` releases (hash of each tree). |
| Current embedded `catalog` / `catalogViews.merged` | Ephemeral derivation on expand, **or** optional `merged` release if stored. |
| Venom-class surgical A9 nitro overlays already in trees | If present in the imported tree, they are part of that release’s bytes (historical snapshot). |
| Future / divergent personal corrections | `state.catalog_overlays[carId]` (personal only) — see §2. |
| Prefer-provider / manual `performance_source` | Stays on the car row (unchanged). |
| EVO `reference_selection` | Unchanged; continues to pin EVO release **43**/asec-evo **42** via existing tables. |

---

## 2. Personal workspace contract

### 2.1 Versioned slim format (`pins-v1`)

Additive fields on `garageledger-1` (no schema string break). Marker:

```jsonc
{
  "schema": "garageledger-1",
  "workspace_storage": "pins-v1",          // absent ⇒ legacy embedded
  "cars": [ /* unchanged personal rows */ ],
  "imports": [ /* unchanged */ ],
  "meta": { /* policy, prefs — unchanged */ },
  "reference_pins": {
    "asec": { "release_id": "…", "sha256": "…", "provider": "asec" },
    "a9":   { "release_id": "…", "sha256": "…", "provider": "a9garage" },
    "merged_policy": { "id": "merged_strict", "version": 1 }
  },
  "catalog_overlays": {
    "<carId>": {
      "patch": { /* RFC 7396 JSON Merge Patch against the provider row */ },
      "provenance": { "kind": "manual_correction|prefer_diff|import", "at": "…", "note": "…" },
      "base_sha256": "<sha of provider row before overlay>",
      "base_provider": "a9garage|asec|merged"
    }
  }
  // Durable pin form OMITS catalog + catalogViews.
  // Legacy form keeps them; may also carry reference_pins during dual-write.
}
```

**Personal configurations** (parts, EIP, EVO equipped, manual performance, observations, blueprint inventory) remain exclusively under `cars[]` / `imports[]` — never folded into shared releases.

### 2.2 Dual-read behavior

| Stored shape | Read path |
|---|---|
| Legacy only (`workspace_storage` absent; embedded trees present) | Today’s path. I1 expand still applies if Option A marker present. |
| Dual-write (pins + embedded) | Prefer pins: verify sha → expand → apply overlays → compare fingerprint to embedded; mismatch → fail closed (`REFERENCE_PIN_DRIFT`). |
| Pins-only (`pins-v1`, no trees) | Load payloads by `(release_id, sha256)` → verify → merge/derive → apply overlays → expose legacy shape to resolvers / HTTP. |

**Wire / export:** GET `/workspace`, `/workspace/export`, and Backup JSON always emit the **expanded legacy shape** plus pins/overlays when present (portability). HTTP size may stay large until a later thin-GET (Option E) is authorized.

**Writes (future I3+ disposable only):**

- Dual-write phase: persist pins + embedded until parity soak passes.  
- Pins-only phase: persist pins + overlays; omit trees.  
- `GL_DROP_DURABLE_CATALOG_MIRROR` stays **false**; Option A is not stacked under pins-only (I1 appendix §8). Retire Option A after pins dual-read lands.

### 2.3 Tier A, concurrency, corrections, EVO, history

| Concern | Contract |
|---|---|
| Tier A omit-save | Fingerprint material becomes `{reference_pins, catalog_overlays}` (canonical). During dual-read, server accepts either legacy tree fingerprint or pins fingerprint if the client acknowledged that form. |
| Revision concurrency | Unchanged `workspaces.revision` CAS. |
| Manual corrections | `catalog_overlays` + existing car-level `performance_corrections` / `manual_performance`. Overlay `base_sha256` prevents silent re-apply across release bumps. |
| EVO selections | `cars[].evo_configuration.reference_selection` + tables 42/43 — **orthogonal** to performance pins. |
| Historical observations | `imports[]`, car `history[]` unchanged. |
| Provider preference | `meta.policy` / per-car `performance_source` unchanged. |

### 2.4 Missing pinned release — no silent fallback

If any pin’s release is absent, sha mismatch, or payload missing:

1. GET returns `reference_status: 'missing_release'` (and per-provider detail), **pins unchanged**, **no fabricated catalogViews**.  
2. Resolvers surface “reference unavailable” (same fail-closed family as `EVO_RELEASE_UNAVAILABLE`).  
3. Saves of personal car/meta fields still succeed; pins pass through untouched.  
4. Repair = re-import identical bytes (same sha) **or** explicit operator re-pin. **Never** auto-re-pin to “latest”.

---

## 3. Migration and recovery design

### 3.1 Deterministic expand (pins → legacy)

```text
expandPinsV1(state, loadRelease):
  assert workspace_storage == 'pins-v1'
  asec = verify(loadRelease(pins.asec))
  a9   = verify(loadRelease(pins.a9))
  merged = deriveMerged(asec, a9, pins.merged_policy)   // or verify(loadRelease(pins.merged))
  views = { asec, a9, merged }
  applyOverlays(views, state.catalog_overlays)          // fail if base_sha256 mismatches target row
  catalog = aliasOrClone(views.merged)
  return { ...state without storage-only markers, catalog, catalogViews: views }
```

Expand must be **byte-stable** for a fixed `(pins, overlays, policy)` so fingerprints and 276-car parity are reproducible.

### 3.2 Raw-SQL / tool inventory (blocking before any non-disposable enablement)

Inherit I0 group G; I2 adds pin-awareness requirements:

| Class | Examples | I2 requirement |
|---|---|---|
| Raw SQL R/W | `inject_catalog_views_276`, accept_*_276, `apply_asec_focus_*` | Must call `expandPinsV1` / `expandCatalogMirror` before touching `state.catalog` |
| Raw SQL R | audits, venom dry-run, coverage scripts | Same expand gate |
| API consumers | Settings save, durable save, export | Dual-read via `readPersonalState` |
| Backup / restore | `ingest`, Settings restore, `/workspace/export` | Export expands; restore prefers pins when hashes present else registers embedded trees as releases |
| Recovery | `evo-release-recovery` (md5 whole row) | Document that pins-only rows change whole-row md5; content identity is release sha + pin set |
| Normalized projection | `personal_garages.catalog_cache` | Dual-write: cache expanded or store pin stub + marker; decision locked in I3 |

**Blocking prerequisite (carried from I1):** wrap every raw-SQL consumer before any non-disposable Option A **or** pins enablement.

### 3.3 Portable backups and independently recoverable releases

| Artifact | Contents |
|---|---|
| Backup JSON / export | Expanded `catalog` + `catalogViews` **and** `reference_pins` + `catalog_overlays` |
| Sealed RC / offline | Keep embedding trees (retention §3.5) |
| Release registry | Recoverable by re-importing backup trees: hash → upsert `performance` release → re-pin |

Restore algorithm:

1. If pins present and all shas exist locally → pin form (optionally drop trees on next disposable save).  
2. Else if embedded trees present → register as releases (sha-verified) → set pins → keep legacy or convert.  
3. Else → reject restore (`UNRECOVERABLE_REFERENCE`).

### 3.4 Atomic conversion, rollback, retention, missing-release recovery

**Conversion (disposable only, future):**

1. Register asec/a9 trees → releases (transaction).  
2. Write dual-write row: pins + embedded + `workspace_storage: 'pins-v1'` (or transitional marker).  
3. Verify expand fingerprint == legacy fingerprint.  
4. Only then omit trees on a subsequent save under an explicit disposable flag (not `GL_DROP_DURABLE_CATALOG_MIRROR`).  
5. Single transaction per workspace row; failure leaves legacy intact.

**Rollback:**

1. Expand pins → write full legacy row.  
2. Clear `workspace_storage` / pins-only markers (optional keep pins for audit).  
3. Releases retained (no delete on rollback).

**Retention:**

- Retain while referenced by any workspace pin, overlay `base_sha256`, EVO pointer, or sealed backup manifest.  
- GC mark-and-sweep with ≥90-day grace; **never** GC releases cited by sealed RC backups.  
- Export must keep embedding trees so restore can re-create releases.

**Missing-release recovery:** re-import identical payload (same sha) or explicit re-pin; never silent latest.

---

## 4. Compatibility and failure-mode matrix

| Scenario | Expected behavior |
|---|---|
| Legacy row, flag off (today) | Unchanged |
| Option A compacted row, flag off | Expand via I1 marker; still legacy wire |
| Pins + embedded dual-write | Prefer verified pins; drift → 409/`REFERENCE_PIN_DRIFT` |
| Pins-only, releases present | Expand; wire legacy |
| Pin sha mismatch | Fail closed; no catalog fabrication |
| Release row missing | `reference_status: missing_release` |
| Overlay `base_sha256` mismatch | Overlay withheld/stale; do not apply |
| EVO pin 42/43 missing | Existing EVO unavailable path; independent of performance pins |
| Backup without pins | Legacy ingest |
| Backup with pins, empty registry | Import trees as releases then pin |
| Tenant tries to UPDATE `catalog_releases` | Denied (operator-only) |
| Accidental use of `asec-evo` as performance provider | Rejected by CHECK |
| Enable `GL_DROP_DURABLE_CATALOG_MIRROR` on tw5126 | Hard-blocked (I1); I2 does not change this |

---

## 5. Benchmark plan (disposable 276-car)

**Fixtures:** synthetic / disposable schemas on PG **5556** only; sized to rev-78 class (~34.6 MiB UTF-8 legacy). Never tw5126 / `fdd44f8b`.

| Metric | Definition | Compare |
|---|---|---|
| Durable JSONB | UTF-8 `workspaces.state` + TOAST `pg_column_size` | legacy vs dual-write vs pins-only |
| HTTP transfer | GET `/workspace`, full PUT, omit PUT body bytes | must document expand-on-read (GET may stay large) |
| Server heap | V8 heapUsed delta parsed row / after expand | |
| Client heap | After parse+ingest of GET body | |
| Browser-cache eligibility | Encoded cache vs 2 MiB budget | pins-only stub may fit; expanded session may not |
| Save latency | `savePersonalState` profile + e2e API | include release load / verify cost |
| Hydration latency | server expand+annotate; client ingest | |
| Backup size | export JSON UTF-8 | expect ~legacy (expanded) |
| **276-car calculation parity** | For every unlocked car: `calculateReferenceRank` + `resolvePerformanceSnapshot` (and Shelby EVO path where equipped) equal across legacy vs expand(pins) | **hard gate** for any dual-write soak |

Distinguish explicitly (I1 lesson): **serialized durable ≠ HTTP ≠ RAM**.

Evidence destination (future): `docs/superpowers/evidence/stage-i2-performance-pins/`.

---

## 6. Independently reviewable implementation PR breakdown

Planning only — **no code in I2**. Suggested later PRs (each disposable-gated, CI/GG, report-before-merge):

| PR | Title | In | Out |
|---|---|---|---|
| **I2** (this) | Architecture + plan docs | Specs/plans only | Schema, code |
| **I3a** | DDL: `kind=performance` + `performance_catalog_payloads` + grants | Disposable migrate on 5556 | Pointer / EVO changes; tw5126 |
| **I3b** | Operator register/verify tool (hash import, no attestation) | Import fixture trees → releases | Publication, H3 apply |
| **I3c** | `expandPinsV1` + dual-read in `readPersonalState` / `ingest` / fingerprint | Unit + 5556 integration | Pins-only default; flag on frozen owners |
| **I3d** | Overlay apply + stale `base_sha256` | Venom-shaped fixtures | Writing overlays on personal account |
| **I4a** | Export/backup expand + restore register-or-pin | Portable backup tests | Sealed backup rewrite |
| **I4b** | Raw-SQL tool expand gate (I1 blocking list) | All group G tools | Behavior change on frozen rows |
| **I4c** | Disposable 276 benches + **parity gate** | Evidence JSON | Production enable |
| **I5** | Ops-gated pins-only save on disposable accounts | Explicit new env (not Option A flag) | tw5126, 5545, cutover |

`GL_DROP_DURABLE_CATALOG_MIRROR` remains **false** throughout; do not reuse it for pins-only.

---

## 7. Non-goals (I2)

- No `db/*.sql` applied  
- No product code, flags, or env changes on accept stack beyond documenting `=false`  
- No tw5126 conversion  
- No reference refresh apply / attestation / publication  
- No EVO 42/43 movement  
- No I3–I5 implementation in this authorization

**Stop line:** design + disposable implementation plan only. Return for review before any schema migration or product implementation.
