/**
 * Explicit calculated-candidate refresh.
 * Reuses preview for stats. Derives EIP missing maps from installed parts.
 * Does not bump revision or rewrite parts, captures, confirmations, or manual rank.
 * Absent or empty parts mean unknown installed configuration and fail closed at nonzero profiles.
 * When parts are present, a null or invalid installed epic fails closed.
 *
 * Two paths:
 *   - installed (default): only Exact Reference Endpoint or Installed-Configuration Calculation
 *     rows are eligible, gated by the read-time evidence classifier so stamp and display agree.
 *   - Reference-Profile Estimate (explicit opt-in via includeProfileEstimates): cars whose
 *     installed configuration is unknown or incomplete get stats from the selected upgStar profile.
 *     This never claims the installed parts, and never promotes verified.
 * Every written candidate carries an evidenceClass stamp. Unsupported fields stay null.
 */
import {COMPLETENESS, EVIDENCE_CLASSES, classifyCandidateEvidence} from './configuration-evidence.js';
import {attributes, preview} from './quick-config.js';
import {RANK_EFFECT_ISSUE} from './upgrade-effects.js';

/** Browser-safe deep compare for plain candidate stats and missing maps. */
function isDeepStrictEqual(left, right) {
  if (Object.is(left, right)) return true;
  if (typeof left !== 'object' || typeof right !== 'object' || left === null || right === null) return false;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
    return left.every((item, index) => isDeepStrictEqual(item, right[index]));
  }
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  if (leftKeys.length !== rightKeys.length) return false;
  return leftKeys.every((key) => Object.prototype.hasOwnProperty.call(right, key) && isDeepStrictEqual(left[key], right[key]));
}

const PERF = ['top_speed_mph', 'acceleration', 'handling', 'nitro'];

function fail(reason) {
  return {ok: false, missing: null, reason};
}

function epicLimits(reference, profile) {
  const starProfiles = reference?.raw?.star_profiles || reference?.star_profiles || {};
  const slots = starProfiles[profile]?.epic;
  if (!slots || typeof slots !== 'object' || Array.isArray(slots)) return null;
  const limits = {};
  for (const attribute of attributes) {
    const count = slots[attribute];
    if (!Number.isInteger(count) || count < 0) return null;
    limits[attribute] = count;
  }
  return limits;
}

function installedEpic(parts, attribute) {
  const row = parts?.[attribute];
  if (!row || typeof row !== 'object' || Array.isArray(row)) return undefined;
  if (!Object.prototype.hasOwnProperty.call(row, 'epic')) return undefined;
  return row.epic;
}

function partsAbsent(parts) {
  return parts == null || (typeof parts === 'object' && Object.keys(parts).length === 0);
}

/**
 * Stock is an empty map. No-EIP copies every slot. Absent or empty parts mean unknown installed
 * configuration and fail closed. Otherwise missing = limit − installed (explicit 0 is zero installed).
 */
export function deriveMissingEpics(car, reference, profile) {
  if (!Number.isInteger(profile) || profile < 0) return fail('Invalid profile');
  if (profile === 0) return {ok: true, missing: {}, reason: null};
  if (!reference) return fail('Reference missing');
  const limits = epicLimits(reference, profile);
  if (!limits) return fail('Unknown EIP limits');
  if (car?.raw?.noEip) return {ok: true, missing: {...limits}, reason: null};
  if (partsAbsent(car?.parts)) return fail('Unknown installed configuration');

  const missing = {};
  for (const attribute of attributes) {
    const installed = installedEpic(car.parts, attribute);
    if (installed == null) return fail('Unknown installed epics');
    if (!Number.isInteger(installed) || installed < 0 || installed > limits[attribute]) {
      return fail('Invalid installed epics');
    }
    const gap = limits[attribute] - installed;
    if (gap > 0) missing[attribute] = gap;
  }
  return {ok: true, missing, reason: null};
}

function performanceOnlyCandidate(result, manualRank) {
  const stats = {...result.stats, rank: null};
  const fieldStatus = {...(result.fieldStatus || {})};
  if (fieldStatus.rank) fieldStatus.rank = 'manual_rank_preserved';
  return {
    ...result,
    stats,
    fieldStatus,
    rankReview: {
      manualRank,
      calculatedRank: result.stats.rank ?? null,
      note: 'Imported manual rank preserved. Calculated reference rank is not applied — discrepancy may reflect upgrades, EIPs, modifiers or observation error. Review before verifying.',
    },
  };
}

function incomplete(reference, result) {
  return !reference
    || Object.values(result.stats).some((value) => value == null)
    || result.issues.length > 0;
}

function blankResult() {
  return {stats: {}, issues: [], fieldStatus: {}};
}

