/**
 * Speed unit policy for GarageLedger.
 *
 * Canonical internal representation for calculations and storage: top_speed_mph (number).
 * User-facing display preference: MPH.
 * Provider/raw captures retain original unit labels and values with conversion provenance.
 *
 * Acceleration, handling, and nitro are NOT speed quantities — never apply mph/km/h conversion.
 */

export const DISPLAY_SPEED_UNIT = 'mph';
export const CANONICAL_SPEED_FIELD = 'top_speed_mph';
/** Exact factor used across ASEC/A9 adapters. */
export const KMH_PER_MPH = 1.609344;

export function normalizeUnitLabel(unit) {
  if (unit == null || unit === '') return null;
  const u = String(unit).trim().toLowerCase().replace('kmh', 'km/h');
  if (u === 'mph' || u === 'km/h') return u;
  return null;
}

/** Convert a native speed reading to canonical mph. Does not convert non-speed metrics. */
export function toCanonicalMph(value, sourceUnit) {
  if (value == null || !Number.isFinite(Number(value))) {
    return {mph: null, provenance: null, ambiguous: true, reason: 'non_finite'};
  }
  const unit = normalizeUnitLabel(sourceUnit);
  if (!unit) {
    return {mph: null, provenance: null, ambiguous: true, reason: 'unit_unspecified', native: Number(value)};
  }
  const n = Number(value);
  if (unit === 'mph') {
    return {mph: n, provenance: 'identity_mph', ambiguous: false, native: n, source_unit: unit};
  }
  return {
    mph: n / KMH_PER_MPH,
    provenance: `divide_by_${KMH_PER_MPH}`,
    ambiguous: false,
    native: n,
    source_unit: unit,
  };
}

export function requestedPageUnitFromUrl(url) {
  try {
    const q = new URL(url).searchParams.get('unit');
    return normalizeUnitLabel(q);
  } catch {
    return null;
  }
}

/**
 * When a displayed speed is suspicious, compare against reference mph profiles under
 * both "value is mph" and "value is km/h" interpretations. Do not silently pick one.
 */
export function dualInterpretSpeed(nativeValue, referenceMphValues = {}, options = {}) {
  if (nativeValue == null || !Number.isFinite(Number(nativeValue))) {
    return {status: 'unresolved', reason: 'non_finite'};
  }
  const n = Number(nativeValue);
  const asMph = n;
  const asKmhToMph = n / KMH_PER_MPH;
  const tolerance = Number.isFinite(options.tolerance) ? options.tolerance : 0.08;
  const near = (a, b) => a != null && b != null && Math.abs(a - b) <= tolerance;
  const mphHits = Object.entries(referenceMphValues)
    .filter(([, v]) => near(asMph, v))
    .map(([k]) => k);
  const kmhHits = Object.entries(referenceMphValues)
    .filter(([, v]) => near(asKmhToMph, v))
    .map(([k]) => k);
  if (mphHits.length && !kmhHits.length) {
    return {status: 'prefer_native_as_mph', mph_hits: mphHits, kmh_hits: []};
  }
  if (kmhHits.length && !mphHits.length) {
    return {status: 'prefer_native_as_kmh', mph_hits: [], kmh_hits: kmhHits};
  }
  if (mphHits.length && kmhHits.length) {
    return {status: 'ambiguous_both_interpretations_match', mph_hits: mphHits, kmh_hits: kmhHits};
  }
  return {status: 'unresolved_no_reference_match', mph_hits: [], kmh_hits: []};
}

/**
 * Resolve each speed endpoint independently. Never assign one unit to an entire
 * multi-endpoint row without per-endpoint evidence.
 */
export function resolveSpeedEndpoints({
  nativeEndpoints = [],
  displayedUnit = null,
  requestedPageUnit = null,
  referenceMphValues = {},
  forceDual = false,
} = {}) {
  const displayed = normalizeUnitLabel(displayedUnit);
  const requested = normalizeUnitLabel(requestedPageUnit);
  const unitMismatch = !!(requested && displayed && requested !== displayed);
  const endpoints = [];

  for (const [index, raw] of nativeEndpoints.entries()) {
    const native = Number(raw);
    const dual = dualInterpretSpeed(native, referenceMphValues);
    const magnitudeSuspicious = (displayed === 'mph' && native > 250)
      || (displayed === 'km/h' && native > 450);
    const preferDual = forceDual || unitMismatch || !displayed || magnitudeSuspicious
      || dual.status === 'prefer_native_as_mph'
      || dual.status === 'prefer_native_as_kmh'
      || dual.status === 'ambiguous_both_interpretations_match';

    let resolved_unit = null;
    let mph = null;
    let provenance = null;
    let ambiguous = true;

    if (dual.status === 'prefer_native_as_mph') {
      resolved_unit = 'mph';
      mph = native;
      provenance = 'endpoint_dual_prefer_mph';
      ambiguous = false;
    } else if (dual.status === 'prefer_native_as_kmh') {
      resolved_unit = 'km/h';
      mph = native / KMH_PER_MPH;
      provenance = `endpoint_dual_prefer_kmh_div_${KMH_PER_MPH}`;
      ambiguous = false;
    } else if (dual.status === 'ambiguous_both_interpretations_match') {
      resolved_unit = null;
      mph = null;
      provenance = null;
      ambiguous = true;
    } else if (!preferDual && displayed === 'mph') {
      resolved_unit = 'mph';
      mph = native;
      provenance = 'displayed_label_mph';
      ambiguous = false;
    } else if (!preferDual && displayed === 'km/h') {
      resolved_unit = 'km/h';
      mph = native / KMH_PER_MPH;
      provenance = `displayed_label_kmh_div_${KMH_PER_MPH}`;
      ambiguous = false;
    } else if (displayed === 'mph' || displayed === 'km/h') {
      // Label present but dual inconclusive / suspicious: compare-only label path, still flagged.
      resolved_unit = displayed;
      mph = displayed === 'mph' ? native : native / KMH_PER_MPH;
      provenance = displayed === 'mph'
        ? 'displayed_label_mph_review'
        : `displayed_label_kmh_review_div_${KMH_PER_MPH}`;
      ambiguous = true;
    }

    endpoints.push({
      index,
      native,
      displayed_unit: displayed,
      requested_page_unit: requested,
      resolved_unit,
      mph_for_compare_only: mph,
      provenance,
      ambiguous,
      dual,
    });
  }

  return {
    requested_page_unit: requested,
    displayed_speed_unit: displayed,
    endpoints,
    row_single_unit_assigned: false,
    note: 'Per-endpoint resolution only; multi-endpoint rows are not forced to one unit.',
  };
}
