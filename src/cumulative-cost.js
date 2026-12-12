/**
 * Read-only reconciliation of star_profiles[S].cumulative_cost against the
 * detailed upgrade_costs schedule. Never substitutes cumulative package cost
 * for remaining partial-build accounting.
 */
import {STOCK_PART_KINDS, STOCK_PART_METRICS} from './stock-config.js';

function costRows(reference) {
  const rows = reference?.raw?.upgrade_costs ?? reference?.upgrade_costs;
  return Array.isArray(rows) ? rows : null;
}

function costsComplete(reference) {
  const rows = costRows(reference);
  return (reference?.raw?.upgrade_costs_complete === true || reference?.upgrade_costs_complete === true)
    && Array.isArray(rows) && rows.length > 0;
}

function profileAt(reference, star) {
  const maps = [reference?.raw?.star_profiles, reference?.star_profiles];
  for (const map of maps) {
    if (!map || typeof map !== 'object') continue;
    const profile = map[star] ?? map[String(star)];
    if (profile) return profile;
  }
  return null;
}

function scheduleSumThrough(rows, star) {
  const byKey = new Map();
  for (const row of rows) {
    if (!STOCK_PART_METRICS.includes(row?.metric) || !STOCK_PART_KINDS.includes(row?.kind)) continue;
    if (!Number.isInteger(row.slot) || row.slot < 1) continue;
    if (!Number.isSafeInteger(row.credits) || row.credits < 0) return {ok: false, sum: null};
    if (!Number.isInteger(row.required_stars) || row.required_stars < 0) return {ok: false, sum: null};
    if (row.required_stars > star) continue;
    const key = `${row.metric}\0${row.kind}\0${row.slot}`;
    const previous = byKey.get(key);
    if (!previous) {
      byKey.set(key, row);
      continue;
    }
    if (previous.credits !== row.credits) return {ok: false, sum: null};
    if (row.required_stars < previous.required_stars) byKey.set(key, row);
  }
  let sum = 0;
  for (const row of byKey.values()) sum += row.credits;
  return {ok: true, sum};
}

/**
 * @returns {{
 *   status: 'agree'|'disagree'|'insufficient',
 *   cumulative: number|null,
 *   scheduleSum: number|null,
 *   scope: string,
 * }}
 */
export function reconcileCumulativeCost(reference, star) {
  const scope = 'Package cost through the star (stages + imports including EIPs for published packages). Not a remaining partial-build cost.';
  if (!Number.isInteger(star) || star < 1) {
    return {status: 'insufficient', cumulative: null, scheduleSum: null, scope};
  }
  const cumulative = profileAt(reference, star)?.cumulative_cost;
  const cumulativeOk = Number.isSafeInteger(cumulative) && cumulative >= 0;
  if (!costsComplete(reference)) {
    return {
      status: 'insufficient',
      cumulative: cumulativeOk ? cumulative : null,
      scheduleSum: null,
      scope,
    };
  }
  const summed = scheduleSumThrough(costRows(reference), star);
  if (!summed.ok || !cumulativeOk) {
    return {
      status: 'insufficient',
      cumulative: cumulativeOk ? cumulative : null,
      scheduleSum: summed.ok ? summed.sum : null,
      scope,
    };
  }
  return {
    status: summed.sum === cumulative ? 'agree' : 'disagree',
    cumulative,
    scheduleSum: summed.sum,
    scope,
  };
}
