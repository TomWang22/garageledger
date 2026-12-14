/**
 * Pure configuration-evidence classifier.
 *
 * Five axes stay independent and are never collapsed into one flag:
 *   - calculation evidence      (what the stored candidate stats actually are)
 *   - configuration completeness (what is recorded about installed parts)
 *   - confirmation provenance    (unconfirmed / acceptance tooling pending / operator)
 *   - performance verification   (owned by the verified-current path, not this module)
 *   - candidate freshness        (revision alignment; release gating stays in collection-display)
 *
 * An Exact Reference Endpoint means recorded parts are fully known AND package-consistent with
 * a published endpoint. It does not mean operator-confirmed or verified in-game.
 * Empty or unknown parts can never yield an installed-configuration claim — only an estimate.
 */
import {CONFIRMATION_STATUSES, confirmationStatus} from './confirmation-provenance.js';
import {maxPartsFromReference} from './gold-max-config.js';
import {noEipPartsFromReference} from './no-eip-config.js';
import {epicCapBlockReason, knownEpicCapsAt} from './owned-star-slot-limits.js';
import {compatiblePackageParts} from './schedule-parts.js';
import {partsThroughProfile} from './selected-profile-config.js';
import {STOCK_PART_KINDS, STOCK_PART_METRICS, emptyStockParts} from './stock-config.js';

export {CONFIRMATION_STATUSES};

export const EVIDENCE_CLASSES = Object.freeze({
  EXACT_REFERENCE_ENDPOINT: 'exact_reference_endpoint',
  INSTALLED_CONFIGURATION_CALCULATION: 'installed_configuration_calculation',
  REFERENCE_PROFILE_ESTIMATE: 'reference_profile_estimate',
  TRACKER_OBSERVATION: 'tracker_observation',
  UNSUPPORTED: 'unsupported',
});

export const COMPLETENESS = Object.freeze({
  UNKNOWN: 'unknown',
  PARTIAL: 'partial',
  COMPLETE: 'complete',
});

export const ENDPOINT_KINDS = ['stock', 'star_profile', 'no_eip', 'gold_max'];

const METHOD_DIRECT = 'direct_endpoint';
const METHOD_MINUS_EFFECTS = 'profile_endpoint_minus_validated_effects';

export function evidenceLabel(evidenceClass) {
  switch (evidenceClass) {
    case EVIDENCE_CLASSES.EXACT_REFERENCE_ENDPOINT:
      return 'Exact reference endpoint';
    case EVIDENCE_CLASSES.INSTALLED_CONFIGURATION_CALCULATION:
      return 'Installed-configuration calculation';
    case EVIDENCE_CLASSES.REFERENCE_PROFILE_ESTIMATE:
      return 'Reference-profile estimate';
    case EVIDENCE_CLASSES.TRACKER_OBSERVATION:
      return 'Tracker';
    case EVIDENCE_CLASSES.UNSUPPORTED:
      return 'Unsupported configuration';
    default: {
      const unknown = evidenceClass;
      throw new Error('Unknown evidence class: ' + unknown);
    }
  }
}

const known = (value) => Number.isInteger(value) && value >= 0;
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function maxStarsOf(reference) {
  const max = reference?.max_stars ?? reference?.raw?.max_stars;
  return Number.isInteger(max) ? max : null;
}

function starProfileOf(reference, profile) {
  const profiles = reference?.raw?.star_profiles || reference?.star_profiles || {};
  return profiles[profile] || profiles[String(profile)] || null;
}

/**
 * unknown: no installed field is recorded (null/absent parts, {} or every field null).
 * complete: all 16 stage/common/rare/epic fields are known non-negative integers (0 counts).
 * partial: anything in between.
 */
export function partsCompleteness(parts) {
  if (!isObject(parts)) return COMPLETENESS.UNKNOWN;
  let recorded = 0;
  for (const metric of STOCK_PART_METRICS) {
    const row = parts[metric];
    if (!isObject(row)) continue;
    for (const kind of STOCK_PART_KINDS) {
      if (known(row[kind])) recorded++;
    }
  }
  if (recorded === 0) return COMPLETENESS.UNKNOWN;
  return recorded === STOCK_PART_METRICS.length * STOCK_PART_KINDS.length
    ? COMPLETENESS.COMPLETE
    : COMPLETENESS.PARTIAL;
}

