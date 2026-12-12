import {referenceSchedule} from './analytics.js';
import {ownedStarCount} from './blueprint-inventory.js';
import {resolveBlueprintProgression} from './blueprint-progression.js';
import {CLASS_ORDER, classAccent} from './class-colors.js';
import {evoRecordedInstalled} from './collection-evo.js';
import {COMPLETENESS, partsCompleteness} from './configuration-evidence.js';
import {
  CONFIRMATION_STATUSES, confirmationStatus, isAcceptanceToolingProvenance,
} from './confirmation-provenance.js';
import {customBuildRemaining} from './custom-build-costs.js';
import {
  GOLD_MAX_ACCEPTANCE_PROVENANCE, goldMaxConfigurationEligibility, isGoldMaxPartsMatch,
} from './gold-max-config.js';
import {
  NO_EIP_ACCEPTANCE_PROVENANCE, isNoEipPartsMatch, noEipConfigurationEligibility,
} from './no-eip-config.js';
import {knownEpicCaps, resolveOwnedStarSlotLimits} from './owned-star-slot-limits.js';
import {partsThroughProfile, selectedProfileEligibility} from './selected-profile-config.js';
import {
  STOCK_ACCEPTANCE_PROVENANCE, STOCK_PART_KINDS, STOCK_PART_METRICS,
  isStockPartsConfirmedZero, stockConfigurationEligibility,
} from './stock-config.js';

export const STANDARD_COMPLETION = Object.freeze({
  STOCK: 'stock',
  PARTIAL_UPGRADES: 'partial_upgrades',
  REGULAR_MAXED_AT_STARS: 'regular_maxed_at_stars',
  NO_EIP_MAX: 'no_eip_max',
  PARTIAL_EIP: 'partial_eip',
  FULLY_UPGRADED_AT_STARS: 'fully_upgraded_at_stars',
  GOLD_MAX: 'gold_max',
  UNKNOWN_UNSUPPORTED: 'unknown_unsupported',
});

const C = STANDARD_COMPLETION;
const REGULAR_KINDS = STOCK_PART_KINDS.filter(kind => kind !== 'epic');
const isUnlocked = car => car?.active === true && !isLocked(car);
const isLocked = car => car?.raw?.locked === true;
const isTracked = car => isUnlocked(car) || isLocked(car);

function catalogMaxStars(ref) {
  const max = ref?.max_stars ?? ref?.raw?.max_stars ?? ref?.maxStars;
  return Number.isInteger(max) && max > 0 && max <= 6 ? max : null;
}

export function progressionClass(car, catalog = {}) {
  const ref = catalog?.[car?.raw?.carId];
  return classAccent(ref?.class ?? ref?.raw?.class ?? car?.class).label;
}

function starProgression(car, ref) {
  const owned = ownedStarCount(car);
  const max = catalogMaxStars(ref);
  if (owned === null || max === null || owned > max) return 'unknown';
  return owned === max ? 'atMax' : 'belowMax';
}

function evoStatus(car) {
  if (evoRecordedInstalled(car)) return 'installed';
  return car?.raw?.evo === false ? 'notInstalled' : 'unknown';
}

function validPartCount(installed, cap) {
  return installed == null || (Number.isInteger(installed) && installed >= 0 && installed <= cap);
}

/**
 * Compare recorded standard parts to cumulative limits at OWNED stars, not the
 * selected reference profile. Preset eligibility and provenance are separate:
 * e.g. EVO can block bulk confirmation without changing the standard parts.
 */
