import {readCompatibleStockStats} from './installed-build.js';
import {readGoldMaxReferenceMetrics, readPublishedEndpointMetrics} from './published-endpoint-metrics.js';
import {resolveOwnedStarSlotLimits} from './owned-star-slot-limits.js';
import {resolveEffectiveEndpointProvider} from './standard-endpoint-preference.js';

export const attributes = ['top_speed', 'acceleration', 'handling', 'nitro'];

/** Blocker prefix for rank-only gaps; performance fields may still be resolved. */
export const RANK_EFFECT_ISSUE = 'Rank effect unavailable';

const keys = attributes.map((a) => (a === 'top_speed' ? 'top_speed_mph' : a));
const finite = (x) => typeof x === 'number' && Number.isFinite(x);
const int = (x) => Number.isInteger(x) && x >= 0;
const statKey = (a) => (a === 'top_speed' ? 'top_speed_mph' : a);

/**
 * Slot-specific upgrade effect record.
 * statValidated / rankValidated are independent gates. `validated` is the legacy
 * alias for statValidated and never authorizes rank subtraction.
 * Unvalidated means published/derived candidate only — never auto-promoted.
 */
export function effectRecord({
  carId,
  gameVersion = 'unknown',
  attribute,
  profile,
  upgradeType = 'epic',
  rarity = 'epic',
  slot,
  statContribution = null,
  rankContribution = null,
  installationCost = null,
  eligibility = {},
  evidence = {},
  validated = false,
  statValidated = validated,
  rankValidated = false,
} = {}) {
  if (!carId || !attributes.includes(attribute) || !int(profile) || profile < 1 || profile > 6) {
    throw new Error('Invalid effect identity');
  }
  if (!int(slot) || slot < 1) throw new Error('Invalid slot index');
  if (statValidated === true && !(finite(statContribution) && statContribution >= 0)) {
    throw new Error('Validated effects require non-negative stat contribution');
  }
  if (rankValidated === true && !int(rankContribution)) {
    throw new Error('Rank-validated effects require a non-negative integer rank contribution');
  }
  return {
    carId,
    gameVersion,
    attribute,
    profile,
    upgradeType,
    rarity,
    slot,
    statContribution: finite(statContribution) ? statContribution : null,
    rankContribution: Number.isInteger(rankContribution) && rankContribution >= 0 ? rankContribution : null,
    installationCost: Number.isSafeInteger(installationCost) ? installationCost : null,
    eligibility,
    evidence: {
      provenance: evidence.provenance || 'unspecified',
      method: evidence.method || 'unknown',
      notes: evidence.notes || null,
    },
    validated: statValidated === true,
    statValidated: statValidated === true,
    rankValidated: rankValidated === true,
  };
}

/** Derive unvalidated uniform-per-slot candidates from full max profile vs no-EIP endpoint. */
export function deriveEpicPackageCandidates(reference, {gameVersion = 'unknown'} = {}) {
  const maxStars = reference?.max_stars;
  const full = reference?.star_profiles?.[maxStars] || reference?.raw?.star_profiles?.[maxStars];
  const noEip = reference?.no_eip_stats || reference?.raw?.no_eip_stats;
  if (!int(maxStars) || !full?.stats || !noEip || !full.epic) return {effects: [], status: 'endpoint_unavailable'};
  const effects = [];
  for (const a of attributes) {
    const slots = full.epic[a];
    if (!int(slots) || slots === 0) continue;
    const sk = statKey(a);
    const totalStat = finite(full.stats[sk]) && finite(noEip[sk]) ? Number((full.stats[sk] - noEip[sk]).toFixed(8)) : null;
    const totalRank = int(full.stats.rank) && int(noEip.rank) ? full.stats.rank - noEip.rank : null;
    if (totalStat == null || totalStat < 0) continue;
    const per = Number((totalStat / slots).toFixed(8));
    const rankPer = totalRank == null ? null : (Number.isInteger(totalRank / slots) ? totalRank / slots : null);
    for (let slot = 1; slot <= slots; slot++) {
      effects.push(effectRecord({
        carId: reference.car_id,
        gameVersion,
        attribute: a,
        profile: maxStars,
        slot,
        statContribution: per,
        rankContribution: rankPer,
        evidence: {
          provenance: 'derived-from-max-full-vs-no-eip',
          method: 'uniform_package_average',
          notes: 'Candidate only; not independently validated slot evidence',
        },
        statValidated: false,
        rankValidated: false,
      }));
    }
  }
  return {effects, status: effects.length ? 'unvalidated_candidates' : 'no_epic_slots'};
}

