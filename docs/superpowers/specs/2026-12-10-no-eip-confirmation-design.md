# Design — No-EIP configuration confirmation + operator reconfirmation

**Status:** approved for No-EIP implementation (PR #24); intermediate/below-max presets deferred

## No-EIP confirmation

Mirror gold-max / stock Garage Completion queues.

**Writes:** max stage + common + rare from the selected complete schedule at the owned=upg=max profile; **epic counts confirmed 0**.

**Provenance:** `user_confirmed_no_eip_configuration` (UI) / `acceptance_tooling_no_eip_configuration` (acceptance).

**Record on confirmation:** `applicable_eip_slots` (from schedule/profile) vs `installed` epic zeros — never conflate zero applicable with zero installed.

**Bulk exclude:** `chevrolet-corvette-c7-r` until evidence review; unsupported/incomplete schedules; conflicts.

## Operator reconfirmation (acceptance → user)

Acceptance-tooling kinds are **not** personal approval. UI must label them as acceptance tooling.

**Workflow:** Garage Completion “Operator reconfirm” queue lists `acceptance_tooling_*` cars; explicit confirm copies the same installed parts and rewrites provenance to the matching `user_confirmed_*` kind with a new timestamp and `promoted_from` field. No silent relabel. Does not touch `local`.

## Intermediate / below-max (design only — not in PR #24 presets)

See plan section in PR body: five-star profile confirmation for Devel Sixteen / Venom F5; intermediate owned>upg needs explicit stage/import entry. No implementation until approved.
