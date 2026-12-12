/**
 * READ-ONLY full-rank reconciliation research audit for A9Garage api_rank.json.
 *
 * Tests how `rk` (stage rows) and `pr` (import-part rank contributions) compose into
 * package rank deltas using A9 details star profiles, and reports coverage + exact
 * residual distributions. It never writes catalogs, never sets rank_validated, and never
 * copies raw provider JSON into its output (counts, residual histograms and a few
 * numeric case studies only).
 *
 * Usage:
 *   node tools/a9_full_rank_reconciliation_audit.mjs \
 *     [--rank=/tmp/a9-rank-backup.json] \
 *     [--details=private/a9-details-normalized.json] \
 *     [--asec=private/asec-cohort-normalized.json] \
 *     [--garage=private/a9-full-rank-garage-export.json] \
 *     [--out=private/a9-full-rank-reconciliation-audit.json]
 *
 * The garage export is a read-only SELECT of car ids / flags from the personal workspace
 * (see report for the exact query shape). It is optional.
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ATTRS = ['top_speed', 'acceleration', 'handling', 'nitro'];
const KINDS = ['common', 'rare', 'epic'];
const INTERPRETATIONS = ['incremental', 'cumulative', 'row_offset_plus1'];

function arg(name, fallback) {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

function loadJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function finite(n) {
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
}

function profileAt(car, star) {
  return car.star_profiles?.[star] || car.star_profiles?.[String(star)] || null;
}

function kindCounts(profile, kind) {
  const src = profile?.[kind];
  if (!src || typeof src !== 'object') return null;
  const out = {};
  for (const attr of ATTRS) {
    if (!Number.isInteger(src[attr]) || src[attr] < 0) return null;
    out[attr] = src[attr];
  }
  return out;
}

function validRk(rk) {
  return Array.isArray(rk) && rk.length > 0
    && rk.every((row) => Array.isArray(row) && row.length === 4 && row.every(Number.isInteger));
}

function validPr(pr) {
  return Array.isArray(pr) && pr.length === 4
    && pr.every((row) => Array.isArray(row) && row.length === 3 && row.every(Number.isInteger));
}

function sumRow(row) {
  return row[0] + row[1] + row[2] + row[3];
}

/** Regular-stage rank contribution for moving from stage `from` to stage `to` (stage 0 = stock). */
function stageDelta(rk, from, to, interpretation) {
  if (from < 0 || to < from || to > rk.length) return null;
  if (to === from) return 0;
  switch (interpretation) {
    case 'incremental': {
      let sum = 0;
      for (let i = from; i < to; i += 1) sum += sumRow(rk[i]);
      return sum;
    }
    case 'cumulative': {
      // rk[i] = cumulative rank contribution reached at stage i+1.
      const at = (s) => (s === 0 ? 0 : sumRow(rk[s - 1]));
      return at(to) - at(from);
    }
    case 'row_offset_plus1': {
      // Alignment probe: incremental rows but shifted one stage late (rk[0] belongs to stage 0 -> 1 is wrong).
      if (to + 1 > rk.length) return null;
      let sum = 0;
      for (let i = from; i < to; i += 1) sum += sumRow(rk[i + 1]);
      return sum;
    }
    default: {
      const never = interpretation;
      throw new Error(`unhandled interpretation ${never}`);
    }
  }
}

function kindDelta(pr, kind, fromCounts, toCounts) {
  const k = KINDS.indexOf(kind);
  let sum = 0;
  for (let a = 0; a < 4; a += 1) {
    sum += (toCounts[ATTRS[a]] - (fromCounts ? fromCounts[ATTRS[a]] : 0)) * pr[a][k];
  }
  return sum;
}

const ZERO_COUNTS = Object.fromEntries(ATTRS.map((a) => [a, 0]));

/**
 * State is {stage, common, rare, epic}. Returns component deltas from a -> b.
 */
function componentDeltas(rk, pr, a, b, interpretation) {
  const stage = stageDelta(rk, a.stage, b.stage, interpretation);
  if (stage == null) return null;
  return {
    stage,
    common: kindDelta(pr, 'common', a.common, b.common),
    rare: kindDelta(pr, 'rare', a.rare, b.rare),
    epic: kindDelta(pr, 'epic', a.epic, b.epic),
  };
}

function stateFromProfile(profile) {
  const common = kindCounts(profile, 'common');
  const rare = kindCounts(profile, 'rare');
  const epic = kindCounts(profile, 'epic');
  if (!common || !rare || !epic || !Number.isInteger(profile.stage)) return null;
  return {stage: profile.stage, common, rare, epic};
}

const STOCK_STATE = {stage: 0, common: ZERO_COUNTS, rare: ZERO_COUNTS, epic: ZERO_COUNTS};

function noEipStateFromMax(maxState) {
  return {...maxState, epic: ZERO_COUNTS};
}

// ---------------------------------------------------------------------------------------
// Residual bookkeeping
// ---------------------------------------------------------------------------------------

