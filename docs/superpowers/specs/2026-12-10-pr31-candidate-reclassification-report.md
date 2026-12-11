# PR #31 Candidate Reclassification and Configuration Acceptance Report

**Date:** 2026-12-10  
**Branch:** `feat/pr31-configuration-correctness`  
**Design:** `docs/superpowers/specs/2026-12-10-pr31-configuration-correctness-design.md`  
**Plan:** `docs/superpowers/plans/2026-12-10-pr31-configuration-correctness.md` (Task 7)  
**Tools:** `tools/pr31_configuration_acceptance.mjs` (read-only tallies + Giulia matrix), `tools/pr31_browser_acceptance.mjs` (isolated browser acceptance)  
**Source:** live `personal-garage` revision **4**, read inside a `BEGIN READ ONLY` transaction; revision and state fingerprint identical before and after  
**Policy:** ASEC-only (`selectCatalog(..., 'asec_only')`, 276 catalog entries) · 276 active cars

No live workspace was written. Stored `quickCandidate` blobs are untouched; every class below is computed at read time by `classifyCandidateEvidence` / `resolveCollectionStats`.

---

## 1. Reference classification of stored candidates

| Class | Count | Breakdown |
|---|---:|---|
| Exact Reference Endpoint | **227** | 70 stock · 149 star-profile · 8 no-EIP · 0 gold-max — all 227 **Pending confirmation** (acceptance tooling), 0 operator-confirmed |
| Reference-Profile Estimate | **36** | all 36 have unknown (empty) parts; **23** have EIP slots > 0 at the selected profile (the old "all EIP installed" implication was wrong for these) |
| Installed-Configuration Calculation | **0** | no validated catalog effects garage-wide |
| Unsupported | **0** | — |
| No aligned candidate | **13** | all 13: no stored candidate |
| **Total** | **276** | |

This reproduces the design's expected 227 / 36 / 0 / 13 exactly.

Exact Reference Endpoint means recorded parts are fully known and equal a published endpoint package. It does **not** mean the configuration is installed in game or operator-confirmed.

## 2. Auto source distribution (ASEC-only, new Auto order)

Auto order: verified current → installed calculation → exact reference endpoint → tracker → reference-profile estimate → unavailable.

| Auto source | Cars | Full 5 metrics | Partial |
|---|---:|---:|---:|
| Verified current | 0 | 0 | 0 |
| Installed-configuration calculation | 0 | 0 | 0 |
| Exact reference endpoint | **227** | 227 | 0 |
| Tracker | **49** | 0 | 49 |
| Reference-profile estimate | **0** | 0 | 0 |
| Unavailable | **0** | 0 | 0 |

The 49 tracker cars are the 36 empty-parts estimates plus the 13 cars without a candidate. Every empty-parts estimate has a revision-aligned tracker capture, so Auto now prefers the tracker in all 36 cases. Estimates are still shown, with the disclosure, in explicit **Calculated** mode.

Before PR #31, the same garage showed 263 "Calculated" and 13 Tracker in Auto (`tools/hci_refresh_candidates_isolated.mjs` targets). The 36 cars that moved were profile endpoints presented as if they described installed parts.

## 3. Metric completeness (what Auto shows)

| Measure | Cars |
|---|---:|
| All 5 metrics, including rank | 227 |
| All 4 performance metrics present | 274 |
| Top speed present | 274 |
| Acceleration / handling / nitro present | 276 / 276 / 276 |
| Rank present | 227 |
| No stats at all | 0 |

Tracker results never carry rank: tracker rank is not a calculated rank, and manual rank stays a separate "Imported rank" row. Two tracker captures lack a resolvable top speed.

## 4. Remaining-cost availability (independent of performance support)

| Measure | Cars |
|---|---:|
| Remaining credits known | 227 |
| Remaining credits unknown | 49 |
| Remaining import parts known | 227 |
| Reference missing | 0 |

Unknown parts never produce invented remaining costs. The 49 unknowns are the 36 empty-parts cars plus the 13 without recorded parts.

## 5. Candidate availability (not a correctness metric)

| Measure | Cars |
|---|---:|
| Stored candidate | 263 |
| Revision-aligned | 263 |
| Revision- and release-compatible | 263 |

**Retired headline:** "263 calculated". It counts candidate presence, not whether the candidate describes installed parts. Use sections 1–2 for correctness.

## 6. Giulia GTAm (`alfa-romeo-giulia-gtam`) on live rev 4 (read-only)

