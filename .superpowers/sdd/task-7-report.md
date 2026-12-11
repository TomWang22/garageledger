# Task 7 report — tw5126 acceptance and PR preparation

## Status

PASS. Collection usability was accepted on the isolated populated `tw5126` stack:
UI `5191`, API `8791`, PostgreSQL `5556`. No push or pull request was created.

Acceptance coverage commit: `dc5cf04 test(e2e): accept collection usability on tw5126`.

## Product acceptance

- Account workspace remained revision `1`, with 300 records and **276 unlocked** vehicles.
- Independently verified current configurations: **0**.
- ASEC-only Auto resolution: **227 exact reference endpoints + 49 tracker observations = 276/276**.
- Confirmation provenance: **227 acceptance-tooling pending**, **49 unconfirmed**, **0 operator-confirmed**.
- Workspace raw and candidate fingerprints were asserted equal before/after authenticated acceptance:
  - raw: `2c660418edee3c058ea11ad9b20827fa9921e101f60efc1e63aef3e48bd6863c`
  - candidates: `d22d972d59982b4d455e3f0bbd6fe33daf8a34a8596bbb3ef2ba968f57ff2fbc`

### EVO policy

The populated workspace contains exactly the audited **13** `raw.evo === true` identities:

1. `acura-2017-nsx`
2. `bmw-3-0-csl-hommage`
3. `bugatti-chiron`
4. `chevrolet-camaro-lt`
5. `chevrolet-corvette-zr1`
6. `ferrari-enzo-ferrari`
7. `ferrari-sf90-stradale`
8. `ford-shelby-gt350r`
9. `italdesign-zerouno`
10. `lamborghini-centenario`
11. `lamborghini-murcielago-lp-640-roadster`
12. `mclaren-p1`
13. `porsche-911-carrera-rs-3-8`

The acceptance test also requires at least one ASEC EVO-supported-but-not-installed vehicle
and proves support alone does not satisfy the installed predicate. The UI showed 13 cards
and 13 `Installed (import)` badges.

### Sorting and composition

- Class D: 41 cards; descending and ascending DOM order matched the evidence-aware resolver.
- Class S: 55 cards; descending DOM order matched the resolver.
- All classes: 276 cards grouped D/C/B/A/S, with rank ordering inside each class.
- Missing ranks stayed last in both directions; name then ID remained the deterministic tie-break.
- EVO + class D produced the expected three cars; adding search `Porsche` narrowed that
  intersection to the single Porsche 911 Carrera RS 3.8.

### Compare and Investment

- Auto compare was usable on tw5126 despite zero verified current configurations, and
  disclosed exact-reference vs tracker evidence, verification, configuration status, and
  mixed-source delta limitations.
- A synthetic garage containing verified vehicles also opened Compare in Auto mode.
- An explicit Tracker preference survived reload; the test then restored Auto.
- Investment showed the shared 227-car exact-cost cohort, `227/276`
  Acceptance-prepared (tooling), and `0/276` Operator-confirmed.

## Verification

- `npm test` — **544 passed, 0 failed**.
- `npm run build` — passed; 174 modules transformed.
- `python3 tools/test_capture.py` — **1 passed**.
- PostgreSQL integration on disposable PostgreSQL 17 at `5557` — **16 passed, 0 failed**;
  the container was removed afterward.
- Authenticated Playwright on `5191` / `8791` / `5556` — **8 passed, 1 optional visual
  test skipped**. The requested Collection visual suite ran and passed.
- Guest/lab + extension Playwright on temporary worktree UI `5192` — **22 passed,
  1 opt-in HCI audit skipped**. The temporary UI was stopped afterward.
- Total final Playwright result: **30 passed, 0 failed, 2 opt-in tests skipped**.
- `git diff --check` — passed before commit.

The first sandboxed authenticated Playwright attempt could not launch Chromium. A clean
unsandboxed rerun passed; this was runner isolation, not a product assertion failure.

## Screenshots

Directory: `/Users/tom/GarageLedger-Backups/pr39-collection-visual/`

1. `01-class-d-rank-desc-desktop.png`
2. `02-class-s-rank-desc-desktop.png`
3. `03-all-classes-grouped-rank-desc-desktop.png`
4. `04-evo-installed-desktop.png`
5. `05-class-d-evo-combined-desktop.png`
6. `06-auto-comparison-evidence-desktop.png`
7. `07-updated-investment-desktop.png`
8. `08-collection-mobile.png`
9. `09-collection-mobile-cards.png`

All nine were visually reviewed. The populated toolbar/cards, evidence labels, Investment
cohort, desktop width, and mobile stacking were readable without horizontal overflow.

## Guards and external checks

- Read-only live guard on `5545`: `personal-garage=4`,
  `validation-rc1-276=9`, `local=1`.
- `public.accounts` remains absent on live `5545`.
- No live claim, migration, password, account, workspace, or catalog write was performed.
- GitGuardian: **no conclusion**. Per instruction this branch was not pushed and no PR was
  created, so no PR-attached GitGuardian check exists yet. The controller should report that
  check independently after opening the PR; queued is not pass.

## Concerns

- Vite retains the existing advisory for the 565.37 kB minified main chunk.
- Automated contexts explicitly selected and persisted ASEC-only during acceptance, but no
  long-lived authenticated browser profile was modified after the contexts closed.
- The two skipped Playwright cases are opt-in legacy visual-capture jobs; all requested
  Collection screenshots were produced by the new populated acceptance suite.
