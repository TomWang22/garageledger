/**
 * Field-level impact classification for selective A9 reference refresh previews.
 * Pure — never mutates workspace state.
 */

export const REFRESH_IMPACT_CLASSES = Object.freeze([
  'configured_performance_change',
  'reference_endpoint_change',
  'target_only_change',
  'newly_resolved_field',
  'genuine_conflict',
  'noise_rounding',
  'already_applied',
]);

/** Classes that never count toward material (actionable) rows. */
const NON_MATERIAL_CLASSES = Object.freeze(['noise_rounding', 'already_applied']);

/**
 * How a workspace relates to a (car, star, metric) reference endpoint.
 * configured = owned star touches the metric; target = above the owned star;
 * reference = not owned / below owned / not a performance metric; unknown = no workspace.
 */
export const REFERENCE_RELATIONS = Object.freeze(['configured', 'target', 'reference', 'unknown']);

export const EFFECTIVE_WORKSPACE_STATUSES = Object.freeze([
  'already_applied',
  'pending',
  'in_sync',
  'workspace_diverged',
  'unknown',
]);

/** Noise when |round(a·100) − round(b·100)| ≤ 1 (documented ≤ 0.01 in hundredths). */
const NOISE_HUNDREDTHS = 1;

function hundredths(value) {
  return Math.round(Number(value) * 100);
}

