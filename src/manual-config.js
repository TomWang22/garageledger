/**
 * Explicit manual installed-configuration assistance.
 * Prioritizes configuration completeness and remaining-cost — not inverse rank solving.
 * Rank residuals are diagnostic context only; never mapped to EIP quantities.
 */
import {epicCapBlockCode} from './owned-star-slot-limits.js';
import {STOCK_PART_METRICS, STOCK_PART_KINDS} from './stock-config.js';
import {partsThroughProfile, applicableEipSlotsThroughProfile} from './selected-profile-config.js';

export const MANUAL_OPERATOR_PROVENANCE = 'user_confirmed_manual_configuration';
export const MANUAL_ACCEPTANCE_PROVENANCE = 'acceptance_tooling_manual_configuration';
export const MANUAL_PROVENANCE_KINDS = [MANUAL_OPERATOR_PROVENANCE, MANUAL_ACCEPTANCE_PROVENANCE];

export const MANUAL_DEFERRED_STANDARD_IDS = new Set([
  'mercedes-benz-clk-gtr',
  'chevrolet-corvette-c7-r',
]);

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

function starEndpointRank(ref, stars) {
  const sp = ref?.raw?.star_profiles?.[stars] || ref?.star_profiles?.[stars];
  const rank = sp?.stats?.rank;
  return typeof rank === 'number' ? rank : null;
}

function noEipRank(ref) {
  const n = ref?.raw?.no_eip_stats?.rank ?? ref?.no_eip_stats?.rank;
  return typeof n === 'number' ? n : null;
}

function goldMaxRank(ref) {
  const g = ref?.raw?.max_stats?.rank ?? ref?.max_stats?.rank;
  return typeof g === 'number' ? g : null;
}

/** Signed residuals for diagnostics only — never used to invent EIP counts. */
export function diagnosticRankResiduals(car, ref) {
  const manual = car?.raw?.manualRank;
  if (typeof manual !== 'number') return null;
  const profile = Number.isInteger(car.raw?.upgStar) ? car.raw.upgStar : null;
  const owned = Number.isInteger(car.raw?.star) ? car.raw.star : null;
  const out = {
    manual_rank: manual,
    stock: null,
    profile_upg: null,
    owned_star_endpoint: null,
    no_eip: null,
    gold_max: null,
  };
  const stock = starEndpointRank(ref, 0) ?? ref?.stock_stats?.rank ?? ref?.raw?.stock_stats?.rank;
  if (typeof stock === 'number') out.stock = manual - stock;
  if (Number.isInteger(profile)) {
    const pr = starEndpointRank(ref, profile);
    if (typeof pr === 'number') out.profile_upg = manual - pr;
  }
  if (Number.isInteger(owned)) {
    const or = starEndpointRank(ref, owned);
    if (typeof or === 'number') out.owned_star_endpoint = manual - or;
  }
  const noe = noEipRank(ref);
  if (typeof noe === 'number') out.no_eip = manual - noe;
  const gold = goldMaxRank(ref);
  if (typeof gold === 'number') out.gold_max = manual - gold;
  return out;
}

/**
 * Apply per-attribute EIP counts onto a base parts object.
 * null = unknown; integer 0..applicable = confirmed; when applicable=0 epic must stay 0 (N/A).
 * An unknown applicable cap (absent, null, conflict) refuses the package rather than reading as 0.
 */
export function applyEipCounts(baseParts, applicableEip, eipCounts) {
  if (!baseParts) return null;
  if (!STOCK_PART_METRICS.every((metric) => Number.isInteger(applicableEip?.[metric]) && applicableEip[metric] >= 0)) {
    return null;
  }
  const parts = clone(baseParts);
  const counts = eipCounts || {};
  for (const metric of STOCK_PART_METRICS) {
    const applicable = applicableEip[metric];
    if (applicable === 0) {
      parts[metric].epic = 0;
      continue;
    }
    if (!(metric in counts) || counts[metric] === undefined) {
      parts[metric].epic = null;
      continue;
    }
    const v = counts[metric];
    if (v === null) {
      parts[metric].epic = null;
      continue;
    }
    if (!Number.isInteger(v) || v < 0 || v > applicable) return null;
    parts[metric].epic = v;
  }
  return parts;
}

