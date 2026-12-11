/**
 * Pure tallies for the Overview dashboard.
 *
 * Performance availability counts each car once, in the category Collection Auto actually
 * shows (collection-display.js). Stored calculated candidates are tallied separately by their
 * PR #31 evidence class, so a candidate count is never presented as a correctness count.
 * Configuration review status is an independent axis (confirmation-provenance.js).
 */
import {coverage} from './analytics.js';
import {CLASS_ORDER} from './class-colors.js';
import {compatibleQuickCandidate, resolveCollectionStats} from './collection-display.js';
import {CONFIRMATION_STATUSES, confirmationStatus} from './confirmation-provenance.js';
import {EVIDENCE_CLASSES, classifyCandidateEvidence, evidenceLabel} from './configuration-evidence.js';

export const PERFORMANCE_CATEGORIES = Object.freeze([
  'verified',
  'installed_calculation',
  'reference_endpoint',
  'tracker',
  'reference_estimate',
  'unavailable',
]);

export const CANDIDATE_CATEGORIES = Object.freeze([
  'exact_reference_endpoint',
  'installed_configuration_calculation',
  'reference_profile_estimate',
  'unsupported',
  'out_of_date',
]);

export const CONFIRMATION_CATEGORIES = Object.freeze([
  CONFIRMATION_STATUSES.OPERATOR,
  CONFIRMATION_STATUSES.PENDING,
  CONFIRMATION_STATUSES.UNCONFIRMED,
]);

const zeroes = (keys) => Object.fromEntries(keys.map((key) => [key, 0]));

export function classKey(car) {
  return CLASS_ORDER.includes(car?.class) ? car.class : 'Unknown';
}

/** Collection Auto source → Overview performance category. */
export function performanceCategory(source) {
  switch (source) {
    case 'verified':
    case 'installed_calculation':
    case 'reference_endpoint':
    case 'tracker':
    case 'reference_estimate':
    case 'unavailable':
      return source;
    case 'reference_stock':
    case 'reference_gold_max':
      throw new Error('Explicit reference mode is never an Auto source: ' + source);
    default: {
      const unknown = source;
      throw new Error('Unknown collection source: ' + unknown);
    }
  }
}

export function performanceLabel(category) {
  switch (category) {
    case 'verified':
      return 'Verified in-game';
    case 'installed_calculation':
      return evidenceLabel(EVIDENCE_CLASSES.INSTALLED_CONFIGURATION_CALCULATION);
    case 'reference_endpoint':
      return evidenceLabel(EVIDENCE_CLASSES.EXACT_REFERENCE_ENDPOINT);
    case 'tracker':
      return evidenceLabel(EVIDENCE_CLASSES.TRACKER_OBSERVATION);
    case 'reference_estimate':
      return evidenceLabel(EVIDENCE_CLASSES.REFERENCE_PROFILE_ESTIMATE);
    case 'unavailable':
      return 'Unavailable';
    default: {
      const unknown = category;
      throw new Error('Unknown performance category: ' + unknown);
    }
  }
}

export function performanceHint(category) {
  switch (category) {
    case 'verified':
      return 'Complete stats you confirmed against the game.';
    case 'installed_calculation':
      return 'Known installed parts with validated upgrade effects.';
    case 'reference_endpoint':
      return 'Recorded parts match a published profile. Not an in-game check.';
    case 'tracker':
      return 'Values displayed by the tracker, without rank. Unverified.';
    case 'reference_estimate':
      return 'Reference profile while installed parts are unknown.';
    case 'unavailable':
      return 'No honest source yet.';
    default: {
      const unknown = category;
      throw new Error('Unknown performance category: ' + unknown);
    }
  }
}

