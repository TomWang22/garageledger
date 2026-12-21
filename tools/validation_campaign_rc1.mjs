#!/usr/bin/env node
/**
 * RC1 full-garage real-data validation campaign (offline).
 * Writes gitignored artifacts under private/validation-rc1/.
 * Does not overwrite workspace owner `local`. Does not invent EIP effects.
 *
 *   node --env-file=.env tools/validation_campaign_rc1.mjs
 *   node tools/validation_campaign_rc1.mjs --no-db
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import pg from 'pg';
import {empty, ingest} from '../src/model.js';
import {mergeReferences} from '../src/catalog-merge.js';
import {planBatch} from '../src/batch-config.js';
import {mapGarageIdentities} from '../src/identity-map.js';
import {preview} from '../src/quick-config.js';
import {requireGarageLedgerPort} from './require-db-port.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'private/validation-rc1');
const OWNER = 'validation-rc1-dec8';
const NO_DB = process.argv.includes('--no-db');

const GARAGE = path.join(ROOT, 'private/garage-2026-12-08.json');
const ASEC = path.join(ROOT, 'private/asec-cohort-normalized.json');
const A9_LITE = path.join(ROOT, 'private/a9-lite-normalized.json');
const A9_DETAILS = path.join(ROOT, 'private/a9-details-normalized.json');
const A9_DETAILS_RAW = path.join(ROOT, 'private/api_cars_details.json');
const ASEC_DIR = path.join(ROOT, 'private/asec');

const STAT_KEYS = ['rank', 'top_speed_mph', 'acceleration', 'handling', 'nitro'];
const PERF_KEYS = ['top_speed_mph', 'acceleration', 'handling', 'nitro'];
const REPS = [
  'lotus-e-r9',
  'lamborghini-temerario',
  'mitsubishi-lancer-evolution-x',
  'devel-sixteen',
  'lamborghini-sesto-elemento',
  'acura-nsx-gt3-evo',
  'chevrolet-camaro-lt',
];

function readJson(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

function csvEscape(v) {
  if (v == null) return '';
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function writeCsv(file, headers, rows) {
  const lines = [headers.join(',')];
  for (const row of rows) {
    lines.push(headers.map((h) => csvEscape(row[h])).join(','));
  }
  fs.writeFileSync(file, `${lines.join('\n')}\n`);
}

function indexByCarId(doc) {
  const map = new Map();
  for (const c of doc.cars || []) map.set(c.car_id, c);
  return map;
}

function numClose(a, b, eps = 1e-6) {
  if (a == null && b == null) return 'both_missing';
  if (a == null || b == null) return 'one_missing';
  if (typeof a !== 'number' || typeof b !== 'number') return String(a) === String(b) ? 'agree' : 'disagree';
  if (Number.isInteger(a) && Number.isInteger(b)) return a === b ? 'agree' : 'disagree';
  return Math.abs(a - b) <= Math.max(eps, Math.abs(a) * 1e-6) ? 'agree' : 'disagree';
}

function statsCompare(prefix, a, b, out) {
  for (const k of STAT_KEYS) {
    const av = a?.[k] ?? null;
    const bv = b?.[k] ?? null;
    const status = numClose(av, bv);
    out.push({
      field: `${prefix}.${k}`,
      asec: av,
      a9: bv,
      status: status === 'agree' ? 'agree' : status === 'disagree' ? 'disagree' : status === 'both_missing' ? 'both_missing' : 'missing_one_source',
    });
  }
}

function profilePartCompare(prefix, a, b, out) {
  if (a == null && b == null) {
    out.push({field: prefix, asec: null, a9: null, status: 'both_missing'});
    return;
  }
  if (a == null || b == null) {
    out.push({field: prefix, asec: a == null ? null : JSON.stringify(a), a9: b == null ? null : JSON.stringify(b), status: 'missing_one_source'});
    return;
  }
  if (typeof a === 'number' || typeof b === 'number') {
    out.push({field: prefix, asec: a, a9: b, status: numClose(a, b) === 'agree' ? 'agree' : 'disagree'});
    return;
  }
  if (typeof a === 'object' && typeof b === 'object') {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of keys) {
      out.push({
        field: `${prefix}.${k}`,
        asec: a[k],
        a9: b[k],
        status: numClose(a[k], b[k]) === 'agree' ? 'agree' : (a[k] == null || b[k] == null ? 'missing_one_source' : 'disagree'),
      });
    }
  }
}

function loadProviders() {
  const asec = readJson(ASEC);
  const a9lite = readJson(A9_LITE);
  const a9details = readJson(A9_DETAILS);
  return {
    asec,
    a9lite,
    a9details,
    asecById: indexByCarId(asec),
    a9liteById: indexByCarId(a9lite),
    a9detailsById: indexByCarId(a9details),
  };
}

function buildMergedCatalog(providers) {
  const docs = [providers.asec, providers.a9lite, providers.a9details];
  const rows = docs.flatMap((d) => (d.cars || []).map((c) => ({
    ...c,
    raw: c,
    provider: d.provider,
    version: d.version,
    release_id: `${d.provider}:${d.version}`,
    source_url: d.source_url,
  })));
  // Prefer details over lite for same provider family: mergeReferences forbids duplicate provider.
  // Use asec + a9garage-details only for calculation catalog (lite overlaps details car_ids).
  const calcDocs = [providers.asec, providers.a9details];
  const calcRows = calcDocs.flatMap((d) => (d.cars || []).map((c) => ({
    ...c,
    raw: c,
    provider: d.provider,
    version: d.version,
    release_id: `${d.provider}:${d.version}`,
    source_url: d.source_url,
  })));
  return {
    allRows: rows,
    catalog: Object.fromEntries(mergeReferences(calcRows).map((r) => [r.car_id, r])),
  };
}

function auditProviders(unlocked, providers) {
  const discrepancies = [];
  const coverageRows = [];
  const fieldSupply = {
    asec: {cars_in_release: providers.asec.cars.length, unlocked_covered: 0},
    a9lite: {cars_in_release: providers.a9lite.cars.length, unlocked_covered: 0},
    a9details: {cars_in_release: providers.a9details.cars.length, unlocked_covered: 0},
  };

  for (const car of unlocked) {
    const id = car.raw.carId;
    const asec = providers.asecById.get(id) || null;
    const lite = providers.a9liteById.get(id) || null;
    const details = providers.a9detailsById.get(id) || null;
    if (asec) fieldSupply.asec.unlocked_covered++;
    if (lite) fieldSupply.a9lite.unlocked_covered++;
    if (details) fieldSupply.a9details.unlocked_covered++;

    const pairFields = [];
    // Identity / class / max stars: ASEC vs A9 details (or lite if no details)
    const a9 = details || lite;
    pairFields.push({
      field: 'class',
      asec: asec?.class ?? null,
      a9: a9?.class ?? null,
      status: !asec && !a9 ? 'both_missing' : !asec || !a9 ? 'missing_one_source' : (asec.class === a9.class ? 'agree' : 'disagree'),
    });
    pairFields.push({
      field: 'max_stars',
      asec: asec?.max_stars ?? null,
      a9: a9?.max_stars ?? null,
      status: numClose(asec?.max_stars, a9?.max_stars) === 'agree' ? 'agree'
        : (asec?.max_stars == null || a9?.max_stars == null ? (asec || a9 ? 'missing_one_source' : 'both_missing') : 'disagree'),
    });
    statsCompare('stock_stats', asec?.stock_stats, a9?.stock_stats, pairFields);
    statsCompare('max_stats', asec?.max_stats, a9?.max_stats, pairFields);
    statsCompare('no_eip_stats', asec?.no_eip_stats, a9?.no_eip_stats, pairFields);

    const asecProfiles = asec?.star_profiles || {};
    const a9Profiles = details?.star_profiles || {};
    const starKeys = new Set([...Object.keys(asecProfiles), ...Object.keys(a9Profiles)]);
    for (const s of [...starKeys].sort((a, b) => Number(a) - Number(b))) {
      statsCompare(`star_profiles.${s}.stats`, asecProfiles[s]?.stats, a9Profiles[s]?.stats, pairFields);
      profilePartCompare(`star_profiles.${s}.stage`, asecProfiles[s]?.stage, a9Profiles[s]?.stage, pairFields);
      for (const kind of ['common', 'rare', 'epic']) {
        profilePartCompare(`star_profiles.${s}.${kind}`, asecProfiles[s]?.[kind], a9Profiles[s]?.[kind], pairFields);
      }
    }

    // Costs: presence + completeness flags
    pairFields.push({
      field: 'upgrade_costs_complete',
      asec: asec?.upgrade_costs_complete ?? null,
      a9: details?.upgrade_costs_complete ?? null,
      status: !asec && !details ? 'both_missing'
        : !asec || !details ? 'missing_one_source'
          : (Boolean(asec.upgrade_costs_complete) === Boolean(details.upgrade_costs_complete) ? 'agree' : 'disagree'),
    });

    const agree = pairFields.filter((f) => f.status === 'agree').length;
    const disagree = pairFields.filter((f) => f.status === 'disagree').length;
    const missing = pairFields.filter((f) => f.status === 'missing_one_source' || f.status === 'both_missing').length;

    coverageRows.push({
      car_id: id,
      name: car.raw.car,
      asec_present: !!asec,
      a9_lite_present: !!lite,
      a9_details_present: !!details,
      fields_compared: pairFields.length,
      agree,
      disagree,
      missing_source: missing,
      game_version_compatible_asec: providers.asec.game_version_compatible === true,
      game_version_compatible_a9: providers.a9details.game_version_compatible === true,
    });

    for (const f of pairFields) {
      if (f.status === 'agree') continue;
      discrepancies.push({
        car_id: id,
        name: car.raw.car,
        field: f.field,
        asec_value: f.asec,
        a9_value: f.a9,
        status: f.status,
        asec_in_cohort: !!asec,
        a9_details_present: !!details,
        a9_lite_present: !!lite,
      });
    }
  }

  return {discrepancies, coverageRows, fieldSupply};
}

function reconstruct(unlocked, catalog) {
  const plans = planBatch(unlocked, catalog);
  const byId = new Map(plans.map((p) => [p.id, p]));
  const vehicles = [];
  const blockers = [];
  const trackerVsCalc = [];

  for (const car of unlocked) {
    const id = car.raw.carId;
    const ref = catalog[id] || null;
    const plan = byId.get(id);
    const profile = car.raw.upgStar;
    const selectedProfile = ref?.raw?.star_profiles?.[profile] || ref?.star_profiles?.[profile] || null;
    const result = plan?.result || preview(car, ref, profile, {});
    const calcRank = result?.rankReview?.calculatedRank ?? result?.stats?.rank ?? null;
    const calcPerf = Object.fromEntries(PERF_KEYS.map((k) => [k, result?.stats?.[k] ?? null]));
    const assumptions = [];
    if (car.raw.noEip) assumptions.push('noEip_missing_all_epic_slots');
    if (car.raw.manualRank != null) assumptions.push('manual_rank_preserved_not_overwritten');
    if (profile === 0) assumptions.push('stock_or_zero_upgrade_star_profile');
    if (providersGameVersionUnknown(ref)) assumptions.push('game_version_unknown_not_auto_compatible');
    if (!result?.provenance) assumptions.push('calculation_provenance_from_preview');

    const validationStatus = plan?.reason
      ? 'blocked'
      : plan?.performanceOnly
        ? 'performance_only_candidate'
        : 'complete_rank_and_performance_candidate';

    const row = {
      car_id: id,
      name: car.raw.car,
      locked: !!car.raw.locked,
      owned_stars: car.raw.star,
      upgrade_stars: car.raw.upgStar,
      manual_rank_imported: car.raw.manualRank ?? null,
      no_eip: !!car.raw.noEip,
      evo: !!car.raw.evo,
      oc: !!car.raw.oc,
      reference_identity: ref ? id : null,
      reference_matched: !!ref,
      selected_profile: profile,
      selected_profile_present: !!selectedProfile,
      part_requirements_stage: selectedProfile?.stage ?? null,
      part_requirements_common: selectedProfile?.common ? JSON.stringify(selectedProfile.common) : null,
      part_requirements_rare: selectedProfile?.rare ? JSON.stringify(selectedProfile.rare) : null,
      part_requirements_epic: selectedProfile?.epic ? JSON.stringify(selectedProfile.epic) : null,
      calculated_rank: plan?.performanceOnly ? null : calcRank,
      calculated_rank_reference_only: plan?.performanceOnly ? calcRank : null,
      calculated_top_speed_mph: calcPerf.top_speed_mph,
      calculated_acceleration: calcPerf.acceleration,
      calculated_handling: calcPerf.handling,
      calculated_nitro: calcPerf.nitro,
      performance_only: !!plan?.performanceOnly,
      batch_reason: plan?.reason || '',
      validation_status: validationStatus,
      field_status: result?.fieldStatus ? JSON.stringify(result.fieldStatus) : '',
      provenance: result?.provenance ? JSON.stringify(result.provenance) : '',
      source: result?.source || '',
      assumptions: assumptions.join('|'),
      issues: (result?.issues || []).join('|'),
      eip_effects_validated: false,
    };
    vehicles.push(row);

    if (plan?.reason) {
      blockers.push({
        car_id: id,
        name: car.raw.car,
        blocker: plan.reason,
        evo: !!car.raw.evo,
        oc: !!car.raw.oc,
        manual_rank: car.raw.manualRank ?? null,
        no_eip: !!car.raw.noEip,
        upgrade_stars: car.raw.upgStar,
        owned_stars: car.raw.star,
        reference_matched: !!ref,
      });
    }

    trackerVsCalc.push({
      car_id: id,
      name: car.raw.car,
      tracker_rank: null,
      tracker_top_speed_mph: null,
      tracker_acceleration: null,
      tracker_handling: null,
      tracker_nitro: null,
      tracker_capture_status: 'not_captured',
      calculated_rank: row.calculated_rank,
      calculated_rank_reference_only: row.calculated_rank_reference_only,
      calculated_top_speed_mph: row.calculated_top_speed_mph,
      calculated_acceleration: row.calculated_acceleration,
      calculated_handling: row.calculated_handling,
      calculated_nitro: row.calculated_nitro,
      manual_rank_imported: row.manual_rank_imported,
      performance_only: row.performance_only,
      note: 'Tracker columns require logged-in A9Garage display capture; not filled from public reference or calculated candidates.',
    });
  }

  return {vehicles, blockers, trackerVsCalc, plans};
}

function providersGameVersionUnknown(ref) {
  return true; // envelopes mark unknown; never auto-compatible in this campaign
}

function buildQueue(vehicles, discrepancies, groundTruthById) {
  const disagreeByCar = new Map();
  for (const d of discrepancies) {
    if (d.status !== 'disagree') continue;
    if (!disagreeByCar.has(d.car_id)) disagreeByCar.set(d.car_id, []);
    disagreeByCar.get(d.car_id).push(d.field);
  }
  const priority = (v) => {
    if (!v.reference_matched) return 10;
    if (v.evo || v.oc) return 20;
    if (v.batch_reason === 'Manual rank override') return 30;
    if (v.performance_only) return 40;
    if (v.batch_reason) return 50;
    if (disagreeByCar.has(v.car_id)) return 60;
    if (!groundTruthById.has(v.car_id)) return 70;
    return 100;
  };
  return vehicles
    .map((v) => {
      const fieldsNeeded = [];
      if (!v.reference_matched) fieldsNeeded.push('canonical_identity');
      if (v.evo) fieldsNeeded.push('evo_configuration');
      if (v.oc) fieldsNeeded.push('overclock_configuration');
      if (v.manual_rank_imported != null) fieldsNeeded.push('manual_rank_review');
      if (v.batch_reason) fieldsNeeded.push(`blocker:${v.batch_reason}`);
      if (disagreeByCar.has(v.car_id)) fieldsNeeded.push(`provider_disagree:${disagreeByCar.get(v.car_id).slice(0, 5).join(';')}`);
      if (!groundTruthById.has(v.car_id)) {
        fieldsNeeded.push('independent_in_game_observation');
      }
      fieldsNeeded.push('eip_effects_unvalidated');
      return {
        car_id: v.car_id,
        name: v.name,
        priority: priority(v),
        representative: REPS.includes(v.car_id) ? 'yes' : 'no',
        owned_stars: v.owned_stars,
        upgrade_stars: v.upgrade_stars,
        validation_status: v.validation_status,
        fields_requiring_operator: fieldsNeeded.join('|'),
        ground_truth_status: groundTruthById.has(v.car_id) ? 'present' : 'missing',
      };
    })
    .sort((a, b) => a.priority - b.priority || a.car_id.localeCompare(b.car_id));
}

function loadGroundTruthIndex() {
  const dir = path.join(OUT, 'ground-truth');
  const map = new Map();
  if (!fs.existsSync(dir)) return map;
  for (const name of fs.readdirSync(dir)) {
    if (name.startsWith('.')) continue;
    const full = path.join(dir, name);
    if (name.endsWith('.json')) {
      try {
        const doc = readJson(full);
        const id = doc.car_id || doc.carId;
        if (id) map.set(id, {path: full, kind: 'json', doc});
      } catch {
        /* skip invalid */
      }
    } else if (/\.(png|jpg|jpeg|webp)$/i.test(name)) {
      const id = name.replace(/\.(png|jpg|jpeg|webp)$/i, '').replace(/__.*$/, '');
      if (!map.has(id)) map.set(id, {path: full, kind: 'image_only'});
    }
  }
  return map;
}

