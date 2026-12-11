/**
 * Shared Collection display-mode evidence resolver.
 * Auto preference order (approved, PR #31):
 *   1. compatible verified current observation (complete)
 *   2. supported installed-configuration calculation
 *   3. package-consistent exact reference endpoint (confirmation status disclosed)
 *   4. revision-aligned tracker observation
 *   5. reference-profile estimate (unknown installed configuration disclosed)
 *   6. unavailable
 * Candidates are classified by configuration-evidence.js. An empty-parts candidate is only ever
 * a reference-profile estimate, so Auto ranks it below tracker; explicit Calculated still shows it.
 * Calculation evidence, configuration completeness, confirmation provenance, verification, and
 * freshness stay independent axes on the resolution.
 * Stock and Gold-max are explicit reference modes and are never Auto fill-ins.
 * One source per result — stat fields are never mixed across candidate, tracker,
 * verified, or reference.
 *
 * Compare still treats calculated candidates as revision-aligned only. The shared
 * revision and reference helpers live here so that check is not forked; Collection
 * adds the catalog release check via compatibleQuickCandidate.
 */
import {actual, metrics} from './model.js';
import {preview} from './quick-config.js';
import {candidateFields} from './display-capture.js';
import {EVIDENCE_CLASSES, classifyCandidateEvidence, evidenceLabel, COMPLETENESS} from './configuration-evidence.js';

export const COLLECTION_DISPLAY_MODES = ['Auto', 'Calculated', 'Tracker', 'Verified', 'Stock', 'Gold-max'];
export const COLLECTION_MODE_PREF_KEY = 'garageledger.ui.collectionMode.v1';

/** UI preference only. Never written into a workspace snapshot. */
export function readCollectionMode(storage) {
  try {
    const value = storage?.getItem?.(COLLECTION_MODE_PREF_KEY);
    if (COLLECTION_DISPLAY_MODES.includes(value)) return value;
  } catch {
    /* preference is optional */
  }
  return 'Auto';
}

export function writeCollectionMode(mode, storage) {
  const next = COLLECTION_DISPLAY_MODES.includes(mode) ? mode : 'Auto';
  try {
    storage?.setItem?.(COLLECTION_MODE_PREF_KEY, next);
  } catch {
    /* preference is optional */
  }
  return next;
}

const STAT_KEYS = metrics.map(([key]) => key);

export function revisionAlignedQuickCandidate(car) {
  const qc = car.quickCandidate;
  if (!qc || qc.revision !== car.revision) return null;
  return qc;
}

/**
 * Exact release match, or narrow conflict-free equivalence:
 * qc.release equals exactly one source_releases[].release_id, calculation is not
 * blocked, and the merged ref carries no conflicts. Never rewrites qc.release /
 * never presents ASEC stamps as merged-strict results.
 */
export function releaseCompatible(qc, ref) {
  if (!qc) return false;
  const releaseId = ref?.release_id ?? null;
  // Exact equality includes both-null (legacy) and identical strings.
  if (qc.release === releaseId) return true;
  if (typeof qc.release !== 'string') return false;
  if (!ref) return false;
  if (ref.raw?.calculation_blocked) return false;
  const conflicts = ref.raw?.conflicts;
  if (Array.isArray(conflicts) && conflicts.length > 0) return false;
  const sources = ref.raw?.source_releases;
  if (!Array.isArray(sources) || sources.length === 0) return false;
  const hits = sources.filter((s) => s && s.release_id === qc.release);
  return hits.length === 1;
}

/** Audit rule: revision-aligned qc with compatible release against the active catalog ref. */
export function compatibleQuickCandidate(car, catalog) {
  const qc = revisionAlignedQuickCandidate(car);
  if (!qc) return null;
  const ref = catalog?.[car.raw?.carId];
  if (!releaseCompatible(qc, ref)) return null;
  return qc;
}

export function calculatedStatFields(qc) {
  return {
    rank: qc?.performanceOnly ? null : (qc?.stats?.rank ?? null),
    top_speed_mph: qc?.stats?.top_speed_mph ?? null,
    acceleration: qc?.stats?.acceleration ?? null,
    handling: qc?.stats?.handling ?? null,
    nitro: qc?.stats?.nitro ?? null,
  };
}