| Fact | Value |
|---|---|
| Owned / selected profile / max | 5★ / 4★ / 5★ |
| Parts | `{}` → **Installed configuration unknown** |
| Candidate class | **Reference-profile estimate** (endpoint `star_profile_4`, `installedAuthorized: false`, reason `installed_configuration_unknown`) |
| Confirmation | Unconfirmed |
| Auto | **Tracker** · 194.8 mph · 76.95 / 47.74 / 48.53 · rank — · Imported rank 2844 |
| Calculated mode | Reference-profile estimate · 191.9 mph · "Installed configuration unknown" · Unverified |
| Manual rank | 2844 preserved |
| Remaining credits / parts | unknown (0/104 priced slots known) |

Editor comparison strip (separate sources, never mixed):

| Stat | Tracker | Active candidate | 4★ reference | No-EIP | Gold-max |
|---|---|---|---|---|---|
| Top speed | 194.8 | 191.9 | 191.9 | 194.4 | 195.1 |
| Acceleration | 76.95 | 74.24 | 74.24 | 76.42 | 77.28 |
| Handling | 47.74 | 43.66 | 43.66 | 46.95 | 48.23 |
| Nitro | 48.53 | 39.97 | 39.97 | 47.31 | 49.35 |
| Rank | — | — | 2386 | 2761 | 2895 |
| Note | Unverified website capture | Estimate · unknown installs | Catalog endpoint | Catalog endpoint | Stock→max 8,607,360 credits |

## 7. Giulia matrix (in-memory clone, `tools/pr31_configuration_acceptance.mjs`)

| Draft | Completeness | Preview class | Top speed | Remaining credits |
|---|---|---|---|---|
| Unknown parts (`{}`) | unknown | Reference-profile estimate | 191.9 | unknown |
| Explicit zero @ 4★ | complete | Unsupported — "Parts match stock; select Stock as the reference profile" | — | 8,607,360 |
| Explicit zero @ Stock | complete | Exact reference endpoint (stock) | 186.4 | 8,607,360 |
| No-EIP preset | complete | Exact reference endpoint (no-EIP) | 194.4 | 1,440,000 |
| Gold-max preset | complete | Exact reference endpoint (gold-max) | 195.1 | 0 |
| Partial EIP (top-speed epic 1/2) | complete | Unsupported — per-part effects not validated | — (all) | 180,000 |
| Partial with one unknown epic field | partial | Reference-profile estimate (5★ profile, disclosed) | 195.1 | unknown |
| Arbitrary stage (top-speed stage 9/12) | complete | Unsupported | — (all) | 854,000 |

Lifecycle checks, all passing (24/24):

- Previews never mutate state.
- Gold-max confirm makes exactly one revision bump (0 → 1) and writes a fresh candidate stamped `evidenceClass: exact_reference_endpoint`. Auto then shows Exact reference endpoint at 195.1. Manual rank 2844 and the raw tracker capture are preserved, and the car is never marked verified.
- Changing to partial EIP (1 → 2) writes no candidate. The prior candidate is revision-stale (`candidate_not_revision_aligned`) and is not shown by Auto.
- Returning to gold-max (2 → 3) writes a fresh Exact candidate again.
- Confirming an unchanged draft is refused.

Rank is "—" in every preview because Giulia's imported rank 2844 is preserved (performance-only). No rank is inferred from parts.

## 8. Browser acceptance (isolated copy)

**Copy:** `personal-garage-pr31-accept`, created from rev 4 through `GET /dev/workspace/personal-garage` → `previewWorkspaceCopy` / `authorizeWorkspaceCopy` → `PUT /dev/workspace/personal-garage-pr31-accept`. Playwright blocks every non-GET API request except those to the copy. Blocked attempts: **0**.

**Environment:**
- Vite on **5181** with `VITE_GL_API_URL=http://127.0.0.1:8788`.
- A second local API on **8788** with `GL_ALLOWED_ORIGINS=http://127.0.0.1:5181`, using the same PostgreSQL and the same server code.
- This pair was needed because the existing Vite on 5173 was serving stale pre-editor modules (its file watcher had missed the branch changes). That process was left untouched.
- **CORS:** the default allowlist is 5173 only, so a non-5173 app origin needs its own API instance with that origin added.

**Storage:** the copy is about 32 MB, above the browser localStorage quota. Editor commits therefore stay in memory, and the app's quota notice appears. Persistence was verified through Settings → Connect / inspect → Save to PostgreSQL on the copy, with a confirm dialog naming the copy. The copy was then reloaded from PostgreSQL.

**Result:** **34/34 checks pass** (`private/hci-audit-2026-12-10/pr31-acceptance/browser-assertions.json`).

