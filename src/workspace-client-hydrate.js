/**
 * Client hydrate for pins-only GET /workspace.
 * The wire body stays the durable pins row. Catalog trees load from shared
 * performance releases and expand locally before ingest.
 */
import {stableStringify} from './shell-chrome.js';
import {durableCatalogMissing, projectPinsOnlyDurableState} from './workspace-pins-only.js';
import {
  hasReferencePins,
  hydrateWorkspaceReferences,
  isPinsV1,
} from './workspace-reference-pins.js';

export function workspaceNeedsReferenceExpand(state) {
  if (state == null || typeof state !== 'object' || Array.isArray(state)) return false;
  return (isPinsV1(state) || hasReferencePins(state)) && durableCatalogMissing(state);
}

export function performanceReleasePath(pin) {
  const provider = encodeURIComponent(String(pin?.provider || ''));
  const releaseId = encodeURIComponent(String(pin?.release_id ?? pin?.releaseId ?? ''));
  return `/catalog/performance-release/${provider}/${releaseId}`;
}

export function memoizePerformanceReleaseLoader(loadRelease) {
  const pending = new Map();
  return (pin) => {
    const key = `${pin?.provider ?? ''}:${pin?.release_id ?? pin?.releaseId ?? ''}:${pin?.sha256 ?? ''}`;
    if (!pending.has(key)) pending.set(key, Promise.resolve().then(() => loadRelease(pin)));
    return pending.get(key);
  };
}

export function createHttpPerformanceReleaseLoader({
  apiBase = '',
  fetchImpl = typeof fetch === 'function' ? fetch : null,
  requestInit = undefined,
} = {}) {
  return async (pin) => {
    if (!fetchImpl) {
      const err = new Error('Performance release loader requires fetch');
      err.code = 'missing_release';
      throw err;
    }
    const response = await fetchImpl(`${String(apiBase).replace(/\/$/, '')}${performanceReleasePath(pin)}`, requestInit);
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      const err = new Error(body?.error || `Performance release HTTP ${response.status}`);
      err.code = body?.code || 'missing_release';
      err.status = response.status;
      throw err;
    }
    return body;
  };
}

export async function hydrateWorkspaceForClient(state, loadRelease) {
  if (!workspaceNeedsReferenceExpand(state)) return state;
  return hydrateWorkspaceReferences(state, loadRelease);
}

/** Browser cache should keep the durable pins row, not the expanded catalog trees. */
export function browserCacheWorkspaceState(state) {
  if (state == null || typeof state !== 'object' || Array.isArray(state)) return state;
  if (!hasReferencePins(state)) return state;
  return projectPinsOnlyDurableState(state).state;
}

/**
 * A pins-only browser cache is an incomplete working copy. After it expands,
 * adopt PostgreSQL unless the user already edited or a complete local copy differs.
 */
export function shouldKeepLocalHydrateCopy({
  localSnapshot,
  comparableLocal = localSnapshot,
  validated,
  dirtyLocal = false,
  lsHit = false,
} = {}) {
  if (!(dirtyLocal || lsHit)) return false;
  if (!dirtyLocal && workspaceNeedsReferenceExpand(localSnapshot)) return false;
  if (comparableLocal == null || validated == null) return comparableLocal !== validated;
  return stableStringify(comparableLocal) !== stableStringify(validated);
}
