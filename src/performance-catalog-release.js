/**
 * Stage I3a — Standard performance catalog release identities (pure helpers).
 * Storage DDL lives in db/008_performance_catalog_releases.sql.
 * Operator register/publish tooling is I3b (not this module).
 * Constants are browser-safe in performance-catalog-constants.js; this module
 * keeps node:crypto hashing for server/tooling only.
 */
import {createHash} from 'node:crypto';
import {stableStringify} from './shell-chrome.js';
export {
  PERFORMANCE_RELEASE_KIND,
  PERFORMANCE_RELEASE_PROVIDERS,
  PERFORMANCE_RETENTION_HOLD_KINDS,
  isPerformanceReleaseProvider,
} from './performance-catalog-constants.js';

/**
 * Canonical content fingerprint for a provider tree body (map car_id → row).
 * Same stableStringify family as workspace-reference-fingerprint / EVO verify.
 * @param {unknown} body
 */
export function performanceCatalogContentSha256(body) {
  return createHash('sha256').update(stableStringify(body ?? null)).digest('hex');
}

/**
 * Provenance for a derived or stored merged release.
 * @param {{asecSha256: string, a9Sha256: string, policyId: string, policyVersion: number|string}} args
 */
export function mergedReferenceLineageProvenance({asecSha256, a9Sha256, policyId, policyVersion}) {
  if (typeof asecSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(asecSha256)) {
    throw new Error('merged lineage requires asecSha256 (64-hex)');
  }
  if (typeof a9Sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(a9Sha256)) {
    throw new Error('merged lineage requires a9Sha256 (64-hex)');
  }
  if (typeof policyId !== 'string' || !policyId) throw new Error('merged lineage requires policyId');
  return {
    merged_lineage: {
      asec_sha256: asecSha256,
      a9_sha256: a9Sha256,
      policy_id: policyId,
      policy_version: policyVersion,
    },
  };
}
