import test from 'node:test';
import assert from 'node:assert/strict';
import {collectionMetricLabel, formatDelta, formatMetricDisplay, statRows, deltaPlan} from '../src/stat-display.js';
import {provenanceIncludes} from '../src/confirmation-provenance.js';

const fullStats = {
  rank: 3000,
  top_speed_mph: 215.5,
  acceleration: 80.5,
  handling: 50,
  nitro: 40.25,
};

test('formatDelta signs finite deltas and keeps zero neutral', () => {
  assert.deepEqual(formatDelta(12), {text: '+12', tone: 'positive'});
  assert.deepEqual(formatDelta(1.5), {text: '+1.5', tone: 'positive'});
  assert.deepEqual(formatDelta(1.25), {text: '+1.25', tone: 'positive'});
  assert.deepEqual(formatDelta(-2), {text: '-2', tone: 'negative'});
  assert.deepEqual(formatDelta(-0.5), {text: '-0.5', tone: 'negative'});
  assert.deepEqual(formatDelta(0), {text: '0', tone: 'neutral'});
  assert.deepEqual(formatDelta(0.001), {text: '0', tone: 'neutral'});
  assert.deepEqual(formatDelta(-0.004), {text: '0', tone: 'neutral'});
});

test('provenanceIncludes ignores non-strings such as metricSources', () => {
  const metricSources = {top_speed_mph: {kind: 'manual_observation', detail: null}};
  assert.equal(provenanceIncludes(metricSources, 'unverified'), false);
  assert.equal(provenanceIncludes('tracker_displayed_unverified', 'unverified'), true);
  assert.equal(provenanceIncludes(null, 'unverified'), false);
});

test('formatDelta withholds non-finite values', () => {
  assert.equal(formatDelta(null), null);
  assert.equal(formatDelta(undefined), null);
  assert.equal(formatDelta(Number.NaN), null);
  assert.equal(formatDelta(Number.POSITIVE_INFINITY), null);
  assert.equal(formatDelta('12'), null);
});

test('collection metric labels keep Top speed on one line and put mph on the value', () => {
  assert.equal(collectionMetricLabel('top_speed_mph', 'Top speed (mph)'), 'Top speed');
  assert.equal(collectionMetricLabel('acceleration', 'Acceleration'), 'Acceleration');
  assert.equal(collectionMetricLabel('handling', 'Handling'), 'Handling');
  assert.equal(collectionMetricLabel('nitro', 'Nitro'), 'Nitro');
  assert.equal(collectionMetricLabel('rank', 'Rank'), 'Rank');
  assert.equal(collectionMetricLabel('manualRank', 'Imported rank'), 'Imported rank');
  assert.equal(formatMetricDisplay('top_speed_mph', '124.9'), '124.9 mph');
  assert.equal(formatMetricDisplay('top_speed_mph', '—'), '—');
  assert.equal(formatMetricDisplay('acceleration', '80.50'), '80.50');
  assert.equal(formatMetricDisplay('rank', '3000'), '3000');
});

test('statRows are MPH-first with tabular precision and an em dash for unknown', () => {
  const rows = statRows({
    source: 'calculated',
    label: 'Calculated',
    stats: fullStats,
    manualRank: 1111,
  });
  assert.deepEqual(rows.map((row) => row.key), [
    'top_speed_mph',
    'acceleration',
    'handling',
    'nitro',
    'rank',
  ]);
  assert.deepEqual(rows.map((row) => row.label), [
    'Top speed',
    'Acceleration',
    'Handling',
    'Nitro',
    'Rank',
  ]);
  assert.equal(rows[0].display, '215.5 mph');
  assert.equal(rows[1].display, '80.50');
  assert.equal(rows[2].display, '50.00');
  assert.equal(rows[3].display, '40.25');
  assert.equal(rows[4].display, '3,000');
  assert.equal(rows.some((row) => row.label === 'Imported rank'), false);

  const unknown = statRows({source: 'unavailable', stats: null, manualRank: null});
  assert.ok(unknown.every((row) => row.display === '—' && row.value == null));
});

