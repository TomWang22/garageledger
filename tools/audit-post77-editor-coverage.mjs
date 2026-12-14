#!/usr/bin/env node
/**
 * Read-only post-#77 cross-garage audit (tw5126 workspace export).
 * Never writes personal/catalog state.
 *
 * Usage:
 *   node tools/audit-post77-editor-coverage.mjs /tmp/gl-audit-pr78/tw5126-workspace.json
 * Optional: VITE_GL_API_URL / GL_API_URL for live EVO index probes (default http://127.0.0.1:8791)
 */
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import {A9_ONLY_ELIGIBILITY_GATES} from '../src/evo-reference.js';
import {
  calculateReferenceRank,
  installedFromParts,
  noEipBaselineRank,
  rankTablesFromReference,
} from '../src/reference-rank.js';
import {resolveOwnedStarSlotLimits} from '../src/owned-star-slot-limits.js';

const path = process.argv[2];
if (!path) {
  console.error('Usage: node tools/audit-post77-editor-coverage.mjs <workspace.json>');
  process.exit(2);
}

const api = process.env.VITE_GL_API_URL || process.env.GL_API_URL || 'http://127.0.0.1:8791';
const state = JSON.parse(readFileSync(path, 'utf8'));
const catalog = state.catalog || {};
const cars = (state.cars || []).filter((c) => c?.raw?.carId);
const unlocked = cars.filter((c) => c.raw?.locked !== true);

const gatedIds = new Set(A9_ONLY_ELIGIBILITY_GATES.map((g) => g.car_id));

function cohortEvo(ref) {
  const v = ref?.evo_supported ?? ref?.raw?.evo_supported;
  if (v === true) return true;
  if (v === false) return false;
  return null;
}

function maxStarsOf(car, ref) {
  if (Number.isInteger(car?.maxStars)) return car.maxStars;
  const m = ref?.max_stars ?? ref?.raw?.max_stars;
  return Number.isInteger(m) ? m : null;
}

function ownedStars(car) {
  return Number.isInteger(car?.raw?.star) ? car.raw.star : null;
}

function hasRk(ref) {
  return !!rankTablesFromReference(ref).rk;
}

function hasPr(ref) {
  return !!rankTablesFromReference(ref).pr;
}

function profileStats(ref, star) {
  const map = ref?.raw?.star_profiles || ref?.star_profiles || {};
  return map[star] || map[String(star)] || null;
}

function finite(n) {
  return typeof n === 'number' && Number.isFinite(n);
}

/** Current incorrect UI behavior: ActiveConfiguration shown when product gate on (always). */
function incorrectlyExposesEvoControls(car, ref) {
  const cohort = cohortEvo(ref);
  const historical = car.raw?.evo === true;
  const saved = !!car.evo_configuration;
  // Confirmed non-EVO: cohort false, no historical, no saved config
  if (cohort === false && !historical && !saved) return true;
  return false;
}

function needsHistoricalReconciliation(car, ref) {
  return car.raw?.evo === true && cohortEvo(ref) !== true && !car.evo_configuration;
}

