/**
 * Pure helpers for the Collection per-car Configuration editor.
 *
 * Draft values are input text: '' is unknown (null), '0' is an explicit zero.
 * Slot limits come from the catalog at owned stars; a limit of 0 is not applicable (N/A),
 * which is different from an applicable slot whose installed count is unknown.
 * Presets only change the draft. Nothing is written until confirmConfiguration, which makes a
 * single updateParts call (one revision bump) and then optionally one single-car candidate write
 * through the Refresh helpers. Verified status is never set; EIP effects are never invented.
 */
import {investment, investmentBreakdown, referenceStockToMax} from './analytics.js';
import {resolveCollectionStats} from './collection-display.js';
import {
  COMPLETENESS,
  EVIDENCE_CLASSES,
  evidenceLabel,
  packageMatchesEndpoint,
  partsCompleteness,
} from './configuration-evidence.js';
import {PLAYER_PRESET_KINDS, applyPlayerPreset, playerPresetOptions} from './custom-build-presets.js';
import {candidateFields} from './display-capture.js';
import {maxPartsFromReference} from './gold-max-config.js';
import {metrics, updateParts} from './model.js';
import {noEipPartsFromReference} from './no-eip-config.js';
import {applyCandidateRefresh, planCandidateRefresh} from './refresh-candidates.js';
import {epicCapBlockReason, resolveOwnedStarSlotLimits} from './owned-star-slot-limits.js';
import {scheduleMaxParts} from './schedule-parts.js';
import {partsThroughProfile} from './selected-profile-config.js';
import {STOCK_PART_KINDS, STOCK_PART_METRICS, emptyStockParts} from './stock-config.js';

export const PART_ATTRIBUTES = STOCK_PART_METRICS;
export const PART_KINDS = STOCK_PART_KINDS;
export const PRESET_KINDS = ['stock', 'selected_profile', 'no_eip', 'gold_max'];

const STAT_KEYS = metrics.map(([key]) => key);

/** Catalog-level blocks: no calculation is possible regardless of the installed parts. */
const BLOCKED_REASONS = new Set(['Reference missing', 'Unknown EIP limits', 'EIP cap conflict', 'Invalid profile', 'Car unavailable']);

function starProfile(reference, stars) {
  const profiles = reference?.raw?.star_profiles || reference?.star_profiles || {};
  return profiles[stars] || profiles[String(stars)] || null;
}

export function maxStarsOf(car, reference) {
  if (Number.isInteger(car?.maxStars)) return car.maxStars;
  if (Number.isInteger(reference?.max_stars)) return reference.max_stars;
  if (Number.isInteger(reference?.raw?.max_stars)) return reference.raw.max_stars;
  return null;
}

function findCar(state, carId) {
  return state?.cars?.find((car) => car.active && car.raw?.carId === carId) || null;
}

function mapParts(fn) {
  return Object.fromEntries(PART_ATTRIBUTES.map((attribute) => [
    attribute,
    Object.fromEntries(PART_KINDS.map((kind) => [kind, fn(attribute, kind)])),
  ]));
}

/**
 * Install caps at owned stars. Epic is null when unknown or in conflict;
 * 0 is not applicable. Identical to Custom Build limitsAtStar.
 */
export function slotLimits(reference, ownedStars) {
  return resolveOwnedStarSlotLimits(reference, ownedStars).limits;
}

export function draftFromParts(parts, profile) {
  return {
    profile,
    values: mapParts((attribute, kind) => {
      const value = parts?.[attribute]?.[kind];
      return value == null ? '' : String(value);
    }),
  };
}

export function draftFromCar(car) {
  return draftFromParts(car?.parts, Number.isInteger(car?.raw?.upgStar) ? car.raw.upgStar : 0);
}

export function setDraftValue(draft, attribute, kind, text) {
  return {
    ...draft,
    values: {...draft.values, [attribute]: {...draft.values?.[attribute], [kind]: text}},
  };
}

