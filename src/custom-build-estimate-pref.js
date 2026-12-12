/**
 * Workspace-scoped UI preference: planning estimates in Calculated Custom Build.
 * Presentation-only — never written into workspace snapshots / PostgreSQL.
 */
import {catalogPolicyIdentity} from './catalog-policy-pref.js';

export const ESTIMATE_PREF_PREFIX = 'garageledger.ui.customBuildEstimates.v1:';
export const ESTIMATE_PREF_DEFAULT = true;

export function estimatePrefIdentity(input) {
  return catalogPolicyIdentity(input);
}

export function estimatePrefKey(workspaceId) {
  const id = typeof workspaceId === 'string' && workspaceId ? workspaceId : 'default';
  return ESTIMATE_PREF_PREFIX + id;
}

/**
 * @returns {{value: boolean, explicit: boolean}}
 * explicit false → caller should use ESTIMATE_PREF_DEFAULT
 */
export function readEstimatePreference(workspaceId, storage) {
  try {
    const raw = storage?.getItem?.(estimatePrefKey(workspaceId));
    if (raw === 'true') return {value: true, explicit: true};
    if (raw === 'false') return {value: false, explicit: true};
  } catch {
    /* preference optional */
  }
  return {value: ESTIMATE_PREF_DEFAULT, explicit: false};
}

export function writeEstimatePreference(enabled, workspaceId, storage) {
  const next = enabled === true;
  try {
    storage?.setItem?.(estimatePrefKey(workspaceId), next ? 'true' : 'false');
  } catch {
    /* preference optional */
  }
  return next;
}

export function estimatePreferenceEnabled(workspaceId, storage) {
  return readEstimatePreference(workspaceId, storage).value;
}
