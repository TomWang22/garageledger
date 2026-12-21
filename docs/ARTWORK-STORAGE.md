# Persistent vehicle artwork — storage and recovery

**Workstream D.** Owner artwork is authenticated and account-scoped. Do not serve `private/` through Vite or unrestricted static routes.

## Canonical paths

| Scope | Path |
|---|---|
| Owner registry root | `private/image-registry/owners/account-<uuid>/` |
| Managed files | `…/assets/local/{carId}.{webp\|png\|jpg}` |
| Registry metadata | `…/registry.json` (`garageledger-image-registry/2`) |
| Lab / local-dev only | `private/image-registry/assets/local/` via `/dev/artwork*` |

`<uuid>` is the stable authenticated account id (same as `ownerKey` `account:<uuid>`). The UI never chooses the directory; the API derives it from the session.

## API

| Method | Route | Auth |
|---|---|---|
| `GET` | `/artwork-manifest` | cookie |
| `GET` / `PUT` / `DELETE` | `/artwork/:carId` | cookie (+ CSRF on mutations; `X-Artwork-Rights: affirmed` on PUT) |

Validation: WebP / PNG / JPEG, max 5 MiB, path-safe car ids, no symlink escape. A failed PUT leaves the previous managed file in place.

## Backup inclusion

`scripts/gl-backup.sh` archives `private/image-registry` (when present) into:

`…/private/private-recovery-artifacts.tar.gz`

That tarball includes `owners/account-<uuid>/` trees and the shared lab assets directory. Sealed backup sets must not be overwritten; take a new labeled backup for rehearsals.

## Isolated restore acceptance

1. Create a disposable labeled backup (never reuse a sealed set name):

   ```sh
   ./scripts/gl-backup.sh artwork-ws-d-rehearsal
   ```

2. Confirm `private/included.txt` lists `image-registry` and that the tarball contains `image-registry/owners/` when owner uploads exist.

3. Restore into an **isolated** stack only (`./scripts/gl-restore-rehearsal.sh <backup-dir>`). Do not restore into live Postgres **5556**, retired Compose **5545**, or Auction ETL **5544**.

4. After restore, sign in as the same account UUID and `GET /artwork-manifest` — car ids must match the pre-backup owner registry.

5. Confirm Collection / Compare still resolve `localOverride` via `/artwork/:carId` (credentials included).

### Verified 2026-12-11 (Workstream D)

- `scripts/gl-backup.sh` PRIVATE_LIST includes `image-registry` (owners trees ride along when present).
- Sealed set `pre-auth-cutover-20261210-215818/private/included.txt` lists `image-registry` (read-only check; sealed sets not modified).
- Disposable-account HTTP integration (`tests/integration/owner-artwork.test.js`) on PG **5556**: upload / replace / oversized / invalid / cross-account isolation / remove.
- Playwright `e2e/persistent-artwork.spec.js` (disposable schema + synthetic WebP/JPEG): Edit → Artwork tab upload for three cars, refresh, logout/login persistence, Collection + Compare screenshots under `GarageLedger-Backups/persistent-artwork-visual-20261211/`.
- Vite denies `/private/*` (404).

## Operational notes

- Password changes revoke sessions; re-login restores CSRF. Artwork files on disk are unchanged.
- Configuration / blueprint edits do not touch the image registry.
- Cross-account isolation: account B receives `404`/`empty` for account A’s car ids; never a foreign file body.
- Vite denies `/private/*` (see `vite.config.js`).

## Isolated end-to-end recovery rehearsal

Run the HTTP rehearsal with the isolated stack’s database environment. To keep the
synthetic archive and extracted copy, set `GL_ARTWORK_REHEARSAL_DIR` to an
existing parent directory; each run makes a new `gl-artwork-recovery-*`
subdirectory. Without the variable all files are temporary.

```sh
GL_DB_PORT=5556 GL_ARTWORK_REHEARSAL_DIR="$HOME/GarageLedger-Backups" \
  node --env-file="$HOME/GarageLedger-Backups/ops/isolated-accept-stack.env" \
  --test tests/integration/owner-artwork.test.js
```

The test bootstraps a disposable owner, uploads a synthetic WebP with authenticated
`PUT /artwork/bmw-i8-roadster`, and stops the source API. It archives only that
owner’s `private/image-registry/owners/account-<uuid>/` tree, including
`registry.json` and `assets/local/bmw-i8-roadster.webp`. It starts a second API
with a fresh working directory and the same disposable database schema. After a
fresh login confirms the original account UUID, GET must return `404` before
extraction and `200` with the original bytes and `image/webp` after extraction.
A second authenticated account must still get `404` and an empty manifest.

Verified on 2026-12-11, PG **5556** only:

- Disposable schema: `gl_account_test_62da8db391ff` (dropped after verification).
- Owner tree: `private/image-registry/owners/account-651922e6-c7e4-4dd3-a0e7-f74225d2ec5a/`.
- Archive: `~/GarageLedger-Backups/gl-artwork-recovery-jNI4Np/owner-artwork.tar.gz`.
- Extracted copy: `~/GarageLedger-Backups/gl-artwork-recovery-jNI4Np/restore/`.
- Owner GET: `404` → `200`; manifest: `bmw-i8-roadster`. Other-account GET: `404`; manifest: empty.
- Restored WebP SHA-256: `bd25bde9fc4427cd6f3babcb8f888fe6174ca48881c103e243d4c6f83f30aab6`.

This rehearses filesystem recovery, not database recovery. For a full recovery,
restore the matching PostgreSQL dump into an isolated database so the original
account UUID is available before restoring its registry. An account re-created
with the same username but a different UUID will not see the restored files.
No sealed backup sets, live PostgreSQL ports, or operator credentials were used
in this rehearsal.