const rows = unlocked.map((car) => {
  const id = car.raw.carId;
  const ref = catalog[id] || null;
  const cohort = cohortEvo(ref);
  const max = maxStarsOf(car, ref);
  const owned = ownedStars(car);
  const belowMax = Number.isInteger(owned) && Number.isInteger(max) && owned < max;
  const atMax = Number.isInteger(owned) && Number.isInteger(max) && owned === max;
  const tables = rankTablesFromReference(ref);
  const caps = Number.isInteger(owned) ? resolveOwnedStarSlotLimits(ref, owned) : null;
  const profile = Number.isInteger(owned) ? profileStats(ref, owned) : null;
  const sameStarNoEip = !!(profile?.no_eip_stats && finite(profile.no_eip_stats.rank));
  const sameStarFull = !!(profile?.stats && Number.isInteger(profile.stats.rank));
  const maxNoEip = noEipBaselineRank(ref, max); // only non-null when owned==max; probe separately
  const maxNoEipRank = ref?.no_eip_stats?.rank ?? ref?.raw?.no_eip_stats?.rank ?? null;
  const goldRank = ref?.max_stats?.rank ?? ref?.raw?.max_stats?.rank ?? null;
  const topMph = profile?.stats?.top_speed_mph
    ?? ref?.max_stats?.top_speed_mph
    ?? ref?.raw?.max_stats?.top_speed_mph
    ?? null;
  const epicCaps = caps?.limits
    ? ['top_speed', 'acceleration', 'handling', 'nitro'].map((a) => caps.limits[a]?.epic)
    : null;
  const epicPr = tables.pr
    ? ['top_speed', 'acceleration', 'handling', 'nitro'].map((_, i) => tables.pr[i]?.[2])
    : null;
  let relativeRemaining = null;
  if (tables.pr && caps?.limits && car.parts) {
    let sum = 0;
    let ok = true;
    for (let i = 0; i < 4; i += 1) {
      const attr = ['top_speed', 'acceleration', 'handling', 'nitro'][i];
      const cap = caps.limits[attr]?.epic;
      const installed = car.parts?.[attr]?.epic;
      const unit = tables.pr[i]?.[2];
      if (!Number.isInteger(cap) || !Number.isInteger(installed) || !Number.isInteger(unit)) {
        ok = false;
        break;
      }
      sum += Math.max(cap - installed, 0) * unit;
    }
    if (ok) relativeRemaining = sum;
  }

  let absoluteRankStatus = null;
  if (ref && Number.isInteger(owned) && car.parts) {
    try {
      const installed = installedFromParts(car.parts);
      const result = calculateReferenceRank({
        reference: ref,
        ownedStars: owned,
        installed,
        evo: false,
        oc: car.raw?.oc === true,
      });
      absoluteRankStatus = {
        status: result.status,
        reasons: result.reasons || [],
        predicted: result.predicted_rank,
      };
    } catch (error) {
      absoluteRankStatus = {status: 'error', reasons: [String(error.message || error)]};
    }
  }

  return {
    id,
    name: car.raw?.car || id,
    class: car.class || ref?.class || null,
    owned,
    max,
    belowMax,
    atMax,
    cohort_evo: cohort,
    historical_raw_evo: car.raw?.evo === true,
    saved_evo_config: !!car.evo_configuration,
    gated_a9_only: gatedIds.has(id),
    incorrect_evo_ui: incorrectlyExposesEvoControls(car, ref),
    historical_unresolved: needsHistoricalReconciliation(car, ref),
    evo_capable_expected: cohort === true,
    has_rk: !!tables.rk,
    has_pr: !!tables.pr,
    same_star_full_rank: sameStarFull ? profile.stats.rank : null,
    same_star_no_eip_rank: sameStarNoEip ? profile.no_eip_stats.rank : null,
    max_no_eip_rank: Number.isInteger(maxNoEipRank) ? maxNoEipRank : null,
    gold_rank: Number.isInteger(goldRank) ? goldRank : null,
    epic_caps: epicCaps,
    epic_pr_units: epicPr,
    relative_eip_rank_remaining: relativeRemaining,
    absolute_rank: absoluteRankStatus,
    top_speed_mph_at_owned_full: finite(topMph) ? topMph : null,
    ref_present: !!ref,
  };
});

const summary = {
  unlocked: unlocked.length,
  total_cars: cars.length,
  catalog_keys: Object.keys(catalog).length,
  incorrect_evo_ui: rows.filter((r) => r.incorrect_evo_ui).length,
  evo_capable_cohort_true: rows.filter((r) => r.cohort_evo === true).length,
  cohort_false: rows.filter((r) => r.cohort_evo === false).length,
  cohort_unknown: rows.filter((r) => r.cohort_evo == null).length,
  historical_raw_evo: rows.filter((r) => r.historical_raw_evo).length,
  historical_unresolved: rows.filter((r) => r.historical_unresolved).length,
  gated_a9_only: rows.filter((r) => r.gated_a9_only).length,
  below_max: rows.filter((r) => r.belowMax).length,
  below_max_has_pr: rows.filter((r) => r.belowMax && r.has_pr).length,
  below_max_has_rk: rows.filter((r) => r.belowMax && r.has_rk).length,
  below_max_same_star_full: rows.filter((r) => r.belowMax && r.same_star_full_rank != null).length,
  below_max_same_star_no_eip: rows.filter((r) => r.belowMax && r.same_star_no_eip_rank != null).length,
  below_max_relative_computable: rows.filter((r) => r.belowMax && r.relative_eip_rank_remaining != null).length,
  below_max_absolute_calculated: rows.filter((r) => r.belowMax && r.absolute_rank?.status === 'calculated').length,
  below_max_withheld_missing_rk: rows.filter((r) => r.belowMax && (r.absolute_rank?.reasons || []).includes('missing_rk')).length,
  below_max_withheld_baseline: rows.filter((r) => r.belowMax && (r.absolute_rank?.reasons || []).includes('baseline_unavailable')).length,
};

const focusIds = [
  'bentley-continental-gt3',
  'ford-shelby-gt350r',
  'kimera-evo37',
  'devel-sixteen',
  'mclaren-p1',
  'porsche-911-carrera-rs-3-8',
  'mercedes-benz-c11',
];

