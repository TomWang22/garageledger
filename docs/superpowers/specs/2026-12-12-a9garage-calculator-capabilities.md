# A9Garage interactive calculator capabilities

Audited 2026-12-12 via Cursor browser on `https://a9garage.pages.dev/` (no login, public pages only). Reference car: **Kimera EVO37**.

Companion: ASEC interactive audit already complete at `/Users/tom/GarageLedger-Backups/calc-diagnosis-233900c/asec-calculator-capabilities.md` — reuse; do not re-run.

## TL;DR

| Capability | A9Garage calculator (`/calc`) | A9Garage car sheet (`/car/...`) | ASEC (prior audit) |
|---|---|---|---|
| Partial-build **credits** | Yes (live remaining cost) | No interactive partial builder | Yes (cost modal) |
| Per-import **rank** contributions | Yes (labeled `+N rank` on Unc/Rare/Epic) | Static tables / Rank per Import (page content) | No |
| Live **build rank** for arbitrary installs | Yes (header `RANK` updates with controls) | Stock / star / max snapshots only | Snapshots only |
| Intermediate **performance stats** (TS/Acc/Han/Nitro) for partial EIP mixes | **No** | Stock vs Max table + accel simulation; not partial-EIP | Snapshots only |
| Per-EIP **stat** gains | **No** | **No** | **No** |

**Conclusion for GarageLedger:** Upstream interactive calculators do **not** expose individual EIP performance effects. A9Garage **does** expose the same class of rank reference data already acquired in `api_rank` (`pr`/`rk`) and uses it to compute a live unvalidated build rank and remaining credits. That reinforces Phase 5 informational `rank_reference` integration; it does **not** authorize promoting `rank_validated` or inventing EIP stat coefficients.

## Pages exercised

### `/calc?car=kimera-evo37&cs=5&ts=5&up=12.8.4.2,12.8.4.0,12.8.4.2,12.8.4.1`

Kimera at 5★ with regulars maxed and epics **2 / 0 / 2 / 1** (URL `up=` encodes stage.unc.rare.epic per attribute).

**Inputs**

- Car search
- Current stars / Target stars
- Per attribute: Stage, Uncommon, Rare, Epic steppers (clamped to caps)
- Clear All / Max All; optional “include remaining EIPs” credit toggle
- Login sync (not used; public path only)

**Outputs**

- Header **RANK** (e.g. 3,064 for 2/0/2/1)
- Remaining Cost (credits)
- LVL earned breakdown (stages / unc / rare / EIPs / star unlocks)
- Per rarity label next to each control: e.g. Top Speed Epic `+31 rank`, Acceleration Epic `+17 rank`, Handling `+11`, Nitro `+10`

**Interaction check**

- Clicked Acceleration Epic `0 → 1` with other values held.
- URL updated to `...,12.8.4.1,...` for acceleration.
- Header rank moved **3,064 → 3,081** (= +17), matching the on-page `+17 rank` label.
- No Top Speed / Acceleration / Handling / Nitro **stat** fields appeared or changed on the calculator page (DOM text scan: rank + cost + rank labels only).

### `/car/kimera-evo37`

**Shows:** Stock vs Max performance table, overview copy, accel simulation (bholla64), event history links, unit toggle KM/H⇄MPH, link into Calculator.

**Does not show:** interactive partial EIP performance, or per-EIP stat deltas.

## Acquisition implications

1. **Rank references (`pr` epic/common/rare, and stage `rk`)** — already present in retained `api_rank` and mirrored in the public calculator UI. Ingest as `source_reported` / `endpoint_reconciled` informational references only (`rank_validated` unset/false).
2. **Live total build rank on A9Garage** — product of those references + installed counts. GarageLedger must **not** ship an experimental total-build rank solver in PR #52; display per-EIP contributions only.
3. **Performance stats** — still endpoint snapshots only across ASEC + A9Garage interactive surfaces. No legitimate upstream path found for individual EIP stat gains without in-game observation / research (`de8f2b5`).
4. **Reuse** — public pages only; no auth bypass; do not commit raw provider dumps into the public repo.

## Residual gaps (unchanged)

- Exact individual EIP **stat** gains: missing from all acquired datasets and both interactive calculators.
- Mid-star same-star no-EIP endpoints: not published.
- Independently validated partial rank: research branch, not this PR.

## Future offline research (not in PR #52)

**A9Garage calculator parity testing** — compare GarageLedger informational rank references and remaining costs against the public `/calc` live rank for fixed drafts (e.g. Kimera 2/0/2/1). This would be upstream-reference parity only, **not** independent in-game validation, and must not promote `rank_validated` or ship an experimental total-build rank solver.
