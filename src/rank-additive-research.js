/**
 * RESEARCH ONLY. Offline additive rank evaluator for source-reported A9 rank
 * references (`rk` regular-stage rows and `pr` import-part rows).
 *
 * Not imported by Auto, Collection sort, Compare, Analytics, verified evidence,
 * or candidate generation. Output is never a validated rank: provenance stays
 * `source_reported`, validation stays unset, and `rank_validated` is always
 * false. Endpoint reconciliation is bookkeeping against published full
 * packages and is reported separately from any independent observation.
 *
 * Model (incremental reading, see 2026-12-11 full-rank reconciliation audit):
 *   rank = stock
 *        + Σ_attr Σ_{i < stage[attr]} rk[i][attr]
 *        + Σ_attr (common[attr]·pr[attr][0] + rare[attr]·pr[attr][1] + epic[attr]·pr[attr][2])
 *
 * Per-attribute stage separability is not observed in any reference point
 * (every published package has uniform stages), so non-uniform stages are
 * evaluated but flagged as an unvalidated assumption.
 */
import {resolveOwnedStarSlotLimits} from './owned-star-slot-limits.js';
import {STOCK_PART_METRICS} from './stock-config.js';

export const RESEARCH_ATTRIBUTES = Object.freeze([...STOCK_PART_METRICS]);
export const RESEARCH_PART_KINDS = Object.freeze(['common', 'rare', 'epic']);
export const RESEARCH_COMPONENTS = Object.freeze(['stage', ...RESEARCH_PART_KINDS]);

export const RANK_PROVENANCE = Object.freeze({
  SOURCE_REPORTED: 'source_reported',
  ENDPOINT_RECONCILED: 'endpoint_reconciled',
  INDEPENDENTLY_VALIDATED: 'independently_validated',
});

export const ENDPOINT_STATUS = Object.freeze({
  RECONCILED: 'endpoint_reconciled',
  NOT_RECONCILED: 'not_reconciled',
  INSUFFICIENT_DATA: 'insufficient_data',
  NOT_CHECKED: 'not_checked',
});

export const VALIDATION_UNSET = 'unset';

/** ASEC/A9 endpoint disagreements. Rank differs with identical stats, stages, and parts. */
export const SOURCE_CONFLICT_CAR_IDS = Object.freeze([
  'lamborghini-murcielago-lp-640-roadster',
  'lamborghini-aventador-svj-roadster',
]);

export const WITHHOLD_REASONS = Object.freeze([
  'source_conflict',
  'evo_unsupported',
  'oc_unsupported',
  'evo_oc_unknown',
  'missing_rk',
  'missing_pr',
  'missing_stock_rank',
  'owned_stars_unknown',
  'installed_counts_unknown',
  'stage_exceeds_rk',
  'regular_caps_unknown',
  'regular_exceeds_cap',
  'epic_cap_conflict',
  'epic_cap_unknown',
  'epic_exceeds_cap',
]);

/** Installed-count sources that are not independent of the rank being tested. */
export const NON_INDEPENDENT_COUNT_SOURCES = Object.freeze([
  'inferred_from_rank',
  'catalog_package_assumed',
  'acceptance_tooling',
]);

export function withholdReasonText(reason) {
  switch (reason) {
    case 'source_conflict': return 'ASEC and A9 disagree on this car’s rank; no estimate';
    case 'evo_unsupported': return 'EVO parts are outside the rank reference';
    case 'oc_unsupported': return 'Overclock is outside the rank reference';
    case 'evo_oc_unknown': return 'EVO/OC status not recorded';
    case 'missing_rk': return 'Regular-stage rank rows missing or malformed';
    case 'missing_pr': return 'Import-part rank rows missing or malformed';
    case 'missing_stock_rank': return 'Stock rank missing';
    case 'owned_stars_unknown': return 'Owned stars unknown';
    case 'installed_counts_unknown': return 'Installed counts incomplete';
    case 'stage_exceeds_rk': return 'Installed stage beyond the rank reference rows';
    case 'regular_caps_unknown': return 'Owned-star regular caps unknown';
    case 'regular_exceeds_cap': return 'Installed regular upgrades exceed owned-star caps';
    case 'epic_cap_conflict': return 'EIP cap conflict';
    case 'epic_cap_unknown': return 'Unknown EIP limits';
    case 'epic_exceeds_cap': return 'Installed EIPs exceed owned-star caps';
    default: {
      const unreachable = /** @type {never} */ (reason);
      throw new Error(`Unhandled withhold reason: ${unreachable}`);
    }
  }
}