test('statRows never adds a separate Imported rank attribute; garageRank fills canonical Rank', () => {
  const bare = statRows({
    source: 'tracker',
    stats: {rank: null, top_speed_mph: 205, acceleration: 72, handling: 42, nitro: 32},
    manualRank: 900,
  });
  assert.equal(bare.find((row) => row.key === 'top_speed_mph').display, '205 mph');
  assert.equal(bare.find((row) => row.key === 'rank').display, '—');
  assert.equal(bare.some((row) => row.label === 'Imported rank' || row.key === 'manualRank'), false);

  const aligned = statRows({
    source: 'tracker',
    stats: {rank: null, top_speed_mph: 205, acceleration: 72, handling: 42, nitro: 32},
    manualRank: 900,
  }, {garageRank: {rank: 900, source: 'imported_manual_rank', label: 'Imported'}});
  const rank = aligned.find((row) => row.key === 'rank');
  assert.equal(rank.display, '900');
  assert.equal(rank.provenance, 'Imported');
  assert.match(rank.provenanceNote, /Historical imported/);
  assert.equal(aligned.some((row) => row.key === 'manualRank'), false);
});

test('explicit Calculated withhold stays blank even when manualRank exists in storage', () => {
  const rows = statRows({
    source: 'unavailable',
    stats: null,
    manualRank: 3064,
  }, {garageRank: {rank: null, source: 'unknown', label: 'Unknown', importedManualRank: 3064}});
  assert.equal(rows.find((row) => row.key === 'rank').display, '—');
  assert.equal(rows.some((row) => row.key === 'manualRank'), false);
});

test('deltaPlan compares finite metric pairs and withholds unresolved evidence with a warning', () => {
  const subject = {source: 'calculated', stats: fullStats, manualRank: null};
  const baseline = {
    source: 'calculated',
    stats: {rank: 2800, top_speed_mph: 210, acceleration: 80.5, handling: 55, nitro: 40},
    manualRank: null,
  };
  const planned = deltaPlan(subject, baseline);
  assert.equal(planned.warning, null);
  assert.equal(planned.deltas.top_speed_mph, 5.5);
  assert.equal(planned.deltas.acceleration, 0);
  assert.equal(planned.deltas.handling, -5);
  assert.equal(planned.deltas.rank, 200);
  assert.deepEqual(formatDelta(planned.deltas.top_speed_mph), {text: '+5.5', tone: 'positive'});
  assert.deepEqual(formatDelta(planned.deltas.handling), {text: '-5', tone: 'negative'});
  assert.deepEqual(formatDelta(planned.deltas.acceleration), {text: '0', tone: 'neutral'});

  assert.deepEqual(deltaPlan(subject, null), {warning: null, deltas: {}});

  const unresolved = deltaPlan(
    {source: 'unavailable', stats: null, manualRank: 1111},
    baseline,
  );
  assert.equal(unresolved.warning, 'Deltas withheld: unresolved evidence.');
  assert.ok(Object.values(unresolved.deltas).every((value) => value == null));

  const partial = deltaPlan(
    {
      source: 'tracker',
      stats: {rank: null, top_speed_mph: 205, acceleration: 72, handling: 42, nitro: 32},
      manualRank: 900,
    },
    baseline,
    {garageRank: {rank: 900, source: 'imported_manual_rank', label: 'Imported'}},
  );
  assert.equal(partial.deltas.top_speed_mph, -5);
  assert.equal(partial.deltas.acceleration, 72 - 80.5);
  assert.equal(partial.deltas.handling, -13);
  assert.equal(partial.deltas.nitro, -8);
  assert.equal(partial.deltas.rank, 900 - 2800);
  assert.equal(partial.warning, null);

  const missingRank = deltaPlan(
    {
      source: 'tracker',
      stats: {rank: null, top_speed_mph: 205, acceleration: 72, handling: 42, nitro: 32},
      manualRank: null,
    },
    baseline,
  );
  assert.equal(missingRank.deltas.top_speed_mph, -5);
  assert.equal(missingRank.deltas.rank, null);
  assert.match(missingRank.warning, /unresolved/);
});
