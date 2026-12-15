# Standard provider preference + 12 Cilindri Implementation Plan

> **For agentic workers:** subagent-driven-development or executing-plans.

**Goal:** Explicit A9Garage selection resolves disputed published metrics (12 Cilindri); add workspace Prefer A9/ASEC/Withhold without changing existing personal prefs; per-vehicle overrides win.

**Architecture:** Fix `readPublishedEndpointMetrics` / Collection/Compare/Editor agreement on `compatible_endpoint_provider`; add workspace pref key parallel to EVO preferred provider, applied only when vehicle has no explicit selection.

**Tech Stack:** existing `published-endpoint-metrics.js`, ConfigurationEditor provider radios, workspace prefs.

## Global Constraints

- Main `66a237c`+; independent of Export.
- No silent merge of incompatible schedules; conflict provenance retained.
- Do not default existing workspaces to A9Garage; only unset → documentable default policy later if operator asks.
- Regressions: 12 Cilindri, Mosler, Murcielago LP640 Roadster.
- Freezes unchanged.

### Task 1: Reproduce 12 Cilindri withhold with A9Garage selected

- Disposable/e2e or unit with fixture handling 55.63 / nitro 47.64 A9 vs ASEC 48.14 / 51.63
- Assert explicit `compatible_endpoint_provider: 'a9garage'` recovers metrics

### Task 2: Fix defect if present; persist Save/reload

### Task 3: Workspace preference UI + storage; overrides win

### Task 4: CI + review; no merge until authorized
