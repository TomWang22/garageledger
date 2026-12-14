import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assembleAttributeCalculatorRows,
  buildCalculatorSummary,
  buildPerformanceRows,
  buildStatText,
  configurationChanges,
  draftPartsFromValues,
  installedMaxDisplay,
  observationEdited,
  rankReferenceDisplay,
  eipAttributeRows,
  eipOverall,
  eipOverallText,
  estimateReasonText,
  observedGap,
  parseObservationText,
  referenceTargets,
  regularsCompleteInDraft,
} from '../src/custom-build-view.js';

const limits = (epic, regular = {stage: 5, common: 2, rare: 1}) => Object.fromEntries(
  ['top_speed', 'acceleration', 'handling', 'nitro'].map((attribute) => [attribute, {...regular, epic: epic[attribute]}]),
);

function draft(values) {
  return {
    profile: 4,
    values: Object.fromEntries(['top_speed', 'acceleration', 'handling', 'nitro'].map((attribute) => [
      attribute,
      {stage: '', common: '', rare: '', epic: values[attribute] ?? ''},
    ])),
  };
}

test('EIP rows: installed, missing, unknown, N/A and unknown cap stay distinct', () => {
  const rows = eipAttributeRows(
    limits({top_speed: 2, acceleration: 2, handling: 0, nitro: null}),
    draft({top_speed: '1', acceleration: ''}),
  );
  const [ts, acc, hand, nitro] = rows;
  assert.deepEqual(ts.slots.map((s) => s.status), ['installed', 'missing']);
  assert.deepEqual(acc.slots.map((s) => s.status), ['unknown', 'unknown']);
  assert.equal(hand.state, 'na');
  assert.equal(nitro.state, 'unknown_limit');
  const overall = eipOverall(rows);
  assert.equal(overall.exact, false);
  assert.equal(overall.available, 4);
  assert.equal(overall.installed, 1);
  assert.equal(overall.missing, null, 'no exact missing count while anything is unknown');
});

test('explicit zero is known and counts as missing slots', () => {
  const rows = eipAttributeRows(limits({top_speed: 2, acceleration: 0, handling: 0, nitro: 0}), draft({top_speed: '0'}));
  const overall = eipOverall(rows);
  assert.equal(overall.exact, true);
  assert.equal(overall.missing, 2);
  assert.match(eipOverallText(overall), /Total installed 0 \/ 2 available · missing 2/);
});

test('vehicle with no EIP slots reports N/A', () => {
  const rows = eipAttributeRows(limits({top_speed: 0, acceleration: 0, handling: 0, nitro: 0}), draft({}));
  const overall = eipOverall(rows);
  assert.equal(overall.noneAvailable, true);
  assert.match(eipOverallText(overall), /N\/A/);
});

test('observation text: blank is unknown, rank is a whole number, zero is rejected', () => {
  const ok = parseObservationText({rank: '3064', top_speed_mph: '', acceleration: '61.5'});
  assert.equal(ok.ok, true);
  assert.equal(ok.values.top_speed_mph, null);
  assert.equal(ok.values.rank, 3064);
  assert.equal(ok.hasValue, true);
  const bad = parseObservationText({rank: '30.5', nitro: '0', handling: 'x'});
  assert.equal(bad.ok, false);
  assert.deepEqual(Object.keys(bad.errors).sort(), ['handling', 'nitro', 'rank']);
  assert.equal(parseObservationText({}).hasValue, false);
});

test('regulars complete only when every cap is known and met', () => {
  const caps = limits({top_speed: 1, acceleration: 0, handling: 0, nitro: 0});
  const full = {
    profile: 4,
    values: Object.fromEntries(Object.keys(caps).map((a) => [a, {stage: '5', common: '2', rare: '1', epic: ''}])),
  };
  assert.equal(regularsCompleteInDraft(caps, full), true);
  full.values.nitro.rare = '0';
  assert.equal(regularsCompleteInDraft(caps, full), false);
});