const focus = Object.fromEntries(
  focusIds.map((id) => [id, rows.find((r) => r.id === id) || {id, missing: true}]),
);

const incorrectList = rows
  .filter((r) => r.incorrect_evo_ui)
  .map((r) => ({
    id: r.id,
    name: r.name,
    class: r.class,
    cohort_evo: r.cohort_evo,
    historical_raw_evo: r.historical_raw_evo,
    root_cause: 'ActiveConfiguration mounted whenever evoEditorEnabled(); no per-car capability gate',
  }));

const belowMaxCohort = rows
  .filter((r) => r.belowMax)
  .map((r) => ({
    id: r.id,
    name: r.name,
    owned: r.owned,
    max: r.max,
    has_rk: r.has_rk,
    has_pr: r.has_pr,
    same_star_full_rank: r.same_star_full_rank,
    same_star_no_eip_rank: r.same_star_no_eip_rank,
    relative_eip_rank_remaining: r.relative_eip_rank_remaining,
    absolute: r.absolute_rank?.status,
    reasons: r.absolute_rank?.reasons || [],
  }));

async function probeEvoIndex(carId) {
  try {
    const res = await fetch(`${api}/catalog/evo-reference/${encodeURIComponent(carId)}`);
    if (!res.ok) return {carId, http: res.status, error: true};
    const body = await res.json();
    const bundles = body?.bundles || body?.vehicle?.bundles || body;
    const asec = bundles?.asec || body?.asec || null;
    const a9 = bundles?.a9garage || body?.a9garage || null;
    const asecParts = asec?.parts || {};
    const a9Parts = a9?.parts || {};
    const countCats = (parts) => Object.fromEntries(
      ['engine', 'drivetrain', 'nitroSys', 'nitroGainSys', 'specialPack'].map((c) => [
        c,
        Array.isArray(parts[c]) ? parts[c].length : 0,
      ]),
    );
    return {
      carId,
      http: res.status,
      has_asec: !!asec,
      has_a9: !!a9,
      asec_cats: countCats(asecParts),
      a9_cats: countCats(a9Parts),
      compatibility: body?.compatibility || null,
    };
  } catch (error) {
    return {carId, error: String(error.message || error)};
  }
}

const evoProbes = [];
for (const id of [
  'ford-shelby-gt350r',
  'bentley-continental-gt3',
  'kimera-evo37',
  'devel-sixteen',
  'mclaren-p1',
  'acura-nsx-gt3-evo',
]) {
  evoProbes.push(await probeEvoIndex(id));
}

// Devel unit check on catalog profile
const develRef = catalog['devel-sixteen'];
const develProfile5 = profileStats(develRef, 5);
const develUnitAudit = develRef ? {
  id: 'devel-sixteen',
  max_stars: develRef.max_stars ?? develRef.raw?.max_stars,
  stock_top_speed_mph: develRef.stock_stats?.top_speed_mph ?? develRef.raw?.stock_stats?.top_speed_mph,
  max_top_speed_mph: develRef.max_stats?.top_speed_mph ?? develRef.raw?.max_stats?.top_speed_mph,
  profile5_top_speed_mph: develProfile5?.stats?.top_speed_mph ?? null,
  profile5_rank: develProfile5?.stats?.rank ?? null,
  profile5_has_no_eip_stats: !!develProfile5?.no_eip_stats,
  no_eip_top_speed_mph: develRef.no_eip_stats?.top_speed_mph ?? develRef.raw?.no_eip_stats?.top_speed_mph ?? null,
  no_eip_rank: develRef.no_eip_stats?.rank ?? develRef.raw?.no_eip_stats?.rank ?? null,
  note: 'Catalog fields are named *_mph; values should already be MPH after provider normalize. Flag if value looks like raw km/h for a hypercar (e.g. ~345 mph ≈ 555 km/h).',
} : {missing: true};

const out = {
  generated_at: new Date().toISOString(),
  workspace_cars: cars.length,
  summary,
  focus,
  devel_unit_audit: develUnitAudit,
  evo_index_probes: evoProbes,
  incorrect_evo_ui_vehicles: incorrectList,
  below_max_star_cohort: belowMaxCohort,
};

mkdirSync('/tmp/gl-audit-pr78', {recursive: true});
writeFileSync('/tmp/gl-audit-pr78/coverage.json', JSON.stringify(out, null, 2));
writeFileSync('/tmp/gl-audit-pr78/incorrect-evo-ui.json', JSON.stringify(incorrectList, null, 2));
console.log(JSON.stringify({summary, focus, devel_unit_audit: develUnitAudit, evo_index_probes: evoProbes}, null, 2));
console.log('Wrote /tmp/gl-audit-pr78/coverage.json');
console.log('incorrect_evo_ui count', incorrectList.length);
