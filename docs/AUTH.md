# Optional account development mode

The local default is unchanged. The local API must not be publicly exposed. To test accounts, create a Supabase project and configure Google in its Auth provider settings. Add the exact local redirect origin to allowed redirects, e.g. http://localhost:5173. Set `GL_AUTH_MODE=account`, `GL_SUPABASE_URL`, `GL_SUPABASE_PUBLISHABLE_KEY`, and matching `VITE_GL_SUPABASE_URL` and `VITE_GL_SUPABASE_PUBLISHABLE_KEY` in `.env`. Never put a service-role key in a VITE variable. Restart both services.

The frontend uses Supabase JS PKCE, email/password signup/sign-in/reset and Google OAuth. The API resolves bearer identity using the configured provider's `/auth/v1/user` endpoint and uses only the returned UUID for workspace keys. No tenant ID from request bodies is trusted. Browser cache keys are per account; guest data is separate. Use one stable origin during testing. Import the guest backup manually to migrate it into an account.

The backend remains loopback-only and snapshot-based. No RLS, public deployment, account deletion, rate limiting, or production security audit yet. Provider integration and two-account isolation must be tested before release. Local mode has no authentication; never expose it. The public catalog endpoint is not personal data.

Docs: https://supabase.com/docs/reference/javascript/auth-signinwithoauth and https://supabase.com/docs/guides/auth/passwords .