test('reference targets and observed gap are reference minus observed, null when unknown', () => {
  const reference = {raw: {star_profiles: {3: {stats: {rank: 2000, top_speed_mph: 190}}}}, max_stats: {rank: 2500, top_speed_mph: 195}};
  const targets = referenceTargets({raw: {star: 3}, maxStars: 5}, reference);
  assert.equal(targets.currentStar.top_speed_mph, 190);
  assert.equal(targets.goldMax.rank, 2500);
  assert.equal(observedGap({top_speed_mph: 188}, targets.currentStar, 'top_speed_mph'), 2);
  assert.equal(observedGap({top_speed_mph: null}, targets.currentStar, 'top_speed_mph'), null);
  assert.equal(observedGap({rank: 1}, null, 'rank'), null);
});

test('withheld estimate reasons have plain text', () => {
  assert.match(estimateReasonText('missing_same_star_no_eip'), /same-star no-EIP/);
  assert.match(estimateReasonText('calculation_blocked'), /catalog calculation is blocked/);
  assert.match(estimateReasonText('max_star_zero_eip_slots'), /max-star EIP slots are zero/);
  assert.match(estimateReasonText('something_new'), /Withheld/);
});

test('installed/max display: known, unknown installed, zero cap is N/A', () => {
  assert.deepEqual(installedMaxDisplay(1, 2), {text: '1/2', state: 'known'});
  assert.deepEqual(installedMaxDisplay(0, 2), {text: '0/2', state: 'known'});
  assert.deepEqual(installedMaxDisplay(null, 2), {text: 'unknown/2', state: 'unknown_installed'});
  assert.deepEqual(installedMaxDisplay(0, 0), {text: 'N/A', state: 'na'});
  assert.deepEqual(installedMaxDisplay(null, 0), {text: 'N/A', state: 'na'});
  assert.deepEqual(installedMaxDisplay(1, null), {text: '1/unknown', state: 'unknown_limit'});
  assert.deepEqual(installedMaxDisplay(undefined, undefined), {text: 'unknown/unknown', state: 'unknown'});
});

test('EIP rows expose installed/max text; blank draft is unknown, not 0', () => {
  const rows = eipAttributeRows(
    limits({top_speed: 2, acceleration: 2, handling: 0, nitro: 1}),
    draft({top_speed: '1', acceleration: '', nitro: '0'}),
  );
  assert.deepEqual(rows.map((row) => row.installedMax.text), ['1/2', 'unknown/2', 'N/A', '0/1']);
});

const ATTRIBUTES = ['top_speed', 'acceleration', 'handling', 'nitro'];
const epicSlots = (value) => Object.fromEntries(ATTRIBUTES.map((a) => [a, value]));

function buildFixture(overrides = {}) {
  const stats = (rank, speed, acc, hand, nit) => ({
    rank, top_speed_mph: speed, acceleration: acc, handling: hand, nitro: nit,
  });
  const reference = {
    max_stars: 5,
    raw: {
      star_profiles: {
        3: {epic: epicSlots(2), stats: stats(2000, 190, 60, 50, 40), no_eip_stats: stats(1800, 180, 56, 46, 36)},
        5: {epic: epicSlots(2), stats: stats(2600, 200, 66, 56, 46), no_eip_stats: stats(2400, 190, 62, 52, 42)},
      },
    },
    max_stats: stats(2600, 200, 66, 56, 46),
  };
  return {
    limits: limits({top_speed: 2, acceleration: 2, handling: 0, nitro: 2}),
    draft: draft({top_speed: '1', acceleration: '', handling: '', nitro: '2'}),
    car: {raw: {star: 3}, maxStars: 5},
    reference,
    ...overrides,
  };
}

