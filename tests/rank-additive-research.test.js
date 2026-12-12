import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ENDPOINT_STATUS,
  RANK_PROVENANCE,
  RESEARCH_ATTRIBUTES,
  SOURCE_CONFLICT_CAR_IDS,
  VALIDATION_UNSET,
  WITHHOLD_REASONS,
  compareEvidence,
  compareSingleComponentDelta,
  evaluateAdditiveRank,
  evidenceIndependenceIssues,
  predictedSingleComponentDelta,
  reconcileEndpoints,
  singleComponentChange,
  uniformInstalled,
  withholdReasonText,
} from '../src/rank-additive-research.js';

const ATTRS = RESEARCH_ATTRIBUTES;
const perAttr = (fn) => Object.fromEntries(ATTRS.map((attr, i) => [attr, fn(attr, i)]));
const sym = (n) => perAttr(() => n);

/** Independent arithmetic for fixture ranks (not the module under test). */
function fixtureRank(stock, rk, pr, installed) {
  let rank = stock;
  ATTRS.forEach((attr, a) => {
    const s = installed[attr];
    for (let i = 0; i < s.stage; i += 1) rank += rk[i][a];
    rank += s.common * pr[a][0] + s.rare * pr[a][1] + s.epic * pr[a][2];
  });
  return rank;
}

/**
 * Synthetic catalog entry whose upgrade_costs schedule and star_profiles agree.
 * Cumulative arrays are indexed by star - 1. epicCum[star - 1] is per-attribute.
 */
function makeCar({carId, stock, rk, pr, stageCum, commonCum, rareCum, epicCum}) {
  const maxStars = stageCum.length;
  const rows = [];
  const firstStar = (cum, slot) => cum.findIndex((n) => n >= slot) + 1;
  for (const attr of ATTRS) {
    for (let slot = 1; slot <= stageCum[maxStars - 1]; slot += 1) rows.push({metric: attr, kind: 'stage', slot, required_stars: firstStar(stageCum, slot), credits: 1});
    for (let slot = 1; slot <= commonCum[maxStars - 1]; slot += 1) rows.push({metric: attr, kind: 'common', slot, required_stars: firstStar(commonCum, slot), credits: 1});
    for (let slot = 1; slot <= rareCum[maxStars - 1]; slot += 1) rows.push({metric: attr, kind: 'rare', slot, required_stars: firstStar(rareCum, slot), credits: 1});
    const epicByStar = epicCum.map((caps) => caps[attr]);
    for (let slot = 1; slot <= epicByStar[maxStars - 1]; slot += 1) rows.push({metric: attr, kind: 'epic', slot, required_stars: firstStar(epicByStar, slot), credits: 1});
  }
  const profiles = {};
  for (let star = 1; star <= maxStars; star += 1) {
    const i = star - 1;
    const installed = perAttr((attr) => ({stage: stageCum[i], common: commonCum[i], rare: rareCum[i], epic: epicCum[i][attr]}));
    profiles[star] = {
      stage: stageCum[i],
      common: sym(commonCum[i]),
      rare: sym(rareCum[i]),
      epic: {...epicCum[i]},
      stats: {rank: fixtureRank(stock, rk, pr, installed)},
    };
  }
  const max = profiles[maxStars];
  const maxInstalled = perAttr((attr) => ({stage: max.stage, common: max.common[attr], rare: max.rare[attr], epic: max.epic[attr]}));
  const noEip = perAttr((attr) => ({...maxInstalled[attr], epic: 0}));
  return {
    car_id: carId,
    max_stars: maxStars,
    stock_stats: {rank: stock},
    no_eip_stats: {rank: fixtureRank(stock, rk, pr, noEip)},
    max_stats: {rank: fixtureRank(stock, rk, pr, maxInstalled)},
    star_profiles: profiles,
    upgrade_costs: rows,
    upgrade_costs_complete: true,
  };
}

// Kimera-like: 5 stars, 12 stages, symmetric 2 EIP slots at max, EIP rank differs by attribute.
const KIMERA_RK = Array.from({length: 12}, (_, i) => [10 + i, 5 + i, 4, 3]);
const KIMERA_PR = [[3, 6, 31], [2, 5, 17], [2, 4, 11], [1, 3, 10]];
const KIMERA = {
  rk: KIMERA_RK,
  pr: KIMERA_PR,
  reference_release: {provider: 'synthetic', rank_table_version: 1, game_version: null},
};
const kimeraCar = makeCar({
  carId: 'kimera-like',
  stock: 1545,
  rk: KIMERA_RK,
  pr: KIMERA_PR,
  stageCum: [3, 6, 8, 10, 12],
  commonCum: [2, 4, 6, 7, 8],
  rareCum: [0, 1, 2, 3, 4],
  epicCum: [sym(0), sym(0), sym(1), sym(1), sym(2)],
});

