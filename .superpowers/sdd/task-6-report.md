# Task 6 Report — Playwright + Visual Acceptance

## Status

Passed on the isolated `tw5126` stack: UI `5191`, API `8791`, PostgreSQL `5556`.
No live `5545` schema/account/claim/password operation was performed, and no PR #38 code was added.
Acceptance coverage commit: `04dda83`.

## Changes

- Added `e2e/authenticated-home.spec.js`.
  - Signed-out and signed-in Option A Landing.
  - Default login and protected Compare deep-link return.
  - Six Home cards, Configuration Center tab target, primary-nav active state, Settings, logout.
  - Garage refresh, Home/Compare back-forward history, keyboard card activation, mobile menu state.
  - Strict merged / ASEC-only persistence across reload, Analytics, My Garage, and Investment.
  - Workspace revision, 300-record / 276-unlocked counts, 263-candidate count, and candidate fingerprint equality.
  - Desktop, tablet, and mobile screenshot capture with horizontal-overflow assertions.
- Updated `playwright.config.js` to accept:
  - `GL_APP_URL` for an externally served UI.
  - `GL_E2E_EXTERNAL_SERVER=1` to avoid starting a second Vite server.
- Credentials remain file-backed through `GL_VISUAL_CREDENTIALS_FILE`; the spec validates mode `0600`.
  Authenticated traces are disabled so password fields are never captured.

## Verification

- `npm test`: **510 passed, 0 failed**.
  - The first sandboxed attempt had two Chromium-launch SIGSEGVs (508/510); a clean unsandboxed rerun passed all 510.
- `npm run build`: **passed** (172 modules).
  - Existing Vite warning: main JS chunk is 554.55 kB minified, above the 500 kB advisory threshold.
- `npm run test:integration`: **15 passed, 0 failed** against a disposable PostgreSQL 17 container on `5557`; the container was removed afterward.
- Isolated authenticated Playwright: **7 passed, 0 failed** on `5191` / `8791` / `5556`.

## Policy and mutation evidence

| Policy | Exact reference endpoint | Tracker | Auto available |
|---|---:|---:|---:|
| Strict merged | 216 | 49 | 265 / 276 |
| ASEC-only | 227 | 49 | 276 / 276 |

- Policy persisted through reload and navigation and matched on Home, My Garage, Analytics, and Investment.
- Account workspace remained revision `1`, with 300 records, 276 unlocked, and 263 stored candidates.
- PostgreSQL cars digest remained `8f1dafb5ac3733454e19225f53fb97ba` before and after acceptance.
- Protected live guard remained: no `public.accounts` on live, `local=1`, `personal-garage=4`, `validation-rc1-276=9`.

## Screenshots and visual review

Directory: `/Users/tom/GarageLedger-Backups/pr39-visual/`

- 15 PNGs: signed-out Landing, signed-in Landing, Home, Analytics, My Garage.
- Viewports: 1280×900, 768×1024, 390×844.
- No horizontal overflow, clipped controls, or unreachable navigation observed.
- Keyboard activation and mobile menu `aria-expanded` behavior passed.
- Visual note: the browser-storage quota / PostgreSQL in-memory notice is prominent and consumes meaningful vertical space on every signed-in viewport. It does not overflow or block controls.

## Leave state

After all automated verification, a headed browser is left on Home with **ASEC-only profiles** explicitly selected and persisted. UI `5191`, API `8791`, and PostgreSQL tunnel `5556` remain running.

## Review addendum — full Playwright suite

- Updated the pre-existing guest/lab specs for PR #39's top navigation, Analytics label,
  direct Settings route, mobile menu, policy notice, and Collection policy label.
- `authenticated-home.spec.js`: **7 passed** on the isolated authenticated stack
  (`5191` / `8791` / product-acceptance PostgreSQL `5556`).
- `primary-workspaces.spec.js`: **16 passed** on the branch guest/lab UI `5192`
  with lab API `8787`.
- `collection-compare-hci.spec.js`: **5 passed** on the guest/lab harness:
  four default cases passed on `5192` / `8787`, then the normally opt-in screenshot audit
  was enabled and passed on its API-allowed `localhost:5173` / `8787` origin.
- `extension-popup-storage.spec.js`: **2 passed** using its self-hosted extension fixture.
- Complete evidence is **30 passed, 0 failed** across all four files. The guest/lab files
  intentionally cannot run against `5191`: local-account mode requires authentication, while
  those specs exercise `Open local workspace`, named `?workspace=` routes, and the lab API.
- Integration remains **15 passed, 0 failed** using a disposable PostgreSQL container on `5557`,
  removed after the run. Product acceptance used isolated PostgreSQL `5556`; integration did
  not use or mutate `5556`, and neither path used live `5545`.
- Final live guard: no `public.accounts`; `local=1`, `personal-garage=4`,
  `validation-rc1-276=9`. Manual review is left on Home at `5191` with **ASEC-only profiles**
  selected and persisted.