export function classifyStandardCompletion(car, catalogEntry) {
  if (!isUnlocked(car)) return C.UNKNOWN_UNSUPPORTED;
  const {parts} = car;
  const completeness = partsCompleteness(parts);
  if (completeness === COMPLETENESS.UNKNOWN) return C.UNKNOWN_UNSUPPORTED;
  if (isStockPartsConfirmedZero(parts)) return C.STOCK;

  const stars = starProgression(car, catalogEntry);
  if (stars === 'unknown' || catalogEntry?.raw?.game_version_compatible === false) return C.UNKNOWN_UNSUPPORTED;
  const owned = ownedStarCount(car);
  const resolved = resolveOwnedStarSlotLimits(catalogEntry, owned);
  const epicCaps = knownEpicCaps(resolved);
  const regularCaps = partsThroughProfile(catalogEntry, owned, 'none_installed');
  if (!regularCaps || !epicCaps) return C.UNKNOWN_UNSUPPORTED;

  const withinCaps = STOCK_PART_METRICS.every(metric => STOCK_PART_KINDS.every(kind => {
    const installed = parts[metric]?.[kind];
    const cap = kind === 'epic' ? epicCaps[metric] : regularCaps[metric][kind];
    return validPartCount(installed, cap);
  }));
  if (!withinCaps) return C.UNKNOWN_UNSUPPORTED;

  const regularMax = STOCK_PART_METRICS.every(metric => REGULAR_KINDS.every(
    kind => parts[metric]?.[kind] === regularCaps[metric][kind],
  ));
  if (completeness !== COMPLETENESS.COMPLETE) {
    return regularMax ? C.REGULAR_MAXED_AT_STARS : C.UNKNOWN_UNSUPPORTED;
  }
  if (!regularMax) return C.PARTIAL_UPGRADES;

  if (STOCK_PART_METRICS.every(metric => parts[metric].epic === epicCaps[metric])) {
    if (stars !== 'atMax') return C.FULLY_UPGRADED_AT_STARS;
    return isGoldMaxPartsMatch(parts, catalogEntry) ? C.GOLD_MAX : C.UNKNOWN_UNSUPPORTED;
  }
  if (STOCK_PART_METRICS.some(metric => parts[metric].epic > 0)) return C.PARTIAL_EIP;
  if (stars === 'atMax' && isNoEipPartsMatch(parts, catalogEntry)) return C.NO_EIP_MAX;
  return C.REGULAR_MAXED_AT_STARS;
}

function matchesNoEipMax(car, ref, standard) {
  // Gold-max cars with no applicable EIPs also match the no-EIP parts package.
  return standard === C.NO_EIP_MAX || (standard === C.GOLD_MAX && isNoEipPartsMatch(car.parts, ref));
}

function preparedFamily(kind) {
  if (!isAcceptanceToolingProvenance(kind)) return null;
  if (kind === GOLD_MAX_ACCEPTANCE_PROVENANCE) return 'goldMax';
  if (kind === NO_EIP_ACCEPTANCE_PROVENANCE) return 'noEip';
  if (kind === STOCK_ACCEPTANCE_PROVENANCE) return 'stock';
  return 'other';
}

function blueprintProgression(car, ref) {
  return resolveBlueprintProgression(car, ref?.raw?.blueprint_schedule ?? ref?.blueprint_schedule);
}

const zeroes = keys => Object.fromEntries(keys.map(key => [key, 0]));
const GOLD_EVO_KEYS = Object.freeze({
  installed: 'goldMaxWithEvo', notInstalled: 'goldMaxWithoutEvo', unknown: 'goldMaxEvoUnknown',
});
const PRESET_ELIGIBILITY = {
  stock: stockConfigurationEligibility,
  goldMax: goldMaxConfigurationEligibility,
  noEip: noEipConfigurationEligibility,
  selectedProfile: selectedProfileEligibility,
};

function emptyTallies() {
  return {
    ownership: {tracked: 0, unlocked: 0, locked: 0},
    stars: {atMax: 0, belowMax: 0, unknown: 0},
    standard: zeroes(Object.values(C)),
    evo: {installed: 0, notInstalled: 0, unknown: 0},
    packages: {noEipMax: 0, ...zeroes(Object.values(GOLD_EVO_KEYS))},
    confirmation: zeroes(Object.values(CONFIRMATION_STATUSES)),
    prepared: {goldMax: 0, noEip: 0, stock: 0, other: 0},
    presetEligible: zeroes(Object.keys(PRESET_ELIGIBILITY)),
    blueprints: {knownInventory: 0, unknownInventory: 0, readyToUnlock: 0, readyToStarUp: 0},
  };
}

function countOwnershipAndBlueprints(t, locked, bp) {
  t.ownership.tracked++;
  t.ownership[locked ? 'locked' : 'unlocked']++;
  t.blueprints[bp.balance === null ? 'unknownInventory' : 'knownInventory']++;
  if (bp.readyToUnlock) t.blueprints.readyToUnlock++;
  if (bp.readyToStarUp) t.blueprints.readyToStarUp++;
}

/**
 * `cars` is the active roster; `records` supplies current locked records and
 * may include the active cars as well. Use currentLockedCars(state) for locked
 * records if the workspace also contains historical, omitted roster entries.
 * Ownership and BP inventory cover both populations; other axes are unlocked-only.
 */