export function setDraftProfile(draft, profile) {
  return {...draft, profile};
}

/** '' → unknown. Only whole numbers ≥ 0 are accepted. */
export function parsePartValue(text) {
  const trimmed = String(text ?? '').trim();
  if (trimmed === '') return {value: null, error: null};
  if (!/^\d+$/.test(trimmed)) return {value: null, error: 'Whole number ≥ 0'};
  return {value: Number(trimmed), error: null};
}

function epicDraftError(state, value, limit, owned) {
  switch (state) {
    case 'conflict':
      return value == null ? null : 'EIP cap conflict';
    case 'unknown':
      return null;
    case 'zero':
    case 'positive':
      return value != null && limit != null && value > limit ? `Max ${limit} at ${owned}★` : null;
    default: {
      const unknown = /** @type {never} */ (state);
      throw new Error('Unknown epic cap state: ' + unknown);
    }
  }
}

/**
 * Validate the draft against owned stars and catalog slot limits.
 * N/A fields (limit 0) record an explicit 0 once anything else is known; an all-unknown draft
 * records {} so it stays "unknown installed configuration".
 * A conflicted epic cap rejects any recorded count. A blank epic stays unknown.
 */
export function validateDraft(draft, {car, reference} = {}) {
  const owned = car?.raw?.star;
  const maxStars = maxStarsOf(car, reference);
  const resolved = resolveOwnedStarSlotLimits(reference, owned);
  const limits = resolved.limits;
  const errors = [];
  const profile = draft?.profile;
  if (!Number.isInteger(profile) || profile < 0) {
    errors.push({field: 'profile', message: 'Selected profile must be a whole number of stars'});
  } else if (Number.isInteger(owned) && profile > owned) {
    errors.push({field: 'profile', message: `Selected profile ${profile}★ exceeds owned ${owned}★`});
  } else if (Number.isInteger(maxStars) && profile > maxStars) {
    errors.push({field: 'profile', message: `Selected profile ${profile}★ exceeds max ${maxStars}★`});
  }

  let anyKnown = false;
  const values = mapParts((attribute, kind) => {
    const limit = limits[attribute][kind];
    if (limit === 0) return undefined;
    const {value, error} = parsePartValue(draft?.values?.[attribute]?.[kind]);
    if (error) {
      errors.push({field: `${attribute}.${kind}`, attribute, kind, message: error});
      return null;
    }
    const capError = kind === 'epic'
      ? epicDraftError(resolved.epicMeta[attribute].state, value, limit, owned)
      : (value != null && limit != null && value > limit ? `Max ${limit} at ${owned}★` : null);
    if (capError) {
      errors.push({field: `${attribute}.${kind}`, attribute, kind, message: capError});
    }
    if (value != null) anyKnown = true;
    return value;
  });

  if (errors.length) return {ok: false, errors, parts: null, profile, limits};
  const parts = anyKnown
    ? mapParts((attribute, kind) => (values[attribute][kind] === undefined ? 0 : values[attribute][kind]))
    : {};
  return {ok: true, errors, parts, profile, limits};
}

function changeKind(before, after) {
  if (before === after) return 'unchanged';
  if (before == null) return 'unknown_to_value';
  if (after == null) return 'value_to_unknown';
  return 'changed';
}

/** Field-by-field diff of saved vs draft. null (unknown) and 0 (zero) are distinct values. */
export function diffConfiguration(car, validation) {
  const rows = [];
  for (const attribute of PART_ATTRIBUTES) {
    for (const kind of PART_KINDS) {
      const before = car?.parts?.[attribute]?.[kind] ?? null;
      const after = validation?.parts?.[attribute]?.[kind] ?? null;
      rows.push({attribute, kind, before, after, change: changeKind(before, after)});
    }
  }
  const beforeProfile = Number.isInteger(car?.raw?.upgStar) ? car.raw.upgStar : null;
  const profile = {before: beforeProfile, after: validation?.profile ?? null, changed: beforeProfile !== (validation?.profile ?? null)};
  const changedRows = rows.filter((row) => row.change !== 'unchanged');
  return {rows, changedRows, profile, changed: changedRows.length > 0 || profile.changed};
}

