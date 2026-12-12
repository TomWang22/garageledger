/**
 * Explicit selected upgrade-profile installed-configuration confirmation.
 * Owned stars and imported upgStar never authorize confirmation alone.
 */
import {epicCapBlockCode, knownEpicCapsAt} from './owned-star-slot-limits.js';
import {EIP_STATES, partsThroughProfile} from './schedule-parts.js';
import {STOCK_PART_METRICS, STOCK_PART_KINDS} from './stock-config.js';

export {EIP_STATES, partsThroughProfile};

export const PROFILE_OPERATOR_PROVENANCE = 'user_confirmed_selected_profile_configuration';
export const PROFILE_ACCEPTANCE_PROVENANCE = 'acceptance_tooling_selected_profile_configuration';
export const PROFILE_PROVENANCE_KINDS = [PROFILE_OPERATOR_PROVENANCE, PROFILE_ACCEPTANCE_PROVENANCE];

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

function maxStarsOf(car, ref) {
  if (Number.isInteger(car?.maxStars)) return car.maxStars;
  if (Number.isInteger(ref?.max_stars)) return ref.max_stars;
  if (Number.isInteger(ref?.raw?.max_stars)) return ref.raw.max_stars;
  return null;
}

/**
 * Applicable epic slots per metric at the profile, from the shared owned-star resolver.
 * Null when any cap is unknown or in conflict — never a zero for an unpublished cap.
 */
export function applicableEipSlotsThroughProfile(ref, profileStars) {
  if (!Number.isInteger(profileStars) || profileStars < 0) return null;
  return knownEpicCapsAt(ref, profileStars);
}

/**
 * Package to confirm for an EIP state. all_installed writes the epic caps, so it
 * needs every cap known at the profile; unknown / none_installed do not.
 */
function selectedProfilePackage(ref, profileStars, eipState) {
  if (eipState === 'all_installed' && epicCapBlockCode(ref, profileStars)) return null;
  return partsThroughProfile(ref, profileStars, eipState);
}

export function isSelectedProfilePartsMatch(parts, ref, profileStars, eipState) {
  const expected = selectedProfilePackage(ref, profileStars, eipState);
  if (!expected || !parts) return false;
  return STOCK_PART_METRICS.every((metric) => STOCK_PART_KINDS.every((kind) => {
    const exp = expected[metric][kind];
    const got = parts[metric]?.[kind];
    if (exp == null && got == null) return true;
    return got === exp;
  }));
}

function hasContradictoryParts(parts, expected) {
  if (!expected) return true;
  if (!parts || typeof parts !== 'object') return false;
  for (const metric of STOCK_PART_METRICS) {
    const row = parts[metric];
    if (!row || typeof row !== 'object') continue;
    for (const kind of STOCK_PART_KINDS) {
      const v = row[kind];
      if (v == null) continue;
      if (!Number.isInteger(v) || v < 0) return true;
      const exp = expected[metric][kind];
      if (exp == null) return true;
      if (v !== exp) return true;
    }
  }
  return false;
}

function partsFullyUnknown(parts) {
  if (!parts || typeof parts !== 'object' || !Object.keys(parts).length) return true;
  return STOCK_PART_METRICS.every((metric) => STOCK_PART_KINDS.every((kind) => parts?.[metric]?.[kind] == null));
}

function isProfileConfirmation(car) {
  return PROFILE_PROVENANCE_KINDS.includes(car.configurationConfirmation?.kind);
}

/**
 * Eligible when upgStar is a positive selected profile and the car is not already
 * at owned=upg=max gold-max/no-eip bulk paths (those use dedicated presets).
 */
export function selectedProfileEligibility(car, catalog = {}) {
  const reasons = [];
  if (!car?.active || car.raw?.locked) reasons.push('inactive_or_locked');
  const ref = catalog?.[car.raw?.carId];
  const maxStars = maxStarsOf(car, ref);
  const profile = car.raw?.upgStar;
  if (!Number.isInteger(profile) || profile < 1) reasons.push('selected_profile_invalid');
  if (!Number.isInteger(car.raw?.star) || !Number.isInteger(maxStars)) reasons.push('star_metadata_incomplete');
  else {
    if (car.raw.star < profile) reasons.push('owned_stars_below_selected_profile');
    // Dedicated gold-max / no-eip presets cover owned=upg=max
    if (car.raw.star === maxStars && profile === maxStars) reasons.push('use_gold_max_or_no_eip_preset');
  }
  if (car.raw?.manualRank != null) reasons.push('manual_rank_present');
  if (car.raw?.evo) reasons.push('evo_modifier');
  if (car.raw?.oc) reasons.push('overclock_modifier');
  if (car.raw?.noEip) reasons.push('no_eip_flagged_separate_preset');
  if (!ref) reasons.push('missing_reference');
  else {
    if (!scheduleComplete(ref)) reasons.push('incomplete_reference_schedule');
    if (ref.raw?.calculation_blocked) reasons.push('calculation_blocked');
  }
  return {ok: reasons.length === 0, reasons, ref, profile, maxStars};
}

