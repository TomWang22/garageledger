# Plan: Slice 1 — EVO eligibility visibility + provider usability

**Branch:** `feat/evo-editor-eligibility-visibility`  
**Base:** `6d5c8cd`

## Files

| File | Role |
|------|------|
| `src/evo-editor-eligibility.js` | Pure predicates: show ActiveConfiguration, catalog capable, usable sources |
| `src/evo-provider-preference.js` | Workspace preferred provider read/write + draft auto-select helper |
| `src/ConfigurationEditor.jsx` | Wire visibility + auto-select on open |
| `tests/evo-editor-eligibility.test.js` | Bentley / Shelby / historical / gated cases |
| `tests/evo-provider-preference.test.js` | Preference + auto-select precedence |

## Tasks

1. TDD eligibility predicates
2. TDD provider preference + auto-select
3. Wire ConfigurationEditor
4. Unit tests green; open PR; stop before merge
