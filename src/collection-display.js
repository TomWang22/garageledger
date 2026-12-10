/**
 * Shared Collection display-mode evidence resolver.
 * Auto: release-compatible calculated → revision-aligned tracker → unavailable.
 * Stock and Gold-max are explicit reference modes and are never Auto fill-ins.
 * One source per result — stat fields are never mixed across calculated, tracker,
 * verified, or reference.
 *
 * Compare still treats calculated candidates as revision-aligned only. The shared
 * revision and reference helpers live here so that check is not forked; Collection
 * adds the catalog release check via compatibleQuickCandidate.
 */
import {actual, metrics} from './model.js';
import {preview} from './quick-config.js';
import {candidateFields} from './display-capture.js';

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

function fromCalculated(car, catalog) {
  const qc = compatibleQuickCandidate(car, catalog);
  if (!qc) return null;
  const stats = pickStats(calculatedStatFields(qc));
  return pack(car, {
    source: 'calculated',
    stats,
    label: 'Calculated',
    provenance: qc.performanceOnly
      ? 'calculated_candidate_performance_only_manual_rank_preserved'
      : 'calculated_candidate_unverified',
    incomplete: isIncomplete(stats),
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

function fromVerified(car) {
  const side = verifiedObservationSide(car);
  if (!side.stats) return null;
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
    case 'Auto':
      return fromCalculated(car, catalog) || fromTracker(car, catalog) || unavailable(car);
    case 'Calculated':
      return fromCalculated(car, catalog) || unavailable(car);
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
