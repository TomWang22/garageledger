import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatCredits,
  formatRank,
  formatStat,
  formatStatDelta,
  formatTopSpeedMph,
  statPresentation,
} from '../src/asphalt-format.js';

test('top speed half-up to tenth and strips trailing .0', () => {
  assert.equal(formatTopSpeedMph(229.99), '230');
  assert.equal(formatTopSpeedMph(234.48), '234.5');
  assert.equal(formatTopSpeedMph(194.74), '194.7');
  assert.equal(formatTopSpeedMph(185.0, {unit: true}), '185 mph');
  assert.equal(formatTopSpeedMph(null), null);
  assert.equal(formatTopSpeedMph(Number.NaN), null);
});

test('perf stats always two decimals; missing stays null not zero', () => {
  assert.equal(formatStat('acceleration', 80.184), '80.18');
  assert.equal(formatStat('handling', 78), '78.00');
  assert.equal(formatStat('nitro', 56.409), '56.41');
  assert.equal(formatStat('acceleration', null), null);
  assert.equal(formatStat('nitro', undefined), null);
});

test('rank uses thousands separators by default', () => {
  assert.equal(formatRank(3064), '3,064');
  assert.equal(formatRank(3064, {separators: false}), '3064');
  assert.equal(formatRank(12.5), null);
  assert.equal(formatRank(null), null);
});

test('credits full vs compact; compact keeps exact title', () => {
  assert.deepEqual(formatCredits(540000, {style: 'full'}), {
    text: '540,000',
    title: '540,000 credits',
  });
  const compact = formatCredits(540000, {style: 'compact'});
  assert.equal(compact.text, '540K');
  assert.equal(compact.title, '540,000 credits');
  assert.equal(formatCredits(null), null);
});

test('stat deltas follow per-metric absolute rules and stay signed', () => {
  assert.deepEqual(formatStatDelta('top_speed_mph', 1.94), {text: '+1.9', tone: 'positive'});
  assert.deepEqual(formatStatDelta('acceleration', -0.55), {text: '-0.55', tone: 'negative'});
  assert.deepEqual(formatStatDelta('rank', 17), {text: '+17', tone: 'positive'});
  assert.deepEqual(formatStatDelta('nitro', 0.001), {text: '0', tone: 'neutral'});
});

test('statPresentation keeps Estimated outside digits', () => {
  const published = statPresentation('nitro', 56.409, {estimated: false});
  assert.equal(published.text, '56.41');
  assert.equal(published.estimated, false);
  assert.equal(published.ariaLabel, '56.41');

  const estimate = statPresentation('nitro', 56.409, {estimated: true});
  assert.equal(estimate.text, '56.41');
  assert.equal(estimate.estimated, true);
  assert.equal(estimate.ariaLabel, 'Estimated 56.41');
  assert.doesNotMatch(estimate.text, /≈|~/);
});
