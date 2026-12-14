/**
 * Installed-count packages read from a complete upgrade_costs schedule.
 * Shared by the owned-star resolver and the selected-profile presets.
 */
import {STOCK_PART_METRICS, STOCK_PART_KINDS, emptyStockParts} from './stock-config.js';

export const EIP_STATES = new Set(['all_installed', 'none_installed', 'unknown']);

function costRows(ref) {
  const rows = ref?.raw?.upgrade_costs ?? ref?.upgrade_costs;
  return Array.isArray(rows) ? rows : null;
}

function scheduleComplete(ref) {
  const rows = costRows(ref);
  return (ref?.raw?.upgrade_costs_complete === true || ref?.upgrade_costs_complete === true)
    && Array.isArray(rows) && rows.length > 0;
}

/**
 * Installed counts for required_stars <= profileStars.
 * EIP: all_installed | none_installed | unknown (epic fields null).
 */
export function partsThroughProfile(ref, profileStars, eipState = 'unknown') {
  if (!scheduleComplete(ref) || !Number.isInteger(profileStars) || profileStars < 1) return null;
  if (!EIP_STATES.has(eipState)) return null;
  const rows = costRows(ref);
  const parts = emptyStockParts();
  for (const metric of STOCK_PART_METRICS) {
    for (const kind of STOCK_PART_KINDS) {
      if (kind === 'epic' && eipState === 'unknown') parts[metric][kind] = null;
      else parts[metric][kind] = 0;
    }
  }
  for (const r of rows) {
    if (!Number.isInteger(r.required_stars) || r.required_stars > profileStars) continue;
    if (!STOCK_PART_METRICS.includes(r.metric) || !STOCK_PART_KINDS.includes(r.kind)) continue;
    if (!Number.isInteger(r.slot) || r.slot < 1) continue;
    if (r.kind === 'epic') {
      if (eipState === 'unknown') continue;
      if (eipState === 'none_installed') continue;
      parts[r.metric].epic = Math.max(parts[r.metric].epic, r.slot);
    } else {
      parts[r.metric][r.kind] = Math.max(parts[r.metric][r.kind], r.slot);
    }
  }
  return parts;
}

function conflictsOf(ref) {
  return [ref?.raw?.conflicts, ref?.conflicts].flatMap((list) => (Array.isArray(list) ? list : []));
}

function patternConflict(ref, profileStars) {
  const star = String(profileStars);
  for (const entry of conflictsOf(ref)) {
    const path = entry?.path;
    if (path === 'star_profiles' || path === `star_profiles.${star}`) return true;
    if (typeof path !== 'string' || !path.startsWith(`star_profiles.${star}.`)) continue;
    const section = path.split('.')[2];
    if (section === 'stage' || section === 'common' || section === 'rare' || section === 'epic') return true;
  }
  return false;
}

function readProfile(profiles, profileStars) {
  if (!profiles || typeof profiles !== 'object' || Array.isArray(profiles)) return null;
  return profiles[profileStars] ?? profiles[String(profileStars)] ?? null;
}

function knownCount(value) {
  return Number.isInteger(value) && value >= 0 ? value : null;
}

function gridFromProfile(profile, eipState) {
  if (!profile || typeof profile !== 'object') return null;
  const stage = knownCount(profile.stage);
  if (stage == null || !profile.common || typeof profile.common !== 'object' || !profile.rare || typeof profile.rare !== 'object') {
    return null;
  }
  if (eipState === 'all_installed' && (!profile.epic || typeof profile.epic !== 'object')) return null;
  const parts = emptyStockParts();
  for (const metric of STOCK_PART_METRICS) {
    const common = knownCount(profile.common[metric]);
    const rare = knownCount(profile.rare[metric]);
    if (common == null || rare == null) return null;
    let epic = null;
    if (eipState === 'none_installed') epic = 0;
    else if (eipState === 'all_installed') {
      epic = knownCount(profile.epic[metric]);
      // Missing epic counts stay missing. Never substitute an implicit zero.
      if (epic == null) return null;
    }
    parts[metric] = {stage, common, rare, epic};
  }
  return parts;
}

/**
 * Complete package counts from published star_profiles[N] pattern fields.
 * Null when the pattern is missing, partial, or itself in conflict.
 * Does not read upgrade costs and does not invent counts.
 */