// Asymmetric mid-star: at 3 stars only top_speed and handling have an EIP slot.
const ASYM_RK = Array.from({length: 8}, () => [6, 4, 3, 2]);
const ASYM_PR = [[2, 4, 20], [2, 4, 14], [1, 3, 9], [1, 2, 7]];
const ASYM = {rk: ASYM_RK, pr: ASYM_PR};
const asymCar = makeCar({
  carId: 'asym-mid-star',
  stock: 1000,
  rk: ASYM_RK,
  pr: ASYM_PR,
  stageCum: [2, 4, 6, 8],
  commonCum: [1, 2, 3, 4],
  rareCum: [0, 1, 1, 2],
  epicCum: [sym(0), sym(0), {top_speed: 1, acceleration: 0, handling: 1, nitro: 0}, sym(1)],
});

// Zero-EIP: no EIP slots at any star, but pr still carries epic numbers.
const ZERO_RK = Array.from({length: 6}, () => [5, 5, 5, 5]);
const ZERO_PR = [[2, 3, 40], [2, 3, 40], [2, 3, 40], [2, 3, 40]];
const ZERO = {rk: ZERO_RK, pr: ZERO_PR};
const zeroCar = makeCar({
  carId: 'zero-eip',
  stock: 800,
  rk: ZERO_RK,
  pr: ZERO_PR,
  stageCum: [2, 4, 6],
  commonCum: [1, 2, 3],
  rareCum: [0, 1, 2],
  epicCum: [sym(0), sym(0), sym(0)],
});

const clean = {evo: false, oc: false};

function assertResearchProvenance(result) {
  assert.equal(result.rank_validated, false);
  assert.equal(result.provenance.research_only, true);
  assert.equal(result.provenance.source, RANK_PROVENANCE.SOURCE_REPORTED);
  assert.equal(result.provenance.validation.status, VALIDATION_UNSET);
  assert.equal(result.provenance.validation.rank_validated, false);
  assert.notEqual(result.provenance.source, RANK_PROVENANCE.INDEPENDENTLY_VALIDATED);
}

test('Kimera-like full package: stock + 12 stages + common/rare/epic', () => {
  const installed = uniformInstalled({stage: 12, common: 8, rare: 4, epic: 2});
  const r = evaluateAdditiveRank({catalogEntry: kimeraCar, rankReference: KIMERA, ownedStars: 5, installed, ...clean});
  assert.equal(r.status, 'predicted');
  // stage Σ(22 + 2i) for i<12 = 396; common 8·8 = 64; rare 4·18 = 72; epic 2·69 = 138.
  assert.equal(r.components.stage, 396);
  assert.equal(r.components.common, 64);
  assert.equal(r.components.rare, 72);
  assert.equal(r.components.epic, 138);
  assert.equal(r.predicted_rank, 1545 + 396 + 64 + 72 + 138);
  assert.equal(r.predicted_rank, kimeraCar.max_stats.rank);
  assert.deepEqual(r.components.by_attribute.top_speed, {stage: 186, common: 24, rare: 24, epic: 62});
  assertResearchProvenance(r);
});

test('endpoint reconciliation is bookkeeping, reported apart from validation', () => {
  const ok = reconcileEndpoints(kimeraCar, KIMERA);
  assert.deepEqual(ok, {status: ENDPOINT_STATUS.RECONCILED, points: 7, exact: 7});
  const r = evaluateAdditiveRank({catalogEntry: kimeraCar, rankReference: KIMERA, ownedStars: 5, installed: uniformInstalled({stage: 12, common: 8, rare: 4, epic: 2}), ...clean});
  assert.equal(r.provenance.endpoint_reconciliation.status, ENDPOINT_STATUS.RECONCILED);
  assert.equal(r.provenance.endpoint_reconciliation.scope, 'published_full_packages_only');
  assert.equal(r.provenance.validation.status, VALIDATION_UNSET);

  const tampered = structuredClone(kimeraCar);
  tampered.star_profiles[3].stats.rank += 5;
  assert.deepEqual(reconcileEndpoints(tampered, KIMERA), {status: ENDPOINT_STATUS.NOT_RECONCILED, points: 7, exact: 6});
  assert.equal(reconcileEndpoints(kimeraCar, {rk: null, pr: KIMERA_PR}).status, ENDPOINT_STATUS.INSUFFICIENT_DATA);
});

