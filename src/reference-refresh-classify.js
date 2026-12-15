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

/** |Δ| compared in integer hundredths so 0.01 rounding is stable under float error. */
const NOISE_HUNDREDTHS = 1;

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

  const deltaHundredths = Math.round(Math.abs(after - before) * 100);
  if (deltaHundredths <= NOISE_HUNDREDTHS) return 'noise_rounding';

  const opposingDeltaHundredths = finite(opposingProviderValue)
    ? Math.round(Math.abs(opposingProviderValue - after) * 100)
    : null;
  if (opposingDeltaHundredths != null && opposingDeltaHundredths > NOISE_HUNDREDTHS) {
    // Live/retained moved and still disagrees with the other provider → conflict class.
    // Callers may still apply Prefer-provider resolution separately.
    if (finite(configuredBefore) && finite(configuredAfter)
      && Math.round(Math.abs(configuredAfter - configuredBefore) * 100) > NOISE_HUNDREDTHS) {
      return 'configured_performance_change';
    }
    return 'genuine_conflict';
  }

  if (finite(configuredBefore) && finite(configuredAfter)
    && Math.round(Math.abs(configuredAfter - configuredBefore) * 100) > NOISE_HUNDREDTHS) {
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