export function partsFromStarProfile(ref, profileStars, eipState = 'unknown') {
  if (!Number.isInteger(profileStars) || profileStars < 1) return null;
  if (!EIP_STATES.has(eipState)) return null;
  if (patternConflict(ref, profileStars)) return null;
  const raw = readProfile(ref?.raw?.star_profiles, profileStars);
  const top = readProfile(ref?.star_profiles, profileStars);
  if (raw && top) {
    const fromRaw = gridFromProfile(raw, eipState);
    const fromTop = gridFromProfile(top, eipState);
    if (!fromRaw || !fromTop || JSON.stringify(fromRaw) !== JSON.stringify(fromTop)) return null;
    return fromRaw;
  }
  return gridFromProfile(raw || top, eipState);
}

function partsFromRows(rows, profileStars, eipState) {
  if (!Array.isArray(rows) || rows.length === 0) return null;
  return partsThroughProfile({
    upgrade_costs: rows,
    upgrade_costs_complete: true,
  }, profileStars, eipState);
}

function costAlternatives(ref) {
  const hit = conflictsOf(ref).find((entry) => entry?.path === 'upgrade_costs');
  if (!hit || !Array.isArray(hit.alternatives)) return [];
  return hit.alternatives
    .filter((alt) => Array.isArray(alt?.value) && alt.value.length > 0)
    .map((alt) => ({source: String(alt.source), rows: alt.value}));
}

function sameParts(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

/**
 * Package counts that survive an upgrade_costs conflict.
 * Merged-complete schedules win. Otherwise a published star-profile pattern is used
 * when every derivable provider schedule agrees with it. Agreeing provider schedules
 * are used only when the profile has no pattern. Disagreeing schedules withhold.
 * upgrade_costs_complete and calculation_blocked are not rewritten.
 */
export function compatiblePackageParts(ref, profileStars, eipState = 'unknown') {
  const strict = partsThroughProfile(ref, profileStars, eipState);
  if (strict) {
    return {
      parts: strict,
      provenance: {source: 'upgrade_costs', costConflict: false, sources: [], scheduleAgreement: 'merged'},
    };
  }
  const costConflict = conflictsOf(ref).some((entry) => (
    entry?.path === 'upgrade_costs' || entry?.path === 'upgrade_costs_complete'
  ));
  const profileParts = partsFromStarProfile(ref, profileStars, eipState);
  const alternatives = costAlternatives(ref).map((alt) => ({
    source: alt.source,
    parts: partsFromRows(alt.rows, profileStars, eipState),
  }));
  const derived = alternatives.filter((alt) => alt.parts);
  const distinct = [];
  for (const alt of derived) {
    if (!distinct.some((item) => sameParts(item.parts, alt.parts))) distinct.push(alt);
  }
  if (profileParts) {
    if (derived.length > 0 && !distinct.every((item) => sameParts(item.parts, profileParts))) return null;
    return {
      parts: profileParts,
      provenance: {
        source: 'star_profile',
        costConflict,
        sources: derived.map((item) => item.source).sort(),
        scheduleAgreement: derived.length === 0 ? 'absent' : (distinct.length === 1 ? 'agree' : 'disagree'),
      },
    };
  }
  if (distinct.length === 1 && alternatives.length > 0 && derived.length === alternatives.length) {
    return {
      parts: distinct[0].parts,
      provenance: {
        source: 'agreeing_provider_schedules',
        costConflict: true,
        sources: derived.map((item) => item.source).sort(),
        scheduleAgreement: 'agree',
      },
    };
  }
  return null;
}

/** Highest slot per metric/kind across the whole schedule. Null when the schedule is incomplete. */
export function scheduleMaxParts(ref) {
  if (!scheduleComplete(ref)) return null;
  const parts = emptyStockParts();
  for (const r of costRows(ref)) {
    if (!STOCK_PART_METRICS.includes(r.metric)) continue;
    if (!STOCK_PART_KINDS.includes(r.kind)) continue;
    if (!Number.isInteger(r.slot) || r.slot < 1) continue;
    parts[r.metric][r.kind] = Math.max(parts[r.metric][r.kind], r.slot);
  }
  return parts;
}