/**
 * One updateParts call → one revision bump. A changed selected profile is recorded in the
 * same revision; prior raw stays in the history entry updateParts pushed.
 */
export function recordConfiguration(state, carId, {parts, profile}) {
  const car = findCar(state, carId);
  if (!car) throw new Error('Car unavailable');
  const next = updateParts(state, carId, parts, car.evoParts ?? {});
  const saved = findCar(next, carId);
  if (Number.isInteger(profile) && profile !== saved.raw.upgStar) saved.raw = {...saved.raw, upgStar: profile};
  return next;
}

function supportedStats(stats, performanceOnly) {
  return Object.fromEntries(STAT_KEYS.map((key) => {
    const value = stats?.[key];
    if (key === 'rank' && performanceOnly) return [key, null];
    return [key, typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null];
  }));
}

function outcomeFor(evidenceClass) {
  switch (evidenceClass) {
    case EVIDENCE_CLASSES.EXACT_REFERENCE_ENDPOINT:
      return 'exact';
    case EVIDENCE_CLASSES.INSTALLED_CONFIGURATION_CALCULATION:
      return 'installed';
    case EVIDENCE_CLASSES.REFERENCE_PROFILE_ESTIMATE:
      return 'estimate';
    case EVIDENCE_CLASSES.TRACKER_OBSERVATION:
    case EVIDENCE_CLASSES.UNSUPPORTED:
    case null:
      return 'unsupported';
    default: {
      const unknown = evidenceClass;
      throw new Error('Unknown evidence class: ' + unknown);
    }
  }
}

function rowPlan(row, writable, includeProfileEstimates, installedBlockedReason) {
  return {
    outcome: outcomeFor(row.evidenceClass),
    evidenceClass: row.evidenceClass,
    label: evidenceLabel(row.evidenceClass),
    writable,
    includeProfileEstimates,
    reason: writable ? null : 'Candidate already current',
    installedBlockedReason,
    stats: supportedStats(row.result?.stats, row.performanceOnly),
    performanceOnly: !!row.performanceOnly,
  };
}

function endpointName(kind, profile) {
  switch (kind) {
    case 'stock':
      return 'stock';
    case 'star_profile':
      return `the full ${profile}★ package`;
    case 'no_eip':
      return 'no-EIP max';
    case 'gold_max':
      return 'gold-max';
    default: {
      const unknown = kind;
      throw new Error('Unknown endpoint kind: ' + unknown);
    }
  }
}

/** First published endpoint whose full package equals these parts, at any profile up to max. */
export function matchingEndpoint(parts, reference, maxStars) {
  if (partsCompleteness(parts) !== COMPLETENESS.COMPLETE) return null;
  const candidates = [{kind: 'stock', profile: 0}];
  for (let profile = 1; Number.isInteger(maxStars) && profile <= maxStars; profile++) {
    candidates.push({kind: 'star_profile', profile});
  }
  if (Number.isInteger(maxStars)) candidates.push({kind: 'no_eip', profile: maxStars}, {kind: 'gold_max', profile: maxStars});
  const match = candidates.find(({kind, profile}) => packageMatchesEndpoint(parts, reference, kind, profile));
  return match ? {...match, name: endpointName(match.kind, match.profile)} : null;
}

/** Plain reason for a known installed mix the planner cannot calculate. */
function unsupportedMixReason(car, reference, plannerReason) {
  const match = matchingEndpoint(car.parts, reference, maxStarsOf(car, reference));
  if (!match) return 'Not a published endpoint at the selected profile; per-part effects are not validated';
  if (match.profile !== car.raw?.upgStar) {
    return `Parts match ${match.name}; select ${match.profile === 0 ? 'Stock' : `${match.profile}★`} as the reference profile`;
  }
  return plannerReason;
}

