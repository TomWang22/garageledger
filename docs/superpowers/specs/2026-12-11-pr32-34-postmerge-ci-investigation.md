# Post-merge CI investigation — PRs #32–#34

**Date:** 2026-12-11  
**Investigated SHA (main tip):** `891afce` (Merge PR #32)  
**Failed workflow:** [checks run 48693963057](https://github.com/TomWang22/garageledger/actions/runs/48693963057) · job `149676225495`  
**Live data:** personal-garage **4**, validation-rc1-276 **9**, local **1** (unchanged; migration 005 **not** applied to live public)

---

## 1. Complete CI evidence

| Step | Result |
|---|---|
| `npm test` (unit) | **pass** |
| `npm run build` | **pass** |
| `python3 tools/test_capture.py` | **pass** |
| PostgreSQL integration | **fail** — 15 tests, **13 pass / 2 fail**, exit 1 |
| Playwright browser regression | **skipped** (depends on integration step) |
| GitGuardian (PR checks) | **pass** on #32/#33/#34 |

### Failed tests (exact)

1. `claim re-keys a fixture copy in PostgreSQL and preserves its fingerprint`  
   - File: `tests/integration/auth-accounts.test.js:202`  
   - Error: `relation "public.workspaces" does not exist` (`42P01`)  
   - Stack: `liveRevisions` → line 73 → test line 203  

2. `local_account HTTP API: bootstrap, CSRF, isolation, claim, logout, password change`  
   - File: `tests/integration/auth-accounts.test.js:226`  
   - Same error from `liveRevisions` at line 227  

### CI environment (from failed step)

```
GL_DB_PASSWORD=ci-test-password
GL_DB_PORT=5545
GL_API_PORT=8787
GL_AUTH_MODE=local
GL_DEV_TOOLS=true
postgres:17 service (empty database — no migrate.sh on public)
```

### PR check comparison

| Ref | Integration | Notes |
|---|---|---|
| PR #32 branch CI | **fail** (same 2 tests) | Failure existed before merge; merged anyway |
| PR #33 / #34 branch CI | **fail** (same, stacked on #32) | |
| main @ `891afce` | **fail** | Only #32 content on main |
| main @ `c46b766` (PR #31) | **success** | Pre-auth baseline |

**Do not treat partial green (unit+build) as a green main build.**

---

## 2. Stacked PR integration audit

| PR | Declared base | Merge commit | Present on `origin/main`? |
|---|---|---|---|
| #32 | `main` | `891afce` | **Yes** (main tip) |
| #33 | `feat/pr32-auth-account-ownership` | `04c50fe` into **pr32 branch** | **No** |
| #34 | `feat/pr33-landing-app-shell` | `afb4fee` into **pr33 branch** | **No** |

`git merge-base --is-ancestor` for PR #33/#34 tips vs `origin/main` → **not ancestors**.

**Conclusion:** Only PR #32 landed on `main`. #33 and #34 were merged up the stack into feature branches, not retargeted/merged to `main`. Cumulative product UI (#33/#34) is **not** on main yet. No missing/duplicated commits on main beyond the intended #32 set; the “all three on main” assumption is false.

First commit introducing the failure: `fd95fed` (`feat(api): auth and claim routes…`) which added `tests/integration/auth-accounts.test.js` with `liveRevisions()`.

---

## 3. Isolated reproduction

- Disposable container: `postgres:17` on **127.0.0.1:5555** (`gl-ci-repro-pg`)  
- **Not** GarageLedger 5545 / Auction ETL 5544  
- Env mirrored CI: `GL_AUTH_MODE=local`, `GL_DEV_TOOLS=true`, empty DB  
- Result: **identical** 13 pass / 2 fail, same `42P01` on `public.workspaces`

Against **live** 5545 (where `public.workspaces` exists from prior installs): the same two tests **pass**, and revisions remain 4 / 9 / 1. That is why local agent acceptance looked green while GitHub Actions failed.

### Classification

| Hypothesis | Verdict |
|---|---|
| Auth/authorization product defect | **No** — auth HTTP tests that avoid `liveRevisions` pass on empty CI DB; full suite passes when public schema exists |
| Migration/schema defect in 005 | **No** — fresh 001–005 and upgrade 001–004→005 succeed on isolated schemas; idempotent re-run OK |
| Incorrect test fixture assumption | **Yes** — `liveRevisions()` requires `public.workspaces` which CI never creates |
| Missing DEV_TOOLS | **No** — CI sets `GL_DEV_TOOLS=true`; failing path is before API auth |
| Test order dependency | **No** — fails immediately on first `liveRevisions()` call |
| CI-only env difference | **Yes** — empty public schema vs developer DB with workspaces |

---

## 4. Authentication security review (from passing integration coverage)

On isolated schema + `local_account` API (test #3 body, when `liveRevisions` is fixed) and test #1/#4 already passing on CI:

| Check | Evidence |
|---|---|
| Unauthenticated `/workspace`, export, artwork | 401 (test asserts) |
| Invalid/expired session | resolveSession null after logout/password change |
| Password hashing | argon2id via `password-auth.mjs` |
| Cookie + CSRF | HttpOnly cookie; mutating without/forged CSRF → 403 |
| Login throttling | 429 after max failures; IPs hashed |
| Cross-account garage | second account isolation asserted |
| `/dev/*` in product `local_account` | 403 |
| `GL_DEV_TOOLS` without weakening product account mode | separate local-mode test; product mode keeps `/dev` closed |
| Bootstrap not repeatable | second bootstrap → 409 |
| Claim refuses validation/local; confirm phrase required | unit + integration claim tests |

**Security impact of CI failure:** none on product auth — harness only. **Do not weaken auth to green CI.**

---

## 5. Migration 005 audit (not applied to live)

- Live `to_regclass('public.accounts')` → **null** (confirmed)  
- Isolated upgrade (001–004 then 005) and fresh all-five: **OK**  
- Re-run 005: `IF NOT EXISTS` / `ON CONFLICT DO NOTHING` → safe  
- Rollback/recovery: drop `accounts`, `sessions`, `login_attempts` (and related grants); remove `005_accounts.sql` from `schema_migrations` if recorded — only after backup; no live apply in this investigation  

---

## 6. Root cause summary

| Failed test | Root cause | Product defect? | First commit |
|---|---|---|---|
| claim re-keys… | `liveRevisions()` queries `public.workspaces` on empty CI DB | **Harness only** | `fd95fed` |
| local_account HTTP API… | Same `liveRevisions()` at start/end | **Harness only** | `fd95fed` |

**Minimal correction (PR #35):** make `liveRevisions()` return `[]` (or skip) when `to_regclass('public.workspaces')` is null; keep before/after equality. Optionally assert non-empty digests only when live ids are present. No auth weakening.

**Cumulative state:** Retain #32 on main; **do not rollback**. Retarget/merge #33 then #34 onto main after #35 greens CI. Until then, main lacks landing/shell/Overview redesign.

**Regression requirements:** integration must pass on empty postgres:17 (CI-shaped) **and** on a DB that already has live workspace rows (developer-shaped).

---

## 7. Safeguards observed

- No live personal-garage mutation; no claim; no account bootstrap on live  
- No migration 005 on live public  
- Isolated repro used port **5555**; 5545/5544 untouched  
- RC1 / Colima / Auction ETL unchanged  