/** Stored candidate → evidence category; out of date when revision or release no longer match. */
export function candidateCategory(car, catalog) {
  if (!car?.quickCandidate) return null;
  if (!compatibleQuickCandidate(car, catalog)) return 'out_of_date';
  const evidence = classifyCandidateEvidence(car, catalog?.[car.raw?.carId]).calculationEvidence;
  switch (evidence) {
    case EVIDENCE_CLASSES.EXACT_REFERENCE_ENDPOINT:
    case EVIDENCE_CLASSES.INSTALLED_CONFIGURATION_CALCULATION:
    case EVIDENCE_CLASSES.REFERENCE_PROFILE_ESTIMATE:
    case EVIDENCE_CLASSES.UNSUPPORTED:
      return evidence;
    case EVIDENCE_CLASSES.TRACKER_OBSERVATION:
      throw new Error('A stored candidate is never a tracker observation');
    case null:
      return 'out_of_date';
    default: {
      const unknown = evidence;
      throw new Error('Unknown evidence class: ' + unknown);
    }
  }
}

export function candidateLabel(category) {
  switch (category) {
    case 'exact_reference_endpoint':
    case 'installed_configuration_calculation':
    case 'reference_profile_estimate':
      return evidenceLabel(category);
    case 'unsupported':
      return evidenceLabel(EVIDENCE_CLASSES.UNSUPPORTED);
    case 'out_of_date':
      return 'Out of date';
    default: {
      const unknown = category;
      throw new Error('Unknown candidate category: ' + unknown);
    }
  }
}

export function confirmationLabel(status) {
  switch (status) {
    case CONFIRMATION_STATUSES.OPERATOR:
      return 'Operator confirmed';
    case CONFIRMATION_STATUSES.PENDING:
      return 'Pending your confirmation';
    case CONFIRMATION_STATUSES.UNCONFIRMED:
      return 'Unconfirmed';
    default: {
      const unknown = status;
      throw new Error('Unknown confirmation status: ' + unknown);
    }
  }
}

export function confirmationHint(status) {
  switch (status) {
    case CONFIRMATION_STATUSES.OPERATOR:
      return 'Installed parts you approved yourself.';
    case CONFIRMATION_STATUSES.PENDING:
      return 'Set by acceptance tooling — not personal approval yet.';
    case CONFIRMATION_STATUSES.UNCONFIRMED:
      return 'No installed configuration confirmed.';
    default: {
      const unknown = status;
      throw new Error('Unknown confirmation status: ' + unknown);
    }
  }
}

/**
 * @param {object} args
 * @param {object[]} args.cars     active (unlocked) cars
 * @param {object[]} args.records  every garage record, used for locked ownership
 * @param {object}   args.catalog  policy-selected calculation catalog
 */
export function overviewTallies({cars = [], records = [], catalog = {}} = {}) {
  const ownership = Object.fromEntries(CLASS_ORDER.map((cls) => [cls, {unlocked: 0, locked: 0}]));
  for (const car of cars) ownership[classKey(car)].unlocked++;
  let locked = 0;
  for (const record of records) {
    if (!record?.raw?.locked) continue;
    ownership[classKey(record)].locked++;
    locked++;
  }

  const confirmation = zeroes(CONFIRMATION_CATEGORIES);
  const performance = zeroes(PERFORMANCE_CATEGORIES);
  const candidates = zeroes(CANDIDATE_CATEGORIES);
  let partialFields = 0;
  let candidateTotal = 0;
  for (const car of cars) {
    confirmation[confirmationStatus(car.configurationConfirmation?.kind).status]++;
    const shown = resolveCollectionStats(car, {mode: 'Auto', catalog});
    const category = performanceCategory(shown.source);
    performance[category]++;
    if (category !== 'unavailable' && shown.incomplete) partialFields++;
    const candidate = candidateCategory(car, catalog);
    if (candidate) {
      candidates[candidate]++;
      candidateTotal++;
    }
  }

  return {
    unlocked: cars.length,
    locked,
    ownership: CLASS_ORDER.map((cls) => ({cls, ...ownership[cls]})),
    confirmation: {...confirmation, total: cars.length},
    performance: {...performance, total: cars.length, available: cars.length - performance.unavailable, partialFields},
    candidates: {...candidates, total: candidateTotal},
    coverage: coverage(cars),
  };
}
