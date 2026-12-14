# Draft: A9Garage reuse permission request

**Status:** Draft for operator review only. **Do not send** until the operator approves the text and recipient.  
**Does not** set `reuse_authorized: true`. Does not publish `a9garage-rank`.

---

## Suggested recipient

Maintainer / rights holder of the A9Garage project and associated public data mirrors (including the `api_rank` dataset published via a9garage.pages.dev and any GitHub backup mirrors such as `LostKnight-hz/a9garage-backup-data`).

*(Operator: confirm the correct contact channel before sending.)*

---

## Suggested subject

Request for permission to reuse A9Garage `api_rank` data in a local personal garage app (GarageLedger)

---

## Suggested body

Hello,

I am writing to ask permission to reuse a copy of the A9Garage vehicle rank reference dataset (`api_rank`) in a **local, personal, non-commercial** application.

### About GarageLedger

GarageLedger is a private garage-management tool I run for myself on my own machine. It helps track Asphalt 9 cars, installed upgrades, and calculated ranks. It is not a commercial product, not a public data redistribution service, and not affiliated with Gameloft or with A9Garage.

### Dataset we already hold (for identification only)

We retained a copy of the publicly posted `api_rank` JSON for evaluation:

| Identifier | Value |
| --- | --- |
| Logical artifact | A9Garage `api_rank` (`{"v":1,"d":{…}}`) |
| Record count | 344 cars with `rk` / `pr` tables |
| SHA-256 (raw) | `a5983f7ac7b5ad226c479e696a19b6f8dd6018683173e7e6b8e15642393cb1b4` |
| Size | 75,980 bytes |
| Normalized preview SHA-256 | `fa896ca5a90c502002ae0cf0562ea598504384f3dbc6dc415ffdd6d5d2f9285f` |

We have **not** published this dataset in our public Git repository and have **not** enabled it in our live personal catalog pending your permission.

### What we would like permission to do

If you agree, we would like to:

1. **Retain** the dataset privately off our public repository.
2. **Normalize** it into an internal reference format for local Postgres (rank stage tables and per-import rank contributions only).
3. **Use it privately** inside GarageLedger to calculate a vehicle’s **rank** from installed upgrade counts (stages / common / rare / epic imports).
4. Serve those derived references only through **authenticated, local** application access on the operator’s machine (loopback), not as a public data dump.

### What we are not asking for (unless you grant separately)

- Publishing the raw `api_rank` file (or equivalent) in a public repository.
- Redistributing the dataset to third parties.
- Claiming affiliation with A9Garage or Gameloft.
- Any commercial use.

If public redistribution were ever needed later, we would ask for **separate, explicit** permission.

### Optional clarifications that would help

- Whether the above private local use is acceptable for this checksum / current `api_rank` generation.
- Whether you prefer attribution text, a link back to A9Garage, or any other conditions.
- The best ongoing contact if the dataset format changes.

Thank you for building and maintaining A9Garage, and thank you for considering this request.

Best regards,  
[Operator name]  
[Contact]

---

## Operator checklist before sending

- [ ] Confirm recipient and channel (email / GitHub issue / Discord / other).
- [ ] Confirm display name and contact.
- [ ] Confirm whether to mention GarageLedger’s public GitHub URL.
- [ ] Do **not** attach the full raw dataset to the message unless the recipient asks.
- [ ] After a written grant, record the grant date, scope, and checksums in an off-repo ops note before any `reuse_authorized: true` attestation.
- [ ] Keep `redistribution_authorized: false` unless a separate redistribution grant exists.
