// All performance values use the existing workspace units (mph for speed).
import {resolveOwnedStarSlotLimits} from './owned-star-slot-limits.js';
import {attributes, calculateConfiguration, deriveEpicPackageCandidates, effectRecord} from './upgrade-effects.js';

export {attributes};
const keys = attributes.map((x) => (x === 'top_speed' ? 'top_speed_mph' : x));
const finite = (x) => typeof x === 'number' && Number.isFinite(x);
const int = (x) => Number.isInteger(x) && x >= 0;

function effectsFromReference(reference, profile, carIdHint) {
  const carId = reference?.car_id || reference?.raw?.carId || carIdHint;
  if (!carId) return [];
  const gameVersion = reference?.raw?.game_version || reference?.game_version || 'unknown';
  const out = [];
  const epic = reference?.raw?.epic_effects || reference?.epic_effects || {};
  const targetProfile = int(profile) && profile > 0
    ? profile
    : (int(reference?.max_stars) ? reference.max_stars : null);
  if (!targetProfile) return out;
  const {limits} = resolveOwnedStarSlotLimits(reference, targetProfile);
  for (const a of attributes) {
    const e = epic[a];
    if (!e) continue;
    const slots = limits[a].epic;
    if (!int(slots) || !slots) continue;
    for (let slot = 1; slot <= slots; slot++) {
      out.push(effectRecord({
        carId,
        gameVersion,
        attribute: a,
        profile: targetProfile,
        slot,
        statContribution: e.stat_gain,
        rankContribution: e.rank_gain,
        statValidated: e.stat_validated === true,
        rankValidated: e.rank_validated === true && int(e.rank_gain),
        evidence: {provenance: 'catalog.epic_effects', method: e.stat_validated === true ? 'validated' : 'published_unvalidated'},
      }));
    }
  }
  if (!out.some((e) => e.statValidated)) {
    const derived = deriveEpicPackageCandidates({...reference, car_id: carId}, {gameVersion});
    out.push(...derived.effects);
  }
  return out;
}

export function preview(car, reference, profile, missing = {}, options = {}) {
  const carId = car?.raw?.carId || reference?.car_id;
  const calc = calculateConfiguration(car, reference, profile, missing, {
    effects: options.effects || effectsFromReference(reference, profile, carId),
    gameVersion: options.gameVersion || reference?.raw?.game_version || reference?.game_version || 'unknown',
    totalEipCount: options.totalEipCount ?? null,
    workspaceEndpointPref: options.workspaceEndpointPref ?? null,
  });
  return {
    stats: calc.stats,
    issues: calc.blockers,
    slots: calc.availableEpics,
    lockedSlots: calc.lockedSlots,
    fieldStatus: calc.fieldStatus,
    provenance: calc.provenance,
    candidates: calc.candidates,
    source: calc.source,
    release: calc.release,
  };
}

export function applyQuick(state, id, profile, missing, {catalog} = {}) {
  const next = structuredClone(state);
  const c = next.cars.find((x) => x.active && x.raw.carId === id);
  if (!c) throw Error('Car unavailable');
  const calcCatalog = catalog || next.catalog;
  const reference = calcCatalog[id];
  const result = preview(c, reference, profile, missing);
  if (
    reference?.raw?.calculation_blocked === true
    || reference?.calculation_blocked === true
    || result.stats && Object.values(result.stats).every((x) => x === null)
    || c.raw.evo || c.raw.oc
    || !int(profile) || profile > c.raw.star
    || !reference
    || (profile !== 0 && !reference.raw?.star_profiles?.[profile] && !reference.star_profiles?.[profile])
    || result.issues.some((x) => x.startsWith('Invalid'))
  ) throw Error(result.issues.join('; ') || 'Calculation unavailable');
  // A proposal is not an observed configuration. Never change original import or verified stats.
  // Persisted default catalog stays untouched — selected calculation catalog is recorded via release/provenance.
  c.quickCandidate = {
    profile,
    missing: structuredClone(missing),
    ...result,
    revision: c.revision,
    recorded: new Date().toISOString(),
    calculation_policy_release: reference.release_id ?? null,
    calculation_policy_provider: reference.provider ?? null,
  };
  return next;
}

export function coverage(cars, catalog) {
  return cars.filter((c) => c.active).map((c) => {
    const r = catalog[c.raw.carId];
    const p = preview(c, r, c.raw.upgStar);
    return {
      id: c.raw.carId,
      name: c.raw.car,
      owned: c.raw.star,
      profile: c.raw.upgStar,
      matched: !!r,
      complete: Object.values(p.stats).every(finite),
      issues: p.issues,
      fieldStatus: p.fieldStatus,
    };
  });
}
