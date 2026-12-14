# PR #82 Slice B — EVO configuration retention Implementation Plan

> **For agentic workers:** Branch `feat/pr82-slice-b-evo-retention` from `d022928` (or rebase after A if needed). Separate PR; no merge until reviewed. No new EVO release.

**Goal:** Actual EVO Tuned confirm → equip → apply/durable save → reload retains mode/unlock/provider/equipment; fix red success footer; rename primary/secondary → ASEC/A9Garage.

## File map

| File | Change |
|---|---|
| `src/ConfigurationEditor.jsx` | Footer message tone (success/info/error); ensure evo_configuration on save when evoChanged |
| `src/style.css` | `.config-ok`, optionally `.config-warn` |
| `src/EvoTuningPanels.jsx` | Prefer ASEC / Prefer A9Garage labels; keep `data-*` / values |
| `e2e/pr82-slice-b-evo-retention.spec.js` | Disposable Senna + Shelby regression |
| Tests for provider label strings |

## Tasks

1. Footer: `message` → `{text, tone}`; success never uses `config-error`
2. Provider preference labels; preserve selectors (`value=asec|a9garage`)
3. Verify confirmActualEvoTuned path writes evo_configuration on Apply/Save when changed
4. E2E Senna: select EVO → confirm gold-max → provider → equip → durable save → reload → reopen
5. E2E Shelby regression (existing Manual)
6. Assist search must not own without confirm (existing coverage assert)
7. Screenshots + PR

**Out of scope:** personal migration, new release, hard-coded Senna eligibility, Slice C calc.
