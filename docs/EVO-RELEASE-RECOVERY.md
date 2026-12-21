# EVO release recovery (Stage G)

Recovery tooling for the EVO release path: personal `evo_configuration` saves
(reference selection, equipped components, active mode), versioned EVO catalog
releases with their pin metadata, and the runtime pointers. Everything here
writes **only** to the isolated acceptance server on **5556**
(`gl-ci-accept-pg`). Retired Compose 5545 and Auction ETL 5544 are never addressed, and no
EVO pointer is ever activated.

Read [BACKUP-AND-RECOVERY.md](BACKUP-AND-RECOVERY.md) for account password recovery.
The older `gl-backup.sh`, `gl-verify-backup.sh`, `gl-restore-rehearsal.sh` and
`gl-safe-start.sh` scripts target the RC1 freeze on 5545 and are not part of this runbook.

## What is protected

| Item | Where it lives | How it is recovered |
|---|---|---|
| Accounts, sessions, account → workspace ownership | `accounts`, `sessions`, `workspaces` | `pg_dump -Fc` of 5556 `garageledger` |
| Personal EVO saves (`car.evo_configuration`) | inside `workspaces.state` | same dump; per-config inventory + fingerprints in `evo/snapshot.json` |
| Versioned EVO releases (`kind='evo_reference'`) | `catalog_releases`, `car_versions`, `evo_parts` (migration 006) | same dump; canonical content re-hashed into `evo/releases/*.json` |
| Release recovery source | `~/GarageLedger-Backups/evo-reference/evo-reference-normalized.json` (private) | copied into `evo-reference/` with the publish dry-run fingerprints |
| Runtime pointers + event log | `evo_reference_pointers`, `evo_reference_pointer_events` | same dump; compared row by row |

## Recovery checks

`tools/evo-release-recovery.mjs` classifies every saved configuration the same
way the runtime loader would serve it:

| Status | Meaning |
|---|---|
| `recoverable` | pinned release is retained, the vehicle is in it, every recorded component id exists in it |
| `recoverable_incomplete` | as above, but some slots are not recorded yet (not an error) |
| `standard_mode` | player chose Standard; no release needed |
| `provider_unselected` | EVO Tuned without a provider |
| `pointer_inactive` | provider chosen but no release id saved, and no active pointer |
| `catalog_not_migrated` | migration 006 is absent on that database |
| `release_unavailable` | pinned release is retired / missing, or belongs to another provider |
| `release_vehicle_missing` | release exists but has no row for this vehicle |
| `component_missing` | a recorded component id is not in the served release |

The snapshot also reports pin metadata (which saves pin which release), release
SHA-256 recomputed from stored rows, and an isolation summary (account-owned
workspaces, legacy slots, `account:` workspaces with no account row).

## Backup

```bash
./scripts/gl-evo-backup.sh stage-g
```

Validates that `gl-ci-accept-pg` is bound to 127.0.0.1:5556, then writes
`$GL_BACKUP_ROOT/evo-recovery-<label>-<ts>/` with the dump, roles, TOC check,
read-only recovery snapshot, private reference artifacts, the publish dry-run,
`manifest.json`, `RECOVERY.md`, `CHECKSUMS.sha256` and `BACKUP_STATUS`
(`COMPLETE`, or `INCOMPLETE` if any step failed).

## Disposable restore rehearsal

```bash
./scripts/gl-evo-restore-rehearsal.sh "$GL_BACKUP_ROOT/evo-recovery-stage-g-<ts>"
# KEEP_REHEARSAL=1  keep the rehearsal databases for inspection
# GL_EVO_REHEARSE_RELEASES=0  skip phases 2–3 (release republish + round trip)
```

Rehearsal databases are named `gl_restore_rehearsal_<ts>_{a,b}` on the 5556
server. Creates and drops go through prefix-guarded helpers in `gl-lib.sh`, so
they cannot touch `garageledger` or `postgres`.

| Phase | Proves |
|---|---|
| 0 | checksums verify; read-only snapshot of the 5556 source (drift since backup reported) |
| 1 | the dump restores and matches the backup snapshot (accounts, workspaces, configs, releases, pointers, pins, checks) |
| 2 | 006 applies, the backed-up private document republishes to the **same** release fingerprints, a synthetic account seeded with one save per recovery outcome classifies as expected, release content files re-hash, pointer stays inactive |
| 3 | dump → restore round trip of the published database preserves releases, pins, configs and checks |
| 4 | the 5556 source is unchanged by the rehearsal |

Evidence: `<backup>/rehearsals/<ts>/` (`phases.env`, per-phase JSON).

## Cross-account isolation

`tests/integration/evo-cross-account-isolation.test.js` (disposable schema on
5556) signs in two accounts that pin different releases and checks: each sees
only its own pins, a foreign `?workspace=` is ignored, a swapped cookie/CSRF pair
gets 403, anonymous gets 401, an `ownerKey` in the body is rejected, and the
catalog payload is identical for every caller and contains no personal data.

## Startup and payload measurements

```bash
node tools/evo-release-measure.mjs --build --api --out=$HOME/GarageLedger-Backups/evo-stage-g-measure-<date>.json
```

`--build` builds into a temp dir and reports asset raw/gzip bytes plus a check
that private reference content is not bundled. `--api` publishes into a
throwaway schema on 5556, cold-starts the API against it, and times the
release list, every per-car lazy load (pinned), the unpinned load, and the
total for the Stage F cohort. The schema is dropped afterwards.

## Browser regression (D + E + F)

Automated: `npx playwright test e2e/evo-stage-g-regression.spec.js` (synthetic
fixture, mocked API, asserts no writes and no page errors). Manual checklist on
the isolated UI (5191) with a synthetic account:

- [ ] Collection: pinned EVO Tuned car shows the chip, calculated rank and `EVO calculated`; a retired pin shows no EVO rank
- [ ] Lazy loads: one `/catalog/evo-reference/<car>` per cohort car, carrying `asec_release` / `a9garage_release` from the save; none for non-EVO cars
- [ ] Compare: provenance `EVO calculated` only on the pinned car
- [ ] Completion → EVO configuration review: calculable row resolved; retired pin and flag-only car blocked with a next step
- [ ] Import & Review → EVO review: priority order; **Open EVO reconciliation** deep-links to the same cohort
- [ ] Nothing is written until **Save to PostgreSQL**

## Desktop / mobile HCI capture

```bash
node tools/evo-stage-g-hci-capture.mjs   # → ~/GarageLedger-Backups/evo-stage-g-hci-<sha>/
```

Captures the five screens above at 1440×900 and 390×844 (touch) against the
synthetic fixture and writes `manifest.json` plus a `NOTES.md` acceptance sheet
with horizontal overflow, interactive targets under 44 px on mobile, page
errors and write attempts per step.
