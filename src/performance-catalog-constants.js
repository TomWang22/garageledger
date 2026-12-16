/**
 * Browser-safe performance catalog identity constants (no node:crypto).
 * Hash helpers stay in performance-catalog-release.js for server/tooling.
 */
export const PERFORMANCE_RELEASE_KIND = 'performance';
export const PERFORMANCE_RELEASE_PROVIDERS = Object.freeze(['asec', 'a9garage', 'merged']);
export const PERFORMANCE_RETENTION_HOLD_KINDS = Object.freeze([
  'workspace_pin',
  'overlay_base',
  'sealed_backup',
  'ops_manual',
]);

/** @param {unknown} provider */
export function isPerformanceReleaseProvider(provider) {
  return PERFORMANCE_RELEASE_PROVIDERS.includes(provider);
}
