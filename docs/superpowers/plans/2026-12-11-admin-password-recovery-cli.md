# Administrative password recovery CLI — Implementation Plan

> **For agentic workers:** Implement task-by-task on `feat/admin-password-recovery`. Do not touch tw5126 credentials.

**Goal:** Supported local admin password-reset CLI + accurate login “Forgot password?” help. No HTTP reset.

**Base:** `847bcdc73fe32c6f3d28f64bec76ca07689bd7fc` (PR #41 merge)

## Global constraints

- Refuse DB port **5544** always; refuse **5545** unless explicit dual allow flag (default fail-closed).
- Require explicit `--db-port` (no silent default to live).
- Verify DB identity before mutation.
- Refuse username `tw5126` by default (credential freeze).
- Disposable accounts only in tests; never print passwords/hashes.
- No C–F workstreams; no live 005/claim.
- Leave accepted commits on the feature branch; do not open a PR or merge.

## Tasks

### Task 1: Core `adminResetPassword` + CLI

- [x] Export `adminResetPassword(pool, {username, newPassword, now})` in `password-auth.mjs`: assertNewPassword, hash, UPDATE accounts, revoke sessions, one transaction; return `{accountId, username, ownerKey, revokedSessions}` without secrets.
- [x] `tools/gl-admin-reset-password.mjs` and `scripts/gl-admin-reset-password.sh`: explicit DB port and username, hidden double entry, gated noninteractive test input, same-connection identity check, and host/server port and frozen-account guards.
- [x] Unit tests for core function with mock/pool fixture; integration with disposable accounts on 5556.

### Task 2: Login help + docs

- [x] Login “Forgot password?” disclosure → docs text only (local CLI procedure).
- [x] Update `docs/AUTH.md`, cutover runbook password section, backup/recovery note and README.

### Task 3: Branch acceptance

- [x] Disposable: old works → reset → old fails → new works; sessions revoked; UUID/garage unchanged; other account unaffected; invalid input, interrupted entry and transaction failure leave credentials unchanged.
- [x] Full unit/build/PG/Playwright (private and frozen-account visual tests remain opt-in).
- [x] No connection to live PostgreSQL or access to the frozen account; no fingerprint query against its credentials.
