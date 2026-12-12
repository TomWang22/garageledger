/**
 * Optional equal-increment EIP estimate.
 *
 * Off unless `enabled === true`. Each applicable EIP is assumed to add the
 * same fraction of the same-star no-EIP → full-EIP gap. That assumption is
 * unvalidated. Rank is never estimated, and a max-star `no_eip_stats` block
 * is never reused as a lower-star endpoint.
 *
 * `modifiers.evo`, `modifiers.oc`, or `modifiers.overclock` withhold the
 * estimate. `modifiers.regularsComplete === false` withholds it. Source and
 * release must agree when any endpoint, reference, or modifier provides them.
 * Applicable slots come from the shared owned-star resolver; an attribute whose
 * cap is unknown or in conflict is never estimated.
 */
import {resolveOwnedStarSlotLimits} from './owned-star-slot-limits.js';

const LABEL = 'equal-increment assumption (unvalidated)';
const ATTRIBUTES = ['top_speed', 'acceleration', 'handling', 'nitro'];
const STAT_FIELD = {
  top_speed: 'top_speed_mph',
  acceleration: 'acceleration',
  handling: 'handling',
  nitro: 'nitro',
};

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function text(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const out = String(value);
  return out === '' ? null : out;
}

function withheld(reason) {
  return {ok: false, attributes: {}, label: LABEL, reason};
}

function ready(attributes) {
  return {ok: true, attributes, label: LABEL};
}

function disagrees(values) {
  const present = values.filter((value) => value != null);
  return present.some((value) => value !== present[0]);
}

function sourceOf(node) {
  if (!isObject(node)) return null;
  return text(node.source ?? node.provider);
}

function releaseOf(node) {
  if (!isObject(node)) return null;
  return text(node.release ?? node.release_id);
}

function carOf(node) {
  if (!isObject(node)) return null;
  return text(node.car_id ?? node.carId);
}

function starOf(node) {
  if (!isObject(node)) return null;
  const star = node.star ?? node.stars;
  return Number.isInteger(star) ? star : null;
}

function maxStarsOf(reference) {
  if (Number.isInteger(reference?.max_stars)) return reference.max_stars;
  if (Number.isInteger(reference?.raw?.max_stars)) return reference.raw.max_stars;
  return null;
}

function profilesOf(reference) {
  const raw = reference?.raw?.star_profiles;
  if (isObject(raw)) return raw;
  const top = reference?.star_profiles;
  return isObject(top) ? top : null;
}

function profileAt(reference, star) {
  const profiles = profilesOf(reference);
  if (!profiles) return null;
  const profile = profiles[star] ?? profiles[String(star)];
  return isObject(profile) ? profile : null;
}

function catalogNoEip(reference) {
  if (isObject(reference?.no_eip_stats)) return reference.no_eip_stats;
  if (isObject(reference?.raw?.no_eip_stats)) return reference.raw.no_eip_stats;
  return null;
}

function referenceSource(reference) {
  return text(reference?.provider ?? reference?.source ?? reference?.raw?.provider ?? reference?.raw?.source);
}

function referenceRelease(reference) {
  return text(reference?.release_id ?? reference?.release ?? reference?.raw?.release_id ?? reference?.raw?.release);
}

function modifierGate(modifiers) {
  if (!isObject(modifiers)) return null;
  if (modifiers.evo === true || modifiers.oc === true || modifiers.overclock === true) return 'evo_oc';
  if (modifiers.regularsComplete === false || modifiers.regularBaseline === false) return 'regular_baseline';
  if (modifiers.baseline === 'partial' || modifiers.baseline === 'incomplete') return 'regular_baseline';
  return null;
}

/** Refuse catalog endpoint nodes flagged EVO/OC or incomplete regular baseline. */
export function endpointGate(nodes) {
  for (const node of nodes) {
    if (!isObject(node)) continue;
    if (node.evo === true || node.oc === true || node.overclock === true) return 'evo_oc';
    const baseline = node.baseline;
    if (baseline === 'evo' || baseline === 'oc' || baseline === 'overclock') return 'evo_oc';
    if (
      node.regulars_complete === false
      || node.regular_baseline === false
      || baseline === 'partial'
      || baseline === 'incomplete'
    ) {
      return 'regular_baseline';
    }
  }
  return null;
}

