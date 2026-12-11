import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COMPLETENESS,
  ENDPOINT_KINDS,
  EVIDENCE_CLASSES,
  classifyCandidateEvidence,
  evidenceLabel,
  packageMatchesEndpoint,
  partsCompleteness,
} from '../src/configuration-evidence.js';
import {CONFIRMATION_STATUSES, confirmationStatus} from '../src/confirmation-provenance.js';

const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];
const RELEASE = 'asec:test';

/**
 * Schedule: stage slot k needs k stars; common 1 @1★ and 2 @3★; rare 1 @2★;
 * top_speed EIP slot 1 @4★ and slot 2 @5★. Other attributes have no EIP slots (N/A).
 */
function schedule() {
  const rows = [];
  for (const metric of METRICS) {
    for (let slot = 1; slot <= 5; slot++) rows.push({metric, kind: 'stage', slot, required_stars: slot});
    rows.push({metric, kind: 'common', slot: 1, required_stars: 1});
    rows.push({metric, kind: 'common', slot: 2, required_stars: 3});
    rows.push({metric, kind: 'rare', slot: 1, required_stars: 2});
  }
  rows.push({metric: 'top_speed', kind: 'epic', slot: 1, required_stars: 4});
  rows.push({metric: 'top_speed', kind: 'epic', slot: 2, required_stars: 5});
  return rows;
}

const stats = (rank, speed) => ({rank, top_speed_mph: speed, acceleration: 50, handling: 40, nitro: 30});

function reference(overrides = {}) {
  return {
    car_id: 'giulia',
    release_id: RELEASE,
    max_stars: 5,
    stock_stats: stats(1000, 180),
    no_eip_stats: stats(2761, 194.365),
    raw: {
      game_version_compatible: true,
      upgrade_costs_complete: true,
      upgrade_costs: schedule(),
      star_profiles: {
        4: {stats: stats(2386, 191.942), epic: {top_speed: 1, acceleration: 0, handling: 0, nitro: 0}},
        5: {stats: stats(2895, 195.11), epic: {top_speed: 2, acceleration: 0, handling: 0, nitro: 0}},
      },
      epic_effects: {top_speed: {stat_gain: 0.37, rank_gain: 17, stat_validated: false, rank_validated: false}},
      ...overrides,
    },
  };
}

function parts(stage, common, rare, epicTopSpeed) {
  return Object.fromEntries(METRICS.map((metric) => [
    metric,
    {stage, common, rare, epic: metric === 'top_speed' ? epicTopSpeed : 0},
  ]));
}

const STOCK = parts(0, 0, 0, 0);
const PROFILE_4 = parts(4, 2, 1, 1);
const NO_EIP = parts(5, 2, 1, 0);
const GOLD_MAX = parts(5, 2, 1, 2);

function car({parts: installed = {}, qc = null, kind, revision = 3, star = 5, upgStar = 4, raw = {}} = {}) {
  return {
    active: true,
    revision,
    raw: {carId: 'giulia', car: 'Giulia', star, upgStar, manualRank: 2844, ...raw},
    parts: installed,
    configurationConfirmation: kind ? {kind} : undefined,
    quickCandidate: qc ? {revision, release: RELEASE, ...qc} : null,
  };
}

const direct = (endpoint, profile, rank, speed) => ({
  profile,
  missing: {},
  stats: stats(rank, speed),
  provenance: [{method: 'direct_endpoint', endpoint}],
});

test('partsCompleteness: null, absent, and empty parts are unknown', () => {
  assert.equal(partsCompleteness(null), COMPLETENESS.UNKNOWN);
  assert.equal(partsCompleteness(undefined), COMPLETENESS.UNKNOWN);
  assert.equal(partsCompleteness({}), COMPLETENESS.UNKNOWN);
  const allNull = Object.fromEntries(METRICS.map((metric) => [
    metric,
    {stage: null, common: null, rare: null, epic: null},
  ]));
  assert.equal(partsCompleteness(allNull), COMPLETENESS.UNKNOWN);
});

