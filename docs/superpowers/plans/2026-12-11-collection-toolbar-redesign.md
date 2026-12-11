# Collection Toolbar & browsing presentation (Workstream C) — Implementation Plan

> **For agentic workers:** Implement on `feat/collection-toolbar-redesign`. Do not touch tw5126 credentials. Do not bundle D–F.

**Goal:** Primary vs advanced Collection toolbar, table view sharing the same filtered/sorted population, compact policy presentation, responsive layout — without removing functionality.

**Base:** `c4613151adf11ad15402eda6f561c0bb86356447` (PR #42 merge) or later green main.

## Global constraints

- Credential freeze: never reset tw5126; disposable accounts only for credential tests.
- Reset browsing filters must **not** change catalog policy.
- Preserve BP inventory, bulk edit, completion, parts, refresh access.
- Same filtered/sorted set for comfortable / compact / table.
- Unknown ≠ zero; no fabricated BP/completion/performance.
- No live 005/claim; preserve 4/9/1, 5545/5544/RC1/Colima.
- Return the verified branch to the controller; do not open a PR or merge.
- GG independent.

## File map

| File | Role |
|---|---|
| `src/CollectionPage.jsx` | Primary toolbar + advanced panel + view modes |
| `src/collection-page.js` | Shared filter/sort; class counts; reset browsing helpers |
| `src/CollectionTable.jsx` (new) | Table presentation |
| `src/style.css` | Toolbar/table responsive |
| `src/catalog-policy-pref.js` | Compact policy / recovery presentation |
| tests + e2e | Composition, table consistency, screenshots |

## Browsing behavior

- Class chips count the current unlocked roster **before** search, class, progression or EVO filtering. The locked/key progression view counts its combined current locked and owned key roster instead; the locked inventory queue counts current locked vehicles only. The results line shows the filtered count. The EVO button counts recorded installations among the current class/search/progression results.
- Sort/direction/grouping and evidence mode use the existing browser preferences. Class/search are shared with other garage tools. EVO, progression and card/table view are temporary. Reset returns to all classes, empty search, all progression, EVO off, grouped garage rank descending and comfortable cards. It does not change evidence mode, the workspace-scoped catalog preference, comparison selection or inventory drafts.
- Standard completion is recorded installed slots / applicable slots in the selected complete, undisputed standard upgrade schedule (including EIPs, excluding EVO). Unknown counts in applicable slots, inconsistent counts or an unsupported schedule yield `—`; owned stars and upgrade profile are not substitutes.
- Locked rows can open their blueprint inventory but cannot join Compare's unlocked roster. All three Collection views consume the same sorted rows.

## Tasks

### Task 1: Primary / advanced toolbar

- [x] Primary: class chips (color + counts) · search · EVO · progression · sort key · direction · density/table view.
- [x] Advanced panel: evidence mode · catalog policy · group-by · technical refresh.
- [x] Active filter summary; **Reset browsing filters** (class/search/EVO/progression/sort/density — not policy).
- [x] Preserve Blueprint inventory + Refresh entry points without primary crowding.
- [x] Keep active policy visible when advanced collapsed.
- [x] Compact ASEC recovery presentation (not large banner).
- [x] Unit tests.

### Task 2: Collection table view

- [x] Columns per acceptance (name/class, rank+source, stars, BP shortfall, upgrade ref, completion where supported, EVO, stats, Edit/Compare).
- [x] Same population as cards; unknown≠0; no fabrication.
- [x] Responsive; intentional horizontal scroll on small widths.
- [x] Tests.

### Task 3: Responsive + e2e + screenshots

- [x] Desktop/tablet/mobile; keyboard disclosure, row actions, viewport and table scrolling checks.
- [x] Baseline reconfirmed via read-only JSONB: 300 records, 276 unlocked / 24 locked, 226 max stars / 50 below, 13 recorded EVO, 227 pending / 0 operator-confirmed, ASEC Auto 227 exact + 49 tracker, 0 recorded BP balances.
- [x] Screenshot replay uses `e2e/collection-toolbar.spec.js`: set `GL_COLLECTION_WORKSPACE_FIXTURE` to a private JSON backup and `GL_COLLECTION_TOOLBAR_SCREENSHOTS` to the output directory. With neither variable, the regression runs against a small synthetic roster. No browser request in the replay reaches the account API.
- [x] Existing mode-0600 credentials returned HTTP 401; no retry or credential changes. The account-row fingerprint, workspace revision (3) and full JSONB digest matched before/after. Do not treat the populated fixture run as a live login.