const isStatValidated = (e) => (e.statValidated ?? e.validated) === true;
const isRankValidated = (e) => e.rankValidated === true && int(e.rankContribution);

function endpointStats(node) {
  if (!node) return null;
  const out = {rank: null};
  for (const k of keys) out[k] = finite(node[k]) && node[k] > 0 ? node[k] : null;
  out.rank = int(node.rank) && node.rank > 0 ? node.rank : (Number.isInteger(node.rank) && node.rank > 0 ? node.rank : null);
  if (finite(node.rank) && Number.isInteger(node.rank) && node.rank > 0) out.rank = node.rank;
  return out;
}

/** Epic cap per attribute at one star; null where the shared resolver reports unknown or conflict. */
function epicCapsAt(reference, stars) {
  const {limits} = resolveOwnedStarSlotLimits(reference, stars);
  return Object.fromEntries(attributes.map((a) => [a, limits[a].epic]));
}

/** Stock unlocks no epic slots; other profiles use the resolver at that star. */
function profileEpicCaps(reference, profile) {
  return profile === 0 ? Object.fromEntries(attributes.map((a) => [a, 0])) : epicCapsAt(reference, profile);
}

function fieldStatus(stats) {
  return Object.fromEntries(['rank', ...keys].map((k) => [k, stats[k] == null ? 'unknown' : 'resolved']));
}

/**
 * Deterministic configuration calculator.
 * Direct endpoints preferred. Validated effects only for partial EIP subtraction.
 * Unvalidated candidates never invent confirmed values.
 */
