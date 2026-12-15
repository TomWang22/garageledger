/**
 * Published stock, installed star-package, and gold-max endpoints.
 * Numeric non-conflicted fields publish without rk/pr.
 * calculation_blocked stays on the reference. Invented additive paths do not
 * read through it. Conflicted metrics stay withheld unless this car has an
 * explicit provider selection. Disagreeing endpoints are never combined.
 */
import {replaceOwnershipRaw} from './blueprint-inventory.js';
import {compatiblePackageParts} from './schedule-parts.js';
import {isStockPartsConfirmedZero, STOCK_PART_KINDS, STOCK_PART_METRICS} from './stock-config.js';
import {resolveEffectiveEndpointProvider} from './standard-endpoint-preference.js';

export const PUBLISHED_METRIC_KEYS = Object.freeze([
  'rank',
  'top_speed_mph',
  'acceleration',
  'handling',
  'nitro',
]);

const METRIC_LABELS = Object.freeze({
  rank: 'Rank',
  top_speed_mph: 'Top speed',
  acceleration: 'Acceleration',
  handling: 'Handling',
  nitro: 'Nitro',
});

export const PUBLISHED_STOCK_RANK_DISCLOSURE =
  'Published stock endpoint. Not independently verified in-game. Rank tables were not required.';
export const PUBLISHED_PACKAGE_RANK_DISCLOSURE =
  'Published complete installed star-package endpoint. Not independently verified in-game. Rank tables were not required.';
export const PUBLISHED_GOLD_MAX_RANK_DISCLOSURE =
  'Published gold-max endpoint. Not independently verified in-game. Rank tables were not required.';

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function conflictEntries(reference) {
  const rows = reference?.raw?.conflicts ?? reference?.conflicts;
  return Array.isArray(rows) ? rows : [];
}

function maxStarsOf(reference) {
  const value = reference?.max_stars ?? reference?.raw?.max_stars;
  return Number.isInteger(value) && value >= 1 ? value : null;
}

function providerFamily(source) {
  const head = String(source ?? '').split(':')[0];
  if (head === 'asec') return 'asec';
  if (head === 'a9' || head.startsWith('a9garage')) return 'a9garage';
  return head || null;
}

export function providerChoiceLabel(provider) {
  switch (provider) {
    case 'asec': return 'ASEC';
    case 'a9garage': return 'A9Garage';
    default: return provider || 'Provider';
  }
}

function numericMetric(value, key) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null;
  if (key === 'rank' && !Number.isInteger(value)) return null;
  return value;
}

function alternativesOf(entry) {
  const alternatives = entry?.alternatives;
  if (Array.isArray(alternatives)) {
    return alternatives.map((alternative) => ({
      provider: providerFamily(alternative?.source),
      value: alternative?.value,
    })).filter((alternative) => alternative.provider);
  }
  if (isObject(alternatives)) {
    return Object.entries(alternatives).map(([provider, value]) => ({
      provider: providerFamily(provider),
      value,
    })).filter((alternative) => alternative.provider);
  }
  return [];
}

function pathAffects(path, endpoint, stars, key) {
  if (typeof path !== 'string') return false;
  if (endpoint === 'stock') {
    return path === 'stock_stats' || path === `stock_stats.${key}` || path.startsWith(`stock_stats.${key}.`);
  }
  if (endpoint === 'max_stats') {
    return path === 'max_stats' || path === `max_stats.${key}` || path.startsWith(`max_stats.${key}.`);
  }
  if (endpoint === 'star_profile') {
    const star = String(stars);
    return path === 'star_profiles'
      || path === `star_profiles.${star}`
      || path === `star_profiles.${star}.stats`
      || path === `star_profiles.${star}.stats.${key}`
      || path.startsWith(`star_profiles.${star}.stats.${key}.`);
  }
  return false;
}

function endpointNode(reference, endpoint, stars) {
  if (endpoint === 'stock') return reference?.stock_stats || reference?.raw?.stock_stats || null;
  if (endpoint === 'max_stats') return reference?.max_stats || reference?.raw?.max_stats || null;
  if (endpoint === 'star_profile') {
    const map = reference?.raw?.star_profiles || reference?.star_profiles;
    if (!isObject(map) || !Number.isInteger(stars)) return null;
    const profile = map[stars] ?? map[String(stars)] ?? null;
    return isObject(profile?.stats) ? profile.stats : null;
  }
  return null;
}

