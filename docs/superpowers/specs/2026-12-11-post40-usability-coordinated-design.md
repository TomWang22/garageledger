# Post–PR #40 usability — coordinated audit & design

**Status:** Design / planning only — **do not** implement as one combined PR  
**Base:** cumulative main `dd4672a1c0a5bda888eba1feaadbf5b3788524ea` (Merge PR #40 Star & Blueprint)  
**Acceptance surface:** isolated `tw5126` · UI `5191` · API `8791` · PG `5556`  
**CI (merge):** [48755196398](https://github.com/TomWang22/garageledger/actions/runs/48755196398) — unit, build, PostgreSQL integration, Playwright **success**  
**GitGuardian:** queued / no conclusion — **not** treated as pass  

---

## 0. Post-merge reconciliation

| Item | Status |
|---|---|
| Cumulative main | `dd4672a` (= PR #40 merge) |
| Local main served | UI+API cwd `/Users/tom/garageledger-rc` on 5191/8791 |
| Blueprint schedules / inventory / evidence | Preserved from PR #40; tw5126 still **0** recorded BP balances |
| Live revisions | personal-garage=**4** · validation-rc1-276=**9** · local=**1**; no live `accounts` |
| Show/Hide password WIP | Restored as **local uncommitted** on main (`LocalAccountForm.jsx` / `style.css`) — not bundled into a mega-PR |

### CRITICAL — tw5126 credential freeze

- Operator has set the isolated password for continued use (`password_changed_at` **2026-12-11 09:34:55Z** on 5556).
- **Do not** rotate, reset, regenerate, re-bootstrap, or overwrite the credential record with a generated password.
- Preserve account UUID `fdd44f8b-123a-4997-b455-e47e9743ed88` and garage.
- Automated auth failures → report or use a **separate synthetic** account; password-change tests use **disposable** accounts only.
- Never request or log the actual password.

---

## 1. Capability audit — defects & gaps

### 1.1 Account security & Settings

| Finding | Severity |
|---|---|
| **SAVED** + “loaded from PostgreSQL” + **Not connected** can appear together — they measure different things (workspace hydration vs Settings panel never inspected), not an outage | UX defect / clarity |
| After **Delete server garage**, header can still show **SAVED** (parent `dbStatus` not invalidated) | Important |
| Show/Hide exists only on Settings (local WIP); login/setup still fixed `type=password`; no eye icon semantics yet (text Show/Hide) | Gap |
| Password form is cramped horizontally; no new-password confirmation; Settings lacks `.account` layout spacing | UX |
| **No admin forgotten-password CLI** in repo yet (runbook names a proposal only) | Incomplete workstream |
| Password change **does** revoke all sessions server-side | OK |
| Delete garage: one `confirm()` only — no typed phrase / re-auth | Hardening gap |

### 1.2 Collection toolbar

~**30 controls** above first card (class + search + garage tabs + evidence modes + catalog + progression + sort + density + EVO + inventory + refresh). Mobile wraps everything; no advanced disclosure. Catalog policy persists in localStorage (`garageledger.ui.catalogPolicy.v1:<identity>`); density/EVO/progression/class/search are **not** persisted. ASEC recovery banner is account-eligible + unset pref + matching candidate — large when present.

### 1.3 Persistent artwork

| Capability | Status |
|---|---|
| Owner API PUT/GET/DELETE `/artwork/:carId` under `private/image-registry/owners/account-<uuid>/` | Exists |
| Validation (type sniff, 5 MiB, slug, rights) | Exists |
| Cross-account API isolation | Tested |
| **Wired into authenticated Edit dialog** | **Missing** — signed-in UI uses empty artwork manifest hook |
| Drag/drop + pre-save preview | Missing / weak |
| Vite static root may expose `private/` | Security follow-up |
| Backup scripts include image-registry when present | Untracked scripts; verify owner-level restore |

### 1.4 Multi-vehicle Compare

**Already supports 3+ vehicles.** Add vehicle appends selectors; bulk “Select filtered” adds a class. Cards max **4** (then table); Heatmap unlimited. Gaps: discoverability, table/heatmap class + imported-rank columns, Cards tab active while rendering table at 5+, account artwork not passed when signed in. **Do not duplicate** — improve UX on existing stack.

### 1.5 Analytics / garage completion

Overview today: ownership by class, confirmation prefixes, Auto evidence — **not** star/gold-max/EVO/stock completion matrix.

**Fresh tw5126 recompute** (JSONB read on 5556, ASEC-only, revision **3** — no password used):

| Metric | Value |
|---|---|
| Records | 300 |
| Unlocked / locked | **276 / 24** |
| Unlocked at max stars / below | **226 / 50** |
| Recorded EVO installed | **13** |
| Acceptance-prepared (pending) | **227** (stock 70 · gold_max **138** · no_eip **8** · selected_profile **11**) |
| Not prepared | **49** |
| Operator-confirmed | **0** |
| ASEC-only Auto | **227** exact + **49** tracker |
| BP balances | **0** |
| Parts-matched gold-max ∩ EVO | **0** → gold-max without recorded EVO = **138** (do **not** use 138−13) |
| Parts-matched no-EIP | **16** (≠ 8 provenance kinds — overlapping dimensions) |
| Stock parts all-zero | **70** |

Per-class unlocked at-max / below / EVO (unlocked only):  
D 40/1/3 · C 53/1/2 · B 61/8/3 · A 46/11/2 · S 26/29/3  

**Design rule:** overlapping dimensions (stars × parts package × EVO × confirmation) vs mutually exclusive completion categories must be labeled separately. Max stars ≠ gold-max; EVO-capable ≠ installed; acceptance-prepared ≠ operator-confirmed.

---

## 2. Workstream separation (descriptive names)

Prioritize **security/credentials** first, then Collection/artwork/Compare, then Analytics.

| # | Workstream | Scope | Depends |
|---|---|---|---|
| A | **Account security & Settings clarity** | Eye icons login/setup/Settings; vertical password form + confirm; policy/session copy; identity/prefs; backup vs advanced DB; destructive confirms; SAVED/Not connected clarity; delete→invalidate Saved | Freeze tw5126 |
| B | **Administrative password recovery (CLI)** | Previously approved local reset CLI; disposable-account tests; **no** HTTP reset; **never** touch tw5126 | A (coord) but independently incomplete today |
| C | **Collection toolbar redesign** | Primary vs advanced panel; class counts; reset browsing filters; compact catalog control; persist prefs story | — |
| D | **Persistent vehicle artwork in Edit** | Wire owner API into editor; preview; drag/drop; signed-in manifest; backup verify; Vite private deny | Synthetic images; no tw5126 password change |
| E | **Compare discoverability** | 2/3/4+ UX; bulk class; table/heatmap gaps; account artwork | D helpful |
| F | **Analytics garage completion** | Primary completion matrix + per-class; technical evidence secondary | Honest recomputation helpers |

**Do not** ship A–F as one PR.

---

## 3. Design proposals (summary)

### A — Settings / security

```
Profile & password
  [identity]
  Current password     [••••] (eye)
  New password         [••••] (eye)  ≥12 chars …
  Confirm new password [••••] (eye)
  [Change password — signs out everywhere]

Preferences (catalog default, …)

Backups
  Export JSON · Backup guidance

Advanced — Local PostgreSQL
  Status: Connected · revision N   |   Not inspected yet
  Inspect · Save · Restore …
  ── Danger zone ──
  Delete server garage (typed confirm)
```

- Eye icons: accessible `aria-pressed` / “Show password” on **login, setup, Settings**.
- Clarify chip: **Saved to PostgreSQL · rev N** vs **In memory (quota)** vs **Unsaved** vs **Server copy deleted**.
- DatabasePanel: on mount, inherit parent revision **or** label “Not inspected” instead of “Not connected”.
- On successful delete: clear parent `dbRevision` / force Unsaved or “No server copy”.

### B — Admin recovery CLI

- Offline/local operator tool requiring bootstrap/operator secret + target username; writes new hash; revokes sessions; audit log line.
- Tests only against disposable accounts created in integration harness.
- Explicit deny-list / guard: refuse `tw5126` unless a dual-flagged break-glass (default **refuse**).

### C — Collection toolbar

**Primary row:** class chips (color + counts) · search · EVO · progression · sort+direction · density/table  
**Advanced panel:** evidence mode · reference catalog · group-by · technical refresh  
**Always visible:** active filter chips + **Reset browsing filters** (class/search/EVO/progression/sort/density — **not** catalog policy)  
Keep Blueprint inventory + Refresh entry points.  
Replace large ASEC banner with compact account-aware catalog control; document same-browser persistence vs new browser/default.

### D — Artwork editor

Add **Artwork** section in authenticated Edit: file select, drag/drop, preview, Save/Change/Remove → owner API. Load owner manifest when signed in. Acceptance with synthetic fixtures; no tw5126 credential ops.

### E — Compare

Keep existing multi-select; improve empty-state copy (“Add up to …”), show count, keep Cards≤4 with clear switch to table, add imported-rank/class to table/heatmap, pass account artwork URLs.

### F — Analytics completion

Primary: mutually exclusive **configuration status** table (prepared families + unprepared + confirmed) **and** overlapping dimension strips (stars, EVO installed, parts gold-max, parts stock, …) with per-class D–S. Secondary: existing Auto/evidence diagnostics. Recompute live — never hardcode.

---

## 4. Wireframe inventory (for visual pass)

1. Collection primary + advanced toolbar (desktop/mobile)  
2. Compact / table collection density  
3. Vehicle Edit → Artwork  
4. Three-car Compare cards  
5. Analytics garage completion  
6. Settings password + persistence status  

(ASCII in §3; visual companion optional when operator wants mockups.)

---

## 5. Constraints (all workstreams)

- No tw5126 password rotation/reset/recreate  
- No live migration 005 / permanent account / live credentials / personal-garage claim  
- Preserve live 4/9/1, backups, 5545, 5544, RC1, Colima  
- No speculative performance solver / unauthorized artwork scrape  
- No unnecessary schema migration  
- GitGuardian reported independently  

---

## 6. Recommended first implementation slice

**Workstream A (Settings clarity + password UX)** as its own PR, carrying the preserved Show/Hide WIP + confirmation field + status copy fixes — **without** admin CLI (that is B) and **without** Collection/artwork.

Ask operator to approve ordering A → B → C/D → E → F (or reorder) before any implementation PR opens.
