/**
 * READ-ONLY. Proposes a representative independent rank-validation cohort from
 * the private garage car-id export, A9 details, and the A9 rank table.
 *
 * It writes only the proposal (private/rank-validation/cohort.json). It never
 * touches a workspace, catalog, or production flag, never sets rank_validated,
 * and never copies rk/pr rows into its output.
 *
 * The cohort is a collection plan, not evidence. Owned stars come from the
 * garage `star` field. `upgStar` is an imported profile hint only; installed
 * counts must be read in game, never inferred from the rank being validated.
 *
 * Usage:
 *   node tools/rank_validation_cohort.mjs \
 *     [--private-dir=private] \
 *     [--rank=/tmp/a9-rank-backup.json] \
 *     [--garage=<private-dir>/a9-full-rank-garage-carids.json] \
 *     [--details=<private-dir>/a9-details-normalized.json] \
 *     [--config-summary=<private-dir>/a9-rank-config-kind-summary.json] \
 *     [--out=<private-dir>/rank-validation/cohort.json] [--per-category=4]
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {
  ENDPOINT_STATUS,
  RESEARCH_ATTRIBUTES,
  SOURCE_CONFLICT_CAR_IDS,
  reconcileEndpoints,
  validPr,
  validRk,
} from '../src/rank-additive-research.js';
import {knownEpicCaps, resolveOwnedStarSlotLimits} from '../src/owned-star-slot-limits.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ATTRS = RESEARCH_ATTRIBUTES;

export const COHORT_CATEGORIES = Object.freeze([
  'kimera_evo37',
  'eip_rank_differs_by_attribute',
  'asymmetric_mid_star_eip',
  'eip_below_max_stars',
  'regular_stage_partial',
  'common_rare_contributions',
  'zero_eip',
]);

function arg(name, fallback) {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const distinct = (values) => new Set(values).size;

function categoryDescription(category) {
  switch (category) {
    case 'kimera_evo37': return 'Priority reference car (Kimera EVO37)';
    case 'eip_rank_differs_by_attribute': return 'EIP rank per part differs by attribute, with EIP slots at the owned star';
    case 'asymmetric_mid_star_eip': return 'Owned star below max with EIP caps that differ by attribute';
    case 'eip_below_max_stars': return 'EIP slots available below max stars';
    case 'regular_stage_partial': return 'Imported profile below owned stars, so regular stages are likely partial';
    case 'common_rare_contributions': return 'Common and rare slots at the owned star with rank that differs by attribute';
    case 'zero_eip': return 'No EIP slots at max stars (epic rank must stay N/A)';
    default: {
      const unreachable = /** @type {never} */ (category);
      throw new Error(`Unhandled cohort category: ${unreachable}`);
    }
  }
}

/** Features of one eligible garage car. Raw rk/pr never leave this function. */
function features(g, car, rec) {
  const owned = g.star;
  const ownedCaps = knownEpicCaps(resolveOwnedStarSlotLimits(car, owned));
  const maxCaps = knownEpicCaps(resolveOwnedStarSlotLimits(car, car.max_stars));
  const regular = resolveOwnedStarSlotLimits(car, owned).limits;
  const epicPr = rec.pr.map((row) => row[2]);
  const withSlots = ATTRS.map((attr, i) => (ownedCaps && ownedCaps[attr] > 0 ? epicPr[i] : null)).filter((n) => n != null);
  const commonRareAttrs = ATTRS.filter((attr) => regular[attr].common > 0 && regular[attr].rare > 0);
  const commonRarePr = ATTRS.map((attr, i) => (commonRareAttrs.includes(attr) ? `${rec.pr[i][0]}/${rec.pr[i][1]}` : null)).filter(Boolean);
  const upg = Number.isInteger(g.upgStar) ? g.upgStar : null;
  return {
    ownedCaps,
    maxCaps,
    regular,
    eipPrDistinctWithSlots: withSlots.length >= 2 ? distinct(withSlots) : 0,
    eipPrSpreadRank: withSlots.length >= 2 ? Math.max(...withSlots) - Math.min(...withSlots) : 0,
    ownedEpicAsymmetric: !!ownedCaps && distinct(ATTRS.map((a) => ownedCaps[a])) > 1,
    ownedEpicAny: !!ownedCaps && ATTRS.some((a) => ownedCaps[a] > 0),
    maxEpicZero: !!maxCaps && ATTRS.every((a) => maxCaps[a] === 0),
    commonRareDistinct: commonRareAttrs.length === ATTRS.length ? distinct(commonRarePr) : 0,
    upgBelowOwned: upg != null && upg < owned,
    upgStar: upg,
  };
}