const isCount = (n) => Number.isInteger(n) && n >= 0;

export function validRk(rk) {
  return Array.isArray(rk) && rk.length > 0
    && rk.every((row) => Array.isArray(row) && row.length === RESEARCH_ATTRIBUTES.length && row.every(Number.isInteger));
}

export function validPr(pr) {
  return Array.isArray(pr) && pr.length === RESEARCH_ATTRIBUTES.length
    && pr.every((row) => Array.isArray(row) && row.length === RESEARCH_PART_KINDS.length && row.every(Number.isInteger));
}

function installedComplete(installed) {
  if (!installed || typeof installed !== 'object') return false;
  return RESEARCH_ATTRIBUTES.every((attr) => RESEARCH_COMPONENTS.every((kind) => isCount(installed[attr]?.[kind])));
}

/** Uniform installed state (every attribute equal), as published star packages are. */
export function uniformInstalled({stage = 0, common = 0, rare = 0, epic = 0} = {}) {
  return Object.fromEntries(RESEARCH_ATTRIBUTES.map((attr) => [attr, {stage, common, rare, epic}]));
}

/** Installed state from a catalog star profile (`stage` scalar, per-attribute part counts). */
export function installedFromProfile(profile, {withEpic = true} = {}) {
  if (!profile || !Number.isInteger(profile.stage)) return null;
  const out = {};
  for (const attr of RESEARCH_ATTRIBUTES) {
    const common = profile.common?.[attr];
    const rare = profile.rare?.[attr];
    const epic = withEpic ? profile.epic?.[attr] : 0;
    if (![common, rare, epic].every(isCount)) return null;
    out[attr] = {stage: profile.stage, common, rare, epic};
  }
  return out;
}

/**
 * Pure arithmetic. Assumes inputs already pass the gates in evaluateAdditiveRank.
 * Returns component totals plus a per-attribute breakdown.
 */
export function additiveComponents(rk, pr, installed) {
  const byAttribute = {};
  const totals = {stage: 0, common: 0, rare: 0, epic: 0};
  RESEARCH_ATTRIBUTES.forEach((attr, a) => {
    const state = installed[attr];
    let stage = 0;
    for (let i = 0; i < state.stage; i += 1) stage += rk[i][a];
    const row = {
      stage,
      common: state.common * pr[a][0],
      rare: state.rare * pr[a][1],
      epic: state.epic * pr[a][2],
    };
    byAttribute[attr] = row;
    for (const kind of RESEARCH_COMPONENTS) totals[kind] += row[kind];
  });
  return {totals, byAttribute};
}

function profileAt(entry, star) {
  const maps = [entry?.star_profiles, entry?.raw?.star_profiles];
  for (const map of maps) {
    const hit = map?.[star] ?? map?.[String(star)];
    if (hit) return hit;
  }
  return null;
}

function stockRankOf(entry) {
  const rank = entry?.stock_stats?.rank;
  return Number.isInteger(rank) ? rank : null;
}

/**
 * Bookkeeping only: does the additive model reproduce every published package
 * rank (each star profile, no-EIP, gold-max) for this car? Never validation.
 */