function isUnchanged(car, row) {
  const candidate = car.quickCandidate;
  if (!candidate || candidate.revision !== car.revision) return false;
  if (candidate.profile !== row.profile) return false;
  if (candidate.release !== row.result.release) return false;
  if (!isDeepStrictEqual(candidate.missing, row.missing)) return false;
  if (!isDeepStrictEqual(candidate.stats, row.result.stats)) return false;
  // A stamped candidate whose class changed must be rewritten. Legacy unstamped installed-path
  // candidates stay untouched (reclassified at read time); estimates are stamped explicitly.
  if (candidate.evidenceClass != null && candidate.evidenceClass !== row.evidenceClass) return false;
  if (candidate.evidenceClass == null && row.evidenceClass === EVIDENCE_CLASSES.REFERENCE_PROFILE_ESTIMATE) return false;
  return true;
}

/** Blocked reasons that mean "installed configuration not known well enough"; estimates may cover them. */
const ESTIMATE_ELIGIBLE_REASONS = new Set([
  'Unknown installed configuration',
  'Unknown installed epics',
  'Incomplete installed configuration',
]);

/** Shared completeness/manual-rank handling. Returns {row} or {blocked}. */
function completeCandidate(car, reference, profile, missing, base) {
  let result = preview(car, reference, profile, missing);
  let performanceOnly = false;
  const noEipPath = !!(car.raw?.noEip && profile > 0);

  if (noEipPath) {
    if (incomplete(reference, result)) {
      return {blocked: {...base, missing, result, reason: 'Incomplete reference'}};
    }
  } else if (car.raw?.manualRank != null) {
    const perfOk = PERF.every((key) => typeof result.stats[key] === 'number')
      && result.issues.every((issue) => issue.startsWith(RANK_EFFECT_ISSUE))
      && !!reference;
    if (!perfOk) {
      return {blocked: {...base, missing, result, reason: 'Manual rank override'}};
    }
    result = performanceOnlyCandidate(result, car.raw.manualRank);
    performanceOnly = true;
  } else if (incomplete(reference, result)) {
    return {blocked: {...base, missing, result, reason: 'Incomplete reference'}};
  }

  return {row: {...base, missing, result, performanceOnly, reason: null}};
}

/**
 * Map the read-time classification of the would-be candidate to a write stamp or a block reason.
 * Estimate/unsupported classes are never written by the installed path.
 */
function installedGate(evidence) {
  const evidenceClass = evidence.calculationEvidence;
  switch (evidenceClass) {
    case EVIDENCE_CLASSES.EXACT_REFERENCE_ENDPOINT:
    case EVIDENCE_CLASSES.INSTALLED_CONFIGURATION_CALCULATION:
      return {evidenceClass, reason: null};
    case EVIDENCE_CLASSES.REFERENCE_PROFILE_ESTIMATE:
      return {
        evidenceClass: null,
        reason: evidence.configurationCompleteness === COMPLETENESS.UNKNOWN
          ? 'Unknown installed configuration'
          : 'Incomplete installed configuration',
      };
    case EVIDENCE_CLASSES.UNSUPPORTED:
      return {
        evidenceClass: null,
        reason: evidence.reasons.includes('package_inconsistent_with_endpoint')
          ? 'Installed parts inconsistent with endpoint'
          : 'Unsupported installed configuration',
      };
    case EVIDENCE_CLASSES.TRACKER_OBSERVATION:
    case null:
      return {evidenceClass: null, reason: 'Unsupported installed configuration'};
    default: {
      const unknown = evidenceClass;
      throw new Error('Unknown evidence class: ' + unknown);
    }
  }
}

function planInstalledRow(car, reference, profile, base) {
  const derived = deriveMissingEpics(car, reference, profile);
  if (!derived.ok) return {blocked: {...base, missing: null, reason: derived.reason}};

  const built = completeCandidate(car, reference, profile, derived.missing, base);
  if (built.blocked) return built;

  const {row} = built;
  const evidence = classifyCandidateEvidence({
    ...car,
    quickCandidate: {
      profile: row.profile,
      missing: row.missing,
      ...row.result,
      revision: car.revision,
      performanceOnly: row.performanceOnly,
    },
  }, reference);
  const gate = installedGate(evidence);
  if (!gate.evidenceClass) {
    // Unknown/incomplete installs have no trustworthy missing map; the preview result stays visible.
    const missing = ESTIMATE_ELIGIBLE_REASONS.has(gate.reason) ? null : row.missing;
    return {blocked: {...base, missing, result: row.result, reason: gate.reason}};
  }
  return {row: {...row, evidenceClass: gate.evidenceClass}};
}

/**
 * Explicit Reference-Profile Estimate: selected upgStar profile stats, no installed-parts claim.
 * An operator noEip flag is honored for the missing map, but the class stays an estimate.
 */
