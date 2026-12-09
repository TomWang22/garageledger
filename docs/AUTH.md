# Authentication and tenant isolation

## Modes

| `GL_AUTH_MODE` | Behavior |
|---|---|
| `local` | Offline development. Identity is always `local`. **Never expose publicly.** Rejected when `GL_ENV=production` or non-loopback bind without explicit lab override. |
| `account` | Supabase Auth. Bearer token verified via `/auth/v1/user`. Workspace key = `account:<uuid>` from provider only. |

## Supabase dashboard setup (manual)

Step-by-step operator guide: [AUTH-SETUP.md](AUTH-SETUP.md).

1. Create a Supabase project.
2. Enable Email provider (confirmations as desired) and optionally Google OAuth with authorized redirect `http://localhost:5173` (and production origin when ready).
3. Copy project URL + **publishable** anon key into `.env` as `GL_SUPABASE_*` and `VITE_GL_SUPABASE_*`.
4. Set `GL_AUTH_MODE=account` for both API and matching frontend build.
5. Never put a service-role key in any `VITE_` variable.

Supported flows (implemented in `src/Account.jsx`): email/password register & sign-in, password reset / recovery, Google OAuth (`signInWithOAuth`), session restore via PKCE, sign-out. **Real Google OAuth login** requires dashboard credentials — configuration support is implemented; successful live OAuth is only claimed after operator testing.

## Server identity rules

- `resolveIdentity` ignores body/query owner fields.
- `PUT /workspace` rejects payloads containing `ownerKey` / `accountId` / `userId`.
- Tenant context for SQL is `set_config('app.owner_key', …, true)` per transaction (`server/tenant-db.mjs`).

## RLS runtime role

```sh
./db/migrate.sh          # includes 004_tenant_rls.sql
node --env-file=.env tools/setup_app_role.mjs
# then run API with:
# GL_DB_APP_USER=garageledger_app
# GL_DB_APP_PASSWORD=...
```

- Migrations use owner role `garageledger` (bypasses RLS).
- API runtime should use `garageledger_app` (subject to RLS).
- Shared catalog tables are SELECT-only for the app role and have no personal RLS.
- Missing `app.owner_key` fails closed (zero personal rows).

## Guest ↔ account

- Guest browser storage key remains separate from `garageledger-v01:<userId>`.
- `POST /workspace/migration-preview` (account mode) returns guest-only rows, duplicates and observation conflicts. **`autoOverwrite: false`** — never merges automatically.
- Sign-out / account switch remounts workspace via React `key={session?.user.id??'local'}`.

## Account lifecycle

| Action | Mechanism |
|---|---|
| Export | `GET /workspace/export` or Backup JSON in UI |
| Delete garage data | `DELETE /workspace` with header `X-Confirm-Delete: DELETE-MY-GARAGE` |
| Provider account deletion | Must be performed in Supabase dashboard / Auth admin — document retention with your project settings |
| Session end | Supabase `signOut()` |

## Local safeguards

- `assertSafeRuntime` rejects local mode in production profile.
- Default bind `127.0.0.1`; non-loopback requires `GL_ALLOW_PUBLIC_BIND=true` (lab only).
- Explicit `GL_ALLOWED_ORIGINS` allowlist.
- Upload limit 20MB; auth failures return 401 without leaking tokens.

## v0.9.1 acceptance status

- Mocked / DB-level two-account RLS tests: required in CI (`tests/integration/tenant-rls.test.js`).
- Real Supabase two-account HTTP isolation: **operator acceptance** — not claimed until evidenced with two live accounts.
- Do not claim production-grade isolation until both pass.

## v0.9.2 live authentication status (2026-12-09)

**Blocker — live Supabase credentials unavailable in this environment.**

Observed local `.env`:

- `GL_AUTH_MODE=local`
- `GL_SUPABASE_URL` / `GL_SUPABASE_PUBLISHABLE_KEY` empty
- `VITE_GL_SUPABASE_*` empty

Therefore the following were **not** executed and are **not** claimed:

- Registration / email verification
- Live sign-in / sign-out / session restore
- Password reset delivery
- Google OAuth
- Two-account HTTP authorization against Supabase
- Browser cache isolation across real accounts
- Runtime-role RLS via live bearer tokens
- Live account export / account-associated deletion against a provider project

Implemented and CI-covered remain: local mode safeguards, guest migration **preview-only**, DB-level tenant RLS tests, account UI forms, provider-verified identity adapter when credentials are configured.

Continue product refinement in local mode. Do not expose an unverified public authenticated deployment.