export function reconcileEndpoints(catalogEntry, rankReference) {
  const stock = stockRankOf(catalogEntry);
  const {rk, pr} = rankReference || {};
  const maxStars = catalogEntry?.max_stars;
  if (stock == null || !validRk(rk) || !validPr(pr) || !Number.isInteger(maxStars)) {
    return {status: ENDPOINT_STATUS.INSUFFICIENT_DATA, points: 0, exact: 0};
  }
  let points = 0;
  let exact = 0;
  const check = (installed, actual) => {
    if (!installed || !Number.isInteger(actual)) return;
    if (RESEARCH_ATTRIBUTES.some((attr) => installed[attr].stage > rk.length)) return;
    const {totals} = additiveComponents(rk, pr, installed);
    points += 1;
    if (stock + totals.stage + totals.common + totals.rare + totals.epic === actual) exact += 1;
  };
  for (let star = 1; star <= maxStars; star += 1) {
    const profile = profileAt(catalogEntry, star);
    if (profile) check(installedFromProfile(profile), profile.stats?.rank);
  }
  const maxProfile = profileAt(catalogEntry, maxStars);
  if (maxProfile) {
    check(installedFromProfile(maxProfile, {withEpic: false}), catalogEntry.no_eip_stats?.rank);
    check(installedFromProfile(maxProfile), catalogEntry.max_stats?.rank);
  }
  if (points === 0) return {status: ENDPOINT_STATUS.INSUFFICIENT_DATA, points, exact};
  return {status: exact === points ? ENDPOINT_STATUS.RECONCILED : ENDPOINT_STATUS.NOT_RECONCILED, points, exact};
}

function referenceRelease(release) {
  return Object.freeze({
    provider: release?.provider ?? null,
    rank_table_version: release?.rank_table_version ?? null,
    details_version: release?.details_version ?? null,
    details_acquired_at: release?.details_acquired_at ?? null,
    game_version: release?.game_version ?? null,
    game_version_compatible: release?.game_version_compatible === true,
  });
}

function provenanceFor(rankReference, endpoint) {
  return Object.freeze({
    research_only: true,
    source: RANK_PROVENANCE.SOURCE_REPORTED,
    model: 'additive_incremental_rk_pr',
    reference_release: referenceRelease(rankReference?.reference_release),
    endpoint_reconciliation: Object.freeze({scope: 'published_full_packages_only', ...endpoint}),
    validation: Object.freeze({status: VALIDATION_UNSET, rank_validated: false}),
  });
}

function capChecks(catalogEntry, ownedStars, installed, reasons) {
  const resolved = resolveOwnedStarSlotLimits(catalogEntry, ownedStars);
  const caps = {};
  let regularUnknown = false;
  let regularOver = false;
  let epicConflict = false;
  let epicUnknown = false;
  let epicOver = false;
  for (const attr of RESEARCH_ATTRIBUTES) {
    const limit = resolved.limits[attr];
    const meta = resolved.epicMeta[attr];
    caps[attr] = {stage: limit.stage, common: limit.common, rare: limit.rare, epic: limit.epic, epic_state: meta.state};
    for (const kind of ['stage', 'common', 'rare']) {
      if (!isCount(limit[kind])) regularUnknown = true;
      else if (installed && isCount(installed[attr]?.[kind]) && installed[attr][kind] > limit[kind]) regularOver = true;
    }
    switch (meta.state) {
      case 'conflict': epicConflict = true; break;
      case 'unknown': epicUnknown = true; break;
      case 'zero':
      case 'positive':
        if (installed && isCount(installed[attr]?.epic) && installed[attr].epic > limit.epic) epicOver = true;
        break;
      default: {
        const unreachable = /** @type {never} */ (meta.state);
        throw new Error(`Unhandled epic cap state: ${unreachable}`);
      }
    }
  }
  if (regularUnknown) reasons.push('regular_caps_unknown');
  if (regularOver) reasons.push('regular_exceeds_cap');
  if (epicConflict) reasons.push('epic_cap_conflict');
  else if (epicUnknown) reasons.push('epic_cap_unknown');
  if (epicOver) reasons.push('epic_exceeds_cap');
  return caps;
}

/**
 * Predict rank for one installed configuration. Withholds (predicted_rank null)
 * whenever any gate fails; all applicable reasons are listed.
 *
 * @param {object} input
 * @param {object} input.catalogEntry details car: car_id, max_stars, stock_stats.rank, star_profiles, upgrade_costs
 * @param {{rk:number[][], pr:number[][], reference_release?:object}} input.rankReference
 * @param {number} input.ownedStars
 * @param {Record<string,{stage:number,common:number,rare:number,epic:number}>} input.installed
 * @param {boolean|null} input.evo
 * @param {boolean|null} input.oc
 * @param {boolean} [input.sourceConflict]
 * @param {boolean} [input.checkEndpoints=true]
 */