test('reference release placeholders default to null and incompatible', () => {
  const r = evaluateAdditiveRank({catalogEntry: zeroCar, rankReference: ZERO, ownedStars: 0, installed: uniformInstalled(), ...clean});
  assert.deepEqual({...r.provenance.reference_release}, {
    provider: null,
    rank_table_version: null,
    details_version: null,
    details_acquired_at: null,
    game_version: null,
    game_version_compatible: false,
  });
  assert.equal(r.predicted_rank, 800);
});

test('single +1 increments for stage, common, rare, and epic', () => {
  const base = uniformInstalled({stage: 6, common: 4, rare: 1, epic: 0});
  const at = (installed) => evaluateAdditiveRank({catalogEntry: kimeraCar, rankReference: KIMERA, ownedStars: 5, installed, ...clean}).predicted_rank;
  const start = at(base);
  const bump = (attr, kind) => {
    const next = structuredClone(base);
    next[attr][kind] += 1;
    return next;
  };
  assert.equal(at(bump('top_speed', 'stage')) - start, KIMERA_RK[6][0]);
  assert.equal(at(bump('acceleration', 'stage')) - start, KIMERA_RK[6][1]);
  assert.equal(at(bump('handling', 'common')) - start, KIMERA_PR[2][0]);
  assert.equal(at(bump('nitro', 'rare')) - start, KIMERA_PR[3][1]);
  assert.equal(at(bump('top_speed', 'epic')) - start, 31);
  assert.equal(at(bump('nitro', 'epic')) - start, 10);

  const change = singleComponentChange(base, bump('acceleration', 'stage'));
  assert.deepEqual(change, {attribute: 'acceleration', kind: 'stage', from: 6, to: 7});
  assert.equal(predictedSingleComponentDelta(KIMERA, change), KIMERA_RK[6][1]);
});

test('non-uniform stages are evaluated but flagged as an unobserved assumption', () => {
  const installed = uniformInstalled({stage: 6, common: 4, rare: 1});
  installed.handling.stage = 7;
  const r = evaluateAdditiveRank({catalogEntry: kimeraCar, rankReference: KIMERA, ownedStars: 5, installed, ...clean});
  assert.equal(r.status, 'predicted');
  assert.ok(r.assumptions.includes('per_attribute_stage_separability_unobserved'));
});

test('asymmetric mid-star EIP uses owned-star caps per attribute', () => {
  const installed = uniformInstalled({stage: 6, common: 3, rare: 1});
  installed.top_speed.epic = 1;
  installed.handling.epic = 1;
  const r = evaluateAdditiveRank({catalogEntry: asymCar, rankReference: ASYM, ownedStars: 3, installed, ...clean});
  assert.equal(r.status, 'predicted');
  assert.equal(r.components.epic, 20 + 9);
  assert.deepEqual(ATTRS.map((a) => r.caps[a].epic), [1, 0, 1, 0]);

  const over = structuredClone(installed);
  over.acceleration.epic = 1;
  const blocked = evaluateAdditiveRank({catalogEntry: asymCar, rankReference: ASYM, ownedStars: 3, installed: over, ...clean});
  assert.equal(blocked.status, 'withheld');
  assert.deepEqual([...blocked.withheld_reasons], ['epic_exceeds_cap']);
  assert.equal(blocked.predicted_rank, null);

  const atFour = evaluateAdditiveRank({catalogEntry: asymCar, rankReference: ASYM, ownedStars: 4, installed: over, ...clean});
  assert.equal(atFour.status, 'predicted');
});

test('EIPs below max stars are capped by the owned star, not max stars', () => {
  const installed = uniformInstalled({stage: 8, common: 6, rare: 2, epic: 1});
  const r = evaluateAdditiveRank({catalogEntry: kimeraCar, rankReference: KIMERA, ownedStars: 3, installed, ...clean});
  assert.equal(r.status, 'predicted');
  const two = evaluateAdditiveRank({catalogEntry: kimeraCar, rankReference: KIMERA, ownedStars: 3, installed: uniformInstalled({stage: 8, common: 6, rare: 2, epic: 2}), ...clean});
  assert.ok(two.withheld_reasons.includes('epic_exceeds_cap'));
});

