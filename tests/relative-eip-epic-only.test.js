/**
 * Slice 1b: relative EIP uses known epic counts, caps, and pr.
 * Null regulars must not withhold the strip. Aventador SV Coupe fingerprint:
 * installed epics 3/0/2/2, caps 3/3/3/3, pr 13/15/15/10 → installed 89, remaining 70.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {calculateReferenceRank} from '../src/reference-rank.js';
import {customBuildEipRemaining} from '../src/custom-build-costs.js';

const ATTRS = ['top_speed', 'acceleration', 'handling', 'nitro'];
const PR_EPIC = [13, 15, 15, 10];
const INSTALLED_EPICS = [3, 0, 2, 2];
const CAPS = [3, 3, 3, 3];

function aventadorReference({calculationBlocked = false} = {}) {
  const rank_effects = Object.fromEntries(ATTRS.map((attribute, index) => [
    attribute,
    {common: 4, rare: 8, epic: PR_EPIC[index]},
  ]));
  const epic = Object.fromEntries(ATTRS.map((attribute, index) => [attribute, CAPS[index]]));
  const star_profiles = {
    5: {
      stage: 8,
      common: Object.fromEntries(ATTRS.map((attribute) => [attribute, 4])),
      rare: Object.fromEntries(ATTRS.map((attribute) => [attribute, 2])),
      epic,
      // Published full-package rank must not be applied to a partial custom EIP build.
      stats: {rank: 4000, top_speed_mph: 220, acceleration: 70, handling: 60, nitro: 50},
    },
  };
  return {
    car_id: 'lamborghini-aventador-sv-coupe',
    max_stars: 6,
    stock_stats: {rank: 1500},
    star_profiles,
    rank_effects,
    raw: {
      car_id: 'lamborghini-aventador-sv-coupe',
      max_stars: 6,
      stock_stats: {rank: 1500},
      star_profiles,
      rank_effects,
      calculation_blocked: calculationBlocked,
      upgrade_costs_complete: false,
      upgrade_costs: null,
    },
  };
}

function epicOnlyInstalled() {
  return Object.fromEntries(ATTRS.map((attribute, index) => [attribute, {
    stage: null,
    common: null,
    rare: null,
    epic: INSTALLED_EPICS[index],
  }]));
}

test('Aventador epic-only counts yield installed EIP rank 89 and remaining 70', () => {
  const out = calculateReferenceRank({
    reference: aventadorReference(),
    ownedStars: 5,
    installed: epicOnlyInstalled(),
  });
  assert.equal(out.relative_eip_available, true);
  assert.equal(out.status, 'withheld');
  assert.equal(out.predicted_rank, null);
  assert.equal(out.per_eip.top_speed.value, 13);
  assert.equal(out.per_eip.acceleration.value, 15);
  assert.equal(out.per_eip.handling.value, 15);
  assert.equal(out.per_eip.nitro.value, 10);
  const installed = ATTRS.reduce(
    (sum, attribute) => sum + out.installed_rank[attribute].epic_installed_rank,
    0,
  );
  const remaining = ATTRS.reduce(
    (sum, attribute) => sum + out.remaining_rank[attribute],
    0,
  );
  assert.equal(installed, 89);
  assert.equal(remaining, 70);
  assert.equal(out.remaining_eip_rank, 70);
  assert.equal(out.components.epic, 89);
  assert.equal(out.rank_validated, false);
});

test('calculation_blocked still withholds relative EIP when epic counts are known', () => {
  const out = calculateReferenceRank({
    reference: aventadorReference({calculationBlocked: true}),
    ownedStars: 5,
    installed: epicOnlyInstalled(),
  });
  assert.equal(out.relative_eip_available, false);
  assert.equal(out.per_eip, null);
  assert.ok(out.reasons.includes('calculation_blocked'));
});

test('epic count above the owned-star cap withholds relative EIP', () => {
  const installed = epicOnlyInstalled();
  installed.top_speed.epic = 4;
  const out = calculateReferenceRank({
    reference: aventadorReference(),
    ownedStars: 5,
    installed,
  });
  assert.equal(out.relative_eip_available, false);
  assert.equal(out.per_eip, null);
  assert.ok(out.reasons.includes('invalid_exceeds_owned_cap'));
});

test('known EIP credit subtotal survives null regular counts', () => {
  const reference = aventadorReference();
  const rows = [];
  for (const metric of ATTRS) {
    for (let slot = 1; slot <= 3; slot += 1) {
      rows.push({metric, kind: 'epic', slot, required_stars: 5, credits: 100_000 * slot});
    }
  }
  reference.upgrade_costs_complete = true;
  reference.upgrade_costs = rows;
  reference.raw.upgrade_costs_complete = true;
  reference.raw.upgrade_costs = rows;
  const eip = customBuildEipRemaining(epicOnlyInstalled(), reference, {ownedStars: 5});
  // Missing slots: accel 1+2+3, handling 3, nitro 3.
  // Credits: 100k+200k+300k + 300k + 300k = 1_200_000.
  assert.equal(eip.missing, 5);
  assert.equal(eip.credits, 1_200_000);
  assert.equal(eip.complete, true);
});
