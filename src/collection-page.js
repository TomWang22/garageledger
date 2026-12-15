/**
 * Collection page helpers. Display mode is a UI preference.
 * Artwork lookup never writes the registry into workspace state.
 */
import {resolveBlueprintProgression} from './blueprint-progression.js';
import {CLASS_ORDER} from './class-colors.js';
import {resolveCollectionStats} from './collection-display.js';
import {
  compareNullableNumber,
  resolveGarageRank,
  resolveGoldMaxReferenceRank,
} from './collection-rank.js';
import {progressionClass, progressionPredicate} from './garage-progression.js';
import {loadImageRegistry} from './image-registry.js';
import {currentLockedCars} from './model.js';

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
  'next_star_shortfall',
  'closest_to_next_star',
]);
const SORT_DIRECTIONS = new Set(['asc', 'desc']);
export const DEFAULT_SORT_PREFERENCE = Object.freeze({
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
      sortKey: value.sortKey === 'acceleration' ? 'accel' : value.sortKey,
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

/** Counts describe the chosen roster before class, search, EVO or star filters. */
export function collectionClassCounts(roster, catalog) {
  const counts = Object.fromEntries(CLASS_ORDER.map(cls => [cls, 0]));
  for (const car of roster) counts[progressionClass(car, catalog)]++;
  return {All: roster.length, ...counts};
}

export function matchesGarageFilters(car, classFilter, search, catalog) {
  return (classFilter === 'All' || progressionClass(car, catalog) === classFilter)
    && car.raw.car.toLowerCase().includes(search.toLowerCase());
}

function metricValue(item, sortKey) {
  if (sortKey === 'owned_stars') {
    return finite(item.car?.raw?.star) ? item.car.raw.star : null;
  }
  const statKey = STAT_KEYS[sortKey];
  const value = item.resolution?.stats?.[statKey];
  return finite(value) ? value : null;
}

function progressionFor(car, catalog) {
  return resolveBlueprintProgression(car, catalog?.[car.raw.carId]?.raw?.blueprint_schedule);
}

/** An Analytics scope starts with the same unlocked and current locked roster as its count. */
export function filterCollectionCompletion(cars, catalog, {completionFilter, state} = {}) {
  if (!completionFilter) return cars;
  const {kind, classFilter} = completionFilter;
  const matches = progressionPredicate(kind);
  // Restored locked records may still be marked active. Current locked
  // records, not the active slice, define the locked Analytics population.
  const roster = state
    ? [...cars.filter(car => car.raw.locked !== true), ...currentLockedCars(state)]
    : cars;
  const byId = new Map(roster.map(car => [car.raw.carId, car]));
  return [...byId.values()].filter(car =>
    (!classFilter || classFilter === 'All' || progressionClass(car, catalog) === classFilter)
    && matches(car, catalog),
  );
}

/** `cars` is the active class/search slice. Only the locked/key view extends that roster. */
export function filterCollectionProgression(cars, catalog, {filter = 'all', state, classFilter = 'All', search = ''} = {}) {
  if (filter === 'all') return cars;
  const matches = cars.filter(car => {
    const p = progressionFor(car, catalog);
    switch (filter) {
      case 'maximum': return p.atMax;
      case 'below_maximum': return p.locked === false && p.ownedStars !== null && p.maxStars !== null && p.ownedStars < p.maxStars;
      case 'bp_ready': return p.readyToStarUp;
      case 'unknown_inventory': return p.balance === null;
      case 'locked_or_key': return p.locked === true || p.unlock.kind === 'key';
      default: throw new Error('Unknown progression filter: ' + filter);
    }
  });
  if (filter !== 'locked_or_key' || !state) return matches;
  const ids = new Set(matches.map(car => car.raw.carId));
  for (const car of currentLockedCars(state)) {
    if (matchesGarageFilters(car, classFilter, search, catalog)) ids.add(car.raw.carId);
  }
  return state.cars.filter(car => ids.has(car.raw.carId));
}

/**
 * Returns the sorted cars plus the resolution for each card.
 * Does not mutate the input list.
 */
export function sortCollectionCars(
  cars,
  mode,
  catalog,
  sortKey,
  direction = 'asc',
  groupByClass = false,
  {estimateEnabled = false, workspaceEndpointPref = null} = {},
) {
  if (!SORT_DIRECTIONS.has(direction)) throw new Error('Unknown sort direction: ' + direction);
  const progressionKey = sortKey === 'next_star_shortfall' ? 'nextShortfall'
    : sortKey === 'closest_to_next_star' ? 'nextProgress' : null;
  const decorated = (cars || []).map((car, index) => {
    const resolution = resolveCollectionStats(car, {mode, catalog, estimateEnabled, workspaceEndpointPref});
    const garageRank = resolveGarageRank(car, {
      catalog,
      displayMode: mode,
      estimateEnabled,
      workspaceEndpointPref,
      resolution,
    });
    return {
      car,
      index,
      displayClass: progressionClass(car, catalog),
      progressionValue: progressionKey ? progressionFor(car, catalog)[progressionKey] : null,
      resolution,
      garageRank,
      goldMaxRank: sortKey === 'gold_max_rank'
        ? resolveGoldMaxReferenceRank(car, {catalog, workspaceEndpointPref})
        : null,
    };
  });
  const grouped = sortKey !== 'garage'
    && groupByClass
    && new Set(decorated.map(item => item.displayClass)).size > 1;
  decorated.sort((a, b) => {
    if (grouped) {
      // Class groups apply within known results and again within the unknown tail.
      if (progressionKey && (a.progressionValue === null) !== (b.progressionValue === null)) {
        return a.progressionValue === null ? 1 : -1;
      }
      const classDelta = classRank(a.displayClass) - classRank(b.displayClass);
      if (classDelta) return classDelta;
    }
    let delta = 0;
    switch (sortKey) {
      case 'garage':
        return a.index - b.index;
      case 'class':
        delta = classRank(a.displayClass) - classRank(b.displayClass);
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
      case 'next_star_shortfall':
      case 'closest_to_next_star':
        delta = compareNullableNumber(a.progressionValue, b.progressionValue, direction);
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
