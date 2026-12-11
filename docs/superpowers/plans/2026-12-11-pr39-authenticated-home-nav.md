# PR #39 Authenticated homepage and global navigation — Implementation Plan

**Status (2026-12-11):** Implementation and isolated acceptance are complete on branch `feat/pr39-authenticated-home-nav`; awaiting PR review. Not merged. No live cutover was performed.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the sidebar admin chrome with a horizontal global nav and a six-card authenticated Home at `/app`, relocate Overview to `/app/overview` as Garage Analytics, keep public Landing at `/` for signed-in and signed-out visitors (Option A), and make catalog policy selection account-aware without silent source switches.

**Architecture:** Extend pure routing in `app-routes.js` (new Home + Overview paths). Rebuild `AppShell` as a top bar with responsive mobile menu and account-driven Settings. Add `AuthenticatedHome` feature-hub with clickable cards and shared catalog-policy strip. Prefer localStorage prefs keyed by `account:<uuid>` / workspace id; offer recovery notice for unset `account:*` prefs. No schema migration.

**Tech Stack:** React 18, Vite, existing CSS tokens (navy/gold), Node test runner, Playwright e2e, no react-router.

**Design:** `docs/superpowers/specs/2026-12-11-pr39-authenticated-home-nav-design.md` (approved; Option A locked).

## Global Constraints

