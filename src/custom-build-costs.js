/**
 * Dual Custom Build cost targets from upgrade_costs rows.
 *
 * current_stars prices only slots with required_stars <= owned stars.
 * gold_max also prices later slots, returned separately as futureParts.
 * A cumulative schedule may restate the same slot at a higher star; each
 * metric/kind/slot is one purchase, kept at the earliest required_stars.
 * Unknown installs, an incomplete schedule, or conflicting prices stay
 * unknown — never a partial sum presented as exact. So does an epic cap the
 * shared owned-star resolver reports as unknown or in conflict at a priced star:
 * the schedule's epic rows for that attribute are not trusted as the slot count.
 */
import {resolveOwnedStarSlotLimits} from './owned-star-slot-limits.js';
import {STOCK_PART_KINDS, STOCK_PART_METRICS} from './stock-config.js';

const IMPORT_KINDS = ['common', 'rare', 'epic'];

function costRows(reference) {
  const rows = reference?.raw?.upgrade_costs ?? reference?.upgrade_costs;
  return Array.isArray(rows) ? rows : null;
}

function costsCompleteFlag(reference) {
  return reference?.raw?.upgrade_costs_complete === true
    || reference?.upgrade_costs_complete === true;
}

function scheduleSource(reference) {
  const provider = reference?.provider
    || reference?.raw?.provider
    || reference?.raw?.source_releases?.[0]?.provider;
  return typeof provider === 'string' && provider.trim() ? provider.trim() : 'unknown';
}

function scheduleLine(reference) {
  const flag = costsCompleteFlag(reference) ? 'true' : 'false';
  return `Schedule ${scheduleSource(reference)}; upgrade_costs_complete=${flag}.`;
}

function nullParts() {
  return {common: null, rare: null, epic: null};
}

function zeroParts() {
  return {common: 0, rare: 0, epic: 0};
}

function unknownResult(target, disclosure) {
  const result = {
    credits: null,
    parts: nullParts(),
    complete: false,
    disclosure,
  };
  if (target === 'gold_max') {
    result.futureParts = {...nullParts(), credits: null};
  }
  return result;
}

function requireTarget(target) {
  switch (target) {
    case 'current_stars':
    case 'gold_max':
      return target;
    default: {
      const unknown = target;
      throw new Error('Unknown cost target: ' + unknown);
    }
  }
}

function pricedRow(row) {
  return !!row
    && STOCK_PART_METRICS.includes(row.metric)
    && STOCK_PART_KINDS.includes(row.kind)
    && Number.isInteger(row.slot)
    && row.slot >= 1
    && Number.isSafeInteger(row.credits)
    && row.credits >= 0
    && Number.isInteger(row.required_stars)
    && row.required_stars >= 0;
}

/** One row per slot. Later cumulative restatements must not add a second price. */
function uniqueSlots(rows) {
  const byKey = new Map();
  for (const row of rows) {
    if (!pricedRow(row)) return {ok: false, reason: 'unpriced'};
    const key = `${row.metric}\0${row.kind}\0${row.slot}`;
    const previous = byKey.get(key);
    if (!previous) {
      byKey.set(key, row);
      continue;
    }
    if (previous.credits !== row.credits) return {ok: false, reason: 'conflict'};
    if (row.required_stars < previous.required_stars) byKey.set(key, row);
  }
  return {ok: true, rows: [...byKey.values()]};
}

function maxStarsOf(reference) {
  if (Number.isInteger(reference?.max_stars)) return reference.max_stars;
  if (Number.isInteger(reference?.raw?.max_stars)) return reference.raw.max_stars;
  return null;
}

/** Attributes whose epic cap is unknown or in conflict at any of the priced stars. */
function untrustedEpicAttributes(reference, stars) {
  const out = new Set();
  for (const star of stars) {
    const {epicMeta} = resolveOwnedStarSlotLimits(reference, star);
    for (const metric of STOCK_PART_METRICS) {
      const state = epicMeta[metric].state;
      if (state !== 'zero' && state !== 'positive') out.add(metric);
    }
  }
  return STOCK_PART_METRICS.filter((metric) => out.has(metric));
}

function installedCount(parts, metric, kind) {
  const value = parts?.[metric]?.[kind];
  if (!Number.isInteger(value) || value < 0) return null;
  return value;
}

function addImport(parts, kind) {
  if (IMPORT_KINDS.includes(kind)) parts[kind] += 1;
}

/**
 * @param {object} parts Installed counts. Blank/missing is unknown; 0 is explicit zero.
 * @param {object} reference Catalog reference carrying upgrade_costs rows.
 * @param {{target: 'current_stars'|'gold_max', ownedStars: number}} options
 */
export function customBuildRemaining(parts, reference, options = {}) {
  const target = requireTarget(options.target);
  const line = scheduleLine(reference);
  const rows = costRows(reference);
  if (!costsCompleteFlag(reference) || !rows?.length) {
    return unknownResult(
      target,
      `${line} Remaining credits are unknown because the upgrade cost schedule is incomplete.`,
    );
  }
  const ownedStars = options.ownedStars;
  if (!Number.isInteger(ownedStars) || ownedStars < 0) {
    return unknownResult(
      target,
      `${line} Remaining credits are unknown because owned stars are unknown.`,
    );
  }
  const unique = uniqueSlots(rows);
  if (!unique.ok) {
    const reason = unique.reason === 'conflict'
      ? 'the same slot has conflicting credit prices'
      : 'an upgrade cost row cannot be priced exactly';
    return unknownResult(target, `${line} Remaining credits are unknown because ${reason}.`);
  }
  const pricedStars = [ownedStars];
  if (target === 'gold_max') {
    const topStars = maxStarsOf(reference)
      ?? Math.max(ownedStars, ...unique.rows.map((row) => row.required_stars));
    if (topStars !== ownedStars) pricedStars.push(topStars);
  }
  const untrusted = untrustedEpicAttributes(reference, pricedStars);
  if (untrusted.length) {
    return unknownResult(
      target,
      `${line} Remaining credits are unknown because EIP caps are unknown or in conflict for ${untrusted.join(', ')}.`,
    );
  }

  const current = {credits: 0, parts: zeroParts()};
  const future = {credits: 0, parts: zeroParts()};
  for (const row of unique.rows) {
    const futureSlot = row.required_stars > ownedStars;
    if (target === 'current_stars' && futureSlot) continue;
    const installed = installedCount(parts, row.metric, row.kind);
    if (installed == null) {
      return unknownResult(
        target,
        `${line} Remaining credits are unknown because installed part counts are unknown.`,
      );
    }
    if (installed >= row.slot) continue;
    const bucket = futureSlot ? future : current;
    bucket.credits += row.credits;
    addImport(bucket.parts, row.kind);
  }

  if (target === 'current_stars') {
    return {
      credits: current.credits,
      parts: current.parts,
      complete: true,
      disclosure: `${line} Finish current stars includes only slots with required_stars ≤ ${ownedStars}.`,
    };
  }
  return {
    credits: current.credits + future.credits,
    parts: current.parts,
    futureParts: {...future.parts, credits: future.credits},
    complete: true,
    disclosure: `${line} Reach gold-max lists future slots with required_stars > ${ownedStars} separately. Each slot is counted once.`,
  };
}