export function evaluateAdditiveRank({
  catalogEntry,
  rankReference,
  ownedStars,
  installed,
  evo = null,
  oc = null,
  sourceConflict = false,
  checkEndpoints = true,
}) {
  const reasons = [];
  const carId = catalogEntry?.car_id ?? null;
  if (sourceConflict === true || SOURCE_CONFLICT_CAR_IDS.includes(carId)) reasons.push('source_conflict');
  if (evo === true) reasons.push('evo_unsupported');
  if (oc === true) reasons.push('oc_unsupported');
  if (evo !== true && oc !== true && (evo !== false || oc !== false)) reasons.push('evo_oc_unknown');

  const rk = rankReference?.rk;
  const pr = rankReference?.pr;
  const rkOk = validRk(rk);
  const prOk = validPr(pr);
  if (!rkOk) reasons.push('missing_rk');
  if (!prOk) reasons.push('missing_pr');
  const stock = stockRankOf(catalogEntry);
  if (stock == null) reasons.push('missing_stock_rank');

  const complete = installedComplete(installed);
  if (!complete) reasons.push('installed_counts_unknown');
  if (complete && rkOk && RESEARCH_ATTRIBUTES.some((attr) => installed[attr].stage > rk.length)) {
    reasons.push('stage_exceeds_rk');
  }

  let caps = null;
  if (!isCount(ownedStars)) reasons.push('owned_stars_unknown');
  else caps = capChecks(catalogEntry, ownedStars, complete ? installed : null, reasons);

  const endpoint = checkEndpoints
    ? reconcileEndpoints(catalogEntry, rankReference)
    : {status: ENDPOINT_STATUS.NOT_CHECKED, points: 0, exact: 0};
  const provenance = provenanceFor(rankReference, endpoint);

  const assumptions = [];
  if (complete && !RESEARCH_ATTRIBUTES.every((attr) => installed[attr].stage === installed[RESEARCH_ATTRIBUTES[0]].stage)) {
    assumptions.push('per_attribute_stage_separability_unobserved');
  }
  assumptions.push('partial_configurations_unvalidated');

  if (reasons.length > 0) {
    return Object.freeze({
      car_id: carId,
      status: 'withheld',
      withheld_reasons: Object.freeze(reasons),
      predicted_rank: null,
      components: null,
      caps,
      assumptions: Object.freeze(assumptions),
      provenance,
      rank_validated: false,
    });
  }

  const {totals, byAttribute} = additiveComponents(rk, pr, installed);
  return Object.freeze({
    car_id: carId,
    status: 'predicted',
    withheld_reasons: Object.freeze([]),
    predicted_rank: stock + totals.stage + totals.common + totals.rare + totals.epic,
    components: Object.freeze({stock, ...totals, by_attribute: byAttribute}),
    caps,
    assumptions: Object.freeze(assumptions),
    provenance,
    rank_validated: false,
  });
}

/**
 * The single component that differs between two installed states, or null
 * when zero or several components moved or the move is not exactly +1.
 */
export function singleComponentChange(before, after) {
  if (!installedComplete(before) || !installedComplete(after)) return null;
  const moved = [];
  for (const attr of RESEARCH_ATTRIBUTES) {
    for (const kind of RESEARCH_COMPONENTS) {
      if (before[attr][kind] !== after[attr][kind]) moved.push({attribute: attr, kind, from: before[attr][kind], to: after[attr][kind]});
    }
  }
  if (moved.length !== 1 || moved[0].to - moved[0].from !== 1) return null;
  return moved[0];
}

/** Source-reported rank for exactly one +1 change. */
export function predictedSingleComponentDelta(rankReference, change) {
  const {rk, pr} = rankReference || {};
  const a = RESEARCH_ATTRIBUTES.indexOf(change?.attribute);
  if (a < 0) return null;
  switch (change.kind) {
    case 'stage':
      return validRk(rk) && change.from < rk.length ? rk[change.from][a] : null;
    case 'common':
    case 'rare':
    case 'epic':
      return validPr(pr) ? pr[a][RESEARCH_PART_KINDS.indexOf(change.kind)] : null;
    default: {
      const unreachable = /** @type {never} */ (change.kind);
      throw new Error(`Unhandled component: ${unreachable}`);
    }
  }
}

