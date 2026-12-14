/**
 * Versioned EVO reference schema, provider normalization, and source-compatible
 * bundle resolution. Stage A only — not imported by ConfigurationEditor,
 * resolveSavedBuild, Collection, Compare, or any production evaluator path.
 *
 * Raw provider JSON stays outside the public repo. This module accepts already-
 * loaded provider documents and emits normalized references with provenance.
 */
import {hasOperatorConfirmedA9Only} from './evo-a9-only-confirmation.js';

export const EVO_REFERENCE_SCHEMA_VERSION = 'garageledger-evo-reference-1';

/** Source category ids used by ASEC / A9Garage EVO catalogs. */
export const EVO_SOURCE_CATEGORIES = Object.freeze([
  'engine',
  'drivetrain',
  'nitroSys',
  'nitroGainSys',
  'specialPack',
]);

/**
 * Legacy `evo_parts.category` CHECK constraint values (db/001.sql).
 * Preserve until an explicit migration is approved.
 */
export const EVO_DB_CATEGORIES = Object.freeze([
  'engine',
  'transmission',
  'nitro',
  'nitro_gain',
  'special_pack',
]);

export const EVO_CATEGORY_TO_DB = Object.freeze({
  engine: 'engine',
  drivetrain: 'transmission',
  nitroSys: 'nitro',
  nitroGainSys: 'nitro_gain',
  specialPack: 'special_pack',
});

export const EVO_DB_TO_SOURCE_CATEGORY = Object.freeze({
  engine: 'engine',
  transmission: 'drivetrain',
  nitro: 'nitroSys',
  nitro_gain: 'nitroGainSys',
  special_pack: 'specialPack',
});

/** Primary-bar leaves consumed by the offline research evaluator. */
export const EVO_PRIMARY_EFFECT_KEYS = Object.freeze([
  'weight',
  'rank',
  'topSpeed.ground',
  'accel.ground',
  'handling.main',
  'nitro.basic',
]);

const CURVE_KEYS = new Set(['speedCoeff', 'accelTable', 'accelCurve']);

/** ASEC `{id}_evo.json` → stable GarageLedger car_id (cohort-aligned). */
export const ASEC_EVO_IDENTITY_BY_ID = Object.freeze({
  3: {car_id: 'chevrolet-camaro-lt', name: 'Chevrolet Camaro LT'},
  21: {car_id: 'ford-shelby-gt350r', name: 'Ford Shelby GT350R'},
  45: {car_id: 'bmw-3-0-csl-hommage', name: 'BMW 3.0 CSL Hommage'},
  63: {car_id: 'acura-2017-nsx', name: 'Acura 2017 NSX'},
  116: {car_id: 'italdesign-zerouno', name: 'Italdesign Zerouno'},
  130: {car_id: 'lamborghini-murcielago-lp-640-roadster', name: 'Lamborghini Murcielago LP 640 Roadster'},
  140: {car_id: 'ferrari-enzo-ferrari', name: 'Ferrari Enzo Ferrari'},
  185: {car_id: 'chevrolet-corvette-zr1', name: 'Chevrolet Corvette ZR1'},
  190: {car_id: 'mclaren-senna-gtr', name: 'McLaren Senna GTR'},
  234: {car_id: 'lamborghini-centenario', name: 'Lamborghini Centenario'},
  238: {car_id: 'w-motors-lykan-hypersport', name: 'W Motors Lykan Hypersport'},
  249: {car_id: 'ferrari-sf90-stradale', name: 'Ferrari SF90 Stradale'},
  256: {car_id: 'aston-martin-valkyrie', name: 'Aston Martin Valkyrie'},
  272: {car_id: 'bugatti-chiron', name: 'Bugatti Chiron'},
});

/** A9 Lab `evo_data` display name → stable car_id. */
export const A9_EVO_NAME_TO_IDENTITY = Object.freeze({
  'Acura 2017 NSX': {car_id: 'acura-2017-nsx', asec_id: 63},
  'Aston Martin Valkyrie': {car_id: 'aston-martin-valkyrie', asec_id: 256},
  'BMW 3.0 CSL Hommage': {car_id: 'bmw-3-0-csl-hommage', asec_id: 45},
  'Bugatti Chiron': {car_id: 'bugatti-chiron', asec_id: 272},
  'Chevrolet Camaro LT': {car_id: 'chevrolet-camaro-lt', asec_id: 3},
  'Chevrolet Corvette ZR1': {car_id: 'chevrolet-corvette-zr1', asec_id: 185},
  'Ferrari Enzo Ferrari': {car_id: 'ferrari-enzo-ferrari', asec_id: 140},
  'Ferrari SF90 Stradale': {car_id: 'ferrari-sf90-stradale', asec_id: 249},
  'Ford Shelby GT350R': {car_id: 'ford-shelby-gt350r', asec_id: 21},
  'Italdesign Zerouno': {car_id: 'italdesign-zerouno', asec_id: 116},
  'Lamborghini Centenario': {car_id: 'lamborghini-centenario', asec_id: 234},
  'Lamborghini Murcielago LP 640 Roadster': {car_id: 'lamborghini-murcielago-lp-640-roadster', asec_id: 130},
  'McLaren P1': {car_id: 'mclaren-p1', asec_id: 179},
  'McLaren Senna GTR': {car_id: 'mclaren-senna-gtr', asec_id: 190},
  'Mercedes-Benz C11': {car_id: 'mercedes-benz-c11', asec_id: 328},
  'Porsche 911 Carrera RS 3.8': {car_id: 'porsche-911-carrera-rs-3-8', asec_id: 14},
  'W Motors Lykan Hypersport': {car_id: 'w-motors-lykan-hypersport', asec_id: 238},
});

