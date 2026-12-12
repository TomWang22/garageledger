import test from 'node:test';
import assert from 'node:assert/strict';
import {investment, investmentBreakdown} from '../src/analytics.js';
import {planBatch} from '../src/batch-config.js';
import {resolveCompareSide} from '../src/compare-modes.js';
import {
  draftFromParts,
  presetDraft,
  setDraftValue,
  slotLimits,
  validateDraft,
} from '../src/configuration-editor.js';
import {EVIDENCE_CLASSES, classifyCandidateEvidence} from '../src/configuration-evidence.js';
import {customBuildRemaining} from '../src/custom-build-costs.js';
import {estimateCustomBuildStats} from '../src/custom-build-estimate.js';
import {applyPlayerPreset, limitsAtStar} from '../src/custom-build-presets.js';
import {classifyVehicle, planGarageCompletion} from '../src/garage-completion.js';
import {
  STANDARD_COMPLETION,
  classifyStandardCompletion,
  garageResourceSummary,
} from '../src/garage-progression.js';
import {confirmGoldMaxConfigurations, goldMaxConfigurationEligibility} from '../src/gold-max-config.js';
import {epicSlotLabels, legacyEpicCapErrors} from '../src/legacy-parts.js';
import {confirmManualConfigurations, manualConfigurationEligibility} from '../src/manual-config.js';
import {confirmNoEipConfigurations, noEipConfigurationEligibility} from '../src/no-eip-config.js';
import {catalogSelectionDraft, suggestConfiguration} from '../src/onboarding.js';
import {epicCapBlockReason, knownEpicCapsAt} from '../src/owned-star-slot-limits.js';
import {applyQuick, preview} from '../src/quick-config.js';
import {deriveMissingEpics, planCandidateRefresh} from '../src/refresh-candidates.js';
import {
  applicableEipSlotsThroughProfile,
  confirmSelectedProfiles,
  partsThroughProfile,
} from '../src/selected-profile-config.js';
import {STOCK_PART_METRICS} from '../src/stock-config.js';

const METRICS = STOCK_PART_METRICS;
const ID = 'parity';
const epic = (topSpeed, acceleration, handling, nitro) => ({top_speed: topSpeed, acceleration, handling, nitro});
const stats = (rank, speed, acceleration, handling, nitro) => ({rank, top_speed_mph: speed, acceleration, handling, nitro});

const STOCK = stats(1000, 150, 60, 40, 30);
const P3 = stats(2000, 180, 70, 50, 40);
const GOLD = stats(3000, 200, 80, 60, 50);
const NO_EIP = stats(2800, 196, 78, 60, 48);

const CAPS_AT_3 = epic(1, 0, 0, 0);
const CAPS_AT_4 = epic(2, 1, 0, 1);

function row(metric, kind, slot, requiredStars, credits) {
  return {metric, kind, slot, required_stars: requiredStars, credits};
}

/** Stage k needs k★; common 1 @1★, 2 @3★; rare 1 @2★. Epics: top speed @3★/@4★, acceleration and nitro @4★. */
function schedule() {
  const rows = [];
  for (const metric of METRICS) {
    for (let slot = 1; slot <= 4; slot++) rows.push(row(metric, 'stage', slot, slot, 100 * slot));
    rows.push(row(metric, 'common', 1, 1, 50));
    rows.push(row(metric, 'common', 2, 3, 70));
    rows.push(row(metric, 'rare', 1, 2, 90));
  }
  rows.push(row('top_speed', 'epic', 1, 3, 500));
  rows.push(row('top_speed', 'epic', 2, 4, 600));
  rows.push(row('acceleration', 'epic', 1, 4, 700));
  rows.push(row('nitro', 'epic', 1, 4, 800));
  return rows;
}

function reference({at3 = CAPS_AT_3, at4 = CAPS_AT_4} = {}) {
  return {
    car_id: ID,
    name: 'Parity',
    release_id: 'asec:parity',
    provider: 'ASEC',
    max_stars: 4,
    stock_stats: STOCK,
    max_stats: GOLD,
    no_eip_stats: NO_EIP,
    raw: {
      game_version_compatible: true,
      upgrade_costs_complete: true,
      upgrade_costs: schedule(),
      star_profiles: {3: {stats: P3, epic: at3}, 4: {stats: GOLD, epic: at4}},
      epic_effects: Object.fromEntries(METRICS.map((metric) => [metric, {
        stat_gain: 1,
        stat_validated: true,
        rank_gain: 10,
        rank_validated: true,
      }])),
    },
  };
}