export function calculateConfiguration(car, reference, profile, missing = {}, {
  effects = [],
  gameVersion = 'unknown',
  totalEipCount = null,
  workspaceEndpointPref = null,
} = {}) {
  const {selectedProvider} = resolveEffectiveEndpointProvider(car, workspaceEndpointPref);
  const result = {
    stats: {rank: null, ...Object.fromEntries(keys.map((k) => [k, null]))},
    fieldStatus: {},
    blockers: [],
    provenance: [],
    availableEpics: null,
    lockedSlots: {},
    candidates: [],
    source: 'reference calculation',
    release: reference?.release_id ?? null,
  };
  const fail = (msg) => {
    result.blockers.push(msg);
    result.fieldStatus = fieldStatus(result.stats);
    return result;
  };

  if (!car || car.raw?.evo || car.raw?.oc) return fail('EVO/overclock requires separate observation');
  if (!int(profile) || profile > car.raw.star || (reference?.max_stars != null && profile > reference.max_stars)) {
    return fail('Profile exceeds owned stars');
  }
  if (!reference) return fail('Reference missing');
  const blocked = !!reference.raw?.calculation_blocked;
  // Metric-scoped published endpoints may still publish agreeing numbers under calculation_blocked.
  // Partial subtraction stays blocked — that path invents a value.
  if (blocked && profile !== 0) {
    const direct = !missing || (typeof missing === 'object' && !Array.isArray(missing)
      && attributes.every((attribute) => (missing[attribute] ?? 0) === 0));
    if (direct) {
      const maxStars = reference.max_stars ?? reference.raw?.max_stars;
      const read = Number.isInteger(maxStars) && profile === maxStars
        ? readGoldMaxReferenceMetrics(reference, {selectedProvider})
        : readPublishedEndpointMetrics(reference, {
          endpoint: 'star_profile',
          stars: profile,
          selectedProvider,
        });
      if (read.ok) {
        result.stats = read.stats;
        result.provenance.push({
          method: 'published_endpoint',
          endpoint: Number.isInteger(maxStars) && profile === maxStars ? 'max_stats' : `star_profile_${profile}`,
          withheld: read.withheld,
          providerSelection: read.providerSelection,
          selectedProvider,
        });
        result.fieldStatus = fieldStatus(result.stats);
        if (read.providerSelection?.required) {
          result.blockers.push('Provider disagreement on some published metrics');
        }
        return result;
      }
    }
    return fail('Conflicting catalog fields require review');
  }
  if (reference.raw?.game_version_compatible === false) return fail('Game version incompatible');
  if (reference.raw?.game_version_compatible !== true && (reference.raw?.game_version === 'unknown' || reference.game_version === 'unknown')) {
    result.blockers.push('Game version compatibility not confirmed');
  }

  if (totalEipCount != null) {
    if (!int(totalEipCount)) return fail('Invalid total EIP count');
    result.blockers.push('Total EIP count is ambiguous; provide per-attribute missing counts');
    result.candidates = enumerateEipDistributions(reference, profile, totalEipCount);
    result.fieldStatus = fieldStatus(result.stats);
    return result;
  }

  if (!missing || typeof missing !== 'object' || Array.isArray(missing) || Object.keys(missing).some((k) => !attributes.includes(k))) {
    return fail('Invalid missing EIP fields');
  }

  const maxStars = reference.max_stars;
  const starProfiles = reference.raw?.star_profiles || reference.star_profiles || {};
  const p = profile === 0
    ? {stats: reference.stock_stats || reference.raw?.stock_stats}
    : starProfiles[profile];
  if (!p && profile !== 0) return fail('Star profile unavailable');
  const epicCaps = profileEpicCaps(reference, profile);
  result.availableEpics = attributes.some((a) => epicCaps[a] != null) ? epicCaps : null;

  // Future locked slots: EIP counts available only after owning higher stars.
  if (int(maxStars)) {
    const ownedEpic = epicCapsAt(reference, car.raw.star);
    const maxEpic = epicCapsAt(reference, maxStars);
    for (const a of attributes) {
      if (!int(ownedEpic[a]) || !int(maxEpic[a])) continue;
      const extra = maxEpic[a] - ownedEpic[a];
      if (extra > 0) result.lockedSlots[a] = extra;
    }
  }

  const allMissing = attributes.every((a) => int(epicCaps[a]) && (missing[a] ?? 0) === epicCaps[a]);
  const noneMissing = attributes.every((a) => (missing[a] ?? 0) === 0);

  if (profile === 0) {
    if (blocked) {
      const stockRead = readCompatibleStockStats(reference, {
        ownedStars: car.raw?.star,
        packageProfile: 0,
        parts: car.parts,
        selectedProvider,
      });
      if (!stockRead.ok) return fail('Conflicting catalog fields require review');
      result.stats = stockRead.stats;
      result.provenance.push({
        method: 'compatible_stock_stats',
        endpoint: 'stock',
        withheld: stockRead.withheld,
        metricProvenance: stockRead.provenance,
        selectedProvider,
      });
      result.fieldStatus = fieldStatus(result.stats);
      return result;
    }
    const stats = endpointStats(p?.stats);
    if (!stats) return fail('Stock endpoint unavailable');
    result.stats = stats;
    result.provenance.push({method: 'direct_endpoint', endpoint: 'stock'});
    result.fieldStatus = fieldStatus(result.stats);
    return result;
  }

  if (noneMissing) {
    const stats = endpointStats(p.stats);
    if (!stats) return fail('Star profile endpoint unavailable');
    result.stats = stats;
    result.provenance.push({method: 'direct_endpoint', endpoint: `star_profile_${profile}`});
    result.fieldStatus = fieldStatus(result.stats);
    return result;
  }

  if (profile === maxStars && allMissing && (reference.raw?.no_eip_stats || reference.no_eip_stats)) {
    const stats = endpointStats(reference.raw?.no_eip_stats || reference.no_eip_stats);
    if (!stats) return fail('No-EIP endpoint unavailable');
    result.stats = stats;
    result.provenance.push({method: 'direct_endpoint', endpoint: 'no_eip'});
    result.fieldStatus = fieldStatus(result.stats);
    return result;
  }

  // Partial EIP path — validated effects only.
  let rank = p.stats?.rank;
  let rankKnown = finite(rank) && Number.isInteger(rank);
  const base = endpointStats(p.stats) || {rank: null, ...Object.fromEntries(keys.map((k) => [k, null]))};
  result.stats = {...base};
  result.provenance.push({method: 'profile_endpoint_minus_validated_effects', endpoint: `star_profile_${profile}`});

  for (const a of attributes) {
    const n = missing[a] ?? 0;
    const limit = epicCaps[a];
    const sk = statKey(a);
    if (!int(n) || (n > 0 && (!int(limit) || n > limit))) {
      result.blockers.push('Invalid missing count: ' + a);
      result.stats[sk] = null;
      rankKnown = false;
      continue;
    }
    if (!n) continue;

    const slotEffects = effects
      .filter((e) => e.carId === (reference.car_id || car.raw.carId) && e.attribute === a && e.profile === profile && e.upgradeType === 'epic')
      .filter((e) => e.gameVersion === gameVersion || e.gameVersion === 'unknown' || gameVersion === 'unknown');

    const validated = slotEffects.filter((e) => isStatValidated(e) && finite(e.statContribution));
    const candidates = slotEffects.filter((e) => !isStatValidated(e));
    if (candidates.length) result.candidates.push(...candidates);

    if (validated.length < n) {
      result.blockers.push('Stat effect unavailable: ' + a);
      result.stats[sk] = null;
      rankKnown = false;
      // Keep candidate averages visible but unused.
      continue;
    }

    // Remove the highest slots first (missing the last installed parts).
    const ordered = [...validated].sort((x, y) => y.slot - x.slot).slice(0, n);
    const gain = ordered.reduce((s, e) => s + e.statContribution, 0);
    if (finite(base[sk])) result.stats[sk] = Number((base[sk] - gain).toFixed(8));
    else result.stats[sk] = null;

    // Rank is gated independently of stats: every applied effect needs rank_validated + integer rank.
    if (ordered.every(isRankValidated) && rankKnown) {
      rank -= ordered.reduce((s, e) => s + e.rankContribution, 0);
    } else {
      rankKnown = false;
      result.blockers.push(`${RANK_EFFECT_ISSUE}: ${a}`);
    }
  }

  result.stats.rank = rankKnown && Number.isInteger(rank) && rank > 0 ? rank : null;
  for (const k of keys) {
    if (result.stats[k] != null && result.stats[k] <= 0) {
      result.stats[k] = null;
      result.blockers.push('Invalid calculated value: ' + k);
    }
  }
  result.fieldStatus = fieldStatus(result.stats);
  return result;
}

export function enumerateEipDistributions(reference, profile, totalEipCount, {limit = 50} = {}) {
  if (!int(profile)) return [];
  const epic = profileEpicCaps(reference, profile);
  const caps = attributes.map((a) => epic[a]);
  if (caps.some((c) => !int(c))) return [];
  const maxTotal = caps.reduce((s, c) => s + c, 0);
  if (totalEipCount > maxTotal) return [];
  const out = [];
  function walk(i, remaining, acc) {
    if (out.length >= limit) return;
    if (i === attributes.length) {
      if (remaining === 0) out.push({...acc});
      return;
    }
    const a = attributes[i];
    for (let n = 0; n <= Math.min(caps[i], remaining); n++) {
      acc[a] = n;
      walk(i + 1, remaining - n, acc);
    }
  }
  walk(0, totalEipCount, {});
  return out;
}
