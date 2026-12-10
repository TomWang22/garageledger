import test from 'node:test';
import assert from 'node:assert/strict';
import {CLASS_ORDER, classAccent, classBadgeProps} from '../src/class-colors.js';

test('class order is D C B A S Unknown', () => {
  assert.deepEqual(CLASS_ORDER, ['D', 'C', 'B', 'A', 'S', 'Unknown']);
});

test('each class has accent token name and letter badge', () => {
  for (const c of CLASS_ORDER) {
    const a = classAccent(c);
    assert.match(a.cssVar, /^--gl-class-/);
    assert.equal(classBadgeProps(c).letter, c === 'Unknown' ? '?' : c);
  }
});

test('unrecognized class uses unknown badge', () => {
  const badge = classBadgeProps('Z');
  assert.equal(badge.letter, '?');
  assert.match(badge.className, /class-unknown/);
});