class Bucket {
  constructor() {
    this.attempts = 0;
    this.exact = 0;
    this.residuals = new Map();
    this.unusable = 0;
    this.unusableReasons = new Map();
    this.componentsNonzero = {stage: 0, common: 0, rare: 0, epic: 0};
  }

  skip(reason) {
    this.unusable += 1;
    this.unusableReasons.set(reason, (this.unusableReasons.get(reason) || 0) + 1);
  }

  add(actual, predicted, comps) {
    this.attempts += 1;
    const residual = actual - predicted;
    if (residual === 0) this.exact += 1;
    this.residuals.set(residual, (this.residuals.get(residual) || 0) + 1);
    if (comps) for (const k of Object.keys(this.componentsNonzero)) if (comps[k] !== 0) this.componentsNonzero[k] += 1;
  }

  summary() {
    const entries = [...this.residuals.entries()].sort((x, y) => x[0] - y[0]);
    const nonExact = entries.filter(([r]) => r !== 0);
    const absSorted = entries.flatMap(([r, n]) => Array(n).fill(Math.abs(r))).sort((x, y) => x - y);
    const pct = (p) => (absSorted.length ? absSorted[Math.min(absSorted.length - 1, Math.floor(p * absSorted.length))] : null);
    return {
      attempts: this.attempts,
      exact: this.exact,
      exact_rate: this.attempts ? this.exact / this.attempts : null,
      nonexact: this.attempts - this.exact,
      unusable: this.unusable,
      unusable_reasons: Object.fromEntries(this.unusableReasons),
      residual_min: entries.length ? entries[0][0] : null,
      residual_max: entries.length ? entries[entries.length - 1][0] : null,
      abs_residual_p50: pct(0.5),
      abs_residual_p90: pct(0.9),
      abs_residual_p99: pct(0.99),
      nonzero_residual_histogram: Object.fromEntries(nonExact.slice(0, 60).map(([r, n]) => [String(r), n])),
      nonzero_residual_distinct_values: nonExact.length,
      components_nonzero: this.componentsNonzero,
    };
  }
}

function makeBuckets() {
  return Object.fromEntries(INTERPRETATIONS.map((i) => [i, new Bucket()]));
}

function recordAll(buckets, actual, rk, pr, from, to) {
  for (const interp of INTERPRETATIONS) {
    const comps = componentDeltas(rk, pr, from, to, interp);
    if (!comps) {
      buckets[interp].skip('stage_out_of_range');
      continue;
    }
    buckets[interp].add(actual, comps.stage + comps.common + comps.rare + comps.epic, comps);
  }
}

// ---------------------------------------------------------------------------------------
// Per-car evaluation
// ---------------------------------------------------------------------------------------

