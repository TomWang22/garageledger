/**
 * PR #53 Kimera operator regression + prerequisite / mode gates.
 * Synthetic fixture only — no workspace / tw5126 writes.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {buildPerformanceRows, regularsCompleteInDraft} from '../src/custom-build-view.js';
import {customBuildRemaining} from '../src/custom-build-costs.js';
import {estimateCustomBuildStats} from '../src/custom-build-estimate.js';
import {calculateReferenceRank} from '../src/reference-rank.js';
import {
  parseManualPerformanceText,
  performanceDisplayForMode,
  savePersistencePlan,
} from '../src/performance-source.js';

const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];
const EPICS = {top_speed: 2, acceleration: 0, handling: 2, nitro: 1};
const REGULAR = {stage: 12, common: 8, rare: 4};
const EIP_CREDIT = 180_000;

const PATTERNS = {
  1: {stage: 3, uncA: 2, uncB: 2, rareA: 0, rareB: 0, epicA: 0, epicB: 0},
  2: {stage: 6, uncA: 3, uncB: 3, rareA: 0, rareB: 0, epicA: 0, epicB: 0},
  3: {stage: 8, uncA: 5, uncB: 4, rareA: 1, rareB: 0, epicA: 0, epicB: 0},
  4: {stage: 10, uncA: 5, uncB: 7, rareA: 2, rareB: 2, epicA: 0, epicB: 0},
  5: {stage: 12, uncA: 8, uncB: 8, rareA: 4, rareB: 4, epicA: 2, epicB: 2},
};

function profile(p, stats = null) {
  const out = {
    stage: p.stage,
    common: {top_speed: p.uncA, acceleration: p.uncB, handling: p.uncB, nitro: p.uncA},
    rare: {top_speed: p.rareA, acceleration: p.rareB, handling: p.rareB, nitro: p.rareA},
    epic: {top_speed: p.epicA, acceleration: p.epicB, handling: p.epicB, nitro: p.epicA},
  };
  if (stats) out.stats = stats;
  return out;
}

function loadKimeraTables() {
  if (!fs.existsSync('/tmp/a9-rank-backup.json')) return null;
  const backup = JSON.parse(fs.readFileSync('/tmp/a9-rank-backup.json', 'utf8'));
  const rec = backup.d['43'];
  if (!rec?.rk || !rec?.pr) return null;
  return rec;
}

function kimeraReference() {
  const rec = loadKimeraTables();
  if (!rec) return null;
  const star_profiles = Object.fromEntries(Object.entries(PATTERNS).map(([star, pattern]) => [
    star,
    profile(
      pattern,
      Number(star) === 5
        ? {rank: 3108, top_speed_mph: 185.0, acceleration: 80.98, handling: 78.18, nitro: 57.43}
        : null,
    ),
  ]));
  const rows = [];
  for (const metric of METRICS) {
    for (let slot = 1; slot <= 12; slot++) rows.push({metric, kind: 'stage', slot, required_stars: 1, credits: 1000});
    for (let slot = 1; slot <= 8; slot++) rows.push({metric, kind: 'common', slot, required_stars: 1, credits: 30_000});
    for (let slot = 1; slot <= 4; slot++) rows.push({metric, kind: 'rare', slot, required_stars: 1, credits: 60_000});
    for (let slot = 1; slot <= 2; slot++) rows.push({metric, kind: 'epic', slot, required_stars: 5, credits: EIP_CREDIT});
  }
  const rank_effects = Object.fromEntries(METRICS.map((attribute, index) => [
    attribute,
    {common: rec.pr[index][0], rare: rec.pr[index][1], epic: rec.pr[index][2]},
  ]));
  const rank_reference = Object.fromEntries(METRICS.map((attribute, index) => [
    attribute,
    {
      epic: {
        value: rec.pr[index][2],
        provenance: 'endpoint_reconciled',
        source: {provider: 'a9garage', method: 'api_rank pr[attr][2]'},
        rank_validated: false,
      },
    },
  ]));
  return {
    car_id: 'kimera-evo37',
    max_stars: 5,
    stock_stats: {rank: 1545, top_speed_mph: 174, acceleration: 72.1, handling: 64.96, nitro: 34.65},
    no_eip_stats: {rank: 2970, top_speed_mph: 184.0, acceleration: 80.18, handling: 77.0, nitro: 55.39},
    max_stats: {rank: 3108, top_speed_mph: 185.0, acceleration: 80.98, handling: 78.18, nitro: 57.43},
    upgrade_costs_complete: true,
    upgrade_costs: rows,
    star_profiles,
    rank_stages: rec.rk,
    rank_effects,
    rank_reference,
    raw: {
      upgrade_costs_complete: true,
      upgrade_costs: rows,
      star_profiles,
      rank_stages: rec.rk,
      rank_effects,
      rank_reference,
      no_eip_stats: {rank: 2970, top_speed_mph: 184.0, acceleration: 80.18, handling: 77.0, nitro: 55.39},
      max_stats: {rank: 3108, top_speed_mph: 185.0, acceleration: 80.98, handling: 78.18, nitro: 57.43},
      stock_stats: {rank: 1545},
    },
  };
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

test('Kimera 2/0/2/1 operator case: rank 3064, costs, endpoints, optional nitro estimate', (t) => {
  const reference = kimeraReference();
  if (!reference) {
    t.skip('Kimera api_rank backup unavailable');
    return;
  }
  const parts = installed(EPICS);
  const limits = Object.fromEntries(METRICS.map((m) => [m, {...REGULAR, epic: 2}]));
  assert.equal(regularsCompleteInDraft(limits, draft(EPICS)), true);

  const rank = calculateReferenceRank({reference, ownedStars: 5, installed: parts});
  assert.equal(rank.status, 'calculated');
  assert.equal(rank.predicted_rank, 3064);
  assert.equal(rank.target_rank, 3108);
  assert.equal(rank.remaining_rank_gain, 44);
  assert.equal(rank.rank_validated, false);
  assert.equal(rank.per_eip.top_speed.value, 31);

  const remaining = customBuildRemaining(parts, reference, {target: 'current_stars', ownedStars: 5});
  assert.equal(remaining.complete, true);
  assert.equal(remaining.parts.epic, 3);
  assert.equal(remaining.credits, 540_000);

  const rows = buildPerformanceRows({
    limits,
    draft: draft(EPICS),
    car: {raw: {star: 5}, maxStars: 5},
    reference,
    modifiers: {regularsComplete: true},
    estimateEnabled: false,
  });
  const by = Object.fromEntries(rows.map((row) => [row.attribute, row]));
  assert.equal(by.top_speed.build.value, 185.0);
  assert.equal(by.acceleration.build.value, 80.18);
  assert.equal(by.handling.build.value, 78.18);
  assert.equal(by.nitro.build.state, 'unknown');

  const estimate = estimateCustomBuildStats({
    reference,
    ownedStars: 5,
    installedEpics: EPICS,
    enabled: true,
    modifiers: {regularsComplete: true},
  });
  assert.equal(estimate.ok, true);
  assert.equal(estimate.attributes.nitro.estimatedStat, 56.41);
});

test('changing one epic updates reference rank and remaining EIP cost', (t) => {
  const reference = kimeraReference();
  if (!reference) {
    t.skip('Kimera api_rank backup unavailable');
    return;
  }
  const base = calculateReferenceRank({
    reference,
    ownedStars: 5,
    installed: installed(EPICS),
  });
  const nextEpics = {...EPICS, nitro: 2};
  const next = calculateReferenceRank({
    reference,
    ownedStars: 5,
    installed: installed(nextEpics),
  });
  assert.equal(next.predicted_rank, base.predicted_rank + 10);
  const cost = customBuildRemaining(installed(nextEpics), reference, {target: 'current_stars', ownedStars: 5});
  assert.equal(cost.parts.epic, 2);
  assert.equal(cost.credits, 360_000);
});

test('illegal import-without-stage is invalid, not exact parity for the illegal request', (t) => {
  const reference = kimeraReference();
  if (!reference) {
    t.skip('Kimera api_rank backup unavailable');
    return;
  }
  const installedIllegal = Object.fromEntries(METRICS.map((attribute) => [attribute, {
    stage: 0,
    common: attribute === 'top_speed' ? 1 : 0,
    rare: 0,
    epic: 0,
  }]));
  const out = calculateReferenceRank({reference, ownedStars: 5, installed: installedIllegal});
  assert.equal(out.status, 'withheld');
  assert.equal(out.invalid_configuration, true);
  assert.ok(out.reasons.includes('invalid_import_prerequisites'));
});

test('unknown regular baseline and source conflict withhold calculated rank', (t) => {
  const reference = kimeraReference();
  if (!reference) {
    t.skip('Kimera api_rank backup unavailable');
    return;
  }
  const unknown = Object.fromEntries(METRICS.map((attribute) => [attribute, {
    stage: null, common: null, rare: null, epic: EPICS[attribute],
  }]));
  const missing = calculateReferenceRank({reference, ownedStars: 5, installed: unknown});
  assert.equal(missing.status, 'withheld');
  assert.ok(missing.reasons.includes('installed_counts_unknown'));
  assert.equal(missing.invalid_configuration, false);

  reference.raw.source_conflict = true;
  const conflict = calculateReferenceRank({
    reference,
    ownedStars: 5,
    installed: installed(EPICS),
  });
  assert.ok(conflict.reasons.includes('source_conflict'));
});

test('performance modes do not overwrite imported or persist calculated preview', () => {
  assert.equal(savePersistencePlan('calculated').overwritesCalculatedIntoStorage, false);
  assert.equal(savePersistencePlan('imported').overwritesImported, false);
  const car = {raw: {manualRank: 3064, manual_performance: null}};
  const imported = performanceDisplayForMode('imported', {car});
  assert.equal(imported.rank, 3064);
  const manual = parseManualPerformanceText({rank: '3010', top_speed_mph: '', acceleration: '', handling: '', nitro: ''});
  assert.equal(manual.values.rank, 3010);
  assert.equal(manual.values.top_speed_mph, null);
});
