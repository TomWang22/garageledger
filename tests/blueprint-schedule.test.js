import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseBpString, reconcileSchedules, scheduleFromPatterns, summarizeScheduleCoverage,
} from '../src/blueprint-schedule.js';

const fordPatterns = {unlock: 30, star2: 18, star3: 24, star4: 36, star5: null, star6: null};
const ford = {
  maxStars: 4,
  asec: {bp_patterns: fordPatterns},
  a9: {bp_string: '30 / 18 / 24 / 36 (108)', bp_total: 108, bp_patterns: fordPatterns},
  tracker: {scheduleText: '35 / 18 / 24 / 36 (113)'},
};

test('Camaro numbers are incremental costs, not cumulative thresholds', () => {
  const text = '5 / 12 / 30 (47)';
  const schedule = parseBpString(text);
  assert.equal(schedule.maxStars, 3);
  assert.deepEqual(schedule.unlock, {kind: 'bp', cost: 5});
  assert.deepEqual(schedule.transitions, {2: 12, 3: 30, 4: null, 5: null, 6: null});
  assert.equal(schedule.totalBp, 47);
  assert.equal(schedule.raw.a9.bp_string, text);
});

test('KEY requires a key and contributes no blueprints to the numeric sum', () => {
  const schedule = parseBpString('KEY / 12 / 30');
  assert.deepEqual(schedule.unlock, {kind: 'key'});
  assert.equal(schedule.totalBp, 42);
});

test('zero in patterns means unknown unless there is literal KEY evidence', () => {
  const patterns = {unlock: 0, star2: 12, star3: 30, star4: null, exp_star4: 100};
  const unknown = scheduleFromPatterns(patterns);
  assert.deepEqual(unknown.unlock, {kind: 'unknown'});
  assert.equal(unknown.totalBp, null);
  assert.equal(unknown.maxStars, 3);
  assert.deepEqual(unknown.raw.asec.bp_patterns, patterns);
  assert.deepEqual(scheduleFromPatterns(patterns, {keyUnlock: true}).unlock, {kind: 'key'});
  const key = reconcileSchedules({
    a9: {bp_string: 'KEY / 12 / 30', bp_patterns: patterns},
    asec: {bp_patterns: patterns},
  });
  assert.deepEqual(key.unlock, {kind: 'key'});
  assert.deepEqual(key.conflicts, []);
  assert.equal(key.totalBp, 42);
});

test('Ford GT: retain all source observations and only withhold the disputed unlock', () => {
  const schedule = reconcileSchedules(ford);
  assert.deepEqual(schedule.unlock, {kind: 'unknown'});
  assert.deepEqual(schedule.transitions, {2: 18, 3: 24, 4: 36, 5: null, 6: null});
  assert.equal(schedule.totalBp, null);
  assert.deepEqual(schedule.conflicts.map(c => c.path), ['unlock']);
  assert.deepEqual(schedule.conflicts[0].sources, ['asec', 'a9', 'tracker']);
  assert.deepEqual(schedule.raw, {
    asec: ford.asec, a9: ford.a9, tracker: {...ford.tracker, total: 113},
  });
  assert.deepEqual(schedule.provenance, {sources: ['asec', 'a9', 'tracker']});
  assert.equal(reconcileSchedules({asec: ford.asec}).totalBp, 108);
  assert.equal(reconcileSchedules({a9: ford.a9}).totalBp, 108);
});

test('conflicts can also occur on later transitions, including between A9 lite and details', () => {
  const schedule = reconcileSchedules({
    a9: {bp_string: '5 / 12 / 30', bp_patterns: {unlock: 5, star2: 12, star3: 31}},
  });
  assert.deepEqual(schedule.unlock, {kind: 'bp', cost: 5});
  assert.equal(schedule.transitions[2], 12);
  assert.equal(schedule.transitions[3], undefined);
  assert.deepEqual(schedule.conflicts.map(c => c.path), ['star3']);
  assert.equal(schedule.totalBp, null);
});

test('tracker observations cannot fill catalog holes; above-max slots are not missing', () => {
  const schedule = reconcileSchedules({
    maxStars: 4,
    asec: {bp_patterns: {unlock: 0, star3: 24, star4: null}},
    tracker: {scheduleText: ' / 18 / 24 / 36 (78)'},
  });
  assert.deepEqual(schedule.unlock, {kind: 'unknown'});
  assert.deepEqual(schedule.transitions, {3: 24, 5: null, 6: null});
  assert.equal(schedule.totalBp, null);
  assert.deepEqual(schedule.conflicts, []);
  assert.deepEqual(schedule.raw.tracker, {scheduleText: ' / 18 / 24 / 36 (78)', total: 78});
});

test('malformed or blank slots stay unknown without shifting later costs', () => {
  for (const token of ['', '-1', '12foo', '1.5', 'Infinity']) {
    const schedule = parseBpString(`5 / ${token} / 30 (47)`);
    assert.equal(schedule.transitions[2], undefined);
    assert.equal(schedule.transitions[3], 30);
    assert.equal(schedule.totalBp, null);
  }
});

test('a reported total inconsistent with known slots is retained for review', () => {
  const schedule = parseBpString('5 / 12 / 30 (48)');
  assert.equal(schedule.totalBp, null);
  assert.equal(schedule.transitions[3], 30);
  assert.deepEqual(schedule.conflicts.map(c => c.path), ['totalBp']);
  assert.equal(summarizeScheduleCoverage([schedule]).conflictFree, 1);
});

test('coverage separates source presence, complete evidence, conflict freedom and unknown paths', () => {
  const coverage = summarizeScheduleCoverage([
    reconcileSchedules(ford),
    parseBpString('5 / 12 / 30 (47)'),
    reconcileSchedules({maxStars: 3, asec: {bp_patterns: {unlock: 0, star3: 30}}}),
  ]);
  assert.deepEqual(coverage, {
    cars: 3, sourceAvailability: {asec: 2, a9: 2, tracker: 1},
    complete: 2, conflictFree: 2, unresolved: {unlock: 2, star2: 1},
  });
});
