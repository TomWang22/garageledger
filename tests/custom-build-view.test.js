import test from 'node:test';
import assert from 'node:assert/strict';
import {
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
  assert.match(estimateReasonText('something_new'), /Withheld/);
});
