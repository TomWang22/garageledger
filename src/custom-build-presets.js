/**
 * Player-facing Custom Build presets.
 *
 * Limits are the cumulative caps of one star: epic from that star's profile,
 * stage/common/rare from upgrade rows unlocked at that star. Caps are never
 * added across stars and never assumed to be 2 or 3.
 *
 * Empty installed parts are unknown, not a full EIP package. Changing the
 * draft profile replaces limits only; recorded parts stay until a preset or
 * an explicit edit overwrites them.
 */
import {maxPartsFromReference} from './gold-max-config.js';
import {partsThroughProfile} from './selected-profile-config.js';
import {STOCK_PART_KINDS, STOCK_PART_METRICS, emptyStockParts} from './stock-config.js';

export const PLAYER_PRESET_KINDS = [
  'stock',
  'regulars_maxed_current',
  'maxed_custom_eip',
  'fully_upgraded_current',
  'gold_max',
];

const REGULAR_KINDS = ['stage', 'common', 'rare'];

function starProfile(reference, stars) {
  const profiles = reference?.raw?.star_profiles || reference?.star_profiles || {};
  return profiles[stars] || profiles[String(stars)] || null;
}

function scheduleComplete(reference) {
  const rows = reference?.raw?.upgrade_costs ?? reference?.upgrade_costs;
  return (reference?.raw?.upgrade_costs_complete === true || reference?.upgrade_costs_complete === true)
    && Array.isArray(rows) && rows.length > 0;
}

function maxStarsOf(car, reference) {
  if (Number.isInteger(car?.maxStars)) return car.maxStars;
  if (Number.isInteger(reference?.max_stars)) return reference.max_stars;
  if (Number.isInteger(reference?.raw?.max_stars)) return reference.raw.max_stars;
  return null;
}

function ownedStars(car) {
  const star = car?.raw?.star;
  return Number.isInteger(star) && star >= 0 ? star : null;
}

function mapParts(fn) {
  return Object.fromEntries(STOCK_PART_METRICS.map((attribute) => [
    attribute,
    Object.fromEntries(STOCK_PART_KINDS.map((kind) => [kind, fn(attribute, kind)])),
  ]));
}

