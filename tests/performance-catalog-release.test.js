/**
 * Stage I3a — pure fingerprint / lineage helpers (no Postgres).
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PERFORMANCE_RELEASE_KIND,
  PERFORMANCE_RELEASE_PROVIDERS,
  isPerformanceReleaseProvider,
  mergedReferenceLineageProvenance,
  performanceCatalogContentSha256,
} from '../src/performance-catalog-release.js';

test('performance providers and kind constants', () => {
  assert.equal(PERFORMANCE_RELEASE_KIND, 'performance');
  assert.deepEqual([...PERFORMANCE_RELEASE_PROVIDERS], ['asec', 'a9garage', 'merged']);
  assert.equal(isPerformanceReleaseProvider('asec'), true);
  assert.equal(isPerformanceReleaseProvider('asec-evo'), false);
});

test('content fingerprint is order-independent and stable', () => {
  const a = performanceCatalogContentSha256({z: {rank: 1}, a: {rank: 2}});
  const b = performanceCatalogContentSha256({a: {rank: 2}, z: {rank: 1}});
  assert.equal(a, b);
  assert.match(a, /^[a-f0-9]{64}$/);
  assert.notEqual(a, performanceCatalogContentSha256({a: {rank: 3}, z: {rank: 1}}));
});

test('merged lineage provenance records both provider shas and policy', () => {
  const asec = performanceCatalogContentSha256({alpha: {rank: 1}});
  const a9 = performanceCatalogContentSha256({alpha: {rank: 2}});
  const prov = mergedReferenceLineageProvenance({
    asecSha256: asec,
    a9Sha256: a9,
    policyId: 'merged_strict',
    policyVersion: 1,
  });
  assert.deepEqual(prov.merged_lineage, {
    asec_sha256: asec,
    a9_sha256: a9,
    policy_id: 'merged_strict',
    policy_version: 1,
  });
  assert.throws(() => mergedReferenceLineageProvenance({
    asecSha256: 'nope', a9Sha256: a9, policyId: 'merged_strict', policyVersion: 1,
  }));
});