test('build stat is unknown for partial EIP when no validated effects and estimate is off', () => {
  const rows = buildPerformanceRows(buildFixture());
  const [ts, acc, hand, nitro] = rows;
  assert.equal(ts.installedMax.text, '1/2');
  assert.equal(ts.build.state, 'unknown');
  assert.equal(ts.build.value, null);
  assert.equal(ts.missingGain, null);
  assert.equal(ts.perEip.state, 'unknown');
  assert.equal(acc.installedMax.text, 'unknown/2');
  assert.equal(acc.build.state, 'unknown');
  assert.equal(hand.installedMax.text, 'N/A');
  assert.equal(hand.perEip.state, 'na');
  assert.equal(hand.build.state, 'unknown', 'zero EIP slots do not suppress vehicle performance as N/A');
  assert.equal(nitro.build.state, 'unknown', 'full installed count alone does not validate a build stat');
  assert.equal(buildStatText(ts.build), 'Unknown');
  assert.equal(buildStatText(hand.build), 'Unknown');
});

test('zero EIP slots: installed N/A but validated build stat still shows', () => {
  const rows = buildPerformanceRows(buildFixture({
    limits: limits({top_speed: 0, acceleration: 0, handling: 0, nitro: 0}),
    draft: draft({}),
    validatedStats: {top_speed: 185, acceleration: 80, handling: 70, nitro: 50},
  }));
  for (const row of rows) {
    assert.equal(row.installedMax.text, 'N/A');
    assert.equal(row.perEip.state, 'na');
    assert.equal(row.build.state, 'validated');
    assert.ok(row.build.value != null);
  }
  assert.equal(buildStatText(rows[0].build), '185');
});

test('zero EIP slots without validated stats: build is Unknown, not N/A', () => {
  const rows = buildPerformanceRows(buildFixture({
    limits: limits({top_speed: 0, acceleration: 0, handling: 0, nitro: 0}),
    draft: draft({}),
  }));
  assert.ok(rows.every((row) => row.build.state === 'unknown'));
  assert.ok(rows.every((row) => row.perEip.state === 'na'));
  assert.ok(rows.every((row) => row.installedMax.text === 'N/A'));
});

test('full-EIP targets are labeled endpoints, never the current build', () => {
  const [ts] = buildPerformanceRows(buildFixture());
  assert.equal(ts.endpoint.value, 190);
  assert.match(ts.endpoint.label, /^Full-EIP endpoint at 3★/);
  assert.equal(ts.endpoint.isCurrentBuild, false);
  assert.equal(ts.goldMax.value, 200);
  assert.match(ts.goldMax.label, /Gold-max full-EIP endpoint at 5★/);
  assert.equal(ts.goldMax.isCurrentBuild, false);
  for (const text of [ts.endpoint.label, ts.goldMax.label]) assert.doesNotMatch(text, /current build/i);
  assert.equal(ts.build.value, null, 'endpoint numbers are not copied into the build stat');
});

test('owned = max collapses the gold-max endpoint into one labeled endpoint', () => {
  const [ts] = buildPerformanceRows(buildFixture({car: {raw: {star: 5}, maxStars: 5}}));
  assert.equal(ts.endpoint.value, 200);
  assert.match(ts.endpoint.label, /Full-EIP endpoint at 5★ \(gold max\)/);
  assert.equal(ts.goldMax, null);
  assert.equal(ts.build.state, 'unknown');
});

test('interpolation is off by default and labeled when explicitly enabled', () => {
  const off = buildPerformanceRows(buildFixture());
  assert.ok(off.every((row) => row.build.state !== 'estimate' && row.perEip.state !== 'estimate'));
  assert.equal(off[0].estimateReason, null);

  const explicitFalse = buildPerformanceRows(buildFixture({estimateEnabled: 'yes'}));
  assert.equal(explicitFalse[0].build.state, 'unknown', 'only literal true enables the estimate');

  const on = buildPerformanceRows(buildFixture({estimateEnabled: true}));
  const [ts, acc, hand] = on;
  assert.equal(ts.build.state, 'estimate');
  assert.equal(ts.build.value, 185);
  assert.match(ts.build.label, /Estimated intermediate \(planning\)/);
  assert.equal(ts.missingGain, 5);
  assert.equal(ts.perEip.value, 5);
  assert.equal(buildStatText(ts.build, 'top_speed_mph'), '185');
  assert.doesNotMatch(buildStatText(ts.build, 'top_speed_mph'), /≈|~/);
  assert.equal(acc.build.state, 'unknown', 'unknown installed stays unknown even with estimate on');
  assert.equal(hand.build.state, 'unknown', 'zero-slot attribute stays Unknown without validated stats');
  assert.equal(hand.perEip.state, 'na');
});

