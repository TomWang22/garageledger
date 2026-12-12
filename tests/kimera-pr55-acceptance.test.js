/**
 * PR #55 Kimera calculator usability acceptance.
 * Uses sanitized workspace-schema fixture (no live backup / no Postgres writes).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {
  assembleAttributeCalculatorRows,
  buildCalculatorSummary,
  buildPerformanceRows,
  buildStatText,
  draftRemainingCost,
  eipAttributeRows,
  eipOverall,
  regularsCompleteInDraft,
} from '../src/custom-build-view.js';
import {calculateReferenceRank} from '../src/reference-rank.js';
import {estimateCustomBuildStats} from '../src/custom-build-estimate.js';
import {
  performanceDisplayForMode,
  savePersistencePlan,
} from '../src/performance-source.js';
import {
  estimatePreferenceEnabled,
  readEstimatePreference,
  writeEstimatePreference,
} from '../src/custom-build-estimate-pref.js';

const FIXTURE = JSON.parse(fs.readFileSync(
  fileURLToPath(new URL('./fixtures/kimera-workspace-rank-schema.json', import.meta.url)),
  'utf8',
));

const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];
const EPICS = {top_speed: 2, acceleration: 0, handling: 2, nitro: 1};
const REGULAR = {stage: 12, common: 8, rare: 4};

function reference() {
  return structuredClone(FIXTURE.catalog_reference);
}

function installed(epics) {
  return Object.fromEntries(METRICS.map((attribute) => [attribute, {
    stage: REGULAR.stage,
    common: REGULAR.common,
    rare: REGULAR.rare,
    epic: epics[attribute],
  }]));
}

function draft(epics) {
  return {
    profile: 5,
    values: Object.fromEntries(METRICS.map((attribute) => [attribute, {
      stage: String(REGULAR.stage),
      common: String(REGULAR.common),
      rare: String(REGULAR.rare),
      epic: String(epics[attribute]),
    }])),
  };
}

function memoryStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
  };
}

test('Kimera 2/0/2/1 with estimates ON: 3064 / endpoints / ≈56.41 nitro / 540k remaining', () => {
  const ref = reference();
  const parts = installed(EPICS);
  const limits = Object.fromEntries(METRICS.map((m) => [m, {...REGULAR, epic: 2}]));
  const values = draft(EPICS);
  assert.equal(regularsCompleteInDraft(limits, values), true);

  const rank = calculateReferenceRank({reference: ref, ownedStars: 5, installed: parts});
  assert.equal(rank.status, 'calculated');
  assert.equal(rank.predicted_rank, 3064);
  assert.equal(rank.target_rank, 3108);
  assert.equal(rank.remaining_rank_gain, 44);

  const remaining = draftRemainingCost(parts, ref, 5);
  assert.equal(remaining.complete, true);
  assert.equal(remaining.credits, 540_000);
  assert.equal(remaining.parts.epic, 3);

  const eipRows = eipAttributeRows(limits, values);
  const overall = eipOverall(eipRows);
  const performanceRows = buildPerformanceRows({
    limits,
    draft: values,
    car: {raw: {star: 5}, maxStars: 5},
    reference: ref,
    estimateEnabled: true,
    modifiers: {regularsComplete: true},
  });
  const by = Object.fromEntries(performanceRows.map((row) => [row.attribute, row]));
  assert.equal(by.top_speed.build.state, 'endpoint');
  assert.equal(Number(by.top_speed.build.value.toFixed(1)), 185.0);
  assert.equal(by.acceleration.build.value, 80.18);
  assert.equal(by.handling.build.value, 78.18);
  assert.equal(by.nitro.build.state, 'estimate');
  assert.equal(by.nitro.build.value, 56.41);
  assert.equal(buildStatText(by.nitro.build, 'nitro'), '56.41');
  assert.doesNotMatch(buildStatText(by.nitro.build, 'nitro'), /≈|~/);

  const summary = buildCalculatorSummary({referenceRank: rank, remaining, overall});
  assert.equal(summary.rank, 3064);
  assert.equal(summary.remainingCredits, 540_000);
  assert.equal(summary.rankValidated, false);

  const rows = assembleAttributeCalculatorRows({
    eipRows,
    performanceRows,
    referenceRank: rank,
    parts,
    reference: ref,
    ownedStars: 5,
  });
  const nitro = rows.find((row) => row.attribute === 'nitro');
  assert.equal(nitro.build.state, 'estimate');
  assert.equal(nitro.remainingEipCredits, 180_000);
});

test('Kimera +1 Acc EIP: 3081 / ≈80.58 / 360k remaining', () => {
  const ref = reference();
  const next = {...EPICS, acceleration: 1};
  const parts = installed(next);
  const limits = Object.fromEntries(METRICS.map((m) => [m, {...REGULAR, epic: 2}]));
  const values = draft(next);

  const rank = calculateReferenceRank({reference: ref, ownedStars: 5, installed: parts});
  assert.equal(rank.predicted_rank, 3081);

  const remaining = draftRemainingCost(parts, ref, 5);
  assert.equal(remaining.credits, 360_000);
  assert.equal(remaining.parts.epic, 2);

  const estimate = estimateCustomBuildStats({
    reference: ref,
    ownedStars: 5,
    installedEpics: next,
    enabled: true,
    modifiers: {regularsComplete: true},
  });
  assert.equal(estimate.ok, true);
  assert.equal(Number(estimate.attributes.acceleration.estimatedStat.toFixed(2)), 80.58);

  const performanceRows = buildPerformanceRows({
    limits,
    draft: values,
    car: {raw: {star: 5}, maxStars: 5},
    reference: ref,
    estimateEnabled: true,
    modifiers: {regularsComplete: true},
  });
  const acc = performanceRows.find((row) => row.attribute === 'acceleration');
  assert.equal(acc.build.state, 'estimate');
  assert.equal(Number(acc.build.value.toFixed(2)), 80.58);
  assert.equal(buildStatText(acc.build, 'acceleration'), '80.58');
  assert.doesNotMatch(buildStatText(acc.build, 'acceleration'), /≈|~/);
});

test('published endpoints only remains available; Imported/Manual stay isolated', () => {
  const ref = reference();
  const parts = installed(EPICS);
  const limits = Object.fromEntries(METRICS.map((m) => [m, {...REGULAR, epic: 2}]));
  const values = draft(EPICS);
  const off = buildPerformanceRows({
    limits,
    draft: values,
    car: {raw: {star: 5}, maxStars: 5},
    reference: ref,
    estimateEnabled: false,
    modifiers: {regularsComplete: true},
  });
  assert.equal(off.find((row) => row.attribute === 'nitro').build.state, 'unknown');

  const car = {raw: {manualRank: 3064, manual_performance: null}};
  const imported = performanceDisplayForMode('imported', {car, catalog: {}});
  assert.equal(imported.rank, 3064);
  const manual = performanceDisplayForMode('manual', {
    car: {...car, raw: {...car.raw, manual_performance: {rank: 3000, top_speed_mph: 180}}},
    catalog: {},
  });
  assert.equal(manual.rank, 3000);

  const plan = savePersistencePlan('calculated');
  assert.equal(plan.overwritesCalculatedIntoStorage, false);
  assert.equal(plan.writesManualPerformance, false);
});

test('estimate preference defaults on, preserves explicit false, isolates workspaces', () => {
  const storage = memoryStorage();
  assert.equal(estimatePreferenceEnabled('ws-a', storage), true);
  assert.equal(readEstimatePreference('ws-a', storage).explicit, false);
  writeEstimatePreference(false, 'ws-a', storage);
  writeEstimatePreference(true, 'ws-b', storage);
  assert.equal(estimatePreferenceEnabled('ws-a', storage), false);
  assert.equal(estimatePreferenceEnabled('ws-b', storage), true);
});
