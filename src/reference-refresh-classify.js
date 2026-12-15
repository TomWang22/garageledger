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

/** Noise when |round(a·100) − round(b·100)| ≤ 1 (documented ≤ 0.01 in hundredths). */
const NOISE_HUNDREDTHS = 1;

function hundredths(value) {
  return Math.round(Number(value) * 100);
}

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

  const deltaHundredths = Math.abs(hundredths(after) - hundredths(before));
  if (deltaHundredths <= NOISE_HUNDREDTHS) return 'noise_rounding';

  const opposingDeltaHundredths = finite(opposingProviderValue)
    ? Math.abs(hundredths(opposingProviderValue) - hundredths(after))
    : null;
  if (opposingDeltaHundredths != null && opposingDeltaHundredths > NOISE_HUNDREDTHS) {
    // Live/retained moved and still disagrees with the other provider → conflict class.
    // Callers may still apply Prefer-provider resolution separately.
    if (finite(configuredBefore) && finite(configuredAfter)
      && Math.abs(hundredths(configuredAfter) - hundredths(configuredBefore)) > NOISE_HUNDREDTHS) {
      return 'configured_performance_change';
    }
    return 'genuine_conflict';
  }

  if (finite(configuredBefore) && finite(configuredAfter)
    && Math.abs(hundredths(configuredAfter) - hundredths(configuredBefore)) > NOISE_HUNDREDTHS) {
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