test('enabled estimate that is withheld reports why and still shows unknown', () => {
  const rows = buildPerformanceRows(buildFixture({estimateEnabled: true, modifiers: {evo: true}}));
  assert.equal(rows[0].build.state, 'unknown');
  assert.equal(rows[0].estimateReason, 'evo_oc');
});

test('validated effects are the only non-estimate source of a build stat', () => {
  const rows = buildPerformanceRows(buildFixture({validatedStats: {top_speed: 185}}));
  assert.equal(rows[0].build.state, 'validated');
  assert.equal(rows[0].build.value, 185);
  assert.equal(rows[0].missingGain, 5);
  assert.equal(buildStatText(rows[0].build), '185');
  assert.equal(rows[1].build.state, 'unknown');
});

test('Kimera-like 2/0/2/1 with regulars complete promotes only 0 and full attribute endpoints', () => {
  const stats = (rank, speed, acc, hand, nit) => ({
    rank, top_speed_mph: speed, acceleration: acc, handling: hand, nitro: nit,
  });
  const reference = {
    max_stars: 5,
    no_eip_stats: stats(2970, 184, 80.18, 77, 55.39),
    raw: {
      no_eip_stats: stats(2970, 184, 80.18, 77, 55.39),
      star_profiles: {
        5: {epic: {top_speed: 2, acceleration: 2, handling: 2, nitro: 2}, stats: stats(3108, 185, 80.98, 78.18, 57.43)},
      },
    },
    max_stats: stats(3108, 185, 80.98, 78.18, 57.43),
  };
  const regular = {stage: 12, common: 8, rare: 4};
  const limits = Object.fromEntries(['top_speed', 'acceleration', 'handling', 'nitro'].map((a) => [
    a, {...regular, epic: 2},
  ]));
  const draft = {
    profile: 5,
    values: {
      top_speed: {stage: '12', common: '8', rare: '4', epic: '2'},
      acceleration: {stage: '12', common: '8', rare: '4', epic: '0'},
      handling: {stage: '12', common: '8', rare: '4', epic: '2'},
      nitro: {stage: '12', common: '8', rare: '4', epic: '1'},
    },
  };
  assert.equal(regularsCompleteInDraft(limits, draft), true);
  const rows = buildPerformanceRows({
    limits,
    draft,
    car: {raw: {star: 5}, maxStars: 5},
    reference,
    modifiers: {regularsComplete: true},
  });
  const [ts, acc, hand, nitro] = rows;
  assert.equal(ts.build.state, 'endpoint');
  assert.equal(ts.build.value, 185);
  assert.equal(acc.build.state, 'endpoint');
  assert.equal(acc.build.value, 80.18);
  assert.equal(hand.build.state, 'endpoint');
  assert.equal(hand.build.value, 78.18);
  assert.equal(nitro.build.state, 'unknown', 'partial EIP stays Unknown without estimate');
});

