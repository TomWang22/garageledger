/**
 * Shared Collection display-mode evidence resolver.
 * Auto preference order (PR #31 + PR #58 saved-build):
 *   1. compatible verified current observation (complete)
 *   2. per-metric: config-compatible manual_performance → saved-build calc/estimate
 *      → legacy installed/exact quickCandidate → revision-aligned tracker → unavailable
 *   3. legacy reference-profile estimate only when no per-metric saved-build/tracker fill
 * Explicit Calculated uses saved-build only (never silent import/manual substitution).
 * Explicit Tracker / Verified / Stock / Gold-max remain single-source modes.
 * Per-metric unavailable must not blank other supported metrics.
 * Stock and Gold-max are never Auto fill-ins.
 *
 * Compare/Collection share revision helpers; Collection adds catalog release checks via
 * compatibleQuickCandidate for the legacy candidate path.
 */
import {actual, metrics} from './model.js';
import {candidateFields} from './display-capture.js';
import {EVIDENCE_CLASSES, classifyCandidateEvidence, evidenceLabel, COMPLETENESS} from './configuration-evidence.js';
import {evoActiveOnCar, resolveSavedBuildForWorkspace} from './saved-build-resolution.js';
import {readManualPerformance} from './performance-source.js';
import {EVO_PRODUCT_GATE} from './evo-product-gate.js';
import {evoReasonLabel} from './evo-reasons.js';
import {
  endpointDisagreementDisclosure,
  providerSelectionDisclosure,
  readGoldMaxReferenceMetrics,
  readPublishedEndpointMetrics,
} from './published-endpoint-metrics.js';
import {resolveEffectiveEndpointProvider} from './standard-endpoint-preference.js';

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

function publishedFieldStatus(stats) {
  return Object.fromEntries(metrics.map(([key]) => [key, typeof stats?.[key] === 'number' ? 'resolved' : 'unknown']));
}

