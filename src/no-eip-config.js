/**
 * Explicit No-EIP installed-configuration confirmation.
 * Confirms max stage/common/rare installed and zero epic installed.
 * Applicable EIP slots may still be nonzero — distinct from zero installed.
 */
import {goldMaxEpicBlockCode} from './gold-max-config.js';
import {knownEpicCapsAt} from './owned-star-slot-limits.js';
import {scheduleMaxParts} from './schedule-parts.js';
import {STOCK_PART_METRICS, STOCK_PART_KINDS, emptyStockParts} from './stock-config.js';

export const NO_EIP_OPERATOR_PROVENANCE = 'user_confirmed_no_eip_configuration';
export const NO_EIP_ACCEPTANCE_PROVENANCE = 'acceptance_tooling_no_eip_configuration';
export const NO_EIP_PROVENANCE_KINDS = [NO_EIP_OPERATOR_PROVENANCE, NO_EIP_ACCEPTANCE_PROVENANCE];

/** Deferred from initial bulk until tracker/evidence review. */
export const NO_EIP_BULK_DEFERRED_IDS = new Set(['chevrolet-corvette-c7-r']);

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

function noEipStatsPresent(ref) {
  const stats = ref?.no_eip_stats || ref?.raw?.no_eip_stats;
  return !!stats && ['rank', 'top_speed_mph', 'acceleration', 'handling', 'nitro']
    .every((k) => typeof stats[k] === 'number');
}

function maxStarsOf(car, ref) {
  if (Number.isInteger(car?.maxStars)) return car.maxStars;
  if (Number.isInteger(ref?.max_stars)) return ref.max_stars;
  if (Number.isInteger(ref?.raw?.max_stars)) return ref.raw.max_stars;
  return null;
}

/**
 * Applicable epic slots at max stars from the shared owned-star resolver.
 * Null when the schedule is incomplete or any cap at max stars is unknown or in conflict.
 */
export function applicableEipSlotsFromReference(ref) {
  if (!scheduleComplete(ref) || goldMaxEpicBlockCode(ref)) return null;
  return knownEpicCapsAt(ref, ref.max_stars ?? ref.raw?.max_stars);
}

/**
 * Max stage/common/rare; epic installed forced to 0. The no-EIP endpoint claims
 * zero installed against known applicable caps, so a cap that is unknown or in
 * conflict at max stars refuses the package.
 */
export function noEipPartsFromReference(ref) {
  const base = scheduleMaxParts(ref);
  if (!base || goldMaxEpicBlockCode(ref)) return null;
  const parts = emptyStockParts();
  for (const metric of STOCK_PART_METRICS) {
    parts[metric].stage = base[metric].stage;
    parts[metric].common = base[metric].common;
    parts[metric].rare = base[metric].rare;
    parts[metric].epic = 0;
  }
  return parts;
}

export function isNoEipPartsMatch(parts, ref) {
  const expected = noEipPartsFromReference(ref);
  if (!expected || !parts) return false;
  return STOCK_PART_METRICS.every((metric) => STOCK_PART_KINDS.every((kind) => parts[metric]?.[kind] === expected[metric][kind]));
}

export function hasContradictoryNoEipParts(parts, ref) {
  const expected = noEipPartsFromReference(ref);
  if (!expected) return true;
  if (!parts || typeof parts !== 'object') return false;
  for (const metric of STOCK_PART_METRICS) {
    const row = parts[metric];
    if (!row || typeof row !== 'object') continue;
    for (const kind of STOCK_PART_KINDS) {
      const v = row[kind];
      if (v == null) continue;
      if (!Number.isInteger(v) || v < 0) return true;
      if (v !== expected[metric][kind]) return true;
    }
  }
  return false;
}

function partsFullyUnknown(parts) {
  if (!parts || typeof parts !== 'object' || !Object.keys(parts).length) return true;
  return STOCK_PART_METRICS.every((metric) => STOCK_PART_KINDS.every((kind) => parts?.[metric]?.[kind] == null));
}

function isNoEipConfirmation(car) {
  return NO_EIP_PROVENANCE_KINDS.includes(car.configurationConfirmation?.kind);
}

