import {epicCapBlockReason, knownEpicCapsAt} from './owned-star-slot-limits.js';
import {preview} from './quick-config.js';
import {RANK_EFFECT_ISSUE} from './upgrade-effects.js';

const PERF = ['top_speed_mph', 'acceleration', 'handling', 'nitro'];

function performanceOnlyCandidate(result, manualRank) {
  const stats = {...result.stats, rank: null};
  const fieldStatus = {...(result.fieldStatus || {})};
  if (fieldStatus.rank) fieldStatus.rank = 'manual_rank_preserved';
  return {
    ...result,
    stats,
    fieldStatus,
    rankReview: {
      manualRank,
      calculatedRank: result.stats.rank ?? null,
      note: 'Imported manual rank preserved. Calculated reference rank is not applied — discrepancy may reflect upgrades, EIPs, modifiers or observation error. Review before verifying.',
    },
  };
}

/** Imported settings remain hints. Manual ranks never receive calculated rank substitutes. */
export function planBatch(cars, catalog) {
  return cars.filter((c) => c.active).map((c) => {
    const r = catalog[c.raw.carId];
    const p = c.raw.upgStar;
    let missing = {};
    let reason = null;
    let result = {stats: {}, issues: [], fieldStatus: {}};

    if (c.raw.evo || c.raw.oc) {
      reason = 'modifier configuration';
      result = preview(c, r, p, missing);
    } else if (c.raw.noEip && p > 0) {
      const slots = knownEpicCapsAt(r, p);
      if (!slots) reason = epicCapBlockReason(r, p);
      else missing = {...slots};
      result = preview(c, r, p, missing);
      if (!reason && (!r || Object.values(result.stats).some((x) => x == null) || result.issues.length)) {
        reason = 'Incomplete reference';
      }
    } else if (c.raw.manualRank != null) {
      result = preview(c, r, p, missing);
      const perfOk = PERF.every((k) => typeof result.stats[k] === 'number') && result.issues.every((x) => x.startsWith(RANK_EFFECT_ISSUE)) && r;
      if (perfOk) {
        result = performanceOnlyCandidate(result, c.raw.manualRank);
        reason = null;
      } else {
        reason = 'Manual rank override';
      }
    } else {
      result = preview(c, r, p, missing);
      if (!r || Object.values(result.stats).some((x) => x == null) || result.issues.length) {
        reason = 'Incomplete reference';
      }
    }

    return {
      id: c.raw.carId,
      name: c.raw.car,
      profile: p,
      missing,
      result,
      reason,
      revision: c.revision,
      performanceOnly: !!(result.rankReview && !reason),
    };
  });
}

export function applyBatch(state, ids, {catalog} = {}) {
  const next = structuredClone(state);
  const calcCatalog = catalog || next.catalog;
  const selected = new Set(ids);
  for (const row of planBatch(next.cars, calcCatalog)) {
    if (!selected.has(row.id) || row.reason) continue;
    const c = next.cars.find((x) => x.raw.carId === row.id);
    const reference = calcCatalog[row.id];
    // Never mutate imported manualRank or verified observations.
    c.quickCandidate = {
      profile: row.profile,
      missing: row.missing,
      ...row.result,
      revision: c.revision,
      recorded: new Date().toISOString(),
      performanceOnly: !!row.performanceOnly,
      calculation_policy_release: reference?.release_id ?? null,
      calculation_policy_provider: reference?.provider ?? null,
    };
  }
  return next;
}
