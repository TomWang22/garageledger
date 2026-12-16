/**
 * Stage I1 (Option A): the durable workspace row may omit the legacy top-level
 * `catalog` when it is identical to `catalogViews.merged`. Compaction is a
 * server write concern behind GL_DROP_DURABLE_CATALOG_MIRROR (default off).
 * Expansion runs on every read regardless of the flag, so a row compacted while
 * the flag was on stays readable, exportable, and fingerprint-stable after the
 * flag is turned off (the next save re-materializes the mirror).
 */

export const DROP_DURABLE_CATALOG_MIRROR_ENV = 'GL_DROP_DURABLE_CATALOG_MIRROR';
export const CATALOG_MIRROR_KEY = 'catalogMirror';
export const CATALOG_MIRROR_MARKER = Object.freeze({
  omitted: 'catalog',
  source: 'catalogViews.merged',
  version: 1,
});

// Frozen personal account rows. The flag must never compact these.
const PROTECTED_OWNER_PATTERNS = Object.freeze([/fdd44f8b/i, /tw5126/i]);

/** @typedef {'disabled'|'omitted'|'already_omitted'|'no_catalog'|'no_merged_view'|'mirror_differs'} CatalogMirrorOutcome */

export class CatalogMirrorError extends Error {
  /**
   * @param {'UNKNOWN_CATALOG_MIRROR'|'CATALOG_MIRROR_UNRECOVERABLE'} code
   * @param {string} message
   */
  constructor(code, message) {
    super(message);
    this.name = 'CatalogMirrorError';
    this.code = code;
  }
}

/** Only the exact string "true" enables compaction. */
export function resolveDropDurableCatalogMirror(env = {}) {
  return env?.[DROP_DURABLE_CATALOG_MIRROR_ENV] === 'true';
}

export function isProtectedCatalogMirrorOwner(ownerKey) {
  return typeof ownerKey === 'string' && PROTECTED_OWNER_PATTERNS.some((pattern) => pattern.test(ownerKey));
}

/** @param {{enabled?: boolean, ownerKey?: string|null}} args */
export function catalogMirrorCompactionAllowed({enabled = false, ownerKey = null} = {}) {
  return enabled === true
    && typeof ownerKey === 'string'
    && ownerKey.length > 0
    && !isProtectedCatalogMirrorOwner(ownerKey);
}

function isPlainObject(value) {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

/** Structural JSON equality; key order is irrelevant (JSONB does not keep it). */
export function jsonEqual(a, b) {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!jsonEqual(a[i], b[i])) return false;
    return true;
  }
  if (Array.isArray(b)) return false;
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(b, key) || !jsonEqual(a[key], b[key])) return false;
  }
  return true;
}

export function isCatalogMirrorOmitted(state) {
  return isPlainObject(state) && Object.prototype.hasOwnProperty.call(state, CATALOG_MIRROR_KEY);
}

function assertKnownMarker(marker) {
  if (!isPlainObject(marker) || !jsonEqual(marker, CATALOG_MIRROR_MARKER)) {
    throw new CatalogMirrorError('UNKNOWN_CATALOG_MIRROR', 'Unsupported catalog mirror marker on workspace snapshot');
  }
}

/**
 * Drop `catalog` when it equals `catalogViews.merged`. Never mutates `state`.
 * A drifted mirror (e.g. a catalog-only reference merge) is kept as-is.
 * @param {object} state
 * @returns {{state: object, outcome: CatalogMirrorOutcome}}
 */
export function compactCatalogMirror(state) {
  if (isCatalogMirrorOmitted(state)) {
    assertKnownMarker(state[CATALOG_MIRROR_KEY]);
    if (!Object.prototype.hasOwnProperty.call(state, 'catalog')) return {state, outcome: 'already_omitted'};
  }
  if (!isPlainObject(state?.catalog)) return {state, outcome: 'no_catalog'};
  const merged = state.catalogViews?.merged;
  if (!isPlainObject(merged)) return {state, outcome: 'no_merged_view'};
  if (!jsonEqual(state.catalog, merged)) return {state, outcome: 'mirror_differs'};
  const {catalog: _catalog, ...rest} = state;
  return {state: {...rest, [CATALOG_MIRROR_KEY]: {...CATALOG_MIRROR_MARKER}}, outcome: 'omitted'};
}

/**
 * Rebuild the legacy shape. Snapshots without the marker are returned as the
 * same reference. The rebuilt `catalog` aliases `catalogViews.merged`; JSON
 * serialization (export, GET, Backup JSON) emits both copies.
 * @template T
 * @param {T} state
 * @returns {T}
 */
export function expandCatalogMirror(state) {
  if (!isCatalogMirrorOmitted(state)) return state;
  assertKnownMarker(state[CATALOG_MIRROR_KEY]);
  const {[CATALOG_MIRROR_KEY]: _marker, ...rest} = state;
  if (isPlainObject(rest.catalog)) return rest;
  const merged = rest.catalogViews?.merged;
  if (!isPlainObject(merged)) {
    throw new CatalogMirrorError(
      'CATALOG_MIRROR_UNRECOVERABLE',
      'Workspace omitted catalog but has no catalogViews.merged to rebuild it from',
    );
  }
  return {...rest, catalog: merged};
}