export function noEipConfigurationEligibility(car, catalog = {}) {
  const reasons = [];
  if (!car?.active || car.raw?.locked) reasons.push('inactive_or_locked');
  if (!car.raw?.noEip) reasons.push('no_eip_flag_required');
  const ref = catalog?.[car.raw?.carId];
  const maxStars = maxStarsOf(car, ref);
  if (!Number.isInteger(car.raw?.star) || !Number.isInteger(car.raw?.upgStar) || !Number.isInteger(maxStars)) {
    reasons.push('star_metadata_incomplete');
  } else if (car.raw.star !== maxStars || car.raw.upgStar !== maxStars) {
    reasons.push('not_owned_upg_max');
  }
  if (car.raw?.manualRank != null) reasons.push('manual_rank_present');
  if (car.raw?.evo) reasons.push('evo_modifier');
  if (car.raw?.oc) reasons.push('overclock_modifier');
  if (NO_EIP_BULK_DEFERRED_IDS.has(car.raw?.carId)) {
    reasons.push('deferred_insufficient_evidence_review');
  }
  if (!ref) reasons.push('missing_reference');
  else {
    if (!scheduleComplete(ref)) reasons.push('incomplete_reference_schedule');
    if (!noEipStatsPresent(ref)) reasons.push('missing_no_eip_stats');
    if (ref.raw?.calculation_blocked) reasons.push('calculation_blocked');
    const epicBlock = scheduleComplete(ref) ? goldMaxEpicBlockCode(ref) : null;
    if (epicBlock) reasons.push(epicBlock);
    const expected = noEipPartsFromReference(ref);
    if (!expected && !epicBlock) reasons.push('cannot_derive_no_eip_parts');
    else if (expected && hasContradictoryNoEipParts(car.parts, ref) && !isNoEipPartsMatch(car.parts, ref)) {
      reasons.push('conflicting_installed_parts');
    }
  }
  return {ok: reasons.length === 0, reasons, ref, maxStars};
}

export function confirmNoEipConfigurations(state, ids, catalog = {}, options = {}) {
  const provenanceKind = options.provenanceKind || NO_EIP_OPERATOR_PROVENANCE;
  if (!NO_EIP_PROVENANCE_KINDS.includes(provenanceKind)) {
    throw new Error(`Unsupported no-EIP provenance kind: ${provenanceKind}`);
  }
  const selected = [...new Set(ids || [])];
  const confirmed = [];
  const rejected = [];
  const idempotent = [];
  const next = clone(state);
  const now = new Date().toISOString();

  for (const id of selected) {
    const car = next.cars.find((c) => c.active && c.raw.carId === id);
    if (!car) {
      rejected.push({id, reasons: ['car_unavailable']});
      continue;
    }
    const ref = catalog?.[id];
    if (isNoEipConfirmation(car) && isNoEipPartsMatch(car.parts, ref)) {
      idempotent.push(id);
      continue;
    }
    const eligibility = noEipConfigurationEligibility(car, catalog);
    if (!eligibility.ok) {
      rejected.push({id, reasons: eligibility.reasons});
      continue;
    }
    if (!partsFullyUnknown(car.parts) && !isNoEipPartsMatch(car.parts, ref)) {
      rejected.push({id, reasons: ['conflicting_installed_parts']});
      continue;
    }

    const expected = noEipPartsFromReference(ref);
    const applicable = applicableEipSlotsFromReference(ref);
    const beforeRev = car.revision;
    const priorParts = clone(car.parts || {});
    car.history.push({
      data: car.current,
      status: car.status,
      revision: car.revision,
      configuration: {raw: car.raw, parts: car.parts, evoParts: car.evoParts, build: car.build},
    });
    car.parts = expected;
    car.revision++;
    if (car.current) car.status = 'stale';
    const applicableSum = applicable
      ? STOCK_PART_METRICS.reduce((s, m) => s + (applicable[m] || 0), 0)
      : null;
    car.configurationConfirmation = {
      kind: provenanceKind,
      confirmed_at: now,
      revision: car.revision,
      prior_revision: beforeRev,
      prior_parts: priorParts,
      applicable_eip_slots: applicable,
      catalog_confirmed_zero_eip_slots: applicableSum === 0,
      note: applicableSum === 0
        ? 'User-confirmed no-EIP configuration with catalog-confirmed zero applicable EIP slots. Not independently verified performance.'
        : 'User-confirmed no-EIP configuration: max stage/common/rare installed; epic installed zero while applicable EIP slots remain. Does not invent EIP effects or verify current performance.',
    };
    confirmed.push(id);
  }

  return {state: next, confirmed, rejected, idempotent};
}
