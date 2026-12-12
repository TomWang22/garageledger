/**
 * PR #52 Kimera EVO37 acceptance: 5★, EIP allocation 2/0/2/1.
 * Synthetic fixture only — no workspace / tw5126 writes.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPerformanceRows,
  regularsCompleteInDraft,
  rankReferenceDisplay,
} from '../src/custom-build-view.js';
import {customBuildEipRemaining, customBuildRemaining} from '../src/custom-build-costs.js';
import {estimateCustomBuildStats} from '../src/custom-build-estimate.js';

const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];
const EPICS = {top_speed: 2, acceleration: 0, handling: 2, nitro: 1};
const RANK_PR = {top_speed: 31, acceleration: 17, handling: 11, nitro: 10};
const REGULAR = {stage: 12, common: 8, rare: 4};
const EIP_CREDIT = 180_000;

const stats = (rank, speed, acc, hand, nit) => ({
  rank, top_speed_mph: speed, acceleration: acc, handling: hand, nitro: nit,
});

function regularRows() {
  const rows = [];
  for (const metric of METRICS) {
    for (let slot = 1; slot <= REGULAR.stage; slot++) {
      rows.push({metric, kind: 'stage', slot, required_stars: Math.min(5, Math.ceil(slot / 3)), credits: 1000 * slot});
    }
    for (let slot = 1; slot <= REGULAR.common; slot++) {
      rows.push({metric, kind: 'common', slot, required_stars: slot <= 4 ? 1 : 3, credits: 30_000});
    }
    for (let slot = 1; slot <= REGULAR.rare; slot++) {
      rows.push({metric, kind: 'rare', slot, required_stars: slot <= 2 ? 2 : 4, credits: 60_000});
    }
    for (let slot = 1; slot <= 2; slot++) {
      rows.push({metric, kind: 'epic', slot, required_stars: 5, credits: EIP_CREDIT});
    }
  }
  return rows;
}

function kimeraReference() {
  const epic = {top_speed: 2, acceleration: 2, handling: 2, nitro: 2};
  const rank_reference = Object.fromEntries(METRICS.map((attribute) => [
    attribute,
    {
      epic: {
        value: RANK_PR[attribute],
        provenance: 'endpoint_reconciled',
        source: {provider: 'a9garage', method: 'api_rank pr[attr][2]'},
        rank_validated: false,
      },
    },
  ]));
  return {
    car_id: 'kimera-evo37',
    class: 'D',
    provider: 'merged',
    max_stars: 5,
    stock_stats: stats(1545, 174, 72.1, 64.96, 34.65),
    no_eip_stats: stats(2970, 184.0, 80.18, 77.0, 55.39),
    max_stats: stats(3108, 185.0, 80.98, 78.18, 57.43),
    raw: {
      upgrade_costs_complete: true,
      upgrade_costs: regularRows(),
      no_eip_stats: stats(2970, 184.0, 80.18, 77.0, 55.39),
      star_profiles: {
        5: {
          stage: REGULAR.stage,
          common: Object.fromEntries(METRICS.map((m) => [m, REGULAR.common])),
          rare: Object.fromEntries(METRICS.map((m) => [m, REGULAR.rare])),
          epic,
          stats: stats(3108, 185.0, 80.98, 78.18, 57.43),
          cumulative_cost: 8_607_360,
        },
      },
      rank_reference,
    },
    rank_reference,
  };
}

function limitsAtMax() {
  return Object.fromEntries(METRICS.map((m) => [m, {...REGULAR, epic: 2}]));
}

function draftEpics(epics, regularText = null) {
  return {
    profile: 5,
    values: Object.fromEntries(METRICS.map((m) => [
      m,
      {
        stage: regularText == null ? '' : String(REGULAR.stage),
        common: regularText == null ? '' : String(REGULAR.common),
        rare: regularText == null ? '' : String(REGULAR.rare),
        epic: String(epics[m]),
      },
    ])),
  };
}

function partsEpics(epics, regularsKnown) {
  return Object.fromEntries(METRICS.map((m) => [
    m,
    {
      stage: regularsKnown ? REGULAR.stage : null,
      common: regularsKnown ? REGULAR.common : null,
      rare: regularsKnown ? REGULAR.rare : null,
      epic: epics[m],
    },
  ]));
}

test('Kimera A: regulars unknown — EIP remaining known, total cost unknown, build stats withheld', () => {
  const reference = kimeraReference();
  const draft = draftEpics(EPICS, null);
  const parts = partsEpics(EPICS, false);
  const limits = limitsAtMax();
  assert.equal(regularsCompleteInDraft(limits, draft), false);

  const remaining = customBuildRemaining(parts, reference, {target: 'current_stars', ownedStars: 5});
  assert.equal(remaining.complete, false);
  assert.equal(remaining.credits, null);
  assert.equal(remaining.eip.missing, 3, '8 slots − 5 installed = 3 missing');
  assert.equal(remaining.eip.credits, 3 * EIP_CREDIT);
  assert.equal(remaining.eip.complete, true);
  assert.match(remaining.eip.disclosure, /not a complete remaining cost/i);

  const eipOnly = customBuildEipRemaining(parts, reference, {target: 'current_stars', ownedStars: 5});
  assert.equal(eipOnly.missing, 3);
  assert.equal(eipOnly.credits, 540_000);

  const rows = buildPerformanceRows({
    limits,
    draft,
    car: {raw: {star: 5}, maxStars: 5},
    reference,
    modifiers: {regularsComplete: false},
    estimateEnabled: false,
  });
  assert.ok(rows.every((row) => row.build.state === 'unknown'), 'unsupported build stats withheld');
  assert.deepEqual(
    rows.map((row) => row.rankReference?.value),
    [31, 17, 11, 10],
  );
  assert.ok(rows.every((row) => row.rankReference.validated === false
    && row.rankReference.provenance === 'endpoint_reconciled'));
});

test('Kimera B: regulars maxed — attribute endpoints for 0/full; nitro Unknown; ranks informational', () => {
  const reference = kimeraReference();
  const draft = draftEpics(EPICS, 'maxed');
  const parts = partsEpics(EPICS, true);
  const limits = limitsAtMax();
  assert.equal(regularsCompleteInDraft(limits, draft), true);

  const remaining = customBuildRemaining(parts, reference, {target: 'current_stars', ownedStars: 5});
  assert.equal(remaining.complete, true);
  assert.equal(remaining.parts.epic, 3);
  assert.equal(remaining.credits, 3 * EIP_CREDIT);

  const rows = buildPerformanceRows({
    limits,
    draft,
    car: {raw: {star: 5}, maxStars: 5},
    reference,
    modifiers: {regularsComplete: true},
    estimateEnabled: false,
  });
  const by = Object.fromEntries(rows.map((row) => [row.attribute, row]));
  assert.equal(by.top_speed.build.state, 'endpoint');
  assert.equal(by.top_speed.build.value, 185.0);
  assert.equal(by.acceleration.build.state, 'endpoint');
  assert.equal(by.acceleration.build.value, 80.18);
  assert.equal(by.handling.build.state, 'endpoint');
  assert.equal(by.handling.build.value, 78.18);
  assert.equal(by.nitro.build.state, 'unknown', 'partial EIP stays Unknown with interpolation off');
  assert.equal(by.nitro.rankReference.value, 10);

  // One unsupported attribute must not suppress the others.
  assert.equal(by.top_speed.build.state, 'endpoint');
  assert.equal(by.acceleration.build.state, 'endpoint');
  assert.equal(by.handling.build.state, 'endpoint');

  const estimateOff = estimateCustomBuildStats({
    reference,
    ownedStars: 5,
    installedEpics: EPICS,
    enabled: false,
    modifiers: {regularsComplete: true},
  });
  assert.equal(estimateOff.ok, false);
  assert.equal(estimateOff.reason, 'disabled');

  const estimateOn = estimateCustomBuildStats({
    reference,
    ownedStars: 5,
    installedEpics: EPICS,
    enabled: true,
    modifiers: {regularsComplete: true},
  });
  assert.equal(estimateOn.ok, true);
  assert.match(estimateOn.label, /equal-increment/);
  assert.ok(estimateOn.attributes.nitro);
  assert.equal(estimateOn.attributes.nitro.estimatedStat, 55.39 + (57.43 - 55.39) * 0.5);

  // No unvalidated intermediate total rank from rankReferenceDisplay.
  for (const attribute of METRICS) {
    const display = rankReferenceDisplay(reference.rank_reference, attribute, 2);
    assert.equal(display.validated, false);
    assert.notEqual(display.provenance, 'independently_validated');
  }
});