/**
 * selections: array of {id, eipState, profile?} — profile defaults to car.raw.upgStar
 */
export function confirmSelectedProfiles(state, selections, catalog = {}, options = {}) {
  const provenanceKind = options.provenanceKind || PROFILE_OPERATOR_PROVENANCE;
  if (!PROFILE_PROVENANCE_KINDS.includes(provenanceKind)) {
    throw new Error(`Unsupported selected-profile provenance kind: ${provenanceKind}`);
  }
  const list = Array.isArray(selections) ? selections : [];
  const confirmed = [];
  const rejected = [];
  const idempotent = [];
  const next = clone(state);
  const now = new Date().toISOString();

  for (const sel of list) {
    const id = sel?.id;
    const eipState = sel?.eipState || 'unknown';
    if (!id) {
      rejected.push({id: null, reasons: ['missing_id']});
      continue;
    }
    if (!EIP_STATES.has(eipState)) {
      rejected.push({id, reasons: ['invalid_eip_state']});
      continue;
    }
    const car = next.cars.find((c) => c.active && c.raw.carId === id);
    if (!car) {
      rejected.push({id, reasons: ['car_unavailable']});
      continue;
    }
    const ref = catalog?.[id];
    const profile = Number.isInteger(sel?.profile) ? sel.profile : car.raw.upgStar;
    if (isProfileConfirmation(car)
      && car.configurationConfirmation?.selected_profile === profile
      && car.configurationConfirmation?.eip_state === eipState
      && isSelectedProfilePartsMatch(car.parts, ref, profile, eipState)) {
      idempotent.push(id);
      continue;
    }
    const eligibility = selectedProfileEligibility(car, catalog);
    if (!eligibility.ok) {
      rejected.push({id, reasons: eligibility.reasons});
      continue;
    }
    if (profile !== car.raw.upgStar && !Number.isInteger(sel?.profile)) {
      rejected.push({id, reasons: ['selected_profile_mismatch']});
      continue;
    }
    // If explicit profile override, still require owned >= profile
    if (Number.isInteger(sel?.profile) && car.raw.star < sel.profile) {
      rejected.push({id, reasons: ['owned_stars_below_selected_profile']});
      continue;
    }
    const epicBlock = eipState === 'all_installed' ? epicCapBlockCode(ref, profile) : null;
    if (epicBlock) {
      rejected.push({id, reasons: [epicBlock]});
      continue;
    }
    const expected = selectedProfilePackage(ref, profile, eipState);
    if (!expected) {
      rejected.push({id, reasons: ['cannot_derive_profile_parts']});
      continue;
    }
    if (!partsFullyUnknown(car.parts) && !isSelectedProfilePartsMatch(car.parts, ref, profile, eipState)) {
      if (hasContradictoryParts(car.parts, expected)) {
        rejected.push({id, reasons: ['conflicting_installed_parts']});
        continue;
      }
    }

    const applicable = applicableEipSlotsThroughProfile(ref, profile);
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
      selected_profile: profile,
      owned_stars: car.raw.star,
      max_stars: maxStarsOf(car, ref),
      eip_state: eipState,
      applicable_eip_slots: applicable,
      catalog_confirmed_zero_eip_slots: applicableSum === 0,
      note: 'User-confirmed selected upgrade-profile installed parts. Distinguishes owned stars, selected profile, and max stars. '
        + (eipState === 'unknown'
          ? 'EIP state unknown — does not authorize complete remaining-cost coverage. '
          : `EIP state ${eipState}. `)
        + 'Not independently verified spending or current performance.',
    };
    confirmed.push(id);
  }

  return {state: next, confirmed, rejected, idempotent};
}
