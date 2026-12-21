# Authentication and tenant isolation

## Modes

| `GL_AUTH_MODE` | Behavior |
|---|---|
| `local` | Offline lab. Identity is always `local`. Named `/dev/workspace/*` slots and `/dev/artwork*` exist **only** with `GL_DEV_TOOLS=true` on a loopback bind. **Never expose publicly.** |
| `local_account` | **Product mode (PR #32).** Username/password accounts in PostgreSQL, HttpOnly cookie sessions, CSRF header. Workspace key = `account:<uuid>` from the server session only. Loopback-only; rejected in production profile. `/dev/*` is always off. |
| `account` | Supabase Auth bearer tokens. **Deferred / dormant** for this personal deployment — adapters are unchanged but not required for product login. |

`local` and `local_account` both refuse `GL_ENV=production` / `NODE_ENV=production` / `GL_PRODUCTION=true` and any non-loopback `GL_API_BIND` unless `GL_ALLOW_PUBLIC_BIND=true` (reviewed lab use only).

## Local accounts (`GL_AUTH_MODE=local_account`)

Local-account design notes stay in the operator workspace and are not published with the repo.

| Concern | Implementation (`server/password-auth.mjs`) |
|---|---|
| Storage | `db/005_accounts.sql`: `accounts`, `sessions`, `login_attempts` — global tables, **not** behind `app.owner_key` RLS |
| Passwords | argon2id; 12–1024 characters for bootstrap, change and administrative reset; never logged or returned |
| Usernames | Lowercased; `^[a-z0-9_]{3,32}$` |
| Sessions | 32 random bytes in cookie `gl_session` (`HttpOnly; SameSite=Lax; Path=/`, 7 days, `Secure` when `GL_COOKIE_SECURE=true`); only the sha256 hash is stored |
| CSRF | Random per-session token returned by login/bootstrap/`/auth/me`; required as `X-CSRF-Token` on every POST/PUT/PATCH/DELETE except login and bootstrap (which require `Content-Type: application/json`) |
| Rate limit | 5 failures / 15 minutes per username and per (hashed) client IP; re-authentication (password change, claim) limited per account; `429` + `Retry-After` |
| Bootstrap | `POST /auth/bootstrap` needs `GL_BOOTSTRAP_TOKEN` (≥ 16 chars) and works only while zero accounts exist. No default password |
| Password change | Verifies the current password and revokes **all** sessions for the account |

### Administrative password recovery

For a forgotten `local_account` password, the installation's database operator runs the CLI.
The login page's **Forgot password?** explains this procedure; there is no reset email,
HTTP reset endpoint, or bootstrap-token override.

Example for a disposable installation on port **5556**:

```sh
./scripts/gl-admin-reset-password.sh --db-port 5556 --username recovery_target
```

Provide database credentials through `GL_DB_PASSWORD` or the normal PostgreSQL client
credentials (`PGPASSWORD`, `.pgpass`). The wrapper does not load `.env`. Host defaults to
`127.0.0.1`; database and user default to `garageledger`. Override with `--db-host`,
`--db-name`, `--db-user`. **Always supply `--db-port`**; `GL_DB_PORT` is not a substitute.
The CLI checks the connected database, role and server port (5432 inside standard Compose).
Port 5544 is forbidden. Retired Compose 5545 is not a reset target; if that port is named, the CLI still requires both `--i-understand-live-5545` and
`GL_ADMIN_RESET_CONFIRM_LIVE_5545=1`. The frozen username `tw5126` is refused by default;
its exact override is `--allow-frozen-account=tw5126`. Do not use it during the freeze.

Enter the new password twice at the hidden terminal prompts. A mismatch or cancellation
before confirmation changes nothing. Success prints only `username`, `accountId`, `ownerKey`
and the number of sessions revoked. The UUID and garage remain unchanged, and the account
must sign in again on every device. Session revocation and credential replacement commit
together. If the connection is lost during commit, check sign-in before retrying.
Existing login rate limits still apply.

**Test harnesses only (disposable 5556):** `GL_ADMIN_RESET_ALLOW_ENV=1` enables noninteractive
input, either a JSON object on stdin with matching string fields `newPassword` and
`confirmation`, or `GL_ADMIN_NEW_PASSWORD` for an already-confirmed test value. Do not pass
passwords on the command line or use these test inputs for operator recovery.

### Routes

| Route | Auth | Notes |
|---|---|---|
| `GET /auth/me` | cookie | `200 {account, ownerKey, csrfToken}` or `401 {bootstrapRequired}` |
| `POST /auth/bootstrap` | token | `{username, password, bootstrapToken}` → sets cookie |
| `POST /auth/login` | — | `{username, password}` → sets cookie; generic `401` on failure |
| `POST /auth/logout` | cookie + CSRF | Revokes the server session; clears cookie |
| `POST /auth/password` | cookie + CSRF | `{currentPassword, newPassword}`; clears cookie, re-login required |
| `GET/PUT /workspace`, `GET /workspace/export` | cookie (+ CSRF for writes) | Owner derived from session; `?workspace=` is ignored; anonymous → `401` |
| `DELETE /workspace` | cookie + CSRF + current password | JSON `{confirm: true, currentPassword}`; per-account rate-limited reauthentication. Removes only this account's server garage, not its account or browser copy. |
| `GET/PUT/DELETE /artwork/:carId`, `GET /artwork-manifest` | cookie (+ CSRF for writes) | Files under `private/image-registry/owners/account-<uuid>/` |
| `POST /workspace/claim-preview`, `POST /workspace/claim` | cookie + CSRF | See runbook below |
| `/dev/workspace*`, `/dev/artwork*` | — | `403` unless `GL_AUTH_MODE=local` + `GL_DEV_TOOLS=true` + loopback |

### Browser

The UI checks `/health`; in `local_account` mode it shows setup/sign-in, sends `credentials: 'include'`, and keeps the CSRF token in React state only. Open the UI on the **same host** as the API (accepted personal stack: `http://127.0.0.1:5191` with API `http://127.0.0.1:8791`) so the `SameSite=Lax` cookie is same-site, and list that origin in `GL_ALLOWED_ORIGINS`.

### Lab / e2e workflows

Named slots (`?workspace=validation-rc1-276`, `personal-garage-*` copies) and the `/dev/*` API now need `GL_AUTH_MODE=local` **and** `GL_DEV_TOOLS=true`. Add `GL_DEV_TOOLS=true` to a lab `.env` before running `npm run test:e2e` or the `tools/pr3x_*` acceptance scripts.

## Personal garage claim runbook

Moves `personal-garage` (revision 4) to your account key in one transaction. Revision and state are preserved; the API verifies the fingerprint before commit. Sources other than `personal-garage[-slug]` (`validation-rc1*`, `local`, `account:*`) are refused, as is a destination account that already has cars. CI only claims throwaway copies (`personal-garage-pr32-claim-fixture` in an isolated schema).

1. **Back up** (API still in `local` mode, or straight from PostgreSQL):

   ```sh
   mkdir -p private/backups
   docker exec gl-ci-accept-pg \
     pg_dump -U garageledger -d garageledger --data-only \
     -t workspaces -t personal_garages -t owned_vehicles -t configuration_revisions \
     -t metric_observations -t upgrade_slot_states -t acquisition_candidates \
     -t evidence_records -t reference_release_links -t personal_migration_runs \
     > "private/backups/pre-claim-$(date +%Y%m%d-%H%M%S).sql"
   ```

2. **Migrate** (idempotent; adds `005_accounts.sql`), and refresh app-role grants if you use `garageledger_app`:

   ```sh
   ./db/migrate.sh --target=isolated
   GL_DB_PORT=5556 node --env-file=.env tools/setup_app_role.mjs   # only with GL_DB_APP_USER
   ```

3. **Configure** `.env` and restart `npm run api`:

   ```sh
   GL_AUTH_MODE=local_account
   GL_BOOTSTRAP_TOKEN=<output of: openssl rand -hex 32>
   GL_DEV_TOOLS=false
   ```

4. **Bootstrap** the owner account in the UI (setup form) or with curl. Then remove `GL_BOOTSTRAP_TOKEN` from `.env` (bootstrap is already closed once an account exists).

5. **Claim preview** — sign in and keep the cookie in a jar (use `read -s` so passwords stay out of shell history):

   ```sh
   API=http://127.0.0.1:8791; JAR=$(mktemp)
   read -r -p 'username: ' GL_USER; read -r -s -p 'password: ' GL_PASS; echo
   CSRF=$(curl -s -c "$JAR" -H 'Content-Type: application/json' \
     -d "$(node -e 'console.log(JSON.stringify({username:process.argv[1],password:process.argv[2]}))' "$GL_USER" "$GL_PASS")" \
     "$API/auth/login" | node -pe 'JSON.parse(require("fs").readFileSync(0)).csrfToken')
   curl -s -b "$JAR" -H "X-CSRF-Token: $CSRF" -H 'Content-Type: application/json' \
     -d '{"sourceWorkspaceId":"personal-garage"}' "$API/workspace/claim-preview"
   ```

   Check `revision` is `"4"`, `counts.cars`, `destination.blocked` is `false`, and record `fingerprint`.

6. **Claim** with the typed phrase, the previewed revision, and your password:

   ```sh
   curl -s -b "$JAR" -H "X-CSRF-Token: $CSRF" -H 'Content-Type: application/json' \
     -d "$(node -e 'console.log(JSON.stringify({sourceWorkspaceId:"personal-garage",expectedRevision:"4",confirmPhrase:"CLAIM-PERSONAL-GARAGE",password:process.argv[1]}))' "$GL_PASS")" \
     "$API/workspace/claim"
   unset GL_PASS
   ```

   The response `fingerprint` must equal the preview's.

7. **Verify**: `GET /workspace` (signed in) returns revision 4; UI tallies match (227 exact / 36 estimate / 49 tracker Auto / 263 candidates / 227 pending); `validation-rc1-276` stays at revision 9 and `local` at revision 1.

8. **Artwork**: signed-in UI uses `GET/PUT/DELETE /artwork/:carId` and `GET /artwork-manifest` (Edit → Artwork tab). Optional migration from lab files: copy `private/image-registry/assets/local/*` into `private/image-registry/owners/account-<uuid>/assets/local/` and refresh the owner `registry.json`. See [ARTWORK-STORAGE.md](ARTWORK-STORAGE.md).

**Rollback**: restore the backup, or re-key back as the owner role:

```sql
BEGIN;
UPDATE workspaces SET id = 'personal-garage' WHERE id = 'account:<uuid>';
UPDATE personal_garages SET owner_key = 'personal-garage' WHERE owner_key = 'account:<uuid>';
COMMIT;
```

## Supabase dashboard setup (manual, deferred)

Not required for `local_account`. Kept for a future hosted deployment.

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
| Delete garage data | Settings → Danger zone in `local_account` mode. Local lab and Supabase modes do not support this password verification and cannot use this endpoint. |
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
