/**
 * Concurrent-tab / revision guards for reference refresh and overlay apply.
 *
 * `skipped_over_budget` alone is NOT proof of a clean working copy —
 * that sentinel only means the cache-budget walk aborted early.
 *
 * Mutators must require `clean_working_copy_proven === true` (or call
 * `assertConcurrencyGuardsForMutation`). A bare `ok: true` is not enough:
 * multi-tab allow / operator ack can clear hard errors without proving a
 * clean working copy.
 */

export const CACHE_BUDGET_SENTINEL = 'skipped_over_budget';

/**
 * Parse a workspace revision. Rejects null, blank, booleans, arrays, floats,
 * and negatives. `Number(null) === 0` / `Number('') === 0` must not count.
 * @param {unknown} value
 * @returns {number|null}
 */
export function parseWorkspaceRevision(value) {
  if (value == null) return null;
  if (typeof value === 'boolean') return null;
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value < 0) return null;
    return value;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '' || !/^\d+$/.test(trimmed)) return null;
    const n = Number(trimmed);
    if (!Number.isSafeInteger(n) || n < 0) return null;
    return n;
  }
  return null;
}

/**
 * Parse an open-tab count. Requires a positive integer (>= 1).
 * @param {unknown} value
 * @returns {number|null}
 */
export function parseOpenTabCount(value) {
  if (value == null || value === '') return null;
  if (typeof value === 'boolean') return null;
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value < 1) return null;
    return value;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '' || !/^\d+$/.test(trimmed)) return null;
    const n = Number(trimmed);
    if (!Number.isSafeInteger(n) || n < 1) return null;
    return n;
  }
  return null;
}

/**
 * Parse editGeneration / savedGen counters.
 * @param {unknown} value
 * @returns {number|null}
 */
export function parseEditGeneration(value) {
  if (value == null || value === '') return null;
  if (typeof value === 'boolean') return null;
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value < 0) return null;
    return value;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '' || !/^\d+$/.test(trimmed)) return null;
    const n = Number(trimmed);
    if (!Number.isSafeInteger(n) || n < 0) return null;
    return n;
  }
  return null;
}

/**
 * Fingerprints must be non-blank strings. Objects / bools / whitespace fail closed.
 * @param {unknown} value
 * @returns {string|null}
 */
export function parseFingerprint(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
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

  const expectedFp = parseFingerprint(input.expectedFingerprint);
  const actualFp = parseFingerprint(input.actualFingerprint);
  if (expectedFp == null && actualFp == null) {
    reasons.push('fingerprint_unavailable');
  } else if (expectedFp == null || actualFp == null) {
    reasons.push('fingerprint_incomplete');
  } else if (expectedFp !== actualFp) {
    reasons.push('fingerprint_mismatch');
  }

  const tabsProvided = Object.prototype.hasOwnProperty.call(input, 'openTabCount');
  const tabs = tabsProvided ? parseOpenTabCount(input.openTabCount) : null;
  const allowMultiTab = input.allowMultiTab === true;
  if (!tabsProvided || tabs == null) {
    reasons.push('tab_count_unavailable');
  } else if (tabs > 1 && !allowMultiTab) {
    reasons.push('concurrent_tabs');
  }

  const budget = input.cacheBudgetStatus == null ? null : String(input.cacheBudgetStatus);
  const budgetOnlyCleanClaim = budget === CACHE_BUDGET_SENTINEL;
  if (budgetOnlyCleanClaim) {
    reasons.push('cache_budget_sentinel_insufficient');
  }

  // allowMultiTab may clear the concurrent_tabs hard error (ok can be true) but
  // never counts as clean-copy proof — only a single known tab does.
  const cleanWorkingCopyProof = reasons.length === 0
    && !budgetOnlyCleanClaim
    && expectedRevision != null
    && actualRevision != null
    && expectedRevision === actualRevision
    && expectedFp != null
    && actualFp != null
    && expectedFp === actualFp
    && tabs === 1;

  return {
    ok: reasons.length === 0,
    reasons,
    clean_working_copy_proven: cleanWorkingCopyProof,
    cache_budget_status: budget,
    notes: [
      ...(budgetOnlyCleanClaim
        ? ['skipped_over_budget is not proof of a clean working copy']
        : []),
      'clean_working_copy_proven requires independent revision + fingerprint + single known tab',
      'allowMultiTab / operator ack may clear hard errors without proving a clean working copy',
      'mutators must require clean_working_copy_proven (or assertConcurrencyGuardsForMutation)',
    ],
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
  const editGeneration = parseEditGeneration(input.editGeneration);
  const savedGen = parseEditGeneration(input.savedGen);
  const editStateKnown = editGeneration != null;

  if (!editStateKnown) {
    reasons.push('edit_state_unavailable');
  }

  const dirty = editStateKnown
    && (savedGen == null || editGeneration !== savedGen);

  if (dirty && input.operatorAckAllTabsClean !== true) {
    reasons.push('dirty_session');
  }

  // Operator ack may clear dirty_session (ok can be true) but never proves a
  // clean working copy. Mutators must require clean_working_copy_proven.
  return {
    ok: reasons.length === 0,
    reasons,
    clean_working_copy_proven: editStateKnown && !dirty && base.clean_working_copy_proven,
    cache_budget_status: base.cache_budget_status,
    dirty_session: dirty,
    operator_ack_all_tabs_clean: input.operatorAckAllTabsClean === true,
    notes: [
      ...base.notes,
      'editGeneration!==savedGen means this tab has unsaved in-memory edits',
      'skipped_over_budget / empty LS cache does not prove other tabs are clean',
      'operatorAckAllTabsClean does not set clean_working_copy_proven',
      'missing editGeneration is edit_state_unavailable, not clean',
    ],
  };
}
