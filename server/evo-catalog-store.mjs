/**
 * Stage E EVO reference catalog storage: atomic publish, retained releases,
 * explicit pointer activation / rollback / deactivate-to-inactive, and lazy
 * per-car loading.
 *
 * Publication never writes evo_reference_pointers. Loading a pinned release
 * that is missing reports it as unavailable — no fallback to another release
 * or provider.
 *
 * Deactivate clears only the runtime default pointer for one provider. Saved
 * personal `reference_selection.release_id` pins are unrelated and remain
 * resolvable against retained immutable releases.
 */
import crypto from 'node:crypto';
import {
  EVO_RELEASE_KIND,
  EVO_RELEASE_UNAVAILABLE,
  EVO_RELEASE_VEHICLE_MISSING,
  EVO_SOURCE_PROVIDERS,
  assembleEvoVehicleRow,
  attachEvoReleaseIdentity,
  evoReleaseContentBytes,
  evoReleaseIdentity,
  evoReleaseRows,
  evoVehicleFromRows,
  releaseProviderForSource,
  sourceForReleaseProvider,
} from '../src/evo-catalog-release.js';

export const EVO_PUBLISH_LOCK = 'garageledger:evo-catalog-publication';
const NOT_MIGRATED_CODES = new Set(['42P01', '42703']);
const RELEASE_ID = /^\d{1,18}$/;

export class EvoCatalogError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export function sha256Hex(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

export function evoReleaseSha256(release) {
  return sha256Hex(evoReleaseContentBytes(release));
}

function isNotMigrated(error) {
  return NOT_MIGRATED_CODES.has(error?.code);
}

function assertReleaseId(value) {
  const text = String(value ?? '');
  if (!RELEASE_ID.test(text)) throw new EvoCatalogError('invalid_release_id', `Invalid release id: ${value}`);
  return text;
}

function assertReleaseProvider(provider) {
  if (sourceForReleaseProvider(provider) == null) {
    throw new EvoCatalogError('invalid_provider', `Unknown EVO release provider: ${provider}`);
  }
  return provider;
}

async function rollbackQuietly(client) {
  try {
    await client.query('ROLLBACK');
  } catch {
    /* connection already failed */
  }
}

/** Reassemble every (or one) vehicle bundle stored under a release. */
export async function readEvoReleaseVehicles(db, releaseId, carId = null) {
  const params = carId ? [releaseId, carId] : [releaseId];
  const filter = carId ? ' AND car_id = $2' : '';
  const {rows: versions} = await db.query(
    `SELECT car_id, raw FROM car_versions WHERE release_id = $1${filter} ORDER BY car_id`,
    params,
  );
  if (!versions.length) return [];
  const {rows: parts} = await db.query(
    `SELECT car_id, source_category, position, raw FROM evo_parts WHERE release_id = $1${filter}`,
    params,
  );
  const byCar = new Map(versions.map((row) => [row.car_id, []]));
  for (const part of parts) byCar.get(part.car_id)?.push(part);
  return versions.map((row) => evoVehicleFromRows(row.raw, byCar.get(row.car_id)));
}

async function insertRelease(client, release, {sha256, provenance}) {
  const {rows: [created]} = await client.query(
    `INSERT INTO catalog_releases(provider, version, source_url, sha256, kind, provenance)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb)
     RETURNING id, provider, version, sha256, imported_at`,
    [release.provider, release.version, release.source_url, sha256, EVO_RELEASE_KIND, JSON.stringify(provenance)],
  );
  const rows = evoReleaseRows(release);
  await client.query(
    `INSERT INTO cars(car_id, name)
     SELECT car_id, name FROM jsonb_to_recordset($1::jsonb) AS x(car_id text, name text)
     ON CONFLICT (car_id) DO NOTHING`,
    [JSON.stringify(rows.cars)],
  );
  await client.query(
    `INSERT INTO car_versions(release_id, car_id, class, max_stars, stock_stats, max_stats, evo_supported, raw)
     SELECT $1, car_id, NULL, NULL, NULL, NULL, NULL, raw
     FROM jsonb_to_recordset($2::jsonb) AS x(car_id text, raw jsonb)`,
    [created.id, JSON.stringify(rows.carVersions)],
  );
  await client.query(
    `INSERT INTO evo_parts(release_id, car_id, part_id, category, source_category, position, name, effects, raw)
     SELECT $1, car_id, part_id, category, source_category, position, name, effects, raw
     FROM jsonb_to_recordset($2::jsonb)
       AS x(car_id text, part_id text, category text, source_category text, position integer,
            name text, effects jsonb, raw jsonb)`,
    [created.id, JSON.stringify(rows.parts)],
  );
  return {created, rows};
}

/**
 * Publish releases in one transaction. Re-publishing identical content is a
 * no-op; the same provider+version with different content is refused. Before
 * COMMIT every release is read back and its fingerprint recomputed.
 */
export async function publishEvoReleases(client, releases, {publishedBy, reuseAttestation} = {}) {
  if (typeof publishedBy !== 'string' || !publishedBy) {
    throw new EvoCatalogError('actor_required', 'publishedBy required');
  }
  if (reuseAttestation !== true) {
    throw new EvoCatalogError('reuse_attestation_required', 'Explicit reuse attestation required to publish');
  }
  await client.query('BEGIN');
  try {
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [EVO_PUBLISH_LOCK]);
    const results = [];
    for (const release of releases) {
      assertReleaseProvider(release.provider);
      const sha256 = evoReleaseSha256(release);
      const {rows: [existing]} = await client.query(
        `SELECT id, sha256, kind FROM catalog_releases WHERE provider = $1 AND version = $2`,
        [release.provider, release.version],
      );
      if (existing) {
        if (existing.sha256 !== sha256 || existing.kind !== EVO_RELEASE_KIND) {
          throw new EvoCatalogError(
            'version_conflict',
            `${release.provider}@${release.version} already published with different content (release ${existing.id})`,
          );
        }
        results.push({
          status: 'already_published',
          release_id: String(existing.id),
          provider: release.provider,
          version: release.version,
          sha256,
        });
        continue;
      }
      const provenance = {
        ...release.provenance,
        sha256,
        published_by: publishedBy,
        published_at: new Date().toISOString(),
        reuse_attested: true,
      };
      const {created, rows} = await insertRelease(client, release, {sha256, provenance});
      const stored = await readEvoReleaseVehicles(client, created.id);
      const storedSha = evoReleaseSha256({...release, vehicles: stored});
      if (storedSha !== sha256) {
        throw new EvoCatalogError('fingerprint_mismatch', `${release.provider} read-back fingerprint ${storedSha} != ${sha256}`);
      }
      results.push({
        status: 'published',
        release_id: String(created.id),
        provider: release.provider,
        version: release.version,
        sha256,
        vehicles: rows.carVersions.length,
        parts: rows.parts.length,
      });
    }
    await client.query('COMMIT');
    return results;
  } catch (error) {
    await rollbackQuietly(client);
    throw error;
  }
}

