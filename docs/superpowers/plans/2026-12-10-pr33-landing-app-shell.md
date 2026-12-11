# PR #33 Plan — Landing, login presentation, authenticated app shell

**Design:** `docs/superpowers/specs/2026-12-10-auth-account-ownership-design.md` (Routes; PR sequence)  
**Base:** PR #32 (`feat/pr32-auth-account-ownership`)  
**Out of scope:** auth security model (PR #32), Overview/Investment content depth (PR #34), live personal-garage mutation.

## Tasks

- [x] **Routing** — `src/app-routes.js` (pure: page ↔ path, `resolveRoute`, sign-in return path) and `src/use-app-route.js` (`history.pushState` + `popstate`, query string preserved, unsaved-draft guard on back/forward). No react-router.
- [x] **Public site** — `src/LandingPage.jsx`: brand-first hero, original SVG tachometer artwork, illustrative Collection / Compare / Investment previews (no garage data), `/login` and `/setup` auth stage.
- [x] **Login / setup** — `LocalAccountForm` takes `setup` from the route; field hints, busy state, inline error; same PR #32 client calls.
- [x] **App shell** — `src/AppShell.jsx` + `src/AccountMenu.jsx`: quiet sidebar nav, page title, compact save chip (`saveStatusChip`), backup, avatar initials menu (Profile & password → Settings, Log out).
- [x] **Lab chrome** — `workspaceBannerKind(id, {devTools})` shows banners only with `/health` `devTools: true` and a named `?workspace=`; signed-in accounts get no identity label (no "ACCOUNT DEVELOPMENT").
- [x] **Typography** — Archivo (expanded display) + IBM Plex Sans via one Google Fonts link; navy/gold tokens unchanged.
- [x] **Tests** — `tests/app-routes.test.js`; shell label / chip / initials updates in `tests/collection-shell.test.js`; e2e path sync + devTools-gated banners.

## Routes

| Path | Page | Signed out (local_account) | Signed in |
|---|---|---|---|
| `/` | Landing | Landing | Landing (CTA "Open your garage") |
| `/login` | Sign in | Sign in | → `/app` |
| `/setup` | Setup | Setup only while bootstrap is open, else → `/login` | → `/app` |
| `/app`, `/app/garage`, `/app/compare`, `/app/investment`, `/app/import`, `/app/settings` | App pages | → `/login`, then back to the requested page | Page |

Lab / guest modes (`local`, dormant Supabase `account`, API unreachable) open `/app/*` directly; `/?workspace=<named>` lands on `/app`.

## Done when

`npm test` green; `main.jsx` ≤ 46 lines; signed-in garage still loads via session `GET /workspace`; lab banners only with DEV_TOOLS + named slot.
