# Custom Build player-first redesign + individual-effect feasibility

**Date:** 2026-12-11  
**Kind:** Operator-acceptance correction before RC2  
**Base:** cumulative main `8af520c` (or later verified main)  
**Status:** Design **approved** (Option A + refinements) · catalog-wide rank audit **complete** · experimental rank solver **not authorized for implementation yet**  
**Leave-state:** UI 5191 / API 8791 / PG 5556 · no tw5126 mutation · no live 5545/5544 changes · no RC2 tag · no permanent cutover

Related: [A9-RANK-REFERENCE-AUDIT.md](./A9-RANK-REFERENCE-AUDIT.md) · plan `docs/superpowers/plans/2026-12-11-custom-build-player-redesign.md`

---

## Problem

Operator acceptance on the real `tw5126` account found Custom Build still confusing after PR #48. The sheet mixes owned stars with reference profile, build config with observations/candidates, and dual save actions.

Players need:

1. How many stars does this car currently have?
2. Is it stock, partially upgraded, regular-maxed, or fully upgraded?
3. How many EIPs are installed per attribute?

---

## Feasibility (audited)

### Retained catalogs

Validated individual EIP **stat** and **rank** coverage remains **0** in ASEC/A9 normalized catalogs.

Usable today: cumulative owned-star slot limits, stock/no-EIP/gold-max/per-star package endpoints, cost schedules.

### A9 `api_rank.json` (catalog-wide)

See the audit report. Headline counts:

- **344 / 344** rank rows identity-mapped
- **344 / 344** gold-max epic-sum exact reconciliations vs no-EIP→gold Δrank
- **0 / 702** mid-star full-package steps explained by new EIP ranks alone
- **152** cars with mid-star asymmetric epic maps
- **9** zero-EIP cars (still carry nonzero epic rank numbers — treat as N/A, not applicable)
- **10** details cars missing rank rows
- **2** ASEC↔A9 endpoint disagreements on overlap

Exact package-sum match ⇒ `endpoint_reconciled` only. **Never** auto-set `rank_validated`.

---

## Approved product approach

### Hierarchy (primary Custom Build)

1. Vehicle identity  
2. Editable **owned stars** `1…vehicle max` (unlocked). Draft until Save. Reducing stars does not silently strip parts; flag conflicts; preserve BP freshness rules.  
3. **Upgrade status** chips (see collapse rule below)  
4. Per-attribute **EIP editor** with explicit `installed/max` (e.g. `1/2`)  
5. Build performance / upgrade-effect presentation (below)  
6. Compact remaining costs (current-star vs gold-max)  
7. Collapsed **Performance observations**  
8. Reference profile + candidate management under **Advanced** only  

### Upgrade status options

- Stock  
- Partially upgraded  
- Maxed without EIPs  
- Maxed with custom EIPs  
- Fully upgraded at current stars  
- Full gold-max  

**Collapse rule:** when owned stars already equal catalog max, do **not** show both “Fully upgraded at current stars” and “Full gold-max” if they describe the identical configuration — show a single full-max option.

Unknown caps ⇒ refuse presets that need them. Never silently convert unknown installed configuration into a confirmed maxed build. Arbitrary partials remain editable via Advanced.

### EIP editor

Per attribute:

- Explicit **installed/max** count (e.g. `1/2`)
- Missing count
- ± steppers or clickable slots
- Installed vs missing colors; unknown slots distinct
- Limit `0` ⇒ **N/A** (not missing); ignore inapplicable source epic rank numbers
- Unknown installed remains blank/unknown (≠ 0)

### Build performance column (refined)

Do **not** label a no-EIP→full-EIP endpoint range as “current build.”

For each attribute show:

| Field | Rule |
|---|---|
| Installed/max EIPs | From draft + owned-star caps |
| Missing EIPs | Known only when installed known |
| Build stat | Exact when supported; else **unknown** unless optional estimate enabled |
| Applicable full-EIP target | Endpoint at applicable star / gold as labeled |
| Missing stat gain | Only when build + target known, or estimate explicitly on |
| Individual stat gain / EIP | Validated effect if present; else optional equal-increment interpolation (**off by default**, labeled) |
| Source-reported rank / EIP | Show when acquired `source_reported` epic rank exists; label unvalidated |

### Provenance-aware rank references (design only until reviewed)

```text
rank_reference[attr].epic = {
  value: integer,
  provenance: "source_reported" | "endpoint_reconciled" | "independently_validated",
  source: { provider: "a9garage", method, acquired_at, ... },
  rank_validated: false  // unless independently_validated
}
```

Keep source-reported, endpoint-reconciled, and independently validated distinct. Production gates unchanged.

### Experimental rank preview (design reserved — **do not implement yet**)

Opt-in, off by default, separate from primary UI:

- Requires compatible source-reported epic ranks + pinned baseline endpoint + known installed counts
- Label every additive result **experimental / unvalidated**
- Withhold under EVO/OC, missing data, ASEC/A9 baseline disagreement, or asymmetric uncertainty the preview cannot represent honestly
- **Forbidden surfaces:** Auto, Collection garage-rank sorting, Compare, verified evidence, Analytics completion, production candidates

Implement only after operator review of the catalog-wide audit.

### Confirmation workflow — **Option A (approved)**

One primary **Save configuration**:

1. If nothing changed → do not create/confirm; tell the operator.  
2. Otherwise open a short confirmation summarizing:
   - owned-star draft changes
   - upgrade status / parts / EIP changes
   - whether actual observations will be recorded  
3. Save edited observations **only** when the operator explicitly confirms they apply to the new configuration (freshness).  
4. Preserve historical observations; flag incompatible contexts / stale.  
5. Hide candidate-management terminology from the normal path.  
6. Cancel remains mutation-free.

### Locked vehicles

Blueprint progression primary. Custom Build shows a short locked summary; no EIP editing as if unlocked.

### Preserve

Advanced Configuration (incl. reference profile), Blueprint, Artwork, Compare, Investment, Analytics, dual cost accounting, observation independence, unknown≠zero, evidence safeguards.

---

## Acceptance criteria (implementation phase)

- Owned stars + EIP counts editable without touching reference profile or observations  
- Display `installed/max`; unknown / 0 / N/A preserved  
- Maxed presets refuse unknown caps  
- Redundant full-max chips collapsed when owned = max  
- Option A confirmation; no save when unchanged; Cancel clean  
- Optional stat interpolation off by default; never overwrites observations  
- No experimental rank solver until audit sign-off  
- Mutation tests: disposable fixtures only  
- tw5126 password/UUID/garage freeze; live 5545 stays 4/9/1; ETL/RC1/backups untouched  
- No live cutover / RC2 tag  

---

## Decisions locked

| Item | Decision |
|---|---|
| Save UX | **Option A** |
| UI direction | Configuration-first hierarchy approved |
| Experimental rank solver | **Blocked** until audit review |
| Credential / garage automation on tw5126 | Forbidden |