export function garageProgressionTallies({cars = [], records = [], catalog = {}} = {}) {
  const totals = emptyTallies();
  const byClass = Object.fromEntries(CLASS_ORDER.map(cls => [cls, emptyTallies()]));
  const bucketsFor = car => [totals, byClass[progressionClass(car, catalog)]];

  for (const car of cars) {
    if (!isUnlocked(car)) continue;
    const ref = catalog[car.raw?.carId];
    const bp = blueprintProgression(car, ref);
    const standard = classifyStandardCompletion(car, ref);
    const stars = starProgression(car, ref);
    const evo = evoStatus(car);
    const kind = car.configurationConfirmation?.kind;
    const status = confirmationStatus(kind).status;
    const prepared = preparedFamily(kind);
    const noEipMax = matchesNoEipMax(car, ref, standard);
    // These are the existing preset gates, not evidence that parts were installed.
    const eligible = Object.entries(PRESET_ELIGIBILITY)
      .filter(([, eligibility]) => eligibility(car, catalog).ok)
      .map(([preset]) => preset);
    for (const t of bucketsFor(car)) {
      countOwnershipAndBlueprints(t, false, bp);
      t.stars[stars]++;
      t.standard[standard]++;
      t.evo[evo]++;
      t.confirmation[status]++;
      if (prepared) t.prepared[prepared]++;
      if (noEipMax) t.packages.noEipMax++;
      if (standard === C.GOLD_MAX) t.packages[GOLD_EVO_KEYS[evo]]++;
      for (const preset of eligible) t.presetEligible[preset]++;
    }
  }

  for (const car of records) {
    if (!isLocked(car)) continue;
    const ref = catalog[car.raw?.carId];
    const bp = blueprintProgression(car, ref);
    for (const t of bucketsFor(car)) countOwnershipAndBlueprints(t, true, bp);
  }
  return {...totals, byClass};
}

const PROGRESSION_PREDICATES = {
  tracked: isTracked,
  unlocked: isUnlocked,
  locked: isLocked,
  maximum: (car, ref) => isUnlocked(car) && starProgression(car, ref) === 'atMax',
  below_maximum: (car, ref) => isUnlocked(car) && starProgression(car, ref) === 'belowMax',
  unknown_stars: (car, ref) => isUnlocked(car) && starProgression(car, ref) === 'unknown',
  ...Object.fromEntries(Object.values(C).map(kind => [
    kind, (car, ref) => isUnlocked(car) && classifyStandardCompletion(car, ref) === kind,
  ])),
  not_gold_max: (car, ref) => isUnlocked(car) && classifyStandardCompletion(car, ref) !== C.GOLD_MAX,
  ...Object.fromEntries(Object.values(CONFIRMATION_STATUSES).map(status => [
    status, car => isUnlocked(car) && confirmationStatus(car.configurationConfirmation?.kind).status === status,
  ])),
  evo_installed: car => isUnlocked(car) && evoStatus(car) === 'installed',
  evo_not_installed: car => isUnlocked(car) && evoStatus(car) === 'notInstalled',
  evo_unknown: car => isUnlocked(car) && evoStatus(car) === 'unknown',
  gold_max_with_evo: (car, ref) => evoStatus(car) === 'installed' && classifyStandardCompletion(car, ref) === C.GOLD_MAX,
  gold_max_without_evo: (car, ref) => evoStatus(car) === 'notInstalled' && classifyStandardCompletion(car, ref) === C.GOLD_MAX,
  gold_max_evo_unknown: (car, ref) => evoStatus(car) === 'unknown' && classifyStandardCompletion(car, ref) === C.GOLD_MAX,
  no_eip_max_parts: (car, ref) => matchesNoEipMax(car, ref, classifyStandardCompletion(car, ref)),
  bp_ready: (car, ref) => isUnlocked(car) && blueprintProgression(car, ref).readyToStarUp,
  bp_ready_to_unlock: (car, ref) => isLocked(car) && blueprintProgression(car, ref).readyToUnlock,
  known_inventory: (car, ref) => isTracked(car) && blueprintProgression(car, ref).balance !== null,
  unknown_inventory: (car, ref) => isTracked(car) && blueprintProgression(car, ref).balance === null,
};

/** Match one tally bucket against a car and the same catalog map used to count it. */
export function progressionPredicate(kind) {
  if (!Object.hasOwn(PROGRESSION_PREDICATES, kind)) throw new Error(`Unknown garage progression kind: ${kind}`);
  const matches = PROGRESSION_PREDICATES[kind];
  return (car, catalog = {}) => matches(car, catalog?.[car?.raw?.carId]);
}

function compatibleReference(ref) {
  return ref != null && ref.game_version_compatible !== false && ref.raw?.game_version_compatible !== false;
}

