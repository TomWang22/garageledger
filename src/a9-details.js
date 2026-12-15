/**
 * Adapter for observed A9Garage api_cars_details.json records.
 * Intermediate star endpoints and part patterns mirror the ASEC carSingle shape
 * already decoded by decodeAsecPartPattern. Does not grant redistribution rights.
 * EIP slot effects remain unvalidated — never inferred from total deltas here.
 */

import {attributes} from './quick-config.js';
import {decodeAsecPartPattern} from './asec-json.js';
import {resolveIdentity} from './identity-map.js';
import {reconcileSchedules} from './blueprint-schedule.js';

const CLASSES = ['D', 'C', 'B', 'A', 'S'];

function toMph(kmh) {
  if (kmh == null || !Number.isFinite(kmh)) return null;
  return kmh / 1.609344;
}

export function statsFromDetailsNode(node) {
  if (!node) return null;
  const [top, acc, hand, nitro] = node.stats || [];
  return {
    rank: Number.isFinite(node.rank) ? Math.round(node.rank) : null,
    top_speed_mph: toMph(top),
    acceleration: Number.isFinite(acc) ? acc : null,
    handling: Number.isFinite(hand) ? hand : null,
    nitro: Number.isFinite(nitro) ? nitro : null,
  };
}

function slugify(brand, model) {
  return `${brand}-${model}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function buildCosts(patterns, upgCost, maxStars) {
  const issues = [];
  const lvl = upgCost?.lvl_cost || [];
  const parts = upgCost?.parts_cost || [];
  const prices = {common: parts[0], rare: parts[1], epic: parts[2]};
  const rows = [];
  let complete = true;
  let prev = null;
  let usesEpic = false;
  const limit = Number.isInteger(maxStars) ? maxStars : 6;
  for (let s = 1; s <= limit; s++) {
    const decoded = decodeAsecPartPattern(patterns[`star_${s}`]);
    if (!decoded) {
      issues.push(`Incomplete requirements at ${s}`);
      complete = false;
      continue;
    }
    let valid = true;
    for (const a of attributes) {
      for (const [kind, n] of [
        ['stage', decoded.stage],
        ['common', decoded.common[a]],
        ['rare', decoded.rare[a]],
        ['epic', decoded.epic[a]],
      ]) {
        const before = prev ? (kind === 'stage' ? prev.stage : prev[kind][a]) : 0;
        if (n < before) {
          valid = false;
          continue;
        }
        if (kind === 'epic' && n > 0) usesEpic = true;
        for (let slot = 1; slot <= n; slot++) {
          const price = kind === 'stage' ? lvl[slot - 1] : prices[kind];
          if (!Number.isSafeInteger(price) || price < 0) {
            valid = false;
            continue;
          }
          if (slot > before) rows.push({metric: a, kind, slot, credits: price, required_stars: s});
        }
      }
    }
    if (!valid) {
      issues.push(`Cost expansion failed at ${s}`);
      complete = false;
    }
    prev = decoded;
  }
  if (usesEpic && !Number.isSafeInteger(prices.epic)) {
    issues.push('Epic import part price missing');
    complete = false;
  }
  if (![prices.common, prices.rare].every((x) => Number.isSafeInteger(x) && x >= 0)) {
    issues.push('Import part prices missing');
    complete = false;
  }
  return {rows: complete ? rows : [], complete, issues};
}

/**
 * @param {object} detail A9 details row (id, stars, upg_patterns, upg_cost, …)
 * @param {{brand:string, model:string, classIndex?:number, maxStars?:number, stockArr?:number[], noEipArr?:number[], flags?:number, bp_string?:string, bp_total?:number}} lite matching lite row fields
 */
export function parseA9DetailsCar(detail, lite) {
  if (!detail || !Number.isInteger(detail.id)) throw new Error('Invalid A9 details record');
  if (!lite?.brand || !lite?.model) throw new Error('Lite identity fields required for A9 details parse');
  const maxStars = Number.isInteger(lite.maxStars) ? lite.maxStars : detail.stars
    ? Object.keys(detail.stars).filter((k) => detail.stars[k]?.rank != null).length
    : null;
  const provisionalSlug = slugify(lite.brand, lite.model);
  const resolved = resolveIdentity({a9Slug: provisionalSlug, name: `${lite.brand} ${lite.model}`});
  const carId = resolved.match?.canonicalId || provisionalSlug;
  const patterns = detail.upg_patterns?.stars || {};
  const profiles = {};
  const issues = [];
  const costByStar = new Map();
  for (const row of Array.isArray(detail.cost_details) ? detail.cost_details : []) {
    if (!Number.isInteger(row?.star) || costByStar.has(row.star)) continue;
    costByStar.set(row.star, row);
  }
  if (Number.isInteger(maxStars)) {
    for (let s = 1; s <= maxStars; s++) {
      const key = `star_${s}`;
      const statsNode = detail.stars?.[key];
      const decoded = decodeAsecPartPattern(patterns[key]);
      if (!statsNode || statsNode.rank == null) issues.push(`Missing star profile stats at ${s}`);
      const cumulative = costByStar.get(s)?.cumulative;
      profiles[s] = {
        stats: statsFromDetailsNode(statsNode),
        stage: decoded?.stage ?? null,
        common: decoded?.common ?? null,
        rare: decoded?.rare ?? null,
        epic: decoded?.epic ?? null,
        // A9 cost_details[].cumulative is the published package cost through that star
        // (stages + imports including EIPs for the star package). Retained with provenance
        // via field_provenance after merge; never used as remaining partial-build cost.
        cumulative_cost: Number.isSafeInteger(cumulative) && cumulative >= 0 ? cumulative : null,
      };
    }
  } else {
    issues.push('max_stars unknown');
  }
  const cost = buildCosts(patterns, detail.upg_cost, maxStars);
  const stockFromLite = Array.isArray(lite.stockArr) && lite.stockArr.length >= 5
    ? {
      rank: Number.isInteger(lite.stockArr[0]) ? lite.stockArr[0] : null,
      top_speed_mph: toMph(lite.stockArr[1]),
      acceleration: lite.stockArr[2],
      handling: lite.stockArr[3],
      nitro: lite.stockArr[4],
    }
    : null;
  const noEipFromLite = Array.isArray(lite.noEipArr) && lite.noEipArr.length >= 5
    ? {
      rank: Number.isInteger(lite.noEipArr[0]) ? lite.noEipArr[0] : null,
      top_speed_mph: toMph(lite.noEipArr[1]),
      acceleration: lite.noEipArr[2],
      handling: lite.noEipArr[3],
      nitro: lite.noEipArr[4],
    }
    : statsFromDetailsNode(detail.oc_boosted?.no_eip) || null;

  const carClass = typeof lite.classIndex === 'number' ? CLASSES[lite.classIndex] : lite.classIndex;
  return {
    provider_car_id: detail.id,
    car_id: carId,
    name: resolved.match?.displayName || `${lite.brand} ${lite.model}`.trim(),
    class: carClass,
    max_stars: maxStars,
    blueprint_schedule: reconcileSchedules({
      maxStars, a9: {bp_patterns: detail.bp_patterns, bp_string: lite.bp_string, bp_total: lite.bp_total},
    }),
    stock_stats: stockFromLite || statsFromDetailsNode(detail.oc_boosted?.stock),
    max_stats: Number.isInteger(maxStars) ? profiles[maxStars]?.stats ?? null : null,
    star_profiles: profiles,
    no_eip_stats: noEipFromLite,
    upgrade_costs: cost.rows,
    upgrade_costs_complete: cost.complete,
    evo_supported: !!(lite.flags & 1) || !!detail.evo,
    source_speed_unit: 'km/h',
    source_url: `https://a9garage.pages.dev/car/${provisionalSlug}`,
    identity_method: resolved.method || 'a9-slug',
    identity_review: resolved.match ? undefined : 'provisional-slug',
    asec_id: resolved.match?.asecId ?? null,
    issues: [...issues, ...cost.issues],
    raw_provider: {
      bp_patterns: detail.bp_patterns,
      upg_patterns: detail.upg_patterns,
      upg_cost: detail.upg_cost,
      stars_keys: Object.keys(detail.stars || {}),
    },
  };
}

