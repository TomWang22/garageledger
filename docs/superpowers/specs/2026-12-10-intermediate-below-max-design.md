# Design — Intermediate and below-max configuration presets (not implemented)

**Status:** design only for operator review before any further preset PR

## Cohorts

| Group | Count | Vehicles |
|-------|------:|----------|
| Intermediate (owned > upg > 0; no evo/manual/no-EIP) | 9 | Battista 5/1/6, 812 Superfast 5/3/5, Revuelto 5/1/6, Temerario 6/1/6, Terzo Millennio 6/2/6, NIO EP9 4/1/4, Noble M600 6/2/6, 911 GT2 RS Clubsport 6/1/6, Vision 1789 6/2/6 |
| Owned = upg below max | 2 | `devel-sixteen` 5/5/6, `hennessey-venom-f5` 5/5/6 |

## Below-max five-star profile (Devel Sixteen, Venom F5)

**Proposal:** explicit `profile_star_configuration_confirmation` for a selected star S (here S=5) when `owned == upg == S < max`.

Operator confirms: all applicable stages/common/rare/epic **required through star S** are installed per the selected complete schedule (`required_stars <= S` max slots).

Does **not** imply six-star gold-max. Remaining costs to max stay nonzero. Provenance: `user_confirmed_profile_configuration` with `confirmed_profile_stars: 5`.

Requires complete schedule through S; exclude if incomplete/conflicting.

## Intermediate (owned > upg)

No automatic inference from the star gap. Minimum operator input: enter installed stage/common/rare/epic at the **current upgrade profile**, or run a future guided part-entry flow. Tracker often shows stock-like endpoints with OWNED — not authorization.

## Out of scope until approved

Implementing these presets, manual-rank solving, EVO/OC, EIP effect invention, speed-unit forcing, verified-current promotion.