test('calculation_blocked stock still publishes agreeing metrics via installedBuild', () => {
  const stock = {rank: 2100, top_speed_mph: 205.4, acceleration: 79.04, handling: 55.1, nitro: 48.2};
  const zeros = Object.fromEntries(['top_speed', 'acceleration', 'handling', 'nitro'].map((a) => [
    a, {stage: 0, common: 0, rare: 0, epic: 0},
  ]));
  const draft = {
    profile: 0,
    values: Object.fromEntries(Object.entries(zeros).map(([a, row]) => [
      a, Object.fromEntries(Object.entries(row).map(([k, v]) => [k, String(v)])),
    ])),
  };
  const rows = buildPerformanceRows({
    limits: zeros,
    draft,
    car: {
      raw: {star: 3, upgStar: 0},
      parts: zeros,
      maxStars: 3,
    },
    reference: {
      max_stars: 3,
      stock_stats: stock,
      raw: {
        calculation_blocked: true,
        conflicts: [{path: 'star_profiles.1.stats.acceleration', alternatives: {asec: 79.04, a9garage: 79.40}}],
        stock_stats: stock,
      },
    },
    modifiers: {regularsComplete: true},
    installedBuild: {
      kind: 'stock',
      owned: 3,
      packageProfile: 0,
      installedProfileForCalc: 0,
    },
  });
  assert.equal(rows.find((r) => r.attribute === 'top_speed').build.state, 'endpoint');
  assert.equal(rows.find((r) => r.attribute === 'top_speed').build.value, 205.4);
  assert.equal(rows.find((r) => r.attribute === 'acceleration').build.value, 79.04);
});

test('endpoint promotion withholds when calculation_blocked or endpointGate refuses the node', () => {
  const stats = (rank, speed, acc, hand, nit) => ({
    rank, top_speed_mph: speed, acceleration: acc, handling: hand, nitro: nit,
  });
  const regular = {stage: 12, common: 8, rare: 4};
  const limits = Object.fromEntries(['top_speed', 'acceleration', 'handling', 'nitro'].map((a) => [
    a, {...regular, epic: 2},
  ]));
  const draft = {
    profile: 5,
    values: {
      top_speed: {stage: '12', common: '8', rare: '4', epic: '2'},
      acceleration: {stage: '12', common: '8', rare: '4', epic: '0'},
      handling: {stage: '12', common: '8', rare: '4', epic: '2'},
      nitro: {stage: '12', common: '8', rare: '4', epic: '0'},
    },
  };
  const blocked = buildPerformanceRows({
    limits,
    draft,
    car: {raw: {star: 5}, maxStars: 5},
    reference: {
      max_stars: 5,
      no_eip_stats: stats(2970, 184, 80.18, 77, 55.39),
      max_stats: stats(3108, 185, 80.98, 78.18, 57.43),
      raw: {
        calculation_blocked: true,
        no_eip_stats: stats(2970, 184, 80.18, 77, 55.39),
        star_profiles: {
          5: {epic: {top_speed: 2, acceleration: 2, handling: 2, nitro: 2}, stats: stats(3108, 185, 80.98, 78.18, 57.43)},
        },
      },
    },
    modifiers: {regularsComplete: true},
  });
  assert.ok(blocked.every((row) => row.build.state === 'unknown'), 'calculation_blocked withholds promotion');

  const partialBaseline = buildPerformanceRows({
    limits,
    draft,
    car: {raw: {star: 5}, maxStars: 5},
    reference: {
      max_stars: 5,
      no_eip_stats: {...stats(2970, 184, 80.18, 77, 55.39), baseline: 'partial'},
      max_stats: stats(3108, 185, 80.98, 78.18, 57.43),
      raw: {
        no_eip_stats: {...stats(2970, 184, 80.18, 77, 55.39), baseline: 'partial'},
        star_profiles: {
          5: {
            epic: {top_speed: 2, acceleration: 2, handling: 2, nitro: 2},
            stats: {...stats(3108, 185, 80.98, 78.18, 57.43), baseline: 'partial'},
          },
        },
      },
    },
    modifiers: {regularsComplete: true},
  });
  assert.equal(partialBaseline[0].build.state, 'unknown', 'partial full-EIP baseline withheld');
  assert.equal(partialBaseline[1].build.state, 'unknown', 'partial no-EIP baseline withheld');
});

