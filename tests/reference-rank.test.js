import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateReferenceRank,
  effectiveStarsForStage,
  importUnlockCapsForStage,
  installedFromParts,
  rankTablesFromReference,
} from '../src/reference-rank.js';

const ATTRS = ['top_speed', 'acceleration', 'handling', 'nitro'];

/** Kimera-shaped patterns (ASEC upg_patterns). */
const KIMERA_PATTERNS = {
  1: {stage: 3, uncA: 2, uncB: 2, rareA: 0, rareB: 0, epicA: 0, epicB: 0},
  2: {stage: 6, uncA: 3, uncB: 3, rareA: 0, rareB: 0, epicA: 0, epicB: 0},
  3: {stage: 8, uncA: 5, uncB: 4, rareA: 1, rareB: 0, epicA: 0, epicB: 0},
  4: {stage: 10, uncA: 5, uncB: 7, rareA: 2, rareB: 2, epicA: 0, epicB: 0},
  5: {stage: 12, uncA: 8, uncB: 8, rareA: 4, rareB: 4, epicA: 2, epicB: 2},
};

function profileFromPattern(p) {
  return {
    stage: p.stage,
    common: {top_speed: p.uncA, acceleration: p.uncB, handling: p.uncB, nitro: p.uncA},
    rare: {top_speed: p.rareA, acceleration: p.rareB, handling: p.rareB, nitro: p.rareA},
    epic: {top_speed: p.epicA, acceleration: p.epicB, handling: p.epicB, nitro: p.epicA},
  };
}

function kimeraRef() {
  const star_profiles = Object.fromEntries(
    Object.entries(KIMERA_PATTERNS).map(([star, pattern]) => {
      const profile = profileFromPattern(pattern);
      if (Number(star) === 5) {
        profile.stats = {rank: 3108, top_speed_mph: 185.0, acceleration: 80.98, handling: 78.18, nitro: 57.43};
      }
      return [star, profile];
    }),
  );
  const pr = [
    [15, 23, 31],
    [9, 13, 17],
    [6, 8, 11],
    [5, 8, 10],
  ];
  // Minimal rk: 12 rows; values chosen so max regulars + stock reproduce known endpoints via components in acceptance.
  // For unit tests we only need length ≥ 12 and additive epic math; stock/no-eip/gold checks use explicit expected ranks.
  const rk = Array.from({length: 12}, () => [20, 12, 8, 7]);
  const rank_effects = Object.fromEntries(ATTRS.map((attribute, index) => [
    attribute,
    {common: pr[index][0], rare: pr[index][1], epic: pr[index][2]},
  ]));
  const rank_reference = Object.fromEntries(ATTRS.map((attribute, index) => [
    attribute,
    {
      common: {value: pr[index][0], provenance: 'source_reported', rank_validated: false},
      rare: {value: pr[index][1], provenance: 'source_reported', rank_validated: false},
      epic: {value: pr[index][2], provenance: 'endpoint_reconciled', rank_validated: false},
    },
  ]));
  const rows = [];
  for (const metric of ATTRS) {
    for (let slot = 1; slot <= 12; slot++) rows.push({metric, kind: 'stage', slot, required_stars: 1, credits: 1000});
    for (let slot = 1; slot <= 8; slot++) rows.push({metric, kind: 'common', slot, required_stars: 1, credits: 30000});
    for (let slot = 1; slot <= 4; slot++) rows.push({metric, kind: 'rare', slot, required_stars: 1, credits: 60000});
    for (let slot = 1; slot <= 2; slot++) rows.push({metric, kind: 'epic', slot, required_stars: 5, credits: 180000});
  }
  return {
    car_id: 'kimera-evo37',
    max_stars: 5,
    stock_stats: {rank: 1545},
    no_eip_stats: {rank: 2970},
    max_stats: {rank: 3108},
    upgrade_costs_complete: true,
    upgrade_costs: rows,
    star_profiles,
    rank_stages: rk,
    rank_effects,
    rank_reference,
    raw: {
      upgrade_costs_complete: true,
      upgrade_costs: rows,
      star_profiles,
      rank_stages: rk,
      rank_effects,
      rank_reference,
      no_eip_stats: {rank: 2970},
      stock_stats: {rank: 1545},
      max_stats: {rank: 3108},
    },
  };
}

function maxed(epics) {
  return Object.fromEntries(ATTRS.map((attribute) => [attribute, {
    stage: 12,
    common: 8,
    rare: 4,
    epic: epics[attribute],
  }]));
}

