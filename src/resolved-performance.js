/**
 * Shared read-only resolved-performance snapshot (Details / Compare / Export /
 * editor panel). One facade over the existing Standard and EVO resolution paths
 * so every surface reads the same MPH-first, provenance-tagged numbers.
 *
 * Locked rules:
 * - Never substitute gold-max for a missing tuned value (unknown ≠ zero).
 * - Never switch EVO provider to recover metrics; only the saved selection counts.
 * - A9 nested nitro absolutes and corrected real air stay reference_only
 *   unless the encoding is calculated (ASEC additive / provider-absolute).
 * - Air acceleration is always unavailable (fold coefficient unpublished).
 * - Reads only: no draft, no persistence, no provider writes.
 */
import {resolveCollectionStats, evoWithheldDisclosure} from './collection-display.js';
import {EVO_PRODUCT_GATE, evoSurfaceEnabled} from './evo-product-gate.js';
import {EVO_CATEGORIES, evaluateProductionEvo} from './evo-evaluate.js';
import {
  NITRO_BOOST_ENCODINGS,
  NITRO_MODE_LABELS,
  nitroBoostEncodingForProvider,
} from './evo-extended-effects.js';
import {isA9OnlySelectionGated} from './evo-editor-eligibility.js';
import {goldMaxExpectedPackage, maxPartsFromReference} from './gold-max-config.js';
import {evoActiveOnCar, evoReferenceForCar, resolveSavedBuildForWorkspace} from './saved-build-resolution.js';

const KMH_PER_MPH = 1.609344;
const NITRO_MODE_ORDER = Object.freeze(['nitro', 'explosive', 'perfect', 'shock']);

export const RESOLVED_PERFORMANCE_AVAILABILITY = Object.freeze([
  'calculated', 'estimated', 'imported', 'manual', 'reference_only', 'unavailable',
]);

const AIR_ACCEL_NOTE = 'Air acceleration unavailable — accel.air fold coefficient not published; not invented';

/** Collection metric-basis / source → snapshot availability (unknown basis → unavailable). */
const AVAILABILITY_BY_BASIS = Object.freeze({
  saved_build_calculated: 'calculated',
  saved_build_evo_calculated: 'calculated',
  reference_endpoint: 'calculated',
  installed_calculation: 'calculated',
  saved_build_estimated: 'estimated',
  reference_estimate: 'estimated',
  manual_performance: 'manual',
  tracker: 'imported',
  verified: 'imported',
});

function finite(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function deepFreeze(value) {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const key of Object.keys(value)) deepFreeze(value[key]);
  return value;
}

function mphToKmh(mph) {
  return finite(mph) ? Math.round(mph * KMH_PER_MPH * 10) / 10 : null;
}

function basisAvailability(basis) {
  return AVAILABILITY_BY_BASIS[basis] ?? 'unavailable';
}

function speedMetric({
  key, label, valueMph = null, valueKmh = null, availability = 'unavailable',
  provenance = null, baselineMph = null, deltaMph = null, note = null,
}) {
  return {
    key,
    label,
    valueMph,
    valueKmh,
    availability: valueMph == null && availability !== 'reference_only' ? 'unavailable' : availability,
    provenance,
    baselineMph,
    deltaMph,
    note,
  };
}

function unavailableSpeed(key, label, note) {
  return speedMetric({key, label, note});
}

/**
 * Convert a buildSpeedBreakdown absolute row (ground / air / real air).
 * `row.tuned` is the car's effective value; `row.goldMax` is the baseline only.
 */
function metricFromBreakdownRow(row, {provenance, baselineIsReference}) {
  const tunedMph = row.tuned?.mph ?? null;
  const hasValue = tunedMph != null;
  const reference = row.availability === 'reference_only';
  let availability = 'unavailable';
  if (hasValue) availability = row.availability;
  else if (reference) availability = 'reference_only';
  let note = row.note ?? null;
  if (!hasValue && !reference && row.goldMax) {
    note = 'Tuned value unavailable — gold-max baseline is not substituted';
  }
  return speedMetric({
    key: row.key,
    label: row.label,
    valueMph: tunedMph,
    valueKmh: row.tuned?.kmh ?? null,
    availability,
    provenance: hasValue ? provenance : (reference ? 'evo_reference_only' : null),
    baselineMph: baselineIsReference ? null : (row.goldMax?.mph ?? null),
    deltaMph: hasValue && !baselineIsReference ? row.evoDeltaMph : null,
    note,
  });
}