test('regular upgrades beyond owned-star caps are withheld', () => {
  const r = evaluateAdditiveRank({catalogEntry: kimeraCar, rankReference: KIMERA, ownedStars: 2, installed: uniformInstalled({stage: 7, common: 4, rare: 1}), ...clean});
  assert.deepEqual([...r.withheld_reasons], ['regular_exceeds_cap']);
});

test('zero-EIP car: epic rank numbers never apply', () => {
  const r = evaluateAdditiveRank({catalogEntry: zeroCar, rankReference: ZERO, ownedStars: 3, installed: uniformInstalled({stage: 6, common: 3, rare: 2}), ...clean});
  assert.equal(r.status, 'predicted');
  assert.equal(r.components.epic, 0);
  assert.ok(ATTRS.every((a) => r.caps[a].epic === 0 && r.caps[a].epic_state === 'zero'));
  assert.equal(r.predicted_rank, zeroCar.max_stats.rank);
  assert.equal(zeroCar.max_stats.rank, zeroCar.no_eip_stats.rank);

  const bogus = evaluateAdditiveRank({catalogEntry: zeroCar, rankReference: ZERO, ownedStars: 3, installed: uniformInstalled({stage: 6, common: 3, rare: 2, epic: 1}), ...clean});
  assert.deepEqual([...bogus.withheld_reasons], ['epic_exceeds_cap']);
});

test('ASEC/A9 source-conflict cars are always withheld', () => {
  assert.equal(SOURCE_CONFLICT_CAR_IDS.length, 2);
  for (const carId of SOURCE_CONFLICT_CAR_IDS) {
    const car = {...kimeraCar, car_id: carId};
    const r = evaluateAdditiveRank({catalogEntry: car, rankReference: KIMERA, ownedStars: 5, installed: uniformInstalled({stage: 12, common: 8, rare: 4, epic: 2}), ...clean});
    assert.equal(r.status, 'withheld');
    assert.deepEqual([...r.withheld_reasons], ['source_conflict']);
    assertResearchProvenance(r);
  }
  const flagged = evaluateAdditiveRank({catalogEntry: kimeraCar, rankReference: KIMERA, ownedStars: 5, installed: uniformInstalled(), sourceConflict: true, ...clean});
  assert.ok(flagged.withheld_reasons.includes('source_conflict'));
});

test('EIP cap conflict between profile and schedule fails closed', () => {
  const car = structuredClone(asymCar);
  car.star_profiles[3].epic.acceleration = 1;
  const r = evaluateAdditiveRank({catalogEntry: car, rankReference: ASYM, ownedStars: 3, installed: uniformInstalled({stage: 6, common: 3, rare: 1}), ...clean});
  assert.equal(r.status, 'withheld');
  assert.ok(r.withheld_reasons.includes('epic_cap_conflict'));
});

test('unknown caps fail closed', () => {
  const car = structuredClone(kimeraCar);
  car.upgrade_costs_complete = false;
  car.star_profiles = {};
  const r = evaluateAdditiveRank({catalogEntry: car, rankReference: KIMERA, ownedStars: 3, installed: uniformInstalled({stage: 8, common: 6, rare: 2}), ...clean});
  assert.deepEqual([...r.withheld_reasons], ['regular_caps_unknown', 'epic_cap_unknown']);
});

test('EVO, OC, and unrecorded EVO/OC are withheld', () => {
  const args = {catalogEntry: kimeraCar, rankReference: KIMERA, ownedStars: 5, installed: uniformInstalled({stage: 12, common: 8, rare: 4, epic: 2})};
  assert.deepEqual([...evaluateAdditiveRank({...args, evo: true, oc: false}).withheld_reasons], ['evo_unsupported']);
  assert.deepEqual([...evaluateAdditiveRank({...args, evo: false, oc: true}).withheld_reasons], ['oc_unsupported']);
  assert.deepEqual([...evaluateAdditiveRank({...args}).withheld_reasons], ['evo_oc_unknown']);
});

