/**
 * Owned-star slot caps shared by Custom Build, Advanced Configuration,
 * validation, refresh, and analytics completion.
 *
 * Epic prefers star_profiles[S].epic[attribute] when that key is a known
 * non-negative integer (including explicit 0). A complete schedule supplies
 * the cumulative max slot with required_stars <= S only when the profile
 * omits the attribute and no alternate published cap disagrees. Profile and
 * schedule values that both exist and differ are a conflict: epic is null
 * and is not a safe zero or positive cap. Stage, common, and rare stay on
 * the upgrade schedule through the same star.
 */
import {partsThroughProfile} from './schedule-parts.js';
import {STOCK_PART_METRICS, emptyStockParts} from './stock-config.js';

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function costRows(reference) {
  const rows = reference?.raw?.upgrade_costs ?? reference?.upgrade_costs;
  return Array.isArray(rows) ? rows : null;
}

function scheduleComplete(reference) {
  const rows = costRows(reference);
  return (reference?.raw?.upgrade_costs_complete === true || reference?.upgrade_costs_complete === true)
    && Array.isArray(rows) && rows.length > 0;
}

function ownedStar(value) {
  return Number.isInteger(value) && value >= 0 ? value : null;
}

function readCap(profiles, owned, attribute) {
  if (!isObject(profiles)) return {known: false, cap: null};
  const profile = profiles[owned] ?? profiles[String(owned)];
  if (!isObject(profile) || !isObject(profile.epic) || !Object.hasOwn(profile.epic, attribute)) {
    return {known: false, cap: null};
  }
  const value = profile.epic[attribute];
  return Number.isInteger(value) && value >= 0 ? {known: true, cap: value} : {known: false, cap: null};
}

function publishedProfileCap(reference, owned, attribute) {
  const rawMap = isObject(reference?.raw?.star_profiles) ? reference.raw.star_profiles : null;
  const topMap = isObject(reference?.star_profiles) ? reference.star_profiles : null;
  if (rawMap && topMap) {
    const rawCap = readCap(rawMap, owned, attribute);
    const topCap = readCap(topMap, owned, attribute);
    if (rawCap.known && topCap.known && rawCap.cap !== topCap.cap) return {conflict: true, known: false, cap: null};
    if (rawCap.known && topCap.known) return {conflict: false, known: true, cap: rawCap.cap};
    if (!rawCap.known && topCap.known) return {conflict: true, known: false, cap: null};
    if (rawCap.known) return {conflict: false, known: true, cap: rawCap.cap};
    return {conflict: false, known: false, cap: null};
  }
  const only = readCap(rawMap || topMap, owned, attribute);
  return only.known
    ? {conflict: false, known: true, cap: only.cap}
    : {conflict: false, known: false, cap: null};
}

function conflictsOf(reference) {
  return [reference?.raw?.conflicts, reference?.conflicts].flatMap((list) => (Array.isArray(list) ? list : []));
}

function starProfileConflict(reference, owned, attribute) {
  const star = String(owned);
  for (const entry of conflictsOf(reference)) {
    const path = entry?.path;
    if (path === 'star_profiles') return true;
    if (typeof path !== 'string' || !path.startsWith('star_profiles.')) continue;
    const [, pathStar, section, pathAttribute] = path.split('.');
    if (pathStar !== star) continue;
    if (section == null) return true;
    if (section !== 'epic') continue;
    if (pathAttribute == null || pathAttribute === attribute) return true;
  }
  return false;
}

function scheduleEpicCap(reference, owned, attribute) {
  if (!scheduleComplete(reference)) return {ok: false, cap: null};
  let max = 0;
  for (const row of costRows(reference)) {
    if (row?.kind !== 'epic' || row?.metric !== attribute) continue;
    const slotOk = Number.isInteger(row.slot) && row.slot >= 1;
    const starsOk = Number.isInteger(row.required_stars) && row.required_stars >= 0;
    if (!slotOk || !starsOk) return {ok: false, cap: null};
    if (row.required_stars <= owned) max = Math.max(max, row.slot);
  }
  return {ok: true, cap: max};
}

function epicState(cap) {
  return cap === 0 ? 'zero' : 'positive';
}

