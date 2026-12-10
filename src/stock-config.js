/**
 * Explicit user-confirmed stock configuration (installed parts → zero).
 * Tracker/reference labels may hint eligibility but never authorize confirmation alone.
 */
import {updateParts} from './model.js';

export const STOCK_PART_METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];
export const STOCK_PART_KINDS = ['stage', 'common', 'rare', 'epic'];

export function emptyStockParts() {
  return Object.fromEntries(
    STOCK_PART_METRICS.map((metric) => [
      metric,
      Object.fromEntries(STOCK_PART_KINDS.map((kind) => [kind, 0])),
    ]),
  );
}

function clone(x) {
  return JSON.parse(JSON.stringify(x));
}

function costRows(ref) {
  const rows = ref?.raw?.upgrade_costs ?? ref?.upgrade_costs;
  return Array.isArray(rows) ? rows : null;
}

function scheduleComplete(ref) {
  const rows = costRows(ref);
  return (ref?.raw?.upgrade_costs_complete === true || ref?.upgrade_costs_complete === true)
    && Array.isArray(rows) && rows.length > 0;
}

function stockStatsPresent(ref) {
  const stats = ref?.stock_stats || ref?.raw?.stock_stats;
  return !!stats && ['rank', 'top_speed_mph', 'acceleration', 'handling', 'nitro']
    .every((k) => typeof stats[k] === 'number');
}

/** True when every metric/kind is the integer 0 (confirmed zero, not unknown). */
export function isStockPartsConfirmedZero(parts) {
  if (!parts || typeof parts !== 'object') return false;
  return STOCK_PART_METRICS.every((metric) => STOCK_PART_KINDS.every((kind) => parts[metric]?.[kind] === 0));
}

/** Any non-null installed count that is not zero blocks bulk stock confirmation. */
export function hasContradictoryInstalledParts(parts) {
  if (!parts || typeof parts !== 'object') return false;
  for (const metric of STOCK_PART_METRICS) {
    const row = parts[metric];
    if (!row || typeof row !== 'object') continue;
    for (const kind of STOCK_PART_KINDS) {
      const v = row[kind];
      if (v == null) continue;
      if (!Number.isInteger(v) || v < 0) return true;
      if (v !== 0) return true;
    }
  }
  return false;
}

function partsUnknown(parts) {
  if (!parts || typeof parts !== 'object' || !Object.keys(parts).length) return true;
  return STOCK_PART_METRICS.every((metric) => STOCK_PART_KINDS.every((kind) => {
    const v = parts?.[metric]?.[kind];
    return v == null;
  }));
}

export function stockConfigurationEligibility(car, catalog = {}) {
  const reasons = [];
  if (!car?.active || car.raw?.locked) reasons.push('inactive_or_locked');
  if (car.raw?.upgStar !== 0) reasons.push('upgStar_not_zero');
  if (car.raw?.manualRank != null) reasons.push('manual_rank_present');
  if (car.raw?.evo) reasons.push('evo_modifier');
  if (car.raw?.oc) reasons.push('overclock_modifier');
  const ref = catalog?.[car.raw?.carId];
  if (!ref) reasons.push('missing_reference');
  else {
    if (!scheduleComplete(ref)) reasons.push('incomplete_reference_schedule');
    if (!stockStatsPresent(ref)) reasons.push('missing_stock_stats');
    if (ref.raw?.calculation_blocked) reasons.push('calculation_blocked');
  }
  if (hasContradictoryInstalledParts(car.parts)) reasons.push('conflicting_installed_parts');
  return {ok: reasons.length === 0, reasons, ref};
}

function sameStockConfirmation(car) {
  return car.configurationConfirmation?.kind === 'user_confirmed_stock_configuration'
    && isStockPartsConfirmedZero(car.parts);
}

/**
 * Atomically confirm stock installed configuration for selected ids.
 * Writes confirmed zeros for all 16 standard part fields. Never promotes tracker/current.
 */
export function confirmStockConfigurations(state, ids, catalog = {}) {
  const selected = [...new Set(ids || [])];
  const confirmed = [];
  const rejected = [];
  const idempotent = [];
  let next = clone(state);

  for (const id of selected) {
    const car = next.cars.find((c) => c.active && c.raw.carId === id);
    if (!car) {
      rejected.push({id, reasons: ['car_unavailable']});
      continue;
    }
    if (sameStockConfirmation(car)) {
      idempotent.push(id);
      continue;
    }
    const eligibility = stockConfigurationEligibility(car, catalog);
    if (!eligibility.ok) {
      rejected.push({id, reasons: eligibility.reasons});
      continue;
    }
    if (!partsUnknown(car.parts) && !isStockPartsConfirmedZero(car.parts)) {
      rejected.push({id, reasons: ['conflicting_installed_parts']});
      continue;
    }

    const beforeRev = car.revision;
    next = updateParts(next, id, emptyStockParts(), car.evoParts || {});
    const updated = next.cars.find((c) => c.raw.carId === id);
    updated.configurationConfirmation = {
      kind: 'user_confirmed_stock_configuration',
      confirmed_at: new Date().toISOString(),
      revision: updated.revision,
      prior_revision: beforeRev,
      note: 'User-confirmed stock installed parts (all zeros). Not independently verified in-game spending or performance.',
    };
    confirmed.push(id);
  }

  return {state: next, confirmed, rejected, idempotent};
}
