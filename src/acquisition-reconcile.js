/**
 * Unified acquisition candidate contract and non-destructive reconciliation.
 * Sources: json_import | catalog_build | screenshot_ocr | display_capture | manual | quick_config | batch
 */
import {metrics, validate} from './model.js';
import {replaceOwnershipRaw} from './blueprint-inventory.js';
import {previewJsonImport} from './onboarding.js';

export const ACQUISITION_SOURCES = [
  'json_import',
  'catalog_build',
  'screenshot_ocr',
  'display_capture',
  'manual',
  'quick_config',
  'batch',
];

export const PROVENANCE_KINDS = [
  'manual_observation',
  'game_screenshot_observation',
  'tracker_displayed_value',
  'published_reference',
  'calculated_candidate',
];

const clone = (x) => JSON.parse(JSON.stringify(x));

export function makeAcquisitionCandidate({
  carId,
  name = null,
  source,
  kind = 'calculated_candidate',
  ownedStars = null,
  upgradeProfile = null,
  missing = {},
  stats = {},
  revision = 0,
  releaseId = null,
  fieldStatus = {},
  issues = [],
  notes = null,
} = {}) {
  if (!carId) throw new Error('carId required');
  if (!ACQUISITION_SOURCES.includes(source)) throw new Error('Unknown acquisition source');
  if (!PROVENANCE_KINDS.includes(kind)) throw new Error('Unknown provenance kind');
  return {
    schema: 'garageledger-acquisition-candidate-1',
    carId,
    name,
    source,
    kind,
    ownedStars,
    upgradeProfile,
    missing: structuredClone(missing || {}),
    stats: {
      rank: stats.rank ?? null,
      top_speed_mph: stats.top_speed_mph ?? null,
      acceleration: stats.acceleration ?? null,
      handling: stats.handling ?? null,
      nitro: stats.nitro ?? null,
    },
    revision,
    releaseId,
    fieldStatus: structuredClone(fieldStatus || {}),
    issues: [...(issues || [])],
    notes,
    recorded: new Date().toISOString(),
  };
}

/** Compare candidate against existing car; never mutates. */
export function compareCandidateToRecord(car, candidate) {
  const conflicts = [];
  if (!car) return {exists: false, conflicts, sameRevision: true};
  if (candidate.revision != null && car.revision !== candidate.revision) {
    conflicts.push({field: 'revision', existing: car.revision, incoming: candidate.revision});
  }
  if (car.status === 'verified' && car.current) {
    for (const [k] of metrics) {
      if (candidate.stats?.[k] != null && car.current[k] != null && candidate.stats[k] !== car.current[k]) {
        conflicts.push({field: k, existing: car.current[k], incoming: candidate.stats[k], protected: true});
      }
    }
  }
  return {
    exists: true,
    sameRevision: !conflicts.some((c) => c.field === 'revision'),
    conflicts,
    status: car.status,
  };
}

/**
 * Apply candidates idempotently.
 * Verified observations are never overwritten; conflicting stats become importCandidate.
 */
export function applyAcquisitionCandidates(state, candidates, {partial = true} = {}) {
  const next = clone(state);
  const applied = [];
  const skipped = [];
  for (const cand of candidates || []) {
    if (!cand?.carId) {
      skipped.push({carId: null, reason: 'missing carId'});
      continue;
    }
    let c = next.cars.find((x) => x.raw.carId === cand.carId);
    if (!c) {
      if (!partial && !cand.name) {
        skipped.push({carId: cand.carId, reason: 'missing vehicle'});
        continue;
      }
      c = {
        raw: {
          carId: cand.carId,
          car: cand.name || cand.carId,
          locked: false,
          star: cand.ownedStars ?? 1,
          upgStar: cand.upgradeProfile ?? 0,
          evo: false,
          oc: false,
          noEip: false,
        },
        revision: 0,
        current: null,
        status: 'missing',
        history: [],
        class: null,
        maxStars: null,
        build: 'Unknown',
        parts: {},
        evoParts: {},
        active: true,
      };
      next.cars.push(c);
    }

    const cmp = compareCandidateToRecord(c, {...cand, revision: cand.revision ?? c.revision});
    if (!cmp.sameRevision && cand.revision != null && cand.revision !== c.revision) {
      skipped.push({carId: cand.carId, reason: 'configuration revision mismatch'});
      continue;
    }

    // Ownership hints update raw only when not conflicting with locked verified flow.
    if (cand.ownedStars != null && Number.isInteger(cand.ownedStars)) {
      if (c.raw.star !== cand.ownedStars) {
        c.revision++;
        if (c.status === 'verified' && c.current) c.status = 'stale';
        replaceOwnershipRaw(c, {...c.raw, star: cand.ownedStars});
      }
    }
    if (cand.upgradeProfile != null && Number.isInteger(cand.upgradeProfile)) {
      c.raw.upgStar = cand.upgradeProfile;
    }

    const hasStats = metrics.some(([k]) => cand.stats?.[k] != null);
    c.acquisitionCandidate = {
      ...cand,
      revision: c.revision,
      recorded: new Date().toISOString(),
    };

    if (hasStats) {
      const draft = validate(cand.stats, false);
      if (c.status === 'verified' && c.current) {
        c.importCandidate = {
          stats: draft,
          kind: cand.kind,
          source: cand.source,
          recorded: new Date().toISOString(),
          revision: c.revision,
        };
      } else if (cand.kind === 'manual_observation' || cand.kind === 'game_screenshot_observation') {
        c.current = {
          ...draft,
          recorded: new Date().toISOString(),
          source: cand.kind,
          mode: c.raw.evo ? 'EVO' : c.raw.oc ? 'Overclock' : 'Normal',
        };
        c.status = 'draft';
      } else {
        // Calculated / tracker / reference → quickCandidate, not verified.
        c.quickCandidate = {
          profile: cand.upgradeProfile ?? c.raw.upgStar ?? 0,
          missing: cand.missing || {},
          stats: draft,
          fieldStatus: cand.fieldStatus || {},
          issues: cand.issues || [],
          kind: cand.kind,
          source: cand.source,
          revision: c.revision,
          release: cand.releaseId,
          recorded: new Date().toISOString(),
        };
      }
    }
    applied.push(cand.carId);
  }
  next.imports.push({
    at: new Date().toISOString(),
    source: {
      schema: 'garageledger-acquisition-reconcile-1',
      applied,
      skipped,
    },
  });
  return {state: next, applied, skipped};
}

/** Idempotent JSON reimport preview + apply helper. */
export function reconcileJsonImport(state, doc) {
  const preview = previewJsonImport(state, doc);
  return {
    ...preview,
    idempotent: preview.verifiedIntact,
  };
}

export function detectDuplicateCandidates(candidates) {
  const seen = new Map();
  const dups = [];
  for (const c of candidates || []) {
    if (!c?.carId) continue;
    if (seen.has(c.carId)) dups.push({carId: c.carId, sources: [seen.get(c.carId), c.source]});
    else seen.set(c.carId, c.source);
  }
  return dups;
}
