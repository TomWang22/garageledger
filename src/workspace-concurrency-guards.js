/**
 * Concurrent-tab / revision guards for reference refresh and overlay apply.
 *
 * `skipped_over_budget` alone is NOT proof of a clean working copy —
 * that sentinel only means the cache-budget walk aborted early.
 */

export const CACHE_BUDGET_SENTINEL = 'skipped_over_budget';

/**
 * Parse a workspace revision. `Number(null) === 0` must not count as a real revision.
 * @param {unknown} value
 * @returns {number|null}
 */
export function parseWorkspaceRevision(value) {
  if (value == null || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * @param {{
 *   expectedRevision: number|null|undefined,
 *   actualRevision: number|null|undefined,
 *   expectedFingerprint?: string|null,
 *   actualFingerprint?: string|null,
 *   openTabCount?: number|null,
 *   cacheBudgetStatus?: string|null,
 *   allowMultiTab?: boolean,
 * }} input
 */
export function evaluateConcurrencyGuards(input = {}) {
  const reasons = [];
  const expectedRevision = parseWorkspaceRevision(input.expectedRevision);
  const actualRevision = parseWorkspaceRevision(input.actualRevision);

  if (expectedRevision == null || actualRevision == null) {
    reasons.push('revision_unavailable');
  } else if (expectedRevision !== actualRevision) {
    reasons.push('revision_mismatch');
  }

  const expectedFp = input.expectedFingerprint == null ? null : String(input.expectedFingerprint);
  const actualFp = input.actualFingerprint == null ? null : String(input.actualFingerprint);
  if (expectedFp && actualFp && expectedFp !== actualFp) {
    reasons.push('fingerprint_mismatch');
  }

  const tabs = Number(input.openTabCount);
  const allowMultiTab = input.allowMultiTab === true;
  if (Number.isFinite(tabs) && tabs > 1 && !allowMultiTab) {
    reasons.push('concurrent_tabs');
  }

  const budget = input.cacheBudgetStatus == null ? null : String(input.cacheBudgetStatus);
  const budgetOnlyCleanClaim = budget === CACHE_BUDGET_SENTINEL;
  if (budgetOnlyCleanClaim) {
    reasons.push('cache_budget_sentinel_insufficient');
  }

  const cleanWorkingCopyProof = !budgetOnlyCleanClaim
    && expectedRevision != null
    && actualRevision != null
    && expectedRevision === actualRevision
    && (!expectedFp || !actualFp || expectedFp === actualFp)
    && (!Number.isFinite(tabs) || tabs <= 1 || allowMultiTab);

  return {
    ok: reasons.length === 0,
    reasons,
    clean_working_copy_proven: cleanWorkingCopyProof,
    cache_budget_status: budget,
    notes: budgetOnlyCleanClaim
      ? ['skipped_over_budget is not proof of a clean working copy']
      : [],
  };
}

/**
 * Hard gate before any mutating refresh/apply path.
 * Preview callers may still run when ok=false; mutators must abort.
 */
export function assertConcurrencyGuardsForMutation(input = {}) {
  const result = evaluateConcurrencyGuards(input);
  if (!result.ok || !result.clean_working_copy_proven) {
    const err = new Error(`concurrency_guard_blocked:${result.reasons.join(',') || 'unproven_clean_copy'}`);
    err.code = 'CONCURRENCY_GUARD_BLOCKED';
    err.guard = result;
    throw err;
  }
  return result;
}

/**
 * Session-level readiness for reference mutation.
 * Combines revision/fingerprint/tab guards with editGeneration vs savedGen.
 * A browser-cache over-budget sentinel never counts as a clean working copy.
 *
 * @param {{
 *   expectedRevision: number|null|undefined,
 *   actualRevision: number|null|undefined,
 *   expectedFingerprint?: string|null,
 *   actualFingerprint?: string|null,
 *   openTabCount?: number|null,
 *   cacheBudgetStatus?: string|null,
 *   allowMultiTab?: boolean,
 *   editGeneration?: number|null,
 *   savedGen?: number|null,
 *   operatorAckAllTabsClean?: boolean,
 * }} input
 */
export function assessReferenceMutationReadiness(input = {}) {
  const base = evaluateConcurrencyGuards(input);
  const reasons = [...base.reasons];
  const editGeneration = Number(input.editGeneration);
  const savedGen = Number(input.savedGen);
  const dirty = Number.isFinite(editGeneration)
    && (!Number.isFinite(savedGen) || editGeneration !== savedGen);

  if (dirty && input.operatorAckAllTabsClean !== true) {
    reasons.push('dirty_session');
  }

  const clean = reasons.length === 0
    && (input.operatorAckAllTabsClean === true || !dirty);

  return {
    ok: reasons.length === 0,
    reasons,
    clean_working_copy_proven: clean && base.clean_working_copy_proven,
    cache_budget_status: base.cache_budget_status,
    dirty_session: dirty,
    notes: [
      ...base.notes,
      'editGeneration!==savedGen means this tab has unsaved in-memory edits',
      'skipped_over_budget / empty LS cache does not prove other tabs are clean',
    ],
  };
}