/** Profile publishes 3 top-speed EIPs at 4★; the schedule has 2. 3★ agrees. */
const conflictAt4 = () => reference({at4: epic(3, 1, 0, 1)});
/** Profile publishes 2 top-speed EIPs at 3★; the schedule has 1 through 3★. */
const conflictAt3 = () => reference({at3: epic(2, 0, 0, 0)});
/** 4★ publishes only top speed and the schedule is incomplete, so the other 4★ caps are unknown. */
function unknownAt4() {
  const ref = reference({at4: {top_speed: 2}});
  ref.raw.upgrade_costs_complete = false;
  return ref;
}
const withoutMaxStars = (ref) => {
  delete ref.max_stars;
  return ref;
};

function car(stars, {parts = {}, upgStar = stars, ...raw} = {}) {
  return {
    active: true,
    revision: 1,
    status: 'missing',
    current: null,
    history: [],
    class: 'B',
    maxStars: 4,
    build: 'Unknown',
    parts,
    evoParts: {},
    raw: {carId: ID, car: 'Parity', locked: false, evo: false, oc: false, noEip: false, star: stars, upgStar, ...raw},
  };
}

function installed(ref, stars, epics) {
  const parts = partsThroughProfile(ref, stars, 'none_installed');
  for (const metric of METRICS) parts[metric].epic = epics[metric];
  return parts;
}

const epicOf = (limits) => Object.fromEntries(METRICS.map((metric) => [metric, limits[metric].epic]));
const sum = (map) => METRICS.reduce((total, metric) => total + map[metric], 0);
const state = (...cars) => ({schema: 'garageledger-1', cars, imports: [], catalog: {}});

/** Every workspace's applicable epic count at `stars`, for a car owned and profiled at that star. */
function applicableByWorkspace(ref, stars) {
  const noEip = car(stars, {noEip: true});
  return {
    customBuild: epicOf(limitsAtStar(ref, stars)),
    advancedValidation: epicOf(slotLimits(ref, stars)),
    legacyParts: epicSlotLabels(ref, stars),
    quickConfig: preview(car(stars), ref, stars).slots,
    selectedProfileAndManual: applicableEipSlotsThroughProfile(ref, stars),
    onboarding: catalogSelectionDraft(ref, {ownedStars: stars, upgradeProfile: stars, preset: 'custom'}).epicRequirements,
    refreshNoEip: deriveMissingEpics(noEip, ref, stars).missing,
    batchNoEip: planBatch([noEip], {[ID]: ref})[0].missing,
  };
}

function assertWorkspacesAgree(ref, stars, caps) {
  assert.deepEqual(knownEpicCapsAt(ref, stars), caps, `resolver at ${stars}★`);
  for (const [workspace, value] of Object.entries(applicableByWorkspace(ref, stars))) {
    assert.deepEqual(value, caps, `${workspace} at ${stars}★`);
  }

  const full = installed(ref, stars, caps);
  const fullCar = car(stars, {parts: full});
  assert.equal(validateDraft(draftFromParts(full, stars), {car: fullCar, reference: ref}).ok, true, `save validation at ${stars}★`);
  assert.deepEqual(legacyEpicCapErrors(full, ref, stars), [], `legacy parts at ${stars}★`);
  assert.equal(
    classifyStandardCompletion(fullCar, ref),
    stars === 4 ? STANDARD_COMPLETION.GOLD_MAX : STANDARD_COMPLETION.FULLY_UPGRADED_AT_STARS,
    `analytics completion at ${stars}★`,
  );
  const plan = planCandidateRefresh([fullCar], {[ID]: ref});
  assert.deepEqual(plan.eligible.map((entry) => [entry.id, entry.evidenceClass]), [[ID, EVIDENCE_CLASSES.EXACT_REFERENCE_ENDPOINT]]);

  const over = installed(ref, stars, {...caps, top_speed: caps.top_speed + 1});
  const overCar = car(stars, {parts: over});
  const overDraft = validateDraft(draftFromParts(over, stars), {car: overCar, reference: ref});
  assert.deepEqual(overDraft.errors.map((error) => error.field), ['top_speed.epic']);
  assert.deepEqual(legacyEpicCapErrors(over, ref, stars).map((error) => error.attribute), ['top_speed']);
  assert.equal(deriveMissingEpics(overCar, ref, stars).reason, 'Invalid installed epics');
  assert.equal(classifyStandardCompletion(overCar, ref), STANDARD_COMPLETION.UNKNOWN_UNSUPPORTED);

  const regularsOnly = car(stars, {parts: installed(ref, stars, epic(0, 0, 0, 0))});
  const summary = garageResourceSummary({cars: [regularsOnly], catalog: {[ID]: ref}});
  const maxCaps = knownEpicCapsAt(ref, 4);
  // Analytics needs max-star caps for both counts, so a max-star conflict leaves them unknown.
  assert.equal(summary.installableEips.sum, maxCaps ? sum(caps) : null, `installable EIPs at ${stars}★`);
  assert.equal(summary.futureEips.sum, maxCaps ? sum(maxCaps) - sum(caps) : null, `future EIPs at ${stars}★`);
}