function nitroRowFromBreakdown(row, {baselineIsReference}) {
  const tuned = row.tuned;
  const gold = row.goldMax;
  const usable = tuned?.availability === 'calculated';
  const absoluteMph = usable ? tuned.absoluteMph : null;
  return {
    mode: row.mode,
    label: row.label ?? NITRO_MODE_LABELS[row.mode],
    absoluteMph,
    boostOverGroundMph: usable ? tuned.boostOverGroundMph : null,
    goldMaxMph: baselineIsReference ? null : (gold?.availability === 'calculated' ? gold.absoluteMph : null),
    tunedMph: baselineIsReference ? null : absoluteMph,
    evoDeltaMph: baselineIsReference || !usable ? null : row.evoDeltaMph,
    availability: tuned?.availability ?? 'unavailable',
    note: tuned?.note ?? null,
  };
}

function unavailableNitroModes(note) {
  return NITRO_MODE_ORDER.map((mode) => ({
    mode,
    label: NITRO_MODE_LABELS[mode],
    absoluteMph: null,
    boostOverGroundMph: null,
    goldMaxMph: null,
    tunedMph: null,
    evoDeltaMph: null,
    availability: 'unavailable',
    note,
  }));
}

function dynamicsRow(key, label, {value = null, availability = 'unavailable', baseline = null, delta = null, note = null} = {}) {
  const has = value != null;
  return {
    key,
    label,
    value,
    availability: has ? availability : (availability === 'reference_only' ? 'reference_only' : 'unavailable'),
    baseline,
    delta,
    note,
  };
}

function nitroSpeedGainRow(nitroModes) {
  const known = nitroModes.find((row) => row.mode === 'nitro' && row.availability === 'calculated'
    && finite(row.boostOverGroundMph));
  return dynamicsRow('nitro_speed_gain', 'Nitro speed gain (Normal)', {
    value: known?.boostOverGroundMph ?? null,
    availability: 'calculated',
    note: known
      ? 'Absolute Normal-mode speed minus unboosted ground speed (not gold-max vs EVO)'
      : 'Unavailable unless the absolute nitro-mode speed is calculated',
  });
}

function airAccelRow() {
  return dynamicsRow('acceleration_air', 'Air acceleration', {note: AIR_ACCEL_NOTE});
}

function evoDynamics(evo, nitroModes) {
  const tuned = evo.tuned ?? {};
  const baseline = evo.baseline ?? {};
  const deltas = evo.deltas ?? {};
  const num = (key, label, extra = {}) => dynamicsRow(key, label, {
    value: finite(tuned[extra.field ?? key]) ? tuned[extra.field ?? key] : null,
    availability: 'calculated',
    baseline: finite(baseline[extra.field ?? key]) ? baseline[extra.field ?? key] : null,
    delta: finite(deltas[extra.field ?? key]) ? deltas[extra.field ?? key] : null,
    note: extra.note ?? null,
  });
  const archetypeId = tuned.archetype?.id ?? null;
  return [
    num('acceleration_ground', 'Ground acceleration', {field: 'acceleration'}),
    airAccelRow(),
    num('handling', 'Handling', {field: 'handling'}),
    num('handling_steer', 'Steering', {field: 'handlingSteer', note: 'Catalog handling.steer leaf when numeric'}),
    num('weight', 'Weight', {field: 'weight'}),
    dynamicsRow('archetype', 'Archetype', {
      value: archetypeId,
      availability: 'calculated',
      baseline: baseline.archetype?.id ?? null,
    }),
    num('nitro_basic', 'Nitro (basic)', {field: 'nitro'}),
    nitroSpeedGainRow(nitroModes),
    num('rank', 'Rank', {field: 'rank'}),
  ];
}