test('missing rk/pr, stock, owned stars, or installed counts are withheld', () => {
  const installed = uniformInstalled({stage: 12, common: 8, rare: 4, epic: 2});
  const missing = evaluateAdditiveRank({catalogEntry: kimeraCar, rankReference: {rk: [], pr: [[1, 2]]}, ownedStars: 5, installed, ...clean});
  assert.ok(missing.withheld_reasons.includes('missing_rk'));
  assert.ok(missing.withheld_reasons.includes('missing_pr'));

  const noStock = evaluateAdditiveRank({catalogEntry: {...kimeraCar, stock_stats: {}}, rankReference: KIMERA, ownedStars: 5, installed, ...clean});
  assert.ok(noStock.withheld_reasons.includes('missing_stock_rank'));

  const partial = structuredClone(installed);
  partial.nitro.rare = null;
  assert.ok(evaluateAdditiveRank({catalogEntry: kimeraCar, rankReference: KIMERA, ownedStars: 5, installed: partial, ...clean}).withheld_reasons.includes('installed_counts_unknown'));
  assert.ok(evaluateAdditiveRank({catalogEntry: kimeraCar, rankReference: KIMERA, ownedStars: null, installed, ...clean}).withheld_reasons.includes('owned_stars_unknown'));

  const shortRk = {rk: KIMERA_RK.slice(0, 10), pr: KIMERA_PR};
  assert.ok(evaluateAdditiveRank({catalogEntry: kimeraCar, rankReference: shortRk, ownedStars: 5, installed, ...clean}).withheld_reasons.includes('stage_exceeds_rk'));
});

test('every withhold reason has operator text', () => {
  for (const reason of WITHHOLD_REASONS) assert.equal(typeof withholdReasonText(reason), 'string');
  assert.throws(() => withholdReasonText('nope'));
});

const record = (over = {}) => ({
  car_id: 'kimera-like',
  owned_stars: 4,
  installed: uniformInstalled({stage: 10, common: 7, rare: 3, epic: 0}),
  installed_counts_source: 'in_game_upgrade_screen',
  actual_in_game_rank: 2000,
  evo: false,
  oc: false,
  game_version: 'synthetic-1',
  observed_at: '2026-12-12T00:00:00Z',
  ...over,
});

test('evidence compares predicted vs actual but never validates', () => {
  const out = compareEvidence({record: record(), catalogEntry: kimeraCar, rankReference: KIMERA});
  assert.equal(out.independent, true);
  assert.equal(out.prediction.status, 'predicted');
  assert.equal(out.residual, 2000 - out.prediction.predicted_rank);
  assert.equal(out.validation.status, VALIDATION_UNSET);
  assert.equal(out.validation.rank_validated, false);

  const exact = compareEvidence({record: record({actual_in_game_rank: out.prediction.predicted_rank}), catalogEntry: kimeraCar, rankReference: KIMERA});
  assert.equal(exact.residual, 0);
  assert.equal(exact.validation.rank_validated, false);
});

test('installed counts inferred from the rank are not independent', () => {
  assert.deepEqual(evidenceIndependenceIssues(record({installed_counts_source: 'inferred_from_rank'})), ['installed_counts_not_independent']);
  assert.deepEqual(evidenceIndependenceIssues(record({installed_counts_source: 'acceptance_tooling'})), ['installed_counts_not_independent']);
  assert.deepEqual(evidenceIndependenceIssues(record({evo: null, game_version: ''})), ['evo_unrecorded', 'game_version_missing']);
  assert.ok(evidenceIndependenceIssues(record({car_id: SOURCE_CONFLICT_CAR_IDS[0]})).includes('source_conflict'));
});

test('before/after single-component delta comparison', () => {
  const before = {installed: uniformInstalled({stage: 10, common: 7, rare: 3}), actual_in_game_rank: 2000, ...clean};
  const afterInstalled = structuredClone(before.installed);
  afterInstalled.handling.rare += 1;
  const after = {installed: afterInstalled, actual_in_game_rank: 2004, ...clean};
  const ok = compareSingleComponentDelta({delta: {before, after}, rankReference: KIMERA, carId: 'kimera-like'});
  assert.equal(ok.usable, true);
  assert.deepEqual(ok.change, {attribute: 'handling', kind: 'rare', from: 3, to: 4});
  assert.equal(ok.predicted_delta, 4);
  assert.equal(ok.observed_delta, 4);
  assert.equal(ok.residual, 0);
  assert.equal(ok.validation.rank_validated, false);

  const twoMoved = structuredClone(afterInstalled);
  twoMoved.nitro.common += 1;
  const bad = compareSingleComponentDelta({delta: {before, after: {...after, installed: twoMoved}}, rankReference: KIMERA});
  assert.equal(bad.usable, false);
  assert.ok(bad.issues.includes('not_single_component'));
  assert.equal(bad.residual, null);

  const evo = compareSingleComponentDelta({delta: {before, after: {...after, evo: true}}, rankReference: KIMERA});
  assert.ok(evo.issues.includes('evo_oc_not_clear'));
});