function knownCount(value) {
  return Number.isInteger(value) && value >= 0;
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Cumulative install caps at one star. Epic comes only from that star's profile. */
export function limitsAtStar(reference, star) {
  const owned = Number.isInteger(star) && star >= 0 ? star : null;
  if (owned == null) return mapParts(() => null);
  const through = owned === 0
    ? (scheduleComplete(reference) ? emptyStockParts() : null)
    : partsThroughProfile(reference, owned, 'all_installed');
  const epicMap = starProfile(reference, owned)?.epic;
  return mapParts((attribute, kind) => {
    if (kind === 'epic') {
      if (owned === 0) return 0;
      const cap = isObject(epicMap) ? epicMap[attribute] : null;
      return knownCount(cap) ? cap : null;
    }
    return through ? through[attribute][kind] : null;
  });
}

function recordedEpic(parts, attribute) {
  const value = parts?.[attribute]?.epic;
  return knownCount(value) ? value : null;
}

function blocked(reason) {
  return {ok: false, draft: null, reason};
}

function ready(parts, profile, reference) {
  return {
    ok: true,
    reason: null,
    draft: {profile, parts, limits: limitsAtStar(reference, profile)},
  };
}

function regularsKnown(limits) {
  return STOCK_PART_METRICS.every((attribute) => REGULAR_KINDS.every((kind) => knownCount(limits?.[attribute]?.[kind])));
}

function epicKnown(limits) {
  return STOCK_PART_METRICS.every((attribute) => knownCount(limits?.[attribute]?.epic));
}

/**
 * Owned-star regulars for current-star presets. `profile` on the call is the
 * editor's selected reference and does not choose these caps.
 */
function currentStarContext(car, reference, {epicRequired}) {
  if (!reference) return blocked('Reference missing');
  const owned = ownedStars(car);
  if (owned == null || owned < 1) return blocked('Requires owning at least 1 star');
  const limits = limitsAtStar(reference, owned);
  if (!regularsKnown(limits)) return blocked('Reference schedule incomplete');
  if (epicRequired && !epicKnown(limits)) return blocked('Unknown EIP limits');
  const regulars = partsThroughProfile(reference, owned, 'none_installed');
  if (!regulars) return blocked('Reference schedule incomplete');
  return {ok: true, owned, limits, regulars};
}

function withEpic(regulars, parts, limits, mode) {
  const next = structuredClone(regulars);
  for (const attribute of STOCK_PART_METRICS) {
    const recorded = recordedEpic(parts, attribute);
    const limit = limits[attribute].epic;
    switch (mode) {
      case 'preserve':
        next[attribute].epic = recorded;
        break;
      case 'clamp':
        next[attribute].epic = recorded == null ? null : Math.min(recorded, limit);
        break;
      case 'cap':
        next[attribute].epic = limit;
        break;
      default: {
        const unknown = /** @type {never} */ (mode);
        throw new Error('Unknown epic mode: ' + unknown);
      }
    }
  }
  return next;
}

function presetLabel(kind) {
  switch (kind) {
    case 'stock':
      return 'Stock';
    case 'regulars_maxed_current':
      return 'Regular upgrades maxed at current stars';
    case 'maxed_custom_eip':
      return 'Maxed with custom EIPs';
    case 'fully_upgraded_current':
      return 'Fully upgraded at current stars';
    case 'gold_max':
      return 'Full gold-max';
    default: {
      const unknown = /** @type {never} */ (kind);
      throw new Error('Unknown player preset: ' + unknown);
    }
  }
}

/**
 * Draft-only player preset.
 * `profile` may be passed by the editor and is ignored here: current-star
 * presets fill from owned stars (`car.raw.star`).
 */
export function applyPlayerPreset(kind, {car, reference} = {}) {
  switch (kind) {
    case 'stock':
      if (!reference) return blocked('Reference missing');
      return ready(emptyStockParts(), 0, reference);
    case 'regulars_maxed_current': {
      const current = currentStarContext(car, reference, {epicRequired: false});
      if (!current.ok) return current;
      return ready(withEpic(current.regulars, car?.parts, current.limits, 'preserve'), current.owned, reference);
    }
    case 'maxed_custom_eip': {
      const current = currentStarContext(car, reference, {epicRequired: true});
      if (!current.ok) return current;
      return ready(withEpic(current.regulars, car?.parts, current.limits, 'clamp'), current.owned, reference);
    }
    case 'fully_upgraded_current': {
      const current = currentStarContext(car, reference, {epicRequired: true});
      if (!current.ok) return current;
      return ready(withEpic(current.regulars, car?.parts, current.limits, 'cap'), current.owned, reference);
    }
    case 'gold_max': {
      if (!reference) return blocked('Reference missing');
      const maxStars = maxStarsOf(car, reference);
      const owned = ownedStars(car);
      if (!Number.isInteger(maxStars) || owned !== maxStars) return blocked('Requires owning max stars');
      const parts = maxPartsFromReference(reference);
      if (!parts) return blocked('Reference schedule incomplete');
      return ready(parts, maxStars, reference);
    }
    default: {
      const unknown = /** @type {never} */ (kind);
      throw new Error('Unknown player preset: ' + unknown);
    }
  }
}

export function playerPresetOptions(car, reference, draftProfile) {
  return PLAYER_PRESET_KINDS.map((kind) => {
    const result = applyPlayerPreset(kind, {car, reference, profile: draftProfile});
    return {kind, label: presetLabel(kind), ok: result.ok, reason: result.reason};
  });
}

/**
 * Recorded installed counts that exceed a known cap. Unknown installed or an
 * unknown cap never conflicts. Order: attribute, then stage/common/rare/epic.
 */
export function draftConflicts(parts, limits) {
  if (!isObject(parts) || !isObject(limits)) return [];
  const conflicts = [];
  for (const attribute of STOCK_PART_METRICS) {
    for (const kind of STOCK_PART_KINDS) {
      const installed = parts[attribute]?.[kind];
      const limit = limits[attribute]?.[kind];
      if (knownCount(installed) && knownCount(limit) && installed > limit) {
        conflicts.push({attribute, kind, installed, limit});
      }
    }
  }
  return conflicts;
}

/**
 * Re-point a draft at another star. Only limits change: recorded parts and
 * every other draft field (values, observations, inventory) are carried over.
 * Parts above the new caps are reported in `conflicts`; nothing is clamped.
 * `capsUnknown` means the new star's regular caps could not be resolved.
 */
export function retargetOwnedStars(draft, stars, reference) {
  const parts = draft?.parts == null ? draft?.parts : structuredClone(draft.parts);
  const limits = limitsAtStar(reference, stars);
  return {
    ...draft,
    profile: stars,
    parts,
    limits,
    conflicts: draftConflicts(parts, limits),
    capsUnknown: !regularsKnown(limits),
  };
}

/** Selected reference profile changes comparison limits. Recorded parts stay. */
export function retargetDraftProfile(draft, profile, reference) {
  return retargetOwnedStars(draft, profile, reference);
}

export const UPGRADE_STATUS_KINDS = [
  'stock',
  'partially_upgraded',
  'maxed_no_eip',
  'maxed_custom_eip',
  'fully_upgraded_current',
  'gold_max',
];

/**
 * Player upgrade status. `partially_upgraded` keeps the recorded/draft parts
 * and only resolves owned-star caps; `maxed_no_eip` is the regulars-only fill.
 * Everything else delegates to the draft-only player presets.
 */
export function applyUpgradeStatus(kind, {car, reference, draft} = {}) {
  switch (kind) {
    case 'stock':
    case 'maxed_custom_eip':
    case 'fully_upgraded_current':
    case 'gold_max':
      return applyPlayerPreset(kind, {car, reference});
    case 'maxed_no_eip':
      return applyPlayerPreset('regulars_maxed_current', {car, reference});
    case 'partially_upgraded': {
      const current = currentStarContext(car, reference, {epicRequired: false});
      if (!current.ok) return current;
      const source = draft?.parts ?? car?.parts;
      const parts = source == null ? {} : structuredClone(source);
      return ready(parts, current.owned, reference);
    }
    default: {
      const unknown = /** @type {never} */ (kind);
      throw new Error('Unknown upgrade status: ' + unknown);
    }
  }
}

function statusLabel(kind) {
  switch (kind) {
    case 'stock':
      return presetLabel('stock');
    case 'partially_upgraded':
      return 'Partially upgraded';
    case 'maxed_no_eip':
      return 'Maxed without EIPs';
    case 'maxed_custom_eip':
      return presetLabel('maxed_custom_eip');
    case 'fully_upgraded_current':
      return presetLabel('fully_upgraded_current');
    case 'gold_max':
      return presetLabel('gold_max');
    default: {
      const unknown = /** @type {never} */ (kind);
      throw new Error('Unknown upgrade status: ' + unknown);
    }
  }
}

function sameDraft(a, b) {
  return JSON.stringify([a.profile, a.parts, a.limits]) === JSON.stringify([b.profile, b.parts, b.limits]);
}

/**
 * Upgrade-status chips in design order. When both full-max statuses resolve
 * to the identical configuration (owned stars = max stars) they collapse into
 * one `gold_max` option; otherwise both stay, each with its own gate.
 */
export function upgradeStatusOptions(car, reference, draft) {
  const results = new Map(UPGRADE_STATUS_KINDS.map((kind) => [kind, applyUpgradeStatus(kind, {car, reference, draft})]));
  const current = results.get('fully_upgraded_current');
  const gold = results.get('gold_max');
  const collapse = current.ok && gold.ok && sameDraft(current.draft, gold.draft);
  return UPGRADE_STATUS_KINDS
    .filter((kind) => !(collapse && kind === 'fully_upgraded_current'))
    .map((kind) => {
      const result = results.get(kind);
      const option = {kind, label: statusLabel(kind), ok: result.ok, reason: result.reason};
      if (collapse && kind === 'gold_max') {
        return {...option, label: 'Fully upgraded (gold-max)', collapses: ['fully_upgraded_current', 'gold_max']};
      }
      return option;
    });
}
