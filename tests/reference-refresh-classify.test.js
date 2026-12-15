import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyReferenceMetricDelta,
  summarizeImpactClasses,
} from '../src/reference-refresh-classify.js';
import {
  previewReferenceMetricChange,
  buildRefreshPreviewDocument,
  fingerprintReferenceSlice,
} from '../src/reference-refresh-preview.js';

test('classify: newly resolved field', () => {
  assert.equal(classifyReferenceMetricDelta({before: null, after: 41.09}), 'newly_resolved_field');
});

test('classify: noise rounding at or under one hundredth', () => {
  assert.equal(classifyReferenceMetricDelta({before: 41.09, after: 41.091}), 'noise_rounding');
  assert.equal(classifyReferenceMetricDelta({before: 39.8, after: 39.79}), 'noise_rounding');
  assert.equal(classifyReferenceMetricDelta({before: 43.87, after: 43.88}), 'noise_rounding');
});

test('classify: configured performance change', () => {
  assert.equal(classifyReferenceMetricDelta({
    before: 41.77,
    after: 41.09,
    configuredBefore: 41.77,
    configuredAfter: 41.09,
  }), 'configured_performance_change');
});

test('classify: target-only when configured unchanged', () => {
  assert.equal(classifyReferenceMetricDelta({
    before: 4889,
    after: 4900,
    configuredBefore: 4787,
    configuredAfter: 4787,
  }), 'target_only_change');
});

test('preview emits rollback stub without write flag', () => {
  const row = previewReferenceMetricChange({
    carId: '301',
    stars: 5,
    metric: 'nitro',
    beforeValue: 41.77,
    afterValue: 41.09,
    configuredBefore: 41.77,
    configuredAfter: 41.09,
  });
  assert.equal(row.mode, 'preview');
  assert.equal(row.wrote_workspace, false);
  assert.equal(row.class, 'configured_performance_change');
  assert.equal(row.rollback.restoreValue, 41.77);
  assert.equal(row.before_fingerprint.length, 16);
  assert.equal(fingerprintReferenceSlice({a: 1, b: 2}), fingerprintReferenceSlice({b: 2, a: 1}));
});

test('buildRefreshPreviewDocument summarizes classes', () => {
  const doc = buildRefreshPreviewDocument([
    previewReferenceMetricChange({
      carId: '301', stars: 5, metric: 'nitro',
      beforeValue: 41.77, afterValue: 41.09,
      configuredBefore: 41.77, configuredAfter: 41.09,
    }),
    previewReferenceMetricChange({
      carId: '302', stars: 5, metric: 'rank',
      beforeValue: null, afterValue: 1000,
    }),
  ], {denominators: {unlocked_configs: 276}});
  assert.equal(doc.wrote_workspace, false);
  assert.equal(doc.summary.counts.configured_performance_change, 1);
  assert.equal(doc.summary.counts.newly_resolved_field, 1);
  assert.equal(doc.denominators.unlocked_configs, 276);
});

test('summarizeImpactClasses zero-fills known classes', () => {
  const s = summarizeImpactClasses([]);
  assert.equal(s.row_count, 0);
  assert.equal(s.counts.genuine_conflict, 0);
});
