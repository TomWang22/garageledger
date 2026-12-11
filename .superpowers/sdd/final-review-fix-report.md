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
