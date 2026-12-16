/**
 * Stable identity for embedded catalog references on a garageledger-1 snapshot.
 * Ordinary saves may omit catalog and catalogViews when this fingerprint still
 * matches the last acknowledged server copy. Canonical JSON key order does not
 * matter; car, import, and meta edits do not change the fingerprint. A durable
 * row that omitted its catalog mirror hashes as its expanded legacy shape.
 *
 * Stage I3c: when reference_pins are present, the canonical fingerprint material
 * is {reference_pins, catalog_overlays}. Dual-read omit-save accepts either the
 * legacy tree fingerprint or the pins fingerprint when the client acknowledged
 * that form.
 */
import {CATALOG_MIRROR_KEY, CatalogMirrorError, expandCatalogMirror} from './catalog-mirror.js';
import {stableStringify} from './shell-chrome.js';
import {
  assertDeferredCatalogOverlays,
  assertSupportedWorkspaceStorage,
  hasReferencePins,
  isPinsV1,
} from './workspace-reference-pins.js';

export class WorkspaceReferenceError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {number} [status]
   */
  constructor(code, message, status = 409) {
    super(message);
    this.name = 'WorkspaceReferenceError';
    this.code = code;
    this.status = status;
  }
}

function isPlainObject(value) {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

/** @param {object|null|undefined} state */
export function pinsReferenceMaterial(state) {
  assertSupportedWorkspaceStorage(state);
  assertDeferredCatalogOverlays(state?.catalog_overlays);
  return {
    reference_pins: state?.reference_pins ?? null,
    catalog_overlays: state?.catalog_overlays ?? {},
  };
}

/** @param {object|null|undefined} state */
export function legacyReferenceMaterial(state) {
  const expanded = expandCatalogMirror(state);
  return {
    catalog: expanded?.catalog ?? null,
    catalogViews: expanded?.catalogViews ?? null,
  };
}

/**
 * Prefer pins material when pins are present; otherwise legacy trees.
 * @param {object|null|undefined} state
 */
export function referenceMaterial(state) {
  assertSupportedWorkspaceStorage(state);
  if (isPinsV1(state) || hasReferencePins(state)) {
    return pinsReferenceMaterial(state);
  }
  return legacyReferenceMaterial(state);
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  let hex = '';
  for (const byte of new Uint8Array(digest)) hex += byte.toString(16).padStart(2, '0');
  return hex;
}

/** @param {object|null|undefined} state */
export async function fingerprintWorkspaceReferences(state) {
  return sha256Hex(stableStringify(referenceMaterial(state)));
}

/** @param {object|null|undefined} state */
export async function fingerprintLegacyWorkspaceReferences(state) {
  return sha256Hex(stableStringify(legacyReferenceMaterial(state)));
}

/** @param {object|null|undefined} state */
export async function fingerprintPinsWorkspaceReferences(state) {
  return sha256Hex(stableStringify(pinsReferenceMaterial(state)));
}

/**
 * Dual-read: accept client-acked legacy tree fingerprint or pins fingerprint.
 * @param {object|null|undefined} stored
 * @param {string} referenceFingerprint
 */
export async function acknowledgedReferenceFingerprintMatches(stored, referenceFingerprint) {
  if (typeof referenceFingerprint !== 'string' || referenceFingerprint.length === 0) return false;
  const legacyFp = await fingerprintLegacyWorkspaceReferences(stored);
  if (legacyFp === referenceFingerprint) return true;
  if (isPinsV1(stored) || hasReferencePins(stored)) {
    const pinsFp = await fingerprintPinsWorkspaceReferences(stored);
    if (pinsFp === referenceFingerprint) return true;
  }
  // Dual-write stored rows: client may ack pins form even when trees remain.
  if (hasReferencePins(stored) || isPlainObject(stored?.catalog)) {
    try {
      const pinsFp = await fingerprintPinsWorkspaceReferences({
        ...stored,
        reference_pins: stored.reference_pins,
        catalog_overlays: stored.catalog_overlays ?? {},
      });
      if (hasReferencePins(stored) && pinsFp === referenceFingerprint) return true;
    } catch {
      /* pins material invalid — fall through */
    }
  }
  return false;
}

/**
 * Keep the locked snapshot's catalog and catalogViews (and pins/overlays).
 * Cars, imports, and other meta come from the incoming snapshot.
 * @param {object} incoming
 * @param {object|null|undefined} storedRow durable row; an omitted catalog mirror is rebuilt first
 * @param {string} referenceFingerprint
 */
export async function mergePreservedReferences(incoming, storedRow, referenceFingerprint) {
  if (typeof referenceFingerprint !== 'string' || referenceFingerprint.length === 0) {
    throw new WorkspaceReferenceError(
      'FULL_SAVE_REQUIRED',
      'Omitted catalog references require reference_fingerprint; send a full snapshot',
      400,
    );
  }
  let stored;
  try {
    assertSupportedWorkspaceStorage(storedRow);
    stored = expandCatalogMirror(storedRow);
  } catch (error) {
    if (!(error instanceof CatalogMirrorError)) throw error;
    throw new WorkspaceReferenceError(
      'FULL_SAVE_REQUIRED',
      'Server cannot rebuild its catalog mirror; send a full snapshot',
      409,
    );
  }
  const storedCatalog = stored?.catalog;
  if (storedCatalog == null || typeof storedCatalog !== 'object' || Array.isArray(storedCatalog)) {
    // Pins-only durable rows may omit trees until expand; omit-save still requires
    // an expandable reference surface (trees or verified pins).
    if (!(isPinsV1(stored) || hasReferencePins(stored))) {
      throw new WorkspaceReferenceError(
        'FULL_SAVE_REQUIRED',
        'Server cannot retain catalog references; send a full snapshot',
        409,
      );
    }
  }
  const matched = await acknowledgedReferenceFingerprintMatches(stored, referenceFingerprint);
  if (!matched) {
    throw new WorkspaceReferenceError(
      'REFERENCE_FINGERPRINT_MISMATCH',
      'Catalog reference fingerprint does not match the server copy; send a full snapshot',
      409,
    );
  }
  const merged = {...incoming};
  delete merged.catalog;
  delete merged.catalogViews;
  delete merged[CATALOG_MIRROR_KEY];
  delete merged.reference_pins;
  delete merged.catalog_overlays;
  delete merged.workspace_storage;
  delete merged.performance_release_trees;
  if (isPlainObject(storedCatalog)) merged.catalog = storedCatalog;
  if (Object.prototype.hasOwnProperty.call(stored, 'catalogViews')) {
    merged.catalogViews = stored.catalogViews;
  }
  if (Object.prototype.hasOwnProperty.call(stored, 'reference_pins')) {
    merged.reference_pins = stored.reference_pins;
  }
  if (Object.prototype.hasOwnProperty.call(stored, 'catalog_overlays')) {
    merged.catalog_overlays = stored.catalog_overlays;
  }
  if (Object.prototype.hasOwnProperty.call(stored, 'workspace_storage')) {
    merged.workspace_storage = stored.workspace_storage;
  }
  if (Object.prototype.hasOwnProperty.call(stored, 'performance_release_trees')) {
    merged.performance_release_trees = stored.performance_release_trees;
  }
  return merged;
}

/**
 * Full snapshots pass through. Omit requests must match the stored fingerprint.
 * @param {{incoming: object, stored?: object|null, omitUnchangedReferences?: boolean, referenceFingerprint?: string|null}} args
 */
export async function resolveWorkspaceSaveState({
  incoming,
  stored = null,
  omitUnchangedReferences = false,
  referenceFingerprint = null,
} = {}) {
  if (!omitUnchangedReferences) return incoming;
  return mergePreservedReferences(incoming, stored, referenceFingerprint);
}

/**
 * @param {{state: object, revision: number|string|null, acknowledgedReferenceFingerprint?: string|null, forceFullSave?: boolean}} args
 */
export async function buildWorkspacePutBody({
  state,
  revision,
  acknowledgedReferenceFingerprint = null,
  forceFullSave = false,
} = {}) {
  const reference_fingerprint = await fingerprintWorkspaceReferences(state);
  const omit = forceFullSave !== true
    && typeof acknowledgedReferenceFingerprint === 'string'
    && acknowledgedReferenceFingerprint.length > 0
    && acknowledgedReferenceFingerprint === reference_fingerprint;
  if (!omit) return {revision, state, reference_fingerprint};
  const slim = {...state};
  delete slim.catalog;
  delete slim.catalogViews;
  return {
    revision,
    state: slim,
    reference_fingerprint,
    omit_unchanged_references: true,
  };
}

/**
 * GET and export responses. State is copied through in its expanded legacy shape
 * (an omitted catalog mirror is rebuilt) so recovery data stays embedded.
 * Pin expansion is performed by readPersonalState before annotate when needed.
 * @param {{revision?: string|number|null, state?: object|null, store?: string|null}} record
 * @param {object} [extra]
 */
export async function annotateWorkspaceRead(record, extra = {}) {
  const state = expandCatalogMirror(record?.state ?? null);
  return {
    ...extra,
    revision: record?.revision,
    state,
    store: record?.store,
    reference_fingerprint: state ? await fingerprintWorkspaceReferences(state) : null,
  };
}
