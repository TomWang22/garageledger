# Account Security & Settings (Workstream A) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or execute task-by-task. Checkbox steps for tracking.

**Goal:** Accessible password visibility across login/setup/Settings, vertical Settings IA, truthful persistence status (including post-delete), and hardened Delete server garage with reauthentication — without touching tw5126 credentials or bundling workstreams B–F.

**Architecture:** Reusable `PasswordField` component; Settings sectioned layout; shell persistence status derived from explicit states; delete requires CSRF + current-password reauth on a disposable-account-tested API path.

**Tech Stack:** Existing React/Vite local_account auth, Node tests, Playwright, PG 5556.

**Base:** `dd4672a1c0a5bda888eba1feaadbf5b3788524ea`  
**Expected PR:** actual GitHub number when opened (likely #41)

## Global Constraints

- **Credential freeze:** tw5126 UUID `fdd44f8b-123a-4997-b455-e47e9743ed88`; `password_changed_at` 2026-12-11T09:34:55.687Z — no rotate/reset/bootstrap/credential-file overwrite; fingerprint before/after must match; never print hash/password.
- Credential-mutating and destructive tests: **disposable synthetic accounts only**.
- Workstream B (admin recovery CLI) out of scope — do not claim forgotten-password complete.
- No Collection/artwork/Compare/Analytics expansion.
- No live 005 / permanent account / live credentials / garage claim.
- Preserve live 4/9/1, backups, 5545, 5544, RC1, Colima.
- GitGuardian independent (queued ≠ pass).
- Open PR after acceptance; **do not merge**.

## File map

| File | Role |
|---|---|
| `src/PasswordField.jsx` (or in LocalAccountForm) | Reusable eye toggle field |
| `src/LocalAccountForm.jsx` | Login/setup/Settings use PasswordField; confirm password; sections |
| `src/shell-chrome.js` / AppShell | Truthful Saved/Unsaved/… labels |
| `src/main.jsx` DatabasePanel | Inspect vs connected; danger zone; delete reauth UI |
| `server/local.mjs` + password-auth | Delete reauth (current password) |
| `src/style.css` | Settings layout (not Collection toolbar) |
| Tests + e2e | Disposable accounts; a11y; deletion; status |

---

### Task 1: PasswordField + login/setup/Settings forms

- [ ] Extract reusable accessible PasswordField (eye/eye-off, concealed default, aria-label Show/Hide password, type=button, independent state, autocomplete attrs).
- [ ] Wire login, setup, current/new/confirm on Settings.
- [ ] Vertical Settings Security section; mismatch validation; session-revocation copy; no forgotten-password claim.
- [ ] Unit/DOM tests for toggle + mismatch.
- [ ] Commit.

### Task 2: Persistence status correctness

- [ ] Model states: loading, saved(rev), unsaved, saving, failed, deleted/no-server-copy, not-inspected (panel), in-memory-quota notice.
- [ ] Separate chip from DatabasePanel “Not inspected”.
- [ ] Delete clears parent saved state.
- [ ] Never show Saved before server ack.
- [ ] Tests for delete→not Saved; quota notice coexistence.
- [ ] Commit.

### Task 3: Danger zone + reauth delete

- [ ] UI: Danger zone; identify account; confirm; require current password for delete.
- [ ] API: reject delete without valid reauth password for that session account; cross-account impossible via ownerKey.
- [ ] Disposable-account integration tests only.
- [ ] Commit.

### Task 4: Acceptance + screenshots + freeze verify + PR

- [ ] Full unit, build, PG integration, Playwright.
- [ ] Screenshots login/setup/Settings desktop+mobile.
- [ ] Freeze fingerprint after == before.
- [ ] Open PR; do not merge.