function finite(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

/** Both missing, or both finite within rounding noise. */
export function approxEqualReference(a, b) {
  if (!finite(a) && !finite(b)) return true;
  if (!finite(a) || !finite(b)) return false;
  return Math.abs(hundredths(a) - hundredths(b)) <= NOISE_HUNDREDTHS;
}

function relationClass(relation) {
  switch (relation) {
    case 'configured':
      return 'configured_performance_change';
    case 'target':
      return 'target_only_change';
    case 'reference':
    case 'unknown':
      return 'reference_endpoint_change';
    default: {
      const unknown = relation;
      throw new Error('Unknown reference relation: ' + unknown);
    }
  }
}

/**
 * @param {{
 *   before: number|null|undefined,
 *   after: number|null|undefined,
 *   configuredBefore?: number|null,
 *   configuredAfter?: number|null,
 *   opposingProviderValue?: number|null,
 *   relation?: (typeof REFERENCE_RELATIONS)[number]|null,
 * }} input
 * `relation` (multi-metric preview) takes precedence over the legacy
 * configuredBefore/After inference when supplied.
 * @returns {(typeof REFRESH_IMPACT_CLASSES)[number]}
 */
export function classifyReferenceMetricDelta({
  before,
  after,
  configuredBefore = null,
  configuredAfter = null,
  opposingProviderValue = null,
  relation = null,
} = {}) {
  const beforeOk = finite(before);
  const afterOk = finite(after);

  if (!beforeOk && afterOk) return 'newly_resolved_field';
  if (beforeOk && !afterOk) return 'genuine_conflict';
  if (!beforeOk && !afterOk) return 'genuine_conflict';

  const deltaHundredths = Math.abs(hundredths(after) - hundredths(before));
  if (deltaHundredths <= NOISE_HUNDREDTHS) return 'noise_rounding';

  const configuredMoved = finite(configuredBefore) && finite(configuredAfter)
    && Math.abs(hundredths(configuredAfter) - hundredths(configuredBefore)) > NOISE_HUNDREDTHS;
  const touchesConfigured = relation != null ? relation === 'configured' : configuredMoved;

  const opposingDeltaHundredths = finite(opposingProviderValue)
    ? Math.abs(hundredths(opposingProviderValue) - hundredths(after))
    : null;
  if (opposingDeltaHundredths != null && opposingDeltaHundredths > NOISE_HUNDREDTHS) {
    // Live/retained moved and still disagrees with the other provider → conflict class.
    // Callers may still apply Prefer-provider resolution separately.
    return touchesConfigured ? 'configured_performance_change' : 'genuine_conflict';
  }

  if (relation != null) return relationClass(relation);
  if (configuredMoved) return 'configured_performance_change';
  return 'target_only_change';
}

/**
 * Effective workspace layer: does the personal workspace already carry the live
 * value, still carry the retained value, or something else entirely?
 * The first present candidate (A9 provider view, then merged catalog) decides.
 *
 * @param {{
 *   retained: number|null,
 *   live: number|null,
 *   candidates: Array<{source: string, present: boolean, value: number|null}>,
 * }} input
 * @returns {{status: (typeof EFFECTIVE_WORKSPACE_STATUSES)[number], matched_source: string|null, value: number|null}}
 */
export function classifyEffectiveWorkspaceStatus({retained, live, candidates = []} = {}) {
  const primary = candidates.find((candidate) => candidate?.present === true) ?? null;
  if (!primary) return {status: 'unknown', matched_source: null, value: null};
  const value = finite(primary.value) ? primary.value : null;
  const matchesLive = approxEqualReference(value, live);
  const matchesRetained = approxEqualReference(value, retained);
  let status;
  if (matchesLive && matchesRetained) status = 'in_sync';
  else if (matchesLive) status = 'already_applied';
  else if (matchesRetained) status = 'pending';
  else status = 'workspace_diverged';
  return {status, matched_source: primary.source, value};
}

/**
 * Combine the historical (retained ↔ live) class with the effective workspace status.
 * @returns {{class: (typeof REFRESH_IMPACT_CLASSES)[number], reason: string}}
 */
export function effectiveImpactClass(historicalClass, effectiveStatus) {
  switch (effectiveStatus) {
    case 'already_applied':
      return {class: 'already_applied', reason: 'workspace_already_matches_live'};
    case 'workspace_diverged':
      return {class: 'genuine_conflict', reason: 'workspace_matches_neither_retained_nor_live'};
    case 'pending':
    case 'in_sync':
    case 'unknown':
      return {class: historicalClass, reason: `historical_${effectiveStatus}`};
    default: {
      const unknown = effectiveStatus;
      throw new Error('Unknown effective workspace status: ' + unknown);
    }
  }
}

export function isMaterialImpactClass(impactClass) {
  return REFRESH_IMPACT_CLASSES.includes(impactClass) && !NON_MATERIAL_CLASSES.includes(impactClass);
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

function fieldRef(row) {
  return {carId: row.carId, stars: row.stars, metric: row.metric};
}

function countByMetric(rows) {
  const out = {};
  for (const row of rows) out[row.metric] = (out[row.metric] ?? 0) + 1;
  return out;
}

/**
 * Independent multi-metric aggregates. Each block is computed from its own
 * predicate so no count is derived from another.
 *
 * - unique_affected_vehicles: distinct cars with ≥1 material row
 * - changed_fields: source fields that moved beyond noise (historical layer)
 * - material_rows: effective actionable rows (excludes noise + already_applied)
 * - newly_resolved_metrics: historical newly_resolved_field rows
 * - provider_conflicts: rows whose live value disagrees with the other provider
 * - already_applied: historical corrections the workspace already carries
 *
 * @param {Array<object>} rows multi-metric preview rows
 */
/** Prefer nested historical class; legacy single-layer rows fall back to `row.class`. */
function historicalClassOf(row) {
  const nested = row?.historical_source_delta?.class;
  if (REFRESH_IMPACT_CLASSES.includes(nested)) return nested;
  if (REFRESH_IMPACT_CLASSES.includes(row?.class)) return row.class;
  return null;
}

export function summarizeMultiMetricPreview(rows = []) {
  const base = summarizeImpactClasses(rows);
  const historicalCounts = Object.fromEntries(REFRESH_IMPACT_CLASSES.map((key) => [key, 0]));
  const statusCounts = Object.fromEntries(EFFECTIVE_WORKSPACE_STATUSES.map((key) => [key, 0]));
  for (const row of rows) {
    const historical = historicalClassOf(row);
    if (REFRESH_IMPACT_CLASSES.includes(historical)) historicalCounts[historical] += 1;
    const status = row?.effective_workspace_delta?.status;
    if (EFFECTIVE_WORKSPACE_STATUSES.includes(status)) statusCounts[status] += 1;
  }

  const material = rows.filter((row) => isMaterialImpactClass(row?.class));
  // Changed = historical (or legacy class) moved beyond noise — not "missing nested → count all".
  const changed = rows.filter((row) => {
    const h = historicalClassOf(row);
    return h != null && h !== 'noise_rounding';
  });
  const newlyResolved = rows.filter((row) => historicalClassOf(row) === 'newly_resolved_field');
  const conflicts = rows.filter((row) => row?.provider_conflict === true);
  const applied = rows.filter((row) => row?.class === 'already_applied');
  const affectedVehicles = [...new Set(material.map((row) => row.carId))].sort();
  const byClass = {};
  for (const row of material) byClass[row.class] = (byClass[row.class] ?? 0) + 1;

  return {
    ...base,
    historical_counts: historicalCounts,
    effective_status_counts: statusCounts,
    unique_affected_vehicles: {count: affectedVehicles.length, list: affectedVehicles},
    changed_fields: {count: changed.length, by_metric: countByMetric(changed), list: changed.map(fieldRef)},
    material_rows: {count: material.length, by_class: byClass, list: material.map((row) => ({...fieldRef(row), class: row.class}))},
    newly_resolved_metrics: {
      count: newlyResolved.length,
      by_metric: countByMetric(newlyResolved),
      list: newlyResolved.map(fieldRef),
    },
    provider_conflicts: {
      count: conflicts.length,
      list: conflicts.map((row) => ({
        ...fieldRef(row),
        live: row.after ?? null,
        opposing_provider_value: row.opposing_provider_value ?? null,
        class: row.class,
      })),
    },
    already_applied: {
      count: applied.length,
      list: applied.map((row) => ({
        ...fieldRef(row),
        retained: row.before ?? null,
        live: row.after ?? null,
        matched_source: row.effective_workspace_delta?.matched_source ?? null,
      })),
    },
  };
}
