# Isolation `ok: false` investigation (read-only)

**Date:** 2026-12-13  
**Environment:** authenticated isolated PostgreSQL **5556** (`gl-ci-accept-pg`)  
**Status:** Diagnostic only — **no workspace deletion performed**

## Checker

`tools/evo-release-recovery.mjs` → `isolationSummary(accounts, workspaces, configurations)`.

`ok` is `false` when any workspace id matching `^account:<uuid>$` has **no** corresponding row in `accounts` (UUID extracted from the id).

## Exact failed condition (5556 public schema)

| Workspace id | `accounts` row | Classification |
|---|---|---|
| `account:aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa` | missing | Orphan fixture |
| `account:bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb` | missing | Orphan fixture |
| `account:fdd44f8b-123a-4997-b455-e47e9743ed88` | `tw5126` | Legitimate |
| `account:924cc99d-f017-4bc7-a4a3-027dd4433155` | `rc2_recovery_…` | Legitimate |

## Provenance

`tests/integration/tenant-rls.test.js` seeds those two well-known UUIDs into the **public** schema on 5556 for RLS checks and does not always remove `workspaces` rows afterward (cleanup targets are best-effort; leftovers remain).

They are **not** real operator accounts. Usernames/credentials for those UUIDs do not exist in `accounts`.

## Security / API access

Cross-account isolation for real `local_account` sessions is covered by `tests/integration/evo-cross-account-isolation.test.js` (disposable schema): foreign workspace id, swapped session, and anonymous calls cannot read/overwrite another garage; shared `/catalog/evo-reference` exposes reference data only.

Orphan `account:aaaaaaaa…` / `account:bbbbbbbb…` ids cannot be authenticated through ordinary account login (no `accounts` row). Ordinary authenticated routes derive owner from the session account id — they do not accept client-supplied tenant takeover of those workspace ids.

**Conclusion:** diagnostic **fixture lifecycle** issue / false-positive for “security defect,” not an active cross-account API weakness. **Not release-blocking for pointer activation** once documented; cleanup remains separately authorized.

## Proposed orphan cleanup allow-list (dry-run first; deletion not authorized here)

Only these exact workspace ids, and only when `NOT EXISTS` matching `accounts.id`:

1. `account:aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa`
2. `account:bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb`

Also related `personal_garages.owner_key` equal to those two strings, if present.

**Never** include `tw5126`, `rc2_recovery_*`, `preview_owner`, or any workspace whose UUID exists in `accounts`.

Suggested future command shape (not executed):

```bash
# dry-run only until separately authorized
node tools/evo-orphan-workspace-cleanup.mjs --port=5556 --dry-run
# apply would require --confirm-delete-orphans plus the allow-list above
```
