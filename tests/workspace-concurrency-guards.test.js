import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateConcurrencyGuards,
  assertConcurrencyGuardsForMutation,
  assessReferenceMutationReadiness,
  CACHE_BUDGET_SENTINEL,
} from '../src/workspace-concurrency-guards.js';

test('matching revision + fingerprint + single tab is clean', () => {
  const r = evaluateConcurrencyGuards({
    expectedRevision: 78,
    actualRevision: 78,
    expectedFingerprint: 'abc',
    actualFingerprint: 'abc',
    openTabCount: 1,
  });
  assert.equal(r.ok, true);
  assert.equal(r.clean_working_copy_proven, true);
});

test('null/undefined revisions are unavailable (Number(null) must not become 0)', () => {
  const bothNull = evaluateConcurrencyGuards({
    expectedRevision: null,
    actualRevision: null,
    openTabCount: 1,
  });
  assert.equal(bothNull.ok, false);
  assert.ok(bothNull.reasons.includes('revision_unavailable'));
  assert.equal(bothNull.clean_working_copy_proven, false);

  const missing = evaluateConcurrencyGuards({
    openTabCount: 1,
  });
  assert.equal(missing.ok, false);
  assert.ok(missing.reasons.includes('revision_unavailable'));
});

test('revision mismatch blocks', () => {
  const r = evaluateConcurrencyGuards({
    expectedRevision: 78,
    actualRevision: 79,
    openTabCount: 1,
  });
  assert.equal(r.ok, false);
  assert.ok(r.reasons.includes('revision_mismatch'));
});

test('concurrent tabs block unless allowed', () => {
  const blocked = evaluateConcurrencyGuards({
    expectedRevision: 78,
    actualRevision: 78,
    openTabCount: 2,
  });
  assert.equal(blocked.ok, false);
  assert.ok(blocked.reasons.includes('concurrent_tabs'));

  const allowed = evaluateConcurrencyGuards({
    expectedRevision: 78,
    actualRevision: 78,
    openTabCount: 2,
    allowMultiTab: true,
  });
  assert.equal(allowed.ok, true);
});

test('skipped_over_budget alone is not clean-working-copy proof', () => {
  const r = evaluateConcurrencyGuards({
    expectedRevision: 78,
    actualRevision: 78,
    openTabCount: 1,
    cacheBudgetStatus: CACHE_BUDGET_SENTINEL,
  });
  assert.equal(r.ok, false);
  assert.equal(r.clean_working_copy_proven, false);
  assert.ok(r.reasons.includes('cache_budget_sentinel_insufficient'));
  assert.match(r.notes[0], /not proof/);
});

test('assertConcurrencyGuardsForMutation throws on sentinel-only claim', () => {
  assert.throws(
    () => assertConcurrencyGuardsForMutation({
      expectedRevision: 78,
      actualRevision: 78,
      openTabCount: 1,
      cacheBudgetStatus: CACHE_BUDGET_SENTINEL,
    }),
    (err) => err.code === 'CONCURRENCY_GUARD_BLOCKED',
  );
});

test('dirty editGeneration blocks reference mutation without operator ack', () => {
  const blocked = assessReferenceMutationReadiness({
    expectedRevision: 78,
    actualRevision: 78,
    openTabCount: 1,
    editGeneration: 3,
    savedGen: 2,
  });
  assert.equal(blocked.ok, false);
  assert.ok(blocked.reasons.includes('dirty_session'));

  const acked = assessReferenceMutationReadiness({
    expectedRevision: 78,
    actualRevision: 78,
    openTabCount: 1,
    editGeneration: 3,
    savedGen: 2,
    operatorAckAllTabsClean: true,
  });
  assert.equal(acked.ok, true);
});
