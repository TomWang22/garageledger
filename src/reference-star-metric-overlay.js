/**
 * Surgical star-profile metric overlay for provider catalog views.
 * Pure: never writes Postgres. Callers produce dry-run diffs or apply via the
 * normal revision-checked workspace save path after explicit authorization.
 */
import {mergeReferences} from './catalog-merge.js';

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function clone(value) {
  return structuredClone(value);
}

function profileMap(row) {
  if (!isObject(row)) return null;
  const raw = row.raw?.star_profiles;
  if (isObject(raw)) return raw;
  return isObject(row.star_profiles) ? row.star_profiles : null;
}

function readStarMetric(row, stars, metric) {
  const profiles = profileMap(row);
  const profile = profiles?.[stars] ?? profiles?.[String(stars)] ?? null;
  const stats = profile?.stats;
  if (!isObject(stats)) return null;
  const value = stats[metric];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function writeStarMetric(row, stars, metric, value) {
  const next = clone(row);
  const patchProfiles = (target) => {
    if (!isObject(target?.star_profiles)) return false;
    const key = String(stars);
    const numericKey = Number.isInteger(stars) ? stars : key;
    const existing = target.star_profiles[numericKey] ?? target.star_profiles[key];
    if (!isObject(existing?.stats)) {
      throw new Error(`star_profiles[${stars}].stats missing; refusing partial create`);
    }
    const stats = {...existing.stats, [metric]: value};
    const written = {...existing, stats};
    target.star_profiles[numericKey] = written;
    if (key !== String(numericKey)) target.star_profiles[key] = written;
    return true;
  };
  // Prefer the existing storage site. Merged catalogViews rows keep profiles under
  // raw only — never invent a partial top-level star_profiles map.
  const patchedRaw = isObject(next.raw) && isObject(next.raw.star_profiles)
    ? patchProfiles(next.raw)
    : false;
  const patchedTop = isObject(next.star_profiles) ? patchProfiles(next) : false;
  if (!patchedRaw && !patchedTop) {
    throw new Error('star_profiles missing on row; refusing overlay');
  }
  return next;
}

function providerReleaseId(row, fallbackProvider) {
  return row?.release_id
    ?? row?.raw?.release_id
    ?? `${fallbackProvider}:workspace`;
}

/**
 * Rebuild a single merged catalog row from ASEC + A9 provider rows.
 * @returns {object|null}
 */
export function remergeProviderPair(asecRow, a9Row, {carId} = {}) {
  if (!isObject(asecRow) || !isObject(a9Row)) return null;
  const id = carId || asecRow.car_id || a9Row.car_id;
  const asecProvider = asecRow.provider || 'asec';
  const a9Provider = a9Row.provider || 'a9garage-details';
  const rows = [
    {
      ...asecRow,
      car_id: id,
      provider: asecProvider,
      release_id: providerReleaseId(asecRow, asecProvider),
      // Prefer top-level fields for merge; fall back to raw blob.
      // Always prefer the full raw profile map for rematch — never a partial top-level.
      star_profiles: asecRow.raw?.star_profiles ?? asecRow.star_profiles,
      no_eip_stats: asecRow.raw?.no_eip_stats ?? asecRow.no_eip_stats,
      max_stats: asecRow.raw?.max_stats ?? asecRow.max_stats,
      stock_stats: asecRow.raw?.stock_stats ?? asecRow.stock_stats,
      max_stars: asecRow.max_stars ?? asecRow.raw?.max_stars,
      raw: asecRow.raw ?? asecRow,
    },
    {
      ...a9Row,
      car_id: id,
      provider: a9Provider,
      release_id: providerReleaseId(a9Row, a9Provider),
      star_profiles: a9Row.raw?.star_profiles ?? a9Row.star_profiles,
      no_eip_stats: a9Row.raw?.no_eip_stats ?? a9Row.no_eip_stats,
      max_stats: a9Row.raw?.max_stats ?? a9Row.max_stats,
      stock_stats: a9Row.raw?.stock_stats ?? a9Row.stock_stats,
      max_stars: a9Row.max_stars ?? a9Row.raw?.max_stars,
      raw: a9Row.raw ?? a9Row,
    },
  ];
  const [merged] = mergeReferences(rows);
  return merged ?? null;
}

/**
 * Apply a single-metric surgical overlay to catalogViews.{a9|a9garage} and
 * recompute merged conflict metadata for that car only.
 *
 * @param {object} state workspace state
 * @param {{
 *   carId: string,
 *   stars: number,
 *   metric: string,
 *   oldValue: number,
 *   newValue: number,
 *   providerView?: 'a9'|'a9garage',
 *   provenance?: object,
 * }} spec
 */
export function applyStarMetricOverlay(state, spec) {
  const carId = spec?.carId;
  const stars = spec?.stars;
  const metric = spec?.metric;
  const oldValue = spec?.oldValue;
  const newValue = spec?.newValue;
  const providerView = spec?.providerView === 'a9garage' ? 'a9' : (spec?.providerView || 'a9');
  if (typeof carId !== 'string' || !carId) throw new Error('carId required');
  if (!Number.isInteger(stars) || stars < 1) throw new Error('stars required');
  if (typeof metric !== 'string' || !metric) throw new Error('metric required');
  if (typeof newValue !== 'number' || !Number.isFinite(newValue)) throw new Error('newValue required');

  const views = state?.catalogViews;
  if (!isObject(views) || !isObject(views[providerView])) {
    throw new Error(`catalogViews.${providerView} missing`);
  }
  const a9Row = views[providerView][carId];
  if (!a9Row) throw new Error(`${carId} missing from catalogViews.${providerView}`);
  const current = readStarMetric(a9Row, stars, metric);
  if (typeof oldValue === 'number' && current !== oldValue) {
    throw new Error(
      `precondition failed: ${providerView} ${carId} ${stars}★ ${metric} is ${current}, expected ${oldValue}`,
    );
  }

  const nextState = clone(state);
  const nextViews = nextState.catalogViews;
  let patchedA9 = writeStarMetric(a9Row, stars, metric, newValue);
  if (isObject(spec?.provenance)) {
    patchedA9 = {
      ...patchedA9,
      raw: {
        ...(patchedA9.raw || {}),
        surgical_overlays: [
          ...((patchedA9.raw?.surgical_overlays) || []),
          {
            car_id: carId,
            stars,
            metric,
            old_value: current,
            new_value: newValue,
            provider: 'a9garage',
            ...spec.provenance,
          },
        ],
      },
    };
  }
  nextViews[providerView] = {...nextViews[providerView], [carId]: patchedA9};
  if (providerView === 'a9' && isObject(nextViews.a9garage)) {
    // Keep alias map aligned if present.
    nextViews.a9garage = {...nextViews.a9garage, [carId]: patchedA9};
  }

  const asecRow = nextViews.asec?.[carId] ?? null;
  const rematched = asecRow
    ? remergeProviderPair(asecRow, patchedA9, {carId})
    : patchedA9;
  if (rematched) {
    nextViews.merged = {...(nextViews.merged || {}), [carId]: rematched};
    // Keep state.catalog (calc default) aligned with rematched merged row so
    // Prefer A9Garage resolution reads the same conflict alternatives.
    if (isObject(nextState.catalog) && nextState.catalog[carId]) {
      nextState.catalog = {...nextState.catalog, [carId]: rematched};
    }
  }

  const afterA9 = readStarMetric(patchedA9, stars, metric);
  const afterAsec = asecRow ? readStarMetric(asecRow, stars, metric) : null;
  const afterMerged = rematched ? readStarMetric(rematched, stars, metric) : null;
  const conflicts = rematched?.raw?.conflicts ?? rematched?.conflicts ?? [];
  const nitroConflict = conflicts.find((entry) => entry?.path === `star_profiles.${stars}.stats.${metric}`);

  return {
    state: nextState,
    diff: {
      carId,
      stars,
      metric,
      providerView,
      a9: {before: current, after: afterA9},
      asec: {before: afterAsec, after: afterAsec},
      merged: {
        before: readStarMetric(views.merged?.[carId], stars, metric),
        after: afterMerged,
        calculation_blocked: !!(rematched?.raw?.calculation_blocked || rematched?.calculation_blocked),
        conflict_path: nitroConflict?.path ?? null,
        conflict_alternatives: nitroConflict?.alternatives ?? null,
      },
      provenance: spec?.provenance ?? null,
    },
    rollback: {
      carId,
      stars,
      metric,
      providerView,
      restoreA9Value: current,
      restoreMerged: views.merged?.[carId] ?? null,
      restoreCatalog: state.catalog?.[carId] ?? null,
      restoreA9Row: a9Row,
    },
  };
}

export const VENOM_F5_A9_STAR5_NITRO_OVERLAY = Object.freeze({
  carId: 'hennessey-venom-f5',
  stars: 5,
  metric: 'nitro',
  oldValue: 41.77,
  newValue: 41.09,
  providerView: 'a9',
});