function valueFromAlternative(value, key) {
  if (isObject(value)) return numericMetric(value[key], key);
  return numericMetric(value, key);
}

function selectedConflictValue(entries, endpoint, stars, key, selectedProvider) {
  if (selectedProvider !== 'asec' && selectedProvider !== 'a9garage') return null;
  const values = [];
  for (const entry of entries) {
    if (!pathAffects(entry?.path, endpoint, stars, key)) continue;
    for (const alternative of alternativesOf(entry)) {
      if (alternative.provider !== selectedProvider) continue;
      const numeric = valueFromAlternative(alternative.value, key);
      if (numeric != null) values.push(numeric);
    }
  }
  if (!values.length) return null;
  return values.every((value) => value === values[0]) ? values[0] : null;
}

function choiceMap(entries, endpoint, stars, metrics) {
  /** @type {Map<string, Record<string, number|symbol>>} */
  const byProvider = new Map();
  const CONFLICTED = Symbol('provider_internal_conflict');
  for (const key of metrics) {
    for (const entry of entries) {
      if (!pathAffects(entry?.path, endpoint, stars, key)) continue;
      for (const alternative of alternativesOf(entry)) {
        const numeric = valueFromAlternative(alternative.value, key);
        if (numeric == null) continue;
        const bucket = byProvider.get(alternative.provider) ?? {};
        if (bucket[key] === CONFLICTED) {
          // already marked; keep scanning other metrics
        } else if (bucket[key] == null) {
          bucket[key] = numeric;
        } else if (bucket[key] !== numeric) {
          bucket[key] = CONFLICTED;
        }
        byProvider.set(alternative.provider, bucket);
      }
    }
  }
  return [...byProvider.entries()]
    .map(([provider, values]) => ({
      provider,
      label: providerChoiceLabel(provider),
      values: Object.fromEntries(
        Object.entries(values).filter(([, value]) => typeof value === 'number'),
      ),
    }))
    .filter((choice) => Object.keys(choice.values).length > 0)
    .sort((a, b) => a.provider.localeCompare(b.provider));
}

function emptyRead(reason) {
  return {
    ok: false,
    reason,
    stats: Object.fromEntries(PUBLISHED_METRIC_KEYS.map((key) => [key, null])),
    withheld: {},
    provenance: {},
    providerSelection: null,
    endpointDisagreement: null,
  };
}

/**
 * @param {object} reference
 * @param {{endpoint: 'stock'|'star_profile'|'max_stats', stars?: number|null, selectedProvider?: string|null}} spec
 */
export function readPublishedEndpointMetrics(reference, {
  endpoint,
  stars = null,
  selectedProvider = null,
} = {}) {
  if (endpoint !== 'stock' && endpoint !== 'star_profile' && endpoint !== 'max_stats') {
    return emptyRead('unknown_endpoint');
  }
  if (endpoint === 'star_profile' && !Number.isInteger(stars)) return emptyRead('missing_star');
  const node = endpointNode(reference, endpoint, stars);
  if (!isObject(node)) return emptyRead('missing_endpoint');

  const entries = conflictEntries(reference);
  const stats = {};
  const withheld = {};
  const provenance = {};
  const conflicted = [];
  let published = 0;
  for (const key of PUBLISHED_METRIC_KEYS) {
    const affected = entries.some((entry) => pathAffects(entry?.path, endpoint, stars, key));
    if (affected) {
      conflicted.push(key);
      const selected = selectedConflictValue(entries, endpoint, stars, key, selectedProvider);
      if (selected != null) {
        stats[key] = selected;
        provenance[key] = 'selected_provider';
        published += 1;
      } else {
        stats[key] = null;
        withheld[key] = 'conflict';
      }
      continue;
    }
    const value = numericMetric(node[key], key);
    if (value == null) {
      stats[key] = null;
      withheld[key] = 'unavailable';
      continue;
    }
    stats[key] = value;
    provenance[key] = endpoint === 'star_profile'
      ? `star_profile_${stars}`
      : (endpoint === 'stock' ? 'stock_stats' : endpoint);
    published += 1;
  }

  const choices = choiceMap(entries, endpoint, stars, conflicted);
  const unresolved = conflicted.filter((key) => withheld[key] === 'conflict');
  const providerSelection = conflicted.length && choices.length
    ? {
      required: unresolved.length > 0,
      endpoint,
      stars: Number.isInteger(stars) ? stars : null,
      metrics: unresolved.length ? unresolved : conflicted,
      selectedProvider: unresolved.length ? null : (selectedProvider ?? null),
      choices,
    }
    : null;

  return {
    ok: published > 0,
    reason: published > 0 ? null : 'no_published_metrics',
    stats,
    withheld,
    provenance,
    providerSelection,
    endpointDisagreement: null,
  };
}

