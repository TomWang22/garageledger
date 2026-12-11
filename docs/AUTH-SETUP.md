# Supabase authentication setup (operator guide)

This guide configures optional **account mode**. Core GarageLedger use remains local-first and does **not** require Supabase. Do not publicly expose the loopback API.

## Prerequisites

- A Supabase project you control
- Local `.env` (never commit) and matching Vite env for the UI
- GarageLedger API bound to `127.0.0.1` unless an explicit lab override is set

## 1. Create the project

1. Create a project in the Supabase dashboard.
2. Note **Project URL** and the **publishable (anon) key**.
3. Never put the **service-role** key in any `VITE_*` variable, client bundle, or committed file.

## 2. Environment variables

In `.env` (API + tools):

```sh
GL_AUTH_MODE=account
GL_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
GL_SUPABASE_PUBLISHABLE_KEY=eyJ...publishable...
```

In the same file for Vite (or `.env.local`):

```sh
VITE_GL_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
VITE_GL_SUPABASE_PUBLISHABLE_KEY=eyJ...publishable...
```

Keep `GL_AUTH_MODE=local` for offline development. Account mode is rejected when `GL_ENV=production` without a safe bind, and local mode is rejected in production profiles.

## 3. Auth providers

### Email / password

1. Authentication → Providers → Email: enable.
2. Choose whether email confirmation is required.
3. Configure SMTP / Auth email templates if confirmation or password reset must leave localhost.

### Google OAuth

1. Authentication → Providers → Google: enable.
2. Create OAuth credentials in Google Cloud Console.
3. Authorized redirect URI must match Supabase’s callback, typically:
   - `https://YOUR_PROJECT.supabase.co/auth/v1/callback`
4. In GarageLedger / Supabase Auth URL config, allow the app origin(s):
   - Local UI: `http://127.0.0.1:5173` and/or `http://localhost:5173`
   - Production origin only when you intentionally host (not recommended until isolation gates pass)

## 4. Server identity rules (already implemented)

- Bearer tokens are verified with the provider (`/auth/v1/user`).
- Workspace owner key is `account:<uuid>` from the provider only.
- Client-supplied `ownerKey` / `accountId` / `userId` fields are rejected.
- Personal SQL runs under `garageledger_app` with `set_config('app.owner_key', …, true)`.

## 5. Test accounts

1. Create two distinct users (email or Google).
2. Confirm email if required.
3. Sign in / sign out / reload for session restore (PKCE).
4. Exercise password reset from the Account form recovery path.
5. Switch accounts in one browser profile and confirm storage keys remount (`garageledger-v01:<userId>`).

## 6. Live two-account acceptance checklist

Only mark these done with evidence:

- [ ] Account A save/load of its own garage
- [ ] Account B cannot read or write A’s workspace (HTTP 401/empty)
- [ ] Missing / invalid bearer rejected
- [ ] Guest local key remains separate; migration preview never auto-overwrites
- [ ] Export account JSON
- [ ] Server garage deletion is refused in Supabase mode (requires local-account password verification)
- [ ] DB RLS still isolates when using `garageledger_app`

## 7. Guest → account migration

`POST /workspace/migration-preview` returns guest-only rows, duplicates and conflicts with `autoOverwrite: false`. Apply merges only after explicit operator review. Never overwrite an existing account garage with guest records automatically.

## Current environment status

If `GL_AUTH_MODE=local` and Supabase URL/keys are empty, live acceptance is **blocked**. Document that blocker; continue local-mode product use. See `docs/AUTH.md`.
