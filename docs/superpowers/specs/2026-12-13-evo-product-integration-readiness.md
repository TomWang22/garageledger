# EVO product-integration readiness (Phase 1)

**Date:** 2026-12-13  
**Cumulative main:** `eb707537f814dc260d6b6cf727bd2b3d1afe3d4f` (merge of PR #62 onto `534f4c2`)  
**Status:** readiness only — **no production wiring in this note**  
**Inputs reviewed:** PR #62 merge; `docs/superpowers/specs/2026-12-12-evo-decision-ready-report.md`; `docs/superpowers/specs/2026-12-12-evo-acquisition-parity-report.md`; `tools/evo-research/`; existing catalog merge, `evo_supported` / `raw.evo` / `evoParts`, `resolveSavedBuild`, performance-source taxonomy (#60–63).

Offline evaluator regression on this SHA: `node --test tools/evo-research/evaluate.test.js tools/evo-research/recorded-upstream.test.js` → **38 pass / 0 fail**.

---

## 1. What merging #62 actually delivered

| Artifact | Role |
|---|---|
| Decision-ready + acquisition/parity reports | Rules, coverage, source splits, eligibility conflicts |
| `tools/evo-research/evaluate.js` | Offline primary-bar model (not imported by `src/`) |
| Synthetic + recorded-upstream tests (38) | Shelby naïve rejection, archetype transitions, source splits |
| `recorded-upstream-cases.json` | Captured stock/archetype/part leaves for replay only |

**Not delivered by #62:** catalog ingest, `evo_parts` population, personal configuration model, production evaluator under `src/`, editor, `resolveSavedBuild` EVO path, Collection/Compare/Investment/Home/Analytics EVO numbers.

Raw ASEC/A9 JSON remains outside the public repo (`/tmp/evo-research-src/` during research). Cohort redistribution still needs operator attestation before any enrichment is applied to a personal workspace.

---

## 2. Current production baseline (unchanged by #62)

| Concern | Today |
|---|---|
| Performance source | `calculated` \| `imported` \| `manual` + first-open chooser (#60/#63) |
| Imported vs config | Historical import channel separate; observations under Advanced (#61) |
| Catalog EVO | Boolean `evo_supported` from ASEC `row.evo` / A9 flag bit; `evo_parts` allow-listed but **empty** |
| Personal EVO | `raw.evo` boolean; `evoParts` `{}`; Collection filter/badge only |
| Saved-build / rank / EIP estimate | **Withhold** when `raw.evo === true` (`modifier_configuration` / `evo_unsupported`) |
| `collection-evo.js` | Predicate `raw.evo === true` only |

No production path reads equipped component IDs or applies EVO effects.

---

## 3. Validated calculation coverage (research)

**Primary-bar model (one catalog at a time):** stock gold-max baseline → add numeric effect leaves → drivetrain curve replace → unique inclusive weight band → add archetype `rank` / `handling` once. Missing required bases fail closed; missing side-stat bases skip with reason. Do not blend ASEC+A9 into one car record.

**Mandatory Shelby case (Cast Iron + Heavyweight DT):** original gold-max **2548** / handling **58.97** / Normal → tuned **2698** / **51.97** / Heavy / 1886 kg. Naïve **2898** / **58.97** rejected. Residual 0 vs A9 and ASEC compute.

**Simulator parity:** all **374** A9 presets residual **0** vs `_evoComputeBuildStats` on primary bars; same evaluator vs ASEC combine on the **14** ASEC cars residual **0** when that file is the sole catalog. **100,665** enumerated mixes: no out-of-band weights, no overlapping/gapped bands.

**Acquisition coverage:**

| Source | Cars |
|---|---|
| ASEC `{id}_evo.json` + viewer list | **14** (cohort `evo_supported` true exactly these) |
| A9 Lab `evo_data` | **17** (14 overlap + Porsche, P1, C11) |
| Categories | `engine`, `drivetrain`, `nitroSys`, `nitroGainSys`, `specialPack` — one active id each; stock = unmodified |

**Not independent in-game validation.** Do not set `rank_validated`.

---

## 4. Explicit gates / unresolved interactions

Treat as **unsupported or operator-gated** until resolved with source evidence — do **not** invent coefficients or average catalogs:

| Issue | Gate |
|---|---|
| P1 / Porsche / C11 | Full A9 catalogs + residual 0 on presets; **no** ASEC file; cohort `evo_supported` false. Eligibility needs explicit operator policy before editor enablement |
| Murciélago stock rank | ASEC 3934 vs A9 3792 (+142 on all presets) |
| Valkyrie Overload rank | ASEC −250 vs A9 −375 (+125 on overload presets) |
| Chiron Lightweight DT / some nitro-gain | Weight/rank/nitro splits across sources |
| SF90 Street Drag Tires | Handling leaf shape differs |
| Nested nitro A9 encoding | Pre-baked absolutes; **not** in primary bars — do not add onto stock |
| `accel.air` → ground bar | Guide claims in-game fold; neither simulator publishes a coefficient — **withhold** fold |
| Incomplete personal slot | Evaluator withhold (`missing_ref`); Lab may still return stock rank — personal unknown ≠ Lab skip |
| Ticket / EIP costs | Published shapes vary (`[buy,sell]`, bare number, `"??"`, null); no free-ticket count in JSON |
| Cross-source id aliases | Same display name, different ids (e.g. `engine_overlaod` vs `engine_overload`) — identity is `(source, category, id)` |
| C11 Lab UI paint | Compute OK; live weight/archetype labels can desync when `updateEvoSimUI` throws |

**Personal `manualRank` / `raw.evo`:** never treat as equipped part list. Shared preset ranks (e.g. Porsche 2939 on Light and Heavy) are headlines, not unique builds.

---

## 5. Implementation readiness verdict

| Question | Answer |
|---|---|
| Ready to design acquisition + personal model + production evaluator promotion? | **Yes**, for the **14 ASEC-capable** cars (and A9-only when policy explicitly enables Lab-only eligibility) using **one catalog source per evaluation** |
| Ready to expose calculated EVO in Collection/Compare/etc.? | **No** until Stages A–C land and acceptance in §8 of the operator brief passes |
| Universal calculation support? | **No** — merge of research ≠ universal support |
| Operator workspace / tw5126 mutation? | **Forbidden** without separate authorization |
| Personal catalog enrichment preview? | **Read-only preview only** after Stage A; apply requires separate auth |

---

## 6. Target architecture (agreed direction)

```
Standard gold-max baseline
  → EVO evaluator (promoted from tools/evo-research, gated configs)
  → resolveSavedBuild (single arithmetic)
  → Collection / Compare / Investment / Home / Analytics
```

- Performance source (`calculated` / `imported` / `manual`) stays independent of Standard vs EVO Tuned configuration.
- One calculation engine; no duplicated EVO arithmetic in cards/Compare/Analytics.
- Explicit provenance; unknown tuned ≠ silent gold-max.
- Update taxonomy / exhaustive switches before any new source identifiers.

---

## 7. Proposed PR boundaries

Independently reviewable; **do not merge** a stage that exposes misleading incomplete EVO UX.

| Stage | PR theme | Ships | Must not ship alone |
|---|---|---|---|
| **A** | Catalog acquisition + normalized reference schema | Offline/authorized fetch → normalized EVO refs; provenance; P1/Porsche/C11 conflicts preserved; **read-only** enrichment preview artifact | Editor, personal mutation, `resolveSavedBuild` EVO numbers |
| **B** | Personal config model + production evaluator | Distinguishes capability / flag / unlock / owned / equipped / active Standard|EVO / unknown; promote evaluator under `src/`; Shelby + recorded regressions; stock vs unknown | Collection Auto showing EVO ranks for incomplete configs |
| **C** | Editor + `resolveSavedBuild` | Source-first preserved; Standard/EVO selector; EVO Tuning UI; saved-build resolves active compatible config; taxonomy updates | Partial workspace surfaces with wrong ranks |
| **D** | Cross-workspace + acceptance | Collection, Compare, Investment, Home, Analytics; disposable PG + Playwright matrix (Shelby workflow + #58–63 regressions) | — |

Suggested sequencing: **A → B → C → D**. Gate A enrichment apply and B/C/D production exposure on operator review.

---

## 8. Migration strategy (personal data)

1. Preserve `raw.evo` and legacy `evoParts` forever as historical.
2. New normalized structure alongside (capability ≠ flag ≠ unlock ≠ owned ≠ equipped ≠ active config).
3. Boolean `raw.evo` **never** auto-fills complete equipped parts.
4. Free-text legacy components **never** silent-map to catalog IDs.
5. Unknown ownership ≠ unowned; unknown equipped ≠ stock.
6. EVO calculation requires compatible recorded gold-max standard parts; otherwise surface reconciliation — do not auto-install every standard part.
7. Cancel / unsaved draft rules match Custom Build (#60): no write until Save.

---

## 9. Acceptance criteria (must hold before claiming done)

- Shelby Cast Iron + Heavyweight DT: **2698 / Heavy / 51.97**; reject **2898 / 58.97**.
- Source-only / performance-source matrix from #60–63 still green.
- Kimera PR #58 + route resilience PR #59 regressions green.
- Disposable account browser workflow (operator brief Phase 8) on 5191/8791/5556 only.
- No `rank_validated`; no tw5126 / 5545 / 5544 mutation; no RC2 / cutover.
- Visible rank = sort rank = disclosed rank; Calculated EVO labeled reference-derived.

---

## 10. Stop condition

This document is the Phase 1 deliverable. **No product `src/` changes authorized until the operator reviews this readiness note and the accompanying implementation plan.**

Companion plan: `docs/superpowers/plans/2026-12-13-evo-product-integration.md`.