function acquisitionManifest(providers, rawDetailsMeta) {
  const asecFiles = fs.existsSync(ASEC_DIR)
    ? fs.readdirSync(ASEC_DIR).filter((f) => f.endsWith('.json'))
    : [];
  return {
    campaign: 'validation-rc1',
    generated_at: new Date().toISOString(),
    rc1_tag: 'v1.0.0-rc.1',
    rc1_commit: '32db638ba62ee01877bf7ddf2d647fee306bb566',
    garage: {
      path: 'private/garage-2026-12-08.json',
      records: 300,
      unlocked: 276,
      note: 'Private ownership export; not committed',
    },
    providers: [
      {
        id: 'asec-carSingle-cohort',
        normalized: 'private/asec-cohort-normalized.json',
        raw_dir: 'private/asec/',
        raw_files: asecFiles,
        cars_normalized: providers.asec.cars.length,
        unlocked_covered: providers.asec.cars.length,
        fields_supplied: [
          'class', 'max_stars', 'stock_stats', 'max_stats', 'no_eip_stats',
          'star_profiles(stats,stage,common,rare,epic)', 'upgrade_costs', 'evo_supported',
        ],
        game_version_compatible: providers.asec.game_version_compatible === true,
        reuse_authorized: providers.asec.reuse_authorized === true,
        redistribution_authorized: false,
        limitation: 'Only 9 carSingle captures present locally — not a full ASEC catalog. Broader acquisition requires additional authorized captures.',
      },
      {
        id: 'a9garage-lite',
        normalized: 'private/a9-lite-normalized.json',
        raw: 'private/api_cars_lite.json',
        cars_normalized: providers.a9lite.cars.length,
        fields_supplied: [
          'class', 'max_stars', 'stock_stats', 'max_stats', 'no_eip_stats', 'evo_supported',
        ],
        fields_not_in_lite: ['star_profiles', 'upgrade_costs', 'stage/common/rare/epic patterns'],
        game_version_compatible: false,
        redistribution_authorized: false,
      },
      {
        id: 'a9garage-details',
        normalized: 'private/a9-details-normalized.json',
        raw: 'private/api_cars_details.json',
        cars_normalized: providers.a9details.cars.length,
        fields_supplied: [
          'class', 'max_stars', 'stock_stats', 'max_stats', 'no_eip_stats',
          'star_profiles(stats,stage,common,rare,epic)', 'upgrade_costs',
        ],
        raw_fields_present_but_not_fully_exposed_in_catalog_calculation: [
          'bp_patterns (blueprint unlock counts / exp)',
          'upgrades_summary (aggregate unc/rare/epic totals)',
          'xp_summary / exp_details / unlock_exp',
          'garage_level',
          'cost_details (parallel cost tables)',
        ],
        adapter_note: 'src/a9-details.js already decodes upg_patterns into stage/common/rare/epic and upgrade_costs. Blueprint and XP tables are not used by planBatch/preview.',
        game_version_compatible: false,
        redistribution_authorized: false,
        raw_meta: rawDetailsMeta,
      },
    ],
    semantics: {
      public_reference: 'ASEC / A9Garage catalog endpoints and pages',
      tracker_displayed: 'Values shown on logged-in A9Garage garage cards (extension capture)',
      independent_in_game: 'Operator screenshots or manual observations from the live game client',
      calculated_candidate: 'GarageLedger preview/planBatch output — not verified performance',
    },
  };
}

