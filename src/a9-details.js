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

/**
 * Packed v:1 cars[] table indices (observed R2 layout):
 * [4]=bp_tables, [5]=upg_tables, [6]=cost_tables, [7]=exp_tables,
 * [8]=sum_tables, [9]=cd_tables.
 */
const PACKED_TABLE_SLOTS = Object.freeze([
  {tupleIndex: 4, tableKey: 'bp_tables', field: 'bp'},
  {tupleIndex: 5, tableKey: 'upg_tables', field: 'upg'},
  {tupleIndex: 6, tableKey: 'cost_tables', field: 'cost'},
  {tupleIndex: 7, tableKey: 'exp_tables', field: 'exp'},
  {tupleIndex: 8, tableKey: 'sum_tables', field: 'sum'},
  {tupleIndex: 9, tableKey: 'cd_tables', field: 'cd'},
]);

function tableEntry(tables, tableKey, index, carId) {
  const table = tables?.[tableKey];
  if (!Array.isArray(table)) {
    throw new Error(`packed_v1 car ${carId}: missing ${tableKey} for schedule expansion`);
  }
  if (!Number.isInteger(index) || index < 0 || index >= table.length) {
    throw new Error(`packed_v1 car ${carId}: ${tableKey} index ${index} out of range`);
  }
  return table[index];
}

function bpPatternsFromPackedRow(row, carId) {
  if (!Array.isArray(row) || row.length < 6) {
    throw new Error(`packed_v1 car ${carId}: bp_tables entry malformed`);
  }
  const [star2, star3, star4, star5, star6, unlock, exp2, exp3, exp4, exp5, exp6, expUnlock] = row;
  const out = {};
  if (star2 != null) out.star2 = star2;
  if (star3 != null) out.star3 = star3;
  if (star4 != null) out.star4 = star4;
  if (star5 != null) out.star5 = star5;
  if (star6 != null) out.star6 = star6;
  if (unlock != null) out.unlock = unlock;
  if (exp2 != null) out.exp_star2 = exp2;
  if (exp3 != null) out.exp_star3 = exp3;
  if (exp4 != null) out.exp_star4 = exp4;
  if (exp5 != null) out.exp_star5 = exp5;
  if (exp6 != null) out.exp_star6 = exp6;
  if (expUnlock != null) out.exp_unlock = expUnlock;
  return out;
}

function upgPatternsFromPackedRows(rows, carId) {
  if (!Array.isArray(rows)) {
    throw new Error(`packed_v1 car ${carId}: upg_tables entry malformed`);
  }
  const stars = {};
  rows.forEach((pattern, i) => {
    if (Array.isArray(pattern) && pattern.length >= 1) {
      stars[`star_${i + 1}`] = pattern;
    }
  });
  if (!Object.keys(stars).length) {
    throw new Error(`packed_v1 car ${carId}: upg_tables entry produced no star patterns`);
  }
  return {stars};
}

function upgCostFromPackedRow(row, carId) {
  if (!Array.isArray(row) || row.length < 2) {
    throw new Error(`packed_v1 car ${carId}: cost_tables entry malformed`);
  }
  const [lvl, parts] = row;
  if (!Array.isArray(lvl) || !Array.isArray(parts)) {
    throw new Error(`packed_v1 car ${carId}: cost_tables lvl/parts must be arrays`);
  }
  return {lvl_cost: lvl, parts_cost: parts};
}

function costDetailsFromPackedRows(rows, carId) {
  if (!Array.isArray(rows)) {
    throw new Error(`packed_v1 car ${carId}: cd_tables entry malformed`);
  }
  return rows.map((row, i) => {
    if (!Array.isArray(row) || row.length < 11) {
      throw new Error(`packed_v1 car ${carId}: cost_details row ${i} incomplete`);
    }
    return {
      star: row[0],
      stage: row[1],
      stage_cost: row[2],
      grid_unc: row[3],
      grid_rare: row[4],
      grid_epic: row[5],
      unc_cost: row[6],
      rare_cost: row[7],
      epic_cost: row[8],
      total_parts_cost: row[9],
      cumulative: row[10],
    };
  });
}

function scheduleIndexPresent(value) {
  return value != null && value !== '';
}

function requireScheduleIndex(value, tableKey, carId) {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(
      `packed_v1 car ${carId}: ${tableKey} index must be a non-negative integer (got ${JSON.stringify(value)})`,
    );
  }
  return value;
}

function tupleReferencesSchedules(tuple) {
  return PACKED_TABLE_SLOTS.some(({tupleIndex}) => scheduleIndexPresent(tuple?.[tupleIndex]));
}

/**
 * Expand one packed v:1 cars[] tuple into a list-shaped details record that
 * `parseA9DetailsCar` already understands. Fail closed on malformed tuples.
 * When schedule table indices are present, `tables` from the packed document
 * are required — stats-only expansion is not allowed to silently drop costs.
 * @param {unknown} tuple
 * @param {object|null|undefined} tables
 */