export function eipCountsFromParts(parts, applicableEip) {
  const out = {};
  for (const metric of STOCK_PART_METRICS) {
    const applicable = applicableEip?.[metric];
    if (applicable === 0) {
      out[metric] = {status: 'not_applicable', value: 0};
      continue;
    }
    if (!Number.isInteger(applicable)) {
      out[metric] = {status: 'unknown_applicability', value: parts?.[metric]?.epic ?? null};
      continue;
    }
    const v = parts?.[metric]?.epic;
    if (v == null) out[metric] = {status: 'unknown', value: null};
    else if (v === 0) out[metric] = {status: 'confirmed_zero', value: 0};
    else out[metric] = {status: 'confirmed', value: v};
  }
  return out;
}

export function partsFullyKnownForRemainingCost(parts) {
  if (!parts) return false;
  return STOCK_PART_METRICS.every((metric) => STOCK_PART_KINDS.every((kind) => {
    const v = parts[metric]?.[kind];
    return Number.isInteger(v) && v >= 0;
  }));
}

export function isManualPartsMatch(parts, expected) {
  if (!parts || !expected) return false;
  return STOCK_PART_METRICS.every((metric) => STOCK_PART_KINDS.every((kind) => {
    const exp = expected[metric][kind];
    const got = parts[metric]?.[kind];
    if (exp == null && got == null) return true;
    return got === exp;
  }));
}

/**
 * Manual / deferred eligibility.
 * Does not infer stage completion from upgStar alone — caller must confirm stages/parts.
 */
export function manualConfigurationEligibility(car, catalog = {}) {
  const reasons = [];
  if (!car?.active || car.raw?.locked) reasons.push('inactive_or_locked');
  if (car.raw?.evo) reasons.push('evo_modifier');
  if (car.raw?.oc) reasons.push('overclock_modifier');
  const id = car.raw?.carId;
  const deferred = MANUAL_DEFERRED_STANDARD_IDS.has(id);
  const hasManual = car.raw?.manualRank != null;
  if (!hasManual && !deferred) reasons.push('not_manual_rank_or_deferred_standard');
  const ref = catalog?.[id];
  if (!ref) reasons.push('missing_reference');
  else {
    if (!scheduleComplete(ref)) reasons.push('incomplete_reference_schedule');
    if (ref.raw?.calculation_blocked && !deferred) {
      // Deferred standards may still confirm installed parts under ASEC-only even when merge-blocked.
      reasons.push('calculation_blocked');
    }
  }
  const profile = Number.isInteger(car.raw?.upgStar) ? car.raw.upgStar : null;
  if (!Number.isInteger(profile) || profile < 1) reasons.push('selected_profile_invalid');
  else if (ref) {
    const epicBlock = epicCapBlockCode(ref, profile);
    if (epicBlock) reasons.push(epicBlock);
  }
  return {
    ok: reasons.length === 0,
    reasons,
    ref,
    profile,
    deferred,
    maxStars: maxStarsOf(car, ref),
  };
}

/**
 * Build expected parts for confirmation.
 * mode 'profile_stages': stages/common/rare through profile; EIP from eipCounts.
 * mode 'custom_parts': use provided parts object (manual editor) with optional eipCounts overlay.
 */
export function buildManualConfigurationParts(ref, profile, options = {}) {
  const mode = options.mode || 'profile_stages';
  const eipCounts = options.eipCounts;
  const applicable = applicableEipSlotsThroughProfile(ref, profile);
  if (!applicable) return null;
  let base;
  if (mode === 'custom_parts') {
    if (!options.parts) return null;
    base = clone(options.parts);
    for (const metric of STOCK_PART_METRICS) {
      for (const kind of ['stage', 'common', 'rare']) {
        if (!Number.isInteger(base[metric]?.[kind]) || base[metric][kind] < 0) return null;
      }
    }
  } else {
    // Stages/common/rare through profile with epic left unknown, then overlay EIP counts.
    base = partsThroughProfile(ref, profile, 'unknown');
    if (!base) return null;
  }
  return applyEipCounts(base, applicable, eipCounts);
}

function isManualConfirmation(car) {
  return MANUAL_PROVENANCE_KINDS.includes(car.configurationConfirmation?.kind);
}

/**
 * selections: [{id, eipCounts?, mode?, parts?, profile?, note?}]
 * eipCounts: {top_speed, acceleration, handling, nitro} integers or null.
 * When all applicable EIP slots are 0, eipCounts may be omitted.
 */
