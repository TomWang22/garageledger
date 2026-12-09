#!/usr/bin/env node
/**
 * Manual-rank configuration research using ASEC/A9 star profiles.
 * Does not invent EIP effects or pick a unique config from rank alone.
 *
 *   node tools/manual_rank_config_research.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {empty, ingest} from '../src/model.js';
import {mergeReferences} from '../src/catalog-merge.js';
import {planBatch} from '../src/batch-config.js';
import {preview} from '../src/quick-config.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'private/validation-rc1/manual-rank-config-research.json');

function loadCatalog(docs) {
  const rows = docs.flatMap((d) => (d.cars || []).map((c) => ({
    ...c,
    raw: c,
    provider: d.provider,
    version: d.version,
    release_id: `${d.provider}:${d.version}`,
    source_url: d.source_url,
  })));
  return Object.fromEntries(mergeReferences(rows).map((r) => [r.car_id, r]));
}

function profileParts(ref, star) {
  const p = ref?.raw?.star_profiles?.[star] || ref?.star_profiles?.[star];
  if (!p) return null;
  return {
    stage: p.stage,
    common: p.common,
    rare: p.rare,
    epic: p.epic,
    rank: p.stats?.rank ?? null,
  };
}

const garage = JSON.parse(fs.readFileSync(path.join(ROOT, 'private/garage-2026-12-08.json'), 'utf8'));
const asecDoc = JSON.parse(fs.readFileSync(path.join(ROOT, 'private/asec-cohort-normalized.json'), 'utf8'));
const a9Doc = JSON.parse(fs.readFileSync(path.join(ROOT, 'private/a9-details-normalized.json'), 'utf8'));
const state = ingest(empty(), garage);
// Prefer ASEC-only endpoints for part/rank residual research so merge nulls do not hide acquired detail.
const catalog = loadCatalog([asecDoc]);
const merged = loadCatalog([asecDoc, a9Doc]);
const unlocked = state.cars.filter((c) => c.active);
const plans = planBatch(unlocked, catalog);
const byPlan = new Map(plans.map((p) => [p.id, p]));

const rows = [];
for (const car of unlocked) {
  if (car.raw.manualRank == null) continue;
  const id = car.raw.carId;
  const ref = catalog[id];
  const mergedRef = merged[id];
  const plan = byPlan.get(id);
  const owned = car.raw.star;
  const upg = car.raw.upgStar;
  const manual = car.raw.manualRank;
  const selected = profileParts(ref, upg);
  const stock = profileParts(ref, 0) || {rank: ref?.stock_stats?.rank ?? ref?.raw?.stock_stats?.rank};
  const atOwned = profileParts(ref, owned);
  const previewResult = plan?.result || preview(car, ref, upg, {});
  const refRank = previewResult?.rankReview?.calculatedRank ?? previewResult?.stats?.rank ?? selected?.rank ?? null;
  const abs = refRank != null ? Math.abs(manual - refRank) : null;

  const starRanks = {};
  if (ref?.raw?.star_profiles || ref?.star_profiles) {
    const profiles = ref.raw?.star_profiles || ref.star_profiles;
    for (const [s, p] of Object.entries(profiles)) {
      starRanks[s] = p?.stats?.rank ?? null;
    }
  }
  const matchingStarProfiles = Object.entries(starRanks)
    .filter(([, r]) => r != null && Math.round(r) === Math.round(manual))
    .map(([s]) => Number(s));

  const epicTotal = selected?.epic
    ? Object.values(selected.epic).reduce((a, n) => a + (Number.isInteger(n) ? n : 0), 0)
    : null;

  const semantics = {
    star: 'owned stars (garage card) — independent of upgrade profile',
    upgStar: 'imported upgrade / configuration star hint used as Quick Config profile',
    manualRank: 'imported observed/override rank — never overwritten by calculation',
    noEip: 'when true with upgStar>0, batch treats all epic slots as missing',
  };

  const standardProfileSufficient = abs === 0
    && matchingStarProfiles.includes(upg)
    && !car.raw.evo
    && !car.raw.oc;

  const uncertainties = [];
  if (abs != null && abs > 0) uncertainties.push(`rank_residual_abs=${abs}`);
  if (matchingStarProfiles.length === 0) uncertainties.push('manual_rank_matches_no_standard_star_endpoint');
  if (matchingStarProfiles.length > 1) uncertainties.push(`manual_rank_matches_multiple_star_endpoints:${matchingStarProfiles.join(',')}`);
  if (epicTotal > 0) uncertainties.push('eip_slots_required_at_profile_but_effects_unvalidated');
  if (car.raw.evo || car.raw.oc) uncertainties.push('modifier_configuration');
  if (upg !== owned) uncertainties.push('owned_stars_differ_from_upgrade_profile');
  uncertainties.push('do_not_infer_installed_parts_from_rank_alone');

  const leastEffortInputs = [];
  leastEffortInputs.push('confirm_current_rank_in_game');
  leastEffortInputs.push('confirm_owned_stars_and_upgrade_stage');
  if (epicTotal > 0) leastEffortInputs.push('record_installed_eip_slots_per_attribute');
  if (abs != null && abs > 0) leastEffortInputs.push('confirm_whether_manualRank_is_current_or_stale');
  if (car.raw.evo || car.raw.oc) leastEffortInputs.push('document_modifier_parts');

  rows.push({
    car_id: id,
    name: car.raw.car,
    imported: {
      star: owned,
      upgStar: upg,
      manualRank: manual,
      noEip: !!car.raw.noEip,
      evo: !!car.raw.evo,
      oc: !!car.raw.oc,
    },
    field_semantics: semantics,
    catalog_basis: 'asec_only_for_parts_and_residuals',
    merged_calculation_blocked: !!mergedRef?.raw?.calculation_blocked,
    merged_conflict_paths: (mergedRef?.raw?.conflicts || []).map((c) => c.path),
    selected_profile_parts: selected,
    stock_rank: stock?.rank ?? null,
    owned_star_endpoint_rank: atOwned?.rank ?? null,
    reference_rank_at_upgStar: refRank,
    absolute_rank_residual: abs,
    relative_rank_residual: refRank ? abs / Math.abs(refRank) : null,
    matching_standard_star_profiles_for_manual_rank: matchingStarProfiles,
    standard_star_profile_sufficient: !!standardProfileSufficient,
    performance_only_candidate: !!plan?.performanceOnly,
    batch_reason: plan?.reason || '',
    eip_effects_validated: false,
    configuration_uncertainties: uncertainties,
    least_effort_player_inputs: leastEffortInputs,
    solver_note: 'Without validated per-slot stage/part/EIP rank contributions, a constrained solver cannot uniquely recover installed parts from manualRank. Retain residuals as uncertainty; if multiple star endpoints match rank, keep alternatives.',
  });
}

rows.sort((a, b) => (b.absolute_rank_residual ?? -1) - (a.absolute_rank_residual ?? -1));

const summary = {
  generated_at: new Date().toISOString(),
  count: rows.length,
  performance_only: rows.filter((r) => r.performance_only_candidate).length,
  standard_profile_sufficient: rows.filter((r) => r.standard_star_profile_sufficient).length,
  manual_rank_matches_some_star_endpoint: rows.filter((r) => r.matching_standard_star_profiles_for_manual_rank.length > 0).length,
  manual_rank_matches_multiple_star_endpoints: rows.filter((r) => r.matching_standard_star_profiles_for_manual_rank.length > 1).length,
  with_eip_slots_at_profile: rows.filter((r) => {
    const e = r.selected_profile_parts?.epic;
    return e && Object.values(e).some((n) => n > 0);
  }).length,
  rows,
};

fs.writeFileSync(OUT, JSON.stringify(summary, null, 2));
console.log(JSON.stringify({
  count: summary.count,
  performance_only: summary.performance_only,
  standard_profile_sufficient: summary.standard_profile_sufficient,
  matches_some_star_endpoint: summary.manual_rank_matches_some_star_endpoint,
  matches_multiple: summary.manual_rank_matches_multiple_star_endpoints,
  with_eip_slots_at_profile: summary.with_eip_slots_at_profile,
  top3: rows.slice(0, 3).map((r) => ({
    id: r.car_id,
    manual: r.imported.manualRank,
    ref: r.reference_rank_at_upgStar,
    abs: r.absolute_rank_residual,
    matchStars: r.matching_standard_star_profiles_for_manual_rank,
    epic: r.selected_profile_parts?.epic,
  })),
}, null, 2));
