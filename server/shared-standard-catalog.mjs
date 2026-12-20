/**
 * Load the shared Standard catalog for GET /catalog.
 * Prefer latest verified performance releases. Fall back to car_versions
 * when those tables are absent or empty. EVO rows stay on /catalog/evo-reference.
 */
import {mergeReferences} from '../src/catalog-merge.js';
import {sharedStandardCatalogFromLoadedReleases} from '../src/shared-standard-catalog.js';
import {EVO_RELEASE_PROVIDER_IDS} from '../src/evo-catalog-release.js';
import {loadPerformanceCatalogRelease} from './performance-catalog-store.mjs';

const NOT_MIGRATED_CODES = new Set(['42P01', '42703']);

async function loadLegacyCarVersionsCatalog(db) {
  const {rows} = await db.query(
    `SELECT DISTINCT ON (v.car_id,r.provider) v.*,c.name,r.provider,r.version,r.source_url
     FROM car_versions v JOIN cars c USING(car_id)
     JOIN catalog_releases r ON r.id=v.release_id
     WHERE r.provider <> ALL($1::text[])
     ORDER BY v.car_id,r.provider,r.id DESC`,
    [EVO_RELEASE_PROVIDER_IDS],
  );
  return mergeReferences(rows);
}

export async function loadSharedStandardCatalog(db) {
  let latest;
  try {
    latest = await db.query(
      `SELECT DISTINCT ON (provider) id::text AS release_id, provider, version
         FROM catalog_releases
        WHERE kind = 'performance'
          AND provider IN ('asec', 'a9garage')
        ORDER BY provider, id DESC`,
    );
  } catch (error) {
    if (NOT_MIGRATED_CODES.has(error?.code)) return loadLegacyCarVersionsCatalog(db);
    throw error;
  }
  if (!latest.rows.length) return loadLegacyCarVersionsCatalog(db);

  const loaded = [];
  for (const row of latest.rows) {
    const release = await loadPerformanceCatalogRelease(db, {
      release_id: row.release_id,
      provider: row.provider,
    });
    if (release.status !== 'verified') {
      const error = new Error(`performance release ${row.provider}/${row.release_id} is ${release.status}`);
      error.status = 409;
      error.code = release.status === 'missing' || release.status === 'missing_payload'
        ? 'missing_release'
        : release.status === 'incompatible'
          ? 'incompatible_release'
          : 'corrupt_release';
      throw error;
    }
    loaded.push(release);
  }
  return sharedStandardCatalogFromLoadedReleases(loaded) ?? loadLegacyCarVersionsCatalog(db);
}