export function verifiedObservationSide(car) {
  const cur = actual(car);
  if (!cur) return {stats: null, basis: 'missing_verified_current', complete: false};
  const complete = metrics.every(([key]) => typeof cur[key] === 'number');
  return {
    stats: Object.fromEntries(metrics.map(([key]) => [key, cur[key] ?? null])),
    basis: 'verified_current',
    complete,
    provenance: cur.metricSources || cur.source || 'manual_observation',
  };
}

export function referenceSide(car, catalog, kind) {
  const ref = catalog?.[car.raw.carId];
  if (kind === 'stock') {
    if (!ref) return {stats: null, basis: 'missing_reference', complete: false};
    const result = preview(car, ref, 0, {});
    const complete = metrics.every(([key]) => typeof result.stats?.[key] === 'number');
    return {stats: result.stats, basis: 'stock_reference', complete, fieldStatus: result.fieldStatus};
  }
  if (kind === 'gold_max') {
    const max = ref?.max_stars ?? car.maxStars;
    if (!ref || !Number.isInteger(max)) {
      return {stats: null, basis: 'missing_gold_max_reference', complete: false};
    }
    const result = preview(car, ref, max, {});
    const complete = metrics.every(([key]) => typeof result.stats?.[key] === 'number');
    return {stats: result.stats, basis: 'gold_max_reference', complete, fieldStatus: result.fieldStatus};
  }
  const unknown = kind;
  throw new Error('Unknown reference kind: ' + unknown);
}

function pickStats(partial) {
  return Object.fromEntries(STAT_KEYS.map((key) => [key, partial?.[key] ?? null]));
}

function isIncomplete(stats) {
  return !stats || !STAT_KEYS.every((key) => typeof stats[key] === 'number');
}

function trackerIsStale(car) {
  const capture = car?.displayCapture;
  if (!capture) return false;
  return capture.revision !== car.revision;
}

function pack(car, resolution) {
  return {
    ...resolution,
    manualRank: car?.raw?.manualRank ?? null,
    staleTracker: trackerIsStale(car),
  };
}

function unavailable(car) {
  return pack(car, {
    source: 'unavailable',
    stats: null,
    label: 'Unavailable',
    provenance: null,
    incomplete: true,
  });
}

/** Candidate classes Auto may show, tried at separate ranks. */
const INSTALLED_CLASSES = [EVIDENCE_CLASSES.INSTALLED_CONFIGURATION_CALCULATION];
const EXACT_CLASSES = [EVIDENCE_CLASSES.EXACT_REFERENCE_ENDPOINT];
const ESTIMATE_CLASSES = [EVIDENCE_CLASSES.REFERENCE_PROFILE_ESTIMATE];
const SHOWABLE_CLASSES = [...INSTALLED_CLASSES, ...EXACT_CLASSES, ...ESTIMATE_CLASSES];

/** Revision- and release-compatible candidate plus its read-time evidence classification. */
function classifiedCandidate(car, catalog) {
  const qc = compatibleQuickCandidate(car, catalog);
  if (!qc) return null;
  return {qc, evidence: classifyCandidateEvidence(car, catalog?.[car.raw?.carId])};
}

function estimateDisclosure(completeness) {
  return completeness === COMPLETENESS.PARTIAL
    ? 'Installed configuration incomplete'
    : 'Installed configuration unknown';
}

function candidateKind(evidenceClass, completeness) {
  switch (evidenceClass) {
    case EVIDENCE_CLASSES.EXACT_REFERENCE_ENDPOINT:
      return {source: 'reference_endpoint', provenance: 'exact_reference_endpoint', disclosure: null};
    case EVIDENCE_CLASSES.INSTALLED_CONFIGURATION_CALCULATION:
      return {source: 'installed_calculation', provenance: 'installed_configuration_calculation', disclosure: null};
    case EVIDENCE_CLASSES.REFERENCE_PROFILE_ESTIMATE:
      return {
        source: 'reference_estimate',
        provenance: 'reference_profile_estimate',
        disclosure: estimateDisclosure(completeness),
      };
    case EVIDENCE_CLASSES.TRACKER_OBSERVATION:
    case EVIDENCE_CLASSES.UNSUPPORTED:
    case null:
      return null;
    default: {
      const unknown = evidenceClass;
      throw new Error('Unknown evidence class: ' + unknown);
    }
  }
}

