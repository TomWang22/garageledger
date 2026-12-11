# PR #39 Design: Authenticated homepage and global navigation

**Status (2026-12-11):** Design approved and implementation complete on `feat/pr39-authenticated-home-nav`; isolated acceptance passed and the work is awaiting PR review. Not merged. Implementation plan: `docs/superpowers/plans/2026-12-11-pr39-authenticated-home-nav.md`.  
**Frozen main:** `c14a04c`  
**Independent of:** PR #38 (password recovery / admin reset)  
**Acceptance surface:** isolated `tw5126` · UI `5191` · API `8791` · Postgres `5556` (never live `5545`)

**GitGuardian (independent):** main `c14a04c` remains **queued / no conclusion** unless a completed result is obtained. Product CI green elsewhere does not clear that gate.

**Signed-in `/` (locked):** Landing stays reachable; CTA **Open Home** → `/app`. No automatic redirect away from public landing.

**Scope note:** Future database-persisted UI preferences remain out of scope for PR #39; this implementation uses browser-local preferences and includes no schema migration.

---

## 1. Problem statement

Manual HCI review of the isolated authenticated product shows a working app that still **reads as an internal administration dashboard**: permanent left sidebar, Overview tallies as the post-login default, and weak product identity after sign-in.

Goal: a polished **automotive companion** chrome with a true **feature-hub Home**, while keeping Overview as an explicit analytics workspace and preserving evidence honesty.

References: current isolated GarageLedger (operator screenshots / `private/hci-audit-2026-12-11/pr39-design-refs/`). A9Garage may inform layout hierarchy only — **do not** copy proprietary assets, branding, or implementation.

---

## 2. Current routing facts (investigation)

| Path | Signed out (`local_account`) | Signed in (`local_account`) |
|---|---|---|
| `/` | **Landing** (public) | **Landing** still — does **not** auto-redirect to `/app` |
| `/login`, `/setup` | Sign in / Setup | Redirected to **Overview** (`/app`) |
| `/app` | → Sign in | **Overview** (today’s default hub) |
| `/app/garage` etc. | → Sign in | App pages |

Sources: `src/app-routes.js` `resolveRoute` / `pathForPage`. Brand button and post-login return currently treat **Overview** as home (`APP_HOME = '/app'` → Overview).

**Public landing:** `/` renders `Landing` when signed out — verified by routing table and prior visual captures (`pr39-design-refs/public-landing.png`).

**Implication for PR #39:** introduce a distinct authenticated **Home** page at `/app`, move Overview to `/app/overview`, and decide authenticated `/` behavior (see §6).

---

## 3. Updated route map (proposed)

### Public
| Path | Page | Notes |
|---|---|---|
| `/` | Public Landing | Marketing / product story; **no personal garage data** |
| `/login` | Sign in | |
| `/setup` | Setup | Bootstrap only while zero accounts |

### Authenticated
| Path | Page | Notes |
|---|---|---|
| `/app` | **Home** (new feature hub) | Default after login unless deep-link return |
| `/app/overview` | **Garage Analytics / Overview** | Existing `OverviewDashboard` relocated |
| `/app/garage` | My Garage | Keep Collection / Bulk edit / Completion / Quick config / Parts tabs |
| `/app/compare` | Compare | |
| `/app/investment` | Investment | |
| `/app/import` | Import & Review | |
| `/app/settings` | Settings | Reachable primarily via account menu |

### Navigation labels (global bar)
Home · My Garage · Compare · Investment · Import & Review · Analytics · (Account menu → Settings, Log out)

**Deep links:** `returnPathAfterSignIn` keeps protecting `/app/*` requests; default fallback becomes `/app` (Home), not Overview.

**Lab / guest modes:** out of scope for visual redesign of product chrome; keep existing path helpers working for `local` + `GL_DEV_TOOLS` without requiring the new Home cards’ live previews.

---

## 4. Global navigation design

### Desktop
Replace `AppShell` left `<aside>` with a **top horizontal bar**:

```
┌──────────────────────────────────────────────────────────────────────────┐
│ [◆ GarageLedger]  Home  My Garage  Compare  Investment  Import  Analytics│
│                                      [SAVED/UNSAVED chip] [↓ Backup] [TW ▾]│
└──────────────────────────────────────────────────────────────────────────┘
│  Page title (h1)                                                          │
│  … page body …                                                            │
```

