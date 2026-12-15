# Post-D/E resolved performance — locked design

**Status:** Locked by operator 2026-12-14.  
**Base:** cumulative main `66a237c` (D/E deployed).  
**Venom F5:** out of scope.

## Goal

Expose Asphalt-relevant driving characteristics beyond rank and four primary bars: ground speed, aerodynamic/air speed, nitro-mode speeds, and EVO deltas — via a shared read-only model consumed by Details, Compare, optional Export, and the expanded EVO editor panel.

## PR decomposition

| PR | Scope |
|----|--------|
| **A — #91 Priority F** | Extended calculation + audited metric matrix + nitro-mode derivation |
| **B — Presentation** | Compact Collection EVO cards + dedicated read-only Details + Compare Speed/Nitro + editor expandable panel |
| **C — Export** | Toolbar Export JSON/CSV/PDF (distinct from Backup JSON) |
| **D — Provider preference** | Workspace Prefer A9/ASEC/Withhold + fix 12 Cilindri A9Garage selection regressions |

**Sequence:** F → Presentation/Details/Compare → Export. Provider preference may proceed in parallel.

## Shared resolved-performance snapshot

Single read-only snapshot (Standard or EVO) with per-metric:

- `value` / `display` (MPH-first for speeds)
- `unit`
- `availability`: `calculated` | `estimated` | `imported` | `manual` | `reference_only` | `unavailable`
- `provenance` / `note`
- `baseline` (e.g. original gold-max) and `delta` where applicable
- `effect` / component contribution when known

**Rules:**

- Do not silently substitute gold-max for partial configurations.
- Preserve Calculated / Estimated / Imported / Manual source semantics.
- Unknown ≠ zero.
- Cards stay compact (rank + primary). Extended metrics live in Details / Compare / optional export / editor panel.

## Metric support matrix (audit — initial)

| Metric | Priority | Semantics (audit) | Derivation policy | Status |
|--------|----------|-------------------|-------------------|--------|
| Ground top speed | Mandatory | Additive leaf `topSpeed.ground` (km/h → mph) | Configured absolute | **Calculated** |
| Maximum air speed | Mandatory | Catalog leaf `topSpeed.air` (distinct from ground and corrected real air) | Configured absolute when present | **Calculated** when leaf present; else unavailable |
| Corrected real air | Mandatory where supported | ASEC viewer formula `correctedRealAirKmH(ground, nitro, realAirBuff)` | Established formula only | **Calculated** on ASEC path; unavailable without formula inputs |
| Normal nitro speed | Required | Nested `nitro.nitro.topSpeedBoost` | See nitro policy | ASEC: **Option 1** (ground+boost). A9 Lab uses extra 0.72×(final−stock) factor — **withhold** absolute until productized; retain reference-only |
| Perfect nitro | Required | `nitro.perfect.topSpeedBoost` | Same | Same |
| Triple-tap (explosive) | Required | `nitro.explosive.topSpeedBoost` | Same | Same |
| Shockwave | Required | `nitro.shock.topSpeedBoost` | Same | Same |
| Nitro speed gain | Required where supported | Absolute mode speed − unboosted ground | Only when absolute mode speed is calculated | Derived |
| Ground accel | Required | `accel.ground` | Absolute | Calculated |
| Air accel | Where supported | `accel.air` fold | **Unavailable** — fold coefficient not published; do not invent |
| Handling / steer | Where supported | `handling.main` / `handling.steer` | Absolute when numeric | Calculated |
| Nitro basic | Required | Primary nitro bar (`nitro.basic`) — not a boosted speed | Absolute | Calculated |
| Nitro gain leaves | Where supported | `nitroGain.*` | Effect disclosure | Effect / reference |
| Weight / archetype / rank | Required | Established evaluator | Absolute | Calculated |

### Nitro derivation policy (locked)

1. **Option 1** when `topSpeedBoost` is established as an additive speed delta (ASEC stock/viewer: \(V = V_{ground} + \Delta\)).
2. **Option 2** when provider evidence establishes an absolute speed field.
3. Otherwise retain **reference-only** annotations; withhold unsupported absolute calculations.
4. Do not invent airborne×shockwave combinations without data.
5. Identical speeds across modes are valid.

**ASEC evidence:** live Lab nitro speed 313.0 km/h = 299.9 + 13.1 (Shelby stock).  
**A9 evidence:** Lab formula `finalTop + storedBoost + 0.72×(finalTop−stockTop)`; stored boosts often pre-baked — do not treat as simple additive without productizing that formula.

### Per-mode exposure (when calculated)

For each supported mode:

- Absolute configured speed (mph)
- Boost over unboosted ground speed
- Original standard gold-max mode speed
- Effective EVO tuned mode speed
- Signed EVO difference  

Do not conflate gold-max vs EVO with boost-over-ground.

## Presentation (PR B)

- **Details:** first-class Collection action; read-only; no draft; no WC/PG writes.
- Sections: overview; Speed & Aerodynamics (ground / max air / corrected real air + nitro table); Vehicle dynamics; EVO equipment/effects when applicable; provenance.
- **Compare:** Overview / Speed & Nitro / Vehicle Dynamics / Investment; same snapshot; Standard↔Standard, Standard↔EVO, EVO↔EVO; no winner highlight on unknown/incompatible.
- **Cards:** compact; looser EVO layout; primary tuned stats; original values as secondary labels; purple EVO chip separate from gold-max; preserve class colors and `garage_rank` sort.
- Clarify Unconfirmed vs actual EVO confirmation vs observation status.

## Export (PR C)

- Separate toolbar **Export** (Backup JSON unchanged).
- Formats: versioned personal JSON; analysis CSV; print-ready PDF.
- Scope: entire roster / unlocked / current filters / selection.
- Dirty WC: explicit choice WC vs last durable; never persist edits because of export.
- No credentials, other users’ data, raw private provider blobs.
- Optional detailed speed/nitro section (structured; keep ordinary PDF compact).

## Provider preference (PR D)

- First verify per-vehicle explicit A9Garage selection resolves disputed metrics, persists Save/reload, and agrees across Collection/Compare/Editor (12 Cilindri regression).
- Workspace preference: Prefer A9Garage / Prefer ASEC / Strict agreement (Withhold).
- Per-vehicle overrides win.
- Preferred provider may resolve its own compatible disputed metrics with conflict provenance retained.
- Do not silently merge incompatible schedules/endpoint families.
- Regressions: 12 Cilindri, Mosler, Murcielago LP640 Roadster.
- Do not silently change existing personal preferences (operator desires A9Garage-first for new defaults only when unset).

## Freezes

tw5126 credentials/WC, Manual Shelby, BP, artwork, Tier A save, EVO 42/43, #80, 5545/5544/Colima/RC1/`de8f2b5`, sealed backups. No migration, publication, enrichment, RC2, cutover.

## Acceptance vehicles

Porsche Carrera RS 3.8, Shelby, SF90, Senna GTR, representative Standard cars; 12 Cilindri for provider preference.
