/**
 * garageledger-standard-extended-1 — schema validation, provider selection,
 * and package-compatibility helpers for Standard published air / nitro-mode
 * absolute speeds. Does not load private recovered artifacts.
 */

export const STANDARD_EXTENDED_SCHEMA = 'garageledger-standard-extended-1';

export const STANDARD_EXTENDED_METRICS = Object.freeze([
  'maximum_air',
  'normal_nitro',
  'triple_tap_nitro',
  'perfect_nitro',
  'shockwave',
]);

/** Snapshot nitro mode key ↔ standard-extended metric key. */
export const NITRO_MODE_TO_EXTENDED = Object.freeze({
  nitro: 'normal_nitro',
  explosive: 'triple_tap_nitro',
  perfect: 'perfect_nitro',
  shock: 'shockwave',
});

export const EXTENDED_TO_NITRO_MODE = Object.freeze({
  normal_nitro: 'nitro',
  triple_tap_nitro: 'explosive',
  perfect_nitro: 'perfect',
  shockwave: 'shock',
});

const KMH_PER_MPH = 1.609344;

function object(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function finite(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

export function kmhToMph(kmh) {
  return finite(kmh) ? kmh / KMH_PER_MPH : null;
}

export function mphToKmh(mph) {
  return finite(mph) ? Math.round(mph * KMH_PER_MPH * 10) / 10 : null;
}

/**
 * @param {unknown} doc
 * @returns {{ok: boolean, errors: string[]}}
 */
export function validateStandardExtendedDocument(doc) {
  const errors = [];
  if (!object(doc)) {
    return {ok: false, errors: ['document must be an object']};
  }
  if (doc.schema !== STANDARD_EXTENDED_SCHEMA) {
    errors.push(`schema must be ${STANDARD_EXTENDED_SCHEMA}`);
  }
  if (!Array.isArray(doc.vehicles)) {
    errors.push('vehicles must be an array');
  } else {
    for (const [i, vehicle] of doc.vehicles.entries()) {
      if (!object(vehicle) || typeof vehicle.car_id !== 'string' || !vehicle.car_id) {
        errors.push(`vehicles[${i}] requires car_id`);
        continue;
      }
      if (!object(vehicle.providers)) {
        errors.push(`vehicles[${i}] requires providers object`);
      }
    }
  }
  return {ok: errors.length === 0, errors};
}

function normalizeMetric(raw) {
  if (!object(raw)) {
    return {availability: 'missing_field', value_kmh: null, is_zero: false};
  }
  const availability = typeof raw.availability === 'string' ? raw.availability : 'missing_field';
  const value_kmh = finite(raw.value_kmh) ? raw.value_kmh : null;
  return {
    availability,
    value_kmh: availability === 'numeric' ? value_kmh : null,
    is_zero: availability === 'numeric' && value_kmh === 0,
    source_native_kmh: raw.source_native_kmh ?? raw.value_kmh ?? null,
  };
}

function normalizeProviderBundle(raw, providerKey) {
  if (!object(raw)) return null;
  const metrics = {};
  for (const key of STANDARD_EXTENDED_METRICS) {
    metrics[key] = normalizeMetric(raw.metrics?.[key]);
  }
  return {
    provider: raw.provider || providerKey,
    provider_car_id: raw.provider_car_id ?? null,
    asec_id: raw.asec_id ?? null,
    source_fingerprint: raw.source_fingerprint ?? null,
    published_package_context: raw.published_package_context ?? 'gold_max_published_reference',
    source_native_units: raw.source_native_units ?? 'km/h',
    gold_max_ground_kmh: finite(raw.gold_max_ground_kmh) ? raw.gold_max_ground_kmh : null,
    stock_ground_kmh: finite(raw.stock_ground_kmh) ? raw.stock_ground_kmh : null,
    metrics,
    package_compatibility: object(raw.package_compatibility) ? {...raw.package_compatibility} : null,
  };
}

/**
 * @param {object} doc validated document
 * @returns {object} normalized doc with byCarId Map
 */
export function normalizeStandardExtendedDocument(doc) {
  const check = validateStandardExtendedDocument(doc);
  if (!check.ok) {
    throw new Error(`Invalid standard-extended document: ${check.errors.join('; ')}`);
  }
  const byCarId = new Map();
  for (const vehicle of doc.vehicles) {
    const providers = {
      a9garage: normalizeProviderBundle(vehicle.providers?.a9garage, 'a9garage'),
      asec: normalizeProviderBundle(vehicle.providers?.asec, 'asec'),
    };
    const conflict_metadata = object(vehicle.conflict_metadata)
      ? {
        disagree_count: Number(vehicle.conflict_metadata.disagree_count) || 0,
        conflicts: Array.isArray(vehicle.conflict_metadata.conflicts)
          ? vehicle.conflict_metadata.conflicts.map((c) => ({...c}))
          : [],
      }
      : compareProviderMetrics(providers.a9garage, providers.asec);
    byCarId.set(vehicle.car_id, {
      car_id: vehicle.car_id,
      display_name: vehicle.display_name ?? vehicle.car_id,
      evo_supported: vehicle.evo_supported === true,
      providers,
      conflict_metadata,
    });
  }
  return {
    schema: doc.schema,
    kind: doc.kind ?? null,
    release_id: doc.release_id ?? null,
    acquired_at: doc.acquired_at ?? null,
    reuse_authorized: doc.reuse_authorized === true,
    reuse_attested: doc.reuse_attested === true,
    redistribution_authorized: doc.redistribution_authorized === true,
    published_package_context: doc.published_package_context ?? 'gold_max_published_reference',
    source_native_units: doc.source_native_units ?? 'km/h',
    coverage_note: doc.coverage_note ?? null,
    vehicles: [...byCarId.values()],
    byCarId,
  };
}

export function lookupStandardExtendedVehicle(normalized, carId) {
  if (!normalized?.byCarId || typeof carId !== 'string') return null;
  return normalized.byCarId.get(carId) ?? null;
}

export function metricKmh(bundle, metricKey) {
  const m = bundle?.metrics?.[metricKey];
  if (!m || m.availability !== 'numeric' || !finite(m.value_kmh)) return null;
  return m.value_kmh;
}

export function metricMph(bundle, metricKey) {
  return kmhToMph(metricKmh(bundle, metricKey));
}

/**
 * Whether published nitro absolutes are compatible with using gold-max ground
 * as a boost baseline (normal nitro should exceed gold-max ground).
 */
export function packageCompatibleForBoost(bundle) {
  if (!bundle) return false;
  if (bundle.package_compatibility?.status === 'anomalous_vs_gold_max_ground') return false;
  const normal = metricKmh(bundle, 'normal_nitro');
  const gold = bundle.gold_max_ground_kmh;
  if (!finite(normal) || !finite(gold)) return false;
  return normal > gold + 0.05;
}

export function compareProviderMetrics(a9, asec) {
  const conflicts = [];
  const agreements = [];
  for (const key of STANDARD_EXTENDED_METRICS) {
    const A = a9?.metrics?.[key];
    const B = asec?.metrics?.[key];
    const aNum = A?.availability === 'numeric' && finite(A.value_kmh);
    const bNum = B?.availability === 'numeric' && finite(B.value_kmh);
    if (aNum && bNum) {
      if (A.value_kmh === B.value_kmh) agreements.push({metric: key, value_kmh: A.value_kmh});
      else {
        conflicts.push({
          metric: key,
          kind: 'genuine_provider_disagreement',
          a9garage_kmh: A.value_kmh,
          asec_kmh: B.value_kmh,
          delta_kmh: +(A.value_kmh - B.value_kmh).toFixed(3),
        });
      }
    } else if (aNum && !bNum) {
      conflicts.push({metric: key, kind: 'asec_missing_or_unavailable'});
    } else if (!aNum && bNum) {
      conflicts.push({metric: key, kind: 'a9garage_missing_or_unavailable'});
    }
  }
  return {
    agreements,
    conflicts,
    disagree_count: conflicts.filter((c) => c.kind === 'genuine_provider_disagreement').length,
  };
}

/**
 * @param {object|null} vehicle
 * @param {{preferredProvider?: 'asec'|'a9garage'|null, agreementMode?: 'prefer_saved'|'strict_agreement'}} [options]
 */
export function selectStandardExtendedProviderBundle(vehicle, {
  preferredProvider = null,
  agreementMode = 'prefer_saved',
} = {}) {
  if (!vehicle) return null;
  const a9 = vehicle.providers?.a9garage ?? null;
  const asec = vehicle.providers?.asec ?? null;
  const preferred = preferredProvider === 'asec' || preferredProvider === 'a9garage'
    ? preferredProvider
    : (a9 ? 'a9garage' : asec ? 'asec' : null);
  if (!preferred) return null;

  if (agreementMode === 'strict_agreement') {
    const cmp = vehicle.conflict_metadata?.disagree_count != null
      ? vehicle.conflict_metadata
      : compareProviderMetrics(a9, asec);
    if ((cmp.disagree_count || 0) > 0) {
      const base = preferred === 'asec' ? asec : a9;
      if (!base) return null;
      const withheldMetrics = {};
      for (const key of STANDARD_EXTENDED_METRICS) {
        withheldMetrics[key] = {availability: 'withheld_disagreement', value_kmh: null, is_zero: false};
      }
      return {
        ...base,
        metrics: withheldMetrics,
        withheld_due_to_disagreement: true,
        preferred_provider: preferred,
        agreement_mode: agreementMode,
      };
    }
  }

  const bundle = preferred === 'asec' ? asec : a9;
  if (!bundle) {
    return (preferred === 'asec' ? a9 : asec)
      ? null // missing preferred — do not silently fall back
      : null;
  }
  return {
    ...bundle,
    withheld_due_to_disagreement: false,
    preferred_provider: preferred,
    agreement_mode: agreementMode,
  };
}

/**
 * Build a frozen published gold-max reference section for a snapshot.
 */
export function buildPublishedGoldMaxReferenceSection(bundle, {
  provider = null,
  releaseId = null,
  carId = null,
  withheldDueToDisagreement = false,
} = {}) {
  if (!bundle) {
    return Object.freeze({
      available: false,
      provider: provider ?? null,
      releaseId: releaseId ?? null,
      carId: carId ?? null,
      packageContext: 'gold_max_published_reference',
      provenance: 'standard_extended_unavailable',
      maximumAirSpeedMph: null,
      maximumAirSpeedKmh: null,
      nitroModes: Object.freeze(
        Object.entries(EXTENDED_TO_NITRO_MODE).map(([ext, mode]) => Object.freeze({
          mode,
          extendedKey: ext,
          absoluteMph: null,
          absoluteKmh: null,
          availability: 'unavailable',
        })),
      ),
      boostCompatible: false,
      withheldDueToDisagreement,
      note: 'No Standard-extended published reference for this vehicle',
    });
  }

  const airKmh = metricKmh(bundle, 'maximum_air');
  const nitroModes = Object.entries(EXTENDED_TO_NITRO_MODE).map(([ext, mode]) => {
    const kmh = metricKmh(bundle, ext);
    const availability = bundle.metrics?.[ext]?.availability === 'numeric' && finite(kmh)
      ? 'reference_only'
      : (bundle.metrics?.[ext]?.availability === 'dashed_unavailable'
        ? 'unavailable'
        : (bundle.withheld_due_to_disagreement ? 'unavailable' : 'unavailable'));
    return Object.freeze({
      mode,
      extendedKey: ext,
      absoluteMph: kmhToMph(kmh),
      absoluteKmh: kmh,
      availability: withheldDueToDisagreement || bundle.withheld_due_to_disagreement
        ? 'unavailable'
        : availability,
      note: bundle.metrics?.[ext]?.availability === 'dashed_unavailable'
        ? 'Provider published dash — unavailable'
        : (withheldDueToDisagreement || bundle.withheld_due_to_disagreement
          ? 'Withheld — providers disagree'
          : null),
    });
  });

  const anyNumeric = finite(airKmh) || nitroModes.some((r) => finite(r.absoluteKmh));
  return Object.freeze({
    available: anyNumeric && !withheldDueToDisagreement && !bundle.withheld_due_to_disagreement,
    provider: bundle.provider ?? provider,
    releaseId: releaseId ?? null,
    carId: carId ?? null,
    packageContext: bundle.published_package_context ?? 'gold_max_published_reference',
    provenance: 'standard_extended_published_absolute',
    sourceFingerprint: bundle.source_fingerprint ?? null,
    goldMaxGroundKmh: bundle.gold_max_ground_kmh ?? null,
    stockGroundKmh: bundle.stock_ground_kmh ?? null,
    maximumAirSpeedMph: kmhToMph(airKmh),
    maximumAirSpeedKmh: airKmh,
    maximumAirAvailability: finite(airKmh) ? 'reference_only' : 'unavailable',
    nitroModes: Object.freeze(nitroModes),
    boostCompatible: packageCompatibleForBoost(bundle),
    withheldDueToDisagreement: !!(withheldDueToDisagreement || bundle.withheld_due_to_disagreement),
    note: 'Provider-published gold-max-class absolute speeds (km/h native). Not installed/partial performance. No Lab formula applied.',
  });
}
