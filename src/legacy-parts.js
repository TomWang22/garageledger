/**
 * Legacy Parts epic caps. Same shared resolver as Advanced Configuration:
 * installed epics are checked against the caps at owned stars.
 */
import {resolveOwnedStarSlotLimits} from './owned-star-slot-limits.js';
import {STOCK_PART_METRICS} from './stock-config.js';

/** Epic cap label per attribute at one star: the integer cap, 'conflict', or '?' when unpublished. */
export function epicSlotLabels(reference, stars) {
  const {limits, epicMeta} = resolveOwnedStarSlotLimits(reference, stars);
  return Object.fromEntries(STOCK_PART_METRICS.map((attribute) => {
    const cap = limits[attribute].epic;
    if (Number.isInteger(cap)) return [attribute, cap];
    return [attribute, epicMeta[attribute].state === 'conflict' ? 'conflict' : '?'];
  }));
}

/**
 * Recorded epics that the caps at owned stars refuse. A blank epic is always
 * allowed (unknown); an unpublished cap never refuses; a conflicting cap refuses any count.
 */
export function legacyEpicCapErrors(parts, reference, ownedStars) {
  const labels = epicSlotLabels(reference, ownedStars);
  const errors = [];
  for (const attribute of STOCK_PART_METRICS) {
    const installed = parts?.[attribute]?.epic;
    if (!Number.isInteger(installed)) continue;
    const cap = labels[attribute];
    if (cap === 'conflict') errors.push({attribute, message: 'EIP cap conflict'});
    else if (Number.isInteger(cap) && installed > cap) errors.push({attribute, message: `Max ${cap} at ${ownedStars}★`});
  }
  return errors;
}
