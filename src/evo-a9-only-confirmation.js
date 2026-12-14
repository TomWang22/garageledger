/**
 * Explicit per-vehicle A9Garage-only eligibility confirmation.
 * raw.evo, cohort flags, and catalog retention never count as confirmation.
 */

function eligibilityRecord(source) {
  if (!source || typeof source !== 'object') return null;
  if (source.eligibility && typeof source.eligibility === 'object') return source.eligibility;
  if (source.evo_configuration && typeof source.evo_configuration === 'object') {
    return eligibilityRecord(source.evo_configuration);
  }
  if (
    source.operator_confirmed_a9_only != null
    || source.confirmed_provider_scope != null
    || source.confirmed_at != null
  ) {
    return source;
  }
  return null;
}

/** True only for an explicit operator confirmation scoped to A9Garage. */
export function hasOperatorConfirmedA9Only(source) {
  const eligibility = eligibilityRecord(source);
  return eligibility?.operator_confirmed_a9_only === true
    && eligibility?.confirmed_provider_scope === 'a9garage'
    && typeof eligibility?.confirmed_at === 'string'
    && eligibility.confirmed_at.length > 0;
}