function writeReport(summary) {
  const md = [];
  md.push('# GarageLedger RC1 — Full-Garage Validation Report');
  md.push('');
  md.push(`Generated: ${summary.generated_at}`);
  md.push(`RC1 commit: \`${summary.rc1_commit}\` (immutable)`);
  md.push('');
  md.push('## Denominators (separate — do not collapse into a single accuracy %)');
  md.push('');
  for (const [k, v] of Object.entries(summary.denominators)) {
    md.push(`- **${k}:** ${v}`);
  }
  md.push('');
  md.push('## Key measured results');
  md.push('');
  md.push(`- Batch-eligible candidates: **${summary.denominators.batch_eligible_candidates} / ${summary.denominators.owned_unlocked_vehicles}**`);
  md.push(`- Performance-only (manual rank preserved): **${summary.counts.performance_only}**`);
  md.push(`- Independently verified current performance: **${summary.denominators.independently_observed_in_game_vehicles}**`);
  md.push(`- Exact field matches vs ground truth: **${summary.denominators.exact_field_matches}** (compared fields: ${summary.denominators.compared_numeric_fields})`);
  md.push(`- Fully matching vehicles (ground truth): **${summary.denominators.fully_matching_vehicles}**`);
  md.push('');
  md.push('## Provider acquisition');
  md.push('');
  md.push(`- ASEC normalized cars: ${summary.provider.asec_cars} (unlocked covered: ${summary.provider.asec_unlocked_covered})`);
  md.push(`- A9 lite cars: ${summary.provider.a9lite_cars} (unlocked covered: ${summary.provider.a9lite_unlocked_covered})`);
  md.push(`- A9 details cars: ${summary.provider.a9details_cars} (unlocked covered: ${summary.provider.a9details_unlocked_covered})`);
  md.push(`- Provider field disagreements (non-agree rows): ${summary.counts.provider_discrepancy_rows}`);
  md.push('');
  md.push('## Important');
  md.push('');
  md.push('- Do **not** treat 259/276 batch eligibility as statistical accuracy.');
  md.push('- Provider agreement is **not** independent in-game validation.');
  md.push('- Live Supabase auth, validated EIP effects, general OCR reliability, and public hosting remain out of scope.');
  md.push('- Tracker captures and in-game screenshots are stored separately under `tracker-captures/` and `in-game-screenshots/` / `ground-truth/`.');
  md.push('');
  md.push('## Operator-gated next steps');
  md.push('');
  md.push('1. Follow `docs/VALIDATION-CAPTURE-INSTRUCTIONS.md` for logged-in A9Garage subset → expand capture.');
  md.push('2. Add independent observations to `private/validation-rc1/ground-truth/` using `ground-truth-template.csv`.');
  md.push('3. Re-run `node tools/validation_ground_truth_score.mjs` without redoing acquisition.');
  fs.writeFileSync(path.join(OUT, 'validation-report.md'), `${md.join('\n')}\n`);
}