function categoriesFor(g, car, f) {
  const out = [];
  if (g.carId === 'kimera-evo37') out.push('kimera_evo37');
  if (f.eipPrDistinctWithSlots >= 2) out.push('eip_rank_differs_by_attribute');
  if (g.star < car.max_stars && f.ownedEpicAsymmetric) out.push('asymmetric_mid_star_eip');
  if (g.star < car.max_stars && f.ownedEpicAny) out.push('eip_below_max_stars');
  if (f.upgBelowOwned) out.push('regular_stage_partial');
  if (f.commonRareDistinct >= 2) out.push('common_rare_contributions');
  if (f.maxEpicZero) out.push('zero_eip');
  return out;
}

/** Existing in-game upgrades first (upgStar >= 1), then cars the operator already reads rank for. */
function priority(g, f, category) {
  let score = 0;
  if (Number.isInteger(g.upgStar) && g.upgStar >= 1) score += 100;
  if (Number.isInteger(g.manualRank)) score += 20;
  switch (category) {
    case 'kimera_evo37': return score + 1000;
    case 'eip_rank_differs_by_attribute': return score + Math.min(50, f.eipPrSpreadRank);
    case 'asymmetric_mid_star_eip':
    case 'eip_below_max_stars':
    case 'zero_eip':
      return score;
    case 'regular_stage_partial': return score + (g.star - (f.upgStar ?? 0)) * 5;
    case 'common_rare_contributions': return score + f.commonRareDistinct * 5;
    default: {
      const unreachable = /** @type {never} */ (category);
      throw new Error(`Unhandled cohort category: ${unreachable}`);
    }
  }
}