test('partsCompleteness: zero is known, positive is known, any gap is partial', () => {
  assert.equal(partsCompleteness(STOCK), COMPLETENESS.COMPLETE);
  assert.equal(partsCompleteness(PROFILE_4), COMPLETENESS.COMPLETE);
  const gap = parts(4, 2, 1, 1);
  gap.nitro.epic = null;
  assert.equal(partsCompleteness(gap), COMPLETENESS.PARTIAL);
  const missingField = parts(4, 2, 1, 1);
  delete missingField.handling.rare;
  assert.equal(partsCompleteness(missingField), COMPLETENESS.PARTIAL);
  assert.equal(partsCompleteness({top_speed: {stage: 3}}), COMPLETENESS.PARTIAL);
  const invalid = parts(4, 2, 1, 1);
  invalid.top_speed.stage = -1;
  assert.equal(partsCompleteness(invalid), COMPLETENESS.PARTIAL);
});

test('packageMatchesEndpoint: stock needs explicit zeros, not unknown', () => {
  const ref = reference();
  assert.equal(packageMatchesEndpoint(STOCK, ref, 'stock', 0), true);
  assert.equal(packageMatchesEndpoint({}, ref, 'stock', 0), false);
  assert.equal(packageMatchesEndpoint(null, ref, 'stock', 0), false);
  assert.equal(packageMatchesEndpoint(parts(0, 0, 0, null), ref, 'stock', 0), false);
  assert.equal(packageMatchesEndpoint(parts(1, 0, 0, 0), ref, 'stock', 0), false);
  // Stock needs no schedule.
  assert.equal(packageMatchesEndpoint(STOCK, {car_id: 'x'}, 'stock', 0), true);
});

test('packageMatchesEndpoint: star profile needs full stage, common, rare, and epic package', () => {
  const ref = reference();
  assert.equal(packageMatchesEndpoint(PROFILE_4, ref, 'star_profile', 4), true);
  assert.equal(packageMatchesEndpoint(PROFILE_4, ref, 'star_profile', 5), false);
  assert.equal(packageMatchesEndpoint(parts(4, 2, 1, 0), ref, 'star_profile', 4), false, 'epic missing');
  assert.equal(packageMatchesEndpoint(parts(3, 2, 1, 1), ref, 'star_profile', 4), false, 'stage short');
  assert.equal(packageMatchesEndpoint(parts(4, 1, 1, 1), ref, 'star_profile', 4), false, 'common short');
  assert.equal(packageMatchesEndpoint(parts(4, 2, 0, 1), ref, 'star_profile', 4), false, 'rare short');
  assert.equal(packageMatchesEndpoint({}, ref, 'star_profile', 4), false);
  assert.equal(packageMatchesEndpoint(PROFILE_4, ref, 'star_profile', 0), false);
});

test('packageMatchesEndpoint: no sufficient evidence without a complete schedule', () => {
  const ref = reference({upgrade_costs_complete: false});
  assert.equal(packageMatchesEndpoint(PROFILE_4, ref, 'star_profile', 4), false);
  assert.equal(packageMatchesEndpoint(NO_EIP, ref, 'no_eip', 5), false);
  assert.equal(packageMatchesEndpoint(GOLD_MAX, ref, 'gold_max', 5), false);
  assert.equal(packageMatchesEndpoint(PROFILE_4, null, 'star_profile', 4), false);
});

test('packageMatchesEndpoint: no-EIP is max stage/common/rare with explicit epic zero at the max profile', () => {
  const ref = reference();
  assert.equal(packageMatchesEndpoint(NO_EIP, ref, 'no_eip', 5), true);
  assert.equal(packageMatchesEndpoint(GOLD_MAX, ref, 'no_eip', 5), false);
  assert.equal(packageMatchesEndpoint(NO_EIP, ref, 'no_eip', 4), false, 'not the max profile');
  assert.equal(packageMatchesEndpoint(parts(5, 2, 1, null), ref, 'no_eip', 5), false, 'epic unknown');
  assert.equal(packageMatchesEndpoint(NO_EIP, {...ref, no_eip_stats: undefined}, 'no_eip', 5), false);
});

test('packageMatchesEndpoint: gold-max is the full max package', () => {
  const ref = reference();
  assert.equal(packageMatchesEndpoint(GOLD_MAX, ref, 'gold_max', 5), true);
  assert.equal(packageMatchesEndpoint(NO_EIP, ref, 'gold_max', 5), false);
  assert.equal(packageMatchesEndpoint(GOLD_MAX, ref, 'gold_max', 4), false);
});

