# Post-merge stabilization — PR #45 (Workstream D)

**Date:** 2026-12-11  
**Cumulative main:** `c533d26da5e63b70612967119314588025ba30a7` — *Merge pull request #45 from TomWang22/feat/persistent-vehicle-artwork*

## CI / GitGuardian

| Check | Result |
|---|---|
| GitHub Actions `checks` on merge commit | **success** ([run 48858612641](https://github.com/TomWang22/garageledger/actions/runs/48858612641)) |
| GitGuardian Security Checks (PR #45) | **pass** (independent of Actions job) |

## Isolated stack

Served cumulative main on **UI 5191 / API 8791 / PG 5556** after restart (API pid refreshed post-merge).

- `GET /artwork-manifest` → `401 Authentication required` (expected anonymous)
- `GET http://127.0.0.1:5191/private/image-registry/…` → **404** (Vite deny)
- Live **5545** revisions unchanged: `personal-garage` **4**, `validation-rc1-276` **9**, `local` **1**
- Auction ETL **5544** listening; Colima/RC1 untouched
- tw5126 on 5556: UUID `fdd44f8b-123a-4997-b455-e47e9743ed88`, `password_changed_at` `2026-12-11 09:34:55.687+00` (unchanged)

## Playwright — the 11 skips

Local full-suite run reported **34 passed / 11 skipped**. Those skips are **environment gates**, not product failures:

| Count | Gate | Specs | Product coverage if run |
|---|---|---|---|
| 6 | `GL_VISUAL_CREDENTIALS_FILE` unset | `authenticated-home` PR39 describe | Signed-in Home hub, nav, policy tallies, visual viewports |
| 2 | same credentials file | `collection-usability` | Populated tw5126 Collection HCI / Compare handoff |
| 2 | credentials or offline backup | `blueprint-progression` | Star/BP progression on isolated garage |
| 1 | `HCI_AUDIT_SCREENSHOTS=1` | `collection-compare-hci` audit shot | Optional screenshot dump |

They **do** cover outstanding product behavior (real account UX), but only when the mode-0600 credentials file / flags are supplied. They do **not** indicate regressions from PR #45. Disposable-account specs (`account-security`, `persistent-artwork`) run whenever `GL_DB_PASSWORD` + port **5556** are set.

## Artwork reconfirmation

- Integration `owner-artwork` on 5556: upload / replace / oversized / invalid / cross-account / remove — **pass**
- API-restart persistence (disposable schema): PUT → stop API → new API → GET same bytes — **pass**
- Pre-merge Playwright Artwork tab + Collection/Compare screenshots remain under `GarageLedger-Backups/persistent-artwork-visual-20261211/`
- Edit → Artwork tab, owner manifest wiring, table thumbs, Vite private deny present on main `c533d26`

## Backup / restore

- `scripts/gl-backup.sh` PRIVATE_LIST includes `image-registry` (owners trees when present)
- Isolated **tar rehearsal** of `image-registry/owners/account-<uuid>/` + `registry.json` (temp dir only)
- **Sealed backup sets not modified**

## Scope handoff

Workstream E (Compare usability) proceeds next. Custom Build HCI follow-up and Workstream F Analytics remain separate.
