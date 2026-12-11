/**
 * Collection page helpers. Display mode is a UI preference.
 * Artwork lookup never writes the registry into workspace state.
 */
import {CLASS_ORDER} from './class-colors.js';
import {resolveCollectionStats} from './collection-display.js';
import {
  compareNullableNumber,
  resolveGarageRank,
  resolveGoldMaxReferenceRank,
} from './collection-rank.js';
import {loadImageRegistry} from './image-registry.js';

const EPIC_ATTRIBUTES = ['top_speed', 'acceleration', 'handling', 'nitro'];
export const COLLECTION_SORT_PREF_KEY = 'garageledger.ui.collectionSort.v1';
export const COLLECTION_SORT_KEYS = Object.freeze([
  'garage',
  'garage_rank',
  'gold_max_rank',
  'name',
  'top_speed',
  'accel',
  'acceleration',
  'handling',
  'nitro',
  'owned_stars',
]);
const SORT_DIRECTIONS = new Set(['asc', 'desc']);
const DEFAULT_SORT_PREFERENCE = Object.freeze({
  sortKey: 'garage_rank',
  direction: 'desc',
  groupByClass: true,
});
const STAT_KEYS = Object.freeze({
  top_speed: 'top_speed_mph',
  accel: 'acceleration',
  acceleration: 'acceleration',
  handling: 'handling',
  nitro: 'nitro',
});

function classRank(cls) {
  const key = CLASS_ORDER.includes(cls) ? cls : 'Unknown';
  return CLASS_ORDER.indexOf(key);
}

function finite(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function compareNullableString(a, b, direction) {
  const aKnown = typeof a === 'string' && a.length > 0;
  const bKnown = typeof b === 'string' && b.length > 0;
  if (!aKnown || !bKnown) {
    if (aKnown) return -1;
    if (bKnown) return 1;
    return 0;
  }
  const delta = a.localeCompare(b);
  return direction === 'desc' ? -delta : delta;
}

function compareName(a, b, direction = 'asc') {
  return compareNullableString(a.car?.raw?.car, b.car?.raw?.car, direction);
}

function compareCarId(a, b) {
  return String(a.car?.raw?.carId || '').localeCompare(String(b.car?.raw?.carId || ''));
}

function normalizedPreference(value) {
  if (
    value
    && COLLECTION_SORT_KEYS.includes(value.sortKey)
    && SORT_DIRECTIONS.has(value.direction)
    && typeof value.groupByClass === 'boolean'
  ) {
    return {
      sortKey: value.sortKey,
      direction: value.direction,
      groupByClass: value.groupByClass,
    };
  }
  return {...DEFAULT_SORT_PREFERENCE};
}

export function readCollectionSortPreference(storage) {
  try {
    return normalizedPreference(JSON.parse(storage?.getItem(COLLECTION_SORT_PREF_KEY)));
  } catch {
    return {...DEFAULT_SORT_PREFERENCE};
  }
}

export function writeCollectionSortPreference(preference, storage) {
  const next = normalizedPreference(preference);
  try {
    storage?.setItem(COLLECTION_SORT_PREF_KEY, JSON.stringify(next));
  } catch {
    /* UI preferences fail open when browser storage is unavailable. */
  }
  return next;
}

function metricValue(item, sortKey) {
  if (sortKey === 'owned_stars') {
    return finite(item.car?.raw?.star) ? item.car.raw.star : null;
  }
  const statKey = STAT_KEYS[sortKey];
  const value = item.resolution?.stats?.[statKey];
  return finite(value) ? value : null;
}

/**
 * Returns the sorted cars plus the resolution for each card.
 * Does not mutate the input list.
 */
export function sortCollectionCars(cars, mode, catalog, sortKey, direction = 'asc', groupByClass = false) {
  if (!SORT_DIRECTIONS.has(direction)) throw new Error('Unknown sort direction: ' + direction);
  const decorated = (cars || []).map((car, index) => ({
    car,
    index,
    resolution: resolveCollectionStats(car, {mode, catalog}),
    garageRank: sortKey === 'garage_rank' || sortKey === 'rank'
      ? resolveGarageRank(car, {catalog, displayMode: mode})
      : null,
    goldMaxRank: sortKey === 'gold_max_rank'
      ? resolveGoldMaxReferenceRank(car, {catalog})
      : null,
  }));
  const grouped = sortKey !== 'garage'
    && groupByClass
    && new Set(decorated.map((item) => classRank(item.car?.class))).size > 1;
  decorated.sort((a, b) => {
    if (grouped) {
      const classDelta = classRank(a.car?.class) - classRank(b.car?.class);
      if (classDelta) return classDelta;
    }
    let delta = 0;
    switch (sortKey) {
      case 'garage':
        return a.index - b.index;
      case 'class':
        delta = classRank(a.car?.class) - classRank(b.car?.class);
        break;
      case 'garage_rank':
      case 'rank':
        delta = compareNullableNumber(a.garageRank?.rank, b.garageRank?.rank, direction);
        break;
      case 'name':
        delta = compareName(a, b, direction);
        break;
      case 'gold_max_rank':
        delta = compareNullableNumber(a.goldMaxRank?.rank, b.goldMaxRank?.rank, direction);
        break;
      case 'top_speed':
      case 'accel':
      case 'acceleration':
      case 'handling':
      case 'nitro':
      case 'owned_stars':
        delta = compareNullableNumber(metricValue(a, sortKey), metricValue(b, sortKey), direction);
        break;
      default: {
        const unknown = sortKey;
        throw new Error('Unknown collection sort: ' + unknown);
      }
    }
    if (delta) return delta;
    const nameDelta = compareName(a, b);
    if (nameDelta) return nameDelta;
    return compareCarId(a, b);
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