/**
 * Detect A9Garage details document shape.
 * @returns {'list'|'packed_v1'}
 */
export function detectA9DetailsFormat(detailsDoc) {
  if (Array.isArray(detailsDoc)) {
    if (detailsDoc.length === 0) return 'list';
    const first = detailsDoc[0];
    if (first && typeof first === 'object' && !Array.isArray(first) && Number.isInteger(first.id)) {
      return 'list';
    }
    throw new Error('unknown A9 details format: list expected object rows with integer id');
  }
  if (detailsDoc && typeof detailsDoc === 'object') {
    if (detailsDoc.v === 1 && Array.isArray(detailsDoc.cars)) return 'packed_v1';
    if (detailsDoc.v != null) {
      throw new Error(`unknown A9 details format: unsupported packed major version ${detailsDoc.v}`);
    }
  }
  throw new Error('unknown A9 details format');
}

export function unpackA9Details(detailsDoc, liteDoc) {
  const format = detectA9DetailsFormat(detailsDoc);
  if (format !== 'list') {
    throw new Error(`A9 details packed_v1 unpack is not implemented in this release (got ${format})`);
  }
  if (!Array.isArray(detailsDoc)) throw new Error('A9 details document must be an array');
  if (!liteDoc || liteDoc.v !== 1 || !Array.isArray(liteDoc.cars)) throw new Error('Matching A9 lite document required');
  const byId = new Map(liteDoc.cars.map((r) => [r[0], r]));
  return detailsDoc.map((detail) => {
    const r = byId.get(detail.id);
    if (!r) throw new Error(`No lite row for details id ${detail.id}`);
    return parseA9DetailsCar(detail, {
      brand: r[1],
      model: r[2],
      classIndex: r[3],
      maxStars: r[4],
      flags: r[5],
      bp_string: r[7],
      bp_total: r[8],
      stockArr: r[9],
      noEipArr: r[10],
    });
  });
}
