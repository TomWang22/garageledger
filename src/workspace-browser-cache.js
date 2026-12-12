/**
 * Optional browser cache for workspace state. PostgreSQL remains authoritative
 * for authenticated / named workspaces. Oversized payloads skip localStorage
 * writes rather than repeatedly hitting quota; existing keys are left alone.
 */

/** Conservative budget well under typical ~5 MiB localStorage quotas. */
export const WORKSPACE_BROWSER_CACHE_BUDGET_BYTES = 2 * 1024 * 1024;

/**
 * @param {string} storageKey
 * @param {unknown} state
 * @param {{budget?: number, storage?: Storage}} [options]
 * @returns {{
 *   ok: boolean,
 *   skipped: boolean,
 *   bytes: number,
 *   reason: 'cached'|'over_budget'|'quota'|'unavailable'|null,
 * }}
 */
export function cacheWorkspaceLocally(storageKey, state, {
  budget = WORKSPACE_BROWSER_CACHE_BUDGET_BYTES,
  storage = typeof localStorage === 'undefined' ? null : localStorage,
} = {}) {
  let raw;
  try {
    raw = JSON.stringify(state);
  } catch {
    return {ok: false, skipped: true, bytes: 0, reason: 'unavailable'};
  }
  const bytes = typeof Buffer !== 'undefined'
    ? Buffer.byteLength(raw)
    : new TextEncoder().encode(raw).length;

  if (bytes > budget) {
    // Do not store the oversized payload. Replace any prior under-budget copy for
    // this same key with a tiny sentinel so cold start does not paint stale
    // ownership tallies. Other localStorage keys are left untouched.
    if (storage && typeof storage.setItem === 'function') {
      try {
        storage.setItem(storageKey, JSON.stringify({
          __garageledger_browser_cache: 'skipped_over_budget',
          cars: [],
        }));
      } catch {
        /* leave prior key alone if even the sentinel cannot be written */
      }
    }
    return {ok: false, skipped: true, bytes, reason: 'over_budget'};
  }
  if (!storage || typeof storage.setItem !== 'function') {
    return {ok: false, skipped: true, bytes, reason: 'unavailable'};
  }
  try {
    storage.setItem(storageKey, raw);
    return {ok: true, skipped: false, bytes, reason: 'cached'};
  } catch {
    return {ok: false, skipped: false, bytes, reason: 'quota'};
  }
}