function mergeSelections(reads) {
  const choices = new Map();
  const metrics = new Set();
  let required = false;
  let selectedProvider = null;
  let endpoint = null;
  let stars = null;
  for (const read of reads) {
    const selection = read?.providerSelection;
    if (!selection) continue;
    endpoint = endpoint ?? selection.endpoint;
    stars = stars ?? selection.stars;
    if (selection.required) required = true;
    if (selection.selectedProvider) selectedProvider = selection.selectedProvider;
    for (const metric of selection.metrics || []) metrics.add(metric);
    for (const choice of selection.choices || []) {
      const existing = choices.get(choice.provider) ?? {
        provider: choice.provider,
        label: choice.label,
        values: {},
      };
      existing.values = {...existing.values, ...choice.values};
      choices.set(choice.provider, existing);
    }
  }
  if (!choices.size) return null;
  return {
    required,
    endpoint,
    stars,
    metrics: [...metrics],
    selectedProvider: required ? null : selectedProvider,
    choices: [...choices.values()].sort((a, b) => a.provider.localeCompare(b.provider)),
  };
}

/**
 * Gold-max reference column. max_stats and the max star profile must agree
 * per metric. A missing side does not veto a single published number.
 */
export function readGoldMaxReferenceMetrics(reference, {selectedProvider = null} = {}) {
  const maxStars = maxStarsOf(reference);
  const maxRead = readPublishedEndpointMetrics(reference, {endpoint: 'max_stats', selectedProvider});
  const profileRead = maxStars == null
    ? emptyRead('missing_star')
    : readPublishedEndpointMetrics(reference, {
      endpoint: 'star_profile',
      stars: maxStars,
      selectedProvider,
    });
  const stats = {};
  const withheld = {};
  const provenance = {};
  const disagreement = {};
  let published = 0;
  for (const key of PUBLISHED_METRIC_KEYS) {
    const maxConflict = maxRead.withheld[key] === 'conflict';
    const profileConflict = profileRead.withheld[key] === 'conflict';
    const maxValue = maxRead.stats[key];
    const profileValue = profileRead.stats[key];
    if (maxConflict || profileConflict) {
      stats[key] = null;
      withheld[key] = 'conflict';
      continue;
    }
    if (maxValue != null && profileValue != null && maxValue !== profileValue) {
      stats[key] = null;
      withheld[key] = 'endpoint_disagreement';
      disagreement[key] = {max_stats: maxValue, star_profile: profileValue};
      continue;
    }
    const value = maxValue ?? profileValue;
    if (value == null) {
      stats[key] = null;
      withheld[key] = 'unavailable';
      continue;
    }
    stats[key] = value;
    provenance[key] = maxValue != null ? (maxRead.provenance[key] || 'max_stats') : profileRead.provenance[key];
    published += 1;
  }
  const endpointDisagreement = Object.keys(disagreement).length ? disagreement : null;
  return {
    ok: published > 0,
    reason: published > 0 ? null : 'no_published_metrics',
    stats,
    withheld,
    provenance,
    providerSelection: mergeSelections([maxRead, profileRead]),
    endpointDisagreement,
    maxStars,
  };
}

function installedMatches(installed, expected) {
  if (!expected || !isObject(installed)) return false;
  return STOCK_PART_METRICS.every((metric) => STOCK_PART_KINDS.every((kind) => (
    Number.isInteger(expected[metric]?.[kind]) && installed[metric]?.[kind] === expected[metric][kind]
  )));
}

