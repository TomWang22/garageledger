# PR #39 Final Review Fix Report

## 2026-12-11 — Important whole-branch findings

### Fixes

- Supabase/account sessions on the public landing now receive `Open Home` in both the header and hero. Signed-out visitors retain Sign in and local-workspace entry.
- Catalog policy preference identity now resolves to the named workspace, `localSession.ownerKey`, or `account:${session.user.id}`. Home and Collection receive that same identity, while Compare and Investment continue sharing the same workspace policy state.
- Workspaces without an account menu now include Settings in AppShell navigation. Account and local-account sessions continue to keep Settings in the account menu rather than primary navigation.
- The mobile breakpoint no longer overrides `.app-topnav` with `position: relative`; the top navigation remains sticky while scrolling.

### Test evidence

- `node --test tests/catalog-policy-pref.test.js tests/authenticated-home.test.js tests/collection-shell.test.js` — 33 passed.
- `npm test` — 513 passed.
- `npm run build` — passed (existing Vite chunk-size warning only).
- `GL_E2E_EXTERNAL_SERVER=1 GL_APP_URL=http://127.0.0.1:5189 npx playwright test e2e/primary-workspaces.spec.js --reporter=line` — 16 passed, including Settings reachability and mobile sticky-scroll coverage.
- `GL_E2E_EXTERNAL_SERVER=1 GL_APP_URL=http://127.0.0.1:5189 npx playwright test e2e/authenticated-home.spec.js --reporter=line` — signed-out case passed; 6 credential-gated authenticated cases skipped because isolated credentials were unavailable.

### Safety

- Verification used an isolated Vite server on port 5189. No service or database operation targeted live port 5545.

## 2026-12-11 — Collection disclosure and provenance wording

### Fixes

- Collection rows now resolve garage rank regardless of the active sort, and every card with a resolved rank/source receives the rank disclosure chip.
- Mixed-provenance Stock, Gold-max, No-EIP, selected-profile, and manual configuration tallies now say `recorded`; the separate `Operator-confirmed` and `Acceptance-prepared (tooling)` lines remain explicit. Analytics counters and math are unchanged.
- Collection acceptance screenshots retain the environment override and otherwise use the repository-private `private/hci-audit-2026-12-11/pr39-collection-usability` path instead of an operator-specific absolute path.

### Test evidence

- Red/green regression run: `node --test tests/collection-shell.test.js tests/investment-presentation.test.js` — 31 passed after initially failing on conditional rank disclosure, mixed-provenance wording, and the absolute screenshot default.
- `npm test` — 547 passed.
- `npm run build` — passed (existing Vite chunk-size warning only).
- `GL_APP_URL=http://127.0.0.1:5189 GL_E2E_EXTERNAL_SERVER=1 npx playwright test e2e/primary-workspaces.spec.js --reporter=line --workers=1` — 16 passed.

### Safety

- Browser verification used the isolated Vite server on port 5189. The credential-gated Collection acceptance suite was not run against an account or database.