async function persistWorkspace(state) {
  if (NO_DB || !process.env.GL_DB_PASSWORD) {
    return {persisted: false, reason: NO_DB ? '--no-db' : 'GL_DB_PASSWORD missing'};
  }
  const pool = new pg.Pool({
    host: '127.0.0.1',
    port: requireGarageLedgerPort(),
    database: 'garageledger',
    user: 'garageledger',
    password: process.env.GL_DB_PASSWORD,
  });
  const client = await pool.connect();
  try {
    const localBefore = await client.query(`SELECT id, revision FROM workspaces WHERE id='local'`);
    await client.query('BEGIN');
    await client.query(`DELETE FROM workspaces WHERE id=$1`, [OWNER]);
    await client.query(
      `INSERT INTO workspaces(id, revision, state) VALUES ($1, 1, $2::jsonb)`,
      [OWNER, JSON.stringify(state)],
    );
    await client.query('COMMIT');
    const localAfter = await client.query(`SELECT id, revision FROM workspaces WHERE id='local'`);
    const owners = await client.query(`SELECT id, revision FROM workspaces WHERE id=ANY($1::text[]) ORDER BY 1`, [[OWNER, 'local']]);
    return {
      persisted: true,
      owner: OWNER,
      local_revision_before: localBefore.rows[0]?.revision ?? null,
      local_revision_after: localAfter.rows[0]?.revision ?? null,
      workspaces: owners.rows,
    };
  } finally {
    client.release();
    await pool.end();
  }
}

