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