function planEstimateRow(car, reference, profile, base) {
  if (!Number.isInteger(profile) || profile < 0) return {blocked: {...base, missing: null, reason: 'Invalid profile'}};
  if (profile > 0) {
    if (!reference) return {blocked: {...base, missing: null, reason: 'Reference missing'}};
    if (!epicLimits(reference, profile)) return {blocked: {...base, missing: null, reason: 'Unknown EIP limits'}};
  }
  const missing = car.raw?.noEip && profile > 0 ? {...epicLimits(reference, profile)} : {};
  const built = completeCandidate(car, reference, profile, missing, base);
  if (built.blocked) return built;
  return {row: {...built.row, evidenceClass: EVIDENCE_CLASSES.REFERENCE_PROFILE_ESTIMATE}};
}

/**
 * @param {object[]} cars
 * @param {object} catalog
 * @param {{includeProfileEstimates?: boolean}} [options]
 *   includeProfileEstimates (default false): also generate Reference-Profile Estimate rows for
 *   active cars whose installed configuration is unknown or incomplete. Installed-path rows are
 *   unaffected; estimates never replace a supported installed-path result.
 */
export function planCandidateRefresh(cars, catalog = {}, {includeProfileEstimates = false} = {}) {
  const eligible = [];
  const blocked = [];
  const unchanged = [];

  for (const car of cars) {
    if (!car?.active) continue;
    const profile = car.raw?.upgStar;
    const reference = catalog?.[car.raw?.carId];
    const base = {
      id: car.raw.carId,
      name: car.raw.car,
      profile,
      missing: {},
      result: blankResult(),
      reason: null,
      revision: car.revision,
      performanceOnly: false,
      evidenceClass: null,
    };

    if (car.raw?.evo || car.raw?.oc) {
      blocked.push({
        ...base,
        reason: 'modifier configuration',
        result: preview(car, reference, Number.isInteger(profile) ? profile : 0, {}),
      });
      continue;
    }

    let outcome = planInstalledRow(car, reference, profile, base);
    if (outcome.blocked && includeProfileEstimates && ESTIMATE_ELIGIBLE_REASONS.has(outcome.blocked.reason)) {
      const estimate = planEstimateRow(car, reference, profile, base);
      outcome = estimate.row ? estimate : {blocked: outcome.blocked};
    }

    if (outcome.blocked) {
      blocked.push(outcome.blocked);
    } else if (isUnchanged(car, outcome.row)) {
      unchanged.push(outcome.row);
    } else {
      eligible.push(outcome.row);
    }
  }

  return {eligible, blocked, unchanged};
}

/**
 * Writes quickCandidate for selected eligible ids. Skips blocked and unchanged rows.
 * Pass the same includeProfileEstimates used for the preview; the plan is recomputed here.
 */
export function applyCandidateRefresh(state, {catalog, ids, includeProfileEstimates = false} = {}) {
  const next = structuredClone(state);
  const calcCatalog = catalog || next.catalog || {};
  const selected = new Set(ids || []);
  const plan = planCandidateRefresh(next.cars, calcCatalog, {includeProfileEstimates});
  const eligible = new Map(plan.eligible.map((row) => [row.id, row]));

  for (const id of selected) {
    const row = eligible.get(id);
    if (!row) continue;
    const car = next.cars.find((item) => item.raw.carId === id);
    if (!car) continue;
    const reference = calcCatalog[id];
    car.quickCandidate = {
      profile: row.profile,
      missing: row.missing,
      ...row.result,
      evidenceClass: row.evidenceClass,
      revision: car.revision,
      recorded: new Date().toISOString(),
      performanceOnly: !!row.performanceOnly,
      calculation_policy_release: reference?.release_id ?? null,
      calculation_policy_provider: reference?.provider ?? null,
    };
  }

  return next;
}

/** Counts for the preview. Blocked cars stay grouped by reason, not listed one by one. */
export function summarizeRefreshPlan(plan) {
  const counts = new Map();
  for (const row of plan?.blocked || []) {
    const reason = row?.reason || 'Blocked';
    counts.set(reason, (counts.get(reason) || 0) + 1);
  }
  const estimates = (plan?.eligible || [])
    .filter((row) => row?.evidenceClass === EVIDENCE_CLASSES.REFERENCE_PROFILE_ESTIMATE).length;
  return {
    estimates,
    eligible: plan?.eligible?.length || 0,
    blocked: plan?.blocked?.length || 0,
    unchanged: plan?.unchanged?.length || 0,
    reasons: [...counts.entries()]
      .map(([reason, count]) => ({reason, count}))
      .sort((a, b) => a.reason.localeCompare(b.reason) || b.count - a.count),
  };
}

/** Ids the explicit apply may write. Blocked and unchanged rows are omitted. */
export function eligibleRefreshIds(plan) {
  return (plan?.eligible || [])
    .map((row) => row?.id)
    .filter((id) => id != null && id !== '');
}