function standardDynamics(stats, bases, sourceBasis, nitroModes = []) {
  const row = (key, label, statKey) => {
    const value = finite(stats?.[statKey]) ? stats[statKey] : null;
    return dynamicsRow(key, label, {
      value,
      availability: basisAvailability(bases?.[statKey] ?? sourceBasis),
    });
  };
  return [
    row('acceleration_ground', 'Ground acceleration', 'acceleration'),
    airAccelRow(),
    row('handling', 'Handling', 'handling'),
    dynamicsRow('handling_steer', 'Steering', {note: 'Steering requires an EVO reference evaluation'}),
    dynamicsRow('weight', 'Weight', {note: 'Weight requires an EVO reference evaluation'}),
    dynamicsRow('archetype', 'Archetype', {note: 'Archetype requires an EVO reference evaluation'}),
    row('nitro_basic', 'Nitro (basic)', 'nitro'),
    nitroSpeedGainRow(nitroModes),
    row('rank', 'Rank', 'rank'),
  ];
}

function emptyDynamics(note) {
  return [
    dynamicsRow('acceleration_ground', 'Ground acceleration', {note}),
    airAccelRow(),
    dynamicsRow('handling', 'Handling', {note}),
    dynamicsRow('handling_steer', 'Steering', {note}),
    dynamicsRow('weight', 'Weight', {note}),
    dynamicsRow('archetype', 'Archetype', {note}),
    dynamicsRow('nitro_basic', 'Nitro (basic)', {note}),
    nitroSpeedGainRow([]),
    dynamicsRow('rank', 'Rank', {note}),
  ];
}

function aggregateSource(metrics) {
  const kinds = new Set([
    metrics.groundTopSpeed.availability,
    metrics.maximumAirSpeed.availability,
    metrics.correctedRealAir.availability,
    ...metrics.nitroModes.map((row) => row.availability),
  ].filter((value) => value !== 'unavailable'));
  if (kinds.size === 0) return 'unavailable';
  if (kinds.size === 1) return [...kinds][0];
  return 'mixed';
}

function encodingDisclosures(encoding) {
  switch (encoding) {
    case NITRO_BOOST_ENCODINGS.a9_lab_unproductized:
      return ['A9Garage nested nitro speed and corrected real air are reference-only — the Lab 0.72×(final−stock) formula is not productized.'];
    case NITRO_BOOST_ENCODINGS.unknown:
      return ['Nitro boost encoding is not established — absolute nitro-mode speeds are withheld.'];
    case NITRO_BOOST_ENCODINGS.additive_boost:
      return ['Nitro-mode speed = ground + topSpeedBoost (ASEC additive); boost over ground is distinct from the EVO vs gold-max delta.'];
    case NITRO_BOOST_ENCODINGS.absolute_speed:
      return ['Nitro-mode speeds use provider-established absolute speed fields.'];
    default: {
      const unknown = encoding;
      throw new Error('Unknown nitro boost encoding: ' + unknown);
    }
  }
}

function stockEquippedFromBundle(bundle) {
  const equipped = {};
  for (const category of EVO_CATEGORIES) {
    const stock = (bundle?.parts?.[category] ?? [])
      .find((part) => part.type === 'stock' || /_stock$/i.test(part.id ?? ''));
    if (!stock?.id) return null;
    equipped[category] = stock.id;
  }
  return equipped;
}

function assemble({
  configuration, metrics, speedBreakdown = null, disclosures, provider = null, encoding = null,
}) {
  return deepFreeze({
    configuration,
    unitPreference: 'mph',
    source: aggregateSource(metrics),
    metrics,
    speedBreakdown,
    disclosures: [...new Set(disclosures)],
    provider,
    encoding,
  });
}

