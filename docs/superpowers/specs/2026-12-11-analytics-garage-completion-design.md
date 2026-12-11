# Garage Completion Analytics — design (Workstream F)

- **Base:** `aa140688ae5ecc74ec0db4e09ad9884fefb0a84c`
- **Expected PR:** #47
- **Status:** Approved for implementation (operator brief 2026-12-11)

## Credential / login diagnosis (non-destructive)

| Check | Finding |
|---|---|
| Isolated target | API 8791 / DB **5556** / `GL_AUTH_MODE=local_account` |
| Account identity | `tw5126` UUID `fdd44f8b-123a-4997-b455-e47e9743ed88` matches DB |
| Credential file | mode `0600`; **colon-KV text**, not JSON |
| Freshness | file `rotated_at` **09:27:25Z** vs DB `password_changed_at` **09:34:55.687Z** → file is older than freeze stamp |
| Classification | Prior HCI failures include JSON-parse miss (empty body → `INVALID_CREDENTIALS`) and possible stale password after freeze |
| Action | **Do not** rotate/reset/overwrite file or run recovery CLI. Automated acceptance uses **disposable fixtures**. |

## Architecture

New pure module `src/garage-progression.js` aggregates from canonical car state + catalog schedules + existing eligibility helpers (`stock-config`, `gold-max-config`, `no-eip-config`, `selected-profile-config`, `blueprint-progression`, `confirmation-provenance`, `collection-evo`).

**Overlapping dimensions** (independent tallies): ownership, star progression, EVO status, blueprint readiness, confirmation status.

**Mutually exclusive standard-completion categories** (one per unlocked car with known parts path): stock / partial / regular-maxed-at-stars / no-eip-max / partial-eip / fully-upgraded-at-stars / gold-max / unknown-unsupported.

Do not infer parts from stars/rank. Unknown EVO ≠ false. Unknown inventory ≠ zero.

### Task 1 counting contract

- Count active unlocked cars plus current locked roster records. Only ownership and blueprint readiness/inventory include locked cars. Use the same policy-selected catalog for both counts and predicates.
- Compare installed parts to cumulative, per-metric caps at **owned** stars. The selected profile is a preset input, not evidence of installed upgrades. Unknown or contradictory catalog max stars have their own star bucket.
- Explicitly zero parts are stock. Maxed regular parts with unknown EIP fields are regular-maxed, not No EIP or fully upgraded. With all applicable slots known and filled, classify as fully upgraded below max or gold-max at max. A zero-slot gold-max also matches the overlapping no-EIP parts package, but only counts once in the exclusive breakdown.
- Preset eligibility, acceptance-tooling provenance, operator confirmation, and installed parts are independent. “Not prepared” in the historical comparison means unconfirmed; `goldMaxWithoutEvo` requires an explicit `false` and excludes unknown EVO.
- `compareToHistoricalBaseline` reports `{current, historical, delta}` per metric (`delta = current - historical`). It is diagnostic only; run `node --test tests/garage-progression.test.js` to exercise the comparison with a disposable fixture.

## UI

Primary **Analytics** (`OverviewDashboard`) becomes garage progression: KPIs, star chart, standard breakdown, EVO, per-class, BP summary, resource disclosures. Performance evidence moves to expandable diagnostics.

Metric chips open Collection via existing filters + narrowly scoped completion query params / preference hooks — same predicate for count and filter.

## Acceptance

Recompute live vs historical baseline; report deltas. Full suites + screenshots. Conditional merge per gates.
