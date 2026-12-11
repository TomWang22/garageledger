# PR #34 Plan — Overview and Investment product redesign

**Design:** `docs/superpowers/specs/2026-12-10-auth-account-ownership-design.md` (PR sequence: Overview + Investment redesign)
**Evidence classes:** PR #31 — `src/configuration-evidence.js`, `src/collection-display.js`
**Base:** PR #33 (`feat/pr33-landing-app-shell`)
**Out of scope:** solver, auto-confirm, artwork redistribution, live personal-garage mutation, new investment math.

## Tasks

- [x] **Tallies** — `src/overview-dashboard.js` (pure): ownership by class (unlocked = active, locked = `raw.locked`), configuration review status via `confirmationStatus`, performance availability via the Collection Auto resolver, stored-candidate evidence via `classifyCandidateEvidence`, technical coverage via `coverage`.
- [x] **Overview** — `src/OverviewDashboard.jsx`: collection headline, daily-use CTAs (My Garage, Compare, Import), class-coloured ownership bars, review progress, performance availability, and technical coverage in a collapsed `<details>`.
- [x] **Investment** — `src/Workspaces.jsx` restyle only: headline reference totals with coverage denominators, review status, plain-language By class / By car tables, densest tallies in `<details>`. `investment()` / `investmentCoverage()` unchanged.
- [x] **Wiring** — `main.jsx` stays ≤ 46 lines; Overview receives the policy-selected catalog.
- [x] **Tests** — `tests/overview-dashboard.test.js`; e2e Investment checks open the details section.

## Overview tally mapping

| Overview category | Source | PR #31 meaning |
|---|---|---|
| Verified in-game | Auto `source: 'verified'` | Complete verified current observation |
| Installed-configuration calculation | Auto `installed_calculation` | Known parts + validated effects |
| Exact reference endpoint | Auto `reference_endpoint` | Parts fully known and package-consistent with a published endpoint; not a confirmation |
| Tracker | Auto `tracker` | Revision-aligned tracker display, unverified |
| Reference-profile estimate | Auto `reference_estimate` | Installed configuration unknown/incomplete |
| Unavailable | Auto `unavailable` | No honest source |

Each car is counted once, in the category Collection Auto actually shows. Stored candidates are tallied separately by evidence class (exact / installed / estimate / unsupported / out of date) so "N candidates" is never read as "N correct".

Confirmation: `operator_confirmed` / `pending_acceptance_tooling` / `unconfirmed` from `confirmation-provenance.js`, independent of evidence.

## Done when

`npm test` green; `npm run build` green; `main.jsx` ≤ 46 lines; Investment numbers unchanged for the same garage.