/**
 * Why a recorded observation cannot count as independent evidence. Empty when
 * it may be compared (comparison still never sets validation).
 */
export function evidenceIndependenceIssues(record) {
  const issues = [];
  if (!record || typeof record !== 'object') return ['record_missing'];
  if (typeof record.car_id !== 'string' || !record.car_id) issues.push('car_id_missing');
  if (SOURCE_CONFLICT_CAR_IDS.includes(record.car_id)) issues.push('source_conflict');
  if (!isCount(record.owned_stars)) issues.push('owned_stars_missing');
  if (!installedComplete(record.installed)) issues.push('installed_counts_incomplete');
  if (typeof record.installed_counts_source !== 'string' || !record.installed_counts_source) {
    issues.push('installed_counts_source_missing');
  } else if (NON_INDEPENDENT_COUNT_SOURCES.includes(record.installed_counts_source)) {
    issues.push('installed_counts_not_independent');
  }
  if (!Number.isInteger(record.actual_in_game_rank)) issues.push('actual_rank_missing');
  if (record.evo !== false) issues.push(record.evo === true ? 'evo_present' : 'evo_unrecorded');
  if (record.oc !== false) issues.push(record.oc === true ? 'oc_present' : 'oc_unrecorded');
  if (typeof record.game_version !== 'string' || !record.game_version) issues.push('game_version_missing');
  if (typeof record.observed_at !== 'string' || Number.isNaN(Date.parse(record.observed_at))) issues.push('observed_at_missing');
  return issues;
}

/**
 * Predicted vs actual for one evidence record. Residual = actual − predicted.
 * Validation stays unset regardless of the residual.
 */
export function compareEvidence({record, catalogEntry, rankReference}) {
  const issues = evidenceIndependenceIssues(record);
  const prediction = evaluateAdditiveRank({
    catalogEntry,
    rankReference,
    ownedStars: record?.owned_stars,
    installed: record?.installed,
    evo: record?.evo ?? null,
    oc: record?.oc ?? null,
  });
  const actual = Number.isInteger(record?.actual_in_game_rank) ? record.actual_in_game_rank : null;
  const residual = prediction.predicted_rank != null && actual != null ? actual - prediction.predicted_rank : null;
  return Object.freeze({
    car_id: record?.car_id ?? null,
    independent: issues.length === 0,
    independence_issues: Object.freeze(issues),
    prediction,
    actual_in_game_rank: actual,
    residual,
    validation: Object.freeze({status: VALIDATION_UNSET, rank_validated: false}),
  });
}

/**
 * Observed vs source-reported rank change for one before/after pair that moves
 * exactly one component by +1. EVO/OC must be false on both sides.
 */
export function compareSingleComponentDelta({delta, rankReference, carId = null}) {
  const issues = [];
  const before = delta?.before;
  const after = delta?.after;
  if (SOURCE_CONFLICT_CAR_IDS.includes(carId)) issues.push('source_conflict');
  const change = singleComponentChange(before?.installed, after?.installed);
  if (!change) issues.push('not_single_component');
  if (!Number.isInteger(before?.actual_in_game_rank) || !Number.isInteger(after?.actual_in_game_rank)) issues.push('actual_rank_missing');
  if (before?.evo !== false || after?.evo !== false || before?.oc !== false || after?.oc !== false) issues.push('evo_oc_not_clear');
  const predicted = change ? predictedSingleComponentDelta(rankReference, change) : null;
  if (change && predicted == null) issues.push(change.kind === 'stage' ? 'missing_rk' : 'missing_pr');
  const observed = issues.includes('actual_rank_missing') ? null : after.actual_in_game_rank - before.actual_in_game_rank;
  const usable = issues.length === 0;
  return Object.freeze({
    car_id: carId,
    usable,
    issues: Object.freeze(issues),
    change,
    predicted_delta: predicted,
    observed_delta: observed,
    residual: usable ? observed - predicted : null,
    validation: Object.freeze({status: VALIDATION_UNSET, rank_validated: false}),
  });
}
