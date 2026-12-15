/**
 * Per-metric performance corrections (Option C).
 * Explicit overrides only — never force whole-vehicle Manual mode.
 * Bound to a configuration fingerprint; mismatched entries are retained but not applied.
 */
import {replaceOwnershipRaw} from './blueprint-inventory.js';
import {evoActiveOnCar} from './saved-build-resolution.js';

export const PERF_CORRECTIONS_SCHEMA = 'garageledger-perf-corrections-1';

/** Allowlisted correction metric keys (canonical). */
export const PERF_CORRECTION_METRICS = Object.freeze([
  'ground_top_speed',
  'maximum_air_speed',
  'corrected_real_air',
  'nitro_mode_nitro',
  'nitro_mode_explosive',
  'nitro_mode_perfect',
  'nitro_mode_shock',
  'ground_acceleration',
  'air_acceleration',
  'handling',
  'steering',
  'nitro_basic',
  'weight',
  'rank',
]);

export const PERF_CORRECTION_SOURCES = Object.freeze(['manual_entry', 'provider_guidance']);

const SPEED_KEYS = new Set([
  'ground_top_speed', 'maximum_air_speed', 'corrected_real_air',
  'nitro_mode_nitro', 'nitro_mode_explosive', 'nitro_mode_perfect', 'nitro_mode_shock',
]);

function clone(value) {
  return JSON.parse(JSON.stringify(value ?? null));
}