test('consistent caps: every workspace reports the same applicable EIPs at 3★ and 4★', () => {
  const ref = reference();
  assertWorkspacesAgree(ref, 3, CAPS_AT_3);
  assertWorkspacesAgree(ref, 4, CAPS_AT_4);
  const gold = car(4, {parts: installed(ref, 4, CAPS_AT_4)});
  assert.equal(investmentBreakdown(gold, ref).eip.total_applicable, sum(knownEpicCapsAt(ref, 4)));
});

test('consistent caps keep the prior cost totals', () => {
  const ref = reference();
  const atThree = car(3, {parts: installed(ref, 3, epic(0, 0, 0, 0))});
  // 3★ owned: one 3★ top-speed EIP (500) left now; 4★ adds four stage-4 slots (1600) plus three EIPs (2100).
  const current = customBuildRemaining(atThree.parts, ref, {target: 'current_stars', ownedStars: 3});
  assert.deepEqual([current.complete, current.credits, current.parts], [true, 500, {common: 0, rare: 0, epic: 1}]);
  const gold = customBuildRemaining(atThree.parts, ref, {target: 'gold_max', ownedStars: 3});
  assert.deepEqual([gold.complete, gold.credits, gold.futureParts], [true, 4200, {common: 0, rare: 0, epic: 3, credits: 3700}]);
  assert.deepEqual(investment(atThree, ref), {
    installed: 3240,
    remaining: 4200,
    known: 32,
    total: 32,
    knownInstalled: 3240,
    knownRemaining: 4200,
  });
  const regularsOnly = car(3, {parts: installed(ref, 3, epic(0, 0, 0, 0))});
  assert.equal(garageResourceSummary({cars: [regularsOnly], catalog: {[ID]: ref}}).remainingCredits.sum, 4200);
});

