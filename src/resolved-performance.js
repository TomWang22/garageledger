/**
 * Shared read-only resolved-performance snapshot (Details / Compare / Export /
 * editor panel). One facade over the existing Standard and EVO resolution paths
 * so every surface reads the same MPH-first, provenance-tagged numbers.
 *
 * Locked rules:
 * - Never substitute gold-max for a missing tuned value (unknown ≠ zero).
 * - Never switch EVO provider to recover metrics; only the saved selection counts.
 * - A9 nitro absolutes are calculated only when stock ground, tuned ground, and
 *   nested topSpeedBoost are all finite (Lab formula). Otherwise reference-only.
 *   Corrected real air stays reference-only on A9 — that formula is not established.
 * - Standard air/nitro come from the selected endpoint's stock or gold-max
 *   reference package. Partial upgrades are not interpolated.
 * - Active per-metric corrections overlay the resolved metrics. They do not
 *   force whole-vehicle Manual mode. Stale fingerprints are disclosed, not applied.
 * - Air acceleration is always unavailable (fold coefficient unpublished)
 *   unless an explicit correction supplies it.
 * - Reads only: no draft, no persistence, no provider writes.
 */
import {resolveCollectionStats, evoWithheldDisclosure} from './collection-display.js';
import {EVO_PRODUCT_GATE, evoSurfaceEnabled} from './evo-product-gate.js';
import {EVO_CATEGORIES, evaluateProductionEvo, isCompatibleGoldMaxStandard} from './evo-evaluate.js';
import {equippedForEvaluator, isEvoConfigurationIncomplete} from './evo-configuration.js';
import {
  NITRO_BOOST_ENCODINGS,
  NITRO_MODE_LABELS,
  nitroBoostEncodingForProvider,
  nitroEncodingLabel,
} from './evo-extended-effects.js';
import {isA9OnlySelectionGated} from './evo-editor-eligibility.js';
import {goldMaxExpectedPackage, maxPartsFromReference} from './gold-max-config.js';
import {activePerformanceCorrections} from './performance-corrections.js';
import {getEvoVehicleRow} from './evo-reference-index.js';
import {evoActiveOnCar, evoReferenceForCar, resolveSavedBuildForWorkspace} from './saved-build-resolution.js';
import {resolveEffectiveEndpointProvider} from './standard-endpoint-preference.js';
import {isStockPartsConfirmedZero} from './stock-config.js';
import {resolveStandardExtendedNormalized} from './standard-extended-loader.js';
import {
  NITRO_MODE_TO_EXTENDED,
  buildPublishedGoldMaxReferenceSection,
  kmhToMph as extendedKmhToMph,
  lookupStandardExtendedVehicle,
  metricKmh,
  packageCompatibleForBoost,
  selectStandardExtendedProviderBundle,
} from './standard-extended-reference.js';

const KMH_PER_MPH = 1.609344;
const NITRO_MODE_ORDER = Object.freeze(['nitro', 'explosive', 'perfect', 'shock']);
const STANDARD_EXTENDED_PROVENANCE = 'standard_extended_published_absolute';
const STANDARD_EXTENDED_DISCLOSURE = 'Standard-extended published gold-max-class absolute speeds (provider reference). Not installed/partial performance; no Lab formula applied to these absolutes.';
const STANDARD_EXTENDED_BOOST_SUPPRESSED = 'Nitro boost over ground suppressed — published package incompatible with gold-max ground baseline (anomalous or missing).';

export const RESOLVED_PERFORMANCE_AVAILABILITY = Object.freeze([
  'calculated', 'estimated', 'imported', 'manual', 'reference_only', 'unavailable',
]);

const AIR_ACCEL_NOTE = 'Air acceleration unavailable — accel.air fold coefficient not published; not invented';
const PARTIAL_REFERENCE_NOTE = 'This configuration is not the stock or gold-max reference package. Air and nitro-mode speeds are not interpolated from a partial or owned-star upgrade.';
const STOCK_REFERENCE_NOTE = 'Confirmed stock package. Air and nitro-mode speeds are not taken from the gold-max EVO catalog, and partial upgrades are not interpolated.';
const GOLD_MAX_REFERENCE_DISCLOSURE = 'Air / nitro-mode rows describe the gold-max reference package under the saved provider — not a partial installed upgrade.';

const SPEED_CORRECTION_FIELDS = Object.freeze({
  ground_top_speed: 'groundTopSpeed',
  maximum_air_speed: 'maximumAirSpeed',
  corrected_real_air: 'correctedRealAir',
});

const NITRO_CORRECTION_MODES = Object.freeze({
  nitro_mode_nitro: 'nitro',
  nitro_mode_explosive: 'explosive',
  nitro_mode_perfect: 'perfect',
  nitro_mode_shock: 'shock',
});