/** Cars whose ASEC cohort `evo_supported` is false while A9 publishes a full catalog. */
export const A9_ONLY_ELIGIBILITY_GATES = Object.freeze([
  {
    car_id: 'mclaren-p1',
    asec_id: 179,
    reason: 'A9 Lab catalog present; ASEC {id}_evo.json absent; cohort evo_supported false',
  },
  {
    car_id: 'porsche-911-carrera-rs-3-8',
    asec_id: 14,
    reason: 'A9 Lab catalog present; ASEC {id}_evo.json absent; cohort evo_supported false',
  },
  {
    car_id: 'mercedes-benz-c11',
    asec_id: 328,
    reason: 'A9 Lab catalog present; ASEC {id}_evo.json absent; cohort evo_supported false',
  },
]);

/** Named cross-source calculation splits that must never be blended. */
export const CROSS_SOURCE_SPLIT_NOTES = Object.freeze([
  {
    car_id: 'lamborghini-murcielago-lp-640-roadster',
    issue: 'stock_rank',
    detail: 'ASEC stock.rank 3934 vs A9 3792 (+142 on presets)',
  },
  {
    car_id: 'aston-martin-valkyrie',
    issue: 'overload_archetype_rank',
    detail: 'ASEC overload archetype rank -250 vs A9 -375 (+125 on overload presets)',
  },
  {
    car_id: 'bugatti-chiron',
    issue: 'lightweight_dt_and_nitro_gain',
    detail: 'Lightweight DT weight/rank and some nitro-gain basics disagree across sources',
  },
  {
    car_id: 'ferrari-sf90-stradale',
    issue: 'street_drag_tires_handling',
    detail: 'Street Drag Tires handling.main vs handling.steer leaf shape differs',
  },
]);

const AUTHORIZED_SOURCES = Object.freeze({
  asec_evo: {
    provider: 'asec',
    pattern: 'https://asec.tools/data/evo/{id}_evo.json',
    units: 'catalog-native (viewer combine; km/h ground speeds)',
  },
  a9_evo: {
    provider: 'a9garage',
    url: 'https://pub-17b83e02b03a4406bf13accc3041b480.r2.dev/api_evo.json',
    units: 'catalog-native (Lab evo_data; nested nitro often absolute)',
  },
});

function clone(value) {
  return value == null ? value : structuredClone(value);
}

function object(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (object(value)) {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
  }
  return value;
}

function equal(a, b) {
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}

function isStockPart(part) {
  if (!part || typeof part !== 'object') return false;
  if (part.type === 'stock') return true;
  return typeof part.id === 'string' && /_stock$/i.test(part.id);
}

/**
 * Classify a single effect key. Missing keys are not classified as zero.
 * Nested nitro and accel.air are preserved but not given invented coefficients.
 */
export function classifyEffectKey(key) {
  if (typeof key !== 'string' || !key) return 'unknown';
  if (EVO_PRIMARY_EFFECT_KEYS.includes(key)) return 'primary';
  if (CURVE_KEYS.has(key)) return 'drivetrain_curve';
  if (key === 'realAirBuff') return 'air_buff';
  if (key === 'accel.air') return 'unsupported_fold';
  if (key === 'topSpeed.air' || key === 'topSpeed.time' || key === 'handling.steer') return 'auxiliary_leaf';
  if (key.startsWith('nitro.') && key !== 'nitro.basic') return 'nested_nitro';
  if (key.includes('.')) return 'auxiliary_leaf';
  return 'unknown';
}