test('packageMatchesEndpoint rejects unknown endpoint kinds', () => {
  assert.deepEqual(ENDPOINT_KINDS, ['stock', 'star_profile', 'no_eip', 'gold_max']);
  assert.throws(() => packageMatchesEndpoint(STOCK, reference(), 'mystery', 0), /Unknown endpoint kind/);
});

test('Giulia fixture: empty parts with a profile-4 candidate is a reference-profile estimate', () => {
  const giulia = car({parts: {}, qc: {...direct('star_profile_4', 4, 2386, 191.942), performanceOnly: true}});
  const result = classifyCandidateEvidence(giulia, reference());
  assert.equal(result.calculationEvidence, EVIDENCE_CLASSES.REFERENCE_PROFILE_ESTIMATE);
  assert.notEqual(result.calculationEvidence, EVIDENCE_CLASSES.EXACT_REFERENCE_ENDPOINT);
  assert.notEqual(result.calculationEvidence, EVIDENCE_CLASSES.INSTALLED_CONFIGURATION_CALCULATION);
  assert.equal(result.configurationCompleteness, COMPLETENESS.UNKNOWN);
  assert.equal(result.endpoint, 'star_profile');
  assert.equal(result.endpointProfile, 4);
  assert.equal(result.installedAuthorized, false);
  assert.ok(result.reasons.includes('installed_configuration_unknown'));
  assert.equal(result.candidateFreshness.revisionAligned, true);
});

test('null parts are also an estimate; partial parts are an estimate with a distinct reason', () => {
  const nullParts = car({parts: null, qc: direct('star_profile_4', 4, 2386, 191.942)});
  assert.equal(classifyCandidateEvidence(nullParts, reference()).calculationEvidence, EVIDENCE_CLASSES.REFERENCE_PROFILE_ESTIMATE);
  const partial = parts(4, 2, 1, 1);
  partial.nitro.epic = null;
  const result = classifyCandidateEvidence(car({parts: partial, qc: direct('star_profile_4', 4, 2386, 191.942)}), reference());
  assert.equal(result.calculationEvidence, EVIDENCE_CLASSES.REFERENCE_PROFILE_ESTIMATE);
  assert.equal(result.configurationCompleteness, COMPLETENESS.PARTIAL);
  assert.ok(result.reasons.includes('installed_configuration_incomplete'));
});

test('a no-EIP flag alone does not make an empty-parts candidate exact', () => {
  const flagged = car({parts: {}, raw: {noEip: true, upgStar: 5}, qc: direct('no_eip', 5, 2761, 194.365)});
  const result = classifyCandidateEvidence(flagged, reference());
  assert.equal(result.calculationEvidence, EVIDENCE_CLASSES.REFERENCE_PROFILE_ESTIMATE);
  assert.ok(result.reasons.includes('no_eip_flag_without_recorded_parts'));
});

test('stock, star-profile, no-EIP, and gold-max packages are exact reference endpoints', () => {
  const ref = reference();
  const stock = classifyCandidateEvidence(car({parts: STOCK, upgStar: 0, qc: direct('stock', 0, 1000, 180)}), ref);
  assert.equal(stock.calculationEvidence, EVIDENCE_CLASSES.EXACT_REFERENCE_ENDPOINT);
  assert.equal(stock.endpoint, 'stock');

  const profile = classifyCandidateEvidence(car({parts: PROFILE_4, qc: direct('star_profile_4', 4, 2386, 191.942)}), ref);
  assert.equal(profile.calculationEvidence, EVIDENCE_CLASSES.EXACT_REFERENCE_ENDPOINT);
  assert.equal(profile.endpoint, 'star_profile');
  assert.equal(profile.endpointProfile, 4);
  assert.equal(profile.installedAuthorized, true);

  const noEip = classifyCandidateEvidence(car({parts: NO_EIP, upgStar: 5, qc: direct('no_eip', 5, 2761, 194.365)}), ref);
  assert.equal(noEip.calculationEvidence, EVIDENCE_CLASSES.EXACT_REFERENCE_ENDPOINT);
  assert.equal(noEip.endpoint, 'no_eip');

  const gold = classifyCandidateEvidence(car({parts: GOLD_MAX, upgStar: 5, qc: direct('star_profile_5', 5, 2895, 195.11)}), ref);
  assert.equal(gold.calculationEvidence, EVIDENCE_CLASSES.EXACT_REFERENCE_ENDPOINT);
  assert.equal(gold.endpointProfile, 5);
});

