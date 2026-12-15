/**
 * Permission-gated Standard-extended document activation.
 *
 * Recovered private artifacts stay inactive until reuse_authorized AND
 * reuse_attested. Synthetic fixtures may be injected for CI via
 * {syntheticTestInject: true} without flipping those flags.
 *
 * Never serves private recovered paths through public/unauthenticated APIs.
 */

import {
  STANDARD_EXTENDED_SCHEMA,
  normalizeStandardExtendedDocument,
  validateStandardExtendedDocument,
} from './standard-extended-reference.js';

let activeDocument = null;
let activeNormalized = null;

/**
 * Disposable Playwright / browser fixtures may inject via
 * window.__GL_STANDARD_EXTENDED_DOCUMENT__ (synthetic only).
 */
function windowInjectedDocument() {
  if (typeof window === 'undefined') return null;
  const doc = window.__GL_STANDARD_EXTENDED_DOCUMENT__;
  return doc && typeof doc === 'object' ? doc : null;
}

function isCiSyntheticFixture(doc) {
  return doc?.kind === 'synthetic_fixture'
    && doc?.ci_synthetic_allow === true
    && doc?.reuse_authorized !== true
    && doc?.reuse_attested !== true
    && typeof doc?.release_id === 'string'
    && doc.release_id.startsWith('synthetic-');
}

function assertActivatable(doc, {syntheticTestInject = false} = {}) {
  const check = validateStandardExtendedDocument(doc);
  if (!check.ok) {
    throw new Error(`Standard-extended activation refused: ${check.errors.join('; ')}`);
  }
  if (doc.reuse_authorized === true && doc.reuse_attested === true) {
    return 'authorized';
  }
  if (syntheticTestInject === true && isCiSyntheticFixture(doc)) {
    return 'synthetic_test_inject';
  }
  throw new Error(
    'Standard-extended activation refused: reuse not authorized and attested '
    + '(synthetic fixtures require syntheticTestInject: true and ci_synthetic_allow)',
  );
}

/**
 * Activate a document globally for the process (tests / future authorized load).
 * Does not mutate the document's reuse flags.
 */
export function activateStandardExtendedDocument(doc, options = {}) {
  assertActivatable(doc, options);
  activeDocument = doc;
  activeNormalized = normalizeStandardExtendedDocument(doc);
  return activeNormalized;
}

export function clearStandardExtendedDocument() {
  activeDocument = null;
  activeNormalized = null;
}

export function getActiveStandardExtendedDocument() {
  return activeDocument;
}

export function getActiveStandardExtendedNormalized() {
  return activeNormalized;
}

/**
 * Resolve which document applies for a snapshot call.
 * Per-call `options.standardExtendedDocument` wins; else active document.
 */
function assertResolvableDocument(doc, {allowSynthetic = true} = {}) {
  const check = validateStandardExtendedDocument(doc);
  if (!check.ok) {
    throw new Error(`Invalid standard-extended document: ${check.errors.join('; ')}`);
  }
  if (doc.reuse_authorized === true && doc.reuse_attested === true) return doc;
  // kind alone is not enough — require explicit CI synthetic marker so a relabeled
  // recovered bake cannot spoof activation via window/options inject.
  if (allowSynthetic && isCiSyntheticFixture(doc)) return doc;
  throw new Error(
    'Standard-extended document refused: reuse not authorized and attested '
    + '(non-synthetic recovered documents cannot be injected without attestation)',
  );
}

export function resolveStandardExtendedDocument(options = {}) {
  if (options.standardExtendedDocument) {
    return assertResolvableDocument(options.standardExtendedDocument);
  }
  if (activeDocument) return activeDocument;
  const injected = windowInjectedDocument();
  if (injected) return assertResolvableDocument(injected);
  return null;
}

export function resolveStandardExtendedNormalized(options = {}) {
  if (options.standardExtendedDocument) {
    return normalizeStandardExtendedDocument(assertResolvableDocument(options.standardExtendedDocument));
  }
  if (options.standardExtendedNormalized) {
    // Normalized inject still requires the backing document to be synthetic or attested.
    const releaseKind = options.standardExtendedNormalized.kind;
    if (options.standardExtendedNormalized.reuse_authorized === true
      && options.standardExtendedNormalized.reuse_attested === true) {
      return options.standardExtendedNormalized;
    }
    if (releaseKind === 'synthetic_fixture'
      && options.standardExtendedNormalized.ci_synthetic_allow === true
      && String(options.standardExtendedNormalized.release_id || '').startsWith('synthetic-')) {
      return options.standardExtendedNormalized;
    }
    throw new Error('standardExtendedNormalized refused: not synthetic and not attested');
  }
  if (activeNormalized) return activeNormalized;
  const injected = windowInjectedDocument();
  if (injected) return normalizeStandardExtendedDocument(assertResolvableDocument(injected));
  return null;
}

/**
 * Local filesystem load is permission-gated. Default refuse — no silent
 * activation of private recovered bake paths.
 */
export function loadStandardExtendedFromLocalPath(_path, options = {}) {
  if (options.reuseAuthorizedAndAttested !== true) {
    throw new Error(
      'Standard-extended local path load refused: requires explicit '
      + 'reuseAuthorizedAndAttested: true after provider permission + attestation',
    );
  }
  throw new Error(
    'Standard-extended local path load not implemented in this build — '
    + 'use activateStandardExtendedDocument with an attested document',
  );
}

export function standardExtendedLoaderStatus() {
  return {
    schema: STANDARD_EXTENDED_SCHEMA,
    active: activeDocument != null,
    release_id: activeDocument?.release_id ?? null,
    kind: activeDocument?.kind ?? null,
    reuse_authorized: activeDocument?.reuse_authorized === true,
    reuse_attested: activeDocument?.reuse_attested === true,
    redistribution_authorized: activeDocument?.redistribution_authorized === true,
    authorized_active_coverage: activeDocument?.reuse_authorized === true
      && activeDocument?.reuse_attested === true
      ? (activeNormalized?.vehicles?.length ?? 0)
      : 0,
  };
}