function finite(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function stableStringify(value) {
  if (value == null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
}

/** Simple non-crypto fingerprint for configuration binding. */
export function configurationFingerprint(car) {
  const parts = car?.parts && typeof car.parts === 'object' ? car.parts : {};
  const evo = car?.evo_configuration && typeof car.evo_configuration === 'object'
    ? {
      active_mode: car.evo_configuration.active_mode ?? null,
      equipped: car.evo_configuration.equipped ?? null,
      reference_selection: car.evo_configuration.reference_selection ?? null,
      unlock: car.evo_configuration.unlock ?? null,
    }
    : null;
  const payload = {
    carId: car?.raw?.carId ?? null,
    star: car?.raw?.star ?? null,
    active_evo: evoActiveOnCar(car) === true,
    parts,
    evo,
  };
  return stableStringify(payload);
}

export function readPerformanceCorrections(car) {
  const raw = car?.raw?.performance_corrections;
  if (!raw || typeof raw !== 'object' || raw.schema !== PERF_CORRECTIONS_SCHEMA) {
    return Object.freeze({schema: PERF_CORRECTIONS_SCHEMA, entries: Object.freeze({})});
  }
  const entries = {};
  for (const key of PERF_CORRECTION_METRICS) {
    const row = raw.entries?.[key];
    if (!row || typeof row !== 'object') continue;
    if (!finite(row.value)) continue;
    if (!PERF_CORRECTION_SOURCES.includes(row.source)) continue;
    entries[key] = Object.freeze({
      value: row.value,
      unit: typeof row.unit === 'string' ? row.unit : (SPEED_KEYS.has(key) ? 'mph' : 'scalar'),
      source: row.source,
      provider: row.provider === 'asec' || row.provider === 'a9garage' ? row.provider : null,
      configuration_fingerprint: typeof row.configuration_fingerprint === 'string'
        ? row.configuration_fingerprint
        : null,
      recorded_at: typeof row.recorded_at === 'string' ? row.recorded_at : null,
      note: typeof row.note === 'string' ? row.note : null,
    });
  }
  return Object.freeze({schema: PERF_CORRECTIONS_SCHEMA, entries: Object.freeze(entries)});
}

/**
 * Active corrections for the car's current configuration fingerprint.
 * Stale (mismatched fingerprint) entries are omitted from applied set.
 */
export function activePerformanceCorrections(car) {
  const store = readPerformanceCorrections(car);
  const fp = configurationFingerprint(car);
  const active = {};
  const stale = {};
  for (const [key, row] of Object.entries(store.entries)) {
    // Missing fingerprint cannot bind to the current configuration — treat as stale.
    if (row.configuration_fingerprint != null && row.configuration_fingerprint === fp) {
      active[key] = row;
    } else {
      stale[key] = row;
    }
  }
  return Object.freeze({
    fingerprint: fp,
    active: Object.freeze(active),
    stale: Object.freeze(stale),
  });
}

export function setPerformanceCorrection(carRaw, metricKey, {
  value,
  source = 'manual_entry',
  provider = null,
  configuration_fingerprint,
  note = null,
  recorded_at = new Date().toISOString(),
} = {}) {
  if (!PERF_CORRECTION_METRICS.includes(metricKey)) {
    throw new Error(`Unsupported correction metric: ${metricKey}`);
  }
  if (!finite(value)) throw new Error('Correction value must be a finite number');
  if (!PERF_CORRECTION_SOURCES.includes(source)) throw new Error('Invalid correction source');
  const next = clone(carRaw) || {};
  const prev = readPerformanceCorrections({raw: next});
  const entries = {...prev.entries};
  entries[metricKey] = {
    value,
    unit: SPEED_KEYS.has(metricKey) ? 'mph' : 'scalar',
    source,
    provider: provider === 'asec' || provider === 'a9garage' ? provider : null,
    configuration_fingerprint: configuration_fingerprint ?? null,
    recorded_at,
    note: typeof note === 'string' ? note : null,
  };
  next.performance_corrections = {
    schema: PERF_CORRECTIONS_SCHEMA,
    entries,
  };
  return next;
}

export function resetPerformanceCorrection(carRaw, metricKey) {
  if (!PERF_CORRECTION_METRICS.includes(metricKey)) {
    throw new Error(`Unsupported correction metric: ${metricKey}`);
  }
  const next = clone(carRaw) || {};
  const prev = readPerformanceCorrections({raw: next});
  if (!prev.entries[metricKey]) return next;
  const entries = {...prev.entries};
  delete entries[metricKey];
  if (Object.keys(entries).length === 0) {
    delete next.performance_corrections;
  } else {
    next.performance_corrections = {schema: PERF_CORRECTIONS_SCHEMA, entries};
  }
  return next;
}

export function isSpeedCorrectionMetric(metricKey) {
  return SPEED_KEYS.has(metricKey);
}

/**
 * Build the next car.raw from a correction draft.
 * Blank text drops an active correction and resumes automatic resolution.
 * Stale entries stay unless `reset` is set. Never writes performance_source.
 *
 * @param {object} car
 * @param {Record<string, {text?: string, value?: number, source?: string, provider?: string|null, note?: string|null, reset?: boolean}>} draft
 */
export function buildCorrectionRaw(car, draft, {recorded_at = new Date().toISOString()} = {}) {
  let raw = clone(car?.raw) || {};
  const fingerprint = configurationFingerprint(car);
  const active = activePerformanceCorrections({...car, raw}).active;
  for (const key of PERF_CORRECTION_METRICS) {
    const row = draft?.[key];
    if (!row) continue;
    const text = String(row.text ?? '').trim();
    if (row.reset === true || text === '') {
      if (row.reset === true || active[key]) raw = resetPerformanceCorrection(raw, key);
      continue;
    }
    const value = finite(row.value) ? row.value : Number(text);
    if (!finite(value)) throw new Error(`Enter a finite number for ${key}`);
    raw = setPerformanceCorrection(raw, key, {
      value,
      source: row.source || 'manual_entry',
      provider: row.provider ?? null,
      configuration_fingerprint: fingerprint,
      note: typeof row.note === 'string' ? row.note : null,
      recorded_at,
    });
  }
  if (raw.performance_source !== car?.raw?.performance_source) {
    if (car?.raw?.performance_source == null) delete raw.performance_source;
    else raw.performance_source = car.raw.performance_source;
  }
  return raw;
}

/** Working-garage commit of a corrected raw. Does not force Manual mode. */
export function commitPerformanceCorrections(state, carId, nextRaw) {
  if (!state || !Array.isArray(state.cars)) throw new Error('Garage unavailable');
  const next = clone(state);
  const car = next.cars.find((entry) => entry?.raw?.carId === carId && entry.active !== false);
  if (!car) throw new Error('Car unavailable');
  replaceOwnershipRaw(car, nextRaw);
  return next;
}
