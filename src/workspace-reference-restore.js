/**
 * Stage I4a — pure helpers for portable pins-v1 backup restore.
 * Recovery format remains garageledger-1 (expanded trees + pins + overlays).
 * Analysis exports (garageledger-export-1) are not a restore path.
 */
import {performanceCatalogContentSha256} from './performance-catalog-release.js';
import {
  hasEmbeddedCatalogTrees,
  hasReferencePins,
  isPinsV1,
  normalizeReferencePins,
  WorkspacePinsError,
} from './workspace-reference-pins.js';

export class WorkspaceRestoreError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {number} [status]
   */
  constructor(code, message, status = 409) {
    super(message);
    this.name = 'WorkspaceRestoreError';
    this.code = code;
    this.status = status;
  }
}

function isPlainObject(value) {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

/** Convert a catalogViews provider map into a registerable performance tree body. */
export function catalogViewToPerformanceTree(viewMap) {
  if (!isPlainObject(viewMap)) {
    throw new WorkspaceRestoreError(
      'UNRECOVERABLE_REFERENCE',
      'catalogViews provider map required to rebuild a performance tree',
      409,
    );
  }
  // Deep clone so registration does not mutate workspace state.
  return structuredClone(viewMap);
}

export function treeContentSha256(tree) {
  return performanceCatalogContentSha256(tree);
}

/**
 * Decide restore strategy from snapshot shape (no DB).
 * @returns {'passthrough'|'remap_or_register'|'unrecoverable'}
 */
export function classifyWorkspaceRestore(state) {
  if (state == null) return 'passthrough';
  const pins = isPinsV1(state) || hasReferencePins(state);
  const trees = hasEmbeddedCatalogTrees(state);
  if (!pins) return 'passthrough';
  if (pins || trees) return 'remap_or_register';
  return 'unrecoverable';
}

/**
 * Build remapped reference_pins from verified local release hits.
 * @param {object} pins normalized pins
 * @param {{asec: {release_id: string, sha256: string, provider: string}, a9: {release_id: string, sha256: string, provider: string}}} local
 */
export function remapReferencePins(pins, local) {
  const normalized = normalizeReferencePins(pins);
  if (local.asec.sha256 !== normalized.asec.sha256 || local.a9.sha256 !== normalized.a9.sha256) {
    throw new WorkspaceRestoreError(
      'REFERENCE_RESTORE_CONFLICT',
      'Local release fingerprints do not match backup pin sha256 values',
      409,
    );
  }
  if (local.asec.provider !== normalized.asec.provider || local.a9.provider !== normalized.a9.provider) {
    throw new WorkspaceRestoreError(
      'REFERENCE_RESTORE_CONFLICT',
      'Local release providers do not match backup pin providers',
      409,
    );
  }
  return {
    asec: {
      release_id: String(local.asec.release_id),
      sha256: normalized.asec.sha256,
      provider: normalized.asec.provider,
    },
    a9: {
      release_id: String(local.a9.release_id),
      sha256: normalized.a9.sha256,
      provider: normalized.a9.provider,
    },
    merged_policy: normalized.merged_policy,
  };
}

/**
 * Build pins after registering (or adopting) embedded trees.
 * @param {{asec: {release_id: string, sha256: string, provider: string}, a9: {release_id: string, sha256: string, provider: string}}} registered
 * @param {{id: string, version: number|string}} mergedPolicy
 */
export function pinsFromRegisteredReleases(registered, mergedPolicy) {
  if (!registered?.asec || !registered?.a9) {
    throw new WorkspaceRestoreError(
      'UNRECOVERABLE_REFERENCE',
      'Both asec and a9 releases required to build pins',
      409,
    );
  }
  try {
    return normalizeReferencePins({
      asec: {
        release_id: String(registered.asec.release_id),
        sha256: registered.asec.sha256,
        provider: registered.asec.provider || 'asec',
      },
      a9: {
        release_id: String(registered.a9.release_id),
        sha256: registered.a9.sha256,
        provider: registered.a9.provider || 'a9garage',
      },
      merged_policy: mergedPolicy,
    });
  } catch (error) {
    if (error instanceof WorkspacePinsError) {
      throw new WorkspaceRestoreError(error.code, error.message, error.status || 409);
    }
    throw error;
  }
}

export function restoreVersionForSha(sha256) {
  return `restore-${String(sha256).slice(0, 16)}`;
}

export function restoreSourceUrl(provider, sha256) {
  return `garageledger-restore://${provider}/${sha256}`;
}