async function lockedRelease(client, provider, releaseId) {
  const {rows: [release]} = await client.query(
    `SELECT id, provider, version, sha256, imported_at FROM catalog_releases
     WHERE id = $1 AND provider = $2 AND kind = $3`,
    [releaseId, provider, EVO_RELEASE_KIND],
  );
  if (!release) {
    throw new EvoCatalogError('release_not_found', `No ${provider} EVO release ${releaseId}`);
  }
  return release;
}

async function movePointer(client, {provider, releaseId, actor, note, action}) {
  assertReleaseProvider(provider);
  if (typeof actor !== 'string' || !actor) throw new EvoCatalogError('actor_required', 'actor required');
  await client.query('BEGIN');
  try {
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [EVO_PUBLISH_LOCK]);
    const {rows: [pointer]} = await client.query(
      `SELECT release_id::text AS release_id, previous_release_id::text AS previous_release_id
       FROM evo_reference_pointers WHERE provider = $1 FOR UPDATE`,
      [provider],
    );
    let target = releaseId == null ? null : assertReleaseId(releaseId);
    if (action === 'rollback') {
      if (!pointer) throw new EvoCatalogError('no_active_release', `${provider} has no active release to roll back`);
      target ??= pointer.previous_release_id;
      if (target == null) throw new EvoCatalogError('no_previous_release', `${provider} has no previous release`);
    }
    if (target == null) throw new EvoCatalogError('invalid_release_id', 'release id required');
    const release = await lockedRelease(client, provider, target);
    if (pointer?.release_id === target) {
      await client.query('ROLLBACK');
      return {status: 'unchanged', provider, release: evoReleaseIdentity(release), previous_release_id: pointer.previous_release_id};
    }
    await client.query(
      `INSERT INTO evo_reference_pointers(provider, release_id, previous_release_id, activated_at, activated_by, note)
       VALUES ($1, $2, $3, now(), $4, $5)
       ON CONFLICT (provider) DO UPDATE SET
         release_id = EXCLUDED.release_id,
         previous_release_id = EXCLUDED.previous_release_id,
         activated_at = now(),
         activated_by = EXCLUDED.activated_by,
         note = EXCLUDED.note`,
      [provider, target, pointer?.release_id ?? null, actor, note],
    );
    await client.query(
      `INSERT INTO evo_reference_pointer_events(provider, action, from_release_id, to_release_id, actor, note)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [provider, action, pointer?.release_id ?? null, target, actor, note],
    );
    await client.query('COMMIT');
    return {
      status: action === 'rollback' ? 'rolled_back' : 'activated',
      provider,
      release: evoReleaseIdentity(release),
      previous_release_id: pointer?.release_id ?? null,
    };
  } catch (error) {
    await rollbackQuietly(client);
    throw error;
  }
}

/** Point runtime "current" for one provider at a retained release. */
export function activateEvoRelease(client, {provider, releaseId, actor, note = null}) {
  return movePointer(client, {provider, releaseId, actor, note, action: 'activate'});
}

/** Restore the previous (or an explicitly named retained) release. */
export function rollbackEvoRelease(client, {provider, releaseId = null, actor, note = null}) {
  return movePointer(client, {provider, releaseId, actor, note, action: 'rollback'});
}

/**
 * Clear the runtime default pointer for one provider (inactive). Does not
 * delete catalog releases or mutate personal configurations / saved pins.
 * Idempotent when already inactive.
 */
export async function deactivateEvoRelease(client, {provider, actor, note = null}) {
  assertReleaseProvider(provider);
  if (typeof actor !== 'string' || !actor) throw new EvoCatalogError('actor_required', 'actor required');
  await client.query('BEGIN');
  try {
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [EVO_PUBLISH_LOCK]);
    const {rows: [pointer]} = await client.query(
      `SELECT release_id::text AS release_id, previous_release_id::text AS previous_release_id
       FROM evo_reference_pointers WHERE provider = $1 FOR UPDATE`,
      [provider],
    );
    if (!pointer) {
      await client.query('ROLLBACK');
      return {
        status: 'already_inactive',
        provider,
        release: null,
        previous_release_id: null,
        note: 'No active default pointer for this provider. Saved personal release pins are unchanged.',
      };
    }
    await client.query(`DELETE FROM evo_reference_pointers WHERE provider = $1`, [provider]);
    await client.query(
      `INSERT INTO evo_reference_pointer_events(provider, action, from_release_id, to_release_id, actor, note)
       VALUES ($1, 'deactivate', $2, NULL, $3, $4)`,
      [provider, pointer.release_id, actor, note],
    );
    await client.query('COMMIT');
    return {
      status: 'deactivated',
      provider,
      release: null,
      previous_release_id: pointer.release_id,
      from_release_id: pointer.release_id,
      note: 'Default pointer cleared. Immutable releases retained. Saved personal pins unchanged.',
    };
  } catch (error) {
    await rollbackQuietly(client);
    throw error;
  }
}

/** Release + pointer metadata only (no bundle payload). */
export async function listEvoReleases(db) {
  try {
    const {rows: releases} = await db.query(
      `SELECT id::text AS release_id, provider, version, sha256, imported_at,
              (provenance->>'vehicle_count')::int AS vehicle_count,
              (provenance->>'part_count')::int AS part_count
       FROM catalog_releases WHERE kind = $1 ORDER BY provider, id`,
      [EVO_RELEASE_KIND],
    );
    const {rows: pointers} = await db.query(
      `SELECT provider, release_id::text AS release_id, previous_release_id::text AS previous_release_id,
              activated_at, activated_by
       FROM evo_reference_pointers ORDER BY provider`,
    );
    return {status: 'ok', releases, pointers, activated: pointers.length > 0};
  } catch (error) {
    if (isNotMigrated(error)) return {status: 'not_migrated', releases: [], pointers: [], activated: false};
    throw error;
  }
}

/**
 * Lazy per-car load. For each source provider: a pinned release id (from the
 * saved selection) wins; otherwise the activated pointer; otherwise nothing.
 * Pinned-but-missing releases are reported in `row.unavailable`.
 */
export async function loadEvoVehicleRowFromCatalog(db, carId, pins = {}) {
  if (typeof carId !== 'string' || !carId) throw new EvoCatalogError('invalid_car', 'car id required');
  const pinned = {};
  for (const source of EVO_SOURCE_PROVIDERS) {
    if (pins[source] != null && pins[source] !== '') pinned[source] = assertReleaseId(pins[source]);
  }
  try {
    const {rows: pointerRows} = await db.query(
      `SELECT provider, release_id::text AS release_id FROM evo_reference_pointers`,
    );
    const pointers = new Map(pointerRows.map((row) => [row.provider, row.release_id]));
    const bundles = {asec: null, a9garage: null};
    const unavailable = {};
    for (const source of EVO_SOURCE_PROVIDERS) {
      const provider = releaseProviderForSource(source);
      const releaseId = pinned[source] ?? pointers.get(provider) ?? null;
      if (releaseId == null) continue;
      const {rows: [release]} = await db.query(
        `SELECT id, provider, version, sha256, imported_at FROM catalog_releases
         WHERE id = $1 AND provider = $2 AND kind = $3`,
        [releaseId, provider, EVO_RELEASE_KIND],
      );
      if (!release) {
        unavailable[source] = {release_id: releaseId, reason: EVO_RELEASE_UNAVAILABLE};
        continue;
      }
      const [vehicle] = await readEvoReleaseVehicles(db, release.id, carId);
      if (!vehicle) {
        if (pinned[source]) unavailable[source] = {release_id: releaseId, reason: EVO_RELEASE_VEHICLE_MISSING};
        continue;
      }
      bundles[source] = attachEvoReleaseIdentity(vehicle, release);
    }
    return {
      status: 'ok',
      car_id: carId,
      row: assembleEvoVehicleRow(carId, {...bundles, unavailable}),
      pointers: Object.fromEntries(pointers),
    };
  } catch (error) {
    if (isNotMigrated(error)) return {status: 'not_migrated', car_id: carId, row: null, pointers: {}};
    throw error;
  }
}
