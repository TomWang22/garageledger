/**
 * Workspace-scoped preferred EVO provider (presentation preference).
 * Never written into workspace snapshots / PostgreSQL.
 * Saved personal reference_selection always wins over preference / auto-select.
 *
 * New-draft precedence when nothing is saved:
 *   draft override → workspace preference → compatible A9Garage → compatible ASEC.
 * Gated A9Garage stays unavailable until explicit operator confirmation.
 */
import {isA9OnlySelectionGated} from './evo-editor-eligibility.js';

export const EVO_PROVIDER_PREF_PREFIX = 'garageledger.ui.evoPreferredProvider.v1:';
export const EVO_PROVIDER_PREF_VALUES = Object.freeze(['asec', 'a9garage']);

export function evoProviderPrefKey(workspaceId) {
  const id = typeof workspaceId === 'string' && workspaceId ? workspaceId : 'default';
  return EVO_PROVIDER_PREF_PREFIX + id;
}

export function readEvoProviderPreference(workspaceId, storage) {
  try {
    const raw = storage?.getItem?.(evoProviderPrefKey(workspaceId));
    if (EVO_PROVIDER_PREF_VALUES.includes(raw)) return raw;
  } catch {
    /* preference optional */
  }
  return null;
}

export function writeEvoProviderPreference(provider, workspaceId, storage) {
  if (provider != null && !EVO_PROVIDER_PREF_VALUES.includes(provider)) {
    throw new Error(`invalid EVO provider preference: ${provider}`);
  }
  try {
    const key = evoProviderPrefKey(workspaceId);
    if (provider == null) storage?.removeItem?.(key);
    else storage?.setItem?.(key, provider);
  } catch {
    /* preference optional */
  }
  return provider;
}

function bundleAvailable(bundles, provider, carId, confirmationSource) {
  if (!bundles?.[provider]) return false;
  if (provider === 'a9garage' && isA9OnlySelectionGated(carId, confirmationSource)) return false;
  return true;
}

/**
 * Resolve which provider to apply into a new draft (not persistence).
 * Precedence: saved compatible provider → draft override → workspace preference
 * → compatible A9Garage → compatible ASEC.
 */
export function resolveEvoProviderForDraft({
  savedProvider = null,
  bundles = null,
  preferredProvider = null,
  draftOverride = null,
  carId = null,
  eligibility = null,
  evoConfiguration = null,
} = {}) {
  const confirmation = eligibility ?? evoConfiguration ?? null;
  if (savedProvider === 'asec' || savedProvider === 'a9garage') {
    return {provider: savedProvider, reason: 'saved_selection'};
  }
  const asec = bundleAvailable(bundles, 'asec', carId, confirmation);
  const a9 = bundleAvailable(bundles, 'a9garage', carId, confirmation);
  const available = [];
  if (asec) available.push('asec');
  if (a9) available.push('a9garage');
  if ((draftOverride === 'asec' || draftOverride === 'a9garage') && available.includes(draftOverride)) {
    return {provider: draftOverride, reason: 'draft_override'};
  }
  if (EVO_PROVIDER_PREF_VALUES.includes(preferredProvider) && available.includes(preferredProvider)) {
    return {provider: preferredProvider, reason: 'workspace_preference'};
  }
  if (a9 && asec) {
    return {provider: 'a9garage', reason: 'compatible_a9garage'};
  }
  if (available.length === 1) {
    return {provider: available[0], reason: 'single_compatible_provider'};
  }
  if (available.length === 0) {
    return {provider: null, reason: 'no_compatible_provider'};
  }
  return {provider: null, reason: 'explicit_selection_required'};
}
