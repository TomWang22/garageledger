/**
 * Workspace-scoped preferred standard (published) endpoint provider.
 * Distinct from EVO catalog preference. Never written into garage snapshots
 * during reads — only an explicit editor Save persists per-vehicle choice.
 *
 * Precedence for selectedProvider:
 *   vehicle asec|a9garage → vehicle withhold → workspace prefer → withhold.
 * Unset vehicle field + unset workspace = withhold (existing garages unchanged).
 */

export const STANDARD_ENDPOINT_PREF_PREFIX = 'garageledger.ui.standardEndpointProvider.v1:';
export const STANDARD_ENDPOINT_PREF_VALUES = Object.freeze(['asec', 'a9garage', 'withhold']);

export function standardEndpointPrefKey(workspaceId) {
  const id = typeof workspaceId === 'string' && workspaceId ? workspaceId : 'default';
  return STANDARD_ENDPOINT_PREF_PREFIX + id;
}

export function readStandardEndpointPreference(workspaceId, storage) {
  try {
    const raw = storage?.getItem?.(standardEndpointPrefKey(workspaceId));
    if (STANDARD_ENDPOINT_PREF_VALUES.includes(raw)) return raw;
  } catch {
    /* preference optional */
  }
  return null;
}

export function writeStandardEndpointPreference(provider, workspaceId, storage) {
  if (provider != null && !STANDARD_ENDPOINT_PREF_VALUES.includes(provider)) {
    throw new Error(`invalid standard endpoint preference: ${provider}`);
  }
  try {
    const key = standardEndpointPrefKey(workspaceId);
    if (provider == null || provider === 'withhold') storage?.removeItem?.(key);
    else storage?.setItem?.(key, provider);
  } catch {
    /* preference optional */
  }
  return provider;
}

/**
 * Normalize a raw compatible_endpoint_provider field.
 * @returns {'asec'|'a9garage'|'withhold'|null} null = never chosen
 */
export function normalizeStoredEndpointProvider(raw) {
  if (raw === 'asec' || raw === 'a9garage' || raw === 'withhold') return raw;
  return null;
}

/**
 * Effective selectedProvider for published-metric reads.
 * @returns {{selectedProvider: 'asec'|'a9garage'|null, reason: string, stored: string|null}}
 */
export function resolveEffectiveEndpointProvider(car, workspacePref = null) {
  const stored = normalizeStoredEndpointProvider(car?.raw?.compatible_endpoint_provider);
  if (stored === 'asec' || stored === 'a9garage') {
    return {selectedProvider: stored, reason: 'vehicle_selection', stored};
  }
  if (stored === 'withhold') {
    return {selectedProvider: null, reason: 'vehicle_withhold', stored};
  }
  if (workspacePref === 'asec' || workspacePref === 'a9garage') {
    return {selectedProvider: workspacePref, reason: 'workspace_preference', stored: null};
  }
  return {selectedProvider: null, reason: 'withhold', stored: null};
}