function rankResult({
  applicable,
  rank = null,
  model = null,
  withheldReason = null,
  providerSelection = null,
  endpointDisagreement = null,
  disclosure = null,
}) {
  return {
    applicable,
    rank: Number.isInteger(rank) && rank > 0 ? rank : null,
    model,
    withheldReason,
    providerSelection,
    endpointDisagreement,
    disclosure,
  };
}

/**
 * Absolute rank for an exact published configuration.
 * Not applicable for partial, custom, or historical upgStar-only builds.
 */
export function configuredPublishedRank(reference, {
  ownedStars = null,
  packageStars = null,
  installed = null,
  selectedProvider = null,
} = {}) {
  if (isStockPartsConfirmedZero(installed) && (packageStars == null || packageStars === 0)) {
    const read = readPublishedEndpointMetrics(reference, {endpoint: 'stock', selectedProvider});
    if (read.withheld.rank === 'conflict') {
      return rankResult({
        applicable: true,
        withheldReason: 'published_metric_conflict',
        providerSelection: read.providerSelection,
      });
    }
    return rankResult({
      applicable: true,
      rank: read.stats.rank,
      model: read.provenance.rank === 'selected_provider'
        ? 'selected_provider_endpoint'
        : 'published_stock_endpoint',
      providerSelection: read.providerSelection,
      disclosure: PUBLISHED_STOCK_RANK_DISCLOSURE,
    });
  }

  if (!Number.isInteger(packageStars) || packageStars < 1) return rankResult({applicable: false});
  if (!Number.isInteger(ownedStars) || packageStars > ownedStars) return rankResult({applicable: false});
  const expected = compatiblePackageParts(reference, packageStars, 'all_installed')?.parts ?? null;
  if (!installedMatches(installed, expected)) return rankResult({applicable: false});

  const maxStars = maxStarsOf(reference);
  if (packageStars === maxStars) {
    const gold = readGoldMaxReferenceMetrics(reference, {selectedProvider});
    if (gold.withheld.rank === 'conflict') {
      return rankResult({
        applicable: true,
        withheldReason: 'published_metric_conflict',
        providerSelection: gold.providerSelection,
      });
    }
    if (gold.withheld.rank === 'endpoint_disagreement') {
      return rankResult({
        applicable: true,
        withheldReason: 'endpoint_disagreement',
        endpointDisagreement: gold.endpointDisagreement,
        providerSelection: gold.providerSelection,
      });
    }
    return rankResult({
      applicable: true,
      rank: gold.stats.rank,
      model: gold.provenance.rank === 'selected_provider'
        ? 'selected_provider_endpoint'
        : (gold.provenance.rank === 'max_stats' || gold.provenance.rank == null
          ? 'gold_max_max_stats'
          : 'installed_package_endpoint'),
      providerSelection: gold.providerSelection,
      disclosure: PUBLISHED_GOLD_MAX_RANK_DISCLOSURE,
    });
  }

  const read = readPublishedEndpointMetrics(reference, {
    endpoint: 'star_profile',
    stars: packageStars,
    selectedProvider,
  });
  if (read.withheld.rank === 'conflict') {
    return rankResult({
      applicable: true,
      withheldReason: 'published_metric_conflict',
      providerSelection: read.providerSelection,
    });
  }
  return rankResult({
    applicable: true,
    rank: read.stats.rank,
    model: read.provenance.rank === 'selected_provider'
      ? 'selected_provider_endpoint'
      : 'installed_package_endpoint',
    providerSelection: read.providerSelection,
    disclosure: PUBLISHED_PACKAGE_RANK_DISCLOSURE,
  });
}

/**
 * Explicit per-vehicle choice for conflicted published metrics.
 * Pass `'withhold'` to persist an explicit withhold (distinct from unset, so
 * workspace Prefer A9/ASEC cannot override it). Pass null to clear the field.
 */
