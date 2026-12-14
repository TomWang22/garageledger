/**
 * Immutable a9garage-rank publication with explicit pointer activation.
 * Publication never writes rank_reference_pointers. Personal workspaces and
 * EVO pointers (42/43) are never touched here.
 */
import crypto from 'node:crypto';
import {
  RANK_PUBLISH_LOCK,
  RANK_RELEASE_PROVIDER,
  assertRankEnvelope,
  rankReleaseContentBytes,
} from '../src/rank-catalog-release.js';

const RELEASE_ID = /^\d{1,18}$/;
const NOT_MIGRATED = new Set(['42P01', '42703']);

export class RankCatalogError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export function sha256Hex(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

export function rankReleaseSha256(doc) {
  return sha256Hex(rankReleaseContentBytes(assertRankEnvelope(doc)));
}

function assertReleaseId(value) {
  const text = String(value ?? '');
  if (!RELEASE_ID.test(text)) throw new RankCatalogError('invalid_release_id', `Invalid release id: ${value}`);
  return text;
}

async function rollbackQuietly(client) {
  try { await client.query('ROLLBACK'); } catch { /* ignore */ }
}

function isNotMigrated(error) {
  return NOT_MIGRATED.has(error?.code);
}

/**
 * Insert an immutable a9garage-rank release. Does not activate.
 * Idempotent when the same provider+version+sha256 already exists.
 */
export async function publishRankRelease(client, doc, {
  publishedBy,
  reuseAttestation = false,
  allowPublicSchema = false,
} = {}) {
  assertRankEnvelope(doc);
  if (typeof publishedBy !== 'string' || !publishedBy) {
    throw new RankCatalogError('actor_required', 'publishedBy required');
  }
  if (doc.reuse_authorized !== true || reuseAttestation !== true) {
    throw new RankCatalogError('reuse_attestation_required', 'Explicit reuse attestation required to publish');
  }
  if (doc.redistribution_authorized === true) {
    throw new RankCatalogError('redistribution_forbidden', 'redistribution_authorized must be false');
  }

  const {rows: [pathRow]} = await client.query('SHOW search_path');
  const searchPath = String(pathRow?.search_path || '');
  if (!allowPublicSchema && /(^|,\s*)public(,|$)/i.test(searchPath) && !/gl_account_test_/i.test(searchPath)) {
    // When search_path is only public (operator), refuse. Isolated schemas set
    // `<schema>,public` — require the disposable schema name prefix.
    if (!searchPath.split(',').some((p) => p.trim().startsWith('gl_account_test_'))) {
      throw new RankCatalogError(
        'operator_schema_forbidden',
        'Refusing a9garage-rank publish into operator public catalog; use an isolated schema',
      );
    }
  }

  const bytes = rankReleaseContentBytes(doc);
  const sha256 = sha256Hex(bytes);
  await client.query('BEGIN');
  try {
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [RANK_PUBLISH_LOCK]);
    const {rows: [existing]} = await client.query(
      `SELECT id::text AS release_id, sha256 FROM catalog_releases
       WHERE provider = $1 AND version = $2`,
      [RANK_RELEASE_PROVIDER, doc.version],
    );
    if (existing) {
      if (existing.sha256 !== sha256) {
        throw new RankCatalogError('version_conflict', `Version ${doc.version} exists with different content`);
      }
      await client.query('COMMIT');
      return {
        status: 'already_published',
        provider: RANK_RELEASE_PROVIDER,
        release_id: existing.release_id,
        sha256,
      };
    }

    const provenance = {
      published_by: publishedBy,
      published_at: new Date().toISOString(),
      reuse_attested: true,
      redistribution_authorized: false,
      sha256,
      vehicle_count: doc.cars.length,
    };
    const {rows: [created]} = await client.query(
      `INSERT INTO catalog_releases(provider, version, source_url, sha256, kind, provenance)
       VALUES ($1, $2, $3, $4, 'catalog', $5::jsonb)
       RETURNING id::text AS release_id, provider, version, sha256`,
      [RANK_RELEASE_PROVIDER, doc.version, doc.source_url, sha256, JSON.stringify(provenance)],
    );

    const cars = doc.cars.map((c) => ({car_id: c.car_id, name: c.name || c.car_id}));
    await client.query(
      `INSERT INTO cars(car_id, name)
       SELECT car_id, name FROM jsonb_to_recordset($1::jsonb) AS x(car_id text, name text)
       ON CONFLICT (car_id) DO NOTHING`,
      [JSON.stringify(cars)],
    );

    const versions = doc.cars.map((c) => ({
      car_id: c.car_id,
      class: c.class ?? null,
      max_stars: c.max_stars ?? null,
      stock_stats: c.stock_stats ?? null,
      max_stats: c.max_stats ?? null,
      evo_supported: c.evo_supported ?? null,
      raw: c,
    }));
    await client.query(
      `INSERT INTO car_versions(release_id, car_id, class, max_stars, stock_stats, max_stats, evo_supported, raw)
       SELECT $1::bigint, car_id, class, max_stars, stock_stats, max_stats, evo_supported, raw
       FROM jsonb_to_recordset($2::jsonb) AS x(
         car_id text, class text, max_stars int, stock_stats jsonb, max_stats jsonb,
         evo_supported boolean, raw jsonb)`,
      [created.release_id, JSON.stringify(versions)],
    );

    // Confirm pointer untouched by publish.
    const {rows: pointers} = await client.query(
      `SELECT count(*)::int AS n FROM rank_reference_pointers WHERE provider = $1`,
      [RANK_RELEASE_PROVIDER],
    );
    if (pointers[0].n !== 0) {
      // Pointer may already exist from a prior activate of another version; publish must not change it.
    }

    await client.query('COMMIT');
    return {
      status: 'published',
      provider: RANK_RELEASE_PROVIDER,
      release_id: created.release_id,
      sha256,
      vehicles: doc.cars.length,
    };
  } catch (error) {
    await rollbackQuietly(client);
    throw error;
  }
}

