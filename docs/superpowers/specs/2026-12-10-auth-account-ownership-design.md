# Auth, account ownership, and product UI design

**Date:** 2026-12-10  
**Baseline:** `c46b766` (PR #31 merged)  
**Personal-garage:** revision **4** (immutable during development; claim is operator-gated)  
**Related plan:** `docs/superpowers/plans/2026-12-10-pr32-auth-account-ownership.md`

## Architecture decision

**Local-first username/password authentication** in the GarageLedger API — not live Supabase for this personal deployment.

| Decision | Choice |
|---|---|
| Auth provider | Postgres-backed accounts |
| Password hashing | argon2id |
| Sessions | Server `sessions` table + HttpOnly cookie `gl_session` |
| CSRF | Synchronizer token header on mutating cookie-auth requests; `SameSite=Lax` |
| Identity / RLS key | `account:<uuid>` as `app.owner_key` / workspace id |
| Supabase | Dormant / deferred; not required for product login |
| Product garage | Session → `GET/PUT /workspace` only; no `?workspace=` tenancy |
| Dev named slots | Loopback + `GL_DEV_TOOLS=true` only |

**Mode names**

| `GL_AUTH_MODE` | Role |
|---|---|
| `local` | Anonymous lab identity `local`; `/dev/*` only if `GL_DEV_TOOLS=true` + loopback |
| `local_account` | Product mode: username/password sessions |
| `account` | Legacy Supabase bearer (dormant; unchanged adapters) |

## Threat model

| Threat | Mitigation |
|---|---|
| Login brute force | Per-IP + per-username rate limits; generic errors |
| Session theft (XSS) | HttpOnly cookie; no tokens in `localStorage` |
| CSRF | SameSite + `X-CSRF-Token` on POST/PUT/DELETE |
| Workspace IDOR | Server binds garage to session account only |
| `/dev/*` bypass | Off unless local + DEV_TOOLS + loopback |
| Bootstrap abuse | One-time `GL_BOOTSTRAP_TOKEN`; disabled after first account |
| Credential leakage | Never log passwords; exclude from backups/frontend |
| Cross-account API | Session → `withTenant`; reject body owner fields |
| Artwork/backup leak | Owner-scoped paths; session required |
| Public exposure | Loopback default; no public bind by default |

## Personal garage claim (Phase 2)

1. Offline backup of personal-garage rev 4 + fingerprint.  
2. Bootstrap account.  
3. Claim preview (counts, revision, artwork).  
4. Typed confirmation + password.  
5. Re-key `personal-garage` → `account:<uuid>`; move artwork; migrate UI prefs.  
6. Verify tallies (227 exact / 36 estimate / 49 tracker Auto / 263 candidates / 227 pending).  
7. Leave `validation-rc1-276` rev 9 and `local` rev 1 untouched.

CI uses throwaway copies only. Live claim is a single operator runbook step.

## Routes

| Path | Audience |
|---|---|
| `/` | Public landing |
| `/login` | Public |
| `/setup` | Bootstrap (restricted) |
| `/app` Overview | Authenticated |
| `/app/garage` | Authenticated |
| `/app/compare` | Authenticated |
| `/app/investment` | Authenticated |
| `/app/import` | Authenticated |
| `/app/settings` | Authenticated |

## PR sequence

- **PR #32:** Auth, ownership, protected APIs, claim tooling, harden `/dev/*`  
- **PR #33:** Landing, login presentation, app shell  
- **PR #34:** Overview + Investment redesign  

## Constraints

No live personal-garage mutation during development; no auto-confirm; no solver; RC1 immutable; PG 5545; Auction ETL 5544 untouched; app not publicly exposed by default.