test('rank reference display is informational, labeled, and N/A for zero slots', () => {
  const rankReference = {
    top_speed: {epic: {value: 120, provenance: 'source_reported'}},
    acceleration: {epic: {value: 90, provenance: 'endpoint_reconciled'}},
    handling: {epic: {value: 70, provenance: 'source_reported'}},
    nitro: {epic: {value: 60, provenance: 'something_else'}},
  };
  assert.equal(
    rankReferenceDisplay({nitro: {epic: {value: 9, provenance: 'independently_validated'}}}, 'nitro', 2),
    null,
    'independently_validated without rank_validated gate is withheld',
  );
  assert.equal(
    rankReferenceDisplay({nitro: {epic: {value: 9, provenance: 'independently_validated', rank_validated: true}}}, 'nitro', 2).validated,
    true,
  );
  const ts = rankReferenceDisplay(rankReference, 'top_speed', 2);
  assert.equal(ts.value, 120);
  assert.equal(ts.validated, false);
  assert.match(ts.label, /unvalidated/);
  assert.equal(rankReferenceDisplay(rankReference, 'acceleration', 2).provenance, 'endpoint_reconciled');
  assert.equal(rankReferenceDisplay(rankReference, 'handling', 0), null, 'zero-slot rank is not applicable');
  assert.equal(rankReferenceDisplay(rankReference, 'nitro', 2), null);
  assert.equal(rankReferenceDisplay(null, 'top_speed', 2), null);
});

test('draft parts parse text without clamping; blank and invalid stay unknown', () => {
  const parts = draftPartsFromValues({profile: 4, values: {
    top_speed: {stage: '5', common: '0', rare: '', epic: '2'},
    acceleration: {stage: 'x', common: '', rare: '', epic: ''},
  }});
  assert.deepEqual(parts.top_speed, {stage: 5, common: 0, rare: null, epic: 2});
  assert.deepEqual(parts.acceleration, {stage: null, common: null, rare: null, epic: null});
  assert.deepEqual(parts.nitro, {stage: null, common: null, rare: null, epic: null});
});

test('configuration changes separate owned stars, EIPs, regular parts and reference profile', () => {
  const car = {raw: {star: 4, upgStar: 4}};
  const diff = {
    changedRows: [
      {attribute: 'top_speed', kind: 'epic', before: null, after: 1},
      {attribute: 'top_speed', kind: 'stage', before: 4, after: 5},
    ],
    profile: {before: 4, after: 5, changed: true},
  };
  const changes = configurationChanges({car, ownedStars: 5, diff});
  assert.deepEqual(changes.stars, {before: 4, after: 5, changed: true});
  assert.deepEqual(changes.eip.map((row) => row.kind), ['epic']);
  assert.deepEqual(changes.regular.map((row) => row.kind), ['stage']);
  assert.equal(changes.profile.changed, true);
  assert.equal(changes.changed, true);

  const none = configurationChanges({car, ownedStars: 4, diff: {changedRows: [], profile: {changed: false}}});
  assert.equal(none.changed, false);
  assert.equal(configurationChanges({car, ownedStars: 3, diff: null}).changed, true, 'stars alone are a change');
});

test('observation edits compare parsed values; blank stays distinct from a number', () => {
  const before = {rank: 2844, top_speed_mph: null, acceleration: null, handling: null, nitro: null};
  assert.equal(observationEdited(before, {...before}), false);
  assert.equal(observationEdited(before, {...before, top_speed_mph: 193.5}), true);
  assert.equal(observationEdited(before, {...before, rank: null}), true);
});

