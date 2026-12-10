/**
 * Explicit user-confirmed gold-max / standard-max installed configuration.
 * Tracker MAXED labels and owned=upg=max never authorize confirmation alone.
 */
import {STOCK_PART_METRICS, STOCK_PART_KINDS, emptyStockParts} from './stock-config.js';

export const GOLD_MAX_OPERATOR_PROVENANCE = 'user_confirmed_gold_max_configuration';
export const GOLD_MAX_ACCEPTANCE_PROVENANCE = 'acceptance_tooling_gold_max_configuration';
export const GOLD_MAX_PROVENANCE_KINDS = [GOLD_MAX_OPERATOR_PROVENANCE, GOLD_MAX_ACCEPTANCE_PROVENANCE];

/** Deferred from initial bulk until evidence/source-policy review. */
export const GOLD_MAX_BULK_DEFERRED_IDS = new Set(['mercedes-benz-clk-gtr']);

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

function maxStatsPresent(ref) {
  const stats = ref?.max_stats || ref?.raw?.max_stats;
  return !!stats && ['rank', 'top_speed_mph', 'acceleration', 'handling', 'nitro']
    .every((k) => typeof stats[k] === 'number');
}

function starProfile(ref, stars) {
  const profiles = ref?.star_profiles || ref?.raw?.star_profiles || {};
  return profiles?.[stars] || profiles?.[String(stars)] || null;
}

/** Max installed counts from a complete upgrade_costs schedule. Absent kinds → confirmed 0. */
export function maxPartsFromReference(ref) {
  if (!scheduleComplete(ref)) return null;
  const rows = costRows(ref);
  const parts = emptyStockParts();
  for (const r of rows) {
    if (!STOCK_PART_METRICS.includes(r.metric)) continue;
    if (!STOCK_PART_KINDS.includes(r.kind)) continue;
    if (!Number.isInteger(r.slot) || r.slot < 1) continue;
    parts[r.metric][r.kind] = Math.max(parts[r.metric][r.kind], r.slot);
  }
  return parts;
}

/**
 * Catalog-confirmed zero EIP slots via star_profiles[max].epic sums and epic cost rows.
 * Identical gold-max / no-EIP stats alone do NOT prove zero EIP applicability.
 */
export function catalogConfirmedZeroEipSlots(ref) {
  if (!ref) return false;
  const maxStars = ref.max_stars ?? ref.raw?.max_stars;
  if (!Number.isInteger(maxStars)) return false;
  const profile = starProfile(ref, maxStars);
  const epic = profile?.epic;
  if (!epic || typeof epic !== 'object') return false;
  const sum = STOCK_PART_METRICS.reduce((s, m) => {
    const v = epic[m];
    return s + (Number.isInteger(v) ? v : Number.NaN);
  }, 0);
  if (!Number.isInteger(sum) || sum !== 0) return false;
  const rows = costRows(ref) || [];
  if (rows.some((r) => r.kind === 'epic')) return false;
  return scheduleComplete(ref);
}

export function isGoldMaxPartsMatch(parts, ref) {
  const expected = maxPartsFromReference(ref);
  if (!expected || !parts) return false;
  return STOCK_PART_METRICS.every((metric) => STOCK_PART_KINDS.every((kind) => parts[metric]?.[kind] === expected[metric][kind]));
}

/** Known installed counts that differ from gold-max schedule block bulk confirm. */
export function hasContradictoryGoldMaxParts(parts, ref) {
  const expected = maxPartsFromReference(ref);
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

function maxStarsOf(car, ref) {
  if (Number.isInteger(car?.maxStars)) return car.maxStars;
  if (Number.isInteger(ref?.max_stars)) return ref.max_stars;
  if (Number.isInteger(ref?.raw?.max_stars)) return ref.raw.max_stars;
  return null;
}

function isGoldMaxConfirmation(car) {
  return GOLD_MAX_PROVENANCE_KINDS.includes(car.configurationConfirmation?.kind);
}

export function goldMaxConfigurationEligibility(car, catalog = {}) {
  const reasons = [];
  if (!car?.active || car.raw?.locked) reasons.push('inactive_or_locked');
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
  if (car.raw?.noEip) reasons.push('no_eip_flagged_separate_preset');
  if (GOLD_MAX_BULK_DEFERRED_IDS.has(car.raw?.carId)) {
    reasons.push('deferred_insufficient_evidence_review');
  }
  if (!ref) reasons.push('missing_reference');
  else {
    if (!scheduleComplete(ref)) reasons.push('incomplete_reference_schedule');
    if (!maxStatsPresent(ref)) reasons.push('missing_max_stats');
    if (ref.raw?.calculation_blocked) reasons.push('calculation_blocked');
    const expected = maxPartsFromReference(ref);
    if (!expected) reasons.push('cannot_derive_max_parts');
    else if (hasContradictoryGoldMaxParts(car.parts, ref) && !isGoldMaxPartsMatch(car.parts, ref)) {
      reasons.push('conflicting_installed_parts');
    }
  }
  return {ok: reasons.length === 0, reasons, ref, maxStars};
}

/**
 * Atomically confirm gold-max / standard-max installed configuration for selected ids.
 * Does not invent EIP effects or promote tracker performance to verified current.
 * Applies all selected updates in a single state clone.
 */
export function confirmGoldMaxConfigurations(state, ids, catalog = {}, options = {}) {
  const provenanceKind = options.provenanceKind || GOLD_MAX_OPERATOR_PROVENANCE;
  if (!GOLD_MAX_PROVENANCE_KINDS.includes(provenanceKind)) {
    throw new Error(`Unsupported gold-max provenance kind: ${provenanceKind}`);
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
    if (isGoldMaxConfirmation(car) && isGoldMaxPartsMatch(car.parts, ref)) {
      idempotent.push(id);
      continue;
    }
    const eligibility = goldMaxConfigurationEligibility(car, catalog);
    if (!eligibility.ok) {
      rejected.push({id, reasons: eligibility.reasons});
      continue;
    }
    if (!partsFullyUnknown(car.parts) && !isGoldMaxPartsMatch(car.parts, ref)) {
      rejected.push({id, reasons: ['conflicting_installed_parts']});
      continue;
    }

    const expected = maxPartsFromReference(ref);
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
    const zeroEip = catalogConfirmedZeroEipSlots(ref);
    car.configurationConfirmation = {
      kind: provenanceKind,
      confirmed_at: now,
      revision: car.revision,
      prior_revision: beforeRev,
      prior_parts: priorParts,
      catalog_confirmed_zero_eip_slots: zeroEip,
      note: zeroEip
        ? 'User-confirmed standard-max installed parts (catalog-confirmed zero EIP slots). Not independently verified in-game spending or performance.'
        : 'User-confirmed gold-max installed standard stages/import parts. Does not invent EIP effects or verify current performance.',
    };
    confirmed.push(id);
  }

  return {state: next, confirmed, rejected, idempotent};
}
