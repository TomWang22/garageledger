/**
 * Stage I4b — Postgres-bound expand for maintenance tools and raw SQL readers.
 * Uses verified performance release triad load (id + provider + kind=performance).
 */
import {
  assertNotPinsOnlyConversion,
  expandDurableWorkspaceState,
  projectDurableWorkspacePersistence,
} from '../src/expand-durable-workspace.js';
import {loadPerformanceCatalogRelease} from './performance-catalog-store.mjs';

export {
  assertNotPinsOnlyConversion,
  expandDurableWorkspaceState,
  projectDurableWorkspacePersistence,
};

/** @param {import('pg').PoolClient|import('pg').Client} client */
export function loadReleaseFromClient(client) {
  return (pin) => loadPerformanceCatalogRelease(client, pin);
}

/**
 * Expand a raw workspaces.state row using this client's release registry.
 * @param {import('pg').PoolClient|import('pg').Client} client
 * @param {object|null|undefined} state
 */
export async function expandDurableWorkspaceFromClient(client, state) {
  return expandDurableWorkspaceState(state, loadReleaseFromClient(client));
}
