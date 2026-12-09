# Optional account development mode

The local default is unchanged. The local API must not be publicly exposed. To test accounts, create a Supabase project and configure Google in its Auth provider settings. Add the exact local redirect origin to allowed redirects, e.g. http://localhost:5173. Set `GL_AUTH_MODE=account`, `GL_SUPABASE_URL`, `GL_SUPABASE_PUBLISHABLE_KEY`, and matching `VITE_GL_SUPABASE_URL` and `VITE_GL_SUPABASE_PUBLISHABLE_KEY` in `.env`. Never put a service-role key in a VITE variable. Restart both services.

The frontend uses Supabase JS PKCE, email/password signup/sign-in/reset and Google OAuth. The API resolves bearer identity using the configured provider's `/auth/v1/user` endpoint and uses only the returned UUID for workspace keys. No tenant ID from request bodies is trusted. Browser cache keys are per account; guest data is separate. Use one stable origin during testing. Import the guest backup manually to migrate it into an account.

The backend remains loopback-only. Personal data uses workspace snapshots plus optional normalized tables keyed by the same server-derived owner key (`local` or `account:<uuid>`). No RLS, public deployment, account deletion, rate limiting, or production security audit yet. Provider integration and two-account isolation must be tested before release. Local mode has no authentication; never expose it. The public catalog endpoint is not personal data.

Docs: https://supabase.com/docs/reference/javascript/auth-signinwithoauth and https://supabase.com/docs/guides/auth/passwords .

## v0.9.1 authentication and isolation requirements

Do **not** claim production tenant isolation until all of the following are evidenced:

1. Supabase (or equivalent) account mode verified with two real accounts and cross-account denial tests against `personal_garages` / `workspaces`.
2. PostgreSQL RLS policies (or equivalent enforced isolation) on all personal tables, using the server-resolved owner key only.
3. Local-development bypass (`GL_AUTH_MODE=local`) refused when bind address is not loopback or when an explicit production profile is active.
4. No temporary shared passwords, hard-coded tokens or client-supplied owner IDs accepted as a production path.
5. Account deletion / export / backup workflows documented and tested.
6. Rate limits and secrets handling for an internet-facing deployment.

v0.9.0 only prepares the relational owner boundary. RLS is not enabled.