function evoUnavailableSnapshot(saved) {
  const reason = evoWithheldDisclosure(saved) ?? 'EVO Tuned withheld.';
  const note = 'EVO Tuned unavailable — gold-max is not substituted';
  const metrics = {
    groundTopSpeed: unavailableSpeed('ground_top_speed', 'Ground top speed', note),
    maximumAirSpeed: unavailableSpeed('maximum_air_speed', 'Maximum air speed', note),
    correctedRealAir: unavailableSpeed('corrected_real_air', 'Corrected real air speed', note),
    nitroModes: unavailableNitroModes(note),
    dynamics: emptyDynamics(note),
  };
  return assemble({
    configuration: 'evo',
    metrics,
    disclosures: [reason, AIR_ACCEL_NOTE],
    provider: saved?.evo?.provenance?.provider ?? null,
  });
}

function evoSnapshot(saved) {
  const evo = saved.evo;
  const extended = evo.metrics?.extended;
  const breakdown = extended?.speedBreakdown ?? null;
  const provider = evo.provenance?.provider ?? null;
  if (!breakdown) return evoUnavailableSnapshot(saved);
  const encoding = breakdown.encoding ?? nitroBoostEncodingForProvider(provider);
  const provenance = 'evo_tuned_calculated';
  const nitroModes = breakdown.nitroModes.map((row) => nitroRowFromBreakdown(row, {baselineIsReference: false}));
  const metrics = {
    groundTopSpeed: metricFromBreakdownRow(breakdown.groundTopSpeed, {provenance, baselineIsReference: false}),
    maximumAirSpeed: metricFromBreakdownRow(breakdown.maximumAirSpeed, {provenance, baselineIsReference: false}),
    correctedRealAir: metricFromBreakdownRow(breakdown.correctedRealAir, {provenance, baselineIsReference: false}),
    nitroModes,
    dynamics: evoDynamics(evo, nitroModes),
  };
  return assemble({
    configuration: 'evo',
    metrics,
    speedBreakdown: breakdown,
    disclosures: [
      'EVO Tuned values from the saved reference selection; baseline is the original gold-max standard.',
      ...encodingDisclosures(encoding),
      AIR_ACCEL_NOTE,
    ],
    provider,
    encoding,
  });
}

/**
 * Standard car with a saved EVO reference selection and gold-max standard parts:
 * evaluate the reference stock components (= original gold-max) so air / nitro
 * rows exist. Never selects or switches provider.
 */
function standardReferenceBreakdown(car, catalog, {surface, evoGate}) {
  if (!evoSurfaceEnabled(surface, evoGate)) {
    return {breakdown: null, provider: null, note: 'EVO reference surface is gated off'};
  }
  const evoConfig = car?.evo_configuration ?? null;
  const selection = evoConfig?.reference_selection ?? null;
  const {bundle, reason} = evoReferenceForCar(car);
  if (!selection || !bundle) {
    return {
      breakdown: null,
      provider: null,
      note: reason
        ? 'Selected EVO reference bundle is withheld for this release'
        : 'No selected EVO reference bundle for this vehicle',
    };
  }
  const equipped = stockEquippedFromBundle(bundle);
  const reference = catalog?.[car?.raw?.carId] ?? null;
  const expectedGoldMaxParts = goldMaxExpectedPackage(reference)?.parts ?? maxPartsFromReference(reference);
  if (!equipped) {
    return {breakdown: null, provider: bundle.provider ?? null, note: 'Reference bundle has no stock components'};
  }
  const production = evaluateProductionEvo({
    referenceBundle: bundle,
    referenceSelection: selection,
    standardParts: car.parts,
    expectedGoldMaxParts,
    equipped,
    options: {
      a9OnlyPolicyAllowed: !isA9OnlySelectionGated(evoConfig?.car_id ?? car?.raw?.carId, evoConfig),
      eligibility: evoConfig?.eligibility ?? null,
    },
  });
  const provider = production?.provenance?.provider ?? bundle.provider ?? null;
  const breakdown = production?.available === true ? production.metrics?.extended?.speedBreakdown ?? null : null;
  return {
    breakdown,
    provider,
    note: breakdown ? null : `EVO reference evaluation unavailable (${production?.reason ?? 'unknown'})`,
  };
}