test('calculator summary and attribute rows assemble presentation without mutating engines', () => {
  const eipRows = eipAttributeRows(
    limits({top_speed: 2, acceleration: 0, handling: 2, nitro: 2}),
    draft({top_speed: '1', acceleration: '', handling: '2', nitro: '1'}),
  );
  const performanceRows = buildPerformanceRows(buildFixture({estimateEnabled: true}));
  const referenceRank = {
    status: 'calculated',
    predicted_rank: 3064,
    target_rank: 3108,
    remaining_rank_gain: 44,
    label: 'A9Garage reference',
    disclosure: 'planning',
    provenance: {model: 'baseline'},
    per_eip: {top_speed: {value: 31, label: '+31'}},
    installed_rank: {
      top_speed: {epic_installed_rank: 31, epic_remaining_rank: 31},
    },
  };
  const overall = eipOverall(eipRows);
  const summary = buildCalculatorSummary({
    referenceRank,
    remaining: {complete: true, credits: 540_000, eip: {missing: 3}},
    overall,
  });
  assert.equal(summary.rank, 3064);
  assert.equal(summary.targetRank, 3108);
  assert.equal(summary.remainingRankGain, 44);
  assert.equal(summary.remainingCredits, 540_000);
  assert.equal(summary.rankValidated, false);

  const rows = assembleAttributeCalculatorRows({
    eipRows,
    performanceRows,
    referenceRank,
    parts: null,
    reference: null,
    ownedStars: 5,
  });
  assert.equal(rows[0].attribute, 'top_speed');
  assert.equal(rows[0].rankPerEip, 31);
  assert.equal(rows[0].installedRankContribution, 31);
  assert.equal(rows[0].remainingRankContribution, 31);
  assert.equal(typeof rows[0].estimatedStatPerEip, 'number');
  assert.equal(rows[0].estimatedStatPerEip, performanceRows[0].perEip.value);
});

const KMH_PER_MPH = 1.609344;
const mph = (kmh) => kmh / KMH_PER_MPH;

