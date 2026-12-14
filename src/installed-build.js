/**
 * Slice C — shared installed-package resolution + metric-scoped stock reader.
 *
 * Owned stars → legal unlock / current-star targets.
 * Installed package / parts → configured performance baseline.
 * Never infer parts from historical rank; never silently migrate upgStar.
 */
import {COMPLETENESS, packageMatchesEndpoint, partsCompleteness} from './configuration-evidence.js';
import {compatiblePackageParts} from './schedule-parts.js';
import {isStockPartsConfirmedZero} from './stock-config.js';

const STAT_KEYS = ['rank', 'top_speed_mph', 'acceleration', 'handling', 'nitro'];
const PART_METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];
const REGULAR_KINDS = ['stage', 'common', 'rare'];

function integerOrNull(value) {
  return Number.isInteger(value) ? value : null;
}

function profileAt(reference, stars) {
  if (!Number.isInteger(stars) || stars < 1) return null;
  return reference?.raw?.star_profiles?.[stars]
    ?? reference?.star_profiles?.[stars]
    ?? null;
}

function maxStarsOf(reference) {
  const value = reference?.max_stars ?? reference?.raw?.max_stars;
  return Number.isInteger(value) ? value : null;
}

function partsAbsentOrUnknown(parts) {
  if (!parts || typeof parts !== 'object' || !Object.keys(parts).length) return true;
  return partsCompleteness(parts) !== COMPLETENESS.COMPLETE
    && PART_METRICS.every((metric) => REGULAR_KINDS.concat('epic').every((kind) => parts?.[metric]?.[kind] == null));
}

function regularsMatchPackage(parts, reference, packageStars) {
  if (!Number.isInteger(packageStars) || packageStars < 1) return false;
  const expected = compatiblePackageParts(reference, packageStars, 'none_installed')?.parts ?? null;
  if (!expected) return false;
  return PART_METRICS.every((metric) => REGULAR_KINDS.every(
    (kind) => parts?.[metric]?.[kind] === expected[metric]?.[kind],
  ));
}

function epicsMatchPackage(parts, reference, packageStars) {
  if (!Number.isInteger(packageStars) || packageStars < 1) return false;
  return packageMatchesEndpoint(parts, reference, 'star_profile', packageStars)
    || packageMatchesEndpoint(parts, reference, 'no_eip', packageStars)
    || packageMatchesEndpoint(parts, reference, 'gold_max', packageStars);
}

/**
 * @param {object} car
 * @param {object|null|undefined} reference
 * @returns {{
 *   owned: number|null,
 *   packageProfile: number|null,
 *   parts: object|null|undefined,
 *   kind: string,
 *   installedProfileForCalc: number|'custom'|null,
 *   targets: {
 *     currentOwnedStarFull: object|null,
 *     ultimateMax: object|null,
 *     installedPackageFull: object|null,
 *   },
 * }}
 */
