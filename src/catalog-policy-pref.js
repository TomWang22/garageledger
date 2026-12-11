/**
 * Workspace-scoped UI preference for Collection / calculation catalog policy.
 * Never written into workspace snapshots.
 */
import {CATALOG_POLICIES} from './catalog-policy.js';

export const CATALOG_POLICY_PREF_PREFIX = 'garageledger.ui.catalogPolicy.v1:';

export function catalogPolicyIdentity({
  workspaceId,
  accountUserId,
  localOwnerKey,
} = {}) {
  if (typeof workspaceId === 'string' && workspaceId) return workspaceId;
  if (typeof localOwnerKey === 'string' && localOwnerKey) return localOwnerKey;
  if (typeof accountUserId === 'string' && accountUserId) return `account:${accountUserId}`;
  return null;
}

export function catalogPolicyPrefKey(workspaceId) {
  const id = typeof workspaceId === 'string' && workspaceId ? workspaceId : 'default';
  return CATALOG_POLICY_PREF_PREFIX + id;
}

export function readCatalogPolicy(workspaceId, storage) {
  try {
    const value = storage?.getItem?.(catalogPolicyPrefKey(workspaceId));
    if (CATALOG_POLICIES.includes(value)) return value;
  } catch {
    /* preference is optional */
  }
  return 'merged_strict';
}

export function writeCatalogPolicy(policy, workspaceId, storage) {
  const next = CATALOG_POLICIES.includes(policy) ? policy : 'merged_strict';
  try {
    storage?.setItem?.(catalogPolicyPrefKey(workspaceId), next);
  } catch {
    /* preference is optional */
  }
  return next;
}

/** True when preference key is absent (distinct from explicitly stored merged_strict). */
export function catalogPolicyPrefUnset(workspaceId, storage) {
  try {
    const raw = storage?.getItem?.(catalogPolicyPrefKey(workspaceId));
    return raw == null || raw === '';
  } catch {
    return true;
  }
}

/**
 * One-time recovery for personal-garage and account workspaces after ASEC refresh
 * when no pref was stored.
 * Does not mutate workspace data.
 */
export function shouldOfferAsecRecovery({
  workspaceId,
  policyUnset,
  hasAsecAlignedCandidates,
} = {}) {
  const personal = typeof workspaceId === 'string'
    && /^personal-garage(?:-[a-z0-9-]+)?$/.test(workspaceId);
  const account = typeof workspaceId === 'string'
    && workspaceId.startsWith('account:');
  return (personal || account)
    && !!policyUnset
    && !!hasAsecAlignedCandidates;
}

export function garageHasAsecAlignedCandidates(cars = []) {
  return cars.some((car) => {
    const qc = car?.quickCandidate;
    return !!qc
      && qc.revision === car.revision
      && typeof qc.release === 'string'
      && qc.release.startsWith('asec:');
  });
}