/**
 * Post-save candidate plan for one car, via the same planner Refresh uses.
 * Installed path first; an explicit Reference-Profile Estimate only when the installed path is
 * blocked for unknown/incomplete installs. Non-writable plans carry no stats.
 */
export function candidatePlan(state, carId, catalog = {}) {
  const car = findCar(state, carId);
  const reference = catalog?.[carId];
  if (!car) return nonWritablePlan('blocked', 'Car unavailable', 'Car unavailable');
  if (!reference) return nonWritablePlan('blocked', 'Reference missing', 'Reference missing');
  const installed = planCandidateRefresh([car], catalog);
  const installedRow = installed.eligible[0] || installed.unchanged[0];
  if (installedRow) return rowPlan(installedRow, !!installed.eligible[0], false, null);
  const installedBlockedReason = installed.blocked[0]?.reason ?? null;
  const estimate = planCandidateRefresh([car], catalog, {includeProfileEstimates: true});
  const estimateRow = estimate.eligible[0] || estimate.unchanged[0];
  if (estimateRow) return rowPlan(estimateRow, !!estimate.eligible[0], true, installedBlockedReason);
  if (BLOCKED_REASONS.has(installedBlockedReason)) {
    return nonWritablePlan('blocked', installedBlockedReason, installedBlockedReason);
  }
  const completeMix = !car.raw?.evo && !car.raw?.oc && partsCompleteness(car.parts) === COMPLETENESS.COMPLETE;
  const reason = completeMix
    ? unsupportedMixReason(car, reference, installedBlockedReason)
    : (estimate.blocked[0]?.reason ?? installedBlockedReason);
  return nonWritablePlan('unsupported', reason, installedBlockedReason);
}

function nonWritablePlan(outcome, reason, installedBlockedReason) {
  return {
    outcome,
    evidenceClass: EVIDENCE_CLASSES.UNSUPPORTED,
    label: evidenceLabel(EVIDENCE_CLASSES.UNSUPPORTED),
    writable: false,
    includeProfileEstimates: false,
    reason,
    installedBlockedReason,
    stats: supportedStats(null, false),
    performanceOnly: false,
  };
}

/** Remaining credits/parts from installed counts only — independent of performance support. */
export function remainingCost(car, reference) {
  const inv = investment(car, reference);
  const breakdown = investmentBreakdown(car, reference);
  return {
    credits: inv.remaining,
    knownSlots: inv.known,
    totalSlots: inv.total,
    parts: breakdown.import_parts.status === 'known' ? breakdown.import_parts.remaining : null,
    eipRemaining: breakdown.eip.remaining,
    basis: breakdown.basis,
  };
}

/** Everything the edit step shows. Pure: simulates the save on a one-car copy, never on state. */
export function previewConfiguration(state, carId, draft, catalog = {}) {
  const car = findCar(state, carId);
  const reference = catalog?.[carId];
  const validation = validateDraft(draft, {car, reference});
  if (!car || !validation.ok) {
    return {validation, diff: null, plan: null, remaining: null, completeness: null};
  }
  const diff = diffConfiguration(car, validation);
  const simulated = recordConfiguration({cars: [car]}, carId, validation);
  return {
    validation,
    diff,
    plan: candidatePlan(simulated, carId, catalog),
    remaining: remainingCost({...car, parts: validation.parts}, reference),
    completeness: partsCompleteness(validation.parts),
  };
}

/** Default for "also write a fresh candidate": on for Exact, Installed, or explicit Estimate plans. */
export function defaultWriteCandidate(plan) {
  return !!plan?.writable;
}

/**
 * Explicit confirm: one updateParts (one revision bump), then an optional single-car candidate
 * write. Throws without changing anything when the draft is invalid or unchanged.
 */