export function referenceSide(car, catalog, kind, {workspaceEndpointPref = null} = {}) {
  const ref = catalog?.[car.raw.carId];
  const selectedProvider = resolveEffectiveEndpointProvider(car, workspaceEndpointPref).selectedProvider;
  if (kind === 'stock') {
    if (!ref) return {stats: null, basis: 'missing_reference', complete: false};
    const read = readPublishedEndpointMetrics(ref, {endpoint: 'stock', selectedProvider});
    const complete = metrics.every(([key]) => typeof read.stats?.[key] === 'number');
    return {
      stats: read.stats,
      basis: 'stock_reference',
      complete,
      fieldStatus: publishedFieldStatus(read.stats),
      providerSelection: read.providerSelection,
      endpointDisagreement: read.endpointDisagreement,
    };
  }
  if (kind === 'gold_max') {
    if (!ref) return {stats: null, basis: 'missing_gold_max_reference', complete: false};
    const read = readGoldMaxReferenceMetrics(ref, {selectedProvider});
    if (!read.ok) return {stats: null, basis: 'missing_gold_max_reference', complete: false};
    const complete = metrics.every(([key]) => typeof read.stats?.[key] === 'number');
    return {
      stats: read.stats,
      basis: 'gold_max_reference',
      complete,
      fieldStatus: publishedFieldStatus(read.stats),
      providerSelection: read.providerSelection,
      endpointDisagreement: read.endpointDisagreement,
    };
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

function fromReference(car, catalog, kind, {workspaceEndpointPref = null} = {}) {
  const side = referenceSide(car, catalog, kind, {workspaceEndpointPref});
  if (!side.stats || STAT_KEYS.every((key) => side.stats[key] == null)) return null;
  const stats = pickStats(side.stats);
  const endpointNote = [
    providerSelectionDisclosure(side.providerSelection),
    endpointDisagreementDisclosure(side.endpointDisagreement),
  ].filter(Boolean).join(' ');
  return pack(car, {
    source: kind === 'stock' ? 'reference_stock' : 'reference_gold_max',
    stats,
    label: 'Reference',
    provenance: side.basis,
    incomplete: isIncomplete(stats),
    providerSelection: side.providerSelection ?? null,
    disclosure: endpointNote || null,
  });
}

/** Manual channel is Auto-eligible only when stamped for the current configuration revision. */
export function manualPerformanceCompatible(car) {
  const revision = car?.raw?.manual_performance?.configuration_revision;
  return Number.isInteger(revision) && revision === car?.revision;
}

function savedBuildOptions({
  estimateEnabled = false,
  surface = 'collection',
  evoGate = EVO_PRODUCT_GATE,
  workspaceEndpointPref = null,
} = {}) {
  return {
    estimateEnabled: estimateEnabled === true,
    surface,
    gate: evoGate,
    workspaceEndpointPref,
  };
}

const EVO_SOURCE = 'saved_build_evo_calculated';

function evoWithheld(saved) {
  return saved?.evo?.active === true && saved.evo.available !== true;
}

/** Player-facing note when an active EVO Tuned configuration has no calculable result. */
export function evoWithheldDisclosure(saved) {
  if (!evoWithheld(saved)) return null;
  return `EVO Tuned withheld — ${evoReasonLabel(saved.evo.reason ?? saved.unsupportedReasons?.[0])}.`;
}

function providerLabel(provider) {
  switch (provider) {
    case 'asec':
      return 'ASEC';
    case 'a9garage':
      return 'A9Garage';
    default:
      return 'EVO reference';
  }
}

function evoTunedDisclosure(saved) {
  if (saved?.evo?.available !== true) return null;
  const baseline = saved.evo.baseline?.rank;
  const provenance = saved.evo.provenance;
  const source = `EVO Tuned · ${providerLabel(provenance?.provider)}${provenance?.version ? ` @ ${provenance.version}` : ''}`;
  return Number.isFinite(baseline)
    ? `${source} · original gold-max rank ${baseline.toLocaleString('en-US')} (reference)`
    : source;
}

function fromSavedBuild(car, catalog, {explicit = false, ...options} = {}) {
  const saved = resolveSavedBuildForWorkspace(car, catalog, savedBuildOptions(options));
  if (!saved?.ok) {
    if (!explicit) return null;
    const withheld = evoWithheld(saved);
    return pack(car, {
      source: 'unavailable',
      stats: null,
      label: withheld
        ? 'EVO Tuned withheld'
        : (saved?.unsupportedReasons?.length ? 'Unsupported configuration' : 'Unavailable'),
      provenance: withheld ? 'saved_build_evo_withheld' : 'saved_build_unsupported',
      incomplete: true,
      savedBuild: saved,
      metricBases: null,
      estimatedMetrics: null,
      disclosure: evoWithheldDisclosure(saved),
    });
  }
  const stats = {
    rank: saved.rank?.value ?? null,
    top_speed_mph: saved.metrics.top_speed_mph.value,
    acceleration: saved.metrics.acceleration.value,
    handling: saved.metrics.handling.value,
    nitro: saved.metrics.nitro.value,
  };
  const metricBases = Object.fromEntries(STAT_KEYS.map((key) => {
    if (key === 'rank') {
      return [key, saved.rank ? saved.rank.basis : 'unavailable'];
    }
    return [key, saved.metrics[key]?.basis ?? 'unavailable'];
  }));
  const estimatedMetrics = Object.fromEntries(
    ['top_speed_mph', 'acceleration', 'handling', 'nitro'].map((key) => [
      key,
      saved.metrics[key]?.estimated === true,
    ]),
  );
  const anyEstimated = Object.values(estimatedMetrics).some(Boolean);
  const anyEvo = Object.values(metricBases).includes(EVO_SOURCE);
  if (anyEvo) {
    return pack(car, {
      source: EVO_SOURCE,
      stats: pickStats(stats),
      label: 'EVO calculated',
      provenance: 'saved_build_evo_calculated_unverified',
      incomplete: isIncomplete(stats),
      savedBuild: saved,
      metricBases,
      estimatedMetrics,
      disclosure: evoTunedDisclosure(saved),
    });
  }
  return pack(car, {
    source: anyEstimated ? 'saved_build_estimated' : 'saved_build_calculated',
    stats: pickStats(stats),
    label: anyEstimated ? 'Calculated (estimated)' : 'Calculated',
    provenance: anyEstimated
      ? 'saved_build_estimated_unverified'
      : 'saved_build_calculated_unverified',
    incomplete: isIncomplete(stats),
    savedBuild: saved,
    metricBases,
    estimatedMetrics,
    providerSelection: saved.providerSelection ?? null,
    disclosure: providerSelectionDisclosure(saved.providerSelection)
      || endpointDisagreementDisclosure(saved.endpointDisagreement)
      || null,
  });
}

function finiteMetric(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * Auto assembly after verified-complete is absent.
 * Legacy installed/exact quickCandidate still wins when supported (PR #31).
 * Otherwise per-metric: config-compatible manual → saved-build → tracker.
 */
function fromAutoPerMetric(car, catalog, options = {}) {
  // Active EVO Tuned: Standard-derived candidates describe the gold-max package,
  // not the tuned car, so they never stand in for a withheld EVO result.
  const evoActive = evoActiveOnCar(car);
  const candidate = evoActive ? null : classifiedCandidate(car, catalog);
  const legacyInstalled = fromCandidate(car, candidate, INSTALLED_CLASSES);
  if (legacyInstalled) return legacyInstalled;
  const legacyExact = fromCandidate(car, candidate, EXACT_CLASSES);
  if (legacyExact) return legacyExact;

  const saved = resolveSavedBuildForWorkspace(car, catalog, savedBuildOptions(options));
  const withheldDisclosure = evoWithheldDisclosure(saved);
  const tracker = fromTracker(car, catalog);
  const manualOk = manualPerformanceCompatible(car);
  const manual = manualOk ? readManualPerformance(car) : null;
  const legacy = null;

  const stats = {rank: null, top_speed_mph: null, acceleration: null, handling: null, nitro: null};
  const metricBases = {};
  const estimatedMetrics = {
    top_speed_mph: false,
    acceleration: false,
    handling: false,
    nitro: false,
  };
  let filled = 0;

  for (const key of ['top_speed_mph', 'acceleration', 'handling', 'nitro']) {
    if (manual && finiteMetric(manual[key])) {
      stats[key] = manual[key];
      metricBases[key] = 'manual_performance';
      filled += 1;
      continue;
    }
    const cell = saved?.metrics?.[key];
    if (cell && finiteMetric(cell.value)) {
      stats[key] = cell.value;
      metricBases[key] = cell.basis;
      estimatedMetrics[key] = cell.estimated === true;
      filled += 1;
      continue;
    }
    if (legacy?.stats && finiteMetric(legacy.stats[key])) {
      stats[key] = legacy.stats[key];
      metricBases[key] = legacy.source || 'installed_calculation';
      filled += 1;
      continue;
    }
    if (tracker?.stats && finiteMetric(tracker.stats[key])) {
      stats[key] = tracker.stats[key];
      metricBases[key] = 'tracker';
      filled += 1;
      continue;
    }
    metricBases[key] = 'unavailable';
  }

  if (manual && Number.isInteger(manual.rank)) {
    stats.rank = manual.rank;
    metricBases.rank = 'manual_performance';
  } else if (saved?.rank && finiteMetric(saved.rank.value)) {
    stats.rank = saved.rank.value;
    metricBases.rank = saved.rank.basis;
  } else if (legacy?.stats && Number.isInteger(legacy.stats.rank)) {
    stats.rank = legacy.stats.rank;
    metricBases.rank = legacy.source || 'installed_calculation';
  } else {
    metricBases.rank = 'unavailable';
  }

  if (filled === 0 && stats.rank == null) {
    if (withheldDisclosure) {
      return pack(car, {
        source: 'unavailable',
        stats: null,
        label: 'EVO Tuned withheld',
        provenance: 'saved_build_evo_withheld',
        incomplete: true,
        savedBuild: saved,
        disclosure: withheldDisclosure,
      });
    }
    return fromCandidate(car, candidate, ESTIMATE_CLASSES);
  }

  const bases = new Set(Object.values(metricBases).filter((b) => b && b !== 'unavailable'));
  const anyEstimated = Object.values(estimatedMetrics).some(Boolean);
  let source = 'saved_build_calculated';
  let label = 'Calculated';
  let provenance = 'saved_build_auto_unverified';
  if (bases.size === 1 && bases.has('manual_performance')) {
    source = 'manual';
    label = 'Manual';
    provenance = 'manual_performance';
  } else if (bases.size === 1 && bases.has('tracker')) {
    source = 'tracker';
    label = 'Tracker';
    provenance = 'tracker_displayed_unverified';
  } else if (anyEstimated || bases.has('saved_build_estimated')) {
    source = 'saved_build_estimated';
    label = 'Calculated (estimated)';
    provenance = 'saved_build_estimated_unverified';
  } else if (bases.has(EVO_SOURCE)) {
    source = EVO_SOURCE;
    label = 'EVO calculated';
    provenance = 'saved_build_evo_calculated_unverified';
  } else if (bases.has('saved_build_calculated') || bases.has('installed_calculation') || bases.has('reference_endpoint')) {
    source = bases.has('reference_endpoint') ? 'reference_endpoint' : 'saved_build_calculated';
    label = source === 'reference_endpoint' ? evidenceLabel(EVIDENCE_CLASSES.EXACT_REFERENCE_ENDPOINT) : 'Calculated';
    provenance = `${source}_unverified`;
  } else if (bases.has('manual_performance')) {
    source = 'mixed';
    label = 'Mixed evidence';
    provenance = 'auto_mixed_unverified';
  }

  return pack(car, {
    source,
    stats: pickStats(stats),
    label,
    provenance,
    incomplete: isIncomplete(stats),
    savedBuild: saved,
    metricBases,
    estimatedMetrics,
    disclosure: [
      bases.size > 1 ? 'Per-metric evidence; sources disclosed individually.' : null,
      source === EVO_SOURCE ? evoTunedDisclosure(saved) : withheldDisclosure,
    ].filter(Boolean).join(' ') || null,
  });
}

/**
 * @param {object} car
 * @param {{mode: string, catalog?: object, estimateEnabled?: boolean, savedBuild?: object|null,
 *   surface?: 'collection'|'compare'|'investment'|'homeAnalytics', evoGate?: object}} options
 */
export function resolveCollectionStats(car, {
  mode,
  catalog,
  estimateEnabled = false,
  savedBuild = null,
  surface = 'collection',
  evoGate = EVO_PRODUCT_GATE,
  workspaceEndpointPref = null,
} = {}) {
  const savedOptions = {estimateEnabled, surface, evoGate, workspaceEndpointPref};
  switch (mode) {
    case 'Auto': {
      const verified = fromVerified(car, {requireComplete: true});
      if (verified) return verified;
      return fromAutoPerMetric(car, catalog, savedOptions) || unavailable(car);
    }
    case 'Calculated': {
      // Explicit Calculated: saved-build only — never silent import/manual substitution.
      void savedBuild;
      const built = fromSavedBuild(car, catalog, {...savedOptions, explicit: true});
      if (built && built.source !== 'unavailable') return built;
      // Active EVO withheld: the Standard candidate is not the tuned car.
      if (built && evoActiveOnCar(car)) return built;
      // Legacy quickCandidate only when saved-build cannot resolve (older cars).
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
      return fromReference(car, catalog, 'stock', {workspaceEndpointPref}) || unavailable(car);
    case 'Gold-max':
      return fromReference(car, catalog, 'gold_max', {workspaceEndpointPref}) || unavailable(car);
    default: {
      const unknown = mode;
      throw new Error('Unknown collection display mode: ' + unknown);
    }
  }
}
