# Catalog duplication → ~34.6 MB workspace (architecture only)

**Status:** investigation / design note. **No storage migration. No implementation in this wave.**  
**Superseding decision doc:** `2026-12-15-catalog-storage-separation-design.md` (Stage I).

**Freeze:** tw5126 revision 78, personal data, EVO releases 42/43, Standard-extended inactivity, #80, Tier A, infrastructure freezes remain untouched.

## Measured shape (rev 78 class workspace)

Typical UTF-8 JSON footprint when `state` is stringified:

| Slice | ~UTF-8 bytes | Role |
|---|---:|---|
| Total `state` | ~34.58 MB | Full workspace blob |
| `catalogViews` (`a9` + `asec` + `merged`) | ~23.8 MB | Per-provider + merged reference trees |
| `catalog` | ~9.97 MB | Merged mirror used by older call sites / policy fallback |
| `cars` | ~0.78 MB | Personal garage rows |

`catalog` largely duplicates `catalogViews.merged`. Provider views further replicate shared identity, schedules, and star profiles that differ only in contested metrics.

Browser cache budget is 2 MiB (`WORKSPACE_BROWSER_CACHE_BUDGET_BYTES`). Oversized hydrates write a `skipped_over_budget` sentinel — which is **not** proof that other tabs are clean.

## Why it stays large

1. **Triple materialization** — a9, asec, and merged each hold near-full car documents.
2. **Legacy `catalog` mirror** — kept so `selectCatalog` / older paths keep working without always requiring `catalogViews`.
3. **Ordinary saves already omit unchanged catalogs** when the reference fingerprint matches (`workspace-reference-fingerprint.js`), but the **authoritative PostgreSQL row** and first hydrate still carry the full trees.
4. **Selective refresh / overlays** currently assume full before/after rows for rollback fingerprints.

## Elimination options (choose later)

### A. Drop durable `catalog` mirror (preferred first cut)

- Persist only `catalogViews`.
- Make `selectCatalog(..., 'merged_strict')` read `catalogViews.merged` exclusively.
- Keep a hydrate-time ephemeral `catalog` alias in memory if needed for one release.
- **Savings:** ~10 MB durable + wire.
- **Risk:** any code still writing/`JSON.stringify`ing top-level `catalog` must be audited.

### B. Sparse provider views

- Store `merged` fully; store `a9`/`asec` as **delta documents** (only fields that disagree with merged, plus provenance).
- Expand on read inside `providerCatalogRow` / merge helpers.
- **Savings:** large when providers mostly agree (common after Prefer-provider resolution).
- **Risk:** overlay/rollback must operate on expanded or delta-aware paths; fingerprint canonicalization must stay stable.

### C. Server-side field projection on hydrate

- PostgreSQL keeps full trees (or normalized tables later).
- GET `/workspace` returns cars + thin reference stubs; details fetched per vehicle or per class.
- **Savings:** browser memory / LS pressure; not necessarily DB size.
- **Risk:** offline Backup JSON and Compare bulk need an explicit “full reference” export path.

### D. Normalized reference tables (longer horizon)

- Move star profiles / schedules out of JSONB blobs into relational or document-per-car storage with shared identity keys.
- **Out of scope** while Tier A / pointer freezes hold; would be a migration project.

## Recommended sequence (when authorized)

1. Inventory readers/writers of `state.catalog` vs `catalogViews.*` (no behavior change).
2. Implement A behind a feature flag on disposable workspaces only.
3. Measure hydrate bytes, Backup JSON size, and Compare/Collection parity on 276 unlocked.
4. Only then consider B or C; never combine with personal enrichment apply in the same change set.

## Non-goals for this note

- No schema migration.
- No tw5126 rewrite.
- No catalog publication / refresh apply.
- No change to EVO release pointers 42/43 or Standard-extended activation.
