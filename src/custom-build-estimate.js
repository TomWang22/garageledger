/**
 * Optional equal-increment EIP estimate.
 *
 * Off unless `enabled === true`. Each applicable EIP is assumed to add the
 * same unrounded fraction of a published full-vs-no-EIP gap. That assumption
 * is unvalidated. Rank is never estimated.
 *
 * When the owned star has its own no-EIP endpoint, that endpoint is the
 * baseline. Below max stars, if it does not, the baseline is the owned-star
 * full endpoint and the per-EIP gain comes from the max-star full vs no-EIP
 * pair (`cross_star_fixed_per_eip`). The max-star no-EIP block is never used
 * as the below-max baseline. Top speed arithmetic is canonical mph; a km/h
 * reading is converted before the gain is applied. Retained `top_speed_mph`
 * values are already mph and are not converted again.
 *
 * `modifiers.evo`, `modifiers.oc`, or `modifiers.overclock` withhold the
 * estimate. `modifiers.regularsComplete === false` withholds it. A
 * calculation-blocked catalog withholds it unless `selectedProvider` resolves
 * the owned-star published package metrics that the estimate needs. Source and
 * release must agree when any endpoint, reference, or modifier provides them.
 * Applicable slots come from the shared owned-star resolver; an attribute
 * whose cap is unknown or in conflict is never estimated.
 *
 * Gains are computed here and are not written back as epic effect records.
 * `deriveEpicPackageCandidates` rounds to 8 decimals and builds effect
 * records, so it is not the source of these gains.
 */
import {resolveOwnedStarSlotLimits} from './owned-star-slot-limits.js';
import {readPublishedEndpointMetrics} from './published-endpoint-metrics.js';
import {KMH_PER_MPH, normalizeUnitLabel, toCanonicalMph} from './speed-units.js';

const LABEL = 'equal-increment assumption (unvalidated)';
const CROSS_STAR_MODEL = 'cross_star_fixed_per_eip';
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

function canonicalTopSpeed(node) {
  if (!isObject(node)) return null;
  const mph = node.top_speed_mph;
  if (typeof mph === 'number' && Number.isFinite(mph)) return mph;
  const kmh = node.top_speed_kmh;
  if (typeof kmh === 'number' && Number.isFinite(kmh)) return kmh / KMH_PER_MPH;
  const raw = node.top_speed;
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return null;
  const unit = normalizeUnitLabel(node.speed_unit ?? node.top_speed_unit ?? node.unit);
  if (!unit) return null;
  return toCanonicalMph(raw, unit).mph;
}