function analyzeEffects(effects) {
  const present = object(effects) ? effects : {};
  const classified = {};
  const unsupported = [];
  const primary = {};
  for (const [key, value] of Object.entries(present)) {
    const kind = classifyEffectKey(key);
    classified[key] = kind;
    if (kind === 'primary' && typeof value === 'number' && Number.isFinite(value)) {
      primary[key] = value;
    }
    if (kind === 'unsupported_fold' || kind === 'unknown') {
      unsupported.push({key, kind, note: kind === 'unsupported_fold'
        ? 'accel.air fold coefficient not published; do not invent'
        : 'unrecognized effect key retained raw'});
    }
    if (kind === 'nested_nitro') {
      unsupported.push({
        key,
        kind,
        note: 'nested nitro retained; A9 values may be absolute — do not treat missing as zero',
      });
    }
  }
  return {classified, primary, unsupported, raw: clone(present)};
}

function normalizePart(part, category, source) {
  const effects = analyzeEffects(part?.effects);
  return {
    id: String(part?.id ?? ''),
    category,
    source_category: category,
    db_category: EVO_CATEGORY_TO_DB[category],
    type: part?.type ?? null,
    name: part?.name ?? null,
    description: part?.description ?? null,
    stock: isStockPart(part),
    effects: effects.raw,
    effect_classification: effects.classified,
    primary_effects: effects.primary,
    unsupported_effects: effects.unsupported,
    costs: {
      ticket: part?.ticket ?? part?.cost?.ticket ?? null,
      eip: part?.eip ?? part?.cost?.eip ?? null,
      credits: part?.credits ?? part?.cost?.credits ?? null,
      raw: part?.cost ?? null,
    },
    prerequisites: part?.prerequisites ?? part?.requires ?? null,
    source,
    raw_part: clone(part),
  };
}

function normalizeArchetypes(archetypes) {
  if (!Array.isArray(archetypes)) return [];
  return archetypes.map((band) => ({
    id: band?.id ?? null,
    minWeight: band?.minWeight ?? null,
    maxWeight: band?.maxWeight ?? null,
    handling: band?.handling ?? null,
    rank: band?.rank ?? null,
    raw: clone(band),
  }));
}

function primaryStockSlice(stock) {
  if (!object(stock)) return null;
  return {
    weight: stock.weight ?? null,
    rank: stock.rank ?? null,
    topSpeed_ground: stock.topSpeed?.ground ?? null,
    accel_ground: stock.accel?.ground ?? null,
    handling_main: stock.handling?.main ?? null,
    nitro_basic: stock.nitro?.basic ?? null,
  };
}

function primaryBundleFingerprint(vehicle) {
  const parts = {};
  for (const category of EVO_SOURCE_CATEGORIES) {
    const list = vehicle.parts?.[category] ?? [];
    parts[category] = Object.fromEntries(
      list.map((part) => [part.id, {primary: part.primary_effects, stock: part.stock}]),
    );
  }
  return canonical({
    stock: primaryStockSlice(vehicle.stock),
    archetypes: (vehicle.archetypes ?? []).map((band) => ({
      id: band.id,
      minWeight: band.minWeight,
      maxWeight: band.maxWeight,
      handling: band.handling,
      rank: band.rank,
    })),
    parts,
  });
}

function fullBundleFingerprint(vehicle) {
  return canonical({
    stock: vehicle.stock,
    archetypes: vehicle.archetypes,
    parts: Object.fromEntries(
      EVO_SOURCE_CATEGORIES.map((category) => [
        category,
        (vehicle.parts?.[category] ?? []).map((part) => ({
          id: part.id,
          effects: part.effects,
          type: part.type,
        })),
      ]),
    ),
  });
}

/**
 * Normalize one ASEC `{id}_evo.json` document into a source bundle vehicle.
 */
export function normalizeAsecEvoDocument(doc, {asecId, acquiredAt = null, sourceUrl = null} = {}) {
  const id = Number(asecId);
  if (!Number.isInteger(id) || id <= 0) throw new Error('asecId required');
  const identity = ASEC_EVO_IDENTITY_BY_ID[id];
  if (!identity) throw new Error(`Unknown ASEC EVO identity for id ${id}`);
  if (!doc?.stock || !doc?.parts || !Array.isArray(doc.archetypes)) {
    throw new Error(`ASEC EVO document incomplete for id ${id}`);
  }

  const parts = {};
  for (const category of EVO_SOURCE_CATEGORIES) {
    const list = doc.parts[category];
    if (!Array.isArray(list)) throw new Error(`ASEC EVO missing parts.${category} for id ${id}`);
    parts[category] = list.map((part) => normalizePart(part, category, 'asec'));
  }

  return {
    schema: EVO_REFERENCE_SCHEMA_VERSION,
    car_id: identity.car_id,
    name: identity.name,
    source_name: doc.info?.name ?? identity.name,
    asec_id: id,
    provider: 'asec',
    eligibility: {
      source_supported: true,
      evidence: 'asec_{id}_evo.json present',
    },
    info: clone(doc.info ?? null),
    stock: clone(doc.stock),
    archetypes: normalizeArchetypes(doc.archetypes),
    parts,
    acquisition: {
      provider: 'asec',
      source_url: sourceUrl ?? AUTHORIZED_SOURCES.asec_evo.pattern.replace('{id}', String(id)),
      acquired_at: acquiredAt,
      units: AUTHORIZED_SOURCES.asec_evo.units,
      redistribution_authorized: false,
    },
    supported_metrics: {
      primary_bars: [...EVO_PRIMARY_EFFECT_KEYS],
      drivetrain_curves: true,
      nested_nitro: 'preserved_raw',
      accel_air_fold: false,
    },
  };
}

