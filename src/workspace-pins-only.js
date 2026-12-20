/**
 * Stage I5: disposable pins-only workspace persistence.
 *
 * GL_WORKSPACE_PINS_ONLY (default false) stores reference_pins + catalog_overlays
 * without embedded catalog, catalogViews, or performance_release_trees.
 * It is a separate switch from GL_DROP_DURABLE_CATALOG_MIRROR. Turning the I1
 * flag on does not enable this path, and setting both true is refused.
 * GET /workspace returns the durable pins row. Export still expands. A later
 * save that omits pins re-embeds trees (rollback).
 *
 * Protected personal owners (tw5126 / fdd44f8b substring match) stay hard-blocked
 * unless GL_WORKSPACE_PINS_ONLY_ALLOW_OWNER names one exact full ownerKey
 * (no wildcards, no substring allow). Default / empty / missing → no exemption.
 */
import {CATALOG_MIRROR_KEY, isProtectedCatalogMirrorOwner} from './catalog-mirror.js';
import {
  hasReferencePins,
  isPinsV1,
  WORKSPACE_STORAGE_PINS_V1,
} from './workspace-reference-pins.js';

export const WORKSPACE_PINS_ONLY_ENV = 'GL_WORKSPACE_PINS_ONLY';
export const WORKSPACE_PINS_ONLY_ALLOW_OWNER_ENV = 'GL_WORKSPACE_PINS_ONLY_ALLOW_OWNER';

const DURABLE_OMIT_KEYS = Object.freeze([
  'catalog',
  'catalogViews',
  'performance_release_trees',
  'overlay_results',
  CATALOG_MIRROR_KEY,
]);

export class WorkspacePinsOnlyError extends Error {
  /**
   * @param {'PINS_ONLY_STACKED_WITH_CATALOG_MIRROR'} code
   * @param {string} message
   * @param {number} [status]
   */
  constructor(code, message, status = 409) {
    super(message);
    this.name = 'WorkspacePinsOnlyError';
    this.code = code;
    this.status = status;
  }
}

/** Only the exact string "true" enables pins-only persistence. Does not read the I1 flag. */
export function resolveWorkspacePinsOnly(env = {}) {
  return env?.[WORKSPACE_PINS_ONLY_ENV] === 'true';
}

/**
 * Exact-owner allowlist for pins-only of a single protected owner.
 * Returns null when unset/empty/invalid (wildcards, commas, whitespace-only).
 * Comparison is full-string equality on ownerKey — never a substring / regex.
 * @param {NodeJS.ProcessEnv|Record<string, string|undefined>|null|undefined} env
 * @returns {string|null}
 */
export function resolveWorkspacePinsOnlyAllowOwner(env = {}) {
  const raw = env?.[WORKSPACE_PINS_ONLY_ALLOW_OWNER_ENV];
  if (typeof raw !== 'string') return null;
  if (raw.length === 0) return null;
  // Refuse patterns that could widen beyond one exact owner id.
  if (/[*?%,\s]/.test(raw)) return null;
  return raw;
}

export function isProtectedPinsOnlyOwner(ownerKey) {
  return isProtectedCatalogMirrorOwner(ownerKey);
}

/**
 * Pins-only writes are allowed for a non-empty owner when the flag is on and
 * either the owner is not protected, or ownerKey equals allowOwnerExact.
 * Unrelated protected owners stay refused. Empty/missing allowlist preserves
 * today's hard-block for every protected owner.
 * @param {{enabled?: boolean, ownerKey?: string|null, allowOwnerExact?: string|null}} args
 */
export function workspacePinsOnlyPersistenceAllowed({
  enabled = false,
  ownerKey = null,
  allowOwnerExact = null,
} = {}) {
  if (enabled !== true) return false;
  if (typeof ownerKey !== 'string' || ownerKey.length === 0) return false;
  if (!isProtectedPinsOnlyOwner(ownerKey)) return true;
  return typeof allowOwnerExact === 'string'
    && allowOwnerExact.length > 0
    && ownerKey === allowOwnerExact;
}

/** Stacking Option A with pins-only is forbidden. Call before opening a save transaction. */
export function assertWorkspacePinsOnlyNotStacked({pinsOnly = false, dropDurableCatalogMirror = false} = {}) {
  if (pinsOnly === true && dropDurableCatalogMirror === true) {
    throw new WorkspacePinsOnlyError(
      'PINS_ONLY_STACKED_WITH_CATALOG_MIRROR',
      'GL_WORKSPACE_PINS_ONLY cannot be combined with GL_DROP_DURABLE_CATALOG_MIRROR',
    );
  }
}

function isPlainObject(value) {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

/** True when the snapshot has no embedded catalog object (missing, null, or array). */
export function durableCatalogMissing(state) {
  return state?.catalog == null || typeof state.catalog !== 'object' || Array.isArray(state.catalog);
}

/**
 * Flag-on disposable saves may omit the embedded catalog when pins-v1 is present.
 * @param {object|null|undefined} state
 * @param {boolean} persistenceAllowed
 */
export function pinsOnlySnapshotAllowed(state, persistenceAllowed) {
  return persistenceAllowed === true && isPinsV1(state) && hasReferencePins(state);
}

/**
 * Drop embedded trees from a pin-bearing snapshot. Legacy rows (no pins) are
 * returned unchanged so an explicit expanded save can re-embed trees.
 * Does not mutate `state`.
 * @param {object|null|undefined} state
 * @returns {{state: object|null|undefined, outcome: 'pins_only'|'not_pins'}}
 */
export function projectPinsOnlyDurableState(state) {
  if (!isPlainObject(state) || !hasReferencePins(state)) {
    return {state, outcome: 'not_pins'};
  }
  const next = {...state};
  for (const key of DURABLE_OMIT_KEYS) delete next[key];
  if (next.workspace_storage == null) next.workspace_storage = WORKSPACE_STORAGE_PINS_V1;
  return {state: next, outcome: 'pins_only'};
}
