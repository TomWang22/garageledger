import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateConcurrencyGuards,
  assertConcurrencyGuardsForMutation,
  assessReferenceMutationReadiness,
  parseWorkspaceRevision,
  parseOpenTabCount,
  parseEditGeneration,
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

test('both fingerprints missing is fingerprint_unavailable (not ok)', () => {
  const r = evaluateConcurrencyGuards({
    expectedRevision: 78,
    actualRevision: 78,
    openTabCount: 1,
  });
  assert.equal(r.ok, false);
  assert.ok(r.reasons.includes('fingerprint_unavailable'));
  assert.equal(r.clean_working_copy_proven, false);
});

test('fingerprint must be a non-blank string', () => {
  const blank = evaluateConcurrencyGuards({
    expectedRevision: 78,
    actualRevision: 78,
    expectedFingerprint: '   ',
    actualFingerprint: '   ',
    openTabCount: 1,
  });
  assert.ok(blank.reasons.includes('fingerprint_unavailable'));

  const objects = evaluateConcurrencyGuards({
    expectedRevision: 78,
    actualRevision: 78,
    expectedFingerprint: {a: 1},
    actualFingerprint: {a: 1},
    openTabCount: 1,
  });
  assert.ok(objects.reasons.includes('fingerprint_unavailable'));
});

test('null/undefined revisions are unavailable (Number(null) must not become 0)', () => {
  const bothNull = evaluateConcurrencyGuards({
    expectedRevision: null,
    actualRevision: null,
    expectedFingerprint: 'abc',
    actualFingerprint: 'abc',
    openTabCount: 1,
  });
  assert.equal(bothNull.ok, false);
  assert.ok(bothNull.reasons.includes('revision_unavailable'));
  assert.equal(bothNull.clean_working_copy_proven, false);

  const missing = evaluateConcurrencyGuards({
    expectedFingerprint: 'abc',
    actualFingerprint: 'abc',
    openTabCount: 1,
  });
  assert.equal(missing.ok, false);
  assert.ok(missing.reasons.includes('revision_unavailable'));
});

test('revision mismatch blocks', () => {
  const r = evaluateConcurrencyGuards({
    expectedRevision: 78,
    actualRevision: 79,
    expectedFingerprint: 'abc',
    actualFingerprint: 'abc',
    openTabCount: 1,
  });
  assert.equal(r.ok, false);
  assert.ok(r.reasons.includes('revision_mismatch'));
});

test('concurrent tabs block unless allowed', () => {
  const blocked = evaluateConcurrencyGuards({
    expectedRevision: 78,
    actualRevision: 78,
    expectedFingerprint: 'abc',
    actualFingerprint: 'abc',
    openTabCount: 2,
  });
  assert.equal(blocked.ok, false);
  assert.ok(blocked.reasons.includes('concurrent_tabs'));

  const allowed = evaluateConcurrencyGuards({
    expectedRevision: 78,
    actualRevision: 78,
    expectedFingerprint: 'abc',
    actualFingerprint: 'abc',
    openTabCount: 2,
    allowMultiTab: true,
  });
  // allowMultiTab clears the hard concurrent_tabs error but never proves clean.
  assert.equal(allowed.ok, true);
  assert.equal(allowed.clean_working_copy_proven, false);

  assert.throws(
    () => assertConcurrencyGuardsForMutation({
      expectedRevision: 78,
      actualRevision: 78,
      expectedFingerprint: 'abc',
      actualFingerprint: 'abc',
      openTabCount: 3,
      allowMultiTab: true,
    }),
    (err) => err.code === 'CONCURRENCY_GUARD_BLOCKED',
  );
});

test('unknown tab count and one-sided fingerprint are not clean proof', () => {
  const noTabs = evaluateConcurrencyGuards({
    expectedRevision: 78,
    actualRevision: 78,
    expectedFingerprint: 'abc',
    actualFingerprint: 'abc',
  });
  assert.equal(noTabs.ok, false);
  assert.ok(noTabs.reasons.includes('tab_count_unavailable'));
  assert.equal(noTabs.clean_working_copy_proven, false);

  const oneFp = evaluateConcurrencyGuards({
    expectedRevision: 78,
    actualRevision: 78,
    expectedFingerprint: 'abc',
    openTabCount: 1,
  });
  assert.equal(oneFp.ok, false);
  assert.ok(oneFp.reasons.includes('fingerprint_incomplete'));
  assert.equal(oneFp.clean_working_copy_proven, false);

  const revOnly = evaluateConcurrencyGuards({
    expectedRevision: 78,
    actualRevision: 78,
    openTabCount: 1,
  });
  assert.equal(revOnly.ok, false);
  assert.ok(revOnly.reasons.includes('fingerprint_unavailable'));
  assert.equal(revOnly.clean_working_copy_proven, false);
});

