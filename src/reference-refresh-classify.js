/**
 * Field-level impact classification for selective A9 reference refresh previews.
 * Pure — never mutates workspace state.
 */

export const REFRESH_IMPACT_CLASSES = Object.freeze([
  'configured_performance_change',
  'target_only_change',
  'newly_resolved_field',
  'genuine_conflict',
  'noise_rounding',
]);

const NOISE_EPS = 0.01;

function finite(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * @param {{
 *   before: number|null|undefined,
 *   after: number|null|undefined,
 *   configuredBefore?: number|null,
 *   configuredAfter?: number|null,
 *   opposingProviderValue?: number|null,
 * }} input
 * @returns {(typeof REFRESH_IMPACT_CLASSES)[number]}
 */
export function classifyReferenceMetricDelta({
  before,
  after,
  configuredBefore = null,
  configuredAfter = null,
  opposingProviderValue = null,
} = {}) {
  const beforeOk = finite(before);
  const afterOk = finite(after);

  if (!beforeOk && afterOk) return 'newly_resolved_field';
  if (beforeOk && !afterOk) return 'genuine_conflict';
  if (!beforeOk && !afterOk) return 'genuine_conflict';

  const delta = after - before;
  if (Math.abs(delta) < NOISE_EPS) return 'noise_rounding';

  if (finite(opposingProviderValue) && Math.abs(opposingProviderValue - after) >= NOISE_EPS) {
    // Live/retained moved and still disagrees with the other provider → conflict class.
    // Callers may still apply Prefer-provider resolution separately.
    if (finite(configuredBefore) && finite(configuredAfter)
      && Math.abs(configuredAfter - configuredBefore) >= NOISE_EPS) {
      return 'configured_performance_change';
    }
    return 'genuine_conflict';
  }

  if (finite(configuredBefore) && finite(configuredAfter)
    && Math.abs(configuredAfter - configuredBefore) >= NOISE_EPS) {
    return 'configured_performance_change';
  }

  return 'target_only_change';
}

/**
 * Summarize a list of classified rows into denominator-aware counts.
 * @param {Array<{class: string}>} rows
 */
export function summarizeImpactClasses(rows = []) {
  const counts = Object.fromEntries(REFRESH_IMPACT_CLASSES.map((key) => [key, 0]));
  for (const row of rows) {
    if (REFRESH_IMPACT_CLASSES.includes(row?.class)) counts[row.class] += 1;
  }
  return {
    row_count: rows.length,
    counts,
  };
}