export function expandPackedV1Car(tuple, tables = null) {
  if (!Array.isArray(tuple) || tuple.length < 3) {
    throw new Error('packed_v1 car tuple too short');
  }
  const id = tuple[0];
  if (!Number.isInteger(id)) throw new Error('packed_v1 car id must be an integer');
  const starRows = tuple[2];
  if (!Array.isArray(starRows) || starRows.length < 1) {
    throw new Error(`packed_v1 car ${id}: stars array required`);
  }
  const stars = {};
  for (let i = 0; i < starRows.length; i += 1) {
    const row = starRows[i];
    if (!Array.isArray(row) || row.length < 5) {
      throw new Error(`packed_v1 car ${id}: star_${i + 1} row incomplete`);
    }
    const [rank, top, acc, hand, nitro, tr, trOc, igOc] = row;
    if (![top, acc, hand, nitro].every((v) => Number.isFinite(v))) {
      throw new Error(`packed_v1 car ${id}: star_${i + 1} stats must be finite numbers`);
    }
    stars[`star_${i + 1}`] = {
      rank: Number.isFinite(rank) ? rank : null,
      stats: [top, acc, hand, nitro],
      tr: Number.isFinite(tr) ? tr : undefined,
      tr_oc: Number.isFinite(trOc) ? trOc : undefined,
      ig_oc: Number.isFinite(igOc) ? igOc : undefined,
    };
  }
  const detail = {
    id,
    orig_index: Number.isInteger(tuple[1]) ? tuple[1] : undefined,
    stars,
    evo: false,
  };

  if (tupleReferencesSchedules(tuple)) {
    if (!tables || typeof tables !== 'object') {
      throw new Error(
        `packed_v1 car ${id}: schedule table indices present but packed tables missing — refusing stats-only silent drop`,
      );
    }
    // Range-check every schedule index that is present, including exp/sum
    // tables that are not yet projected into the list-shaped detail record.
    // Non-integer indices (e.g. "0", 0.5) must throw — never stats-only drop.
    const bp = tableEntry(tables, 'bp_tables', requireScheduleIndex(tuple[4], 'bp_tables', id), id);
    const upg = tableEntry(tables, 'upg_tables', requireScheduleIndex(tuple[5], 'upg_tables', id), id);
    const cost = tableEntry(tables, 'cost_tables', requireScheduleIndex(tuple[6], 'cost_tables', id), id);
    if (scheduleIndexPresent(tuple[7])) {
      tableEntry(tables, 'exp_tables', requireScheduleIndex(tuple[7], 'exp_tables', id), id);
    }
    if (scheduleIndexPresent(tuple[8])) {
      tableEntry(tables, 'sum_tables', requireScheduleIndex(tuple[8], 'sum_tables', id), id);
    }
    const cd = tableEntry(tables, 'cd_tables', requireScheduleIndex(tuple[9], 'cd_tables', id), id);
    detail.bp_patterns = bpPatternsFromPackedRow(bp, id);
    detail.upg_patterns = upgPatternsFromPackedRows(upg, id);
    detail.upg_cost = upgCostFromPackedRow(cost, id);
    detail.cost_details = costDetailsFromPackedRows(cd, id);
  }

  // Optional packed extras when present (full R2 documents; synthetic fixtures may omit).
  if (tuple[10] && typeof tuple[10] === 'object' && !Array.isArray(tuple[10])) {
    detail.oc_boosted = tuple[10];
  }
  if (tuple[11] && typeof tuple[11] === 'object' && !Array.isArray(tuple[11])) {
    if (tuple[11].xp_summary) detail.xp_summary = tuple[11].xp_summary;
    if (tuple[11].exp_details) detail.exp_details = tuple[11].exp_details;
    if (tuple[11].unlock_exp != null) detail.unlock_exp = tuple[11].unlock_exp;
    if (tuple[11].garage_level !== undefined) detail.garage_level = tuple[11].garage_level;
  }
  return detail;
}

/**
 * Expand a packed v:1 document into list-shaped detail records.
 * @param {{v:number, cars: unknown[]}} detailsDoc
 */
export function expandPackedV1Details(detailsDoc) {
  if (detectA9DetailsFormat(detailsDoc) !== 'packed_v1') {
    throw new Error('expandPackedV1Details requires a packed_v1 document');
  }
  const tables = {
    bp_tables: detailsDoc.bp_tables,
    upg_tables: detailsDoc.upg_tables,
    cost_tables: detailsDoc.cost_tables,
    exp_tables: detailsDoc.exp_tables,
    sum_tables: detailsDoc.sum_tables,
    cd_tables: detailsDoc.cd_tables,
  };
  return detailsDoc.cars.map((tuple) => expandPackedV1Car(tuple, tables));
}

export function unpackA9Details(detailsDoc, liteDoc) {
  const format = detectA9DetailsFormat(detailsDoc);
  const listDoc = format === 'list'
    ? detailsDoc
    : expandPackedV1Details(detailsDoc);
  if (!Array.isArray(listDoc)) throw new Error('A9 details document must be an array');
  if (!liteDoc || liteDoc.v !== 1 || !Array.isArray(liteDoc.cars)) throw new Error('Matching A9 lite document required');
  const byId = new Map(liteDoc.cars.map((r) => [r[0], r]));
  return listDoc.map((detail) => {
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