function upgradeResources(car, ref) {
  if (!compatibleReference(ref) || referenceSchedule(ref).conflicts) return null;
  const owned = ownedStarCount(car);
  const max = catalogMaxStars(ref);
  if (!owned || max === null || owned > max) return null;
  const currentEips = knownEpicCaps(resolveOwnedStarSlotLimits(ref, owned));
  const maxEips = knownEpicCaps(resolveOwnedStarSlotLimits(ref, max));
  const regularCaps = partsThroughProfile(ref, owned, 'none_installed');
  if (!currentEips || !maxEips || !regularCaps) return null;
  if (STOCK_PART_METRICS.some(metric => !validPartCount(car.parts?.[metric]?.epic, currentEips[metric]))) return null;

  let installableEips = 0;
  let futureEips = 0;
  for (const metric of STOCK_PART_METRICS) {
    const installed = car.parts?.[metric]?.epic;
    const cap = currentEips[metric];
    if (cap > 0) {
      if (installed == null) installableEips = null;
      else if (installableEips !== null) installableEips += cap - installed;
    }
    // Future slots cannot be installed at the owned stars; their count is a
    // schedule requirement, independent of unknown installations at current stars.
    futureEips += maxEips[metric] - cap;
  }
  const regularCountsValid = STOCK_PART_METRICS.every(metric => REGULAR_KINDS.every(
    kind => validPartCount(car.parts?.[metric]?.[kind], regularCaps[metric][kind]),
  ));
  const remainingCredits = regularCountsValid
    ? customBuildRemaining(car.parts, ref, {target: 'gold_max', ownedStars: owned}).credits
    : null;
  return {installableEips, futureEips, remainingCredits};
}

const emptyResource = () => ({sum: null, known: 0, total: 0});

function addResource(resource, value) {
  resource.total++;
  if (!Number.isSafeInteger(value)) return;
  resource.known++;
  resource.sum = (resource.sum ?? 0) + value;
}

/** Partial totals with their own denominators. BP is for the next step only. */
export function garageResourceSummary({cars = [], records = [], catalog = {}} = {}) {
  const blueprintShortfall = emptyResource();
  const installableEips = emptyResource();
  const futureEips = emptyResource();
  const remainingCredits = emptyResource();
  function countBlueprints(car, ref) {
    const bp = blueprintProgression(car, ref);
    const compatible = compatibleReference(ref);
    if (isLocked(car)) {
      if (bp.unlock.kind !== 'key') addResource(blueprintShortfall, compatible ? bp.unlockShortfall : null);
      return;
    }

    // The policy-selected catalog determines whether an unlocked car needs BP.
    // A conflicting manual maximum cannot remove it from coverage.
    const max = catalogMaxStars(ref);
    const stars = starProgression(car, ref);
    const agreed = compatible && (car.maxStars ?? max) === max;
    if (agreed && stars === 'atMax') return;
    addResource(blueprintShortfall, agreed && stars === 'belowMax' && bp.maxStars === max ? bp.nextShortfall : null);
  }
  for (const car of cars) {
    if (!isUnlocked(car)) continue;
    const ref = catalog[car.raw?.carId];
    countBlueprints(car, ref);
    const upgrades = upgradeResources(car, ref);
    addResource(installableEips, upgrades?.installableEips);
    addResource(futureEips, upgrades?.futureEips);
    addResource(remainingCredits, upgrades?.remainingCredits);
  }
  for (const car of records) {
    if (isLocked(car)) countBlueprints(car, catalog[car.raw?.carId]);
  }
  return {blueprintShortfall, installableEips, futureEips, remainingCredits};
}

/**
 * Reporting only. Historical values are the ASEC-only revision-3 audit in
 * 2026-12-11-post40-usability-coordinated-design.md, not the source of any live tally.
 */
export function compareToHistoricalBaseline(tallies) {
  const {ownership, stars, evo, prepared, packages, confirmation} = tallies;
  const comparisons = {
    tracked: [ownership.tracked, 300],
    unlocked: [ownership.unlocked, 276],
    locked: [ownership.locked, 24],
    atMaxStars: [stars.atMax, 226],
    belowMaxStars: [stars.belowMax, 50],
    evoInstalled: [evo.installed, 13],
    goldMaxPrepared: [prepared.goldMax, 138],
    noEipPrepared: [prepared.noEip, 8],
    stockPrepared: [prepared.stock, 70],
    otherPrepared: [prepared.other, 11],
    notPrepared: [confirmation[CONFIRMATION_STATUSES.UNCONFIRMED], 49],
    goldMaxWithEvo: [packages.goldMaxWithEvo, 0],
    pending: [confirmation[CONFIRMATION_STATUSES.PENDING], 227],
    operatorConfirmed: [confirmation[CONFIRMATION_STATUSES.OPERATOR], 0],
  };
  return Object.fromEntries(Object.entries(comparisons).map(([key, [current, historical]]) => [
    key, {current, historical, delta: current - historical},
  ]));
}