- Wordmark → **Home** (`/app`), not Overview.
- Active route: gold underline / quiet pill (existing accent tokens).
- Account menu: username visible; **Settings** + **Log out** inside menu (Settings removed from primary nav clutter).
- Save chip + Backup JSON stay compact in the header cluster.
- Max content width for Home body (~1100–1200px centered); other workspaces may stay full-bleed where tables need width.

### Mobile
- Collapse primary links into an accessible **Menu** disclosure (`aria-expanded`, focus trap optional phase-1: simple panel).
- Brand + menu button + account avatar remain visible.
- Page-specific tabs (Collection density, Compare modes, etc.) stay **below** the global bar unchanged.

### Non-goals
- No bottom tab bar in v1.
- No nested mega-menus.
- No workspace query parameters for `local_account`.

---

## 5. Authenticated homepage (feature hub)

### Role
Post-login destination and global **Home**. Not Overview tallies. Not the public landing.

### Layout (desktop wireframe)

```
                 Welcome back, tw5126
        Your garage · companion hub · navy/gold identity

  ┌────────────────────┐  ┌────────────────────┐  ┌────────────────────┐
  │ My Garage          │  │ Car Compare        │  │ Investment Planner │
  │ [class strip art]  │  │ [delta bars art]   │  │ [parts progress]   │
  │ 276 unlocked · …   │  │ Side-by-side …     │  │ Exact costs only…  │
  │ Open collection →  │  │ Open compare →     │  │ Open investment →  │
  └────────────────────┘  └────────────────────┘  └────────────────────┘
  ┌────────────────────┐  ┌────────────────────┐  ┌────────────────────┐
  │ Configuration      │  │ Garage Analytics   │  │ Import & Review    │
  │ Center             │  │ (Overview)         │  │                    │
  │ Completion/Quick…  │  │ Coverage tallies…  │  │ Bring exports in…  │
  │ Open garage tools→ │  │ Open analytics →   │  │ Open import →      │
  └────────────────────┘  └────────────────────┘  └────────────────────┘

  Catalog policy: Strict merged (default)  [Change…]   ← shared control (§7)
```

### Mobile wireframe
Single column, same six cards, 16–20px gutters, sticky top nav; cards stack in the order above.

### Card content rules
| Card | Route | Live preview (honest) |
|---|---|---|
| My Garage | `/app/garage` | Unlocked / locked counts; optional class chip strip |
| Car Compare | `/app/compare` | Static illustrative delta motif (not fake personal stats) |
| Investment Planner | `/app/investment` | Exact / estimate / unknown legend only |
| Configuration Center | `/app/garage` + Completion or Quick config tab | Pending confirmation count when known |
| Garage Analytics | `/app/overview` | One-line Auto availability summary |
| Import & Review | `/app/import` | CTA only if empty; else last-import hint if present |

### Visual hierarchy
1. Brand / greeting  
2. Six equal feature cards (2×3 desktop, 1×6 mobile)  
3. Shared catalog-policy strip  
4. No hero video, no parallax, no Lottie spam — one short fade-in of the grid is enough  

### Artwork
Original SVG/CSS illustrations or clearly licensed icons under `src/` / `public/` — **not** A9Garage/ASEC scraped assets. Cards must look complete when personal vehicle artwork registry is empty.

---

## 6. Public landing vs authenticated Home

| Concept | Path | Audience |
|---|---|---|
| Public landing | `/` | Signed-out visitors; illustrative previews only |
| Authenticated Home | `/app` | Signed-in feature hub |

**Recommended signed-in `/` behavior (choose in review):**

- **A (recommended):** Keep `/` as public landing even when signed in; header CTA “Open home” → `/app`. Matches current routing shape; avoids surprising marketing-page loss.  
- **B:** Redirect signed-in `/` → `/app`. Cleaner “product app” feel; public landing only when signed out.

Design default for PR #39 plan: **A**, with Home always reachable from the global bar. Operator may pick **B** at approval.

---

## 7. Reference-policy discrepancy (investigation)

### Observed (isolated `tw5126` HCI)
Operator-reported Auto tallies under **Strict merged**:

- 216 exact reference endpoints  
- 49 tracker  
- 265 Auto availability  
- 11 unavailable  
- 263 stored candidates  

### Prior ASEC-only acceptance (personal-garage)
- 227 exact · 49 tracker · 276 Auto  

### Root cause (code + data)
1. **Catalog policy is a browser `localStorage` preference**, keyed by workspace id (`catalog-policy-pref.js`):  
   `garageledger.ui.catalogPolicy.v1:<workspaceId>`  
