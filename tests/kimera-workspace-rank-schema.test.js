/**
 * Actual-schema regression for PR #54.
 * Fixture mirrors post-PR52 workspace merge output: rank_effects + rank_reference
 * present, rank_stages absent — the operator failure mode on main 6098e6e.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {mergeReferences} from '../src/catalog-merge.js';
import {parseA9RankRecord} from '../src/a9-rank.js';
import {buildPerformanceRows, regularsCompleteInDraft} from '../src/custom-build-view.js';
import {estimateCustomBuildStats} from '../src/custom-build-estimate.js';
import {
  calculateReferenceRank,
  noEipBaselineRank,
} from '../src/reference-rank.js';
import {
  performanceDisplayForMode,
  savePersistencePlan,
} from '../src/performance-source.js';

const FIXTURE = JSON.parse(fs.readFileSync(
  fileURLToPath(new URL('./fixtures/kimera-workspace-rank-schema.json', import.meta.url)),
  'utf8',
));

const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];
const EPICS = {top_speed: 2, acceleration: 0, handling: 2, nitro: 1};
const REGULAR = {stage: 12, common: 8, rare: 4};

function installed(epics = EPICS, regular = REGULAR) {
  return Object.fromEntries(METRICS.map((attribute) => [attribute, {
    stage: regular.stage,
    common: regular.common,
    rare: regular.rare,
    epic: epics[attribute],
  }]));
}

function draft(epics = EPICS) {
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

function workspaceReference() {
  return structuredClone(FIXTURE.catalog_reference);
}

function withStages(reference) {
  const next = structuredClone(reference);
  next.rank_stages = FIXTURE.with_rank_stages_from_api.rank_stages;
  next.raw.rank_stages = FIXTURE.with_rank_stages_from_api.rank_stages;
  return next;
}

test('root cause: merge previously dropped rank_stages while keeping pr fields', () => {
  const rk = FIXTURE.with_rank_stages_from_api.rank_stages;
  const parsed = parseA9RankRecord(
    {
      rk,
      pr: [
        [FIXTURE.catalog_reference.raw.rank_effects.top_speed.common,
          FIXTURE.catalog_reference.raw.rank_effects.top_speed.rare,
          FIXTURE.catalog_reference.raw.rank_effects.top_speed.epic],
        [FIXTURE.catalog_reference.raw.rank_effects.acceleration.common,
          FIXTURE.catalog_reference.raw.rank_effects.acceleration.rare,
          FIXTURE.catalog_reference.raw.rank_effects.acceleration.epic],
        [FIXTURE.catalog_reference.raw.rank_effects.handling.common,
          FIXTURE.catalog_reference.raw.rank_effects.handling.rare,
          FIXTURE.catalog_reference.raw.rank_effects.handling.epic],
        [FIXTURE.catalog_reference.raw.rank_effects.nitro.common,
          FIXTURE.catalog_reference.raw.rank_effects.nitro.rare,
          FIXTURE.catalog_reference.raw.rank_effects.nitro.epic],
      ],
    },
    {
      carId: 'kimera-evo37',
      name: 'Kimera EVO37',
      sourceUrl: 'https://a9garage.pages.dev/car/kimera-evo37',
      providerCarId: 43,
      noEipRank: 2970,
      goldRank: 3108,
      maxEpicByAttr: {top_speed: 2, acceleration: 2, handling: 2, nitro: 2},
    },
  );
  assert.ok(parsed.rank_stages);
  const [merged] = mergeReferences([{
    ...parsed,
    provider: 'a9garage-rank',
    release_id: 'a9garage-rank:test',
    raw: parsed,
  }]);
  assert.ok(merged.raw.rank_stages, 'rank_stages must survive catalog merge');
  assert.equal(merged.raw.rank_reference.top_speed.epic.value, 31);
});

test('missing rk with supported max-star baseline yields Kimera 3064', () => {
  const reference = workspaceReference();
  assert.equal(reference.raw.rank_stages, undefined);
  assert.ok(reference.raw.rank_effects);
  assert.equal(noEipBaselineRank(reference, 5), 2970);

  const out = calculateReferenceRank({
    reference,
    ownedStars: 5,
    installed: installed(),
  });
  assert.equal(out.status, 'calculated');
  assert.equal(out.predicted_rank, 3064);
  assert.equal(out.target_rank, 3108);
  assert.equal(out.remaining_rank_gain, 44);
  assert.equal(out.rank_validated, false);
  assert.equal(out.provenance.model, 'no_eip_baseline_plus_epic_pr');
  assert.match(out.disclosure, /no-EIP baseline/i);
});

test('full rk/pr path and baseline path agree at 3064', () => {
  const reference = withStages(workspaceReference());
  const full = calculateReferenceRank({
    reference,
    ownedStars: 5,
    installed: installed(),
  });
  assert.equal(full.status, 'calculated');
  assert.equal(full.predicted_rank, 3064);
  assert.match(full.provenance.model, /additive_incremental_rk_pr/);
  assert.equal(full.provenance.baseline_cross_check, 'agreed');
});

test('missing rk without no-EIP baseline uses same-star full subtractive path', () => {
  const reference = workspaceReference();
  delete reference.raw.no_eip_stats;
  const out = calculateReferenceRank({
    reference,
    ownedStars: 5,
    installed: installed(),
  });
  // Approach 2: star_profiles[5].stats.rank (3108) − missing EIP×pr (44) = 3064.
  assert.equal(out.status, 'calculated');
  assert.equal(out.predicted_rank, 3064);
  assert.equal(out.provenance.model, 'same_star_full_minus_missing_eip_pr');
});

test('mid-star does not use max-star no-EIP baseline; relative EIP strip still emits', () => {
  const reference = workspaceReference();
  assert.equal(noEipBaselineRank(reference, 4), null);
  const out = calculateReferenceRank({
    reference,
    ownedStars: 4,
    installed: installed({top_speed: 0, acceleration: 0, handling: 0, nitro: 0}, {stage: 10, common: 5, rare: 2}),
  });
  assert.equal(out.status, 'withheld');
  assert.equal(out.predicted_rank, null);
  assert.ok(out.reasons.includes('missing_rk') || out.reasons.includes('baseline_unavailable'));
  // Approach 1: missing absolute baseline must not null supported relative EIP info.
  assert.equal(out.relative_eip_available, true);
  assert.equal(out.per_eip.top_speed.value, 31);
  assert.equal(out.remaining_rank.top_speed, 0); // 4★ epic cap is 0 in Kimera patterns
});

test('source conflict and illegal prerequisites still withhold', () => {
  const conflicted = workspaceReference();
  conflicted.raw.source_conflict = true;
  assert.ok(calculateReferenceRank({
    reference: conflicted,
    ownedStars: 5,
    installed: installed(),
  }).reasons.includes('source_conflict'));

  const illegal = calculateReferenceRank({
    reference: workspaceReference(),
    ownedStars: 5,
    installed: Object.fromEntries(METRICS.map((attribute) => [attribute, {
      stage: 0,
      common: attribute === 'top_speed' ? 1 : 0,
      rare: 0,
      epic: 0,
    }])),
  });
  assert.equal(illegal.status, 'withheld');
  assert.equal(illegal.invalid_configuration, true);
});

test('optional nitro estimate is 56.41 on the real schema path', () => {
  const reference = workspaceReference();
  const limits = Object.fromEntries(METRICS.map((m) => [m, {...REGULAR, epic: 2}]));
  assert.equal(regularsCompleteInDraft(limits, draft()), true);

  const off = buildPerformanceRows({
    limits,
    draft: draft(),
    car: {raw: {star: 5}, maxStars: 5},
    reference,
    modifiers: {regularsComplete: true},
    estimateEnabled: false,
  });
  const nitroOff = Object.fromEntries(off.map((row) => [row.attribute, row])).nitro;
  assert.equal(nitroOff.build.state, 'unknown');
  assert.equal(nitroOff.noEipEndpoint, 55.39);

  const on = buildPerformanceRows({
    limits,
    draft: draft(),
    car: {raw: {star: 5}, maxStars: 5},
    reference,
    modifiers: {regularsComplete: true},
    estimateEnabled: true,
  });
  const nitroOn = Object.fromEntries(on.map((row) => [row.attribute, row])).nitro;
  assert.equal(nitroOn.build.state, 'estimate');
  assert.equal(nitroOn.build.value, 56.41);
  assert.equal(nitroOn.build.label, 'Estimated intermediate (planning)');

  const estimate = estimateCustomBuildStats({
    reference,
    ownedStars: 5,
    installedEpics: EPICS,
    enabled: true,
    modifiers: {regularsComplete: true},
  });
  assert.equal(estimate.attributes.nitro.estimatedStat, 56.41);
});

test('top speed: configured catalog max stays 185.0; imported 184.7 stays separate', () => {
  const reference = workspaceReference();
  const mph = reference.raw.max_stats.top_speed_mph;
  assert.ok(Math.abs(mph - 185.04434104827806) < 1e-9);
  assert.equal(Number(mph.toFixed(1)), 185.0);
  assert.equal(Number(reference.raw.no_eip_stats.top_speed_mph.toFixed(1)), 184.1);
  // Historical import is independent — do not force agreement with catalog.
  assert.equal(FIXTURE.imported_top_speed_mph, 184.7);
  assert.notEqual(FIXTURE.imported_top_speed_mph, Number(mph.toFixed(1)));
});

test('performance modes stay isolated from calculated preview', () => {
  assert.equal(savePersistencePlan('calculated').overwritesCalculatedIntoStorage, false);
  const car = {
    raw: {
      manualRank: 3064,
      topSpeed: FIXTURE.imported_top_speed_mph,
      manual_performance: null,
    },
  };
  const imported = performanceDisplayForMode('imported', {car});
  assert.equal(imported.rank, 3064);
  const calculated = performanceDisplayForMode('calculated', {
    car,
    calculatedRank: 3064,
    calculatedStats: {top_speed_mph: 185.0},
  });
  assert.equal(calculated.rank, 3064);
  assert.equal(car.raw.topSpeed, 184.7);
  assert.equal(car.raw.manualRank, 3064);
});