test('skipped_over_budget alone is not clean-working-copy proof', () => {
  const r = evaluateConcurrencyGuards({
    expectedRevision: 78,
    actualRevision: 78,
    expectedFingerprint: 'abc',
    actualFingerprint: 'abc',
    openTabCount: 1,
    cacheBudgetStatus: CACHE_BUDGET_SENTINEL,
  });
  assert.equal(r.ok, false);
  assert.equal(r.clean_working_copy_proven, false);
  assert.ok(r.reasons.includes('cache_budget_sentinel_insufficient'));
  assert.match(r.notes.join(' '), /not proof/);
});

test('assertConcurrencyGuardsForMutation throws on sentinel-only claim', () => {
  assert.throws(
    () => assertConcurrencyGuardsForMutation({
      expectedRevision: 78,
      actualRevision: 78,
      expectedFingerprint: 'abc',
      actualFingerprint: 'abc',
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
    expectedFingerprint: 'abc',
    actualFingerprint: 'abc',
    openTabCount: 1,
    editGeneration: 3,
    savedGen: 2,
  });
  assert.equal(blocked.ok, false);
  assert.ok(blocked.reasons.includes('dirty_session'));
  assert.equal(blocked.clean_working_copy_proven, false);

  const acked = assessReferenceMutationReadiness({
    expectedRevision: 78,
    actualRevision: 78,
    expectedFingerprint: 'abc',
    actualFingerprint: 'abc',
    openTabCount: 1,
    editGeneration: 3,
    savedGen: 2,
    operatorAckAllTabsClean: true,
  });
  assert.equal(acked.ok, true);
  assert.equal(acked.clean_working_copy_proven, false);
});

test('parseWorkspaceRevision rejects blank, bool, float, negative, and non-integers', () => {
  assert.equal(parseWorkspaceRevision(78), 78);
  assert.equal(parseWorkspaceRevision('78'), 78);
  assert.equal(parseWorkspaceRevision(null), null);
  assert.equal(parseWorkspaceRevision(''), null);
  assert.equal(parseWorkspaceRevision('   '), null);
  assert.equal(parseWorkspaceRevision(true), null);
  assert.equal(parseWorkspaceRevision([]), null);
  assert.equal(parseWorkspaceRevision(78.5), null);
  assert.equal(parseWorkspaceRevision('78.5'), null);
  assert.equal(parseWorkspaceRevision(-1), null);
  assert.equal(parseWorkspaceRevision('-1'), null);
});

test('parseOpenTabCount rejects 0 and non-positive values', () => {
  assert.equal(parseOpenTabCount(1), 1);
  assert.equal(parseOpenTabCount(0), null);
  assert.equal(parseOpenTabCount('0'), null);
  assert.equal(parseOpenTabCount(''), null);
  assert.equal(parseOpenTabCount(true), null);
});

test('tab count 0 is unavailable, not clean', () => {
  const r = evaluateConcurrencyGuards({
    expectedRevision: 78,
    actualRevision: 78,
    expectedFingerprint: 'abc',
    actualFingerprint: 'abc',
    openTabCount: 0,
  });
  assert.equal(r.ok, false);
  assert.ok(r.reasons.includes('tab_count_unavailable'));
  assert.equal(r.clean_working_copy_proven, false);
});

test('missing editGeneration is unavailable, not clean', () => {
  assert.equal(parseEditGeneration(undefined), null);
  assert.equal(parseEditGeneration(null), null);

  const missing = assessReferenceMutationReadiness({
    expectedRevision: 78,
    actualRevision: 78,
    expectedFingerprint: 'abc',
    actualFingerprint: 'abc',
    openTabCount: 1,
  });
  assert.equal(missing.ok, false);
  assert.ok(missing.reasons.includes('edit_state_unavailable'));
  assert.equal(missing.clean_working_copy_proven, false);

  const bothNull = assessReferenceMutationReadiness({
    expectedRevision: 78,
    actualRevision: 78,
    expectedFingerprint: 'abc',
    actualFingerprint: 'abc',
    openTabCount: 1,
    editGeneration: null,
    savedGen: null,
  });
  assert.equal(bothNull.ok, false);
  assert.ok(bothNull.reasons.includes('edit_state_unavailable'));
  assert.equal(bothNull.clean_working_copy_proven, false);

  const clean = assessReferenceMutationReadiness({
    expectedRevision: 78,
    actualRevision: 78,
    expectedFingerprint: 'abc',
    actualFingerprint: 'abc',
    openTabCount: 1,
    editGeneration: 0,
    savedGen: 0,
  });
  assert.equal(clean.ok, true);
  assert.equal(clean.clean_working_copy_proven, true);
});

test('actual revision must be independent — missing actual fails closed', () => {
  const r = assessReferenceMutationReadiness({
    expectedRevision: 78,
    // actualRevision intentionally omitted (hook must not fill from expected)
    expectedFingerprint: 'abc',
    openTabCount: 1,
    editGeneration: 0,
    savedGen: 0,
  });
  assert.equal(r.ok, false);
  assert.ok(r.reasons.includes('revision_unavailable'));
  assert.ok(r.reasons.includes('fingerprint_incomplete'));
  assert.equal(r.clean_working_copy_proven, false);
});