/**
 * Normalize one A9 Lab `evo_data[name]` entry.
 */
export function normalizeA9EvoDocument(doc, {displayName, acquiredAt = null, sourceUrl = null} = {}) {
  const identity = A9_EVO_NAME_TO_IDENTITY[displayName];
  if (!identity) throw new Error(`Unknown A9 EVO identity for name ${displayName}`);
  if (!doc?.stock || !doc?.parts || !Array.isArray(doc.archetypes)) {
    throw new Error(`A9 EVO document incomplete for ${displayName}`);
  }

  const parts = {};
  for (const category of EVO_SOURCE_CATEGORIES) {
    const list = doc.parts[category];
    if (!Array.isArray(list)) throw new Error(`A9 EVO missing parts.${category} for ${displayName}`);
    parts[category] = list.map((part) => normalizePart(part, category, 'a9garage'));
  }

  const a9Only = A9_ONLY_ELIGIBILITY_GATES.some((row) => row.car_id === identity.car_id);

  return {
    schema: EVO_REFERENCE_SCHEMA_VERSION,
    car_id: identity.car_id,
    name: ASEC_EVO_IDENTITY_BY_ID[identity.asec_id]?.name
      ?? displayName,
    source_name: doc.info?.name ?? displayName,
    asec_id: identity.asec_id,
    provider: 'a9garage',
    eligibility: {
      source_supported: true,
      evidence: a9Only
        ? 'a9_lab_evo_data only; ASEC evo file absent'
        : 'a9_lab_evo_data present',
      a9_only: a9Only,
    },
    info: clone(doc.info ?? null),
    stock: clone(doc.stock),
    archetypes: normalizeArchetypes(doc.archetypes),
    parts,
    acquisition: {
      provider: 'a9garage',
      source_url: sourceUrl ?? AUTHORIZED_SOURCES.a9_evo.url,
      acquired_at: acquiredAt,
      units: AUTHORIZED_SOURCES.a9_evo.units,
      redistribution_authorized: false,
      display_name: displayName,
    },
    supported_metrics: {
      primary_bars: [...EVO_PRIMARY_EFFECT_KEYS],
      drivetrain_curves: true,
      nested_nitro: 'preserved_raw_may_be_absolute',
      accel_air_fold: false,
    },
  };
}

/**
 * Build the Stage A acquisition document from normalized source vehicles.
 * Keeps ASEC and A9 bundles separate; never fabricates a blended catalog.
 */
export function buildEvoReferenceDocument({
  asecVehicles = [],
  a9Vehicles = [],
  acquiredAt = null,
  cachePolicy = 'off-repo raw cache; normalized private output',
} = {}) {
  const byCar = new Map();

  function ensure(carId) {
    if (!byCar.has(carId)) {
      byCar.set(carId, {
        car_id: carId,
        name: null,
        asec_id: null,
        bundles: {asec: null, a9garage: null},
        splits: CROSS_SOURCE_SPLIT_NOTES.filter((row) => row.car_id === carId),
      });
    }
    return byCar.get(carId);
  }

  for (const vehicle of asecVehicles) {
    const row = ensure(vehicle.car_id);
    row.name = vehicle.name;
    row.asec_id = vehicle.asec_id;
    row.bundles.asec = vehicle;
  }
  for (const vehicle of a9Vehicles) {
    const row = ensure(vehicle.car_id);
    row.name = row.name ?? vehicle.name;
    row.asec_id = row.asec_id ?? vehicle.asec_id;
    row.bundles.a9garage = vehicle;
  }

  const vehicles = [...byCar.values()]
    .sort((a, b) => a.car_id.localeCompare(b.car_id))
    .map((row) => ({
      ...row,
      compatibility: compareSourceBundles(row.bundles.asec, row.bundles.a9garage),
    }));

  return {
    schema: EVO_REFERENCE_SCHEMA_VERSION,
    acquired_at: acquiredAt ?? new Date().toISOString(),
    redistribution_authorized: false,
    reuse_authorized: false,
    cache_policy: cachePolicy,
    authorized_sources: AUTHORIZED_SOURCES,
    legacy_compatibility: {
      evo_parts: 'db category CHECK retained',
      evoParts: 'personal empty object semantics retained',
      'raw.evo': 'boolean historical flag; never overwritten by acquisition',
      evo_supported: 'cohort boolean retained; not auto-promoted from Lab-only catalogs',
    },
    coverage: {
      asec_count: asecVehicles.length,
      a9_count: a9Vehicles.length,
      vehicle_count: vehicles.length,
      a9_only_car_ids: A9_ONLY_ELIGIBILITY_GATES.map((row) => row.car_id),
      cross_source_split_car_ids: CROSS_SOURCE_SPLIT_NOTES.map((row) => row.car_id),
    },
    vehicles,
  };
}

