/**
 * Independent observation draft for Custom Build.
 *
 * Prefill reads current, then a revision-aligned tracker capture, then manualRank.
 * Calculated candidates and catalog estimates are never copied into the draft.
 * Confirming parts does not overwrite observation numbers. Confirming stats writes
 * status draft only, and only after an explicit freshness attestation.
 */
import {replaceOwnershipRaw} from './blueprint-inventory.js';
import {candidateFields} from './display-capture.js';
import {save, updateParts} from './model.js';
import {toCanonicalMph} from './speed-units.js';

const STAT_KEYS = ['rank', 'top_speed_mph', 'acceleration', 'handling', 'nitro'];

const clone = (value) => JSON.parse(JSON.stringify(value ?? null));

function finiteOrNull(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function hasRecordedStats(source) {
  return STAT_KEYS.some((key) => finiteOrNull(source?.[key]) != null);
}

function statsFrom(source) {
  return {
    rank: finiteOrNull(source?.rank),
    top_speed_mph: finiteOrNull(source?.top_speed_mph),
    acceleration: finiteOrNull(source?.acceleration),
    handling: finiteOrNull(source?.handling),
    nitro: finiteOrNull(source?.nitro),
  };
}

function configurationOf(car) {
  return {
    parts: clone(car?.parts ?? {}),
    evoParts: clone(car?.evoParts ?? {}),
    profile: Number.isInteger(car?.raw?.upgStar) ? car.raw.upgStar : null,
    ownedStars: Number.isInteger(car?.raw?.star) ? car.raw.star : null,
  };
}

function currentSourceLabel(status) {
  switch (status) {
    case 'verified':
    case 'draft':
    case 'stale':
    case 'missing':
      return `Current observation (${status})`;
    default: {
      const unknown = /** @type {never} */ (status);
      throw new Error('Unknown observation status: ' + unknown);
    }
  }
}

function draftBase(car, fields) {
  return {
    ...statsFrom(null),
    ...fields,
    freshnessConfirmed: false,
    configuration: configurationOf(car),
  };
}

function blankDraft(car) {
  return draftBase(car, {
    source: 'blank',
    sourceLabel: 'Unknown',
    observationStatus: null,
    freshnessRequired: false,
  });
}

function positiveRank(value) {
  return Number.isInteger(value) && value > 0 ? value : null;
}

/**
 * Prefill priority: current observation, else compatible tracker / displayCapture,
 * else manualRank for rank only, else blank. Source label is disclosed with the draft.
 * Top speed is always the stored mph value (tracker resolution already converts).
 */
export function prefillObservationDraft(car, {catalog} = {}) {
  if (!car) return blankDraft(null);
  if (car.current && hasRecordedStats(car.current)) {
    return draftBase(car, {
      ...statsFrom(car.current),
      source: 'current',
      sourceLabel: currentSourceLabel(car.status),
      observationStatus: car.status,
      freshnessRequired: car.status === 'stale',
    });
  }
  const tracker = candidateFields(car, {catalog});
  const manualRank = positiveRank(car.raw?.manualRank);
  if (tracker && hasRecordedStats(tracker)) {
    const fromTracker = statsFrom(tracker);
    // Rank falls back to preserved manualRank when tracker has no rank — never invent rank.
    const rank = positiveRank(fromTracker.rank) ?? manualRank ?? null;
    return draftBase(car, {
      ...fromTracker,
      rank,
      source: 'tracker',
      sourceLabel: rank != null && positiveRank(fromTracker.rank) == null && manualRank != null
        ? 'Tracker capture (unverified) · rank from import (manualRank)'
        : 'Tracker capture (unverified)',
      observationStatus: null,
      freshnessRequired: false,
    });
  }
  if (manualRank != null) {
    return draftBase(car, {
      rank: manualRank,
      source: 'manualRank',
      sourceLabel: 'Import rank (manualRank)',
      observationStatus: null,
      freshnessRequired: false,
    });
  }
  return blankDraft(car);
}

export function observationSourceLabel(car, options) {
  return prefillObservationDraft(car, options).sourceLabel;
}

function sameJson(left, right) {
  return JSON.stringify(left ?? {}) === JSON.stringify(right ?? {});
}

function proposalMatches(recorded, proposed) {
  if (!recorded || !proposed || typeof proposed !== 'object') return false;
  if (proposed.parts != null && !sameJson(recorded.parts, proposed.parts)) return false;
  if (proposed.evoParts != null && !sameJson(recorded.evoParts, proposed.evoParts)) return false;
  if (proposed.profile != null && proposed.profile !== recorded.profile) return false;
  if (proposed.ownedStars != null && proposed.ownedStars !== recorded.ownedStars) return false;
  return true;
}

/** Flag the draft when parts, profile, or owned stars no longer match the observation context. */
export function markFreshnessRequired(obsDraft, proposed) {
  if (proposed !== undefined && proposalMatches(obsDraft?.configuration, proposed)) return obsDraft;
  return {...obsDraft, freshnessRequired: true, freshnessConfirmed: false};
}

function findCar(state, carId) {
  return state?.cars?.find((car) => car.active && car.raw?.carId === carId) || null;
}

function resolvePartsDraft(car, partsDraft) {
  if (!partsDraft || typeof partsDraft !== 'object' || Array.isArray(partsDraft) || !partsDraft.parts) {
    throw new Error('Parts draft required');
  }
  const explicitStars = Object.hasOwn(partsDraft, 'ownedStars');
  const ownedStars = explicitStars ? partsDraft.ownedStars : car.raw?.star;
  if (explicitStars && (!Number.isInteger(ownedStars) || ownedStars < 1)) {
    throw new Error('Owned stars must be a whole number ≥ 1');
  }
  return {
    parts: partsDraft.parts,
    evoParts: Object.hasOwn(partsDraft, 'evoParts') ? partsDraft.evoParts : (car.evoParts ?? {}),
    evo_configuration: Object.hasOwn(partsDraft, 'evo_configuration')
      ? partsDraft.evo_configuration
      : (car.evo_configuration ?? undefined),
    profile: Object.hasOwn(partsDraft, 'profile') ? partsDraft.profile : car.raw?.upgStar,
    ownedStars,
  };
}

function partsContextChanged(car, {parts, evoParts, evo_configuration: evoConfiguration, profile, ownedStars}) {
  if (!sameJson(car.parts ?? {}, parts ?? {})) return true;
  if (!sameJson(car.evoParts ?? {}, evoParts ?? {})) return true;
  if (Object.hasOwn(arguments[1], 'evo_configuration')
    && !sameJson(car.evo_configuration ?? null, evoConfiguration ?? null)) return true;
  if (ownedStars !== car.raw?.star) return true;
  return Number.isInteger(profile) && profile !== car.raw?.upgStar;
}

/**
 * Same revision rules as recordConfiguration: one updateParts call, then a replaced
 * raw object when the selected profile or owned stars change so the history snapshot
 * keeps the prior raw. Owned-star changes go through replaceOwnershipRaw so a recorded
 * blueprint wallet is flagged for reconfirmation.
 */
function writeParts(state, carId, partsDraft) {
  const car = findCar(state, carId);
  if (!car) throw new Error('Car unavailable');
  const resolved = resolvePartsDraft(car, partsDraft);
  if (!partsContextChanged(car, resolved)) return state;
  const extras = Object.hasOwn(partsDraft, 'evo_configuration')
    ? {evo_configuration: partsDraft.evo_configuration}
    : undefined;
  const next = updateParts(state, carId, resolved.parts, resolved.evoParts ?? {}, extras);
  const saved = findCar(next, carId);
  const upgStar = Number.isInteger(resolved.profile) ? resolved.profile : saved.raw.upgStar;
  if (upgStar !== saved.raw.upgStar || resolved.ownedStars !== saved.raw.star) {
    replaceOwnershipRaw(saved, {...saved.raw, upgStar, star: resolved.ownedStars});
  }
  return next;
}

function canonicalTopSpeed(observationDraft) {
  if (observationDraft?.top_speed_mph != null && observationDraft.top_speed_mph !== '') {
    return observationDraft.top_speed_mph;
  }
  if (observationDraft?.top_speed != null && observationDraft.top_speed !== '') {
    const converted = toCanonicalMph(observationDraft.top_speed, observationDraft.speed_unit);
    if (converted.ambiguous || converted.mph == null) {
      throw new Error('Top speed must be stored as top_speed_mph');
    }
    return converted.mph;
  }
  return null;
}

function writeDraftObservation(state, carId, observationDraft) {
  const car = findCar(state, carId);
  if (!car) throw new Error('Car unavailable');
  const verified = false;
  const next = save(state, carId, {
    rank: observationDraft?.rank ?? null,
    top_speed_mph: canonicalTopSpeed(observationDraft),
    acceleration: observationDraft?.acceleration ?? null,
    handling: observationDraft?.handling ?? null,
    nitro: observationDraft?.nitro ?? null,
    stars: car.raw.star,
    maxStars: car.maxStars,
    class: car.class,
    build: car.build,
  }, verified);
  const saved = findCar(next, carId);
  if (saved.status !== 'draft') throw new Error('Observation save must stay draft');
  saved.current = {...saved.current, freshnessConfirmed: true};
  return next;
}

function confirmPartsOnly({state, carId, partsDraft}) {
  const car = findCar(state, carId);
  if (!car) throw new Error('Car unavailable');
  const resolved = resolvePartsDraft(car, partsDraft);
  if (!partsContextChanged(car, resolved)) throw new Error('No configuration changes to record');
  return writeParts(state, carId, partsDraft);
}

function confirmPartsAndStats({state, carId, partsDraft, observationDraft}) {
  if (observationDraft?.freshnessConfirmed !== true) {
    throw new Error('Freshness confirmation required');
  }
  const car = findCar(state, carId);
  if (!car) throw new Error('Car unavailable');
  const resolved = resolvePartsDraft(car, partsDraft);
  const withParts = partsContextChanged(car, resolved) ? writeParts(state, carId, partsDraft) : state;
  return writeDraftObservation(withParts, carId, observationDraft);
}

export function confirmCustomBuild({state, carId, partsDraft, observationDraft, mode}) {
  switch (mode) {
    case 'parts_only':
      return confirmPartsOnly({state, carId, partsDraft});
    case 'parts_and_stats':
      return confirmPartsAndStats({state, carId, partsDraft, observationDraft});
    default: {
      const unknown = /** @type {never} */ (mode);
      throw new Error('Unknown confirm mode: ' + unknown);
    }
  }
}
