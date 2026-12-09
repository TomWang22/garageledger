# v0.9.1 — Persistence hardening + auth isolation

Split into two PRs per product request.

## PR A — `feature/persistence-hardening`
1. Nonempty Dec 8 garage acceptance (isolated owner key / report in `private/`).
2. Replace delete-all upsert with incremental sync (stable UUIDs, soft-remove, preserve `created_at` / history).
3. Per-metric provenance (no collapsed shared source).
4. Tests: nonempty migration, stable IDs, mixed provenance, history preservation.
5. Docs: NORMALIZED-PERSISTENCE, V1-GATES, CURSOR_TASKS, README.

## PR B — `feature/auth-tenant-isolation`
1. Auth provider hardening + local-mode production safeguards.
2. Runtime role + RLS + `SET LOCAL` tenant context.
3. Two-account isolation tests (mock + documented real-provider gates).
4. Guest↔account migration preview (no auto-overwrite).
5. Account lifecycle export/delete endpoints + docs (AUTH.md).
6. Open as PR #8 after #7 merges or in parallel if independent enough.

## Constraints
No Colima restart, no Auction ETL touch, no volume delete, no v0.9.0 tag until nonempty acceptance passes.
