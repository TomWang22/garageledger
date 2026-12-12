# Attribute-level endpoint diagnosis (PR #52 Phase 6)

## Question

With compatible maxed regular upgrades, can an attribute at **0/cap** or **cap/cap** take the same-star no-EIP or full-EIP catalog endpoint independently of another attribute’s partial EIP count?

## Evidence

1. **Catalog endpoints** publish only package snapshots: stock, per-star full-EIP, and (at max) no-EIP. No per-EIP stat coefficients in ASEC, A9 details, or interactive calculators (ASEC + A9Garage audits).
2. **Equal-increment estimate** already treats installed∈{0, cap} as those endpoints when regulars are complete; middle counts stay interpolated/unvalidated.
3. **Independence is unproven** for middle counts (Kimera A9 card was a rank-fraction display model). Extreme counts (0 or full slots) match the published endpoints **only under the working assumption** that an attribute’s performance depends on its own upgrade/EIP package and not on other attributes’ EIP counts. ASEC/A9 publish no cross-attribute EIP interaction terms; in-game validation of that separability is still outstanding. When regulars match the endpoint package and the attribute’s EIP count is exactly 0 or cap, Custom Build may surface the published endpoint — never as independently validated total-build evidence.

## Decision for PR #52

**Supported exact promotion (no estimate toggle):** when `modifiers.regularsComplete === true` and the attribute’s installed EIP count is exactly `0` or `limit` (limit > 0):

| Installed | Source | Label |
|---|---|---|
| `limit` | Owned-star full-EIP profile stats | Attribute full-EIP endpoint (regulars complete) |
| `0` | Catalog `no_eip_stats` when owned = max; otherwise same-star `star_profiles[S].no_eip_stats` if present | Attribute no-EIP endpoint (regulars complete) |

**Not supported:** 0 < installed < limit without the experimental estimate; below-max without a same-star no-EIP node; EVO/OC; incomplete regulars.

This does **not** invent EIP stat coefficients. It only surfaces already-published endpoints when the draft’s regulars and that attribute’s EIP count match the endpoint’s package assumptions for that attribute.

Residual Unknown cells for partial EIP mixes remain correct until independent effect evidence exists.
