/**
 * Collection page helpers. Display mode is a UI preference.
 * Artwork lookup never writes the registry into workspace state.
 */
import {CLASS_ORDER} from './class-colors.js';
import {resolveCollectionStats} from './collection-display.js';
import {loadImageRegistry} from './image-registry.js';

const EPIC_ATTRIBUTES = ['top_speed', 'acceleration', 'handling', 'nitro'];

function classRank(cls) {
  const key = CLASS_ORDER.includes(cls) ? cls : 'Unknown';
  return CLASS_ORDER.indexOf(key);
}

function byName(a, b) {
  return String(a.car?.raw?.car || '').localeCompare(String(b.car?.raw?.car || ''));
}

function rankValue(resolution) {
  const rank = resolution?.stats?.rank;
  return typeof rank === 'number' ? rank : Number.POSITIVE_INFINITY;
}

/**
 * Returns the sorted cars plus the resolution for each card.
 * Does not mutate the input list.
 */
export function sortCollectionCars(cars, mode, catalog, sortKey) {
  const decorated = (cars || []).map((car, index) => ({
    car,
    index,
    resolution: resolveCollectionStats(car, {mode, catalog}),
  }));
  decorated.sort((a, b) => {
    let delta = 0;
    switch (sortKey) {
      case 'garage':
        break;
      case 'class':
        delta = classRank(a.car?.class) - classRank(b.car?.class);
        if (!delta) delta = byName(a, b);
        break;
      case 'rank':
        delta = rankValue(a.resolution) - rankValue(b.resolution);
        if (!delta) delta = byName(a, b);
        break;
      case 'name':
        delta = byName(a, b);
        break;
      default: {
        const unknown = sortKey;
        throw new Error('Unknown collection sort: ' + unknown);
      }
    }
    if (delta) return delta;
    return a.index - b.index;
  });
  return decorated;
}

function epicStamp(parts) {
  if (!parts || typeof parts !== 'object') return '';
  return EPIC_ATTRIBUTES.map((key) => String(parts[key]?.epic ?? '')).join(',');
}

/** Changes when the preview would describe a different refresh. */
export function refreshPlanStamp(cars, catalog, catalogPolicy) {
  let stamp = String(catalogPolicy || '');
  for (const car of cars || []) {
    const id = car?.raw?.carId ?? '';
    const release = catalog?.[id]?.release_id ?? '';
    const candidate = car?.quickCandidate;
    stamp += `\n${id}\t${car?.revision ?? ''}\t${candidate?.revision ?? ''}\t${candidate?.release ?? ''}\t${release}\t${car?.raw?.upgStar ?? ''}\t${epicStamp(car?.parts)}`;
  }
  return stamp;
}

function perAssetEntries(table) {
  const kept = {};
  for (const [id, entry] of Object.entries(table)) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry) || entry.authorized !== true) continue;
    const local = typeof entry.localOverride === 'string' && entry.localOverride;
    const remote = typeof entry.remoteUrl === 'string' && entry.remoteUrl;
    if (!local && !remote) continue;
    kept[id] = {...entry};
  }
  return kept;
}

/**
 * Node can read private/image-registry. The browser bundle has no filesystem
 * and must not import the map, so a failed read stays empty and cards use the
 * silhouette. Provider-gated remote rows are dropped unless that gate is open.
 * Per-asset authorized locals still pass through. Callers must not store the
 * result on workspace state.
 */
export function collectionImageRegistry(load = loadImageRegistry) {
  try {
    const loaded = load();
    const table = loaded?.byCarId;
    if (!table || typeof table !== 'object' || Array.isArray(table)) {
      return {authorized: false, byCarId: {}};
    }
    if (loaded?.authorized === true) return {authorized: true, byCarId: table};
    return {authorized: false, byCarId: perAssetEntries(table)};
  } catch {
    /* private/ is unreadable here */
  }
  return {authorized: false, byCarId: {}};
}