export function compareSourceBundles(asecVehicle, a9Vehicle) {
  if (!asecVehicle && !a9Vehicle) {
    return {status: 'missing', primary_aligned: false, identical: false, reasons: ['no_bundles']};
  }
  if (!asecVehicle) {
    return {
      status: 'a9_only',
      primary_aligned: false,
      identical: false,
      reasons: ['asec_bundle_absent'],
    };
  }
  if (!a9Vehicle) {
    return {
      status: 'asec_only',
      primary_aligned: false,
      identical: false,
      reasons: ['a9_bundle_absent'],
    };
  }

  const identical = equal(fullBundleFingerprint(asecVehicle), fullBundleFingerprint(a9Vehicle));
  const primaryAligned = equal(primaryBundleFingerprint(asecVehicle), primaryBundleFingerprint(a9Vehicle));
  const reasons = [];
  if (!identical) reasons.push('full_effect_tree_differs');
  if (!primaryAligned) reasons.push('primary_calculation_bundle_differs');
  for (const note of CROSS_SOURCE_SPLIT_NOTES) {
    if (note.car_id === asecVehicle.car_id) reasons.push(`named_split:${note.issue}`);
  }

  const encodingOnly = primaryAligned && !identical
    ? summarizeEncodingOnlyDifferences(asecVehicle, a9Vehicle)
    : null;

  return {
    status: identical ? 'identical' : primaryAligned ? 'primary_aligned' : 'incompatible',
    primary_aligned: primaryAligned,
    identical,
    semantic_primary_compatible: primaryAligned === true,
    encoding_only_differences: encodingOnly,
    reasons,
  };
}

/**
 * Encoding-only difference classes observed on primary-aligned cars.
 * These do not change primary-bar fingerprints; full bundles stay separate.
 */
export const ENCODING_ONLY_DIFFERENCE_KINDS = Object.freeze([
  'nested_nitro',
  'drivetrain_curve',
  'air_buff',
  'auxiliary_leaf',
  'stock_accelTableMph',
  'unsupported_fold',
]);

function summarizeEncodingOnlyDifferences(asecVehicle, a9Vehicle) {
  const kinds = new Set();
  if (!equal(asecVehicle.stock?.accelTableMph, a9Vehicle.stock?.accelTableMph)) {
    kinds.add('stock_accelTableMph');
  }
  for (const category of EVO_SOURCE_CATEGORIES) {
    for (const aPart of asecVehicle.parts?.[category] ?? []) {
      const bPart = (a9Vehicle.parts?.[category] ?? []).find((part) => part.id === aPart.id);
      if (!bPart) continue;
      const aKeys = new Set(Object.keys(aPart.effects ?? {}));
      const bKeys = new Set(Object.keys(bPart.effects ?? {}));
      for (const key of new Set([...aKeys, ...bKeys])) {
        const aVal = aPart.effects?.[key];
        const bVal = bPart.effects?.[key];
        if (equal(aVal, bVal)) continue;
        const kind = classifyEffectKey(key);
        if (kind === 'primary') {
          kinds.add('unexpected_primary_divergence');
        } else if (kind === 'nested_nitro') kinds.add('nested_nitro');
        else if (kind === 'drivetrain_curve') kinds.add('drivetrain_curve');
        else if (kind === 'air_buff') kinds.add('air_buff');
        else if (kind === 'unsupported_fold') kinds.add('unsupported_fold');
        else kinds.add('auxiliary_leaf');
      }
    }
  }
  return {
    kinds: [...kinds].sort(),
    note: 'Primary bars align; keep full ASEC/A9 encodings separate and require explicit provider selection',
  };
}

/**
 * Per-vehicle A9-only reference policy. Default gated — not a blanket flag.
 * ASEC absence is not treated as definitive ineligibility; raw.evo is not proof.
 */
