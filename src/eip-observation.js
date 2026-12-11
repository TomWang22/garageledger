import {attributes} from './quick-config.js';

/**
 * PRIVATE experimental before/after EIP observations.
 *
 * Schema `garageledger.eip_observation.v1` records one in-game EIP count
 * change and the observed stat/rank pair around it. Nothing here writes
 * catalog `epic_effects` or any other production coefficient. A record that
 * passes validation is still `validated: false` and `productionUse: false`.
 *
 * Units follow effect-evidence: speed is stored as `top_speed_mph` and the
 * record must state `units.top_speed === 'mph'`. Modifier state follows
 * effect-evidence `modifiersInactive`: `modifiers_inactive` must be true.
 */

export const EIP_OBSERVATION_SCHEMA = 'garageledger.eip_observation.v1';

const metricKey = (attribute) => (attribute === 'top_speed' ? 'top_speed_mph' : attribute);
const OBSERVED_KEYS = ['rank', ...attributes.map(metricKey)];
const CANONICAL_CAR_ID = /^[a-z0-9][a-z0-9._-]*$/;
const SAMPLE_LIMIT = 8;

const privateResult = (ok, errors) => ({
  ok,
  errors,
  validated: false,
  experimental: true,
  productionUse: false,
});

const nonEmpty = (value) => typeof value === 'string' && value.trim() !== '';

function completePerformance(block) {
  return !!block
    && OBSERVED_KEYS.every((key) => Number.isFinite(block[key]) && block[key] > 0)
    && Number.isInteger(block.rank);
}

function effectObjects(bag) {
  if (!bag || typeof bag !== 'object' || Array.isArray(bag)) return [];
  return Object.values(bag).filter((value) => value && typeof value === 'object' && !Array.isArray(value));
}

function unlocksBelowMax(car) {
  const max = car?.max_stars ?? car?.raw?.max_stars;
  if (!Number.isInteger(max)) return false;
  const profiles = car?.star_profiles || car?.raw?.star_profiles || {};
  for (let star = 1; star < max; star += 1) {
    const epic = profiles[star]?.epic || profiles[String(star)]?.epic;
    if (!epic || typeof epic !== 'object') continue;
    if (attributes.some((name) => Number.isInteger(epic[name]) && epic[name] > 0)) return true;
  }
  return false;
}

export function validateEipObservation(record) {
  const errors = [];
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    return privateResult(false, ['record required']);
  }
  if (record.validated === true) errors.push('Experimental observations cannot be self-validated');
  if (record.schema !== EIP_OBSERVATION_SCHEMA) errors.push(`schema must be ${EIP_OBSERVATION_SCHEMA}`);
  if (typeof record.car_id !== 'string' || !CANONICAL_CAR_ID.test(record.car_id)) errors.push('car_id required');
  if (!Number.isInteger(record.owned_stars) || record.owned_stars < 1 || record.owned_stars > 6) {
    errors.push('owned_stars must be an integer from 1 to 6');
  }
  if (!attributes.includes(record.attribute)) {
    errors.push('attribute must be top_speed, acceleration, handling, or nitro');
  }
  const beforeOk = Number.isInteger(record.eip_before) && record.eip_before >= 0;
  const afterOk = Number.isInteger(record.eip_after) && record.eip_after >= 0;
  if (!beforeOk) errors.push('eip_before must be a non-negative integer');
  if (!afterOk) errors.push('eip_after must be a non-negative integer');
  if (beforeOk && afterOk && record.eip_after < record.eip_before) {
    errors.push('eip_after must not be less than eip_before');
  }

  const attestation = record.attestation;
  if (!attestation || typeof attestation !== 'object') {
    errors.push('attestation required');
  } else {
    if (attestation.no_unrelated_configuration_change !== true) {
      errors.push('attestation.no_unrelated_configuration_change must be true');
    }
    if (attestation.observed_in_game !== true) errors.push('attestation.observed_in_game must be true');
  }

  if (record.modifiers_inactive !== true) errors.push('modifiers_inactive must be true');
  if (!record.units || typeof record.units !== 'object' || record.units.top_speed !== 'mph') {
    errors.push('units.top_speed must be mph');
  }
  if (!('game_version' in record) || !(record.game_version === null || nonEmpty(record.game_version))) {
    errors.push('game_version must be a non-empty string or null');
  }
  if (typeof record.observed_at !== 'string' || Number.isNaN(Date.parse(record.observed_at))) {
    errors.push('observed_at must be an ISO-8601 timestamp');
  }
  if ('screenshot_ref' in record && record.screenshot_ref !== null && !nonEmpty(record.screenshot_ref)) {
    errors.push('screenshot_ref must be a non-empty string or null');
  }
  if ('notes' in record && record.notes !== null && typeof record.notes !== 'string') {
    errors.push('notes must be a string or null');
  }

  const before = record.performance_before;
  const after = record.performance_after;
  if (!completePerformance(before) || !completePerformance(after)) {
    errors.push('Complete positive observations required');
  } else if (attributes.includes(record.attribute)) {
    const target = metricKey(record.attribute);
    if (attributes.some((name) => name !== record.attribute && before[metricKey(name)] !== after[metricKey(name)])) {
      errors.push('Other attributes changed');
    }
    if (after[target] < before[target] || after.rank < before.rank) errors.push('Negative gain');
  }

  return privateResult(errors.length === 0, errors);
}

/** Read-only catalog tally. Does not write epic_effects or validate coefficients. */
export function summarizeEipEffectCoverage(catalog) {
  const cars = Array.isArray(catalog?.cars) ? catalog.cars : [];
  let withEpicEffects = 0;
  let validatedStat = 0;
  let validatedRank = 0;
  let eipBelowMax = 0;
  const eipBelowMaxSamples = [];
  for (const car of cars) {
    const effects = effectObjects(car?.epic_effects ?? car?.raw?.epic_effects);
    if (effects.length) withEpicEffects += 1;
    for (const effect of effects) {
      if (effect.stat_validated === true) validatedStat += 1;
      if (effect.rank_validated === true) validatedRank += 1;
    }
    if (!unlocksBelowMax(car)) continue;
    eipBelowMax += 1;
    const id = car?.car_id ?? car?.raw?.car_id;
    if (typeof id === 'string' && eipBelowMaxSamples.length < SAMPLE_LIMIT) eipBelowMaxSamples.push(id);
  }
  return {
    totalCars: cars.length,
    withEpicEffects,
    validatedStat,
    validatedRank,
    eipBelowMax,
    samples: {eipBelowMax: eipBelowMaxSamples},
  };
}