function finiteStat(node, attribute) {
  const value = node?.[STAT_FIELD[attribute]];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Applicable slots from the shared resolver. Unknown or conflicting caps are null and never estimated. */
function slotCount(resolved, attribute) {
  const state = resolved.epicMeta[attribute]?.state;
  if (state !== 'zero' && state !== 'positive') return null;
  return resolved.limits[attribute].epic;
}

function attributeEstimates(profile, noEip, installedEpics, resolved) {
  const attributes = {};
  let zeroSlots = 0;
  let unknownSlots = 0;
  let applicable = 0;
  let missingEndpoint = 0;
  let invalidInstalled = 0;

  for (const attribute of ATTRIBUTES) {
    const slots = slotCount(resolved, attribute);
    if (slots == null) {
      unknownSlots += 1;
      continue;
    }
    if (slots === 0) {
      zeroSlots += 1;
      continue;
    }
    applicable += 1;
    const noValue = finiteStat(noEip, attribute);
    const fullValue = finiteStat(profile.stats, attribute);
    if (noValue == null || fullValue == null) {
      missingEndpoint += 1;
      continue;
    }
    const installed = installedEpics?.[attribute];
    if (!Number.isInteger(installed) || installed < 0 || installed > slots) {
      if (installed != null) invalidInstalled += 1;
      continue;
    }
    const span = fullValue - noValue;
    const estimatedStat = noValue + span * (installed / slots);
    attributes[attribute] = {
      estimatedStat,
      estimatedMissingGain: fullValue - estimatedStat,
      estimatedPerEip: span / slots,
    };
  }

  if (Object.keys(attributes).length > 0) return ready(attributes);
  if (applicable === 0) {
    return withheld(zeroSlots > 0 && unknownSlots === 0 ? 'zero_eip_slots' : 'unknown_eip_slots');
  }
  if (missingEndpoint > 0) return withheld('endpoint_unavailable');
  if (invalidInstalled > 0) return withheld('invalid_installed');
  return withheld('unknown_installed');
}

/**
 * @param {{
 *   reference: object,
 *   ownedStars: number,
 *   installedEpics: Record<string, number>,
 *   enabled: boolean,
 *   modifiers?: object,
 * }} input
 */
export function estimateCustomBuildStats({reference, ownedStars, installedEpics, enabled, modifiers} = {}) {
  if (enabled !== true) return withheld('disabled');
  const modifierReason = modifierGate(modifiers);
  if (modifierReason) return withheld(modifierReason);
  if (!isObject(reference)) return withheld('reference_missing');

  const maxStars = maxStarsOf(reference);
  if (!Number.isInteger(ownedStars) || ownedStars < 1 || maxStars == null || ownedStars > maxStars) {
    return withheld('invalid_stars');
  }

  const profile = profileAt(reference, ownedStars);
  if (!isObject(profile?.stats)) return withheld('endpoint_unavailable');

  const noEip = isObject(profile.no_eip_stats)
    ? profile.no_eip_stats
    : (ownedStars === maxStars ? catalogNoEip(reference) : null);
  if (!noEip) {
    return withheld(ownedStars < maxStars ? 'missing_same_star_no_eip' : 'endpoint_unavailable');
  }

  const used = [profile, profile.stats, noEip];
  if (used.some((node) => {
    const star = starOf(node);
    return star != null && star !== ownedStars;
  })) {
    return withheld('star_mismatch');
  }

  const mods = isObject(modifiers) ? modifiers : null;
  if (disagrees([
    carOf(reference),
    carOf(reference.raw),
    carOf(profile),
    carOf(profile.stats),
    carOf(noEip),
  ])) {
    return withheld('vehicle_mismatch');
  }
  if (disagrees([
    referenceSource(reference),
    sourceOf(profile),
    sourceOf(profile.stats),
    sourceOf(noEip),
    mods ? text(mods.source) : null,
  ]) || disagrees([
    referenceRelease(reference),
    releaseOf(profile),
    releaseOf(profile.stats),
    releaseOf(noEip),
    mods ? text(mods.release) : null,
  ])) {
    return withheld('incompatible_source');
  }

  const endpointReason = endpointGate(used);
  if (endpointReason) return withheld(endpointReason);

  return attributeEstimates(profile, noEip, installedEpics, resolveOwnedStarSlotLimits(reference, ownedStars));
}