function expectedPackage(reference, endpointKind, profile) {
  switch (endpointKind) {
    case 'stock':
      return emptyStockParts();
    case 'star_profile':
      if (!Number.isInteger(profile) || profile < 1 || !starProfileOf(reference, profile)) return null;
      if (epicCapBlockReason(reference, profile)) return null;
      return compatiblePackageParts(reference, profile, 'all_installed')?.parts ?? null;
    case 'no_eip':
      if (!Number.isInteger(profile) || profile !== maxStarsOf(reference)) return null;
      if (!(reference?.no_eip_stats || reference?.raw?.no_eip_stats)) return null;
      return noEipPartsFromReference(reference);
    case 'gold_max':
      if (!Number.isInteger(profile) || profile !== maxStarsOf(reference)) return null;
      if (!starProfileOf(reference, profile)) return null;
      return maxPartsFromReference(reference);
    default: {
      const unknown = endpointKind;
      throw new Error('Unknown endpoint kind: ' + unknown);
    }
  }
}

function sameFields(parts, expected) {
  return STOCK_PART_METRICS.every((metric) => STOCK_PART_KINDS.every(
    (kind) => known(expected[metric]?.[kind]) && parts[metric]?.[kind] === expected[metric][kind],
  ));
}

/**
 * True only when every stage, common, rare, and epic field is recorded and equals the
 * published endpoint package. Unknown fields never match; explicit zeros do.
 */
export function packageMatchesEndpoint(parts, reference, endpointKind, profile) {
  const expected = expectedPackage(reference, endpointKind, profile);
  if (!expected) return false;
  if (partsCompleteness(parts) !== COMPLETENESS.COMPLETE) return false;
  return sameFields(parts, expected);
}

function endpointFromProvenance(entry) {
  const endpoint = entry?.endpoint;
  if (endpoint === 'stock') return {kind: 'stock', profile: 0};
  if (endpoint === 'no_eip') return {kind: 'no_eip', profile: null};
  const match = typeof endpoint === 'string' ? /^star_profile_(\d+)$/.exec(endpoint) : null;
  if (match) return {kind: 'star_profile', profile: Number(match[1])};
  return null;
}

/** What the stored candidate says it is: its stamped calculation method and endpoint. */
function candidateOrigin(qc, reference) {
  const entries = Array.isArray(qc?.provenance) ? qc.provenance : [];
  const direct = entries.find((entry) => entry?.method === METHOD_DIRECT);
  if (direct) {
    const endpoint = endpointFromProvenance(direct);
    if (!endpoint) return {method: null, endpoint: null};
    const profile = endpoint.kind === 'no_eip'
      ? (Number.isInteger(qc.profile) ? qc.profile : maxStarsOf(reference))
      : endpoint.profile;
    return {method: METHOD_DIRECT, endpoint: {kind: endpoint.kind, profile}};
  }
  const minus = entries.find((entry) => entry?.method === METHOD_MINUS_EFFECTS);
  if (minus) {
    const endpoint = endpointFromProvenance(minus);
    return {method: METHOD_MINUS_EFFECTS, endpoint: endpoint ? {kind: endpoint.kind, profile: endpoint.profile} : null};
  }
  return {method: null, endpoint: null};
}

function epicLimits(reference, profile) {
  return knownEpicCapsAt(reference, profile);
}

/** Reasons an installed-configuration calculation is NOT supported; empty means supported. */
function installedCalculationFailures(car, reference, qc) {
  const profile = qc.profile;
  if (!Number.isInteger(profile) || profile < 1) return ['candidate_profile_invalid'];
  const missing = isObject(qc.missing) ? qc.missing : null;
  const limits = epicLimits(reference, profile);
  const full = partsThroughProfile(reference, profile, 'all_installed');
  if (!missing || !limits || !full) return ['reference_schedule_insufficient'];
  const failures = [];
  const hasMissing = STOCK_PART_METRICS.some((metric) => (missing[metric] ?? 0) > 0);
  if (!hasMissing) failures.push('candidate_has_no_missing_epics');
  for (const metric of STOCK_PART_METRICS) {
    const gap = missing[metric] ?? 0;
    if (!known(gap) || gap > limits[metric]) return ['candidate_missing_invalid'];
    for (const kind of STOCK_PART_KINDS) {
      const expected = kind === 'epic' ? limits[metric] - gap : full[metric][kind];
      if (car.parts?.[metric]?.[kind] !== expected) {
        failures.push('installed_parts_disagree_with_candidate');
        return failures;
      }
    }
  }
  const effects = reference?.raw?.epic_effects || reference?.epic_effects || {};
  const rankStored = !qc.performanceOnly && qc.stats?.rank != null;
  for (const metric of STOCK_PART_METRICS) {
    if ((missing[metric] ?? 0) === 0) continue;
    const effect = effects[metric];
    if (effect?.stat_validated !== true || (rankStored && effect?.rank_validated !== true)) {
      failures.push('effects_not_validated');
      break;
    }
  }
  return failures;
}