test('a 4★ top-speed cap conflict fails closed at 4★ in every workspace and still agrees at 3★', () => {
  const ref = conflictAt4();
  assertWorkspacesAgree(ref, 3, CAPS_AT_3);

  assert.equal(knownEpicCapsAt(ref, 4), null);
  assert.equal(epicCapBlockReason(ref, 4), 'EIP cap conflict');
  const byWorkspace = applicableByWorkspace(ref, 4);
  assert.equal(byWorkspace.customBuild.top_speed, null);
  assert.deepEqual(byWorkspace.advancedValidation, byWorkspace.customBuild);
  assert.deepEqual(byWorkspace.quickConfig, byWorkspace.customBuild);
  assert.deepEqual(byWorkspace.legacyParts, {...byWorkspace.customBuild, top_speed: 'conflict'});
  assert.equal(byWorkspace.selectedProfileAndManual, null);
  assert.equal(byWorkspace.onboarding, null);
  assert.equal(byWorkspace.refreshNoEip, null);
  assert.deepEqual(byWorkspace.batchNoEip, {});

  const noEip = car(4, {noEip: true});
  assert.equal(deriveMissingEpics(noEip, ref, 4).reason, 'EIP cap conflict');
  assert.equal(planBatch([noEip], {[ID]: ref})[0].reason, 'EIP cap conflict');
  assert.equal(catalogSelectionDraft(ref, {ownedStars: 4, upgradeProfile: 4, preset: 'custom'}).epicRequirementsBlock, 'EIP cap conflict');
  assert.equal(suggestConfiguration(noEip, ref).reason, 'EIP cap conflict');
  assert.equal(resolveCompareSide(noEip, {[ID]: ref}, 'subject', 'reference_vs_reference').stats, null);
  assert.throws(() => applyQuick(state(noEip), ID, 4, CAPS_AT_4, {catalog: {[ID]: ref}}));

  const goldParts = installed(reference(), 4, CAPS_AT_4);
  const goldCar = car(4, {parts: goldParts});
  const withEpic = setDraftValue(draftFromParts({}, 4), 'top_speed', 'epic', '2');
  assert.deepEqual(validateDraft(withEpic, {car: goldCar, reference: ref}).errors.map((error) => error.message), ['EIP cap conflict']);
  assert.deepEqual(legacyEpicCapErrors(goldParts, ref, 4).map((error) => error.message), ['EIP cap conflict']);
  assert.equal(classifyStandardCompletion(goldCar, ref), STANDARD_COMPLETION.UNKNOWN_UNSUPPORTED);
  assert.equal(garageResourceSummary({cars: [goldCar], catalog: {[ID]: ref}}).installableEips.sum, null);

  for (const kind of ['gold_max', 'no_eip']) {
    assert.equal(presetDraft(kind, {car: goldCar, reference: ref, profile: 4}).reason, 'EIP cap conflict', kind);
  }
  assert.equal(applyPlayerPreset('gold_max', {car: goldCar, reference: ref}).reason, 'EIP cap conflict');
  const emptyCar = car(4);
  assert.ok(goldMaxConfigurationEligibility(emptyCar, {[ID]: ref}).reasons.includes('eip_cap_conflict'));
  assert.deepEqual(confirmGoldMaxConfigurations(state(emptyCar), [ID], {[ID]: ref}).confirmed, []);
  assert.ok(noEipConfigurationEligibility(noEip, {[ID]: ref}).reasons.includes('eip_cap_conflict'));
  assert.deepEqual(confirmNoEipConfigurations(state(noEip), [ID], {[ID]: ref}).confirmed, []);

  const candidate = {
    profile: 4,
    missing: {},
    revision: goldCar.revision,
    stats: GOLD,
    provenance: [{method: 'direct_endpoint', endpoint: 'star_profile_4'}],
  };
  assert.equal(
    classifyCandidateEvidence({...goldCar, quickCandidate: candidate}, reference()).calculationEvidence,
    EVIDENCE_CLASSES.EXACT_REFERENCE_ENDPOINT,
  );
  assert.notEqual(
    classifyCandidateEvidence({...goldCar, quickCandidate: candidate}, ref).calculationEvidence,
    EVIDENCE_CLASSES.EXACT_REFERENCE_ENDPOINT,
  );
  assert.deepEqual(planCandidateRefresh([goldCar], {[ID]: ref}).eligible, []);

  const review = classifyVehicle(emptyCar, {[ID]: ref});
  assert.equal(review.category, 'eip_configuration_review');
  assert.ok(review.blockers.includes('eip_cap_conflict'));
});

test('unknown 4★ caps send the car to EIP review, never the standard-upgrade ready batch', () => {
  const ref = unknownAt4();
  assert.equal(knownEpicCapsAt(ref, 4), null);
  assert.equal(epicCapBlockReason(ref, 4), 'Unknown EIP limits');
  assert.deepEqual(knownEpicCapsAt(ref, 3), CAPS_AT_3);

  for (const noEip of [false, true]) {
    const atFour = car(4, {noEip});
    const review = classifyVehicle(atFour, {[ID]: ref});
    assert.equal(review.category, 'eip_configuration_review', `noEip=${noEip}`);
    assert.ok(review.blockers.includes('unknown_eip_limits'), `noEip=${noEip}`);
    assert.notEqual(review.ready, true, `noEip=${noEip}`);
    assert.equal(planGarageCompletion([atFour], {[ID]: ref}).summary.automaticallyCalculable, 0, `noEip=${noEip}`);
  }

  const conflict = classifyVehicle(car(4), {[ID]: conflictAt4()});
  assert.equal(conflict.category, 'eip_configuration_review');
  assert.ok(conflict.blockers.includes('eip_cap_conflict'));
  assert.ok(!conflict.blockers.includes('unknown_eip_limits'));
});

