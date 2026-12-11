/**
 * Pure view helpers for the Custom Build sheet.
 *
 * Nothing here writes state. Installed EIP counts and observed performance are
 * separate inputs: EIP edits never feed observation numbers, and reference or
 * estimate numbers are never copied into the observation fields.
 * Blank is unknown and 0 is an explicit zero in both families.
 */
import {PART_ATTRIBUTES, parsePartValue} from './configuration-editor.js';

export const OBSERVATION_FIELDS = [
  {key: 'rank', label: 'Rank', input: 'Observed rank'},
  {key: 'top_speed_mph', label: 'Top speed (mph)', input: 'Observed top speed (mph)'},
  {key: 'acceleration', label: 'Acceleration', input: 'Observed acceleration'},
  {key: 'handling', label: 'Handling', input: 'Observed handling'},
  {key: 'nitro', label: 'Nitro', input: 'Observed nitro'},
];

/** Reference/observed stat keys per EIP attribute. Rank has no EIP attribute. */
export const STAT_KEY_BY_ATTRIBUTE = {
  top_speed: 'top_speed_mph',
  acceleration: 'acceleration',
  handling: 'handling',
  nitro: 'nitro',
};

export const ATTRIBUTE_LABELS = {
  top_speed: 'Top speed',
  acceleration: 'Acceleration',
  handling: 'Handling',
  nitro: 'Nitro',
};

const REGULAR_KINDS = ['stage', 'common', 'rare'];

function knownCount(value) {
  return Number.isInteger(value) && value >= 0;
}