export function writeCompatibleEndpointProvider(state, carId, provider) {
  const normalized = provider === 'asec' || provider === 'a9garage' || provider === 'withhold'
    ? provider
    : null;
  const next = structuredClone(state);
  const target = (next.cars || []).find((car) => car?.active && car.raw?.carId === carId);
  if (!target) throw new Error('Car unavailable');
  const raw = {...target.raw};
  if (normalized) raw.compatible_endpoint_provider = normalized;
  else delete raw.compatible_endpoint_provider;
  replaceOwnershipRaw(target, raw);
  return next;
}

export function providerSelectionDisclosure(selection) {
  if (!selection?.choices?.length || !selection.metrics?.length) return null;
  const metrics = selection.metrics.map((key) => METRIC_LABELS[key] || key).join(', ');
  if (selection.selectedProvider && selection.required !== true) {
    const choice = selection.choices.find((item) => item.provider === selection.selectedProvider);
    return `Conflicted metrics (${metrics}) use ${choice?.label || providerChoiceLabel(selection.selectedProvider)}. Agreeing published metrics are unchanged.`;
  }
  if (selection.required !== true) return null;
  const names = selection.choices.map((choice) => choice.label).join(' and ');
  return `${names} disagree on ${metrics}. Those metrics stay withheld until this car chooses one provider. Agreeing published metrics stay on the published endpoint.`;
}

export function endpointDisagreementDisclosure(disagreement) {
  if (!disagreement || !Object.keys(disagreement).length) return null;
  const metrics = Object.keys(disagreement).map((key) => METRIC_LABELS[key] || key).join(', ');
  return `Published endpoints disagree on ${metrics}. Those metrics stay withheld instead of combining the endpoints.`;
}

function installedMap(parts) {
  if (!isObject(parts)) return null;
  const out = {};
  for (const metric of STOCK_PART_METRICS) {
    const row = parts[metric];
    if (!isObject(row)) return null;
    out[metric] = {
      stage: row.stage,
      common: row.common,
      rare: row.rare,
      epic: row.epic,
    };
  }
  return out;
}

/** Read-only counts for Investment / coverage. Does not mutate cars or catalog. */
export function summarizePublishedEndpoints(cars, catalog = {}, {workspaceEndpointPref = null} = {}) {
  let recoveredRank = 0;
  let withheldRank = 0;
  let selectionRequired = 0;
  let metricsRecovered = 0;
  let metricsWithheld = 0;
  for (const car of cars || []) {
    const ref = catalog?.[car?.raw?.carId];
    const installed = installedMap(car?.parts);
    const packageStars = Number.isInteger(car?.raw?.upgStar) && car.raw.upgStar > 0
      && installed && isCompletePackage(ref, car.raw.upgStar, installed)
      ? car.raw.upgStar
      : null;
    const selectedProvider = resolveEffectiveEndpointProvider(car, workspaceEndpointPref).selectedProvider;
    const stock = isStockPartsConfirmedZero(car?.parts);
    const published = configuredPublishedRank(ref, {
      ownedStars: car?.raw?.star,
      packageStars: stock ? 0 : packageStars,
      installed,
      selectedProvider,
    });
    if (published.applicable && published.rank != null) recoveredRank += 1;
    else withheldRank += 1;
    const read = stock
      ? readPublishedEndpointMetrics(ref, {endpoint: 'stock', selectedProvider})
      : (packageStars != null && packageStars === maxStarsOf(ref)
        ? readGoldMaxReferenceMetrics(ref, {selectedProvider})
        : (packageStars != null
          ? readPublishedEndpointMetrics(ref, {endpoint: 'star_profile', stars: packageStars, selectedProvider})
          : null));
    if (read?.providerSelection?.required) selectionRequired += 1;
    if (read) {
      for (const key of PUBLISHED_METRIC_KEYS) {
        if (typeof read.stats[key] === 'number') metricsRecovered += 1;
        else if (read.withheld[key]) metricsWithheld += 1;
      }
    }
  }
  return {
    cars: (cars || []).length,
    recoveredRank,
    withheldRank,
    selectionRequired,
    metricsRecovered,
    metricsWithheld,
  };
}

function isCompletePackage(reference, stars, installed) {
  const expected = compatiblePackageParts(reference, stars, 'all_installed')?.parts ?? null;
  return installedMatches(installed, expected);
}