function evaluateCar(car, rec, acc) {
  const rk = rec.rk;
  const pr = rec.pr;
  if (!validRk(rk) || !validPr(pr)) return {usable: false, reason: 'rank_shape'};
  const stock = finite(car.stock_stats?.rank);
  const maxStars = Number.isInteger(car.max_stars) ? car.max_stars : null;
  if (stock == null || maxStars == null) return {usable: false, reason: 'missing_stock_or_max_stars'};

  const states = {};
  const ranks = {};
  for (let s = 1; s <= maxStars; s += 1) {
    const p = profileAt(car, s);
    const st = p ? stateFromProfile(p) : null;
    const rank = p ? finite(p.stats?.rank) : null;
    if (st && rank != null) {
      states[s] = st;
      ranks[s] = rank;
    }
  }

  const result = {
    car_id: car.car_id,
    provider_car_id: car.provider_car_id,
    max_stars: maxStars,
    rk_stages: rk.length,
    stock_rank: stock,
    per_interpretation: {},
  };

  for (const [star, state] of Object.entries(states)) {
    const uniform = (kind) => ATTRS.every((a) => state[kind][a] === state[kind][ATTRS[0]]);
    const nonuniform = !KINDS.every(uniform);
    const exact = modelRank(stock, rk, pr, state, 'incremental') === ranks[star];
    acc.partCountShape.star_points += 1;
    if (nonuniform) {
      acc.partCountShape.nonuniform_part_counts += 1;
      if (exact) acc.partCountShape.nonuniform_exact_primary += 1;
    }
    if (!uniform('epic')) {
      acc.partCountShape.epic_nonuniform += 1;
      if (exact) acc.partCountShape.epic_nonuniform_exact_primary += 1;
    }
  }

  // Stock -> first-star package, and stock -> every star package.
  if (states[1]) recordAll(acc.stockToFirst, ranks[1] - stock, rk, pr, STOCK_STATE, states[1]);
  else for (const i of INTERPRETATIONS) acc.stockToFirst[i].skip('no_star1_profile');

  for (let s = 1; s <= maxStars; s += 1) {
    if (states[s]) recordAll(acc.stockToStar, ranks[s] - stock, rk, pr, STOCK_STATE, states[s]);
    else for (const i of INTERPRETATIONS) acc.stockToStar[i].skip('no_profile');
  }

  // Successive star transitions.
  for (let s = 2; s <= maxStars; s += 1) {
    const key = `star_${s - 1}_to_${s}`;
    acc.transitionsByStar[key] ||= makeBuckets();
    if (!states[s] || !states[s - 1]) {
      for (const i of INTERPRETATIONS) {
        acc.transitions[i].skip('missing_profile');
        acc.transitionsByStar[key][i].skip('missing_profile');
      }
      continue;
    }
    const monotone = ATTRS.every((a) => KINDS.every((k) => states[s][k][a] >= states[s - 1][k][a]))
      && states[s].stage >= states[s - 1].stage;
    if (!monotone) acc.nonMonotoneTransitions += 1;
    recordAll(acc.transitions, ranks[s] - ranks[s - 1], rk, pr, states[s - 1], states[s]);
    recordAll(acc.transitionsByStar[key], ranks[s] - ranks[s - 1], rk, pr, states[s - 1], states[s]);
    // Break out transitions where epic changed (EIP unlock) vs not, for component isolation.
    const epicMoved = ATTRS.some((a) => states[s].epic[a] !== states[s - 1].epic[a]);
    recordAll(epicMoved ? acc.transitionsWithEpic : acc.transitionsNoEpic, ranks[s] - ranks[s - 1], rk, pr, states[s - 1], states[s]);
  }

  // Endpoints.
  const maxState = states[maxStars];
  const noEipRank = finite(car.no_eip_stats?.rank);
  const goldRank = finite(car.max_stats?.rank);
  if (maxState && noEipRank != null) {
    recordAll(acc.stockToNoEip, noEipRank - stock, rk, pr, STOCK_STATE, noEipStateFromMax(maxState));
  } else for (const i of INTERPRETATIONS) acc.stockToNoEip[i].skip('missing_endpoint');
  if (maxState && noEipRank != null && goldRank != null) {
    recordAll(acc.noEipToGold, goldRank - noEipRank, rk, pr, noEipStateFromMax(maxState), maxState);
  } else for (const i of INTERPRETATIONS) acc.noEipToGold[i].skip('missing_endpoint');
  if (maxState && goldRank != null) {
    recordAll(acc.stockToGold, goldRank - stock, rk, pr, STOCK_STATE, maxState);
  } else for (const i of INTERPRETATIONS) acc.stockToGold[i].skip('missing_endpoint');

  // Endpoint identities worth tracking separately (they do not depend on rk/pr).
  if (ranks[maxStars] != null && goldRank != null) {
    acc.identity.maxProfileRankEqualsMaxStats += ranks[maxStars] === goldRank ? 1 : 0;
    acc.identity.maxProfileRankChecked += 1;
  }
  const zeroEpic = maxState && ATTRS.every((a) => maxState.epic[a] === 0);
  if (zeroEpic && noEipRank != null && goldRank != null) {
    acc.identity.zeroEpicChecked += 1;
    if (noEipRank === goldRank) acc.identity.zeroEpicNoEipEqualsGold += 1;
  }

  result.usable = true;
  result.states = states;
  result.ranks = ranks;
  result.stock = stock;
  result.noEipRank = noEipRank;
  result.goldRank = goldRank;
  result.maxState = maxState;
  return result;
}

/** Package model (best interpretation) rank at a given state: stock + stage + kinds. */
function modelRank(stock, rk, pr, state, interpretation) {
  const c = componentDeltas(rk, pr, STOCK_STATE, state, interpretation);
  if (!c) return null;
  return stock + c.stage + c.common + c.rare + c.epic;
}

/**
 * Diagnostic only (not a solver): is the operator-entered manualRank reachable as
 * no-EIP-at-star + sum(n_attr * epic_rank_attr) with 0 <= n_attr <= epic slots at that star?
 * Tried for the car star level and for upgStar. Operator numbers may include EVO/OC/partial
 * regular upgrades, so a miss is not an error in the rank reference.
 */
function manualRankFeasibility(entry, g) {
  const {evaluated, rec} = entry;
  const out = {exact_no_eip_or_full: false, feasible_epic_subset: false, in_range_not_feasible: false, below_lower_bound: false, above_upper_bound: false, chance_density: null};
  const candidates = new Set([g.star, g.upgStar].filter((n) => Number.isInteger(n) && n >= 1 && evaluated.states[n]));
  let anyInRange = false;
  for (const star of candidates) {
    const full = evaluated.states[star];
    const lower = modelRank(evaluated.stock, rec.rk, rec.pr, noEipStateFromMax(full), 'incremental');
    const upper = modelRank(evaluated.stock, rec.rk, rec.pr, full, 'incremental');
    const diff = g.manualRank - lower;
    if (g.manualRank === lower || g.manualRank === upper) out.exact_no_eip_or_full = true;
    if (g.manualRank >= lower && g.manualRank <= upper) anyInRange = true;
    if (diff >= 0) {
      const caps = ATTRS.map((a) => full.epic[a]);
      const gains = rec.pr.map((row) => row[2]);
      const sums = new Set();
      for (let n0 = 0; n0 <= caps[0]; n0 += 1) {
        for (let n1 = 0; n1 <= caps[1]; n1 += 1) {
          for (let n2 = 0; n2 <= caps[2]; n2 += 1) {
            for (let n3 = 0; n3 <= caps[3]; n3 += 1) sums.add(n0 * gains[0] + n1 * gains[1] + n2 * gains[2] + n3 * gains[3]);
          }
        }
      }
      if (sums.has(diff)) out.feasible_epic_subset = true;
      // Chance baseline: share of integer ranks in [no-EIP, full] reachable by some EIP subset.
      const density = sums.size / (upper - lower + 1);
      if (out.chance_density == null || density > out.chance_density) out.chance_density = density;
    }
  }
  out.in_range_not_feasible = anyInRange && !out.feasible_epic_subset;
  out.below_lower_bound = candidates.size > 0 && !anyInRange && g.manualRank < Math.min(...[...candidates].map((star) => modelRank(evaluated.stock, rec.rk, rec.pr, noEipStateFromMax(evaluated.states[star]), 'incremental')));
  out.above_upper_bound = candidates.size > 0 && !anyInRange && !out.below_lower_bound;
  return out;
}

