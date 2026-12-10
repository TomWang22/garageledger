/**
 * Artwork source ids and the redistribution-cleared silhouette.
 * Remote families can be suppressed per source. Local sources cannot.
 */

export const SILHOUETTE_ASSET_URL = '/silhouettes/generic-car.svg';

export const ARTWORK_SOURCES = Object.freeze([
  'operator_local',
  'authorized_local',
  'asec',
  'a9garage',
  'licensed_external',
  'original_illustration',
  'gl_silhouette',
]);

/** @param {string} value */
export function knownArtworkSource(value) {
  if (typeof value !== 'string' || !ARTWORK_SOURCES.includes(value)) return null;
  switch (value) {
    case 'operator_local':
    case 'authorized_local':
    case 'asec':
    case 'a9garage':
    case 'licensed_external':
    case 'original_illustration':
    case 'gl_silhouette':
      return value;
    default: {
      const unexpected = value;
      throw new Error(`Unexpected artwork source: ${String(unexpected)}`);
    }
  }
}

/**
 * Remote family for a source, or null when that source never hotlinks.
 * A missing source is the legacy a9-lite map shape.
 * @param {string | null | undefined} source
 */
export function remoteFamilyOf(source) {
  if (source == null) return 'a9garage';
  const known = knownArtworkSource(source);
  if (!known) return null;
  switch (known) {
    case 'asec':
    case 'a9garage':
    case 'licensed_external':
    case 'original_illustration':
      return known;
    case 'operator_local':
    case 'authorized_local':
    case 'gl_silhouette':
      return null;
    default: {
      const unexpected = known;
      throw new Error(`Unexpected artwork source: ${String(unexpected)}`);
    }
  }
}

/** True when sources.<family>.authorized is explicitly false. */
export function remoteFamilySuppressed(source, registry) {
  const family = remoteFamilyOf(source);
  if (!family) return false;
  const flag = registry?.sources?.[family];
  return !!flag && typeof flag === 'object' && flag.authorized === false;
}

/** Same-origin silhouette only. Remote URLs are never treated as this asset. */
export function isSilhouetteAsset(url) {
  if (typeof url !== 'string' || !url || url.includes('://')) return false;
  return url === SILHOUETTE_ASSET_URL || url.endsWith('/silhouettes/generic-car.svg');
}
