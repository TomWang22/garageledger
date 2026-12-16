/**
 * Stage I3c — pins-v1 workspace reference hydration (dual-read).
 * Expands performance catalog pins into legacy catalog / catalogViews.
 * catalog_overlays are validated and applied during pins-v1 expand (I3d).
 * Unsupported / incompatible overlay configs fail closed (no silent drop).
 * Never consults evo_reference_pointers or runtime default pointers.
 */
import {
  applyCatalogOverlays,
  CatalogOverlayError,
  validateCatalogOverlays,
} from './catalog-overlays.js';
import {jsonEqual} from './catalog-mirror.js';
import {mergeReferences} from './catalog-merge.js';
import {CATALOG_POLICIES} from './catalog-policy.js';
import {PERFORMANCE_RELEASE_KIND} from './performance-catalog-constants.js';

export const WORKSPACE_STORAGE_PINS_V1 = 'pins-v1';
export const SUPPORTED_WORKSPACE_STORAGE = Object.freeze([WORKSPACE_STORAGE_PINS_V1]);

export class WorkspacePinsError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {number} [status]
   */
  constructor(code, message, status = 409) {
    super(message);
    this.name = 'WorkspacePinsError';
    this.code = code;
    this.status = status;
    /** @type {string|undefined} */
    this.reference_status = undefined;
  }
}

