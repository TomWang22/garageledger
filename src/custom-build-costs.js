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
 *
 * EIP remaining (missing count / epic credits) is computed separately so known
 * epic installs can surface even when regular upgrades keep the total unknown.
 * An EIP subtotal is never presented as a complete remaining cost.
 */
import {resolveOwnedStarSlotLimits} from './owned-star-slot-limits.js';
import {STOCK_PART_KINDS, STOCK_PART_METRICS} from './stock-config.js';

const IMPORT_KINDS = ['common', 'rare', 'epic'];

function costRows(reference) {
  const rows = reference?.raw?.upgrade_costs ?? reference?.upgrade_costs;
  return Array.isArray(rows) ? rows : null;
}

function upgradeCostAlternatives(reference) {
  const lists = [reference?.raw?.conflicts, reference?.conflicts];
  const conflicts = lists.flatMap((list) => (Array.isArray(list) ? list : []));
  const hit = conflicts.find((entry) => entry?.path === 'upgrade_costs');
  if (!hit || !Array.isArray(hit.alternatives)) return [];
  return hit.alternatives.filter((alt) => Array.isArray(alt?.value) && alt.value.length > 0);
}

function epicSignature(rows) {
  const unique = uniqueSlots(rows.filter((row) => row?.kind === 'epic'));
  if (!unique.ok) return null;
  return JSON.stringify(unique.rows
    .map((row) => `${row.metric}|${row.slot}|${row.required_stars}|${row.credits}`)
    .sort());
}

/**
 * Epic price rows that are safe to quote.
 * A complete merged schedule wins. Otherwise every conflicting provider schedule
 * must publish the same epic slots and credits. Regular-credit conflicts do not
 * erase an agreeing epic price. Disagreeing epic prices return no rows.
 */