function standardGroundMetric(resolution) {
  const mph = resolution?.stats?.top_speed_mph;
  if (!finite(mph)) {
    return unavailableSpeed('ground_top_speed', 'Ground top speed', 'No configured ground top speed available');
  }
  const basis = resolution.metricBases?.top_speed_mph ?? resolution.source;
  const availability = basisAvailability(basis);
  return speedMetric({
    key: 'ground_top_speed',
    label: 'Ground top speed',
    valueMph: mph,
    valueKmh: mphToKmh(mph),
    availability,
    provenance: resolution.provenance ?? basis ?? null,
    note: availability === 'unavailable' ? null : 'Configured Standard top speed (MPH); km/h is a unit conversion',
  });
}

function standardSnapshot(car, catalog, options) {
  const resolution = resolveCollectionStats(car, {
    mode: 'Auto',
    catalog,
    estimateEnabled: options.estimateEnabled,
    surface: options.surface,
    evoGate: options.evoGate,
    workspaceEndpointPref: options.workspaceEndpointPref,
  });
  const ground = standardGroundMetric(resolution);
  const ref = standardReferenceBreakdown(car, catalog, options);
  const breakdown = ref.breakdown;
  const encoding = breakdown?.encoding ?? null;
  const refProvenance = 'evo_reference_gold_max_calculated';
  const unavailableNote = ref.note ?? 'Unavailable without an EVO reference evaluation';
  const metrics = {
    groundTopSpeed: ground,
    maximumAirSpeed: breakdown
      ? metricFromBreakdownRow(breakdown.maximumAirSpeed, {provenance: refProvenance, baselineIsReference: true})
      : unavailableSpeed('maximum_air_speed', 'Maximum air speed', unavailableNote),
    correctedRealAir: breakdown
      ? metricFromBreakdownRow(breakdown.correctedRealAir, {provenance: refProvenance, baselineIsReference: true})
      : unavailableSpeed('corrected_real_air', 'Corrected real air speed', unavailableNote),
    nitroModes: breakdown
      ? breakdown.nitroModes.map((row) => nitroRowFromBreakdown(row, {baselineIsReference: true}))
      : unavailableNitroModes(unavailableNote),
    dynamics: null,
  };
  metrics.dynamics = standardDynamics(
    resolution?.stats,
    resolution?.metricBases,
    resolution?.source,
    metrics.nitroModes,
  );
  const disclosures = [
    'Standard configuration: ground top speed is the configured value; air and nitro-mode speeds need a selected EVO reference evaluation.',
    AIR_ACCEL_NOTE,
  ];
  if (resolution?.disclosure) disclosures.push(resolution.disclosure);
  if (breakdown) {
    disclosures.push('Air / nitro-mode rows describe the original gold-max reference package under the saved provider selection.');
    disclosures.push(...encodingDisclosures(encoding));
  } else if (ref.note) {
    disclosures.push(ref.note);
  }
  return assemble({
    configuration: 'standard',
    metrics,
    speedBreakdown: null,
    disclosures,
    provider: ref.provider,
    encoding,
  });
}

/**
 * @param {object} car saved garage car
 * @param {object} catalog reference catalog keyed by carId
 * @param {{surface?: string, estimateEnabled?: boolean, evoGate?: object, workspaceEndpointPref?: string|null}} [options]
 * @returns {Readonly<object>} frozen snapshot
 */
export function resolvePerformanceSnapshot(car, catalog = {}, {
  surface = 'collection',
  estimateEnabled = false,
  evoGate = EVO_PRODUCT_GATE,
  workspaceEndpointPref = null,
} = {}) {
  const options = {surface, estimateEnabled: estimateEnabled === true, evoGate, workspaceEndpointPref};
  if (evoActiveOnCar(car)) {
    const saved = resolveSavedBuildForWorkspace(car, catalog, {
      surface,
      estimateEnabled: options.estimateEnabled,
      gate: evoGate,
      workspaceEndpointPref,
    });
    return saved?.evo?.available === true ? evoSnapshot(saved) : evoUnavailableSnapshot(saved);
  }
  return standardSnapshot(car, catalog, options);
}
