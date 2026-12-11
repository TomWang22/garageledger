# Multi-car Compare usability — design (Workstream E)

**Status:** Proposed for operator review before implementation  
**Base:** cumulative main `c533d26` (post-#45)  
**Expected PR:** #46 (actual numbering may differ)  
**Does not:** rewrite comparison engine, invent EIP/EVO effects, bundle Analytics (F) or Custom Build HCI

## Audit summary (functional vs presentation)

### Functional (engine keeps)

- Unlimited selection; Cards view for 1–4; Table/Heatmap for larger sets
- Shared `selection[]` from Collection → Compare (in-memory; not reload-persistent)
- Baseline = first selected in garage order; switchable; stable while still selected
- Auto (`auto_vs_auto`) default; mode preference in `garageledger.ui.compareMode.v1`
- Unknown stays unknown; mixed-source disclosure; imported rank never differenced on cards
- Opposite-side modes do not fill missing verified current from reference/tracker

### Functional gaps to fix in E

1. Cards tab can stay highlighted while table content shows after selection grows past 4
2. Table/Heatmap omit imported-rank disclosure (cards already separate it)
3. Opposite-side sort uses subject value for baseline row (display vs sort mismatch) — fix if cheap; else document

### Presentation / usability gaps (primary E scope)

- Weak “Add vehicle”; count buried in Bulk select
- No compact selected-vehicle strip with artwork
- No Collection “Compare selected (N)” CTA
- Baseline not marked in table/heatmap; limited a11y wording for deltas
- Table/heatmap: no artwork, no per-row remove

## Goals

Improve discoverability and layout for 2-, 3-, 4-, and larger multi-car Compare (including bulk class) **without** duplicating the comparison engine.

## Non-goals

- New evidence synthesis / cross-source “current performance” profiles
- Changing Auto resolution order or Collection display-mode semantics
- Persisting selection across full page reload (optional later)
- Workstream F Analytics; Custom Build HCI follow-up

## Recommended approach

**A — Enhance existing Compare shell + light Collection CTA** (recommended)

Keep `CompareWorkspace` / `ComparePage` / `vehicle-selector` / `compare-modes` / `compare-resolution`. Add:

1. **Toolbar:** prominent primary “Add another vehicle”; always-visible “N vehicles selected”; keep Clear secondary.
2. **Selected strip:** compact chips/cards (thumb artwork via existing registry, name, class, remove, optional replace via existing selector).
3. **Baseline:** keep select; add short hint (“Deltas vs …”); mark baseline row in table/heatmap (`data-baseline` / badge).
4. **Views:** when `selection.length > 4`, force Table (or Heatmap if already there) and disable/hide Cards or auto-switch with correct `aria-pressed`.
5. **Table/Heatmap:** imported-rank column or disclosure cell when canonical rank absent; signed deltas retain `+/-` text; add `aria-label` “higher/lower/equal vs baseline” where delta exists.
6. **Collection:** unobtrusive “Compare selected (N)” when `selection.length ≥ 1` (enable strong CTA at ≥ 2); navigates to Compare without clearing filters. Existing per-card Compare toggle remains.

**B — New Compare layout module** — higher churn, same engine; deferred.

**C — Presentation-only CSS** — insufficient for count/strip/table rank/Collection CTA.

## Interaction details

| Concern | Behavior |
|---|---|
| Add another vehicle | Primary button; appends empty selector slot (existing `ComparePage` add) |
| Count | `N vehicles selected` adjacent to Add/Clear |
| Compact strip | Mirrors `selection` order; remove updates shared state; artwork from owner/dev registry |
| Replace | Existing selector change-in-slot |
| Baseline | Select + strip/card/table marker |
| Cards 1–4 | Keep subgrid metric alignment; improve mobile stacking |
| >4 | Table/Heatmap only; fix active-tab bug |
| Bulk class | Existing bulk select retained; count visible outside collapsed details |
| Collection multi-select | Shared IDs + “Compare selected (N)” in Collection toolbar (muted until N≥1) |
| Auto default | Unchanged |
| Rank | Canonical Rank vs Imported rank remain separate; no delta on imported |
| Unknown | No fabricated numbers; withhold deltas when unresolved |

## Acceptance (E)

- Screenshots: 2 / 3 / 4 / larger (table) populated compares; Collection→Compare multi-select
- Mixed class, EVO-recorded, missing metrics, baseline switch, cards/table/heatmap
- Artwork still from owner registry after #45
- Mobile + desktop
- Full unit / build / PG integration / Playwright
- Disposable accounts / synthetic fixtures for mutations
- Open PR; **do not merge** until reviewed

## Freeze / ops

Isolated **5191 / 8791 / 5556** only. Preserve tw5126 UUID / hash / `password_changed_at`. No live 005, claim, 5545/5544 mutation, sealed backup overwrite.