export const A9_ONLY_REFERENCE_POLICIES = Object.freeze({
  'mclaren-p1': {
    car_id: 'mclaren-p1',
    status: 'gated',
    a9_catalog_retained: true,
    positive_evidence: [
      'Full A9 Lab evo_data catalog with 29 parts and archetypes',
      'Published presets residual 0 vs Lab compute on primary bars (research #62)',
    ],
    blocking: [
      'ASEC {id}_evo.json absent (not definitive ineligibility alone)',
      'Cohort evo_supported false',
      'Personal raw.evo is not eligibility proof',
      'No operator vehicle-specific baseline reconciliation yet',
    ],
    allow_reference_selection: false,
  },
  'porsche-911-carrera-rs-3-8': {
    car_id: 'porsche-911-carrera-rs-3-8',
    status: 'gated',
    a9_catalog_retained: true,
    positive_evidence: [
      'Full A9 Lab evo_data catalog with 29 parts and archetypes',
      'Published max_rank preset 2939 equals recorded personal manualRank 2939 (headline only)',
      'Preset primary-bar residual 0 vs Lab compute (research #62)',
    ],
    blocking: [
      'ASEC {id}_evo.json absent (not definitive ineligibility alone)',
      'Cohort evo_supported false',
      'manualRank/raw.evo are not equipped-part or eligibility proof',
      'No operator vehicle-specific baseline reconciliation yet',
    ],
    allow_reference_selection: false,
  },
  'mercedes-benz-c11': {
    car_id: 'mercedes-benz-c11',
    status: 'gated',
    a9_catalog_retained: true,
    positive_evidence: [
      'Full A9 Lab evo_data catalog with 29 parts and archetypes',
      'Steer leaf skip preserves rank 4956 (research #62)',
    ],
    blocking: [
      'ASEC {id}_evo.json absent (not definitive ineligibility alone)',
      'Cohort evo_supported false',
      'Not in personal EVO cohort',
      'No operator vehicle-specific baseline reconciliation yet',
    ],
    allow_reference_selection: false,
  },
});

export function getA9OnlyReferencePolicy(carId) {
  return A9_ONLY_REFERENCE_POLICIES[carId] ?? null;
}

function a9OnlySelectionPermitted(carId, confirmationSource) {
  const policy = getA9OnlyReferencePolicy(carId);
  if (!policy || policy.allow_reference_selection === true) return true;
  return hasOperatorConfirmedA9Only(confirmationSource);
}

/**
 * Explicit vehicle-specific EVO reference selection — independent of
 * calculated/imported/manual and of Standard/EVO active mode.
 * Never silently overrides merged_strict or auto-switches providers.
 * A9-only cars stay gated until `eligibility` is an explicit operator confirmation.
 */
export function createEvoReferenceSelection({
  carId,
  provider,
  mode = 'explicit',
  releaseId = null,
  version = null,
  asecId = null,
  semanticPrimaryCompatible = false,
  eligibility = null,
} = {}) {
  if (typeof carId !== 'string' || !carId) throw new Error('carId required');
  if (provider !== 'asec' && provider !== 'a9garage') {
    throw new Error('provider must be asec or a9garage');
  }
  switch (mode) {
    case 'explicit':
    case 'asec_only':
    case 'a9_only':
    case 'merged_strict':
      break;
    default: {
      const unsupported = mode;
      throw new Error(`unsupported reference selection mode: ${unsupported}`);
    }
  }
  const a9Policy = getA9OnlyReferencePolicy(carId);
  // Per-vehicle gate applies until policy allows selection or this car is explicitly confirmed.
  // raw.evo is not confirmation. Global allow_reference_selection stays false.
  if (a9Policy && !a9OnlySelectionPermitted(carId, eligibility)) {
    return {
      ok: false,
      reason: 'a9_only_vehicle_policy_gated',
      policy: a9Policy,
      selection: null,
    };
  }
  return {
    ok: true,
    reason: null,
    policy: a9Policy,
    selection: {
      schema: EVO_REFERENCE_SCHEMA_VERSION,
      car_id: carId,
      asec_id: asecId,
      provider,
      mode,
      release_id: releaseId,
      version,
      semantic_primary_compatible: semanticPrimaryCompatible === true,
      selected_at: new Date().toISOString(),
      note: 'Independent of performance-source and Standard/EVO active mode',
    },
  };
}

/**
 * Resolve a persisted selection against a Stage A vehicle row.
 * Does not fabricate hybrids; does not auto-switch providers.
 */