test('effectiveStarsForStage matches A9Garage walk', () => {
  const reference = kimeraRef();
  assert.equal(effectiveStarsForStage(reference, 0), 0);
  assert.equal(effectiveStarsForStage(reference, 3), 1);
  assert.equal(effectiveStarsForStage(reference, 5), 1);
  assert.equal(effectiveStarsForStage(reference, 6), 2);
  assert.equal(effectiveStarsForStage(reference, 8), 3);
  assert.equal(effectiveStarsForStage(reference, 12), 5);
});

test('import unlock caps follow stage prerequisites (no silent clamp)', () => {
  const reference = kimeraRef();
  assert.deepEqual(importUnlockCapsForStage(reference, 'top_speed', 0), {
    ok: true, reason: null, common: 0, rare: 0, epic: 0,
  });
  const at3 = importUnlockCapsForStage(reference, 'top_speed', 3);
  assert.equal(at3.common, 2);
  assert.equal(at3.rare, 0);
  assert.equal(at3.epic, 0);
  const at8 = importUnlockCapsForStage(reference, 'acceleration', 8);
  assert.equal(at8.common, 4);
  assert.equal(at8.rare, 0);
  const at12 = importUnlockCapsForStage(reference, 'nitro', 12);
  assert.equal(at12.common, 8);
  assert.equal(at12.rare, 4);
  assert.equal(at12.epic, 2);
});

test('illegal common without stage withholds as invalid configuration', () => {
  const reference = kimeraRef();
  const installed = Object.fromEntries(ATTRS.map((attribute) => [attribute, {
    stage: 0, common: attribute === 'top_speed' ? 1 : 0, rare: 0, epic: 0,
  }]));
  const out = calculateReferenceRank({reference, ownedStars: 5, installed});
  assert.equal(out.status, 'withheld');
  assert.equal(out.invalid_configuration, true);
  assert.ok(out.reasons.includes('invalid_import_prerequisites'));
  assert.equal(out.predicted_rank, null);
  assert.equal(out.rank_validated, false);
});

test('missing rk/pr withholds as missing data, not invalid', () => {
  const reference = kimeraRef();
  delete reference.rank_stages;
  delete reference.raw.rank_stages;
  delete reference.rank_effects;
  delete reference.raw.rank_effects;
  delete reference.rank_reference;
  delete reference.raw.rank_reference;
  const out = calculateReferenceRank({
    reference,
    ownedStars: 5,
    installed: maxed({top_speed: 2, acceleration: 0, handling: 2, nitro: 1}),
  });
  assert.equal(out.status, 'withheld');
  assert.equal(out.invalid_configuration, false);
  assert.ok(out.reasons.includes('missing_rk'));
  assert.ok(out.reasons.includes('missing_pr'));
});

test('rankTablesFromReference rebuilds pr from rank_reference when rank_effects absent', () => {
  const reference = kimeraRef();
  delete reference.rank_effects;
  delete reference.raw.rank_effects;
  const tables = rankTablesFromReference(reference);
  assert.ok(tables.pr);
  assert.equal(tables.pr[0][2], 31);
});

test('Kimera 2/0/2/1 uses real backup rk/pr when provided', async () => {
  const fs = await import('node:fs');
  let backup;
  try {
    backup = JSON.parse(fs.readFileSync('/tmp/a9-rank-backup.json', 'utf8'));
  } catch {
    test.skip('api_rank backup unavailable');
    return;
  }
  const rec = backup.d['43'];
  assert.ok(rec?.rk && rec?.pr);
  const reference = kimeraRef();
  reference.rank_stages = rec.rk;
  reference.raw.rank_stages = rec.rk;
  reference.rank_effects = Object.fromEntries(ATTRS.map((attribute, index) => [
    attribute,
    {common: rec.pr[index][0], rare: rec.pr[index][1], epic: rec.pr[index][2]},
  ]));
  reference.raw.rank_effects = reference.rank_effects;
  const out = calculateReferenceRank({
    reference,
    ownedStars: 5,
    installed: maxed({top_speed: 2, acceleration: 0, handling: 2, nitro: 1}),
  });
  assert.equal(out.status, 'calculated');
  assert.equal(out.predicted_rank, 3064);
  assert.equal(out.target_rank, 3108);
  assert.equal(out.remaining_rank_gain, 44);
  assert.equal(out.rank_validated, false);
  assert.equal(out.per_eip.top_speed.value, 31);
  assert.equal(out.per_eip.acceleration.value, 17);
  assert.equal(out.disclosure.includes('Not independently verified'), true);
});

test('installedFromParts preserves nulls as incomplete', () => {
  assert.equal(installedFromParts(null), null);
  const parts = Object.fromEntries(ATTRS.map((attribute) => [attribute, {
    stage: 12, common: 8, rare: 4, epic: 1,
  }]));
  assert.deepEqual(installedFromParts(parts).nitro.epic, 1);
});