test('gold-max pricing without max_stars still checks EIP caps at the highest priced star', () => {
  const atThree = car(3, {parts: installed(reference(), 3, epic(0, 0, 0, 0))});
  const remaining = (ref) => customBuildRemaining(atThree.parts, ref, {target: 'gold_max', ownedStars: 3});
  const consistent = remaining(withoutMaxStars(reference()));
  assert.deepEqual([consistent.complete, consistent.credits], [true, 4200]);
  const conflict = remaining(withoutMaxStars(conflictAt4()));
  assert.deepEqual([conflict.complete, conflict.credits], [false, null]);
  assert.match(conflict.disclosure, /EIP caps are unknown or in conflict for top_speed/);
});

test('a cap conflict hides EIP counts and Custom Build totals but keeps investment credit arithmetic', () => {
  const consistent = reference();
  const conflict = conflictAt4();
  const atThree = car(3, {parts: installed(consistent, 3, epic(0, 0, 0, 0))});
  assert.deepEqual(investment(atThree, conflict), investment(atThree, consistent));
  const breakdown = investmentBreakdown(atThree, conflict);
  assert.equal(breakdown.credits.remaining, 4200);
  assert.deepEqual(breakdown.eip, {total_applicable: null, installed: null, remaining: null, status: 'unknown'});
  assert.equal(breakdown.import_parts.remaining.epic, null);
  assert.equal(investmentBreakdown(atThree, consistent).eip.total_applicable, 4);

  assert.equal(customBuildRemaining(atThree.parts, conflict, {target: 'current_stars', ownedStars: 3}).credits, 500);
  assert.equal(customBuildRemaining(atThree.parts, conflict, {target: 'gold_max', ownedStars: 3}).credits, null);
  assert.equal(garageResourceSummary({cars: [atThree], catalog: {[ID]: conflict}}).remainingCredits.sum, null);
});

test('the optional estimate drops only the attribute whose cap is in conflict', () => {
  const installedEpics = epic(1, 0, 0, 0);
  const on = (ref) => estimateCustomBuildStats({reference: ref, ownedStars: 4, installedEpics, enabled: true});
  assert.deepEqual(Object.keys(on(reference()).attributes), ['top_speed', 'acceleration', 'nitro']);
  assert.deepEqual(Object.keys(on(conflictAt4()).attributes), ['acceleration', 'nitro']);
  assert.equal(estimateCustomBuildStats({reference: conflictAt4(), ownedStars: 4, installedEpics}).reason, 'disabled');
});

test('a selected-profile cap conflict refuses all-installed and manual confirmation at that profile', () => {
  const ref = conflictAt3();
  const selected = car(4, {upgStar: 3});
  const all = confirmSelectedProfiles(state(selected), [{id: ID, eipState: 'all_installed'}], {[ID]: ref});
  assert.deepEqual(all.rejected, [{id: ID, reasons: ['eip_cap_conflict']}]);
  const unknown = confirmSelectedProfiles(state(selected), [{id: ID, eipState: 'unknown'}], {[ID]: ref});
  assert.deepEqual(unknown.confirmed, [ID]);
  assert.equal(unknown.state.cars[0].configurationConfirmation.applicable_eip_slots, null);
  assert.equal(unknown.state.cars[0].configurationConfirmation.catalog_confirmed_zero_eip_slots, false);

  const manual = car(4, {upgStar: 3, manualRank: 2100});
  assert.ok(manualConfigurationEligibility(manual, {[ID]: ref}).reasons.includes('eip_cap_conflict'));
  const confirmed = confirmManualConfigurations(state(manual), [{id: ID, eipCounts: epic(0, 0, 0, 0)}], {[ID]: ref});
  assert.deepEqual(confirmed.confirmed, []);
  assert.deepEqual(confirmed.rejected[0].reasons, ['eip_cap_conflict']);

  const consistentManual = confirmManualConfigurations(state(manual), [{id: ID, eipCounts: epic(1, 0, 0, 0)}], {[ID]: reference()});
  assert.deepEqual(consistentManual.confirmed, [ID]);
  assert.deepEqual(consistentManual.state.cars[0].configurationConfirmation.applicable_eip_slots, CAPS_AT_3);
});
