# PR #32 Implementation Plan — Local accounts, sessions, claim migration

> **For agentic workers:** Use subagent-driven-development or executing-plans. Checkbox steps for tracking.

**Goal:** Ship local-first username/password auth with server sessions, CSRF, rate limits, session-bound workspace APIs, hardened `/dev/*`, and safe claim tooling for copies — without mutating live personal-garage rev 4.

**Architecture:** `GL_AUTH_MODE=local_account`; argon2id; `accounts`/`sessions` tables; HttpOnly `gl_session`; `resolveIdentity` returns `account:<uuid>` from session cookie; claim preview/apply on fixtures.

**Tech stack:** Node http server (`server/local.mjs`), `pg`, `argon2`, React login form (minimal), Node test runner.

**Design:** `docs/superpowers/specs/2026-12-10-auth-account-ownership-design.md`

## Global constraints

- Baseline `c46b766`
- Live personal-garage revision 4, validation 9, local 1 unchanged during CI
- RC1 / PG 5545 / Auction ETL 5544 untouched
- No landing redesign beyond functional login/setup (PR #33)
- No Overview/Investment redesign (PR #34)

---

### Task 1: Schema `db/005_accounts.sql`

- [ ] `accounts`, `sessions`, `login_attempts`
- [ ] RLS/grants for `garageledger_app` as needed (sessions are global auth tables; use owner-role for auth writes or careful grants)
- [ ] Migrate script picks up 005

### Task 2: Auth module

- [ ] `server/password-auth.mjs` — hash/verify argon2id, bootstrap, login, logout, password change, rate limit
- [ ] Cookie parse/set helpers; CSRF issue/verify
- [ ] Extend `resolveIdentity` for `local_account` via session cookie
- [ ] Update `assertSafeRuntime` for `local_account` (same loopback/production guards as local)

### Task 3: Wire API routes in `server/local.mjs`

- [ ] `/auth/bootstrap`, `/auth/login`, `/auth/logout`, `/auth/password`, `/auth/me`
- [ ] `/workspace*` require identity in `local_account`
- [ ] `/dev/*` and artwork require `local` + `GL_DEV_TOOLS=true`
- [ ] Owner-scoped artwork directory for account owners
- [ ] `/workspace/claim-preview`, `/workspace/claim`

### Task 4: Minimal frontend auth

- [ ] Login/setup forms posting credentials (credentials: include)
- [ ] CSRF header from `/auth/me` or login response
- [ ] Product mode: no `?workspace=` garage selection
- [ ] Keep `local` + DEV_TOOLS path for lab

### Task 5: Tests + claim fixture acceptance

- [ ] Unit/integration: bootstrap once, login rate limit, CSRF, cross-account, logout revoke, claim on copy
- [ ] Operator runbook section in AUTH.md
- [ ] Commit and open PR #32

## Done when

Unauthenticated garage/artwork/backup 401; cross-account blocked; logout invalidates; claim on fixture preserves fingerprint; live personal-garage untouched; DEV_TOOLS gates `/dev/*`.