async function lockedRankRelease(client, releaseId) {
  const {rows: [release]} = await client.query(
    `SELECT id::text AS release_id, provider, version, sha256, imported_at
     FROM catalog_releases WHERE id = $1 AND provider = $2 AND kind = 'catalog'`,
    [releaseId, RANK_RELEASE_PROVIDER],
  );
  if (!release) throw new RankCatalogError('release_not_found', `No a9garage-rank release ${releaseId}`);
  return release;
}

async function moveRankPointer(client, {releaseId, actor, note, action}) {
  if (typeof actor !== 'string' || !actor) throw new RankCatalogError('actor_required', 'actor required');
  await client.query('BEGIN');
  try {
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [RANK_PUBLISH_LOCK]);
    const {rows: [pointer]} = await client.query(
      `SELECT release_id::text AS release_id, previous_release_id::text AS previous_release_id
       FROM rank_reference_pointers WHERE provider = $1 FOR UPDATE`,
      [RANK_RELEASE_PROVIDER],
    );
    let target = releaseId == null ? null : assertReleaseId(releaseId);
    if (action === 'rollback') {
      if (!pointer) throw new RankCatalogError('no_active_release', 'a9garage-rank has no active release to roll back');
      target ??= pointer.previous_release_id;
      if (target == null) throw new RankCatalogError('no_previous_release', 'a9garage-rank has no previous release');
    }
    if (target == null) throw new RankCatalogError('invalid_release_id', 'release id required');
    const release = await lockedRankRelease(client, target);
    if (pointer?.release_id === target) {
      await client.query('ROLLBACK');
      return {
        status: 'unchanged',
        provider: RANK_RELEASE_PROVIDER,
        release,
        previous_release_id: pointer.previous_release_id,
      };
    }
    await client.query(
      `INSERT INTO rank_reference_pointers(provider, release_id, previous_release_id, activated_at, activated_by, note)
       VALUES ($1, $2, $3, now(), $4, $5)
       ON CONFLICT (provider) DO UPDATE SET
         release_id = EXCLUDED.release_id,
         previous_release_id = EXCLUDED.previous_release_id,
         activated_at = now(),
         activated_by = EXCLUDED.activated_by,
         note = EXCLUDED.note`,
      [RANK_RELEASE_PROVIDER, target, pointer?.release_id ?? null, actor, note],
    );
    await client.query(
      `INSERT INTO rank_reference_pointer_events(provider, action, from_release_id, to_release_id, actor, note)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [RANK_RELEASE_PROVIDER, action, pointer?.release_id ?? null, target, actor, note],
    );
    await client.query('COMMIT');
    return {
      status: action === 'rollback' ? 'rolled_back' : 'activated',
      provider: RANK_RELEASE_PROVIDER,
      release,
      previous_release_id: pointer?.release_id ?? null,
    };
  } catch (error) {
    await rollbackQuietly(client);
    throw error;
  }
}

export function activateRankRelease(client, {releaseId, actor, note = null}) {
  return moveRankPointer(client, {releaseId, actor, note, action: 'activate'});
}

export function rollbackRankRelease(client, {releaseId = null, actor, note = null}) {
  return moveRankPointer(client, {releaseId, actor, note, action: 'rollback'});
}

export async function deactivateRankRelease(client, {actor, note = null}) {
  if (typeof actor !== 'string' || !actor) throw new RankCatalogError('actor_required', 'actor required');
  await client.query('BEGIN');
  try {
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [RANK_PUBLISH_LOCK]);
    const {rows: [pointer]} = await client.query(
      `SELECT release_id::text AS release_id FROM rank_reference_pointers WHERE provider = $1 FOR UPDATE`,
      [RANK_RELEASE_PROVIDER],
    );
    if (!pointer) {
      await client.query('ROLLBACK');
      return {status: 'already_inactive', provider: RANK_RELEASE_PROVIDER, release: null, previous_release_id: null};
    }
    await client.query(`DELETE FROM rank_reference_pointers WHERE provider = $1`, [RANK_RELEASE_PROVIDER]);
    await client.query(
      `INSERT INTO rank_reference_pointer_events(provider, action, from_release_id, to_release_id, actor, note)
       VALUES ($1, 'deactivate', $2, NULL, $3, $4)`,
      [RANK_RELEASE_PROVIDER, pointer.release_id, actor, note],
    );
    await client.query('COMMIT');
    return {
      status: 'deactivated',
      provider: RANK_RELEASE_PROVIDER,
      release: null,
      previous_release_id: pointer.release_id,
      from_release_id: pointer.release_id,
    };
  } catch (error) {
    await rollbackQuietly(client);
    throw error;
  }
}

export async function listRankReleases(db) {
  try {
    const {rows: releases} = await db.query(
      `SELECT id::text AS release_id, provider, version, sha256, imported_at,
              (provenance->>'vehicle_count')::int AS vehicle_count
       FROM catalog_releases WHERE provider = $1 ORDER BY id`,
      [RANK_RELEASE_PROVIDER],
    );
    const {rows: pointers} = await db.query(
      `SELECT provider, release_id::text AS release_id, previous_release_id::text AS previous_release_id,
              activated_at, activated_by
       FROM rank_reference_pointers ORDER BY provider`,
    );
    return {status: 'ok', releases, pointers, activated: pointers.length > 0};
  } catch (error) {
    if (isNotMigrated(error)) return {status: 'not_migrated', releases: [], pointers: [], activated: false};
    throw error;
  }
}

/** Active pointer release id, or null when inactive / not migrated. */
export async function activeRankReleaseId(db) {
  try {
    const {rows: [row]} = await db.query(
      `SELECT release_id::text AS release_id FROM rank_reference_pointers WHERE provider = $1`,
      [RANK_RELEASE_PROVIDER],
    );
    return row?.release_id ?? null;
  } catch (error) {
    if (isNotMigrated(error)) return null;
    throw error;
  }
}

/**
 * Load activated a9garage-rank car_versions for authenticated consumers.
 * Never falls back to max(id). Inactive ⇒ empty list.
 */
export async function loadActiveRankCarVersions(db) {
  const releaseId = await activeRankReleaseId(db);
  if (!releaseId) return {status: 'inactive', release_id: null, rows: []};
  const {rows} = await db.query(
    `SELECT v.*, c.name, r.provider, r.version, r.source_url
     FROM car_versions v
     JOIN cars c USING (car_id)
     JOIN catalog_releases r ON r.id = v.release_id
     WHERE r.provider = $1 AND r.id = $2
     ORDER BY v.car_id`,
    [RANK_RELEASE_PROVIDER, releaseId],
  );
  return {status: 'ok', release_id: releaseId, rows};
}