function fromCandidate(car, candidate, classes) {
  if (!candidate) return null;
  const {qc, evidence} = candidate;
  const evidenceClass = evidence.calculationEvidence;
  if (!classes.includes(evidenceClass)) return null;
  const kind = candidateKind(evidenceClass, evidence.configurationCompleteness);
  if (!kind) return null;
  const stats = pickStats(calculatedStatFields(qc));
  return pack(car, {
    source: kind.source,
    stats,
    label: evidenceLabel(evidenceClass),
    provenance: qc.performanceOnly
      ? `${kind.provenance}_unverified_performance_only_manual_rank_preserved`
      : `${kind.provenance}_unverified`,
    incomplete: isIncomplete(stats),
    evidence: describeEvidence(evidence),
    confirmation: evidence.confirmationProvenance,
    disclosure: kind.disclosure,
  });
}

function describeEvidence(evidence) {
  return {
    class: evidence.calculationEvidence,
    completeness: evidence.configurationCompleteness,
    endpoint: evidence.endpoint,
    endpointProfile: evidence.endpointProfile,
    installedAuthorized: evidence.installedAuthorized,
    reasons: evidence.reasons,
  };
}

/** Explicit Calculated mode: an unsupported candidate has no honest numbers, but says why. */
function unsupportedCandidate(car, candidate) {
  const evidence = candidate?.evidence;
  if (evidence?.calculationEvidence !== EVIDENCE_CLASSES.UNSUPPORTED) return null;
  return pack(car, {
    source: 'unavailable',
    stats: null,
    label: evidenceLabel(EVIDENCE_CLASSES.UNSUPPORTED),
    provenance: 'unsupported_configuration',
    incomplete: true,
    evidence: describeEvidence(evidence),
    confirmation: evidence.confirmationProvenance,
    disclosure: null,
  });
}

function fromTracker(car, catalog) {
  const fields = candidateFields(car, {catalog});
  if (!fields) return null;
  const stats = pickStats({
    rank: null,
    top_speed_mph: fields.top_speed_mph,
    acceleration: fields.acceleration,
    handling: fields.handling,
    nitro: fields.nitro,
  });
  return pack(car, {
    source: 'tracker',
    stats,
    label: 'Tracker',
    provenance: 'tracker_displayed_unverified',
    incomplete: isIncomplete(stats),
    speed_resolution: fields.speed_resolution ?? null,
  });
}

function fromVerified(car, {requireComplete = false} = {}) {
  const side = verifiedObservationSide(car);
  if (!side.stats) return null;
  if (requireComplete && !side.complete) return null;
  const stats = pickStats(side.stats);
  return pack(car, {
    source: 'verified',
    stats,
    label: 'Verified',
    provenance: side.provenance,
    incomplete: isIncomplete(stats),
  });
}

function fromReference(car, catalog, kind) {
  const side = referenceSide(car, catalog, kind);
  if (!side.stats || STAT_KEYS.every((key) => side.stats[key] == null)) return null;
  const stats = pickStats(side.stats);
  return pack(car, {
    source: kind === 'stock' ? 'reference_stock' : 'reference_gold_max',
    stats,
    label: 'Reference',
    provenance: side.basis,
    incomplete: isIncomplete(stats),
  });
}

export function resolveCollectionStats(car, {mode, catalog} = {}) {
  switch (mode) {
    case 'Auto': {
      const candidate = classifiedCandidate(car, catalog);
      return fromVerified(car, {requireComplete: true})
        || fromCandidate(car, candidate, INSTALLED_CLASSES)
        || fromCandidate(car, candidate, EXACT_CLASSES)
        || fromTracker(car, catalog)
        || fromCandidate(car, candidate, ESTIMATE_CLASSES)
        || unavailable(car);
    }
    case 'Calculated': {
      const candidate = classifiedCandidate(car, catalog);
      return fromCandidate(car, candidate, SHOWABLE_CLASSES)
        || unsupportedCandidate(car, candidate)
        || unavailable(car);
    }
    case 'Tracker':
      return fromTracker(car, catalog) || unavailable(car);
    case 'Verified':
      return fromVerified(car) || unavailable(car);
    case 'Stock':
      return fromReference(car, catalog, 'stock') || unavailable(car);
    case 'Gold-max':
      return fromReference(car, catalog, 'gold_max') || unavailable(car);
    default: {
      const unknown = mode;
      throw new Error('Unknown collection display mode: ' + unknown);
    }
  }
}