export function confirmManualConfigurations(state, selections, catalog = {}, options = {}) {
  const provenanceKind = options.provenanceKind || MANUAL_OPERATOR_PROVENANCE;
  if (!MANUAL_PROVENANCE_KINDS.includes(provenanceKind)) {
    throw new Error(`Unsupported manual provenance kind: ${provenanceKind}`);
  }
  const list = Array.isArray(selections) ? selections : [];
  const confirmed = [];
  const rejected = [];
  const idempotent = [];
  const next = clone(state);
  const now = new Date().toISOString();

  for (const sel of list) {
    const id = sel?.id;
    if (!id) {
      rejected.push({id: null, reasons: ['missing_id']});
      continue;
    }
    const car = next.cars.find((c) => c.active && c.raw.carId === id);
    if (!car) {
      rejected.push({id, reasons: ['car_unavailable']});
      continue;
    }
    const eligibility = manualConfigurationEligibility(car, catalog);
    if (!eligibility.ok) {
      rejected.push({id, reasons: eligibility.reasons});
      continue;
    }
    const ref = catalog[id];
    const profile = Number.isInteger(sel?.profile) ? sel.profile : car.raw.upgStar;
    const applicable = applicableEipSlotsThroughProfile(ref, profile);
    if (!applicable) {
      rejected.push({id, reasons: [epicCapBlockCode(ref, profile) || 'unknown_eip_limits']});
      continue;
    }
    const applicableSum = STOCK_PART_METRICS.reduce((s, m) => s + applicable[m], 0);
    let eipCounts = sel?.eipCounts;
    if (applicableSum === 0) {
      eipCounts = Object.fromEntries(STOCK_PART_METRICS.map((m) => [m, 0]));
    } else if (!eipCounts || typeof eipCounts !== 'object') {
      rejected.push({id, reasons: ['eip_counts_required']});
      continue;
    } else {
      // Require explicit keys for applicable metrics (null allowed = unknown).
      for (const metric of STOCK_PART_METRICS) {
        if ((applicable[metric] || 0) > 0 && !(metric in eipCounts)) {
          rejected.push({id, reasons: ['eip_counts_incomplete']});
          eipCounts = null;
          break;
        }
      }
      if (!eipCounts) continue;
    }

    const expected = buildManualConfigurationParts(ref, profile, {
      mode: sel?.mode || 'profile_stages',
      parts: sel?.parts,
      eipCounts,
    });
    if (!expected) {
      rejected.push({id, reasons: ['invalid_parts_or_eip_bounds']});
      continue;
    }

    if (isManualConfirmation(car)
      && car.configurationConfirmation?.selected_profile === profile
      && isManualPartsMatch(car.parts, expected)) {
      idempotent.push(id);
      continue;
    }

    const beforeRev = car.revision;
    const priorParts = clone(car.parts || {});
    const priorManualRank = car.raw.manualRank;
    car.history.push({
      data: car.current,
      status: car.status,
      revision: car.revision,
      configuration: {raw: car.raw, parts: car.parts, evoParts: car.evoParts, build: car.build},
    });
    car.parts = expected;
    car.revision++;
    if (car.current) car.status = 'stale';
    // Preserve imported manual rank unchanged.
    if (priorManualRank != null) car.raw.manualRank = priorManualRank;

    const remainingAuthorized = partsFullyKnownForRemainingCost(expected);
    car.configurationConfirmation = {
      kind: provenanceKind,
      confirmed_at: now,
      revision: car.revision,
      prior_revision: beforeRev,
      prior_parts: priorParts,
      selected_profile: profile,
      owned_stars: car.raw.star,
      max_stars: maxStarsOf(car, ref),
      applicable_eip_slots: applicable,
      eip_counts: eipCountsFromParts(expected, applicable),
      remaining_cost_authorized: remainingAuthorized,
      deferred_standard: MANUAL_DEFERRED_STANDARD_IDS.has(id),
      rank_residuals_diagnostic: diagnosticRankResiduals(car, ref),
      note: (sel?.note || '')
        + ' Explicit manual installed-configuration confirmation. '
        + 'Rank residuals are diagnostic only and do not invent EIP effects. '
        + (remainingAuthorized
          ? 'Installed counts complete for remaining-cost when schedule is complete. '
          : 'Unknown EIP counts — does not authorize complete remaining-cost. ')
        + 'Not independently verified current performance.',
    };
    confirmed.push(id);
  }

  return {state: next, confirmed, rejected, idempotent};
}