function agreedEpicRows(reference) {
  const rows = costRows(reference);
  if (costsCompleteFlag(reference) && Array.isArray(rows) && rows.length) {
    return rows.filter((row) => row?.kind === 'epic');
  }
  const alternatives = upgradeCostAlternatives(reference);
  if (alternatives.length < 2) return [];
  const signatures = alternatives.map((alt) => epicSignature(alt.value));
  if (signatures.some((signature) => signature == null)) return [];
  if (new Set(signatures).size !== 1) return [];
  return alternatives[0].value.filter((row) => row?.kind === 'epic');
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

function withEip(result, parts, reference, options) {
  return {...result, eip: customBuildEipRemaining(parts, reference, options)};
}

/**
 * Known remaining EIP count and epic-credit subtotal.
 * Independent of regular-upgrade completeness. Never claims to be the full remaining cost.
 *
 * @param {object} parts
 * @param {object} reference
 * @param {{target?: 'current_stars'|'gold_max', ownedStars: number}} options
 */
export function customBuildEipRemaining(parts, reference, options = {}) {
  const target = requireTarget(options.target ?? 'current_stars');
  const ownedStars = options.ownedStars;
  const base = {
    missing: null,
    credits: null,
    complete: false,
    disclosure: 'Remaining EIPs are unknown.',
  };
  if (!Number.isInteger(ownedStars) || ownedStars < 0) {
    return {...base, disclosure: 'Remaining EIPs are unknown because owned stars are unknown.'};
  }

  const capStar = target === 'gold_max'
    ? (maxStarsOf(reference) ?? ownedStars)
    : ownedStars;
  if (!Number.isInteger(capStar) || capStar < 0) {
    return {...base, disclosure: 'Remaining EIPs are unknown because the catalog max stars are unknown.'};
  }

  const {limits, epicMeta} = resolveOwnedStarSlotLimits(reference, capStar);
  let missing = 0;
  for (const metric of STOCK_PART_METRICS) {
    const state = epicMeta[metric]?.state;
    if (state !== 'zero' && state !== 'positive') {
      return {
        ...base,
        disclosure: `Remaining EIPs are unknown because EIP caps are unknown or in conflict for ${metric}.`,
      };
    }
    const cap = limits[metric].epic;
    if (!Number.isInteger(cap) || cap < 0) {
      return {...base, disclosure: `Remaining EIPs are unknown because EIP caps are unknown for ${metric}.`};
    }
    if (cap === 0) continue;
    const installed = installedCount(parts, metric, 'epic');
    if (installed == null) {
      return {...base, disclosure: 'Remaining EIPs are unknown because installed EIP counts are unknown.'};
    }
    if (installed > cap) {
      return {...base, disclosure: `Remaining EIPs are unknown because installed EIPs exceed the ${metric} cap.`};
    }
    missing += cap - installed;
  }

  const epicRows = agreedEpicRows(reference);
  let credits = null;
  let creditsKnown = false;
  if (epicRows.length) {
    const unique = uniqueSlots(epicRows);
    if (unique.ok) {
      // Every applicable slot 1..cap must have a priced epic row at/before the target star.
      const priced = new Map();
      for (const row of unique.rows) {
        if (row.required_stars > capStar) continue;
        if (target === 'current_stars' && row.required_stars > ownedStars) continue;
        const key = `${row.metric}\0${row.slot}`;
        priced.set(key, row);
      }
      let sum = 0;
      let ok = true;
      for (const metric of STOCK_PART_METRICS) {
        const cap = limits[metric].epic;
        for (let slot = 1; slot <= cap; slot += 1) {
          const row = priced.get(`${metric}\0${slot}`);
          if (!row) {
            ok = false;
            break;
          }
          const installed = installedCount(parts, metric, 'epic');
          if (installed == null) {
            ok = false;
            break;
          }
          if (installed >= slot) continue;
          sum += row.credits;
        }
        if (!ok) break;
      }
      if (ok) {
        credits = sum;
        creditsKnown = true;
      }
    }
  }

  if (creditsKnown) {
    return {
      missing,
      credits,
      complete: true,
      disclosure: `Known remaining EIPs: ${missing}; known EIP installation credits: ${credits}. This is an EIP subtotal only — not a complete remaining cost when regular upgrades are unknown or incomplete.`,
    };
  }
  return {
    missing,
    credits: null,
    complete: false,
    disclosure: `Known remaining EIPs: ${missing}. EIP credit cost is unknown (schedule incomplete, unpriced, or conflicting). This is not a complete remaining cost.`,
  };
}

/**
 * Remaining EIP credit cost for one attribute only (presentation helper).
 * Returns null when the attribute EIP subtotal cannot be priced exactly.
 */
export function attributeEpicRemainingCredits(parts, reference, attribute, options = {}) {
  if (!STOCK_PART_METRICS.includes(attribute)) return null;
  const target = requireTarget(options.target ?? 'current_stars');
  const ownedStars = options.ownedStars;
  if (!Number.isInteger(ownedStars) || ownedStars < 0) return null;
  const capStar = target === 'gold_max'
    ? (maxStarsOf(reference) ?? ownedStars)
    : ownedStars;
  if (!Number.isInteger(capStar) || capStar < 0) return null;
  const {limits, epicMeta} = resolveOwnedStarSlotLimits(reference, capStar);
  if (epicMeta[attribute]?.state !== 'zero' && epicMeta[attribute]?.state !== 'positive') return null;
  const cap = limits[attribute].epic;
  if (!Number.isInteger(cap) || cap < 0) return null;
  const installed = installedCount(parts, attribute, 'epic');
  if (installed == null || installed > cap) return null;
  if (cap === 0 || installed === cap) return 0;
  const rows = agreedEpicRows(reference).filter((row) => row?.metric === attribute);
  if (!rows.length) return null;
  const unique = uniqueSlots(rows);
  if (!unique.ok) return null;
  const priced = new Map();
  for (const row of unique.rows) {
    if (row.required_stars > capStar) continue;
    if (target === 'current_stars' && row.required_stars > ownedStars) continue;
    priced.set(row.slot, row);
  }
  let sum = 0;
  for (let slot = installed + 1; slot <= cap; slot += 1) {
    const row = priced.get(slot);
    if (!row || !Number.isFinite(row.credits)) return null;
    sum += row.credits;
  }
  return sum;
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
    return withEip(unknownResult(
      target,
      `${line} Remaining credits are unknown because the upgrade cost schedule is incomplete.`,
    ), parts, reference, options);
  }
  const ownedStars = options.ownedStars;
  if (!Number.isInteger(ownedStars) || ownedStars < 0) {
    return withEip(unknownResult(
      target,
      `${line} Remaining credits are unknown because owned stars are unknown.`,
    ), parts, reference, options);
  }
  const unique = uniqueSlots(rows);
  if (!unique.ok) {
    const reason = unique.reason === 'conflict'
      ? 'the same slot has conflicting credit prices'
      : 'an upgrade cost row cannot be priced exactly';
    return withEip(unknownResult(target, `${line} Remaining credits are unknown because ${reason}.`), parts, reference, options);
  }
  const pricedStars = [ownedStars];
  if (target === 'gold_max') {
    const topStars = maxStarsOf(reference)
      ?? Math.max(ownedStars, ...unique.rows.map((row) => row.required_stars));
    if (topStars !== ownedStars) pricedStars.push(topStars);
  }
  const untrusted = untrustedEpicAttributes(reference, pricedStars);
  if (untrusted.length) {
    return withEip(unknownResult(
      target,
      `${line} Remaining credits are unknown because EIP caps are unknown or in conflict for ${untrusted.join(', ')}.`,
    ), parts, reference, options);
  }

  const current = {credits: 0, parts: zeroParts()};
  const future = {credits: 0, parts: zeroParts()};
  for (const row of unique.rows) {
    const futureSlot = row.required_stars > ownedStars;
    if (target === 'current_stars' && futureSlot) continue;
    const installed = installedCount(parts, row.metric, row.kind);
    if (installed == null) {
      return withEip(unknownResult(
        target,
        `${line} Remaining credits are unknown because installed part counts are unknown.`,
      ), parts, reference, options);
    }
    if (installed >= row.slot) continue;
    const bucket = futureSlot ? future : current;
    bucket.credits += row.credits;
    addImport(bucket.parts, row.kind);
  }

  if (target === 'current_stars') {
    return withEip({
      credits: current.credits,
      parts: current.parts,
      complete: true,
      disclosure: `${line} Finish current stars includes only slots with required_stars ≤ ${ownedStars}.`,
    }, parts, reference, options);
  }
  return withEip({
    credits: current.credits + future.credits,
    parts: current.parts,
    futureParts: {...future.parts, credits: future.credits},
    complete: true,
    disclosure: `${line} Reach gold-max lists future slots with required_stars > ${ownedStars} separately. Each slot is counted once.`,
  }, parts, reference, options);
}