function summariseBuckets(b) {
  return Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v.summary()]));
}

function asecEndpoints(asecCar) {
  return {
    stock: finite(asecCar.stock_stats?.rank),
    no_eip: finite(asecCar.no_eip_stats?.rank),
    gold: finite(asecCar.max_stats?.rank),
    max_stars: asecCar.max_stars ?? null,
  };
}

function pushLimited(list, value, limit = 25) {
  if (list.length < limit) list.push(value);
}

function main() {
  const rankPath = path.resolve(arg('rank', '/tmp/a9-rank-backup.json'));
  const detailsPath = path.resolve(arg('details', path.join(root, 'private/a9-details-normalized.json')));
  const asecPath = path.resolve(arg('asec', path.join(root, 'private/asec-cohort-normalized.json')));
  const garagePath = path.resolve(arg('garage', path.join(root, 'private/a9-full-rank-garage-export.json')));
  const outPath = path.resolve(arg('out', path.join(root, 'private/a9-full-rank-reconciliation-audit.json')));
  const primary = arg('primary', 'incremental');
  if (!INTERPRETATIONS.includes(primary)) throw new Error(`--primary must be one of ${INTERPRETATIONS.join(',')}`);

  const rankDoc = loadJson(rankPath);
  const rankMap = rankDoc?.d;
  if (!rankMap || typeof rankMap !== 'object') throw new Error('api_rank.json missing d map');
  const detailsDoc = loadJson(detailsPath);
  const detailsCars = Array.isArray(detailsDoc.cars) ? detailsDoc.cars : [];
  const asecDoc = fs.existsSync(asecPath) ? loadJson(asecPath) : {cars: []};
  const asecById = Object.fromEntries((asecDoc.cars || []).map((c) => [c.car_id, c]));
  const garageDoc = fs.existsSync(garagePath) ? loadJson(garagePath) : null;

  const byProvider = new Map();
  const byCarId = new Map();
  for (const car of detailsCars) {
    const pid = car.provider_car_id ?? car.raw_provider?.id;
    if (pid != null) byProvider.set(String(pid), car);
    byCarId.set(car.car_id, car);
  }

  const acc = {
    stockToFirst: makeBuckets(),
    stockToStar: makeBuckets(),
    transitions: makeBuckets(),
    transitionsByStar: {},
    transitionsWithEpic: makeBuckets(),
    transitionsNoEpic: makeBuckets(),
    stockToNoEip: makeBuckets(),
    noEipToGold: makeBuckets(),
    stockToGold: makeBuckets(),
    nonMonotoneTransitions: 0,
    partCountShape: {star_points: 0, nonuniform_part_counts: 0, nonuniform_exact_primary: 0, epic_nonuniform: 0, epic_nonuniform_exact_primary: 0},
    identity: {
      maxProfileRankChecked: 0,
      maxProfileRankEqualsMaxStats: 0,
      zeroEpicChecked: 0,
      zeroEpicNoEipEqualsGold: 0,
    },
  };

  const evalByCarId = new Map();
  const tallies = {
    rank_entries: Object.keys(rankMap).length,
    details_cars: detailsCars.length,
    rank_mapped: 0,
    rank_unmapped: 0,
    details_without_rank: 0,
    rank_usable: 0,
    rank_unusable: 0,
    rk_len_equals_max_stage: 0,
    rk_len_differs_from_max_stage: 0,
  };
  const rkLenDistribution = {};
  const unmappedRank = [];

  for (const [pid, rec] of Object.entries(rankMap)) {
    const car = byProvider.get(pid);
    if (!car) {
      tallies.rank_unmapped += 1;
      pushLimited(unmappedRank, pid);
      continue;
    }
    tallies.rank_mapped += 1;
    const evaluated = evaluateCar(car, rec, acc);
    evalByCarId.set(car.car_id, {car, rec, evaluated});
    if (evaluated.usable) {
      tallies.rank_usable += 1;
      const maxStage = Math.max(...Object.values(evaluated.states).map((s) => s.stage));
      if (maxStage === rec.rk.length) tallies.rk_len_equals_max_stage += 1;
      else tallies.rk_len_differs_from_max_stage += 1;
      rkLenDistribution[rec.rk.length] = (rkLenDistribution[rec.rk.length] || 0) + 1;
    } else tallies.rank_unusable += 1;
  }
  for (const car of detailsCars) {
    const pid = String(car.provider_car_id ?? '');
    if (!pid || !rankMap[pid]) tallies.details_without_rank += 1;
  }

  // Per-car "does the primary interpretation reproduce every observed rank in the car?"
  const carFullyExact = {};
  let carsFullyExact = 0;
  let carsPartial = 0;
  const nonExactCars = [];
  for (const [carId, {car, rec, evaluated}] of evalByCarId.entries()) {
    if (!evaluated.usable) continue;
    let bad = 0;
    let total = 0;
    const badSteps = [];
    for (const [s, state] of Object.entries(evaluated.states)) {
      total += 1;
      const pred = modelRank(evaluated.stock, rec.rk, rec.pr, state, primary);
      if (pred !== evaluated.ranks[s]) {
        bad += 1;
        badSteps.push({star: Number(s), actual: evaluated.ranks[s], predicted: pred});
      }
    }
    const nei = evaluated.maxState ? modelRank(evaluated.stock, rec.rk, rec.pr, noEipStateFromMax(evaluated.maxState), primary) : null;
    if (evaluated.noEipRank != null && nei !== evaluated.noEipRank) {
      bad += 1;
      badSteps.push({star: 'no_eip', actual: evaluated.noEipRank, predicted: nei});
    }
    total += 1;
    carFullyExact[carId] = bad === 0;
    if (bad === 0) carsFullyExact += 1;
    else {
      carsPartial += 1;
      pushLimited(nonExactCars, {car_id: carId, provider_car_id: car.provider_car_id, total_points: total, bad_points: bad, bad: badSteps.slice(0, 6)}, 40);
    }
  }

  // ------------------------------------------------------------------------------------
  // ASEC vs A9 conflicts (individual)
  // ------------------------------------------------------------------------------------
  const asecConflicts = [];
  let asecOverlap = 0;
  let asecAgree = 0;
  const asecCross = {
    cars_compared: 0,
    star_points_compared: 0,
    star_rank_equal_to_a9: 0,
    star_rank_differs_from_a9: 0,
    star_state_differs_from_a9: 0,
    asec_model_points: 0,
    asec_model_exact: 0,
    asec_model_exact_cars: 0,
    asec_model_nonexact_cars: 0,
    nonexact_car_ids: [],
  };
  const asecResidualBucket = new Bucket();
  for (const [carId, {car, rec, evaluated}] of evalByCarId.entries()) {
    const asec = asecById[carId];
    if (!asec) continue;
    asecOverlap += 1;
    if (evaluated.usable) {
      asecCross.cars_compared += 1;
      const asecStock = finite(asec.stock_stats?.rank);
      let carBad = 0;
      for (let s = 1; s <= car.max_stars; s += 1) {
        const p = profileAt(asec, s);
        const st = p ? stateFromProfile(p) : null;
        const aRank = p ? finite(p.stats?.rank) : null;
        if (!st || aRank == null || asecStock == null || !evaluated.states[s]) continue;
        asecCross.star_points_compared += 1;
        if (aRank === evaluated.ranks[s]) asecCross.star_rank_equal_to_a9 += 1;
        else asecCross.star_rank_differs_from_a9 += 1;
        const a9s = evaluated.states[s];
        const sameState = st.stage === a9s.stage && ATTRS.every((a) => KINDS.every((k) => st[k][a] === a9s[k][a]));
        if (!sameState) asecCross.star_state_differs_from_a9 += 1;
        const pred = modelRank(asecStock, rec.rk, rec.pr, st, primary);
        asecCross.asec_model_points += 1;
        asecResidualBucket.add(aRank, pred, null);
        if (pred === aRank) asecCross.asec_model_exact += 1;
        else carBad += 1;
      }
      if (carBad === 0) asecCross.asec_model_exact_cars += 1;
      else {
        asecCross.asec_model_nonexact_cars += 1;
        asecCross.nonexact_car_ids.push(carId);
      }
    }
    const a9 = {
      stock: finite(car.stock_stats?.rank),
      no_eip: finite(car.no_eip_stats?.rank),
      gold: finite(car.max_stats?.rank),
      max_stars: car.max_stars,
    };
    const as = asecEndpoints(asec);
    const agree = a9.stock === as.stock && a9.no_eip === as.no_eip && a9.gold === as.gold;
    if (agree) {
      asecAgree += 1;
      continue;
    }
    const maxState = evaluated.usable ? evaluated.maxState : null;
    const modelNoEip = maxState ? modelRank(a9.stock, rec.rk, rec.pr, noEipStateFromMax(maxState), primary) : null;
    const modelGold = maxState ? modelRank(a9.stock, rec.rk, rec.pr, maxState, primary) : null;
    // Same model using the ASEC stock baseline (does the rank reference support ASEC's numbers?).
    const modelNoEipFromAsecStock = maxState && as.stock != null ? modelRank(as.stock, rec.rk, rec.pr, noEipStateFromMax(maxState), primary) : null;
    const modelGoldFromAsecStock = maxState && as.stock != null ? modelRank(as.stock, rec.rk, rec.pr, maxState, primary) : null;
    const a9Epic = maxState ? ATTRS.map((a, i) => ({attr: a, epic_rank_per_eip: rec.pr[i][2], slots: maxState.epic[a]})) : null;
    asecConflicts.push({
      car_id: carId,
      name: car.name,
      provider_car_id: car.provider_car_id,
      a9,
      asec: as,
      differences: {
        stock: as.stock == null || a9.stock == null ? null : as.stock - a9.stock,
        no_eip: as.no_eip == null || a9.no_eip == null ? null : as.no_eip - a9.no_eip,
        gold: as.gold == null || a9.gold == null ? null : as.gold - a9.gold,
        eip_delta_a9: a9.gold != null && a9.no_eip != null ? a9.gold - a9.no_eip : null,
        eip_delta_asec: as.gold != null && as.no_eip != null ? as.gold - as.no_eip : null,
      },
      rank_reference_model_from_a9_stock: {no_eip: modelNoEip, gold: modelGold},
      rank_reference_model_from_asec_stock: {no_eip: modelNoEipFromAsecStock, gold: modelGoldFromAsecStock},
      a9_matches_rank_reference: modelNoEip === a9.no_eip && modelGold === a9.gold,
      asec_matches_rank_reference_from_asec_stock: modelNoEipFromAsecStock === as.no_eip && modelGoldFromAsecStock === as.gold,
      a9_epic_reference: a9Epic,
      per_star: evaluated.usable ? Object.keys(evaluated.states).map((star) => {
        const p = profileAt(asec, Number(star));
        const st = p ? stateFromProfile(p) : null;
        const aRank = p ? finite(p.stats?.rank) : null;
        const a9State = evaluated.states[star];
        const a9Model = modelRank(a9.stock, rec.rk, rec.pr, a9State, primary);
        return {
          star: Number(star),
          stage: a9State.stage,
          a9_rank: evaluated.ranks[star],
          asec_rank: aRank,
          asec_minus_a9: aRank == null ? null : aRank - evaluated.ranks[star],
          rank_reference_model: a9Model,
          asec_minus_model: aRank == null ? null : aRank - a9Model,
          same_stage_and_part_counts: !!st && st.stage === a9State.stage
            && ATTRS.every((a) => KINDS.every((k) => st[k][a] === a9State[k][a])),
        };
      }) : null,
      a9_vs_asec_stats_identical: ATTRS.every((a) => {
        const key = a === 'top_speed' ? 'top_speed_mph' : a;
        return car.max_stats?.[key] === asec.max_stats?.[key] && car.stock_stats?.[key] === asec.stock_stats?.[key];
      }),
      asec_issues: asec.issues ?? null,
      a9_issues: car.issues ?? null,
    });
  }

  // ------------------------------------------------------------------------------------
  // Personal garage coverage
  // ------------------------------------------------------------------------------------
  let garage = null;
  if (garageDoc && Array.isArray(garageDoc.cars)) {
    const cars = garageDoc.cars;
    const isUnlocked = (c) => c.locked === false;
    const slice = (list) => {
      const t = {
        records: list.length,
        in_a9_details: 0,
        in_a9_rank_table: 0,
        rank_model_usable: 0,
        primary_model_exact_all_points: 0,
        in_asec: 0,
        in_a9_and_asec: 0,
        asec_only: 0,
        neither_catalog: 0,
        a9_only: 0,
        rank_reference_covers_owned_star: 0,
        rank_reference_exact_at_owned_star: 0,
        evo_flagged: 0,
        evo_flagged_with_rank_ref: 0,
        oc_flagged: 0,
        oc_flagged_with_rank_ref: 0,
        rank_ref_with_zero_epic_at_max: 0,
        manual_rank_present: 0,
        owned_upg_star_unknown: 0,
        owned_upg_star_zero_stock_covered: 0,
        owned_upg_star_ge1_covered: 0,
        rank_reference_covers_owned_to_gold_max: 0,
        manual_rank_diag_plain: {cars: 0, chance_density_sum: 0, equals_package_endpoint_at_some_state: 0, explained_by_no_eip_plus_epic_subset: 0, in_range_but_no_epic_subset: 0, below_lower_bound: 0, above_upper_bound: 0},
        manual_rank_diag_evo_or_oc: {cars: 0, chance_density_sum: 0, equals_package_endpoint_at_some_state: 0, explained_by_no_eip_plus_epic_subset: 0, in_range_but_no_epic_subset: 0, below_lower_bound: 0, above_upper_bound: 0},
        asec_a9_endpoint_conflict: 0,
        owned_star_exceeds_max_stars: 0,
      };
      const missingA9 = [];
      const missingRank = [];
      const neither = [];
      for (const g of list) {
        const a9 = byCarId.get(g.carId);
        const asec = asecById[g.carId];
        const entry = evalByCarId.get(g.carId);
        if (a9) t.in_a9_details += 1;
        if (asec) t.in_asec += 1;
        if (a9 && asec) t.in_a9_and_asec += 1;
        if (!a9 && asec) t.asec_only += 1;
        if (a9 && !asec) t.a9_only += 1;
        if (!a9 && !asec) {
          t.neither_catalog += 1;
          pushLimited(neither, g.carId, 40);
        }
        if (!a9) pushLimited(missingA9, g.carId, 40);
        if (g.evo) {
          t.evo_flagged += 1;
        }
        if (g.oc) t.oc_flagged += 1;
        if (entry) {
          t.in_a9_rank_table += 1;
          if (g.evo) t.evo_flagged_with_rank_ref += 1;
          if (g.oc) t.oc_flagged_with_rank_ref += 1;
          if (entry.evaluated.usable) {
            t.rank_model_usable += 1;
            if (carFullyExact[g.carId]) t.primary_model_exact_all_points += 1;
            if (entry.evaluated.maxState && ATTRS.every((a) => entry.evaluated.maxState.epic[a] === 0)) t.rank_ref_with_zero_epic_at_max += 1;
            const star = Number.isInteger(g.upgStar) ? g.upgStar : null;
            if (star == null) t.owned_upg_star_unknown += 1;
            else if (star > entry.car.max_stars) t.owned_star_exceeds_max_stars += 1;
            else if (star === 0) {
              t.owned_upg_star_zero_stock_covered += 1;
              t.rank_reference_covers_owned_star += 1;
              t.rank_reference_exact_at_owned_star += 1;
            } else if (entry.evaluated.states[star]) {
              t.owned_upg_star_ge1_covered += 1;
              t.rank_reference_covers_owned_star += 1;
              const pred = modelRank(entry.evaluated.stock, entry.rec.rk, entry.rec.pr, entry.evaluated.states[star], primary);
              if (pred === entry.evaluated.ranks[star]) t.rank_reference_exact_at_owned_star += 1;
            }
            const ownedStarKnown = star != null && star <= entry.car.max_stars;
            if (ownedStarKnown) {
              const target = entry.evaluated.states[entry.car.max_stars];
              const fromState = star === 0 ? STOCK_STATE : entry.evaluated.states[star];
              if (fromState && target) t.rank_reference_covers_owned_to_gold_max += 1;
            }
            if (Number.isInteger(g.manualRank)) {
              const feas = manualRankFeasibility(entry, g);
              const bucket = g.evo || g.oc ? t.manual_rank_diag_evo_or_oc : t.manual_rank_diag_plain;
              bucket.cars += 1;
              if (feas.chance_density != null) bucket.chance_density_sum += feas.chance_density;
              if (feas.exact_no_eip_or_full) bucket.equals_package_endpoint_at_some_state += 1;
              if (feas.feasible_epic_subset) bucket.explained_by_no_eip_plus_epic_subset += 1;
              if (feas.in_range_not_feasible) bucket.in_range_but_no_epic_subset += 1;
              if (feas.below_lower_bound) bucket.below_lower_bound += 1;
              if (feas.above_upper_bound) bucket.above_upper_bound += 1;
            }
          }
          if (asec) {
            const aEp = asecEndpoints(asec);
            if (aEp.no_eip != null && aEp.gold != null && (aEp.no_eip !== entry.evaluated.noEipRank || aEp.gold !== entry.evaluated.goldRank)) {
              t.asec_a9_endpoint_conflict += 1;
            }
          }
        } else if (a9) {
          pushLimited(missingRank, g.carId, 40);
        }
        if (Number.isInteger(g.manualRank)) t.manual_rank_present += 1;
      }
      return {
        ...t,
        a9_details_missing_rank_row: t.in_a9_details - t.in_a9_rank_table,
        rank_reference_gap_ids: missingRank,
        not_in_a9_details_ids: missingA9,
        neither_catalog_ids: neither,
      };
    };
    const unlocked = cars.filter(isUnlocked);
    const locked = cars.filter((c) => !isUnlocked(c));
    garage = {
      workspace_id: garageDoc.workspace_id ?? null,
      workspace_revision: garageDoc.revision ?? null,
      workspace_fingerprint_md5: garageDoc.fingerprint ?? null,
      all_300: slice(cars),
      unlocked_276: slice(unlocked),
      locked_24: slice(locked),
      unique_car_ids: new Set(cars.map((c) => c.carId)).size,
      duplicates: cars.length - new Set(cars.map((c) => c.carId)).size,
    };
  }

  const report = {
    audited_at: new Date().toISOString(),
    mode: 'read_only_research',
    sources: {
      rank: rankPath,
      rank_version: rankDoc.v ?? null,
      details: detailsPath,
      asec: fs.existsSync(asecPath) ? asecPath : null,
      garage_export: garageDoc ? garagePath : null,
    },
    primary_interpretation: primary,
    interpretation_definitions: {
      incremental: 'rk[i][attr] = rank gained by regular stage i+1 for that attribute; stage delta (a->b) = sum over rows a..b-1 and all 4 attributes. Stock = stage 0.',
      cumulative: 'rk[i][attr] = cumulative regular-stage rank at stage i+1; stage delta = sum(rk[b-1]) - sum(rk[a-1]).',
      row_offset_plus1: 'alignment probe: incremental rows shifted one stage late (proves row i is stage i+1, not stage i+2). A first-difference-of-rows reading telescopes to the cumulative reading, so it is not tested separately.',
      pr: 'pr[attr] = [common, rare, epic] rank per imported part; part delta = count delta (from star_profiles cumulative caps) * pr',
      full_package: 'rank(state) = stock_rank + stage + common + rare + epic components',
    },
    tallies,
    rk_length_distribution: rkLenDistribution,
    car_level: {
      primary_model_fully_exact_cars: carsFullyExact,
      primary_model_not_fully_exact_cars: carsPartial,
      non_monotone_star_transitions: acc.nonMonotoneTransitions,
      part_count_shape: acc.partCountShape,
      non_exact_cars_sample: nonExactCars,
    },
    reconciliation: {
      stock_to_first_star: summariseBuckets(acc.stockToFirst),
      stock_to_every_star_package: summariseBuckets(acc.stockToStar),
      successive_star_transitions: summariseBuckets(acc.transitions),
      successive_star_transitions_by_pair: Object.fromEntries(Object.entries(acc.transitionsByStar).map(([k, v]) => [k, summariseBuckets(v)])),
      transitions_where_epic_changes: summariseBuckets(acc.transitionsWithEpic),
      transitions_without_epic_change: summariseBuckets(acc.transitionsNoEpic),
      stock_to_no_eip: summariseBuckets(acc.stockToNoEip),
      no_eip_to_gold_max: summariseBuckets(acc.noEipToGold),
      stock_to_gold_max: summariseBuckets(acc.stockToGold),
      endpoint_identities: acc.identity,
    },
    asec: {
      overlap: asecOverlap,
      endpoint_agree: asecAgree,
      endpoint_disagree: asecOverlap - asecAgree,
      cross_source_star_check: {...asecCross, asec_model_residuals: asecResidualBucket.summary()},
      conflicts: asecConflicts,
    },
    personal_garage: garage,
    unmapped_rank_provider_ids_sample: unmappedRank,
    provenance: {
      rank_source: 'A9Garage public backup api_rank.json (a9garage-backup-data via jsDelivr CDN). Restricted scripts (a9_unpack.js, HTTP 403) were not bypassed.',
      details_source: 'private/a9-details-normalized.json (public JSON referenced by the a9garage web app; redistribution not established; keep private)',
      asec_source: 'private/asec-cohort-normalized.json (ASEC carSingle pages; calculation candidates)',
      garage_source: 'Read-only SELECT of car ids/flags from personal workspace JSON (PG 5556); no writes',
      evo_oc: 'rk/pr contain no EVO or Overclock terms. Any car with EVO parts or OC is outside this rank reference and must keep EIP/rank estimates withheld.',
      validation: 'Exact reconciliation is source-consistency bookkeeping. It never sets rank_validated/stat_validated.',
      redistribution: 'This report holds counts, residual histograms, and per-car numeric case studies for the two ASEC/A9 conflicts only. Raw api_rank.json is not copied.',
    },
  };

  fs.mkdirSync(path.dirname(outPath), {recursive: true});
  fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);
  const brief = {
    out: outPath,
    tallies,
    car_level: report.car_level,
    stock_to_first_star: Object.fromEntries(INTERPRETATIONS.map((i) => [i, [report.reconciliation.stock_to_first_star[i].exact, report.reconciliation.stock_to_first_star[i].attempts]])),
    stock_to_every_star: Object.fromEntries(INTERPRETATIONS.map((i) => [i, [report.reconciliation.stock_to_every_star_package[i].exact, report.reconciliation.stock_to_every_star_package[i].attempts]])),
    transitions: Object.fromEntries(INTERPRETATIONS.map((i) => [i, [report.reconciliation.successive_star_transitions[i].exact, report.reconciliation.successive_star_transitions[i].attempts]])),
    stock_to_no_eip: Object.fromEntries(INTERPRETATIONS.map((i) => [i, [report.reconciliation.stock_to_no_eip[i].exact, report.reconciliation.stock_to_no_eip[i].attempts]])),
    no_eip_to_gold: Object.fromEntries(INTERPRETATIONS.map((i) => [i, [report.reconciliation.no_eip_to_gold_max[i].exact, report.reconciliation.no_eip_to_gold_max[i].attempts]])),
    stock_to_gold: Object.fromEntries(INTERPRETATIONS.map((i) => [i, [report.reconciliation.stock_to_gold_max[i].exact, report.reconciliation.stock_to_gold_max[i].attempts]])),
  };
  console.log(JSON.stringify(brief, null, 2));
}

main();