function main() {
  const privateDir = path.resolve(arg('private-dir', path.join(root, 'private')));
  const rankPath = path.resolve(arg('rank', '/tmp/a9-rank-backup.json'));
  const garagePath = path.resolve(arg('garage', path.join(privateDir, 'a9-full-rank-garage-carids.json')));
  const detailsPath = path.resolve(arg('details', path.join(privateDir, 'a9-details-normalized.json')));
  const summaryPath = path.resolve(arg('config-summary', path.join(privateDir, 'a9-rank-config-kind-summary.json')));
  const outPath = path.resolve(arg('out', path.join(privateDir, 'rank-validation/cohort.json')));
  const perCategory = Number(arg('per-category', '4'));

  const missing = [rankPath, garagePath, detailsPath].filter((p) => !fs.existsSync(p));
  if (missing.length) {
    console.log(JSON.stringify({wrote: null, reason: 'private_inputs_missing', missing}, null, 2));
    return;
  }

  const rankMap = readJson(rankPath)?.d ?? {};
  const details = readJson(detailsPath);
  const garage = readJson(garagePath);
  const summary = fs.existsSync(summaryPath) ? readJson(summaryPath) : null;
  const summaryById = new Map((summary?.cars ?? []).map((c) => [c.carId, c]));
  const detailsById = new Map((details.cars ?? []).map((c) => [c.car_id, c]));

  const excluded = {
    source_conflict_endpoint_research: [],
    evo_or_oc: [],
    owned_stars_zero_or_unknown: [],
    not_in_a9_details: [],
    no_rank_reference: [],
    endpoint_not_reconciled: [],
    owned_star_caps_unknown_or_conflict: [],
  };
  const eligible = [];
  const unlocked = (garage.cars ?? []).filter((c) => c.locked === false);

  for (const g of unlocked) {
    const car = detailsById.get(g.carId);
    if (SOURCE_CONFLICT_CAR_IDS.includes(g.carId)) {
      excluded.source_conflict_endpoint_research.push({car_id: g.carId, name: car?.name ?? null, owned_stars: g.star, evo: g.evo, oc: g.oc});
      continue;
    }
    if (g.evo || g.oc) { excluded.evo_or_oc.push(g.carId); continue; }
    if (!Number.isInteger(g.star) || g.star < 1) { excluded.owned_stars_zero_or_unknown.push(g.carId); continue; }
    if (!car) { excluded.not_in_a9_details.push(g.carId); continue; }
    const rec = rankMap[String(car.provider_car_id)];
    if (!rec || !validRk(rec.rk) || !validPr(rec.pr)) { excluded.no_rank_reference.push(g.carId); continue; }
    const endpoint = reconcileEndpoints(car, rec);
    if (endpoint.status !== ENDPOINT_STATUS.RECONCILED) { excluded.endpoint_not_reconciled.push(g.carId); continue; }
    const f = features(g, car, rec);
    if (!f.ownedCaps || !ATTRS.every((a) => Number.isInteger(f.regular[a].stage))) {
      excluded.owned_star_caps_unknown_or_conflict.push(g.carId);
      continue;
    }
    eligible.push({g, car, f, endpoint, categories: categoriesFor(g, car, f)});
  }

  const selected = new Map();
  const byCategory = {};
  for (const category of COHORT_CATEGORIES) {
    const pool = eligible
      .filter((e) => e.categories.includes(category))
      .sort((a, b) => priority(b.g, b.f, category) - priority(a.g, a.f, category) || a.g.carId.localeCompare(b.g.carId));
    const picks = pool.slice(0, perCategory);
    byCategory[category] = {
      description: categoryDescription(category),
      eligible_in_garage: pool.length,
      proposed: picks.map((e) => e.g.carId),
    };
    for (const e of picks) selected.set(e.g.carId, e);
  }

  const cohort = [...selected.values()].map(({g, car, f, endpoint, categories}) => {
    const cfg = summaryById.get(g.carId);
    return {
      car_id: g.carId,
      name: car.name,
      class: car.class ?? g.class ?? null,
      owned_stars: g.star,
      max_stars: car.max_stars,
      imported_profile_hint_upgStar: f.upgStar,
      categories: categories.filter((c) => byCategory[c].proposed.includes(g.carId)),
      also_matches: categories.filter((c) => !byCategory[c].proposed.includes(g.carId)),
      owned_star_caps: Object.fromEntries(ATTRS.map((a) => [a, {...f.regular[a], epic: f.ownedCaps[a]}])),
      endpoint_reconciliation: endpoint.status,
      existing_app_configuration: cfg ? {confirmation_kind: cfg.confirmation_kind, parts_nonempty: cfg.parts_nonempty, independent_observation: cfg.independent_observation === true} : null,
      has_imported_manual_rank: Number.isInteger(g.manualRank),
      observation_plan: {
        required: 'Open the car in game and record current installed stage/common/rare/epic per attribute plus the displayed rank. No spend.',
        optional_single_component_step: 'Only if already planned: buy exactly one upgrade, record rank before and after.',
        counts_source: 'in_game_upgrade_screen',
      },
    };
  });

  const coverage = {by_owned_star: {}, by_component_available: {stage: 0, common: 0, rare: 0, epic: 0}};
  for (const c of cohort) {
    coverage.by_owned_star[c.owned_stars] = (coverage.by_owned_star[c.owned_stars] || 0) + 1;
    for (const kind of Object.keys(coverage.by_component_available)) {
      if (ATTRS.some((a) => c.owned_star_caps[a][kind] > 0)) coverage.by_component_available[kind] += 1;
    }
  }

  const report = {
    generated_at: new Date().toISOString(),
    mode: 'read_only_cohort_proposal',
    is_evidence: false,
    validation: {status: 'unset', rank_validated: false},
    workspace: {revision: garage.revision ?? null, fingerprint_md5: garage.fingerprint ?? null},
    sources: {rank_table_present: true, details_version: details.version ?? null, config_summary_present: !!summary},
    garage_counts: {records: (garage.cars ?? []).length, unlocked: unlocked.length, eligible: eligible.length},
    excluded_counts: Object.fromEntries(Object.entries(excluded).map(([k, v]) => [k, v.length])),
    excluded,
    categories: byCategory,
    cohort_size: cohort.length,
    coverage,
    cohort,
    policy: [
      'Cohort membership is a plan, not evidence.',
      'Installed counts come from the in-game upgrade screen, never from the rank being tested or from catalog packages.',
      'Source-conflict cars are listed for endpoint-disagreement research only.',
      'EVO/OC cars are outside the rank reference.',
    ],
  };
  fs.mkdirSync(path.dirname(outPath), {recursive: true});
  fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({
    wrote: outPath,
    garage_counts: report.garage_counts,
    excluded_counts: report.excluded_counts,
    categories: Object.fromEntries(Object.entries(byCategory).map(([k, v]) => [k, {eligible: v.eligible_in_garage, proposed: v.proposed.length}])),
    cohort_size: cohort.length,
    coverage,
  }, null, 2));
}

main();