function isPlainObject(value) {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function pinError(code, message, referenceStatus = code, status = 409) {
  const err = new WorkspacePinsError(code, message, status);
  err.reference_status = referenceStatus;
  return err;
}

/** @param {object|null|undefined} state */
export function workspaceStorageFormat(state) {
  if (!isPlainObject(state)) return null;
  if (!Object.prototype.hasOwnProperty.call(state, 'workspace_storage')) return null;
  return state.workspace_storage;
}

/** @param {object|null|undefined} state */
export function isPinsV1(state) {
  return workspaceStorageFormat(state) === WORKSPACE_STORAGE_PINS_V1;
}

/** @param {object|null|undefined} state */
export function hasReferencePins(state) {
  return isPlainObject(state) && isPlainObject(state.reference_pins);
}

/**
 * Reject unknown workspace_storage values. Absent marker ⇒ legacy.
 * @param {object|null|undefined} state
 */
export function assertSupportedWorkspaceStorage(state) {
  const format = workspaceStorageFormat(state);
  if (format == null) return null;
  if (format !== WORKSPACE_STORAGE_PINS_V1) {
    throw pinError(
      'UNSUPPORTED_WORKSPACE_STORAGE',
      `Unsupported workspace_storage ${JSON.stringify(format)}; only pins-v1 is supported`,
      'incompatible_release',
      400,
    );
  }
  return WORKSPACE_STORAGE_PINS_V1;
}

/**
 * Validate catalog_overlays (I3d). Malformed configs fail closed.
 * @param {unknown} overlays
 */
export function assertCatalogOverlays(overlays) {
  try {
    return validateCatalogOverlays(overlays);
  } catch (error) {
    if (error instanceof CatalogOverlayError) {
      const err = pinError(error.code, error.message, 'incompatible_release', error.status || 400);
      throw err;
    }
    throw error;
  }
}

/** @deprecated Use assertCatalogOverlays — kept as alias for call sites. */
export const assertDeferredCatalogOverlays = assertCatalogOverlays;

/**
 * @param {unknown} pins
 * @returns {{asec: object, a9: object, merged_policy: {id: string, version: number|string}}}
 */
export function normalizeReferencePins(pins) {
  if (!isPlainObject(pins)) {
    throw pinError('REFERENCE_PIN_INCOMPLETE', 'reference_pins object required', 'missing_release', 400);
  }
  const asec = pins.asec;
  const a9 = pins.a9;
  if (!isPlainObject(asec) || !isPlainObject(a9)) {
    throw pinError(
      'REFERENCE_PIN_INCOMPLETE',
      'reference_pins requires asec and a9 pin objects',
      'missing_release',
      400,
    );
  }
  if (asec.release_id == null || a9.release_id == null) {
    throw pinError('REFERENCE_PIN_INCOMPLETE', 'each pin requires release_id', 'missing_release', 400);
  }
  if (typeof asec.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(asec.sha256)) {
    throw pinError('REFERENCE_PIN_INCOMPLETE', 'asec pin requires sha256 (64-hex)', 'missing_release', 400);
  }
  if (typeof a9.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(a9.sha256)) {
    throw pinError('REFERENCE_PIN_INCOMPLETE', 'a9 pin requires sha256 (64-hex)', 'missing_release', 400);
  }
  if (asec.provider !== 'asec') {
    throw pinError(
      'incompatible_release',
      `asec pin provider must be asec, got ${JSON.stringify(asec.provider)}`,
      'incompatible_release',
      409,
    );
  }
  if (a9.provider !== 'a9garage') {
    throw pinError(
      'incompatible_release',
      `a9 pin provider must be a9garage, got ${JSON.stringify(a9.provider)}`,
      'incompatible_release',
      409,
    );
  }
  const policy = pins.merged_policy;
  if (!isPlainObject(policy) || typeof policy.id !== 'string') {
    throw pinError(
      'REFERENCE_PIN_INCOMPLETE',
      'reference_pins.merged_policy.id required',
      'missing_release',
      400,
    );
  }
  if (!CATALOG_POLICIES.includes(policy.id)) {
    throw pinError(
      'incompatible_release',
      `unsupported merged_policy.id ${JSON.stringify(policy.id)}`,
      'incompatible_release',
      409,
    );
  }
  return {
    asec: {
      release_id: String(asec.release_id),
      sha256: asec.sha256,
      provider: 'asec',
      kind: PERFORMANCE_RELEASE_KIND,
    },
    a9: {
      release_id: String(a9.release_id),
      sha256: a9.sha256,
      provider: 'a9garage',
      kind: PERFORMANCE_RELEASE_KIND,
    },
    merged_policy: {
      id: policy.id,
      version: policy.version ?? 1,
    },
  };
}

/**
 * Convert a stored performance tree map into mergeReferences rows.
 * @param {object} body
 * @param {string} provider
 * @param {string} releaseId
 * @param {string|null} version
 */
export function performanceTreeToMergeRows(body, provider, releaseId, version = null) {
  if (!isPlainObject(body)) {
    throw pinError('corrupt_release', 'performance release body must be a tree map', 'corrupt_release');
  }
  return Object.values(body).map((row) => {
    if (!isPlainObject(row) || typeof row.car_id !== 'string' || !row.car_id) {
      throw pinError('corrupt_release', 'performance tree rows require car_id', 'corrupt_release');
    }
    return {
      ...row,
      car_id: row.car_id,
      provider,
      release_id: releaseId,
      version,
      raw: row.raw ?? row,
      source_url: row.source_url ?? null,
    };
  });
}

/**
 * Derive legacy catalogViews from verified asec/a9 bodies using the shared merge policy.
 * @param {object} asecBody
 * @param {object} a9Body
 * @param {{id: string, version?: number|string}} mergedPolicy
 * @param {{asecReleaseId: string, a9ReleaseId: string, asecVersion?: string|null, a9Version?: string|null}} ids
 */
export function deriveCatalogViewsFromPerformanceTrees(asecBody, a9Body, mergedPolicy, ids) {
  if (mergedPolicy.id !== 'merged_strict' && mergedPolicy.id !== 'asec_only' && mergedPolicy.id !== 'a9_only') {
    throw pinError(
      'incompatible_release',
      `unsupported merged_policy.id ${JSON.stringify(mergedPolicy.id)}`,
      'incompatible_release',
    );
  }
  const asecRows = performanceTreeToMergeRows(asecBody, 'asec', ids.asecReleaseId, ids.asecVersion ?? null);
  const a9Rows = performanceTreeToMergeRows(a9Body, 'a9garage', ids.a9ReleaseId, ids.a9Version ?? null);
  const toMap = (rows) => {
    try {
      return Object.fromEntries(mergeReferences(rows).map((r) => [r.car_id, r]));
    } catch (error) {
      throw pinError(
        'corrupt_release',
        `performance tree merge failed: ${error.message}`,
        'corrupt_release',
      );
    }
  };
  const asec = asecRows.length ? toMap(asecRows) : {};
  const a9 = a9Rows.length ? toMap(a9Rows) : {};
  const merged = toMap([...asecRows, ...a9Rows]);
  if (mergedPolicy.id === 'asec_only') {
    return {asec, a9, merged: {...asec}};
  }
  if (mergedPolicy.id === 'a9_only') {
    return {asec, a9, merged: {...a9}};
  }
  return {asec, a9, merged};
}

/**
 * @param {object} pin normalized pin
 * @param {object} release loadPerformanceCatalogRelease result (includes body)
 */
export function assertLoadedReleaseMatchesPin(pin, release) {
  if (!release || release.status === 'missing') {
    throw pinError('missing_release', `performance release ${pin.release_id} missing`, 'missing_release');
  }
  if (release.status === 'missing_payload') {
    throw pinError(
      'missing_release',
      `performance release ${pin.release_id} has no payload`,
      'missing_release',
    );
  }
  if (release.status === 'corrupt') {
    throw pinError(
      'corrupt_release',
      `performance release ${pin.release_id} failed content fingerprint verification`,
      'corrupt_release',
    );
  }
  if (release.status === 'incompatible' || release.kind !== PERFORMANCE_RELEASE_KIND) {
    throw pinError(
      'incompatible_release',
      `release ${pin.release_id} is not a performance catalog release`,
      'incompatible_release',
    );
  }
  if (release.provider !== pin.provider) {
    throw pinError(
      'incompatible_release',
      `release ${pin.release_id} provider ${release.provider} != pin provider ${pin.provider}`,
      'incompatible_release',
    );
  }
  if (release.sha256 !== pin.sha256) {
    throw pinError(
      'corrupt_release',
      `release ${pin.release_id} sha256 ${release.sha256} != pin sha256 ${pin.sha256}`,
      'corrupt_release',
    );
  }
  // Authorization compatibility: personal pin hydration does not require redistribution
  // clearance, but refuses releases that claim incompatible publication/attestation grants
  // without storage_registration_only semantics when provenance is present.
  const provenance = release.provenance;
  if (isPlainObject(provenance)) {
    if (provenance.kind != null && provenance.kind !== PERFORMANCE_RELEASE_KIND) {
      throw pinError(
        'incompatible_release',
        `release ${pin.release_id} provenance.kind incompatible`,
        'incompatible_release',
      );
    }
  }
  if (!isPlainObject(release.body)) {
    throw pinError('corrupt_release', `release ${pin.release_id} body missing`, 'corrupt_release');
  }
  return release;
}

/**
 * Pure expand: load+verify triad pins, derive views, apply catalog_overlays.
 * Stale overlays are withheld (entry kept); malformed overlays fail closed.
 * @param {object} state
 * @param {(pin: object) => Promise<object>} loadRelease
 */
export async function expandPinsV1(state, loadRelease) {
  if (typeof loadRelease !== 'function') {
    throw pinError('incompatible_release', 'expandPinsV1 requires loadRelease', 'incompatible_release', 500);
  }
  assertSupportedWorkspaceStorage(state);
  if (!isPinsV1(state) && !hasReferencePins(state)) {
    throw pinError(
      'REFERENCE_PIN_INCOMPLETE',
      'expandPinsV1 requires workspace_storage=pins-v1 or reference_pins',
      'missing_release',
      400,
    );
  }
  if (isPinsV1(state) && !hasReferencePins(state)) {
    throw pinError(
      'REFERENCE_PIN_INCOMPLETE',
      'pins-v1 workspace requires reference_pins',
      'missing_release',
      400,
    );
  }
  const overlays = assertCatalogOverlays(state.catalog_overlays);
  const pins = normalizeReferencePins(state.reference_pins);

  const asecLoaded = assertLoadedReleaseMatchesPin(pins.asec, await loadRelease(pins.asec));
  const a9Loaded = assertLoadedReleaseMatchesPin(pins.a9, await loadRelease(pins.a9));

  // Merged-reference lineage: when a stored merged release is not pinned, derivation
  // uses asec+a9 bodies + merged_policy only (shared mergeReferences resolver).
  let catalogViews = deriveCatalogViewsFromPerformanceTrees(
    asecLoaded.body,
    a9Loaded.body,
    pins.merged_policy,
    {
      asecReleaseId: asecLoaded.release_id ?? pins.asec.release_id,
      a9ReleaseId: a9Loaded.release_id ?? pins.a9.release_id,
      asecVersion: asecLoaded.version ?? null,
      a9Version: a9Loaded.version ?? null,
    },
  );

  // Immutable recovery trees (pre-overlay) for I4a portable register-or-pin.
  const performance_release_trees = {
    asec: structuredClone(asecLoaded.body),
    a9: structuredClone(a9Loaded.body),
  };

  let catalog = catalogViews.merged;
  let overlay_results = null;
  if (overlays != null) {
    try {
      const applied = await applyCatalogOverlays(catalogViews, overlays, catalog, pins.merged_policy);
      catalogViews = applied.catalogViews;
      catalog = applied.catalog;
      overlay_results = {
        applied: applied.applied,
        stale: applied.stale,
        already_incorporated: applied.already_incorporated,
      };
    } catch (error) {
      if (error instanceof CatalogOverlayError) {
        throw pinError(error.code, error.message, 'incompatible_release', error.status || 409);
      }
      throw error;
    }
  }

  const next = {
    ...state,
    catalogViews,
    catalog,
    performance_release_trees,
  };
  if (overlays != null) next.catalog_overlays = overlays;
  if (overlay_results) next.overlay_results = overlay_results;
  // Keep workspace_storage / reference_pins for dual-write and export portability.
  return next;
}

/**
 * Dual-read hydrate: legacy unchanged; pins expand fail-closed.
 * Never substitutes default pointers for missing pins.
 * @param {object|null} state already mirror-expanded
 * @param {(pin: object) => Promise<object>} [loadRelease]
 */
export async function hydrateWorkspaceReferences(state, loadRelease = null) {
  if (state == null) return state;
  assertSupportedWorkspaceStorage(state);
  if (!isPinsV1(state) && !hasReferencePins(state)) {
    // Legacy rows may carry overlays only after pins-v1; validate shape if present
    // but never apply without pin-backed trees.
    assertCatalogOverlays(state.catalog_overlays);
    return state;
  }
  if (typeof loadRelease !== 'function') {
    throw pinError(
      'missing_release',
      'reference pins present but no loadRelease provided; refusing fabricated trees',
      'missing_release',
    );
  }
  const expanded = await expandPinsV1(state, loadRelease);
  if (
    hasEmbeddedCatalogTrees(state)
    && !jsonEqual(
      {catalog: state.catalog, catalogViews: state.catalogViews},
      {catalog: expanded.catalog, catalogViews: expanded.catalogViews},
    )
  ) {
    throw pinError(
      'REFERENCE_PIN_DRIFT',
      'Expanded pins do not match embedded catalog trees',
      'corrupt_release',
    );
  }
  return expanded;
}

/** @param {object|null|undefined} state */
export function hasEmbeddedCatalogTrees(state) {
  const catalog = state?.catalog;
  const views = state?.catalogViews;
  const catalogHasCars = isPlainObject(catalog) && Object.keys(catalog).length > 0;
  const viewsHaveCars = isPlainObject(views) && (
    Object.keys(views.asec || {}).length > 0
    || Object.keys(views.a9 || {}).length > 0
    || Object.keys(views.a9garage || {}).length > 0
    || Object.keys(views.merged || {}).length > 0
  );
  return catalogHasCars || viewsHaveCars;
}

/**
 * Validate pins inside a save transaction (CAS companion).
 * @param {(pin: object) => Promise<object>} loadRelease
 * @param {object} state
 */
export async function validateReferencePinsForSave(state, loadRelease) {
  assertSupportedWorkspaceStorage(state);
  assertDeferredCatalogOverlays(state.catalog_overlays);
  if (!isPinsV1(state) && !hasReferencePins(state)) return null;
  const pins = normalizeReferencePins(state.reference_pins);
  assertLoadedReleaseMatchesPin(pins.asec, await loadRelease(pins.asec));
  assertLoadedReleaseMatchesPin(pins.a9, await loadRelease(pins.a9));
  // Dual-write: expand and compare when trees are present.
  if (hasEmbeddedCatalogTrees(state)) {
    await hydrateWorkspaceReferences(state, loadRelease);
  } else if (isPinsV1(state)) {
    // Pins-only: ensure expand succeeds (no fabricated fallback).
    await expandPinsV1(state, loadRelease);
  }
  return pins;
}