const DYNAMICS_CORRECTION_KEYS = Object.freeze({
  ground_acceleration: 'acceleration_ground',
  air_acceleration: 'acceleration_air',
  handling: 'handling',
  steering: 'handling_steer',
  nitro_basic: 'nitro_basic',
  weight: 'weight',
  rank: 'rank',
});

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
    absoluteKmh: null,
    boostOverGroundMph: null,
    goldMaxMph: null,
    tunedMph: null,
    evoDeltaMph: null,
    availability: 'unavailable',
    note,
  }));
}

/**
 * Resolve Standard-extended provider bundle for a car (permission-gated via loader options).
 */
function resolveStandardExtendedBundle(car, options = {}) {
  const normalized = resolveStandardExtendedNormalized(options);
  if (!normalized) return {vehicle: null, bundle: null, published: null, preferredProvider: null};
  const carId = car?.raw?.carId;
  const vehicle = lookupStandardExtendedVehicle(normalized, carId);
  if (!vehicle) {
    return {
      vehicle: null,
      bundle: null,
      published: buildPublishedGoldMaxReferenceSection(null, {carId, releaseId: normalized.release_id}),
      preferredProvider: null,
      releaseId: normalized.release_id,
    };
  }
  const endpoint = resolveEffectiveEndpointProvider(car, options.workspaceEndpointPref);
  let preferred = endpoint.selectedProvider;
  const agreementMode = options.standardExtendedAgreementMode === 'strict_agreement'
    ? 'strict_agreement'
    : 'prefer_saved';
  if (!preferred) {
    const disagree = vehicle.conflict_metadata?.disagree_count || 0;
    if (disagree > 0) {
      // Withhold without an explicit provider when providers disagree.
      const withheld = selectStandardExtendedProviderBundle(vehicle, {
        preferredProvider: vehicle.providers.a9garage ? 'a9garage' : 'asec',
        agreementMode: 'strict_agreement',
      });
      return {
        vehicle,
        bundle: withheld,
        published: buildPublishedGoldMaxReferenceSection(withheld, {
          carId,
          releaseId: normalized.release_id,
          withheldDueToDisagreement: true,
        }),
        preferredProvider: null,
        releaseId: normalized.release_id,
        agreementMode: 'strict_agreement',
      };
    }
    preferred = vehicle.providers.a9garage ? 'a9garage' : vehicle.providers.asec ? 'asec' : null;
  }
  const bundle = selectStandardExtendedProviderBundle(vehicle, {
    preferredProvider: preferred,
    agreementMode,
  });
  return {
    vehicle,
    bundle,
    published: buildPublishedGoldMaxReferenceSection(bundle, {
      provider: preferred,
      carId,
      releaseId: normalized.release_id,
      withheldDueToDisagreement: !!bundle?.withheld_due_to_disagreement,
    }),
    preferredProvider: preferred,
    releaseId: normalized.release_id,
    agreementMode,
  };
}

function standardExtendedNitroModes(bundle, groundMph, {applyAsConfigured}) {
  const boostOk = applyAsConfigured && packageCompatibleForBoost(bundle);
  return NITRO_MODE_ORDER.map((mode) => {
    const extKey = NITRO_MODE_TO_EXTENDED[mode];
    const kmh = metricKmh(bundle, extKey);
    const mph = extendedKmhToMph(kmh);
    const dashed = bundle?.metrics?.[extKey]?.availability === 'dashed_unavailable';
    const withheld = !!bundle?.withheld_due_to_disagreement;
    if (!applyAsConfigured || !finite(mph) || dashed || withheld) {
      return {
        mode,
        label: NITRO_MODE_LABELS[mode],
        absoluteMph: null,
        absoluteKmh: null,
        boostOverGroundMph: null,
        goldMaxMph: null,
        tunedMph: null,
        evoDeltaMph: null,
        availability: 'unavailable',
        provenance: null,
        note: withheld
          ? 'Withheld — providers disagree'
          : (dashed ? 'Provider published dash — unavailable' : null),
      };
    }
    return {
      mode,
      label: NITRO_MODE_LABELS[mode],
      absoluteMph: mph,
      absoluteKmh: kmh,
      boostOverGroundMph: boostOk && finite(groundMph) ? round1(mph - groundMph) : null,
      goldMaxMph: null,
      tunedMph: null,
      evoDeltaMph: null,
      availability: 'reference_only',
      provenance: STANDARD_EXTENDED_PROVENANCE,
      note: boostOk
        ? 'Provider-published absolute; boost over configured ground when package-compatible'
        : STANDARD_EXTENDED_BOOST_SUPPRESSED,
    };
  });
}

