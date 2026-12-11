/**
 * Operator-gated claim of a named personal workspace by a local account.
 * Re-keys `personal-garage[-slug]` → `account:<uuid>` in one transaction without
 * touching state or revision. Requires the owner (RLS-bypassing) pool because the
 * source row is not visible under the account's tenant context.
 */
import {createHash} from 'node:crypto';
import {stableStringify} from '../src/shell-chrome.js';

export const CLAIM_CONFIRM_PHRASE = 'CLAIM-PERSONAL-GARAGE';
export const CLAIM_SOURCE_RE = /^personal-garage(?:-[a-z0-9-]+)?$/;
const OWNER_KEY_RE = /^account:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export class ClaimError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'ClaimError';
    this.status = status;
  }
}

export function assertClaimSource(id) {
  if (typeof id !== 'string' || !CLAIM_SOURCE_RE.test(id)) {
    throw new ClaimError('Only personal-garage workspaces can be claimed', 400);
  }
  return id;
}

function assertOwnerKey(ownerKey) {
  if (typeof ownerKey !== 'string' || !OWNER_KEY_RE.test(ownerKey)) {
    throw new ClaimError('Claim requires a signed-in account', 401);
  }
  return ownerKey;
}

export function stateFingerprint(state) {
  return createHash('sha256').update(stableStringify(state ?? null) ?? 'null').digest('hex');
}

export function claimCounts(state) {
  const cars = Array.isArray(state?.cars) ? state.cars : [];
  const byStatus = {};
  for (const car of cars) {
    const status = typeof car?.status === 'string' ? car.status : 'unknown';
    byStatus[status] = (byStatus[status] ?? 0) + 1;
  }
  return {
    cars: cars.length,
    active: cars.filter((car) => car?.active !== false).length,
    imports: Array.isArray(state?.imports) ? state.imports.length : 0,
    byStatus,
  };
}

async function normalizedVehicleCount(db, ownerKey) {
  const {rows} = await db.query(
    `SELECT g.id, count(v.id) FILTER (WHERE v.removed_at IS NULL)::int AS vehicles
     FROM personal_garages g LEFT JOIN owned_vehicles v ON v.garage_id = g.id
     WHERE g.owner_key = $1
     GROUP BY g.id`,
    [ownerKey],
  );
  return rows.length ? {exists: true, vehicles: rows[0].vehicles} : {exists: false, vehicles: 0};
}

async function destinationSummary(db, ownerKey) {
  const {rows} = await db.query(`SELECT revision::text AS revision, state FROM workspaces WHERE id = $1`, [ownerKey]);
  const normalized = await normalizedVehicleCount(db, ownerKey);
  const cars = rows.length ? claimCounts(rows[0].state).cars : 0;
  return {
    exists: rows.length > 0 || normalized.exists,
    revision: rows[0]?.revision ?? null,
    cars,
    normalizedVehicles: normalized.vehicles,
    blocked: cars > 0 || normalized.vehicles > 0,
  };
}

export async function previewClaim(adminPool, {sourceWorkspaceId, ownerKey} = {}) {
  const source = assertClaimSource(sourceWorkspaceId);
  const dest = assertOwnerKey(ownerKey);
  const {rows} = await adminPool.query(
    `SELECT revision::text AS revision, state FROM workspaces WHERE id = $1`,
    [source],
  );
  if (!rows.length) throw new ClaimError('Source workspace not found', 404);
  const destination = await destinationSummary(adminPool, dest);
  return {
    sourceWorkspaceId: source,
    ownerKey: dest,
    revision: rows[0].revision,
    fingerprint: stateFingerprint(rows[0].state),
    counts: claimCounts(rows[0].state),
    destination,
    canApply: !destination.blocked,
    confirmPhrase: CLAIM_CONFIRM_PHRASE,
  };
}

export async function applyClaim(adminPool, {sourceWorkspaceId, ownerKey, expectedRevision, confirmPhrase} = {}) {
  if (confirmPhrase !== CLAIM_CONFIRM_PHRASE) {
    throw new ClaimError(`Confirmation phrase ${CLAIM_CONFIRM_PHRASE} is required`, 400);
  }
  const source = assertClaimSource(sourceWorkspaceId);
  const dest = assertOwnerKey(ownerKey);
  if (!/^\d+$/.test(String(expectedRevision ?? ''))) throw new ClaimError('expectedRevision is required', 400);
  const expected = String(expectedRevision);

  const client = await adminPool.connect();
  try {
    await client.query('BEGIN');
    const {rows: locked} = await client.query(
      `SELECT id, revision::text AS revision, state FROM workspaces WHERE id = ANY($1::text[]) ORDER BY id FOR UPDATE`,
      [[source, dest]],
    );
    const src = locked.find((row) => row.id === source);
    if (!src) throw new ClaimError('Source workspace not found', 404);
    if (src.revision !== expected) throw new ClaimError(`Revision conflict; source is at revision ${src.revision}`, 409);
    const before = stateFingerprint(src.state);

    const destination = await destinationSummary(client, dest);
    if (destination.blocked) throw new ClaimError('Destination account already has a garage; refusing to overwrite', 409);
    await client.query(`DELETE FROM workspaces WHERE id = $1`, [dest]);
    await client.query(`DELETE FROM personal_garages WHERE owner_key = $1`, [dest]);

    await client.query(`UPDATE workspaces SET id = $2, updated_at = now() WHERE id = $1`, [source, dest]);
    await client.query(`UPDATE personal_garages SET owner_key = $2, updated_at = now() WHERE owner_key = $1`, [source, dest]);
    await client.query(`UPDATE personal_migration_runs SET owner_key = $2 WHERE owner_key = $1`, [source, dest]);

    const {rows: after} = await client.query(
      `SELECT revision::text AS revision, state FROM workspaces WHERE id = $1`,
      [dest],
    );
    const fingerprint = stateFingerprint(after[0]?.state);
    if (!after.length || after[0].revision !== expected || fingerprint !== before) {
      throw new ClaimError('Claim verification failed; no changes were made', 500);
    }
    const leftover = await client.query(`SELECT 1 FROM workspaces WHERE id = $1`, [source]);
    if (leftover.rows.length) throw new ClaimError('Claim verification failed; no changes were made', 500);
    await client.query('COMMIT');
    return {
      claimed: true,
      sourceWorkspaceId: source,
      ownerKey: dest,
      revision: after[0].revision,
      fingerprint,
      counts: claimCounts(after[0].state),
    };
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch { /* ignore */ }
    throw e;
  } finally {
    client.release();
  }
}