test('complete parts that contradict the stamped endpoint are unsupported, never exact', () => {
  const ref = reference();
  const mismatch = classifyCandidateEvidence(car({parts: parts(3, 1, 1, 0), qc: direct('star_profile_4', 4, 2386, 191.942)}), ref);
  assert.equal(mismatch.calculationEvidence, EVIDENCE_CLASSES.UNSUPPORTED);
  assert.equal(mismatch.installedAuthorized, false);
  assert.ok(mismatch.reasons.includes('package_inconsistent_with_endpoint'));
  const noSchedule = classifyCandidateEvidence(
    car({parts: PROFILE_4, qc: direct('star_profile_4', 4, 2386, 191.942)}),
    reference({upgrade_costs_complete: false}),
  );
  assert.equal(noSchedule.calculationEvidence, EVIDENCE_CLASSES.UNSUPPORTED);
  const unknownMethod = classifyCandidateEvidence(car({parts: PROFILE_4, qc: {profile: 4, stats: stats(1, 1)}}), ref);
  assert.equal(unknownMethod.calculationEvidence, EVIDENCE_CLASSES.UNSUPPORTED);
  assert.ok(unknownMethod.reasons.includes('candidate_method_unrecognized'));
});

test('modifier configurations are unsupported', () => {
  const evo = car({parts: PROFILE_4, raw: {evo: true}, qc: direct('star_profile_4', 4, 2386, 191.942)});
  const result = classifyCandidateEvidence(evo, reference());
  assert.equal(result.calculationEvidence, EVIDENCE_CLASSES.UNSUPPORTED);
  assert.ok(result.reasons.includes('modifier_configuration'));
});

function installedCandidate() {
  return {
    profile: 5,
    missing: {top_speed: 1},
    stats: stats(2878, 194.74),
    provenance: [{method: 'profile_endpoint_minus_validated_effects', endpoint: 'star_profile_5'}],
  };
}

test('known parts with validated effects are an installed-configuration calculation', () => {
  const validated = reference({
    epic_effects: {top_speed: {stat_gain: 0.37, rank_gain: 17, stat_validated: true, rank_validated: true}},
  });
  const installed = car({parts: parts(5, 2, 1, 1), upgStar: 5, qc: installedCandidate()});
  const result = classifyCandidateEvidence(installed, validated);
  assert.equal(result.calculationEvidence, EVIDENCE_CLASSES.INSTALLED_CONFIGURATION_CALCULATION);
  assert.equal(result.installedAuthorized, true);
  assert.equal(result.endpoint, 'star_profile');

  const unvalidated = classifyCandidateEvidence(installed, reference());
  assert.equal(unvalidated.calculationEvidence, EVIDENCE_CLASSES.UNSUPPORTED);
  assert.ok(unvalidated.reasons.includes('effects_not_validated'));

  const wrongParts = car({parts: parts(5, 2, 1, 0), upgStar: 5, qc: installedCandidate()});
  assert.equal(classifyCandidateEvidence(wrongParts, validated).calculationEvidence, EVIDENCE_CLASSES.UNSUPPORTED);

  const statOnly = reference({
    epic_effects: {top_speed: {stat_gain: 0.37, rank_gain: 17, stat_validated: true, rank_validated: false}},
  });
  assert.equal(classifyCandidateEvidence(installed, statOnly).calculationEvidence, EVIDENCE_CLASSES.UNSUPPORTED);
  const performanceOnly = car({
    parts: parts(5, 2, 1, 1),
    upgStar: 5,
    qc: {...installedCandidate(), stats: {...stats(null, 194.74)}},
  });
  assert.equal(
    classifyCandidateEvidence(performanceOnly, statOnly).calculationEvidence,
    EVIDENCE_CLASSES.INSTALLED_CONFIGURATION_CALCULATION,
    'rank effects only need rank validation when a calculated rank is stored',
  );
});

test('revision-stale or absent candidates classify as no evidence with freshness notes', () => {
  const stale = car({parts: PROFILE_4, revision: 4, qc: {...direct('star_profile_4', 4, 1, 1), revision: 3}});
  const staleResult = classifyCandidateEvidence(stale, reference());
  assert.equal(staleResult.calculationEvidence, null);
  assert.equal(staleResult.candidateFreshness.revisionAligned, false);
  assert.ok(staleResult.candidateFreshness.notes.includes('candidate_revision_stale'));
  const none = classifyCandidateEvidence(car({parts: PROFILE_4}), reference());
  assert.equal(none.calculationEvidence, null);
  assert.ok(none.reasons.includes('no_candidate'));
});