- Base: cumulative main `c14a04c` (or later green main containing #32–#37). Independent of PR #38 password recovery.
- Acceptance only on isolated `tw5126` · `5191` / `8791` / `5556`. Never live `5545`, Auction ETL `5544`, RC1 mutation, migration 005, live claim, or personal credential changes.
- Preserve live revisions personal-garage **4** / validation **9** / local **1** and both verified backup sets under `/Users/tom/GarageLedger-Backups/`.
- No unauthorized A9Garage/ASEC artwork; original or appropriately licensed graphics only.
- No silent catalog-policy switch; no candidate/raw-evidence mutation to force tallies.
- Document future DB-persisted prefs as out-of-scope note only — **no** schema migration in PR #39.
- GitGuardian on main remains independently reported (queued / no conclusion unless completed).
- `main.jsx` stays within existing line budget discipline (prefer extracting Home wiring into focused modules).

---

## File map

| File | Responsibility |
|---|---|
| `src/app-routes.js` | Page ↔ path; Home vs Overview; Option A resolveRoute; returnPathAfterSignIn → `/app` |
| `tests/app-routes.test.js` | Routing regressions |
| `src/AppShell.jsx` | Horizontal nav, mobile menu, brand→Home, active states |
| `src/AccountMenu.jsx` | Username display; Settings + Log out |
| `src/AuthenticatedHome.jsx` (+ optional `authenticated-home.js`) | Feature hub cards + policy strip |
| `src/authenticated-home-cards.js` | Pure card model / preview helpers (testable) |
| `src/catalog-policy-pref.js` | Account-aware ASEC recovery eligibility |
| `src/OverviewDashboard.jsx` | Unchanged evidence logic; only mount path changes |
| `src/LandingPage.jsx` | Auth-aware CTA: Sign in vs Open Home |
| `src/main.jsx` / `Workspace` | Page switch for Home + Overview; pass policy/cars into Home |
| `src/style.css` | Top bar, home grid 3×2, card compositions, mobile nav |
| `public/` or `src/home-art/` | Original SVG/CSS illustrations for six cards |
| `tests/authenticated-home.test.js` | Card model + a11y/click targets |
| `tests/catalog-policy-pref.test.js` | Extend recovery for `account:*` |
| `e2e/primary-workspaces.spec.js` (+ new home cases) | Path sync, Home default, deep links |
| `tools/pr39_visual_acceptance.mjs` (optional) | Desktop/tablet/mobile screenshots on 5556 |

---

### Task 1: Routing — Home vs Analytics (TDD)

**Files:**
- Modify: `src/app-routes.js`
- Modify: `tests/app-routes.test.js`

**Interfaces:**
- Produces: pages `'Home'`, `'Overview'` (Analytics); `pathForPage('Home') === '/app'`; `pathForPage('Overview') === '/app/overview'`; `APP_HOME === '/app'`; signed-in unknown → Home; signed-in `/login` → Home; signed-in `/` → Landing (Option A); `returnPathAfterSignIn` default `/app`.

- [ ] **Step 1: Rewrite failing route expectations**

Update `tests/app-routes.test.js` so:

```js
// path list includes /app/overview; /app maps to Home not Overview
assert.equal(pageForPath('/app'), 'Home');
assert.equal(pageForPath('/app/overview'), 'Overview');
assert.equal(pathForPage('Home'), '/app');
assert.equal(pathForPage('Overview'), '/app/overview');

// Option A
assert.deepEqual(resolveRoute({authMode: LOCAL, authenticated: true, pathname: '/'}), {page: 'Landing', path: '/'});
assert.deepEqual(resolveRoute({authMode: LOCAL, authenticated: true, pathname: '/login'}), {page: 'Home', path: '/app'});
assert.deepEqual(resolveRoute({authMode: LOCAL, authenticated: true, pathname: '/nowhere'}), {page: 'Home', path: '/app'});

assert.equal(returnPathAfterSignIn('/login'), '/app');
assert.equal(returnPathAfterSignIn('/app/compare'), '/app/compare');
```

Keep lab/guest behaviors coherent: named `?workspace=` may still land on an app page; prefer Home as default app page instead of Overview where Overview was the anonymous default.

- [ ] **Step 2: Run tests — expect failures**

```bash
node --test tests/app-routes.test.js
```

- [ ] **Step 3: Implement routing**

In `app-routes.js`:

- `APP_PAGES` = `['Home', 'My Garage', 'Compare', 'Investment', 'Import & Review', 'Overview', 'Settings']` (Settings remains a page; primary chrome may hide it).
- `pathForPage`: Home → `/app`; Overview → `/app/overview`; others unchanged.
- `resolveRoute`: authenticated fallback and login/setup bounce → **Home**; **do not** remap authenticated `/` away from Landing.
- Nav-visible pages helper (optional export): `PRIMARY_NAV_PAGES` without Settings.

- [ ] **Step 4: Re-run tests — expect pass**

```bash
node --test tests/app-routes.test.js
```

- [ ] **Step 5: Commit**

```bash
git add src/app-routes.js tests/app-routes.test.js
git commit -m "$(cat <<'EOF'
feat(routes): authenticated Home at /app; Overview at /app/overview

Keep signed-in public Landing at / (Option A). Default post-login path is Home.
EOF
)"
```

---

### Task 2: Account-aware catalog policy recovery (TDD)

**Files:**
- Modify: `src/catalog-policy-pref.js`
- Modify: `tests/catalog-policy-pref.test.js` (or create if helpers only live in collection-shell tests)

**Interfaces:**
- Consumes: existing `readCatalogPolicy`, `writeCatalogPolicy`, `catalogPolicyPrefUnset`
- Produces: `shouldOfferAsecRecovery` true for `account:<uuid>` when pref unset + ASEC-aligned candidates (same gates as personal-garage, without auto-write)

- [ ] **Step 1: Failing tests**

```js
assert.equal(
  shouldOfferAsecRecovery({
    workspaceId: 'account:fdd44f8b-123a-4997-b455-e47e9743ed88',
    policyUnset: true,
    hasAsecAlignedCandidates: true,
  }),
  true,
);
assert.equal(
  shouldOfferAsecRecovery({
    workspaceId: 'account:fdd44f8b-123a-4997-b455-e47e9743ed88',
    policyUnset: false,
    hasAsecAlignedCandidates: true,
  }),
  false,
);
// personal-garage behavior unchanged
```

- [ ] **Step 2: Run — fail; implement eligibility for `account:` prefix; re-run — pass**

Do **not** change default `merged_strict`. Do **not** auto-set `asec_only`.

- [ ] **Step 3: Commit**

```bash
git commit -m "$(cat <<'EOF'
fix(prefs): offer ASEC catalog recovery for account-scoped workspaces

localStorage keys remain workspace-scoped; no silent policy switch.
EOF
)"
```

---

### Task 3: Horizontal AppShell + mobile nav

**Files:**
- Modify: `src/AppShell.jsx`
- Modify: `src/AccountMenu.jsx`
- Modify: `src/style.css`
- Modify: `tests/collection-shell.test.js` (labels / a11y hooks as needed)

**Interfaces:**
- Consumes: `onNav(page)`, `PRIMARY_NAV_PAGES` or filtered pages, `account.name`
- Produces: top bar; brand → Home; mobile menu button with `aria-expanded`; Settings only via account menu

- [ ] **Step 1: Sketch structure in AppShell**

Replace `<aside>` sidebar with:

- Top `header.app-topnav`: Wordmark button (`aria-label="GarageLedger home"`) → `onNav('Home')`
- Desktop `nav` links for Home, My Garage, Compare, Investment, Import & Review, Analytics (`Overview` label **Analytics** in UI, page id still `Overview`)
- Trailing cluster: save chip, Backup JSON, `AccountMenu`
- Mobile: menu toggle revealing the same links; close on navigate
- Below bar: optional `h1` page title for non-Home pages (Home may use greeting inside page)

- [ ] **Step 2: CSS**

- `.shell` becomes column layout (nav on top, main below)
- Active state: gold underline / quiet background
- Mobile breakpoints: collapse links into panel; ensure focusable controls
- Preserve existing navy/gold tokens

- [ ] **Step 3: Wire `main.jsx`**

- Pass nav pages without Settings (Settings via Profile menu → `onNav('Settings')`)
- Brand / “Open garage” CTAs that pointed at Overview → **Home**
- Mount `page === 'Home'` and `page === 'Overview'` separately

- [ ] **Step 4: Unit/smoke**

```bash
node --test tests/app-routes.test.js tests/collection-shell.test.js
```

- [ ] **Step 5: Commit**

```bash
git commit -m "$(cat <<'EOF'
feat(ui): horizontal global navigation for authenticated app shell

Brand links to Home; Settings stays in the account menu; mobile menu included.
EOF
)"
```

---

### Task 4: Authenticated Home feature hub (pure model + UI)

**Files:**
- Create: `src/authenticated-home-cards.js`
- Create: `src/AuthenticatedHome.jsx`
- Create: `src/home-art/*.svg` (or inline SVG components) — original art only
- Create: `tests/authenticated-home.test.js`
- Modify: `src/style.css`
- Modify: `src/main.jsx` (render Home)

**Interfaces:**
- Consumes: `cars`, `catalog`, `catalogPolicy`, `onCatalogPolicy`, `onOpen(page, tab?)`, `username`, recovery flags
- Produces: six cards → My Garage, Compare, Investment, My Garage+Completion/Quick config, Overview, Import & Review

- [ ] **Step 1: Pure card model tests**

```js
// buildHomeCards({cars, talliesSlice}) returns 6 cards with id, title, description, hrefPage, preview
// My Garage preview exposes unlocked/locked counts from cars
// Cards are unique compositions (assert distinct accent keys)
```

- [ ] **Step 2: Implement model + `AuthenticatedHome`**

- Desktop CSS grid: `grid-template-columns: repeat(3, 1fr)` → **3×2**
- Tablet: 2 columns; mobile: 1 column; max-width ~1120px centered
- Entire card is `<button>` or `<a role>` with keyboard activation (Enter/Space)
- Distinct accents/illustrations per card; empty artwork registry still looks finished
- Live previews only from real data (unlocked count, pending confirmations, Auto available) — never invent coverage
- Policy strip: shared select + recovery notice when `shouldOfferAsecRecovery` for account workspace
- Choosing policy calls existing `onCatalogPolicy` / `writeCatalogPolicy` only

- [ ] **Step 3: Wire into Workspace**

```jsx
{page === 'Home' && (
  <AuthenticatedHome
    username={localSession?.username}
    cars={cars}
    catalog={calcCatalog}
    catalogPolicy={catalogPolicy}
    onCatalogPolicy={setCatalogPolicy}
    onOpen={(p, t) => { if (nav(p) && t) setTab(t); }}
    workspaceId={/* account owner key or null */}
  />
)}
{page === 'Overview' && <OverviewDashboard ... />}
```

Configuration Center → `nav('My Garage')` + set tab `Completion` or `Quick config` (pick one primary; document in UI copy).

- [ ] **Step 4: Run unit tests**

```bash
node --test tests/authenticated-home.test.js tests/overview-dashboard.test.js tests/catalog-policy-pref.test.js
```

- [ ] **Step 5: Commit**

```bash
git commit -m "$(cat <<'EOF'
feat(ui): authenticated Home feature hub with distinct cards

Overview remains Garage Analytics at /app/overview; Home is the post-login hub.
EOF
)"
```

---

### Task 5: Public Landing CTA (Option A)

**Files:**
- Modify: `src/LandingPage.jsx`
- Modify: `src/main.jsx` (headerAction / actions)

- [ ] **Step 1: Auth-aware CTA**

- Signed out: **Sign in** (+ First-time setup when bootstrapRequired)
- Signed in: **Open Home** → `go('Home')` (not Overview)
- Keep feature discovery / brand; **zero** personal counts or authenticated workspace payloads on Landing

- [ ] **Step 2: Manual check**

Signed-out `/` and signed-in `/` both show Landing; only CTA differs.

- [ ] **Step 3: Commit**

```bash
git commit -m "$(cat <<'EOF'
fix(landing): Open Home CTA for signed-in visitors on public /

No automatic redirect away from the public landing page.
EOF
)"
```

---

### Task 6: Playwright + visual acceptance

**Files:**
- Modify: `e2e/primary-workspaces.spec.js` (and/or new `e2e/authenticated-home.spec.js`)
- Optional: `tools/pr39_visual_acceptance.mjs`

- [ ] **Step 1: E2E cases (local_account isolated stack)**

1. Signed-out `/` → Landing, Sign in visible, no personal tallies.  
2. Signed-in `/` → Landing, Open Home → `/app` Home.  
3. Login without return → `/app` Home (six cards).  
4. Visit `/app/compare` while signed out → login → lands Compare.  
5. Each card navigates to correct destination (Configuration Center opens garage tools tab).  
6. Global nav active states; Analytics → `/app/overview` still shows evidence sections.  
7. Account menu → Settings; Logout → public.  
8. Catalog policy: set ASEC-only, reload, still ASEC-only; Collection/Investment match; switch back to Strict merged.  
9. Refresh on `/app/garage` stays garage; back/forward between Home and Compare.  
10. Keyboard: tab to a card, Enter activates.

- [ ] **Step 2: Isolated policy verification (`tw5126` on 5556)**

With ASEC catalog views present, confirm HCI numbers (operator measure on Auto / Overview):

| Policy | Exact | Tracker | Available |
|---|---|---|---|
| Strict merged | **216** | **49** | **265** |
| ASEC-only | **227** | **49** | **276** |

Persist across reload/navigation; fingerprint / car counts unchanged (300 / 276 unlocked).

- [ ] **Step 3: Screenshots**

Desktop (~1280), tablet (~768), mobile (~390) for: public Landing signed-out, Landing signed-in, Home, Analytics, My Garage. Store under `private/hci-audit-…/pr39-visual/` (gitignored).

- [ ] **Step 4: Full suites**

```bash
npm test
npm run build
# against isolated DB only:
npm run test:e2e:ci   # with GL_AUTH_MODE/ports as required by harness
```

- [ ] **Step 5: Commit**

```bash
git commit -m "$(cat <<'EOF'
test(ui): PR #39 home navigation and catalog policy acceptance

Cover Option A landing CTAs, deep links, and policy persistence on isolated account.
EOF
)"
```

---

### Task 7: Docs + PR description (no live cutover)

**Files:**
- Modify: `docs/superpowers/specs/2026-12-11-pr39-authenticated-home-nav-design.md` (mark plan executed when done)
- Optional note in `docs/BACKUP-AND-RECOVERY.md` or AUTH: future DB-persisted UI prefs (explicitly **not** in PR #39)

- [ ] **Step 1: PR body checklist**

Include: Option A; route map; policy investigation summary; screenshot links; isolation statement (5556 only); GitGuardian reported independently; PR #38 not mixed in.

- [ ] **Step 2: Open PR when execution authorized** (not part of this planning-only turn)

---

## Isolated acceptance commands (operators)

```bash
# Stack (example)
# UI 5191 · API 8791 · Postgres 5556 · user tw5126
# Credentials: /Users/tom/GarageLedger-Backups/isolated-visual-tw5126-credentials.txt

open http://127.0.0.1:5191/
open http://127.0.0.1:5191/login
```

Live guard (must remain true throughout):

```bash
docker compose -p garageledger exec -T db psql -U garageledger -d garageledger -Atc \
  "SELECT to_regclass('public.accounts'); SELECT id||'='||revision FROM workspaces WHERE id IN ('personal-garage','validation-rc1-276','local') ORDER BY 1;"
```

---

## Done when

- [ ] `/app` is Home feature hub; `/app/overview` is evidence-aware Analytics  
- [ ] Horizontal nav + mobile menu; Settings via account menu  
- [ ] Option A Landing CTAs; no signed-in redirect off `/`  
- [ ] Policy chooser/recovery for `account:*`; Strict merged ↔ ASEC-only numbers verified on `tw5126`  
- [ ] Unit + build + Playwright green; visual screenshots captured  
- [ ] Live 5545 untouched; GitGuardian status reported separately in PR notes  
- [ ] No PR #38 recovery code mixed into this branch  

---

## Out of scope

PR #38 password recovery; live 005 / bootstrap / claim; schema for server-side prefs; vehicle artwork campaign; performance solver; auto-confirm.