export function resolveSelectedEvoReference(vehicleRow, selection, options = {}) {
  if (!selection?.provider) {
    return {status: 'missing_selection', bundle: null, compatibility: vehicleRow?.compatibility ?? null};
  }
  const carId = vehicleRow?.car_id ?? selection.car_id;
  const a9Policy = getA9OnlyReferencePolicy(carId);
  const confirmation = options?.eligibility ?? options?.evoConfiguration ?? null;
  if (a9Policy && !a9OnlySelectionPermitted(carId, confirmation)) {
    return {
      status: 'a9_only_vehicle_policy_gated',
      bundle: null,
      retained_a9_catalog: vehicleRow?.bundles?.a9garage ?? null,
      policy: a9Policy,
      compatibility: vehicleRow?.compatibility ?? null,
      note: 'A9 catalog retained for investigation; selection not enabled for any mode',
    };
  }
  const mode = selection.mode === 'merged_strict' ? 'merged_strict'
    : selection.provider === 'asec' ? 'asec_only'
      : 'a9_only';
  if (selection.mode === 'merged_strict') {
    const resolved = resolveEvoBundle(vehicleRow, 'merged_strict');
    if (resolved.status !== 'ok') {
      return {
        status: 'merged_strict_unavailable',
        bundle: null,
        compatibility: vehicleRow?.compatibility ?? null,
        note: 'merged_strict not silently overridden; choose asec_only or a9_only explicitly',
      };
    }
    if (selection.provider && resolved.bundle?.provider !== selection.provider) {
      return {
        status: 'provider_mismatch',
        bundle: null,
        compatibility: vehicleRow?.compatibility ?? null,
        note: 'merged_strict resolved encoding does not match requested provider; do not auto-switch',
      };
    }
    return {
      status: 'ok',
      bundle: resolved.bundle,
      compatibility: vehicleRow?.compatibility ?? null,
      mode: 'merged_strict',
    };
  }
  const resolved = resolveEvoBundle(vehicleRow, mode);
  if (resolved.status !== 'ok') {
    return {
      status: 'unavailable',
      bundle: null,
      compatibility: vehicleRow?.compatibility ?? null,
    };
  }
  if (resolved.bundle.provider !== selection.provider) {
    return {
      status: 'provider_mismatch',
      bundle: null,
      compatibility: vehicleRow?.compatibility ?? null,
    };
  }
  return {
    status: 'ok',
    bundle: resolved.bundle,
    compatibility: vehicleRow?.compatibility ?? null,
    mode,
    semantic_primary_compatible: vehicleRow?.compatibility?.semantic_primary_compatible === true,
  };
}

/**
 * Resolve which bundle may be used for calculation under an explicit mode.
 * merged_strict never fabricates a hybrid of ASEC + A9 fields.
 */
export function resolveEvoBundle(vehicleRow, mode = 'merged_strict') {
  const bundles = vehicleRow?.bundles ?? {};
  switch (mode) {
    case 'asec_only':
      return {
        mode,
        status: bundles.asec ? 'ok' : 'unavailable',
        bundle: bundles.asec ?? null,
        alternate: bundles.a9garage ?? null,
        combined: null,
      };
    case 'a9_only':
      return {
        mode,
        status: bundles.a9garage ? 'ok' : 'unavailable',
        bundle: bundles.a9garage ?? null,
        alternate: bundles.asec ?? null,
        combined: null,
      };
    case 'merged_strict': {
      const compatibility = vehicleRow?.compatibility
        ?? compareSourceBundles(bundles.asec, bundles.a9garage);
      if (compatibility.status === 'identical' && bundles.asec) {
        return {
          mode,
          status: 'ok',
          bundle: bundles.asec,
          alternate: bundles.a9garage,
          combined: bundles.asec,
          note: 'identical bundles; using ASEC encoding without field-wise merge',
        };
      }
      if (compatibility.status === 'asec_only') {
        return {
          mode,
          status: 'ok',
          bundle: bundles.asec,
          alternate: null,
          combined: bundles.asec,
        };
      }
      if (compatibility.status === 'a9_only') {
        return {
          mode,
          status: 'ok',
          bundle: bundles.a9garage,
          alternate: null,
          combined: bundles.a9garage,
        };
      }
      return {
        mode,
        status: 'incompatible',
        bundle: null,
        alternate: null,
        combined: null,
        asec: bundles.asec ?? null,
        a9garage: bundles.a9garage ?? null,
        compatibility,
        note: 'unresolved incompatible bundles must not produce a fabricated combined result',
      };
    }
    default: {
      const unsupported = mode;
      throw new Error(`unsupported EVO bundle mode: ${unsupported}`);
    }
  }
}

/**
 * Eligibility reconciliation. Distinguishes source support, retained catalog
 * capability, imported personal flag, unresolved conflict, and missing coverage.
 * Never promotes personal raw.evo to confirmed catalog capability.
 */