function finiteStat(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function statsOf(node) {
  if (!node || typeof node !== 'object') return null;
  const out = {
    rank: finiteStat(node.rank),
    top_speed_mph: finiteStat(node.top_speed_mph),
    acceleration: finiteStat(node.acceleration),
    handling: finiteStat(node.handling),
    nitro: finiteStat(node.nitro),
  };
  return Object.values(out).some((value) => value != null) ? out : null;
}

/** Installed epic counts from draft text. Blank/invalid is null (unknown), never 0. */
export function draftEpicCounts(draft) {
  return Object.fromEntries(PART_ATTRIBUTES.map((attribute) => {
    const {value, error} = parsePartValue(draft?.values?.[attribute]?.epic);
    return [attribute, error ? null : value];
  }));
}

/**
 * One row per attribute. `limit === 0` is N/A, `limit == null` is an unknown cap.
 * Slots are installed / missing when the count is known and unknown otherwise.
 */
export function eipAttributeRows(limits, draft) {
  const counts = draftEpicCounts(draft);
  return PART_ATTRIBUTES.map((attribute) => {
    const limit = limits?.[attribute]?.epic ?? null;
    const installed = counts[attribute];
    const text = String(draft?.values?.[attribute]?.epic ?? '');
    const base = {attribute, label: ATTRIBUTE_LABELS[attribute], limit, installed, text};
    if (limit === 0) return {...base, state: 'na', slots: []};
    if (limit == null) return {...base, state: 'unknown_limit', slots: []};
    const slots = Array.from({length: limit}, (_, index) => {
      if (installed == null) return {index: index + 1, status: 'unknown'};
      return {index: index + 1, status: index < installed ? 'installed' : 'missing'};
    });
    return {...base, state: 'applicable', slots};
  });
}

/** Overall completion over attributes with a known, positive slot cap. */
export function eipOverall(rows) {
  const applicable = rows.filter((row) => row.state === 'applicable');
  const unknownLimit = rows.filter((row) => row.state === 'unknown_limit').length;
  const unknownInstalled = applicable.filter((row) => row.installed == null).length;
  const available = applicable.reduce((sum, row) => sum + row.limit, 0);
  const installed = applicable.reduce((sum, row) => sum + (row.installed ?? 0), 0);
  const exact = unknownInstalled === 0 && unknownLimit === 0;
  return {
    available,
    installed,
    missing: exact ? available - installed : null,
    exact,
    unknownInstalled,
    unknownLimit,
    noneAvailable: applicable.length === 0 && unknownLimit === 0,
  };
}

export function eipOverallText(overall) {
  if (overall.noneAvailable) return 'No EIP slots available at owned stars (N/A)';
  if (!overall.exact) {
    const bits = [];
    if (overall.unknownInstalled) bits.push(`${overall.unknownInstalled} attribute(s) not recorded`);
    if (overall.unknownLimit) bits.push(`${overall.unknownLimit} slot cap(s) unknown`);
    return `${overall.installed} / ${overall.available} known installed · ${bits.join(' · ')}`;
  }
  return `Total installed ${overall.installed} / ${overall.available} available · missing ${overall.missing}`;
}

/** True only when every regular cap is known and the draft meets it exactly. */
export function regularsCompleteInDraft(limits, draft) {
  return PART_ATTRIBUTES.every((attribute) => REGULAR_KINDS.every((kind) => {
    const limit = limits?.[attribute]?.[kind];
    if (!knownCount(limit)) return false;
    const {value, error} = parsePartValue(draft?.values?.[attribute]?.[kind]);
    return !error && value === limit;
  }));
}

function starProfileStats(reference, star) {
  const profiles = reference?.raw?.star_profiles || reference?.star_profiles || {};
  const profile = profiles[star] || profiles[String(star)] || null;
  return statsOf(profile?.stats);
}

/** Catalog endpoints only. These are reference numbers, never observations. */
export function referenceTargets(car, reference) {
  const owned = Number.isInteger(car?.raw?.star) ? car.raw.star : null;
  const maxStars = Number.isInteger(car?.maxStars)
    ? car.maxStars
    : (reference?.max_stars ?? reference?.raw?.max_stars ?? null);
  const goldNode = reference?.max_stats || reference?.raw?.max_stats
    || (Number.isInteger(maxStars) ? starProfileStats(reference, maxStars) : null);
  return {
    ownedStars: owned,
    maxStars: Number.isInteger(maxStars) ? maxStars : null,
    currentStar: owned == null ? null : starProfileStats(reference, owned),
    goldMax: statsOf(goldNode),
  };
}

/** reference − observed. Null unless both are known. Labeled "observed gap" in the UI. */
export function observedGap(observed, target, key) {
  const a = finiteStat(observed?.[key]);
  const b = finiteStat(target?.[key]);
  return a == null || b == null ? null : b - a;
}

export function emptyObservationText() {
  return Object.fromEntries(OBSERVATION_FIELDS.map(({key}) => [key, '']));
}

export function observationTextFromDraft(obsDraft) {
  return Object.fromEntries(OBSERVATION_FIELDS.map(({key}) => {
    const value = obsDraft?.[key];
    return [key, value == null ? '' : String(value)];
  }));
}

/** Text → numbers. '' is unknown (null). Mirrors model.validate for recorded stats. */
export function parseObservationText(text) {
  const values = {};
  const errors = {};
  for (const {key, label} of OBSERVATION_FIELDS) {
    const raw = String(text?.[key] ?? '').trim();
    if (raw === '') {
      values[key] = null;
      continue;
    }
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0 || (key === 'rank' && !Number.isInteger(n))) {
      errors[key] = key === 'rank' ? 'Whole number > 0' : `${label}: number > 0`;
      values[key] = null;
      continue;
    }
    values[key] = n;
  }
  return {values, errors, ok: Object.keys(errors).length === 0, hasValue: Object.values(values).some((value) => value != null)};
}

const ESTIMATE_REASONS = {
  disabled: 'Estimate is off.',
  evo_oc: 'Withheld: EVO / overclock modifiers are not supported.',
  regular_baseline: 'Withheld: regular upgrades must be complete at owned stars.',
  reference_missing: 'Withheld: reference missing.',
  invalid_stars: 'Withheld: owned stars are outside the catalog range.',
  endpoint_unavailable: 'Withheld: a required reference endpoint is unavailable.',
  missing_same_star_no_eip: 'Withheld: no same-star no-EIP endpoint exists below max stars.',
  star_mismatch: 'Withheld: endpoints are from different star levels.',
  vehicle_mismatch: 'Withheld: endpoints are from different vehicles.',
  incompatible_source: 'Withheld: catalog sources or releases disagree.',
  zero_eip_slots: 'Withheld: no EIP slots at owned stars.',
  unknown_eip_slots: 'Withheld: EIP slot caps are unknown.',
  invalid_installed: 'Withheld: an installed count exceeds its slot cap.',
  unknown_installed: 'Withheld: installed EIP counts are not recorded.',
};

export function estimateReasonText(reason) {
  return ESTIMATE_REASONS[reason] ?? `Withheld: ${reason ?? 'not compatible'}.`;
}