test('axes are independent: evidence class does not imply confirmation', () => {
  const ref = reference();
  const qc = direct('star_profile_4', 4, 2386, 191.942);
  const pending = classifyCandidateEvidence(car({parts: PROFILE_4, qc, kind: 'acceptance_tooling_selected_profile_configuration'}), ref);
  assert.equal(pending.calculationEvidence, EVIDENCE_CLASSES.EXACT_REFERENCE_ENDPOINT);
  assert.equal(pending.confirmationProvenance.status, CONFIRMATION_STATUSES.PENDING);
  assert.equal(pending.confirmationProvenance.label, 'Pending confirmation');

  const operator = classifyCandidateEvidence(car({parts: PROFILE_4, qc, kind: 'user_confirmed_selected_profile_configuration'}), ref);
  assert.equal(operator.calculationEvidence, EVIDENCE_CLASSES.EXACT_REFERENCE_ENDPOINT);
  assert.equal(operator.confirmationProvenance.label, 'Operator confirmed');

  const unconfirmed = classifyCandidateEvidence(car({parts: PROFILE_4, qc}), ref);
  assert.equal(unconfirmed.confirmationProvenance.status, CONFIRMATION_STATUSES.UNCONFIRMED);
  assert.equal(unconfirmed.confirmationProvenance.label, 'Unconfirmed');

  // Operator confirmation of an unknown-parts car cannot upgrade an estimate.
  const confirmedEmpty = classifyCandidateEvidence(car({parts: {}, qc, kind: 'user_confirmed_manual_configuration'}), ref);
  assert.equal(confirmedEmpty.calculationEvidence, EVIDENCE_CLASSES.REFERENCE_PROFILE_ESTIMATE);
  assert.equal(confirmedEmpty.confirmationProvenance.label, 'Operator confirmed');
});

test('227-style acceptance-tooling stock and no-EIP packages stay pending confirmation', () => {
  const ref = reference();
  const stock = classifyCandidateEvidence(
    car({parts: STOCK, upgStar: 0, kind: 'acceptance_tooling_stock_configuration', qc: direct('stock', 0, 1000, 180)}),
    ref,
  );
  const noEip = classifyCandidateEvidence(
    car({parts: NO_EIP, upgStar: 5, kind: 'acceptance_tooling_no_eip_configuration', qc: direct('no_eip', 5, 2761, 194.365)}),
    ref,
  );
  for (const result of [stock, noEip]) {
    assert.equal(result.calculationEvidence, EVIDENCE_CLASSES.EXACT_REFERENCE_ENDPOINT);
    assert.equal(result.confirmationProvenance.status, CONFIRMATION_STATUSES.PENDING);
    assert.equal(result.confirmationProvenance.label, 'Pending confirmation');
  }
});

test('confirmationStatus maps provenance kinds to the three labels', () => {
  assert.equal(confirmationStatus(null).label, 'Unconfirmed');
  assert.equal(confirmationStatus('acceptance_tooling_stock_configuration').label, 'Pending confirmation');
  assert.equal(confirmationStatus('user_confirmed_stock_configuration').label, 'Operator confirmed');
  assert.equal(confirmationStatus('mystery').status, CONFIRMATION_STATUSES.UNCONFIRMED);
});

test('evidence labels are exhaustive and keep tracker distinct', () => {
  assert.equal(evidenceLabel(EVIDENCE_CLASSES.EXACT_REFERENCE_ENDPOINT), 'Exact reference endpoint');
  assert.equal(evidenceLabel(EVIDENCE_CLASSES.INSTALLED_CONFIGURATION_CALCULATION), 'Installed-configuration calculation');
  assert.equal(evidenceLabel(EVIDENCE_CLASSES.REFERENCE_PROFILE_ESTIMATE), 'Reference-profile estimate');
  assert.equal(evidenceLabel(EVIDENCE_CLASSES.TRACKER_OBSERVATION), 'Tracker');
  assert.equal(evidenceLabel(EVIDENCE_CLASSES.UNSUPPORTED), 'Unsupported configuration');
  assert.throws(() => evidenceLabel('mystery'), /Unknown evidence class/);
});