function applyStandardExtendedToStandardSnapshot(snapshot, car, catalog, options) {
  const ext = resolveStandardExtendedBundle(car, options);
  const disclosures = [...snapshot.disclosures];
  const packageKind = standardPackageKind(car, catalog);
  const published = ext.published;
  let metrics = snapshot.metrics;
  let provider = snapshot.provider;
  let referencePackage = snapshot.referencePackage;

  // Never overwrite EVO-derived calculated extended leaves.
  const airAlready = metrics.maximumAirSpeed?.availability === 'calculated'
    || metrics.maximumAirSpeed?.provenance?.startsWith?.('evo_');
  const applyAsConfigured = packageKind === 'gold-max' && !!ext.bundle && !ext.bundle.withheld_due_to_disagreement;

  if (applyAsConfigured && !airAlready && ext.bundle) {
    const airKmh = metricKmh(ext.bundle, 'maximum_air');
    const airMph = extendedKmhToMph(airKmh);
    const groundMph = metrics.groundTopSpeed?.valueMph ?? null;
    const nextAir = finite(airMph)
      ? speedMetric({
        key: 'maximum_air_speed',
        label: 'Maximum air speed',
        valueMph: airMph,
        valueKmh: airKmh,
        availability: 'reference_only',
        provenance: STANDARD_EXTENDED_PROVENANCE,
        note: STANDARD_EXTENDED_DISCLOSURE,
      })
      : metrics.maximumAirSpeed;
    const nextNitro = standardExtendedNitroModes(ext.bundle, groundMph, {applyAsConfigured: true});
    // Only replace nitro when current rows are unavailable (no EVO breakdown).
    const nitroReplaceable = (metrics.nitroModes || []).every((row) => row.availability === 'unavailable');
    const nitroModes = nitroReplaceable ? nextNitro : metrics.nitroModes;
    const priorDynamics = Array.isArray(snapshot.metrics.dynamics) ? snapshot.metrics.dynamics : [];
    let dynamics = priorDynamics;
    if (nitroReplaceable) {
      const gain = nitroSpeedGainRow(nitroModes);
      dynamics = priorDynamics.some((row) => row.key === 'nitro_speed_gain')
        ? priorDynamics.map((row) => (row.key === 'nitro_speed_gain' ? gain : row))
        : [...priorDynamics, gain];
    }
    metrics = {
      ...metrics,
      maximumAirSpeed: nextAir,
      nitroModes,
      dynamics,
    };
    provider = provider || ext.preferredProvider || ext.bundle.provider;
    referencePackage = referencePackage || 'gold-max';
    disclosures.push(STANDARD_EXTENDED_DISCLOSURE);
    if (!packageCompatibleForBoost(ext.bundle)) disclosures.push(STANDARD_EXTENDED_BOOST_SUPPRESSED);
  } else if (published?.available || published?.withheldDueToDisagreement) {
    disclosures.push(
      packageKind === 'gold-max'
        ? STANDARD_EXTENDED_DISCLOSURE
        : 'Published gold-max-class Standard-extended reference is shown separately — not installed/partial performance.',
    );
    if (published?.withheldDueToDisagreement) {
      disclosures.push('Standard-extended metrics withheld — ASEC and A9Garage disagree; set an explicit provider or use strict agreement.');
    }
    if (ext.bundle && !packageCompatibleForBoost(ext.bundle) && packageKind === 'gold-max') {
      disclosures.push(STANDARD_EXTENDED_BOOST_SUPPRESSED);
    }
  }

  return assemble({
    configuration: snapshot.configuration,
    metrics,
    speedBreakdown: snapshot.speedBreakdown,
    disclosures,
    provider,
    encoding: snapshot.encoding,
    referencePackage,
    publishedGoldMaxReference: published,
  });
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
    case NITRO_BOOST_ENCODINGS.a9_lab_corrected:
      return ['A9Garage Lab nitro speed = ground + stored topSpeedBoost + 0.72×(ground − stock). B_stored is the nested topSpeedBoost from combined stats. Corrected real air stays reference-only on this path.'];
    case NITRO_BOOST_ENCODINGS.a9_lab_unproductized:
      return ['A9Garage Lab nitro needs stock ground, tuned ground, and nested topSpeedBoost. Missing inputs stay reference-only. Corrected real air is not productized on this path.'];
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

function providerDisplayName(provider) {
  if (provider === 'asec') return 'ASEC';
  if (provider === 'a9garage') return 'A9Garage';
  return null;
}

function round1(value) {
  return Math.round(value * 10) / 10;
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
  referencePackage = null, publishedGoldMaxReference = null,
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
    referencePackage,
    publishedGoldMaxReference,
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

function standardPackageKind(car, catalog) {
  if (isStockPartsConfirmedZero(car?.parts)) return 'stock';
  const reference = catalog?.[car?.raw?.carId] ?? null;
  const expected = goldMaxExpectedPackage(reference)?.parts ?? maxPartsFromReference(reference);
  if (isCompatibleGoldMaxStandard(car?.parts, expected).ok) return 'gold-max';
  return 'partial';
}

/**
 * Bundle for a Standard air/nitro reference.
 * A saved EVO reference selection wins and is never replaced by the other provider.
 * Otherwise the saved compatible endpoint, then the workspace preference, is used.
 * A missing bundle is not filled from the other provider.
 */
function selectStandardReferenceBundle(car, workspaceEndpointPref) {
  const selection = car?.evo_configuration?.reference_selection ?? null;
  if (selection?.provider === 'asec' || selection?.provider === 'a9garage') {
    const found = evoReferenceForCar(car);
    const name = providerDisplayName(selection.provider) || selection.provider;
    if (!found.bundle) {
      return {
        bundle: null,
        provider: selection.provider,
        selection,
        note: found.reason
          ? `Selected ${name} reference bundle is withheld for this release. The other provider was not substituted.`
          : `No selected ${name} reference bundle for this vehicle. The other provider was not substituted.`,
      };
    }
    return {bundle: found.bundle, provider: found.bundle.provider ?? selection.provider, selection, note: null};
  }
  const effective = resolveEffectiveEndpointProvider(car, workspaceEndpointPref);
  if (effective.selectedProvider !== 'asec' && effective.selectedProvider !== 'a9garage') {
    return {
      bundle: null,
      provider: null,
      selection: null,
      note: 'Air and nitro-mode speeds need a selected endpoint provider (this car or the workspace preference). Partial upgrades are not interpolated.',
    };
  }
  const provider = effective.selectedProvider;
  const name = providerDisplayName(provider);
  const row = getEvoVehicleRow(car?.raw?.carId);
  if (row?.unavailable?.[provider]) {
    return {
      bundle: null,
      provider,
      selection: null,
      note: `The ${name} reference bundle is withheld. The other provider was not substituted.`,
    };
  }
  const bundle = row?.bundles?.[provider] ?? null;
  if (!bundle) {
    return {
      bundle: null,
      provider,
      selection: null,
      note: `No ${name} reference bundle for this vehicle. The other provider was not substituted.`,
    };
  }
  return {bundle, provider: bundle.provider ?? provider, selection: null, note: null};
}

function evaluateGoldMaxReference(car, catalog, bundle, selection) {
  const equipped = stockEquippedFromBundle(bundle);
  const reference = catalog?.[car?.raw?.carId] ?? null;
  const expectedGoldMaxParts = goldMaxExpectedPackage(reference)?.parts ?? maxPartsFromReference(reference);
  const evoConfig = car?.evo_configuration ?? null;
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

/**
 * Standard air/nitro from a stock or gold-max EVO reference under the selected
 * endpoint. Never interpolates a partial upgrade and never switches provider.
 */
function standardReferenceBreakdown(car, catalog, {surface, evoGate, workspaceEndpointPref}) {
  if (!evoSurfaceEnabled(surface, evoGate)) {
    return {breakdown: null, provider: null, referencePackage: null, note: 'EVO reference surface is gated off'};
  }
  const kind = standardPackageKind(car, catalog);
  if (kind === 'partial') {
    return {breakdown: null, provider: null, referencePackage: null, note: PARTIAL_REFERENCE_NOTE};
  }
  if (kind === 'stock') {
    return {breakdown: null, provider: null, referencePackage: 'stock', note: STOCK_REFERENCE_NOTE};
  }
  const selected = selectStandardReferenceBundle(car, workspaceEndpointPref);
  if (!selected.bundle) {
    return {
      breakdown: null,
      provider: selected.provider,
      referencePackage: 'gold-max',
      note: selected.note,
    };
  }
  const evaluated = evaluateGoldMaxReference(car, catalog, selected.bundle, selected.selection);
  return {...evaluated, referencePackage: 'gold-max'};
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
    'Standard configuration: ground top speed is the configured value.',
    AIR_ACCEL_NOTE,
  ];
  if (resolution?.disclosure) disclosures.push(resolution.disclosure);
  if (breakdown) {
    disclosures.push(GOLD_MAX_REFERENCE_DISCLOSURE);
    if (encoding) disclosures.push(...encodingDisclosures(encoding));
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
    referencePackage: breakdown ? (ref.referencePackage || 'gold-max') : (ref.referencePackage ?? null),
  });
}

function correctionOverlayNote(correction) {
  const source = correction.source === 'provider_guidance'
    ? `${providerDisplayName(correction.provider) || 'Provider'} guidance`
    : 'Manual entry';
  return correction.note ? `${source}. ${correction.note}` : source;
}

/**
 * Overlay active per-metric corrections. Stale fingerprints are counted in
 * disclosures and left unused. Does not write the car or set Manual mode.
 */
function applyPerformanceCorrectionOverlay(snapshot, car) {
  const {active, stale} = activePerformanceCorrections(car);
  const staleCount = Object.keys(stale).length;
  if (Object.keys(active).length === 0 && staleCount === 0) return snapshot;
  const metrics = structuredClone(snapshot.metrics);
  const disclosures = [...snapshot.disclosures];
  for (const [key, field] of Object.entries(SPEED_CORRECTION_FIELDS)) {
    const correction = active[key];
    const metric = metrics[field];
    if (!correction || !metric) continue;
    metric.valueMph = correction.value;
    metric.valueKmh = mphToKmh(correction.value);
    metric.availability = 'manual';
    metric.provenance = correction.source;
    metric.note = correctionOverlayNote(correction);
    metric.deltaMph = null;
  }
  for (const [key, mode] of Object.entries(NITRO_CORRECTION_MODES)) {
    const correction = active[key];
    if (!correction) continue;
    const row = metrics.nitroModes.find((entry) => entry.mode === mode);
    if (!row) continue;
    row.absoluteMph = correction.value;
    if (snapshot.configuration === 'evo') row.tunedMph = correction.value;
    row.availability = 'manual';
    row.provenance = correction.source;
    row.note = correctionOverlayNote(correction);
    row.evoDeltaMph = null;
  }
  for (const [key, dynKey] of Object.entries(DYNAMICS_CORRECTION_KEYS)) {
    const correction = active[key];
    if (!correction) continue;
    const row = metrics.dynamics.find((entry) => entry.key === dynKey);
    if (!row) continue;
    row.value = correction.value;
    row.availability = 'manual';
    row.provenance = correction.source;
    row.note = correctionOverlayNote(correction);
    row.delta = null;
  }
  const groundMph = metrics.groundTopSpeed?.valueMph;
  const groundTouched = Object.prototype.hasOwnProperty.call(active, 'ground_top_speed');
  for (const row of metrics.nitroModes) {
    const modeKey = Object.keys(NITRO_CORRECTION_MODES).find((key) => NITRO_CORRECTION_MODES[key] === row.mode);
    const modeTouched = modeKey != null && Object.prototype.hasOwnProperty.call(active, modeKey);
    if (!groundTouched && !modeTouched) continue;
    row.boostOverGroundMph = finite(groundMph) && finite(row.absoluteMph)
      ? round1(row.absoluteMph - groundMph)
      : null;
    if (modeTouched || groundTouched) row.evoDeltaMph = null;
  }
  const gain = metrics.dynamics.find((row) => row.key === 'nitro_speed_gain');
  const normal = metrics.nitroModes.find((row) => row.mode === 'nitro');
  const normalTouched = Object.prototype.hasOwnProperty.call(active, 'nitro_mode_nitro');
  if (gain && (groundTouched || normalTouched)) {
    if (finite(groundMph) && finite(normal?.absoluteMph) && finite(normal?.boostOverGroundMph)) {
      gain.value = normal.boostOverGroundMph;
      gain.availability = 'manual';
      gain.note = 'Boost over ground recomputed from effective ground and Normal absolute';
    } else {
      gain.value = null;
      gain.availability = 'unavailable';
      gain.note = 'Boost over ground needs both ground and Normal absolute';
    }
  }
  if (staleCount > 0) {
    disclosures.push(staleCount === 1
      ? '1 correction saved for a previous configuration was not applied.'
      : `${staleCount} corrections saved for a previous configuration were not applied.`);
  }
  return assemble({
    configuration: snapshot.configuration,
    metrics,
    speedBreakdown: snapshot.speedBreakdown,
    disclosures,
    provider: snapshot.provider,
    encoding: snapshot.encoding,
    referencePackage: snapshot.referencePackage ?? null,
    publishedGoldMaxReference: snapshot.publishedGoldMaxReference ?? null,
  });
}

const EXTENDED_GUIDANCE_KEYS = Object.freeze([
  'maximum_air_speed', 'corrected_real_air',
  'nitro_mode_nitro', 'nitro_mode_explosive', 'nitro_mode_perfect', 'nitro_mode_shock',
  'air_acceleration', 'steering', 'weight',
]);

const NO_STANDARD_EXTENDED = 'No retained Standard air/nitro-mode reference for this vehicle';
const PARTIAL_GUIDANCE_NOTE = 'Partial package — stock/gold-max provider reference is not applied as current-configuration guidance';
const AIR_ACCEL_GUIDANCE_NOTE = 'Air acceleration fold coefficient is unpublished';

function suggestionFromProduction(production, {referencePackage, provider}) {
  if (production?.available !== true) return null;
  const breakdown = production.metrics?.extended?.speedBreakdown;
  if (!breakdown) return null;
  const values = {};
  const put = (key, value) => {
    if (finite(value)) values[key] = value;
  };
  if (breakdown.groundTopSpeed?.tuned?.mph != null && breakdown.groundTopSpeed.availability === 'calculated') {
    put('ground_top_speed', breakdown.groundTopSpeed.tuned.mph);
  }
  if (breakdown.maximumAirSpeed?.tuned?.mph != null && breakdown.maximumAirSpeed.availability === 'calculated') {
    put('maximum_air_speed', breakdown.maximumAirSpeed.tuned.mph);
  }
  if (breakdown.correctedRealAir?.availability === 'calculated') {
    put('corrected_real_air', breakdown.correctedRealAir.tuned?.mph);
  }
  for (const row of breakdown.nitroModes || []) {
    if (row.tuned?.availability === 'calculated') put(`nitro_mode_${row.mode}`, row.tuned.absoluteMph);
  }
  const tuned = production.tuned ?? {};
  put('ground_acceleration', tuned.acceleration);
  put('handling', tuned.handling);
  put('steering', tuned.handlingSteer);
  put('nitro_basic', tuned.nitro);
  put('weight', tuned.weight);
  put('rank', tuned.rank);
  if (Object.keys(values).length === 0) return null;
  return Object.freeze({
    provider,
    referencePackage,
    label: nitroEncodingLabel(breakdown.encoding),
    values: Object.freeze(values),
    unavailable: Object.freeze({}),
  });
}

function providerCatalogRow(carId, provider, catalog, catalogViews) {
  if (!carId) return null;
  if (provider === 'asec') {
    if (catalogViews?.asec?.[carId]) return catalogViews.asec[carId];
    // Only fall back to the workspace catalog when provider views are absent entirely,
    // or when that catalog row is explicitly ASEC — never relabel merged/A9 as ASEC.
    if (!catalogViews) return catalog?.[carId] ?? null;
    return catalog?.[carId]?.provider === 'asec' ? catalog[carId] : null;
  }
  if (provider === 'a9garage') {
    if (catalogViews?.a9?.[carId]) return catalogViews.a9[carId];
    if (catalogViews?.a9garage?.[carId]) return catalogViews.a9garage[carId];
    if (!catalogViews) return catalog?.[carId] ?? null;
    const providerId = catalog?.[carId]?.provider;
    return providerId === 'a9garage' || providerId === 'a9' ? catalog[carId] : null;
  }
  return null;
}

function statsForPackage(row, kind) {
  if (!row) return null;
  if (kind === 'gold-max') return row.max_stats || row.raw?.max_stats || null;
  if (kind === 'stock') return row.stock_stats || row.raw?.stock_stats || null;
  return null;
}

/**
 * Standard primary guidance from ASEC/A9 catalog views — no EVO eligibility required.
 * Only stock or gold-max packages that match the car's installed package kind.
 */
function standardPrimaryGuidance(car, catalog, catalogViews, provider) {
  const carId = car?.raw?.carId;
  const row = providerCatalogRow(carId, provider, catalog, catalogViews);
  const kind = standardPackageKind(car, catalog);
  const unavailable = {
    maximum_air_speed: NO_STANDARD_EXTENDED,
    corrected_real_air: NO_STANDARD_EXTENDED,
    nitro_mode_nitro: NO_STANDARD_EXTENDED,
    nitro_mode_explosive: NO_STANDARD_EXTENDED,
    nitro_mode_perfect: NO_STANDARD_EXTENDED,
    nitro_mode_shock: NO_STANDARD_EXTENDED,
    air_acceleration: AIR_ACCEL_GUIDANCE_NOTE,
  };
  if (!row) {
    return Object.freeze({
      provider,
      referencePackage: null,
      label: null,
      reason: `No ${providerDisplayName(provider) || provider} Standard catalog row for this vehicle`,
      values: Object.freeze({}),
      unavailable: Object.freeze({
        ...unavailable,
        ground_top_speed: `No ${providerDisplayName(provider) || provider} Standard catalog row`,
        ground_acceleration: `No ${providerDisplayName(provider) || provider} Standard catalog row`,
        handling: `No ${providerDisplayName(provider) || provider} Standard catalog row`,
        nitro_basic: `No ${providerDisplayName(provider) || provider} Standard catalog row`,
        rank: `No ${providerDisplayName(provider) || provider} Standard catalog row`,
      }),
    });
  }
  if (kind === 'partial') {
    return Object.freeze({
      provider,
      referencePackage: null,
      label: null,
      reason: PARTIAL_GUIDANCE_NOTE,
      values: Object.freeze({}),
      unavailable: Object.freeze({
        ...unavailable,
        ground_top_speed: PARTIAL_GUIDANCE_NOTE,
        ground_acceleration: PARTIAL_GUIDANCE_NOTE,
        handling: PARTIAL_GUIDANCE_NOTE,
        nitro_basic: PARTIAL_GUIDANCE_NOTE,
        rank: PARTIAL_GUIDANCE_NOTE,
      }),
    });
  }
  const stats = statsForPackage(row, kind);
  const values = {};
  const put = (key, value) => {
    if (finite(value)) values[key] = value;
  };
  put('ground_top_speed', stats?.top_speed_mph);
  put('ground_acceleration', stats?.acceleration);
  put('handling', stats?.handling);
  put('nitro_basic', stats?.nitro);
  put('rank', stats?.rank);
  if (!finite(stats?.top_speed_mph)) unavailable.ground_top_speed = 'Provider package has no ground top speed';
  if (!finite(stats?.acceleration)) unavailable.ground_acceleration = 'Provider package has no ground acceleration';
  if (!finite(stats?.handling)) unavailable.handling = 'Provider package has no handling';
  if (!finite(stats?.nitro)) unavailable.nitro_basic = 'Provider package has no nitro';
  if (!finite(stats?.rank)) unavailable.rank = 'Provider package has no rank';
  unavailable.steering = 'Steering not published in Standard stock/gold-max stats';
  unavailable.weight = 'Weight not published in Standard stock/gold-max stats';
  return Object.freeze({
    provider,
    referencePackage: kind,
    label: null,
    reason: null,
    values: Object.freeze(values),
    unavailable: Object.freeze(unavailable),
  });
}

function evoGuidanceForProvider(car, catalog, provider, {surface, evoGate}) {
  if (!evoSurfaceEnabled(surface, evoGate)) return null;
  const row = getEvoVehicleRow(car?.raw?.carId);
  if (!row || row.unavailable?.[provider]) return null;
  const bundle = row.bundles?.[provider] ?? null;
  if (!bundle || (bundle.provider && bundle.provider !== provider)) return null;
  const reference = catalog?.[car?.raw?.carId] ?? null;
  const expectedGoldMaxParts = goldMaxExpectedPackage(reference)?.parts ?? maxPartsFromReference(reference);
  const evoConfig = car?.evo_configuration ?? null;
  const tunedReady = evoActiveOnCar(car) && !isEvoConfigurationIncomplete(evoConfig);
  const equipped = tunedReady ? equippedForEvaluator(evoConfig) : stockEquippedFromBundle(bundle);
  if (!equipped) return null;
  const production = evaluateProductionEvo({
    referenceBundle: bundle,
    referenceSelection: null,
    standardParts: tunedReady ? car.parts : expectedGoldMaxParts,
    expectedGoldMaxParts,
    equipped,
    options: {
      a9OnlyPolicyAllowed: !isA9OnlySelectionGated(evoConfig?.car_id ?? car?.raw?.carId, evoConfig),
      eligibility: evoConfig?.eligibility ?? null,
    },
  });
  return suggestionFromProduction(production, {
    provider,
    referencePackage: tunedReady ? null : 'gold-max',
  });
}

const PRIMARY_GUIDANCE_KEYS = Object.freeze([
  'ground_top_speed', 'ground_acceleration', 'handling', 'nitro_basic', 'rank',
]);

function mergeGuidance(primary, evo, {evoActive}) {
  if (!primary && !evo) return null;
  if (!primary) return evo;
  if (!evo) return primary;
  const values = {...primary.values};
  for (const [key, value] of Object.entries(evo.values || {})) {
    if (!finite(value)) continue;
    // Non-EVO cars keep Standard primary chips; EVO evaluation may only fill extended leaves.
    if (evoActive || EXTENDED_GUIDANCE_KEYS.includes(key)) values[key] = value;
  }
  const unavailable = {...(primary.unavailable || {})};
  for (const key of EXTENDED_GUIDANCE_KEYS) {
    if (finite(values[key])) delete unavailable[key];
  }
  for (const key of PRIMARY_GUIDANCE_KEYS) {
    if (finite(values[key])) delete unavailable[key];
  }
  return Object.freeze({
    provider: primary.provider || evo.provider,
    referencePackage: evoActive ? evo.referencePackage : primary.referencePackage,
    label: evoActive ? (evo.label || primary.label) : primary.label,
    reason: primary.reason,
    values: Object.freeze(values),
    unavailable: Object.freeze(unavailable),
  });
}

function guidanceForProvider(car, catalog, catalogViews, provider, {surface, evoGate}) {
  const primary = standardPrimaryGuidance(car, catalog, catalogViews, provider);
  const evo = evoGuidanceForProvider(car, catalog, provider, {surface, evoGate});
  return mergeGuidance(primary, evo, {evoActive: evoActiveOnCar(car)});
}

/**
 * ASEC and A9Garage suggestion values for the correction panel.
 * Standard primary stats come from catalogViews (no EVO eligibility required).
 * Extended air/nitro still need a retained EVO reference bundle when available.
 * Never writes the snapshot provider.
 */
function mergeStandardExtendedGuidance(primary, car, provider, options) {
  if (!primary) return primary;
  const kind = primary.referencePackage;
  // Numeric extended chips only for compatible gold-max. Stock/partial may disclose
  // published gold-max references but must not offer them as Use-provider fills.
  if (kind !== 'gold-max') {
    return primary;
  }
  const normalized = resolveStandardExtendedNormalized(options);
  if (!normalized) return primary;
  const vehicle = lookupStandardExtendedVehicle(normalized, car?.raw?.carId);
  if (!vehicle) return primary;
  const bundle = selectStandardExtendedProviderBundle(vehicle, {
    preferredProvider: provider,
    agreementMode: 'prefer_saved',
  });
  if (!bundle || bundle.withheld_due_to_disagreement) return primary;
  const values = {...primary.values};
  const unavailable = {...(primary.unavailable || {})};
  const putMph = (key, kmh) => {
    const mph = extendedKmhToMph(kmh);
    if (!finite(mph)) return;
    values[key] = mph;
    delete unavailable[key];
  };
  putMph('maximum_air_speed', metricKmh(bundle, 'maximum_air'));
  putMph('nitro_mode_nitro', metricKmh(bundle, 'normal_nitro'));
  putMph('nitro_mode_explosive', metricKmh(bundle, 'triple_tap_nitro'));
  putMph('nitro_mode_perfect', metricKmh(bundle, 'perfect_nitro'));
  putMph('nitro_mode_shock', metricKmh(bundle, 'shockwave'));
  return Object.freeze({
    ...primary,
    values: Object.freeze(values),
    unavailable: Object.freeze(unavailable),
    standardExtendedReleaseId: normalized.release_id ?? null,
  });
}

export function performanceGuidance(car, catalog = {}, {
  surface = 'collection',
  evoGate = EVO_PRODUCT_GATE,
  catalogViews = null,
  standardExtendedDocument = null,
  workspaceEndpointPref = null,
} = {}) {
  const options = {surface, evoGate, standardExtendedDocument, workspaceEndpointPref};
  const views = catalogViews || catalog?.__catalogViews || null;
  return Object.freeze({
    asec: mergeStandardExtendedGuidance(
      guidanceForProvider(car, catalog, views, 'asec', options),
      car,
      'asec',
      options,
    ),
    a9garage: mergeStandardExtendedGuidance(
      guidanceForProvider(car, catalog, views, 'a9garage', options),
      car,
      'a9garage',
      options,
    ),
  });
}

/**
 * @param {object} car saved garage car
 * @param {object} catalog reference catalog keyed by carId
 * @param {{surface?: string, estimateEnabled?: boolean, evoGate?: object, workspaceEndpointPref?: string|null, standardExtendedDocument?: object|null, standardExtendedAgreementMode?: string}} [options]
 * @returns {Readonly<object>} frozen snapshot
 */
export function resolvePerformanceSnapshot(car, catalog = {}, {
  surface = 'collection',
  estimateEnabled = false,
  evoGate = EVO_PRODUCT_GATE,
  workspaceEndpointPref = null,
  standardExtendedDocument = null,
  standardExtendedAgreementMode = 'prefer_saved',
} = {}) {
  const options = {
    surface,
    estimateEnabled: estimateEnabled === true,
    evoGate,
    workspaceEndpointPref,
    standardExtendedDocument,
    standardExtendedAgreementMode,
  };
  let base = evoActiveOnCar(car)
    ? (() => {
      const saved = resolveSavedBuildForWorkspace(car, catalog, {
        surface,
        estimateEnabled: options.estimateEnabled,
        gate: evoGate,
        workspaceEndpointPref,
      });
      return saved?.evo?.available === true ? evoSnapshot(saved) : evoUnavailableSnapshot(saved);
    })()
    : standardSnapshot(car, catalog, options);

  // Attach / apply Standard-extended published absolutes (permission-gated via options/active doc).
  if (evoActiveOnCar(car)) {
    const ext = resolveStandardExtendedBundle(car, options);
    base = assemble({
      configuration: base.configuration,
      metrics: base.metrics,
      speedBreakdown: base.speedBreakdown,
      disclosures: [
        ...base.disclosures,
        ...(ext.published?.available
          ? ['Standard-extended published reference attached as baseline context only — EVO tuned values are not overwritten.']
          : []),
      ],
      provider: base.provider,
      encoding: base.encoding,
      referencePackage: base.referencePackage ?? null,
      publishedGoldMaxReference: ext.published,
    });
  } else {
    base = applyStandardExtendedToStandardSnapshot(base, car, catalog, options);
  }

  return applyPerformanceCorrectionOverlay(base, car);
}
