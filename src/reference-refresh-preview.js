/**
 * Pure preview planner for selective reference refresh.
 * Emits diffs + rollback stubs; never writes workspaces.
 */
import {createHash} from 'node:crypto';
import {classifyReferenceMetricDelta, summarizeImpactClasses} from './reference-refresh-classify.js';

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
  }
  return value;
}

export function fingerprintReferenceSlice(value) {
  return createHash('sha256').update(JSON.stringify(canonical(value ?? null))).digest('hex').slice(0, 16);
}

/**
 * @param {{
 *   carId: string,
 *   stars: number,
 *   metric: string,
 *   beforeValue: number|null,
 *   afterValue: number|null,
 *   configuredBefore?: number|null,
 *   configuredAfter?: number|null,
 *   opposingProviderValue?: number|null,
 *   providerView?: string,
 *   beforeRow?: unknown,
 *   afterRow?: unknown,
 * }} spec
 */
export function previewReferenceMetricChange(spec) {
  const impactClass = classifyReferenceMetricDelta({
    before: spec.beforeValue,
    after: spec.afterValue,
    configuredBefore: spec.configuredBefore,
    configuredAfter: spec.configuredAfter,
    opposingProviderValue: spec.opposingProviderValue,
  });
  const beforeFp = fingerprintReferenceSlice(spec.beforeRow ?? {
    carId: spec.carId, stars: spec.stars, metric: spec.metric, value: spec.beforeValue,
  });
  const afterFp = fingerprintReferenceSlice(spec.afterRow ?? {
    carId: spec.carId, stars: spec.stars, metric: spec.metric, value: spec.afterValue,
  });
  return {
    mode: 'preview',
    wrote_workspace: false,
    carId: spec.carId,
    stars: spec.stars,
    metric: spec.metric,
    providerView: spec.providerView ?? 'a9',
    before: spec.beforeValue ?? null,
    after: spec.afterValue ?? null,
    configured_before: spec.configuredBefore ?? null,
    configured_after: spec.configuredAfter ?? null,
    class: impactClass,
    before_fingerprint: beforeFp,
    after_fingerprint: afterFp,
    rollback: {
      carId: spec.carId,
      stars: spec.stars,
      metric: spec.metric,
      providerView: spec.providerView ?? 'a9',
      restoreValue: spec.beforeValue ?? null,
      before_fingerprint: beforeFp,
      after_fingerprint: afterFp,
    },
  };
}

/**
 * @param {ReturnType<typeof previewReferenceMetricChange>[]} previews
 */
export function buildRefreshPreviewDocument(previews, meta = {}) {
  return {
    mode: 'preview',
    wrote_workspace: false,
    generated_at: meta.generated_at ?? new Date().toISOString(),
    denominators: meta.denominators ?? null,
    summary: summarizeImpactClasses(previews),
    previews,
  };
}