function evidenceResult(car, base) {
  return {
    calculationEvidence: null,
    configurationCompleteness: partsCompleteness(car?.parts),
    confirmationProvenance: confirmationStatus(car?.configurationConfirmation?.kind),
    candidateFreshness: {revisionAligned: false, candidateRevision: null, carRevision: car?.revision ?? null, notes: []},
    endpoint: null,
    endpointProfile: null,
    installedAuthorized: false,
    reasons: [],
    ...base,
  };
}

/**
 * Classify the car's stored quickCandidate. Revision alignment is the only freshness check here;
 * release compatibility is gated by the caller before any candidate is shown.
 */
export function classifyCandidateEvidence(car, reference) {
  const qc = car?.quickCandidate;
  if (!qc) {
    return evidenceResult(car, {reasons: ['no_candidate']});
  }
  const aligned = qc.revision === car.revision;
  const freshness = {
    revisionAligned: aligned,
    candidateRevision: qc.revision ?? null,
    carRevision: car.revision ?? null,
    notes: aligned ? [] : ['candidate_revision_stale'],
  };
  if (!aligned) {
    return evidenceResult(car, {candidateFreshness: freshness, reasons: ['candidate_not_revision_aligned']});
  }

  const completeness = partsCompleteness(car.parts);
  const origin = candidateOrigin(qc, reference);
  const base = {
    candidateFreshness: freshness,
    configurationCompleteness: completeness,
    endpoint: origin.endpoint?.kind ?? null,
    endpointProfile: origin.endpoint?.profile ?? null,
  };

  if (car.raw?.evo || car.raw?.oc) {
    return evidenceResult(car, {
      ...base,
      calculationEvidence: EVIDENCE_CLASSES.UNSUPPORTED,
      reasons: ['modifier_configuration'],
    });
  }

  if (completeness !== COMPLETENESS.COMPLETE) {
    const reasons = [completeness === COMPLETENESS.UNKNOWN ? 'installed_configuration_unknown' : 'installed_configuration_incomplete'];
    if (car.raw?.noEip) reasons.push('no_eip_flag_without_recorded_parts');
    return evidenceResult(car, {
      ...base,
      calculationEvidence: EVIDENCE_CLASSES.REFERENCE_PROFILE_ESTIMATE,
      reasons,
    });
  }

  if (origin.method === METHOD_DIRECT && origin.endpoint) {
    const {kind, profile} = origin.endpoint;
    if (packageMatchesEndpoint(car.parts, reference, kind, profile)) {
      return evidenceResult(car, {
        ...base,
        calculationEvidence: EVIDENCE_CLASSES.EXACT_REFERENCE_ENDPOINT,
        installedAuthorized: true,
        reasons: ['package_consistent_with_endpoint'],
      });
    }
    return evidenceResult(car, {
      ...base,
      calculationEvidence: EVIDENCE_CLASSES.UNSUPPORTED,
      reasons: ['package_inconsistent_with_endpoint'],
    });
  }

  if (origin.method === METHOD_MINUS_EFFECTS) {
    const failures = installedCalculationFailures(car, reference, qc);
    if (failures.length === 0) {
      return evidenceResult(car, {
        ...base,
        calculationEvidence: EVIDENCE_CLASSES.INSTALLED_CONFIGURATION_CALCULATION,
        installedAuthorized: true,
        reasons: ['known_parts_with_validated_effects'],
      });
    }
    return evidenceResult(car, {...base, calculationEvidence: EVIDENCE_CLASSES.UNSUPPORTED, reasons: failures});
  }

  return evidenceResult(car, {
    ...base,
    calculationEvidence: EVIDENCE_CLASSES.UNSUPPORTED,
    reasons: ['candidate_method_unrecognized'],
  });
}