export function confirmConfiguration(state, carId, draft, {catalog = {}, writeCandidate = false} = {}) {
  const car = findCar(state, carId);
  if (!car) throw new Error('Car unavailable');
  const validation = validateDraft(draft, {car, reference: catalog?.[carId]});
  if (!validation.ok) throw new Error(validation.errors[0].message);
  if (!diffConfiguration(car, validation).changed) throw new Error('No configuration changes to record');
  const saved = recordConfiguration(state, carId, validation);
  return writeCandidateAfterSave(saved, carId, {catalog, writeCandidate});
}

/**
 * Optional single-car candidate write after parts were saved. Candidate-only: it never touches
 * observed performance and is skipped unless the plan is writable.
 */
export function writeCandidateAfterSave(state, carId, {catalog = {}, writeCandidate = false} = {}) {
  const plan = candidatePlan(state, carId, catalog);
  const candidateWritten = !!(writeCandidate && plan.writable);
  const next = candidateWritten
    ? applyCandidateRefresh(state, {catalog, ids: [carId], includeProfileEstimates: plan.includeProfileEstimates})
    : state;
  return {state: next, plan, candidateWritten, revision: findCar(next, carId)?.revision ?? null};
}

function presetParts(kind, reference, profile) {
  switch (kind) {
    case 'stock':
      return emptyStockParts();
    case 'selected_profile':
      return partsThroughProfile(reference, profile, 'all_installed');
    case 'no_eip':
      return (reference?.no_eip_stats || reference?.raw?.no_eip_stats) ? noEipPartsFromReference(reference) : null;
    case 'gold_max':
      return maxPartsFromReference(reference);
    default: {
      const unknown = kind;
      throw new Error('Unknown preset: ' + unknown);
    }
  }
}

function presetProfile(kind, profile, maxStars) {
  switch (kind) {
    case 'stock':
      return 0;
    case 'selected_profile':
      return profile;
    case 'no_eip':
    case 'gold_max':
      return maxStars;
    default: {
      const unknown = kind;
      throw new Error('Unknown preset: ' + unknown);
    }
  }
}

function presetLabel(kind, profile) {
  switch (kind) {
    case 'stock':
      return 'Stock (all zero)';
    case 'selected_profile':
      return `Full ${profile}★ package`;
    case 'no_eip':
      return 'No-EIP max';
    case 'gold_max':
      return 'Gold-max';
    default: {
      const unknown = kind;
      throw new Error('Unknown preset: ' + unknown);
    }
  }
}

function presetBlocker(kind, {car, reference, profile, maxStars}) {
  if (!reference) return 'Reference missing';
  switch (kind) {
    case 'stock':
      return null;
    case 'selected_profile':
      return Number.isInteger(profile) && profile >= 1 ? null : 'Selected profile is stock';
    case 'no_eip':
    case 'gold_max':
      return Number.isInteger(maxStars) && car?.raw?.star === maxStars ? null : 'Requires owning max stars';
    default: {
      const unknown = kind;
      throw new Error('Unknown preset: ' + unknown);
    }
  }
}

function playerPresetAsEditorDraft(kind, ctx) {
  const result = applyPlayerPreset(kind, ctx);
  if (!result.ok) return {ok: false, reason: result.reason, draft: null};
  return {ok: true, reason: null, draft: draftFromParts(result.draft.parts, result.draft.profile)};
}

