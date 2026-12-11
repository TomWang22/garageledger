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

3. Restore into an **isolated** stack only (`./scripts/gl-restore-rehearsal.sh <backup-dir>`). Do not restore into live 5545 / Auction ETL 5544.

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