2. Copying garage JSON into `account:<uuid>` changed the workspace identity. The old key for `personal-garage` **does not apply**.  
3. Default when unset: **`merged_strict`**.  
4. Workspace `meta.catalog_policy_default` on the isolated account copy is **`merged_strict`** (SQL).  
5. ASEC recovery banner (`shouldOfferAsecRecovery`) only fires for `personal-garage[-…]` ids — **not** for `account:*`. So the new account never got the one-time ASEC offer.

This is **not** silent restamping of candidates or evidence loss. It is **policy identity / preference continuity** after account-scoped ownership.

### Design response (no silent switch)
- Surface an explicit **Catalog policy** control on Home (and keep existing controls on Collection / Investment / Compare).  
- On first authenticated Home visit for `account:*` with unset pref: show a non-destructive chooser — **Strict merged (default)** vs **ASEC-only** (if ASEC catalog view present) — same honesty rules as today.  
- Do **not** auto-write ASEC-only to match prior 227 numbers.  
- Do **not** weaken conflict handling or rewrite candidates to force coverage.  
- Optional follow-up (separate from Home UI): extend recovery helper to `account:*` when prefs unset and ASEC-aligned candidates exist — still operator-chosen.

---

## 8. Preserve Overview

- Relocate existing `OverviewDashboard` to `/app/overview` (nav label **Analytics**).  
- Keep ownership distribution, configuration review, performance evidence coverage, technical diagnostics, and all evidence safeguards.  
- Home cards may deep-link into Overview sections via existing `onOpen` patterns where safe.

---

## 9. Approaches considered

| Approach | Pros | Cons |
|---|---|---|
| **1. New Home page + top nav (recommended)** | Clear product story; Overview stays analytical; matches brief | More route/test churn |
| 2. Keep Overview at `/app`, add cards above tallies | Less routing change | Still “dashboard first”; fails “not Overview as homepage” |
| 3. Reuse public Landing as signed-in Home | Shared visuals | Wrong semantics; risk of personal data bleed |

**Recommendation:** Approach **1**.

---

## 10. Authentication & routing regression plan

Automated (extend existing unit + Playwright; isolated 5556):

1. Signed-out `/` → Landing; no personal tallies/text.  
2. Sign-in without return path → `/app` Home (not Overview).  
3. Sign-in with return `/app/compare` → Compare.  
4. Authenticated `/login` → Home (or return path).  
5. Global nav: each primary target loads; Settings via account menu.  
6. `/app/overview` still renders OverviewDashboard evidence sections.  
7. My Garage page tabs unchanged.  
8. Catalog policy change on Home reflects on Collection/Investment without mutating cars.  
9. Mobile nav opens/closes and reaches Home + My Garage.  
10. Lab mode (`local` + dev tools) still reaches named slots without requiring Home cards.

Manual HCI (`tw5126` on 5191/8791/5556):

- Screenshot Home desktop + mobile width.  
- Confirm 300 / 276 still visible via My Garage / Analytics.  
- Confirm policy chooser does not alter fingerprints.  
- Confirm public Landing when signed out.

---

## 11. Out of scope

- PR #38 password recovery implementation.  
- Live migration 005, live account, claim, password assignment.  
- Live 5545 / Auction ETL 5544 / RC1 changes.  
- Vehicle artwork campaign; scraping A9Garage/ASEC images.  
- New performance solver / auto-confirm.  
- Silent policy forcing to recreate 227 exact under merged_strict.

---

## 12. Acceptance checklist (design review)

- [ ] Route map approved (especially signed-in `/` = A or B).  
- [ ] Desktop + mobile Home wireframes approved.  
- [ ] Top nav IA approved.  
- [ ] Feature-card set and Configuration Center target approved.  
- [ ] Policy discrepancy explanation accepted; chooser approach approved.  
- [ ] Artwork sourcing rules accepted.  
- [ ] Regression plan accepted.  
- [ ] Explicit go-ahead to write implementation plan / open PR #39 (still separate from #38).

---

## 13. Comparison references

| Artifact | Path / note |
|---|---|
| Public landing (prior visual) | `private/hci-audit-2026-12-11/pr39-design-refs/public-landing.png` |
| Current Overview-as-home (empty synthetic era) | `…/current-overview-as-home.png` |
| Collection chrome | `…/current-collection.png` |
| Operator Settings HCI | supplied screenshot (password visibility / rate-limit episode) |
| Isolated garage policy SQL | `meta.catalog_policy_default = merged_strict` on `account:fdd44f8b-…` |

Live freeze preserved during investigation: personal-garage **4**, validation **9**, local **1**; `accounts` absent on 5545.