export function reconcileEligibility({
  carId,
  cohortEvoSupported = null,
  hasAsecEvoBundle = false,
  hasA9EvoBundle = false,
  personalRawEvo = null,
} = {}) {
  const gate = A9_ONLY_ELIGIBILITY_GATES.find((row) => row.car_id === carId) ?? null;
  const sourceSupported = {
    asec: hasAsecEvoBundle === true,
    a9garage: hasA9EvoBundle === true,
  };
  const retainedCatalogCapability = cohortEvoSupported === true;
  const importedPersonalFlag = personalRawEvo === true || personalRawEvo === 'true';

  let status = 'missing_source_coverage';
  let conflict = null;

  if (sourceSupported.asec || sourceSupported.a9garage) {
    if (gate && importedPersonalFlag && retainedCatalogCapability === false) {
      status = 'unresolved_conflict';
      conflict = {
        kind: 'personal_flag_vs_cohort_false_with_a9_only_catalog',
        detail: gate.reason,
      };
    } else if (gate && retainedCatalogCapability === false) {
      status = 'source_supported_a9_only_catalog_capability_false';
      conflict = {
        kind: 'eligibility_gate',
        detail: gate.reason,
      };
    } else if (retainedCatalogCapability && sourceSupported.asec) {
      status = 'source_supported_and_catalog_capable';
    } else if (sourceSupported.asec) {
      status = 'source_supported_asec';
    } else {
      status = 'source_supported_a9_only';
    }
  } else if (importedPersonalFlag) {
    status = 'personal_flag_without_source_catalog';
  }

  return {
    car_id: carId,
    status,
    source_supported: sourceSupported,
    retained_catalog_capability: retainedCatalogCapability,
    imported_personal_evo_flag: importedPersonalFlag,
    unresolved_conflict: conflict,
    missing_source_coverage: !sourceSupported.asec && !sourceSupported.a9garage,
    policy: {
      do_not_promote_personal_flag_to_catalog_capability: true,
      do_not_overwrite_raw_evo: true,
      a9_only_requires_operator_policy: gate != null,
    },
  };
}

/**
 * Convert a normalized vehicle bundle into legacy `evo_parts` row shapes for
 * disposable persistence tests. Does not write PostgreSQL.
 */
export function toLegacyEvoPartsRows(vehicle, {releaseId = null} = {}) {
  if (!vehicle?.parts) return [];
  const rows = [];
  for (const category of EVO_SOURCE_CATEGORIES) {
    for (const part of vehicle.parts[category] ?? []) {
      rows.push({
        release_id: releaseId,
        car_id: vehicle.car_id,
        part_id: `${vehicle.provider}:${category}:${part.id}`,
        category: part.db_category,
        name: part.name ?? part.id,
        effects: part.effects ?? {},
        raw: {
          schema: EVO_REFERENCE_SCHEMA_VERSION,
          source_category: category,
          source_part_id: part.id,
          provider: vehicle.provider,
          stock: part.stock,
          effect_classification: part.effect_classification,
          unsupported_effects: part.unsupported_effects,
          costs: part.costs,
          prerequisites: part.prerequisites,
          type: part.type,
        },
      });
    }
  }
  return rows;
}

export function serializeEvoReferenceDocument(doc) {
  return `${JSON.stringify(canonical(doc), null, 2)}\n`;
}

export function parseEvoReferenceDocument(text) {
  const doc = typeof text === 'string' ? JSON.parse(text) : text;
  if (doc?.schema !== EVO_REFERENCE_SCHEMA_VERSION) {
    throw new Error(`Unsupported EVO reference schema: ${doc?.schema}`);
  }
  return doc;
}

export function acquisitionCoverageMatrix(doc) {
  const rows = (doc.vehicles ?? []).map((vehicle) => {
    const resolved = resolveEvoBundle(vehicle, 'merged_strict');
    return {
      car_id: vehicle.car_id,
      asec_id: vehicle.asec_id,
      asec: vehicle.bundles.asec != null,
      a9garage: vehicle.bundles.a9garage != null,
      compatibility: vehicle.compatibility?.status ?? null,
      primary_aligned: vehicle.compatibility?.primary_aligned === true,
      merged_strict: resolved.status,
      named_splits: (vehicle.splits ?? []).map((split) => split.issue),
    };
  });
  return {
    schema: EVO_REFERENCE_SCHEMA_VERSION,
    asec_expected: Object.keys(ASEC_EVO_IDENTITY_BY_ID).length,
    a9_expected: Object.keys(A9_EVO_NAME_TO_IDENTITY).length,
    rows,
  };
}

export function sourceConflictMatrix(doc) {
  return {
    schema: EVO_REFERENCE_SCHEMA_VERSION,
    named_splits: CROSS_SOURCE_SPLIT_NOTES,
    a9_only_gates: A9_ONLY_ELIGIBILITY_GATES,
    vehicles: (doc.vehicles ?? [])
      .filter((vehicle) => vehicle.compatibility && vehicle.compatibility.status !== 'identical')
      .map((vehicle) => ({
        car_id: vehicle.car_id,
        status: vehicle.compatibility.status,
        reasons: vehicle.compatibility.reasons,
        splits: vehicle.splits,
      })),
  };
}
