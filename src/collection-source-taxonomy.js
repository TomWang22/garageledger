/**
 * Shared Collection Auto performance-source taxonomy for Home, Analytics,
 * Collection cards, and any other consumer of resolveCollectionStats().source.
 *
 * PR #58 added saved-build identifiers. Classification must never treat those
 * (or unknown future identifiers) as independently verified, and must not crash
 * the application shell when an unfamiliar source appears.
 */

/** Sources resolveCollectionStats may emit under Auto / Calculated policies. */
export const COLLECTION_PERFORMANCE_SOURCES = Object.freeze([
  'verified',
  'installed_calculation',
  'reference_endpoint',
  'saved_build_calculated',
  'saved_build_estimated',
  'saved_build_evo_calculated',
  'reference_estimate',
  'manual',
  'tracker',
  'mixed',
  'unavailable',
  'reference_stock',
  'reference_gold_max',
]);

/**
 * Overview / Home tally buckets. One car → one category.
 * Verified is the only independently confirmed in-game bucket.
 */
export const PERFORMANCE_CATEGORIES = Object.freeze([
  'verified',
  'installed_calculation',
  'reference_endpoint',
  'saved_build_calculated',
  'saved_build_estimated',
  'saved_build_evo_calculated',
  'reference_estimate',
  'manual',
  'tracker',
  'mixed',
  'unavailable',
]);

const EXPLICIT_REFERENCE = new Set(['reference_stock', 'reference_gold_max']);

const UNVERIFIED = new Set([
  'installed_calculation',
  'reference_endpoint',
  'reference_estimate',
  'tracker',
  'saved_build_calculated',
  'saved_build_estimated',
  'saved_build_evo_calculated',
  'mixed',
  'manual',
  'unavailable',
]);

/**
 * @param {string|null|undefined} source
 * @returns {{
 *   category: string,
 *   source: string|null,
 *   known: boolean,
 *   independentlyVerified: boolean,
 *   estimated: boolean,
 *   calculated: boolean,
 *   manual: boolean,
 *   imported: boolean,
 *   diagnostic: string|null,
 * }}
 */
export function classifyCollectionPerformanceSource(source) {
  const raw = typeof source === 'string' ? source : null;

  if (raw == null || raw === '') {
    return pack('unavailable', raw, {
      known: false,
      diagnostic: 'Missing collection performance source',
    });
  }

  if (EXPLICIT_REFERENCE.has(raw)) {
    // Explicit Stock / Gold-max modes are never Auto tallies; treat safely.
    return pack('unavailable', raw, {
      known: true,
      diagnostic: `Explicit reference mode is not an Auto performance tally: ${raw}`,
    });
  }

  switch (raw) {
    case 'verified':
      return pack('verified', raw, {
        independentlyVerified: true,
      });
    case 'installed_calculation':
      return pack('installed_calculation', raw, {calculated: true});
    case 'reference_endpoint':
      return pack('reference_endpoint', raw, {calculated: true});
    case 'saved_build_calculated':
      return pack('saved_build_calculated', raw, {calculated: true});
    case 'saved_build_estimated':
      return pack('saved_build_estimated', raw, {calculated: true, estimated: true});
    case 'saved_build_evo_calculated':
      return pack('saved_build_evo_calculated', raw, {calculated: true});
    case 'reference_estimate':
      return pack('reference_estimate', raw, {estimated: true});
    case 'manual':
      return pack('manual', raw, {manual: true});
    case 'tracker':
      return pack('tracker', raw, {imported: true});
    case 'mixed':
      return pack('mixed', raw, {calculated: true});
    case 'unavailable':
      return pack('unavailable', raw, {});
    default:
      return pack('unavailable', raw, {
        known: false,
        diagnostic: `Unknown collection performance source: ${raw}`,
      });
  }
}

function pack(category, source, {
  known = true,
  independentlyVerified = false,
  estimated = false,
  calculated = false,
  manual = false,
  imported = false,
  diagnostic = null,
} = {}) {
  return {
    category,
    source,
    known,
    independentlyVerified,
    estimated,
    calculated,
    manual,
    imported,
    diagnostic,
  };
}

/**
 * True when Collection should show the Unverified disclosure chip.
 * Unavailable / explicit Stock·Gold-max references stay quiet; verified stays verified.
 * All calculated, estimated, manual, mixed, and tracker channels disclose as unverified.
 */
export function collectionSourceIsUnverified(source) {
  const classified = classifyCollectionPerformanceSource(source);
  if (classified.independentlyVerified) return false;
  if (classified.category === 'unavailable') return false;
  if (EXPLICIT_REFERENCE.has(classified.source || '')) return false;
  return UNVERIFIED.has(classified.category);
}

export function performanceCategoryLabel(category) {
  switch (category) {
    case 'verified':
      return 'Verified in-game';
    case 'installed_calculation':
      return 'Installed-configuration calculation';
    case 'reference_endpoint':
      return 'Exact reference endpoint';
    case 'saved_build_calculated':
      return 'Saved-build calculated';
    case 'saved_build_estimated':
      return 'Saved-build estimated';
    case 'saved_build_evo_calculated':
      return 'Saved-build EVO calculated';
    case 'reference_estimate':
      return 'Reference-profile estimate';
    case 'manual':
      return 'Manual entry';
    case 'tracker':
      return 'Tracker';
    case 'mixed':
      return 'Mixed evidence';
    case 'unavailable':
      return 'Unavailable';
    default: {
      const unknown = category;
      return `Unrecognized (${String(unknown)})`;
    }
  }
}

export function performanceCategoryHint(category) {
  switch (category) {
    case 'verified':
      return 'Complete stats you confirmed against the game.';
    case 'installed_calculation':
      return 'Known installed parts with validated upgrade effects. Not an in-game check.';
    case 'reference_endpoint':
      return 'Recorded parts match a published profile. Not an in-game check.';
    case 'saved_build_calculated':
      return 'Derived from the saved Custom Build configuration. Not independently verified in-game.';
    case 'saved_build_estimated':
      return 'Planning estimates between published endpoints for the saved build. Not exact per-EIP effects.';
    case 'saved_build_evo_calculated':
      return 'Derived from the saved EVO Tuned configuration. Not independently verified in-game. Cross-workspace Auto stays gated until Stage D.';
    case 'reference_estimate':
      return 'Reference profile while installed parts are unknown.';
    case 'manual':
      return 'Operator-entered manual performance for the current configuration. Not an observation attestation.';
    case 'tracker':
      return 'Values displayed by the tracker, without rank. Unverified.';
    case 'mixed':
      return 'Per-metric evidence from more than one channel. Not independently verified.';
    case 'unavailable':
      return 'No honest source yet.';
    default:
      return 'Unrecognized performance category — counted as unavailable for safety.';
  }
}