| Check | Result |
|---|---|
| Auto on Giulia prefers Tracker (194.8) over the empty-parts estimate; imported rank 2844 shown | pass |
| Calculated mode shows Reference-profile estimate 191.9 with "Installed configuration unknown" + Unverified | pass |
| Editor opens from Collection Edit with 16 blank ("unknown") fields; Saved parts = unknown; Review disabled until a change | pass |
| Comparison strip shows Tracker / candidate / 4★ / No-EIP / Gold-max values and Stock→max 8,607,360 | pass |
| Gold-max draft preview: Exact reference endpoint 195.1 | pass |
| Partial EIP and arbitrary stage previews: Unsupported, all performance "—" | pass |
| No-EIP draft: Exact 194.4; explicit zero at Stock: Exact 186.4; explicit zero at 4★: Unsupported with "select Stock" hint | pass |
| Cancel: no request, card unchanged, reopened editor starts from saved unknown parts | pass |
| Confirm gold-max (revision 0 → 1, fresh candidate checkbox on) → card Exact reference endpoint 195.1 · Unverified | pass |
| Parts change to partial EIP (1 → 2): candidate write disabled; Auto and Calculated show Unavailable (stale candidate hidden) | pass |
| Back to gold-max (2 → 3): fresh candidate offered and written; card Exact again | pass |
| No API writes before the explicit save; copy unchanged in PostgreSQL until then | pass |
| Save to PostgreSQL on the copy: Giulia revision 3, candidate revision 3 `exact_reference_endpoint`, not verified, manual rank 2844, tracker capture fingerprint unchanged | pass |
| Reload from PostgreSQL: Giulia Auto = Exact reference endpoint 195.1 | pass |
| `personal-garage` 4 → 4, `validation-rc1-276` 9 → 9, `local` 1 → 1 (revision + state fingerprint) | pass |

Screenshots are private and gitignored, under `private/hci-audit-2026-12-10/pr31-acceptance/`:

| File | Shows |
|---|---|
| `a-collection-auto-giulia.png`, `a-giulia-auto-tracker-card.png` | Collection Auto — Giulia on Tracker |
| `a2-giulia-calculated-estimate-card.png` | Calculated mode — Reference-profile estimate |
| `b-editor-giulia-unknown-parts.png` | Editor, unknown parts |
| `c-editor-gold-max-exact.png` | Gold-max draft, Exact |
| `d-editor-partial-eip-unsupported.png`, `d2-editor-arbitrary-stage-unsupported.png` | Unsupported, dashes |
| `e-editor-no-eip-exact.png`, `e2-editor-explicit-zero-profile4.png` | No-EIP draft, explicit zero |
| `f-review-gold-max-confirm.png` | Review & confirm diff |
| `g-giulia-auto-exact-after-confirm.png` | Card after confirm |
| `h-giulia-stale-candidate-after-parts-change.png` | Stale candidate hidden |
| `i-giulia-fresh-candidate-supported.png` | Fresh candidate |
| `j-settings-saved-copy.png` | Explicit save of the copy |
| `k-giulia-after-reload-from-postgres.png` | Persisted after reload |

## 9. Observations (no action taken in PR #31)

1. **Estimates no longer appear in Auto on this garage.** All 36 have tracker evidence. Estimates remain reachable in Calculated mode and the editor, always disclosed.
2. **Two estimates still store a profile rank**: `chevrolet-corvette-c7-r` (2814) and `mercedes-benz-clk-gtr` (3575). Neither has a manual rank. Auto shows Tracker without rank; Calculated mode shows the stored profile rank under the Reference-profile estimate label. These cars are already tracked in `2026-12-10-deferred-clk-c7r-review.md`.
3. **A partially unknown draft at max stars previews as an estimate** from the selected (5★) profile, labeled and disclosed as partial. It is never presented as an installed calculation.
4. **After a parts edit, the tracker capture becomes stale** (captured at revision 0). An unsupported mix therefore resolves to Unavailable, not to a stale tracker. That is intended: the stale tracker is not current evidence for the new parts.
5. **Persistence for large named workspaces** depends on the explicit PostgreSQL save, because the browser quota is exceeded. This is the existing PR #30 behavior, now exercised end-to-end.

## 10. Reproduce

```bash
node tools/pr31_configuration_acceptance.mjs                       # live rev 4, READ ONLY
GL_API_PORT=8788 GL_ALLOWED_ORIGINS=http://127.0.0.1:5181 node --env-file=.env server/local.mjs &
VITE_GL_API_URL=http://127.0.0.1:8788 npx vite --host 127.0.0.1 --port 5181 --strictPort &
GL_API_URL=http://127.0.0.1:8788 GL_APP_URL=http://127.0.0.1:5181 node tools/pr31_browser_acceptance.mjs
```
