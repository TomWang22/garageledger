/**
 * Read-only catalog-wide audit of A9Garage api_rank.json vs normalized details.
 * Does not write catalogs, promote validation flags, or redistribute provider JSON.
 *
 * Usage:
 *   node tools/a9_rank_reference_audit.mjs \
 *     [--rank=/path/to/api_rank.json] \
 *     [--details=private/a9-details-normalized.json] \
 *     [--asec=private/asec-cohort-normalized.json] \
 *     [--out=path/report.json]
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ATTRS = ['top_speed', 'acceleration', 'handling', 'nitro'];
const KIND = ['common', 'rare', 'epic'];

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

function int(n) {
  return Number.isInteger(n) && n >= 0 ? n : null;
}

function epicMap(profile) {
  if (!profile?.epic || typeof profile.epic !== 'object') return null;
  const out = {};
  for (const attr of ATTRS) {
    const n = profile.epic[attr];
    if (!Number.isInteger(n) || n < 0) return null;
    out[attr] = n;
  }
  return out;
}

function parsePr(pr) {
  if (!Array.isArray(pr) || pr.length !== 4) return {ok: false, reason: 'pr_shape'};
  const byAttr = {};
  for (let i = 0; i < 4; i += 1) {
    const row = pr[i];
    if (!Array.isArray(row) || row.length !== 3 || row.some((v) => !Number.isInteger(v))) {
      return {ok: false, reason: 'pr_row'};
    }
    byAttr[ATTRS[i]] = Object.fromEntries(KIND.map((k, j) => [k, row[j]]));
  }
  return {ok: true, byAttr};
}

function parseRk(rk) {
  if (!Array.isArray(rk) || rk.length === 0) return {ok: false, reason: 'rk_empty'};
  for (const row of rk) {
    if (!Array.isArray(row) || row.length !== 4 || row.some((v) => !Number.isInteger(v))) {
      return {ok: false, reason: 'rk_row'};
    }
  }
  return {ok: true, stages: rk.length, rows: rk};
}

function sumEpicContribution(byAttr, slots) {
  let total = 0;
  const perAttr = {};
  for (const attr of ATTRS) {
    const gain = byAttr[attr].epic;
    const n = slots[attr];
    const contrib = gain * n;
    perAttr[attr] = {rank_per_eip: gain, slots: n, contribution: contrib};
    total += contrib;
  }
  return {total, perAttr};
}

function classifyEvoOc(car) {
  const evo = car.evo_supported === true || car.raw?.evo === true || car.evo != null;
  return {evo_supported: !!evo};
}

function main() {
  const rankPath = path.resolve(arg('rank', '/tmp/a9-rank-backup.json'));
  const detailsPath = path.resolve(arg('details', path.join(root, 'private/a9-details-normalized.json')));
  const asecPath = path.resolve(arg('asec', path.join(root, 'private/asec-cohort-normalized.json')));
  const outPath = path.resolve(arg('out', path.join(root, 'private/a9-rank-reference-audit.json')));

  const rankDoc = loadJson(rankPath);
  const detailsDoc = loadJson(detailsPath);
  const asecDoc = fs.existsSync(asecPath) ? loadJson(asecPath) : {cars: []};
  const rankMap = rankDoc?.d && typeof rankDoc.d === 'object' ? rankDoc.d : null;
  if (!rankMap) throw new Error('api_rank.json missing d map');
  const detailsCars = Array.isArray(detailsDoc.cars) ? detailsDoc.cars : [];
  const asecById = Object.fromEntries((asecDoc.cars || []).map((c) => [c.car_id, c]));

  const byProvider = new Map();
  for (const car of detailsCars) {
    const pid = car.provider_car_id ?? car.raw_provider?.id;
    if (pid == null) continue;
    byProvider.set(String(pid), car);
  }

  const tallies = {
    rankEntries: Object.keys(rankMap).length,
    detailsCars: detailsCars.length,
    mappedIdentity: 0,
    unmappedRankIds: 0,
    detailsWithoutRank: 0,
    prParseOk: 0,
    prParseFail: 0,
    rkParseOk: 0,
    rkParseFail: 0,
    hasNoEipAndGoldRank: 0,
    missingNoEipRank: 0,
    missingGoldRank: 0,
    goldMaxEpicSlotsKnown: 0,
    asymmetricMaxEpic: 0,
    zeroEpicAtMax: 0,
    reconcileExact: 0,
    reconcileMismatch: 0,
    reconcileSkippedNoSlots: 0,
    reconcileSkippedNoEndpoints: 0,
    midStarProfilesWithEpic: 0,
    midStarReconcileAttempted: 0,
    midStarExactVsPriorFull: 0,
    midStarMismatchVsPriorFull: 0,
    evoSupportedWithRank: 0,
    asecOverlap: 0,
    asecEndpointAgree: 0,
    asecEndpointDisagree: 0,
  };

  const unmapped = [];
  const mismatches = [];
  const samples = {exact: [], mismatch: [], asymmetric: [], zeroEpic: [], midStar: []};

  for (const [pid, rec] of Object.entries(rankMap)) {
    const car = byProvider.get(pid);
    if (!car) {
      tallies.unmappedRankIds += 1;
      if (unmapped.length < 25) unmapped.push(pid);
      continue;
    }
    tallies.mappedIdentity += 1;
    if (asecById[car.car_id]) tallies.asecOverlap += 1;
    if (classifyEvoOc(car).evo_supported) tallies.evoSupportedWithRank += 1;

    const pr = parsePr(rec.pr);
    const rk = parseRk(rec.rk);
    if (pr.ok) tallies.prParseOk += 1;
    else tallies.prParseFail += 1;
    if (rk.ok) tallies.rkParseOk += 1;
    else tallies.rkParseFail += 1;
    if (!pr.ok) continue;

    const maxStars = int(car.max_stars);
    const maxProfile = maxStars != null ? (car.star_profiles?.[maxStars] || car.star_profiles?.[String(maxStars)]) : null;
    const maxEpic = epicMap(maxProfile);
    const noEipRank = finite(car.no_eip_stats?.rank);
    const goldRank = finite(car.max_stats?.rank ?? maxProfile?.stats?.rank);
    if (noEipRank != null && goldRank != null) tallies.hasNoEipAndGoldRank += 1;
    if (noEipRank == null) tallies.missingNoEipRank += 1;
    if (goldRank == null) tallies.missingGoldRank += 1;

    if (!maxEpic) {
      tallies.reconcileSkippedNoSlots += 1;
      continue;
    }
    tallies.goldMaxEpicSlotsKnown += 1;
    const slotValues = ATTRS.map((a) => maxEpic[a]);
    if (slotValues.some((n) => n !== slotValues[0])) {
      tallies.asymmetricMaxEpic += 1;
      if (samples.asymmetric.length < 12) {
        samples.asymmetric.push({car_id: car.car_id, provider_car_id: pid, epic: maxEpic});
      }
    }
    if (slotValues.every((n) => n === 0)) {
      tallies.zeroEpicAtMax += 1;
      if (samples.zeroEpic.length < 12) samples.zeroEpic.push({car_id: car.car_id, provider_car_id: pid});
    }

    if (noEipRank == null || goldRank == null) {
      tallies.reconcileSkippedNoEndpoints += 1;
      continue;
    }

    const packageDelta = goldRank - noEipRank;
    const contrib = sumEpicContribution(pr.byAttr, maxEpic);
    const row = {
      car_id: car.car_id,
      provider_car_id: Number(pid),
      max_stars: maxStars,
      no_eip_rank: noEipRank,
      gold_rank: goldRank,
      package_delta: packageDelta,
      source_epic_sum: contrib.total,
      delta: contrib.total - packageDelta,
      epic_slots: maxEpic,
      epic_rank_per_attr: Object.fromEntries(ATTRS.map((a) => [a, pr.byAttr[a].epic])),
      rk_stages: rk.ok ? rk.stages : null,
    };

    // ASEC endpoint comparison when both exist
    const asec = asecById[car.car_id];
    if (asec) {
      const aNo = finite(asec.no_eip_stats?.rank);
      const aGold = finite(asec.max_stats?.rank);
      if (aNo != null && aGold != null) {
        if (aNo === noEipRank && aGold === goldRank) tallies.asecEndpointAgree += 1;
        else {
          tallies.asecEndpointDisagree += 1;
          row.asec_no_eip_rank = aNo;
          row.asec_gold_rank = aGold;
        }
      }
    }

    if (contrib.total === packageDelta) {
      tallies.reconcileExact += 1;
      if (samples.exact.length < 12) samples.exact.push(row);
    } else {
      tallies.reconcileMismatch += 1;
      if (mismatches.length < 40) mismatches.push(row);
      if (samples.mismatch.length < 12) samples.mismatch.push(row);
    }

    // Mid-star: compare incremental epic unlocks between consecutive star full packages
    // using source epic rank * newly unlocked slots vs (starN.rank - starN-1.rank).
    // This is NOT a no-EIP baseline; it only checks whether full-package rank steps
    // equal prior package + newly unlocked epic contributions + unknown regular deltas.
    if (maxStars != null) {
      for (let star = 2; star <= maxStars; star += 1) {
        const cur = car.star_profiles?.[star] || car.star_profiles?.[String(star)];
        const prev = car.star_profiles?.[star - 1] || car.star_profiles?.[String(star - 1)];
        const curEpic = epicMap(cur);
        const prevEpic = epicMap(prev);
        if (!curEpic || !prevEpic) continue;
        const unlocked = Object.fromEntries(ATTRS.map((a) => [a, curEpic[a] - prevEpic[a]]));
        if (ATTRS.every((a) => unlocked[a] === 0)) continue;
        tallies.midStarProfilesWithEpic += 1;
        const curRank = finite(cur?.stats?.rank);
        const prevRank = finite(prev?.stats?.rank);
        if (curRank == null || prevRank == null) continue;
        tallies.midStarReconcileAttempted += 1;
        const epicOnly = sumEpicContribution(pr.byAttr, unlocked).total;
        const step = curRank - prevRank;
        // Exact equality would mean the entire star step is explained by new EIP ranks alone
        // (no regular upgrade rank in that step). Record exact vs not; do not claim validation.
        if (epicOnly === step) {
          tallies.midStarExactVsPriorFull += 1;
          if (samples.midStar.length < 8) {
            samples.midStar.push({
              car_id: car.car_id, star, step, epic_only_contribution: epicOnly, unlocked, note: 'exact_epic_only_step',
            });
          }
        } else {
          tallies.midStarMismatchVsPriorFull += 1;
        }
      }
    }
  }

  for (const car of detailsCars) {
    const pid = String(car.provider_car_id ?? car.raw_provider?.id ?? '');
    if (pid && !rankMap[pid]) tallies.detailsWithoutRank += 1;
  }

  const report = {
    audited_at: new Date().toISOString(),
    sources: {
      rank: rankPath,
      rank_version: rankDoc.v ?? null,
      details: detailsPath,
      asec: fs.existsSync(asecPath) ? asecPath : null,
    },
    encoding_notes: {
      pr: '4 attributes × [common, rare, epic] integer rank contributions; attribute order top_speed, acceleration, handling, nitro',
      rk: 'Variable-length stage rows × 4 attribute integers; treated as regular-stage rank reference rows, not production-validated',
      reconciliation: 'source epic_rank_per_eip[attr] * gold_max_epic_slots[attr] summed across attrs compared to (gold_rank - no_eip_rank)',
      validation: 'Exact package sum match does NOT set rank_validated; production gates unchanged',
      permissions: 'Report contains counts and derived summaries only; raw api_rank.json is not copied into the repo',
    },
    tallies,
    coverage: {
      identity_mapping_rate: tallies.rankEntries ? tallies.mappedIdentity / tallies.rankEntries : null,
      gold_max_reconcile_exact_rate: (tallies.reconcileExact + tallies.reconcileMismatch)
        ? tallies.reconcileExact / (tallies.reconcileExact + tallies.reconcileMismatch)
        : null,
    },
    unmapped_rank_provider_ids_sample: unmapped,
    mismatches_sample: mismatches,
    samples,
  };

  fs.mkdirSync(path.dirname(outPath), {recursive: true});
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({out: outPath, tallies, coverage: report.coverage}, null, 2));
}

main();