export function resolveInstalledBuild(car, reference) {
  const owned = integerOrNull(car?.raw?.star);
  const packageProfile = integerOrNull(car?.raw?.upgStar);
  const parts = car?.parts;
  const maxStars = maxStarsOf(reference);
  const targets = {
    currentOwnedStarFull: owned != null ? profileAt(reference, owned) : null,
    ultimateMax: maxStars != null ? profileAt(reference, maxStars) : null,
    installedPackageFull: packageProfile != null && packageProfile > 0
      ? profileAt(reference, packageProfile)
      : null,
  };

  if (partsAbsentOrUnknown(parts)) {
    if (packageProfile === 0) {
      return {
        owned, packageProfile, parts, kind: 'stock_declared',
        installedProfileForCalc: null, targets,
      };
    }
    if (packageProfile != null) {
      return {
        owned, packageProfile, parts, kind: 'historical_package_unknown_parts',
        installedProfileForCalc: null, targets,
      };
    }
    return {
      owned, packageProfile, parts, kind: 'unknown',
      installedProfileForCalc: null, targets,
    };
  }

  if (isStockPartsConfirmedZero(parts) || packageMatchesEndpoint(parts, reference, 'stock', 0)) {
    return {
      owned, packageProfile: packageProfile ?? 0, parts, kind: 'stock',
      installedProfileForCalc: 0, targets,
    };
  }

  // Never classify installed package above owned stars (legal unlock ceiling).
  // Prevents max-star no_eip / schedule-max coincidence from claiming a below-max car
  // and remapping #81 estimates onto the wrong profile (e.g. Devel 5★ / 6★).
  const ownedCeiling = Number.isInteger(owned) ? owned : 0;
  const candidateProfiles = [];
  if (packageProfile != null && packageProfile > 0 && packageProfile <= ownedCeiling) {
    candidateProfiles.push(packageProfile);
  }
  if (ownedCeiling > 0 && !candidateProfiles.includes(ownedCeiling)) candidateProfiles.push(ownedCeiling);
  for (let n = 1; n <= ownedCeiling; n++) {
    if (!candidateProfiles.includes(n)) candidateProfiles.push(n);
  }

  for (const n of candidateProfiles) {
    if (epicsMatchPackage(parts, reference, n) || packageMatchesEndpoint(parts, reference, 'star_profile', n)) {
      return {
        owned, packageProfile, parts, kind: 'package_fill',
        installedProfileForCalc: n, targets: {
          ...targets,
          installedPackageFull: profileAt(reference, n),
        },
      };
    }
  }

  for (const n of candidateProfiles) {
    if (regularsMatchPackage(parts, reference, n)) {
      return {
        owned, packageProfile, parts, kind: 'regulars_complete_custom_eip',
        installedProfileForCalc: 'custom', targets,
      };
    }
  }

  return {
    owned, packageProfile, parts, kind: 'arbitrary_custom',
    installedProfileForCalc: 'custom', targets,
  };
}

function conflictPaths(reference) {
  const rows = reference?.raw?.conflicts;
  return Array.isArray(rows) ? rows.map((row) => row?.path).filter(Boolean) : [];
}

function stockMetricDisputed(paths, key) {
  return paths.some((path) => path === `stock_stats.${key}` || path.startsWith(`stock_stats.${key}.`));
}

/**
 * Metric-scoped compatible stock reader.
 * Keeps calculation_blocked / merged_strict conflict metadata on the reference.
 * Only publishes stock_stats metrics that are numeric and not conflicted.
 *
 * @param {object} reference
 * @param {{ownedStars?: number|null, packageProfile?: number|null, parts?: object}} context
 */
export function readCompatibleStockStats(reference, context = {}) {
  const parts = context.parts;
  if (!isStockPartsConfirmedZero(parts) && !packageMatchesEndpoint(parts, reference, 'stock', 0)) {
    return {ok: false, reason: 'not_stock_parts', stats: null, withheld: {}, provenance: {}};
  }
  const packageProfile = integerOrNull(context.packageProfile);
  if (packageProfile != null && packageProfile !== 0) {
    return {ok: false, reason: 'package_not_stock', stats: null, withheld: {}, provenance: {}};
  }

  const stock = reference?.stock_stats || reference?.raw?.stock_stats || null;
  if (!stock || typeof stock !== 'object') {
    return {ok: false, reason: 'missing_stock_stats', stats: null, withheld: {}, provenance: {}};
  }

  const paths = conflictPaths(reference);
  const stats = {};
  const withheld = {};
  const provenance = {};
  let published = 0;
  for (const key of STAT_KEYS) {
    if (stockMetricDisputed(paths, key)) {
      stats[key] = null;
      withheld[key] = 'stock_stats_conflict';
      continue;
    }
    const value = stock[key];
    if (typeof value !== 'number') {
      stats[key] = null;
      withheld[key] = 'stock_stats_unavailable';
      continue;
    }
    stats[key] = value;
    provenance[key] = 'stock_stats';
    published += 1;
  }

  if (published === 0) {
    return {ok: false, reason: 'no_compatible_stock_metrics', stats, withheld, provenance};
  }
  return {ok: true, reason: null, stats, withheld, provenance};
}