function finiteStat(node, attribute) {
  if (attribute === 'top_speed') return canonicalTopSpeed(node);
  const value = node?.[STAT_FIELD[attribute]];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function calculationBlocked(reference) {
  return reference?.calculation_blocked === true || reference?.raw?.calculation_blocked === true;
}

function starMismatch(node, expected) {
  const star = starOf(node);
  return star != null && star !== expected;
}

function provenanceWithheld(reference, nodes, modifiers) {
  const mods = isObject(modifiers) ? modifiers : null;
  const present = nodes.filter(isObject);
  if (disagrees([
    carOf(reference),
    carOf(reference.raw),
    ...present.map(carOf),
  ])) return 'vehicle_mismatch';
  if (disagrees([
    referenceSource(reference),
    ...present.map(sourceOf),
    mods ? text(mods.source) : null,
  ]) || disagrees([
    referenceRelease(reference),
    ...present.map(releaseOf),
    mods ? text(mods.release) : null,
  ])) return 'incompatible_source';
  return null;
}

function statsConflict(primary, secondary) {
  if (!isObject(primary) || !isObject(secondary)) return false;
  return ATTRIBUTES.some((attribute) => {
    const left = finiteStat(primary, attribute);
    const right = finiteStat(secondary, attribute);
    return left != null && right != null && left !== right;
  });
}

function statFromMany(nodes, attribute) {
  for (const node of nodes) {
    const value = finiteStat(node, attribute);
    if (value != null) return value;
  }
  return null;
}

function exactAttribute(ownedFull) {
  return {
    estimatedStat: ownedFull,
    estimatedMissingGain: 0,
    estimatedPerEip: null,
    model: CROSS_STAR_MODEL,
    exact: true,
  };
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

function crossStarWithhold(counters) {
  const {
    positiveSlots, zeroSlots, unknownSlots, missingOwned, missingMaxFull, missingMaxNo,
    gainBlocked, invalidInstalled, unknownInstalled,
  } = counters;
  if (positiveSlots === 0) {
    if (unknownSlots > 0 && zeroSlots === 0) return withheld('unknown_eip_slots');
    if (missingOwned > 0) return withheld('endpoint_unavailable');
    if (invalidInstalled > 0) return withheld('invalid_installed');
    if (unknownSlots > 0) return withheld('unknown_eip_slots');
    return withheld(zeroSlots > 0 ? 'zero_eip_slots' : 'endpoint_unavailable');
  }
  if (missingOwned > 0 || missingMaxFull > 0) return withheld('endpoint_unavailable');
  if (missingMaxNo > 0) return withheld('missing_same_star_no_eip');
  if (gainBlocked > 0) return withheld('max_star_zero_eip_slots');
  if (invalidInstalled > 0) return withheld('invalid_installed');
  if (unknownInstalled > 0) return withheld('unknown_installed');
  if (unknownSlots > 0) return withheld('unknown_eip_slots');
  return withheld('endpoint_unavailable');
}

/**
 * Below max stars, with no same-star no-EIP endpoint.
 * Baseline is the owned-star full stat. Per-EIP gain is the max-star gap.
 */
function crossStarEstimate({reference, ownedStars, maxStars, profile, installedEpics, modifiers}) {
  if ([profile, profile.stats].some((node) => starMismatch(node, ownedStars))) {
    return withheld('star_mismatch');
  }

  const maxProfile = profileAt(reference, maxStars);
  const profileFull = isObject(maxProfile?.stats) ? maxProfile.stats : null;
  const profileNo = isObject(maxProfile?.no_eip_stats) ? maxProfile.no_eip_stats : null;
  const catalogNo = catalogNoEip(reference);
  const topMax = isObject(reference?.max_stats) ? reference.max_stats : null;
  const rawMax = isObject(reference?.raw?.max_stats) ? reference.raw.max_stats : null;
  if (
    statsConflict(profileNo, catalogNo)
    || statsConflict(profileFull, topMax)
    || statsConflict(profileFull, rawMax)
    || statsConflict(topMax, rawMax)
  ) {
    return withheld('incompatible_source');
  }

  const maxNodes = [maxProfile, profileFull, topMax, rawMax, profileNo, catalogNo];
  if (maxNodes.some((node) => starMismatch(node, maxStars))) return withheld('star_mismatch');

  const provenanceNodes = [profile, profile.stats, ...maxNodes];
  const provenance = provenanceWithheld(reference, provenanceNodes, modifiers);
  if (provenance) return withheld(provenance);
  const endpointReason = endpointGate(provenanceNodes.filter(isObject));
  if (endpointReason) return withheld(endpointReason);

  const ownedResolved = resolveOwnedStarSlotLimits(reference, ownedStars);
  const maxResolved = resolveOwnedStarSlotLimits(reference, maxStars);
  const attributes = {};
  const attributeReasons = {};
  const counters = {
    zeroSlots: 0,
    unknownSlots: 0,
    positiveSlots: 0,
    missingOwned: 0,
    missingMaxFull: 0,
    missingMaxNo: 0,
    gainBlocked: 0,
    invalidInstalled: 0,
    unknownInstalled: 0,
  };

  for (const attribute of ATTRIBUTES) {
    const slots = slotCount(ownedResolved, attribute);
    if (slots == null) {
      counters.unknownSlots += 1;
      attributeReasons[attribute] = 'unknown_eip_slots';
      continue;
    }
    const ownedFull = finiteStat(profile.stats, attribute);
    if (slots === 0) {
      counters.zeroSlots += 1;
      const installed = installedEpics?.[attribute];
      if (installed != null && (!Number.isInteger(installed) || installed !== 0)) {
        counters.invalidInstalled += 1;
        attributeReasons[attribute] = 'invalid_installed';
        continue;
      }
      if (ownedFull == null) {
        counters.missingOwned += 1;
        attributeReasons[attribute] = 'endpoint_unavailable';
        continue;
      }
      attributes[attribute] = exactAttribute(ownedFull);
      continue;
    }

    counters.positiveSlots += 1;
    if (ownedFull == null) {
      counters.missingOwned += 1;
      attributeReasons[attribute] = 'endpoint_unavailable';
      continue;
    }
    const installed = installedEpics?.[attribute];
    if (!Number.isInteger(installed) || installed < 0 || installed > slots) {
      if (installed != null) {
        counters.invalidInstalled += 1;
        attributeReasons[attribute] = 'invalid_installed';
      } else {
        counters.unknownInstalled += 1;
        attributeReasons[attribute] = 'unknown_installed';
      }
      continue;
    }
    if (installed === slots) {
      attributes[attribute] = exactAttribute(ownedFull);
      continue;
    }

    const maxSlots = slotCount(maxResolved, attribute);
    if (maxSlots == null) {
      counters.unknownSlots += 1;
      attributeReasons[attribute] = 'unknown_eip_slots';
      continue;
    }
    if (maxSlots === 0) {
      counters.gainBlocked += 1;
      attributeReasons[attribute] = 'max_star_zero_eip_slots';
      continue;
    }
    const maxFull = statFromMany([profileFull, topMax, rawMax], attribute);
    const maxNo = statFromMany([profileNo, catalogNo], attribute);
    if (maxFull == null) {
      counters.missingMaxFull += 1;
      attributeReasons[attribute] = 'endpoint_unavailable';
      continue;
    }
    if (maxNo == null) {
      counters.missingMaxNo += 1;
      attributeReasons[attribute] = 'missing_same_star_no_eip';
      continue;
    }
    const missing = slots - installed;
    const gain = (maxFull - maxNo) / maxSlots;
    const estimatedStat = ownedFull - missing * gain;
    attributes[attribute] = {
      estimatedStat,
      estimatedMissingGain: ownedFull - estimatedStat,
      estimatedPerEip: gain,
      model: CROSS_STAR_MODEL,
    };
  }

  if (Object.keys(attributes).length > 0) {
    return {ok: true, attributes, attributeReasons, label: LABEL, model: CROSS_STAR_MODEL};
  }
  return crossStarWithhold(counters);
}

/**
 * Overlay selected-provider published stats onto an owned-star profile when
 * merged conflicts left individual metrics null. Never invents values.
 */
function profileWithSelectedStats(reference, ownedStars, selectedProvider) {
  const profile = profileAt(reference, ownedStars);
  if (!isObject(profile?.stats)) return null;
  if (selectedProvider !== 'asec' && selectedProvider !== 'a9garage') {
    return profile;
  }
  const read = readPublishedEndpointMetrics(reference, {
    endpoint: 'star_profile',
    stars: ownedStars,
    selectedProvider,
  });
  if (!read?.ok || !isObject(read.stats)) return profile;
  const stats = {...profile.stats};
  for (const [key, value] of Object.entries(read.stats)) {
    if (typeof value === 'number' && Number.isFinite(value)) stats[key] = value;
  }
  return {...profile, stats};
}

/** True when every catalog conflict is confined to owned-star published stats. */
export function ownedStarBlocksAreProviderResolvable(reference, ownedStars) {
  const conflicts = reference?.raw?.conflicts ?? reference?.conflicts;
  if (!Array.isArray(conflicts) || conflicts.length === 0) return false;
  const owned = String(ownedStars);
  return conflicts.every((entry) => {
    const path = entry?.path;
    if (typeof path !== 'string') return false;
    return path === 'star_profiles'
      || path === `star_profiles.${owned}`
      || path === `star_profiles.${owned}.stats`
      || path.startsWith(`star_profiles.${owned}.stats.`);
  });
}

/**
 * @param {{
 *   reference: object,
 *   ownedStars: number,
 *   installedEpics: Record<string, number>,
 *   enabled: boolean,
 *   modifiers?: object,
 *   selectedProvider?: 'asec'|'a9garage'|null,
 * }} input
 */
export function estimateCustomBuildStats({
  reference,
  ownedStars,
  installedEpics,
  enabled,
  modifiers,
  selectedProvider = null,
} = {}) {
  if (enabled !== true) return withheld('disabled');
  const modifierReason = modifierGate(modifiers);
  if (modifierReason) return withheld(modifierReason);
  if (!isObject(reference)) return withheld('reference_missing');

  const maxStars = maxStarsOf(reference);
  if (!Number.isInteger(ownedStars) || ownedStars < 1 || maxStars == null || ownedStars > maxStars) {
    return withheld('invalid_stars');
  }
  if (calculationBlocked(reference)) {
    const canResolve = (selectedProvider === 'asec' || selectedProvider === 'a9garage')
      && ownedStarBlocksAreProviderResolvable(reference, ownedStars);
    if (!canResolve) return withheld('calculation_blocked');
  }

  const profile = profileWithSelectedStats(reference, ownedStars, selectedProvider);
  if (!isObject(profile?.stats)) return withheld('endpoint_unavailable');

  const sameStarNoEip = isObject(profile.no_eip_stats) ? profile.no_eip_stats : null;
  if (sameStarNoEip || ownedStars === maxStars) {
    const noEip = sameStarNoEip ?? catalogNoEip(reference);
    if (!noEip) return withheld('endpoint_unavailable');

    const used = [profile, profile.stats, noEip];
    if (used.some((node) => starMismatch(node, ownedStars))) return withheld('star_mismatch');
    const provenance = provenanceWithheld(reference, used, modifiers);
    if (provenance) return withheld(provenance);
    const endpointReason = endpointGate(used);
    if (endpointReason) return withheld(endpointReason);
    return attributeEstimates(profile, noEip, installedEpics, resolveOwnedStarSlotLimits(reference, ownedStars));
  }

  return crossStarEstimate({reference, ownedStars, maxStars, profile, installedEpics, modifiers});
}