/** Draft-only preset. Never writes; the operator still reviews and confirms. */
export function presetDraft(kind, {car, reference, profile} = {}) {
  if (PLAYER_PRESET_KINDS.includes(kind)) {
    switch (kind) {
      case 'regulars_maxed_current':
      case 'maxed_custom_eip':
      case 'fully_upgraded_current':
        return playerPresetAsEditorDraft(kind, {car, reference, profile});
      case 'stock':
      case 'gold_max':
        break;
      default: {
        const _exhaustive = /** @type {never} */ (kind);
        throw new Error('Unknown player preset: ' + _exhaustive);
      }
    }
  }
  const maxStars = maxStarsOf(car, reference);
  const blocker = presetBlocker(kind, {car, reference, profile, maxStars});
  if (blocker) return {ok: false, reason: blocker, draft: null};
  const parts = presetParts(kind, reference, profile);
  if (!parts && !scheduleMaxParts(reference)) return {ok: false, reason: 'Reference schedule incomplete', draft: null};
  const epicReason = packageEpicReason(kind, reference, profile, maxStars);
  if (epicReason) return {ok: false, reason: epicReason, draft: null};
  if (!parts) return {ok: false, reason: 'Reference schedule incomplete', draft: null};
  return {ok: true, reason: null, draft: draftFromParts(parts, presetProfile(kind, profile, maxStars))};
}

function packageEpicReason(kind, reference, profile, maxStars) {
  switch (kind) {
    case 'stock':
      return null;
    case 'selected_profile':
      return epicCapBlockReason(reference, profile);
    case 'no_eip':
    case 'gold_max':
      return epicCapBlockReason(reference, maxStars);
    default: {
      const unknown = /** @type {never} */ (kind);
      throw new Error('Unknown preset: ' + unknown);
    }
  }
}

export function presetOptions(car, reference, profile) {
  const legacy = PRESET_KINDS.map((kind) => {
    const result = presetDraft(kind, {car, reference, profile});
    return {kind, label: presetLabel(kind, profile), ok: result.ok, reason: result.reason};
  });
  const player = playerPresetOptions(car, reference, profile)
    .filter((option) => !PRESET_KINDS.includes(option.kind));
  return [...legacy, ...player];
}

export {
  applyPlayerPreset,
  limitsAtStar,
  playerPresetOptions,
  retargetDraftProfile,
} from './custom-build-presets.js';

export {PLAYER_PRESET_KINDS};

function endpointStats(node) {
  if (!node) return null;
  const stats = supportedStats(node, false);
  return STAT_KEYS.some((key) => stats[key] != null) ? stats : null;
}

/**
 * Separate reference columns — each column is one source, never mixed.
 * Tracker and the active candidate describe saved state; references come straight from the catalog.
 */
export function comparisonColumns(car, catalog, profile) {
  const reference = catalog?.[car?.raw?.carId];
  const maxStars = maxStarsOf(car, reference);
  const tracker = candidateFields(car, {catalog});
  const candidate = resolveCollectionStats(car, {mode: 'Calculated', catalog});
  const profileNode = profile === 0
    ? (reference?.stock_stats || reference?.raw?.stock_stats)
    : starProfile(reference, profile)?.stats;
  const goldNode = reference?.max_stats || reference?.raw?.max_stats
    || (Number.isInteger(maxStars) ? starProfile(reference, maxStars)?.stats : null);
  const goldCost = referenceStockToMax(reference);
  return [
    {
      key: 'tracker',
      label: 'Tracker',
      stats: tracker ? endpointStats({...tracker, rank: null}) : null,
      note: tracker ? 'Unverified website capture' : 'No revision-aligned capture',
    },
    {
      key: 'candidate',
      label: 'Active candidate',
      stats: candidate.stats,
      note: candidate.disclosure ? `${candidate.label} · ${candidate.disclosure}` : candidate.label,
    },
    {
      key: 'profile',
      label: Number.isInteger(profile) ? (profile === 0 ? 'Stock reference' : `${profile}★ reference`) : 'Selected profile',
      stats: endpointStats(profileNode),
      note: 'Catalog endpoint',
    },
    {key: 'no_eip', label: 'No-EIP', stats: endpointStats(reference?.no_eip_stats || reference?.raw?.no_eip_stats), note: 'Catalog endpoint'},
    {
      key: 'gold_max',
      label: 'Gold-max',
      stats: endpointStats(goldNode),
      note: goldCost == null ? 'Catalog endpoint' : `Stock→max ${goldCost.toLocaleString('en-US')} credits`,
    },
  ];
}