function near(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} !~ ${expected}`);
}

function develRows({
  installed = '1',
  handlingEpic = 2,
  maxHandlingEpic = 4,
  blocked = false,
  estimateEnabled = true,
  regularsComplete = true,
} = {}) {
  const stats = (rank, ts, acc, hand, nit, star) => ({
    rank, top_speed_mph: mph(ts), acceleration: acc, handling: hand, nitro: nit, star,
  });
  const slots = (n, hand = n) => ({top_speed: n, acceleration: n, handling: hand, nitro: n});
  const reference = {
    car_id: 'devel-sixteen',
    provider: 'asec',
    release_id: 'asec:devel',
    source_speed_unit: 'km/h',
    max_stars: 6,
    calculation_blocked: blocked,
    star_profiles: {
      5: {epic: slots(2, handlingEpic), stats: stats(5038, 555.4, 80.45, 54.58, 35.78, 5)},
      6: {
        epic: slots(4, maxHandlingEpic),
        stats: stats(5255, 556.5, 81.38, 56.38, 38.47, 6),
        no_eip_stats: stats(5043, 555.7, 80.38, 54.46, 36.19, 6),
      },
    },
    no_eip_stats: stats(5043, 555.7, 80.38, 54.46, 36.19, 6),
  };
  const regular = {stage: 12, common: 8, rare: 4};
  return buildPerformanceRows({
    limits: Object.fromEntries(ATTRIBUTES.map((attribute) => [attribute, {
      ...regular,
      epic: attribute === 'handling' ? handlingEpic : 2,
    }])),
    draft: {
      profile: 5,
      values: Object.fromEntries(ATTRIBUTES.map((attribute) => [attribute, {
        stage: '12',
        common: '8',
        rare: '4',
        epic: attribute === 'handling' && handlingEpic === 0 ? '0' : installed,
      }])),
    },
    car: {raw: {star: 5}, maxStars: 6},
    reference,
    estimateEnabled,
    modifiers: {regularsComplete},
  });
}

test('below-max Devel partial EIP shows Estimated stats, per EIP, and missing gain in mph', () => {
  const [ts, acc, hand, nitro] = develRows({installed: '1'});
  assert.equal(ts.build.state, 'estimate');
  assert.match(ts.build.label, /Estimated/);
  assert.equal(ts.perEip.state, 'estimate');
  assert.match(ts.perEip.label, /equal-increment/);
  near(ts.perEip.value, 0.2 / KMH_PER_MPH);
  near(ts.build.value, 555.2 / KMH_PER_MPH);
  near(ts.missingGain, 0.2 / KMH_PER_MPH);
  near(ts.endpoint.value, 555.4 / KMH_PER_MPH);
  near(ts.goldMax.value, 556.5 / KMH_PER_MPH);
  assert.equal(ts.noEipEndpoint, null);
  assert.equal(ts.estimateReason, null);
  near(acc.build.value, 80.2);
  near(acc.perEip.value, 0.25);
  near(hand.build.value, 54.1);
  near(nitro.build.value, 35.21);
  assert.equal(acc.build.state, 'estimate');
  assert.doesNotMatch(ts.build.label, /rank/i);

  const calc = assembleAttributeCalculatorRows({
    eipRows: [
      {attribute: 'top_speed', label: 'Top speed', state: 'partial', available: 2, limit: 2, installed: 1},
    ],
    performanceRows: [ts],
    referenceRank: {status: 'calculated', per_eip: {top_speed: {value: 7}}, installed_rank: {}},
    parts: null,
    reference: null,
    ownedStars: 5,
  });
  near(calc[0].estimatedStatPerEip, 0.2 / KMH_PER_MPH);
  assert.equal(calc[0].rankPerEip, 7);
  near(calc[0].remainingStatGain, 0.2 / KMH_PER_MPH);
  near(calc[0].targetStat, 555.4 / KMH_PER_MPH);
});

test('below-max Devel with zero EIPs installed estimates the owned-full minus two gains', () => {
  const [ts, acc, hand, nitro] = develRows({installed: '0'});
  assert.equal(ts.build.state, 'estimate');
  near(ts.build.value, 555.0 / KMH_PER_MPH);
  near(acc.build.value, 79.95);
  near(hand.build.value, 53.62);
  near(nitro.build.value, 34.64);
  near(acc.missingGain, 0.5);
});

test('full EIP install below max stays the published owned full endpoint', () => {
  const [ts, acc] = develRows({installed: '2'});
  assert.equal(ts.build.state, 'endpoint');
  near(ts.build.value, 555.4 / KMH_PER_MPH);
  assert.equal(acc.build.state, 'endpoint');
  assert.equal(acc.build.value, 80.45);
  assert.equal(ts.perEip.state, 'unknown');
  assert.equal(ts.missingGain, 0);
});

test('zero-slot attribute shows exact owned full performance and keeps EIP N/A', () => {
  const [ts, acc, hand] = develRows({installed: '1', handlingEpic: 0});
  assert.equal(hand.installedMax.text, 'N/A');
  assert.equal(hand.perEip.state, 'na');
  assert.equal(hand.build.state, 'endpoint');
  assert.equal(hand.build.value, 54.58);
  assert.equal(hand.missingGain, null);
  assert.equal(ts.build.state, 'estimate');
  near(ts.build.value, 555.2 / KMH_PER_MPH);
  assert.equal(acc.build.state, 'estimate');
  assert.equal(hand.estimateReason, null);
  assert.equal(ts.estimateReason, null);
});

test('one withheld attribute stays Unknown without clearing Estimated siblings', () => {
  const [ts, acc, hand, nitro] = develRows({installed: '1', maxHandlingEpic: 0});
  assert.equal(hand.build.state, 'unknown');
  assert.equal(hand.perEip.state, 'unknown');
  assert.equal(ts.build.state, 'estimate');
  near(ts.build.value, 555.2 / KMH_PER_MPH);
  assert.equal(acc.build.state, 'estimate');
  assert.equal(nitro.build.state, 'estimate');
  assert.equal(ts.estimateReason, null);
  assert.equal(hand.estimateReason, 'max_star_zero_eip_slots');
});

test('calculation_blocked withholds the estimate instead of showing Estimated', () => {
  const rows = develRows({installed: '1', blocked: true});
  assert.ok(rows.every((row) => row.build.state === 'unknown'));
  assert.ok(rows.every((row) => row.estimateReason === 'calculation_blocked'));
});
