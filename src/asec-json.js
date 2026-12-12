import {attributes} from './quick-config.js';
import {indexIdentityMap, resolveIdentity} from './identity-map.js';
import {scheduleFromPatterns} from './blueprint-schedule.js';

const toMph = (kmh, unit) => {
  if (kmh == null || !Number.isFinite(kmh)) return null;
  return unit === 'mph' ? kmh : kmh / 1.609344;
};

function statsFrom(node, unit = 'km/h') {
  if (!node) return null;
  const [top, acc, hand, nitro] = node.stats || [];
  return {
    rank: Number.isFinite(node.rank) ? Math.round(node.rank) : null,
    top_speed_mph: toMph(top, unit),
    acceleration: Number.isFinite(acc) ? acc : null,
    handling: Number.isFinite(hand) ? hand : null,
    nitro: Number.isFinite(nitro) ? nitro : null,
  };
}

/** Decode ASEC upg_patterns star row: [stage, u0, u1, r0, r1, e0, e1] → palindrome per attribute. */
export function decodeAsecPartPattern(row) {
  if (!Array.isArray(row) || row.length < 7) return null;
  if (row.every((x) => x == null)) return null;
  const nums = row.map((x) => (x == null ? 0 : Number(x)));
  const [stage, u0, u1, r0, r1, e0, e1] = nums;
  if (![stage, u0, u1, r0, r1, e0, e1].every((n) => Number.isInteger(n) && n >= 0)) return null;
  const expand = (a, b) => ({top_speed: a, acceleration: b, handling: b, nitro: a});
  return {
    stage,
    common: expand(u0, u1),
    rare: expand(r0, r1),
    epic: expand(e0, e1),
  };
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
      for (const [kind, n] of [['stage', decoded.stage], ['common', decoded.common[a]], ['rare', decoded.rare[a]], ['epic', decoded.epic[a]]]) {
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
  return {rows: complete ? rows : [], complete, issues, totalCredits: rows.reduce((s, r) => s + r.credits, 0)};
}

export function parseAsecCarSingle(payload, {asecId, speedUnit = 'km/h', sourceUrl, identityEntries} = {}) {
  const row = Array.isArray(payload) ? payload[0] : payload;
  if (!row || !row.brand || !row.model) throw new Error('Invalid ASEC carSingle payload');
  const id = Number(asecId);
  const map = identityEntries ? indexIdentityMap(identityEntries) : undefined;
  const resolved = resolveIdentity({asecId: id, name: `${row.brand} ${row.model}`}, map);
  const carId = resolved.match?.canonicalId;
  if (!carId) throw new Error(`No reviewed identity for ASEC car ${id} (${row.brand} ${row.model})`);
  const maxStars = row.max_stars;
  const patterns = row.upg_patterns?.stars || {};
  const cost = buildCosts(patterns, row.upg_cost, maxStars);
  const profiles = {};
  for (let s = 1; s <= maxStars; s++) {
    const key = `star_${s}`;
    const statsNode = row.stars?.[key];
    const decoded = decodeAsecPartPattern(patterns[key]);
    // ASEC carSingle has no published cumulative; when the expanded schedule is complete,
    // derive package cost through star S from unique upgrade_costs rows (not a remaining-build cost).
    let cumulative = null;
    if (cost.complete) {
      const seen = new Set();
      let total = 0;
      for (const entry of cost.rows) {
        if (entry.required_stars > s) continue;
        const slotKey = `${entry.metric}\0${entry.kind}\0${entry.slot}`;
        if (seen.has(slotKey)) continue;
        seen.add(slotKey);
        total += entry.credits;
      }
      cumulative = total;
    }
    profiles[s] = {
      stats: statsFrom(statsNode, speedUnit),
      stage: decoded?.stage ?? null,
      common: decoded?.common ?? null,
      rare: decoded?.rare ?? null,
      epic: decoded?.epic ?? null,
      cumulative_cost: cumulative,
    };
  }
  return {
    car_id: carId,
    name: resolved.match.displayName,
    class: row.car_class,
    max_stars: maxStars,
    blueprint_schedule: scheduleFromPatterns(row.bp_patterns, {maxStars}),
    stock_stats: statsFrom(row.stock, speedUnit),
    max_stats: profiles[maxStars]?.stats ?? null,
    star_profiles: profiles,
    no_eip_stats: statsFrom(row.no_eip, speedUnit),
    upgrade_costs: cost.rows,
    upgrade_costs_complete: cost.complete,
    source_url: sourceUrl || `https://asec.tools/cars/${id}`,
    source_speed_unit: speedUnit,
    asec_id: id,
    identity_method: resolved.method,
    evo_supported: !!row.evo,
    oc: row.oc || null,
    issues: cost.issues,
    raw_provider: {
      bp_patterns: row.bp_patterns,
      upg_patterns: row.upg_patterns,
      upg_cost: row.upg_cost,
      speed: row.speed,
    },
  };
}