async function main() {
  fs.mkdirSync(OUT, {recursive: true});
  fs.mkdirSync(path.join(OUT, 'ground-truth'), {recursive: true});
  fs.mkdirSync(path.join(OUT, 'tracker-captures'), {recursive: true});
  fs.mkdirSync(path.join(OUT, 'in-game-screenshots'), {recursive: true});

  const garage = readJson(GARAGE);
  const state = ingest(empty(), garage);
  const unlocked = state.cars.filter((c) => c.active);
  const locked = state.cars.filter((c) => !c.active);
  const identities = mapGarageIdentities(garage.cars || []);

  const inventory = {
    total_records: garage.cars.length,
    unlocked: unlocked.length,
    locked: locked.length,
    with_car_id: garage.cars.filter((c) => !!c.carId).length,
    owned_stars_null: unlocked.filter((c) => c.raw.star == null).length,
    upgrade_stars_null: unlocked.filter((c) => c.raw.upgStar == null).length,
    manual_rank_present: unlocked.filter((c) => c.raw.manualRank != null).length,
    no_eip: unlocked.filter((c) => c.raw.noEip).length,
    evo: unlocked.filter((c) => c.raw.evo).length,
    oc: unlocked.filter((c) => c.raw.oc).length,
    locked_flag_true: locked.length,
    identity_unresolved_unlocked: identities.filter((r) => !r.resolved && !r.locked).length,
  };

  const providers = loadProviders();
  const {catalog} = buildMergedCatalog(providers);
  const providerAudit = auditProviders(unlocked, providers);
  const {vehicles, blockers, trackerVsCalc, plans} = reconstruct(unlocked, catalog);

  const groundTruth = loadGroundTruthIndex();
  const queue = buildQueue(vehicles, providerAudit.discrepancies, groundTruth);

  const rawDetails = fs.existsSync(A9_DETAILS_RAW) ? readJson(A9_DETAILS_RAW) : [];
  const rawDetailsMeta = {
    records: Array.isArray(rawDetails) ? rawDetails.length : 0,
    sample_unused_keys: ['bp_patterns', 'upgrades_summary', 'xp_summary', 'exp_details', 'unlock_exp', 'garage_level', 'cost_details'],
  };

  const perfOnly = plans.filter((p) => p.performanceOnly).length;
  const eligible = plans.filter((p) => !p.reason).length;
  const catalogMatched = unlocked.filter((c) => !!catalog[c.raw.carId]).length;

  const denominators = {
    imported_records: inventory.total_records,
    owned_unlocked_vehicles: inventory.unlocked,
    canonical_identity_matches: catalogMatched,
    available_reference_profiles: unlocked.filter((c) => {
      const r = catalog[c.raw.carId];
      const p = c.raw.upgStar;
      return !!(r?.raw?.star_profiles?.[p] || r?.star_profiles?.[p] || (p === 0 && (r?.stock_stats || r?.raw?.stock_stats)));
    }).length,
    batch_eligible_candidates: eligible,
    tracker_displayed_values_captured: 0,
    independently_observed_in_game_vehicles: groundTruth.size,
    compared_numeric_fields: 0,
    exact_field_matches: 0,
    fully_matching_vehicles: 0,
    unsupported_configurations: blockers.length,
  };

  const db = await persistWorkspace({...state, catalog});

  const summary = {
    generated_at: new Date().toISOString(),
    rc1_commit: '32db638ba62ee01877bf7ddf2d647fee306bb566',
    rc1_tag: 'v1.0.0-rc.1',
    workspace: db,
    inventory,
    denominators,
    counts: {
      performance_only: perfOnly,
      batch_blocked: plans.filter((p) => p.reason).length,
      provider_discrepancy_rows: providerAudit.discrepancies.length,
      queue_items: queue.length,
      ground_truth_files: groundTruth.size,
    },
    provider: {
      asec_cars: providers.asec.cars.length,
      asec_unlocked_covered: providerAudit.fieldSupply.asec.unlocked_covered,
      a9lite_cars: providers.a9lite.cars.length,
      a9lite_unlocked_covered: providerAudit.fieldSupply.a9lite.unlocked_covered,
      a9details_cars: providers.a9details.cars.length,
      a9details_unlocked_covered: providerAudit.fieldSupply.a9details.unlocked_covered,
    },
    claims_forbidden: [
      'Do not claim batch eligibility as statistical accuracy',
      'Do not treat provider agreement as in-game validation',
      'Independent in-game verified current performance starts at ground-truth corpus size',
    ],
  };

  fs.writeFileSync(path.join(OUT, 'garage-validation-summary.json'), JSON.stringify(summary, null, 2));
  fs.writeFileSync(
    path.join(OUT, 'provider-acquisition-manifest.json'),
    JSON.stringify(acquisitionManifest(providers, rawDetailsMeta), null, 2),
  );
  fs.writeFileSync(path.join(OUT, 'garage-validation-vehicles.json'), JSON.stringify(vehicles, null, 2));

  writeCsv(path.join(OUT, 'garage-validation-vehicles.csv'), Object.keys(vehicles[0] || {car_id: ''}), vehicles);
  writeCsv(path.join(OUT, 'provider-discrepancies.csv'), [
    'car_id', 'name', 'field', 'asec_value', 'a9_value', 'status', 'asec_in_cohort', 'a9_details_present', 'a9_lite_present',
  ], providerAudit.discrepancies);
  writeCsv(path.join(OUT, 'reference-field-coverage.csv'), Object.keys(providerAudit.coverageRows[0] || {car_id: ''}), providerAudit.coverageRows);
  writeCsv(path.join(OUT, 'configuration-blockers.csv'), Object.keys(blockers[0] || {car_id: '', blocker: ''}), blockers.length ? blockers : []);
  writeCsv(path.join(OUT, 'tracker-vs-calculated.csv'), Object.keys(trackerVsCalc[0] || {car_id: ''}), trackerVsCalc);
  writeCsv(path.join(OUT, 'vehicle-validation-queue.csv'), Object.keys(queue[0] || {car_id: ''}), queue);

  const gtTemplate = REPS.map((id) => {
    const v = vehicles.find((x) => x.car_id === id) || {};
    return {
      car_id: id,
      name: v.name || id,
      observation_date: '',
      game_version: '',
      source_type: 'in_game_screenshot_or_manual', // not tracker
      owned_stars: '',
      installed_upgrade_stars: '',
      current_rank: '',
      top_speed_mph: '',
      acceleration: '',
      handling: '',
      nitro: '',
      installed_eips: '',
      missing_eips: '',
      evo: '',
      overclock: '',
      speed_unit_displayed: 'mph_or_kmh',
      notes: '',
      evidence_filename: '',
    };
  });
  // Also include a no-EIP catalog-confirmed vehicle if present
  const noEipSample = vehicles.find((v) => v.no_eip && v.reference_matched && !REPS.includes(v.car_id));
  if (noEipSample) {
    gtTemplate.push({
      car_id: noEipSample.car_id,
      name: noEipSample.name,
      observation_date: '',
      game_version: '',
      source_type: 'in_game_screenshot_or_manual',
      owned_stars: '',
      installed_upgrade_stars: '',
      current_rank: '',
      top_speed_mph: '',
      acceleration: '',
      handling: '',
      nitro: '',
      installed_eips: '',
      missing_eips: '',
      evo: '',
      overclock: '',
      speed_unit_displayed: 'mph_or_kmh',
      notes: 'catalog-confirmed noEip candidate',
      evidence_filename: '',
    });
  }
  writeCsv(path.join(OUT, 'ground-truth-template.csv'), Object.keys(gtTemplate[0]), gtTemplate);
  writeCsv(path.join(OUT, 'ground-truth-validation.csv'), [
    'car_id', 'status', 'compared_fields', 'exact_matches', 'abs_errors', 'notes',
  ], [{
    car_id: '',
    status: 'empty_corpus',
    compared_fields: 0,
    exact_matches: 0,
    abs_errors: '',
    notes: 'No independent in-game observations yet. Place files in ground-truth/ and run validation_ground_truth_score.mjs',
  }]);

  writeReport(summary);

  console.log(JSON.stringify({
    ok: true,
    out: OUT,
    denominators,
    inventory,
    performance_only: perfOnly,
    batch_eligible: eligible,
    provider_discrepancies: providerAudit.discrepancies.length,
    workspace: db,
  }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