function unknownEpic() {
  return {state: 'unknown', provenance: 'none', profileCap: null, scheduleCap: null, limit: null};
}

function resolveEpic(reference, owned, attribute) {
  const published = publishedProfileCap(reference, owned, attribute);
  const schedule = scheduleEpicCap(reference, owned, attribute);
  const scheduleCap = schedule.ok ? schedule.cap : null;
  if (published.conflict || starProfileConflict(reference, owned, attribute)) {
    return {state: 'conflict', provenance: 'conflict', profileCap: published.cap, scheduleCap, limit: null};
  }
  if (published.known && schedule.ok && schedule.cap !== published.cap) {
    return {state: 'conflict', provenance: 'conflict', profileCap: published.cap, scheduleCap: schedule.cap, limit: null};
  }
  if (published.known) {
    return {
      state: epicState(published.cap),
      provenance: 'star_profile',
      profileCap: published.cap,
      scheduleCap,
      limit: published.cap,
    };
  }
  if (schedule.ok) {
    return {
      state: epicState(schedule.cap),
      provenance: 'compatible_schedule',
      profileCap: null,
      scheduleCap: schedule.cap,
      limit: schedule.cap,
    };
  }
  return unknownEpic();
}

function regularThrough(reference, owned) {
  if (owned === 0) return scheduleComplete(reference) ? emptyStockParts() : null;
  return partsThroughProfile(reference, owned, 'none_installed');
}

export function resolveOwnedStarSlotLimits(reference, ownedStars) {
  const owned = ownedStar(ownedStars);
  const regulars = owned == null ? null : regularThrough(reference, owned);
  const limits = {};
  const epicMeta = {};
  for (const attribute of STOCK_PART_METRICS) {
    const epic = owned == null ? unknownEpic() : resolveEpic(reference, owned, attribute);
    epicMeta[attribute] = {
      state: epic.state,
      provenance: epic.provenance,
      profileCap: epic.profileCap,
      scheduleCap: epic.scheduleCap,
    };
    limits[attribute] = {
      stage: regulars ? regulars[attribute].stage : null,
      common: regulars ? regulars[attribute].common : null,
      rare: regulars ? regulars[attribute].rare : null,
      epic: epic.limit,
    };
  }
  return {limits, epicMeta};
}

/** Epic caps that are safe to install against. Unknown and conflict are not. */
export function knownEpicCaps(resolved) {
  const caps = {};
  for (const metric of STOCK_PART_METRICS) {
    const entry = resolved?.epicMeta?.[metric];
    if (entry?.state !== 'zero' && entry?.state !== 'positive') return null;
    const cap = resolved.limits?.[metric]?.epic;
    if (!Number.isInteger(cap) || cap < 0) return null;
    caps[metric] = cap;
  }
  return caps;
}

/** Known epic caps at one star, or null when any attribute is unknown or in conflict. */
export function knownEpicCapsAt(reference, stars) {
  return knownEpicCaps(resolveOwnedStarSlotLimits(reference, stars));
}

/**
 * Why epic counts must not be installed at this star.
 * Null when every attribute has a known zero or positive cap.
 * A profile/schedule conflict is reported ahead of a merely unpublished cap.
 */
export function epicCapBlockReason(reference, ownedStars) {
  const resolved = resolveOwnedStarSlotLimits(reference, ownedStars);
  if (knownEpicCaps(resolved)) return null;
  for (const attribute of STOCK_PART_METRICS) {
    if (resolved.epicMeta[attribute]?.state === 'conflict') return 'EIP cap conflict';
  }
  return 'Unknown EIP limits';
}

/** epicCapBlockReason as a snake_case eligibility code. Null when every cap is known. */
export function epicCapBlockCode(reference, stars) {
  const reason = epicCapBlockReason(reference, stars);
  switch (reason) {
    case null:
      return null;
    case 'EIP cap conflict':
      return 'eip_cap_conflict';
    case 'Unknown EIP limits':
      return 'unknown_eip_limits';
    default: {
      const unknown = /** @type {never} */ (reason);
      throw new Error('Unknown epic cap reason: ' + unknown);
    }
  }
}
