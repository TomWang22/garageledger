/**
 * Stage I4b — shared verified workspace expansion for API + raw-SQL / maintenance tools.
 *
 * Order: expandCatalogMirror (Option A compact) → hydrateWorkspaceReferences (pins-v1).
 * Fail closed on missing/invalid pins and unsupported workspace_storage.
 * Does not advance revision, mutate storage, register releases, or convert owners.
 */
import {expandCatalogMirror} from './catalog-mirror.js';
import {
  hasEmbeddedCatalogTrees,
  hydrateWorkspaceReferences,
  isPinsV1,
} from './workspace-reference-pins.js';

/**
 * Expand a durable workspace blob to the legacy catalog / catalogViews wire shape.
 * @param {object|null|undefined} state raw workspaces.state (or export body)
 * @param {(pin: object) => Promise<object>} [loadRelease] required when pins are present
 * @returns {Promise<object|null|undefined>}
 */
export async function expandDurableWorkspaceState(state, loadRelease = null) {
  const mirrored = expandCatalogMirror(state);
  if (mirrored == null) return mirrored;
  return hydrateWorkspaceReferences(mirrored, loadRelease);
}

/** Expand-only fields that must not be written back unless already durable. */
const EPHEMERAL_EXPAND_KEYS = Object.freeze(['performance_release_trees', 'overlay_results']);

/**
 * Drop hydrate-only fields. Keeps `performance_release_trees` only when `stored`
 * already carried them (portable dual-write / recovery bodies).
 * @param {object} working
 * @param {object|null|undefined} [stored]
 */
export function stripEphemeralExpandFields(working, stored = null) {
  if (working == null || typeof working !== 'object' || Array.isArray(working)) {
    return working;
  }
  const next = {...working};
  for (const key of EPHEMERAL_EXPAND_KEYS) {
    if (stored != null && Object.prototype.hasOwnProperty.call(stored, key)) continue;
    delete next[key];
  }
  return next;
}

/**
 * When tools mutate cars/meta on an expanded working copy, re-project onto the
 * durable storage shape so pins-only rows are not accidentally converted to
 * embedded catalog trees on write-back.
 *
 * Legacy and dual-write (pins + embedded trees) persist `working` with
 * ephemeral expand fields stripped (unless already durable on `stored`).
 * Pins-only persists stored pins/overlays/storage markers + non-catalog fields
 * from `working` (cars, imports, meta, …).
 *
 * @param {object|null|undefined} stored raw row before expand
 * @param {object} working expanded/mutated working copy
 */
export function projectDurableWorkspacePersistence(stored, working) {
  if (working == null || typeof working !== 'object' || Array.isArray(working)) {
    throw new Error('projectDurableWorkspacePersistence requires a working workspace object');
  }
  if (stored == null || !isPinsV1(stored) || hasEmbeddedCatalogTrees(stored)) {
    return stripEphemeralExpandFields(working, stored);
  }
  const next = {...stored};
  for (const key of Object.keys(working)) {
    if (
      key === 'catalog'
      || key === 'catalogViews'
      || key === 'performance_release_trees'
      || key === 'overlay_results'
      || key === 'reference_pins'
      || key === 'workspace_storage'
      || key === 'catalog_overlays'
    ) {
      continue;
    }
    next[key] = working[key];
  }
  return next;
}

/**
 * Refuse tools that intentionally rewrite embedded catalogViews on a pins-only row.
 * @param {object|null|undefined} stored
 * @param {string} toolName
 */
export function assertNotPinsOnlyConversion(stored, toolName = 'tool') {
  if (stored != null && isPinsV1(stored) && !hasEmbeddedCatalogTrees(stored)) {
    const err = new Error(
      `${toolName} refuses pins-only → embedded conversion; expand for reads only`,
    );
    err.code = 'PINS_ONLY_CONVERSION_REFUSED';
    throw err;
  }
}
