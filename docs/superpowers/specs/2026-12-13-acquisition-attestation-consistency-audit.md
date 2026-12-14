# Acquisition attestation consistency audit

**Status:** Read-only audit. Existing references were **not** deleted or disabled.  
**Principle:** Operator attestation (`reuse_authorized: true`) is **not** equivalent to a provider license.

## Flag semantics (repo)

| Flag | Meaning |
| --- | --- |
| `reuse_authorized` | Operator attestation for local personal catalog use — not a license determination |
| `redistribution_authorized` | Separate public redistribution claim; must stay false without an explicit redistribution grant |

## Inventory (normalized envelopes)

| Artifact | `reuse_authorized` | Redistribution note / flag | Consistency issue |
| --- | --- | --- | --- |
| `private/a9-details-normalized.json` | `true` (`--attest-local`) | Acquisition text: redistribution **not established** | Attestation present without recorded provider written grant |
| `private/a9-lite-normalized.json` | `false` | not established | Consistent with “no attestation” |
| `private/asec-cohort-normalized.json` | `true` (`--attest-local`) | not established; ASEC Terms forbid reproduction without permission | Highest tension: attestation vs ASEC ToS wording |
| Off-repo `a9garage-rank-normalized-preview.json` | `false` | `false` | Consistent; do not flip without written A9Garage grant |
| EVO reference documents | false / blocked if redistribution true | EVO publisher requires `--attest-reuse` | Stricter tooling than standard `catalog.mjs` |

## Publisher behavior gap

`tools/catalog.mjs` historically **warned** on `redistribution_authorized: true` but still published if `reuse_authorized` was true. That is too open. Workstream B fails closed: refuse publish when `redistribution_authorized: true` unless an explicit, separately documented redistribution grant mechanism exists (default: always refuse).

## Recommended stance (no automatic disable)

1. Leave existing attested details/ASEC references in place so personal/calculator workflows keep working.
2. Do not treat those attestations as proof of provider permission for **new** rank-table publication.
3. Record written A9Garage permission (Workstream A draft) before any `a9garage-rank` `reuse_authorized: true`.
4. Optionally, later, attach grant receipts to ops notes for details/ASEC without mass-disabling catalogs.

## Mutations this audit

None. No catalog rows deleted, no pointers moved, no workspace writes.
