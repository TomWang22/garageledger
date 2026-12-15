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
import {
  PERFORMANCE_CATEGORIES,
  classifyCollectionPerformanceSource,
  performanceCategoryHint,
  performanceCategoryLabel,
} from './collection-source-taxonomy.js';
import {CONFIRMATION_STATUSES, confirmationStatus} from './confirmation-provenance.js';
import {EVIDENCE_CLASSES, classifyCandidateEvidence, evidenceLabel} from './configuration-evidence.js';
import {EVO_PRODUCT_GATE} from './evo-product-gate.js';
import {evoCatalogCapability, evoRecordedInstalled} from './collection-evo.js';
import {isEvoConfigurationIncomplete} from './evo-configuration.js';
import {evoActiveOnCar, resolveSavedBuildForWorkspace} from './saved-build-resolution.js';

export {PERFORMANCE_CATEGORIES};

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

/**
 * Collection Auto source → Overview performance category.
 * Unknown / non-Auto identifiers classify as unavailable (never verified, never throw).
 */
export function performanceCategory(source) {
  return classifyCollectionPerformanceSource(source).category;
}

export function performanceLabel(category) {
  return performanceCategoryLabel(category);
}

export function performanceHint(category) {
  return performanceCategoryHint(category);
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
/**
 * EVO evidence axes, each counted independently (one car may be in several):
 * catalog-capable, historical import flag, unlocked, EVO Tuned active,
 * fully equipped, and calculable on Home/Analytics. A historical flag is never
 * read as equipped; equipped is never read as calculable.
 */
export function evoDisclosureTallies({
  cars = [],
  catalog = {},
  estimateEnabled = false,
  evoGate = EVO_PRODUCT_GATE,
  workspaceEndpointPref = null,
} = {}) {
  const tally = {total: cars.length, capable: 0, historicalFlag: 0, unlocked: 0, active: 0, equipped: 0, calculable: 0};
  for (const car of cars) {
    if (evoCatalogCapability(car, catalog).capable) tally.capable++;
    if (evoRecordedInstalled(car)) tally.historicalFlag++;
    if (car?.evo_configuration?.unlock === 'unlocked') tally.unlocked++;
    if (!evoActiveOnCar(car)) continue;
    tally.active++;
    if (!isEvoConfigurationIncomplete(car.evo_configuration)) tally.equipped++;
    const saved = resolveSavedBuildForWorkspace(car, catalog, {
      surface: 'homeAnalytics',
      estimateEnabled: estimateEnabled === true,
      gate: evoGate,
      workspaceEndpointPref,
    });
    if (saved?.evo?.available === true) tally.calculable++;
  }
  return tally;
}

export function overviewTallies({
  cars = [],
  records = [],
  catalog = {},
  estimateEnabled = false,
  evoGate = EVO_PRODUCT_GATE,
  workspaceEndpointPref = null,
} = {}) {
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
  const sourceDiagnostics = [];
  for (const car of cars) {
    confirmation[confirmationStatus(car.configurationConfirmation?.kind).status]++;
    const shown = resolveCollectionStats(car, {
      mode: 'Auto',
      catalog,
      estimateEnabled: estimateEnabled === true,
      surface: 'homeAnalytics',
      evoGate,
      workspaceEndpointPref,
    });
    const classified = classifyCollectionPerformanceSource(shown.source);
    const category = PERFORMANCE_CATEGORIES.includes(classified.category)
      ? classified.category
      : 'unavailable';
    performance[category]++;
    if (classified.diagnostic) {
      sourceDiagnostics.push({
        carId: car?.raw?.carId ?? null,
        source: classified.source,
        diagnostic: classified.diagnostic,
      });
    }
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
    evo: evoDisclosureTallies({cars, catalog, estimateEnabled, evoGate, workspaceEndpointPref}),
    sourceDiagnostics,
  };
}
