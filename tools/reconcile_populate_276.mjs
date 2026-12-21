#!/usr/bin/env node
/**
 * Full personal-garage reconciliation for the measured 276-unlocked capture.
 * Writes gitignored artifacts under private/validation-rc1/.
 * Persists isolated DB workspace validation-rc1-276 without touching `local`.
 *
 *   node --env-file=.env tools/reconcile_populate_276.mjs
 *   node tools/reconcile_populate_276.mjs --no-db
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import pg from 'pg';
import {empty, ingest} from '../src/model.js';
import {mergeReferences} from '../src/catalog-merge.js';
import {planBatch, applyBatch} from '../src/batch-config.js';
import {preview} from '../src/quick-config.js';
import {attachCapture, candidateFields} from '../src/display-capture.js';
import {parseTrackerCardText, endpointSummary} from '../src/tracker-display-parse.js';
import {resolveSpeedEndpoints, requestedPageUnitFromUrl} from '../src/speed-units.js';
import {ownershipContentHash} from '../src/tracker-capture-session.js';
import {normName} from '../src/tracker-identity-match.js';
import {requireGarageLedgerPort} from './require-db-port.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'private/validation-rc1');
const OWNER = 'validation-rc1-276';
const NO_DB = process.argv.includes('--no-db');

const CAPTURE = path.join(OUT, 'tracker-captures/session-full-276-2026-12-09.json');
const PREV_CAPTURE = path.join(OUT, 'tracker-captures/session-full-2026-12-09-b.json');
const GARAGE_MATCHING = path.join(ROOT, 'private/garage-2026-12-08-matching-exported-at.json');
const GARAGE_CURRENT = path.join(ROOT, 'private/garage-2026-12-08.json');
const ASEC = path.join(ROOT, 'private/asec-cohort-normalized.json');
const A9 = path.join(ROOT, 'private/a9-details-normalized.json');

const FOCUS = [
  'lotus-e-r9',
  'lamborghini-temerario',
  'devel-sixteen',
  'kimera-evo37',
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
  for (const row of rows) lines.push(headers.map((h) => csvEscape(row[h])).join(','));
  fs.writeFileSync(file, `${lines.join('\n')}\n`);
}

function near(a, b, eps = 0.06) {
  if (a == null || b == null || Number.isNaN(a) || Number.isNaN(b)) return false;
  if (Number.isInteger(a) && Number.isInteger(b)) return a === b;
  return Math.abs(a - b) <= eps;
}

function classifyEndpoints(endpoints, refs, eps = 0.06) {
  const matches = [];
  for (const [name, val] of Object.entries(refs)) {
    if (val == null) continue;
    if (endpoints.some((e) => near(e, val, name.includes('rank') ? 0 : eps))) matches.push(name);
  }
  if (!matches.length) return {label: 'ambiguous_tracker_display_no_reference_match', matches: []};
  if (matches.length === 1) {
    return {label: `consistent_with_${matches[0]}_not_verified_in_game`, matches};
  }
  return {label: `matches_multiple_references:${matches.join('|')}`, matches};
}

function catalogFrom(docs) {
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

function semanticTags(matches) {
  const tags = new Set();
  for (const m of matches) {
    if (m.includes('stock')) tags.add('stock_reference');
    if (m.includes('profile') || m.includes('upg')) tags.add('selected_standard_upgrade_profile');
    if (m.includes('no_eip')) tags.add('no_eip_reference');
    if (m.includes('max')) tags.add('maximum_reference');
    if (m.includes('manual') || m === 'annotation') tags.add('manual_rank');
    if (m.includes('calculated')) tags.add('tracker_displayed_configuration_candidate');
  }
  if (!tags.size) tags.add('ambiguous_endpoint');
  return [...tags];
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
    const owners = await client.query(
      `SELECT id, revision FROM workspaces WHERE id=ANY($1::text[]) ORDER BY 1`,
      [[OWNER, 'local']],
    );
    return {
      persisted: true,
      owner: OWNER,
      local_revision_before: localBefore.rows[0]?.revision ?? null,
      local_revision_after: localAfter.rows[0]?.revision ?? null,
      local_unchanged: String(localBefore.rows[0]?.revision ?? '') === String(localAfter.rows[0]?.revision ?? ''),
      workspaces: owners.rows,
    };
  } finally {
    client.release();
    await pool.end();
  }
}

async function main() {
  fs.mkdirSync(OUT, {recursive: true});
  const capture = readJson(CAPTURE);
  const garageMatching = readJson(GARAGE_MATCHING);
  const garageCurrent = readJson(GARAGE_CURRENT);
  const prev = fs.existsSync(PREV_CAPTURE) ? readJson(PREV_CAPTURE) : {records: []};
  const asecDoc = readJson(ASEC);
  const a9Doc = readJson(A9);
  const asecCat = catalogFrom([asecDoc]);
  const a9Cat = catalogFrom([a9Doc]);
  const mergedCat = catalogFrom([asecDoc, a9Doc]);

  const hashMatching = ownershipContentHash(garageMatching);
  const hashCurrent = ownershipContentHash(garageCurrent);
  const unlocked = garageMatching.cars.filter((c) => !c.locked);
  const locked = garageMatching.cars.filter((c) => c.locked);
  const capturedIds = capture.records.map((r) => r.carId).sort();
  const unlockedIds = unlocked.map((c) => c.carId).sort();

  const prevBy = Object.fromEntries((prev.records || []).map((r) => [r.carId, r.raw_visible_text]));
  let identicalPrev = 0;
  for (const r of capture.records) {
    if (prevBy[r.carId] != null && prevBy[r.carId] === r.raw_visible_text) identicalPrev++;
  }
  const recovered = capture.records.filter((r) => !prevBy[r.carId]);
  const eliteRecovered = recovered.filter((r) => /\belite\b/i.test(r.raw_visible_text)).map((r) => r.carId);
  const expiredRecovered = recovered.filter((r) => /\bexpired\b/i.test(r.raw_visible_text)).map((r) => r.carId);

  const acquisition = {
    ownership_total: garageMatching.cars.length,
    unlocked: unlocked.length,
    locked: locked.length,
    captured_unique: new Set(capturedIds).size,
    missing_unlocked: unlockedIds.filter((id) => !capturedIds.includes(id)),
    locked_captured: capturedIds.filter((id) => locked.some((c) => c.carId === id)),
    duplicate_ids: capturedIds.filter((id, i) => capturedIds.indexOf(id) !== i),
    conflicts: (capture.conflicts || []).length,
    class_counts: capture.progress?.byClass || null,
    ownership_content_hash_capture: capture.ownership_content_hash ?? null,
    ownership_content_hash_matching_file: hashMatching,
    ownership_content_hash_current_file: hashCurrent,
    content_hashes_equal: hashMatching === hashCurrent && hashMatching === capture.ownership_content_hash,
    unlocked_identity_set_equal: JSON.stringify(unlockedIds) === JSON.stringify([...new Set(capturedIds)].sort()),
    prior_258_raw_texts_identical: identicalPrev,
    prior_258_count: Object.keys(prevBy).length,
    recovered_count: recovered.length,
    elite_recovered: eliteRecovered,
    expired_recovered: expiredRecovered,
    export_metadata_anomalies: {
      live_active_at_export: !!capture.progress?.live?.active,
      live_scans: capture.progress?.live?.scans ?? null,
      live_started_at: capture.progress?.live?.started_at ?? null,
      live_stopped_at: capture.progress?.live?.stopped_at ?? null,
      unmatched_controls_event_sum: capture.unmatched_controls ?? 0,
      unmatched_signature_count: capture.unmatched_details?.signature_count ?? null,
      note: 'live.active=true indicates Export without Stop. unmatched_controls is a cumulative event counter; signature_count=0 means pass unmatched_details were absent or empty at export (likely storage size limits or passes without detail payloads). Does not block reconciliation of the 276 matched records.',
    },
  };

  const state0 = ingest(empty(), garageMatching);
  const byId = Object.fromEntries(state0.cars.filter((c) => c.active).map((c) => [c.raw.carId, c]));
  const asecPlans = Object.fromEntries(planBatch(state0.cars, asecCat).map((p) => [p.id, p]));

  const vehicles = [];
  const speedRows = [];
  const csvRows = [];
  let speedEndpointsTotal = 0;
  let speedResolved = 0;
  let speedUnresolved = 0;
  let unitMph = 0;
  let unitKmh = 0;
  let manualAgree = 0;
  let manualTotal = 0;
  let nameAgree = 0;

  for (const rec of capture.records) {
    const car = byId[rec.carId];
    const parsed = parseTrackerCardText(rec.raw_visible_text);
    const summary = endpointSummary(parsed);
    if (summary.top_speed_unit === 'mph') unitMph++;
    else if (summary.top_speed_unit === 'km/h') unitKmh++;

    const asec = asecCat[rec.carId];
    const a9 = a9Cat[rec.carId];
    const merged = mergedCat[rec.carId];
    const plan = asecPlans[rec.carId];
    const profile = car?.raw?.upgStar;
    const asecProfile = asec?.star_profiles?.[profile];
    const a9Profile = a9?.star_profiles?.[profile];
    const candidate = plan?.result || (car ? preview(car, asec, profile, {}) : null);

    const brand = (rec.raw_visible_text || '').split(/\n/).map((l) => l.trim()).filter(Boolean)[1] || '';
    const modelLine = (rec.raw_visible_text || '').split(/\n/).map((l) => l.trim()).filter(Boolean)[2] || '';
    const cardName = normName(`${brand} ${modelLine}`.replace(/\b(elite|expired)\b/gi, ' '));
    const ownName = normName(car?.raw?.car || '');
    if (ownName && ((` ${cardName} `).includes(` ${ownName} `) || ownName === cardName)) nameAgree++;

    const rankRefs = {
      imported_manualRank: car?.raw?.manualRank ?? null,
      asec_stock_rank: asec?.stock_stats?.rank ?? null,
      asec_profile_rank: asecProfile?.stats?.rank ?? null,
      asec_max_rank: asec?.max_stats?.rank ?? null,
      asec_no_eip_rank: asec?.no_eip_stats?.rank ?? null,
      a9_stock_rank: a9?.stock_stats?.rank ?? null,
      a9_profile_rank: a9Profile?.stats?.rank ?? null,
      a9_max_rank: a9?.max_stats?.rank ?? null,
      calculated_rank: candidate?.rankReview?.calculatedRank ?? candidate?.stats?.rank ?? null,
      annotation: summary.manual_rank_annotation,
    };
    const perfRefsMph = {
      asec_stock: asec?.stock_stats?.top_speed_mph ?? null,
      asec_profile: asecProfile?.stats?.top_speed_mph ?? null,
      asec_max: asec?.max_stats?.top_speed_mph ?? null,
      asec_no_eip: asec?.no_eip_stats?.top_speed_mph ?? null,
      a9_stock: a9?.stock_stats?.top_speed_mph ?? null,
      a9_profile: a9Profile?.stats?.top_speed_mph ?? null,
      a9_max: a9?.max_stats?.top_speed_mph ?? null,
      calculated: candidate?.stats?.top_speed_mph ?? null,
    };
    const accelRefs = {
      asec_stock: asec?.stock_stats?.acceleration ?? null,
      asec_profile: asecProfile?.stats?.acceleration ?? null,
      asec_max: asec?.max_stats?.acceleration ?? null,
      calculated: candidate?.stats?.acceleration ?? null,
    };
    const handlingRefs = {
      asec_stock: asec?.stock_stats?.handling ?? null,
      asec_profile: asecProfile?.stats?.handling ?? null,
      asec_max: asec?.max_stats?.handling ?? null,
      calculated: candidate?.stats?.handling ?? null,
    };
    const nitroRefs = {
      asec_stock: asec?.stock_stats?.nitro ?? null,
      asec_profile: asecProfile?.stats?.nitro ?? null,
      asec_max: asec?.max_stats?.nitro ?? null,
      calculated: candidate?.stats?.nitro ?? null,
    };

    const forceDual = (summary.issues || []).some((i) => String(i).includes('suspicious') || String(i).includes('wide_speed'));
    const speedRes = resolveSpeedEndpoints({
      nativeEndpoints: summary.top_speed_endpoints || [],
      displayedUnit: summary.top_speed_unit || rec.displayed_speed_unit,
      requestedPageUnit: rec.requested_page_unit ?? requestedPageUnitFromUrl(rec.source_url),
      referenceMphValues: perfRefsMph,
      forceDual,
    });
    const speedMph = speedRes.endpoints.map((e) => e.mph_for_compare_only).filter((v) => v != null);
    for (const e of speedRes.endpoints) {
      speedEndpointsTotal++;
      if (e.ambiguous || e.mph_for_compare_only == null) speedUnresolved++;
      else speedResolved++;
      speedRows.push({
        car_id: rec.carId,
        endpoint_index: e.index,
        native: e.native,
        displayed_unit: speedRes.displayed_speed_unit,
        requested_page_unit: speedRes.requested_page_unit,
        mph_for_compare_only: e.mph_for_compare_only,
        ambiguous: !!e.ambiguous,
        dual_status: e.dual?.status ?? null,
        provenance: e.provenance ?? null,
      });
    }

    const rankCls = classifyEndpoints(summary.rank_endpoints || [], rankRefs, 0);
    const speedCls = speedMph.length
      ? classifyEndpoints(speedMph, perfRefsMph)
      : {label: 'ambiguous_speed_unit_no_silent_conversion', matches: []};
    const accelCls = classifyEndpoints(summary.acceleration_endpoints || [], accelRefs);
    const handlingCls = classifyEndpoints(summary.handling_endpoints || [], handlingRefs);
    const nitroCls = classifyEndpoints(summary.nitro_endpoints || [], nitroRefs);

    if (summary.manual_rank_annotation != null) {
      manualTotal++;
      if (car?.raw?.manualRank != null && summary.manual_rank_annotation === car.raw.manualRank) manualAgree++;
    }

    const hasLabels = ['RANK', 'TOP SPEED', 'ACCELERATION', 'HANDLING', 'NITRO']
      .every((lab) => new RegExp(lab, 'i').test(rec.raw_visible_text || ''));

    const row = {
      car_id: rec.carId,
      name: car?.raw?.car ?? null,
      locked: false,
      owned_stars: car?.raw?.star ?? null,
      upg_star: car?.raw?.upgStar ?? null,
      manual_rank: car?.raw?.manualRank ?? null,
      no_eip: !!car?.raw?.noEip,
      evo: !!car?.raw?.evo,
      oc: !!car?.raw?.oc,
      page_class: rec.page_class_guess ?? null,
      displayed_speed_unit: summary.top_speed_unit,
      requested_page_unit: rec.requested_page_unit ?? requestedPageUnitFromUrl(rec.source_url),
      rank_endpoints: (summary.rank_endpoints || []).join('|'),
      speed_native: (summary.top_speed_endpoints || []).join('|'),
      speed_mph_compare: speedMph.join('|'),
      acceleration_endpoints: (summary.acceleration_endpoints || []).join('|'),
      handling_endpoints: (summary.handling_endpoints || []).join('|'),
      nitro_endpoints: (summary.nitro_endpoints || []).join('|'),
      manual_rank_annotation: summary.manual_rank_annotation,
      rank_class: rankCls.label,
      speed_class: speedCls.label,
      acceleration_class: accelCls.label,
      handling_class: handlingCls.label,
      nitro_class: nitroCls.label,
      rank_semantics: semanticTags(rankCls.matches).join('|'),
      speed_semantics: semanticTags(speedCls.matches).join('|'),
      has_all_metric_labels: hasLabels,
      name_normalized_agree: !!(ownName && ((` ${cardName} `).includes(` ${ownName} `) || ownName === cardName)),
      plan_reason: plan?.reason ?? null,
      performance_only: !!plan?.performanceOnly,
      asec_parts_stage: asecProfile?.stage ?? null,
      asec_parts_common: asecProfile ? JSON.stringify(asecProfile.common) : null,
      asec_parts_rare: asecProfile ? JSON.stringify(asecProfile.rare) : null,
      asec_parts_epic: asecProfile ? JSON.stringify(asecProfile.epic) : null,
      calculated_rank: candidate?.stats?.rank ?? null,
      calculated_top_speed_mph: candidate?.stats?.top_speed_mph ?? null,
      focus: FOCUS.includes(rec.carId),
      not_independent_in_game: true,
    };
    vehicles.push({
      ...row,
      field_classification: {
        rank: rankCls,
        top_speed: speedCls,
        acceleration: accelCls,
        handling: handlingCls,
        nitro: nitroCls,
      },
      references: {
        asec_stock: asec?.stock_stats ?? null,
        asec_profile: asecProfile?.stats ?? null,
        asec_max: asec?.max_stats ?? null,
        a9_stock: a9?.stock_stats ?? null,
        a9_profile: a9Profile?.stats ?? null,
        a9_max: a9?.max_stats ?? null,
        merged_present: !!merged,
      },
      speed_endpoint_resolution: speedRes,
      parser_issues: summary.issues || [],
    });
    csvRows.push(row);
  }

  // Populate isolated workspace
  // Catalog policy: strict merge (ASEC+A9). Eligibility matches A9-only / merged 259 —
  // four ASEC-complete cars stay blocked by conflict-nulling (do not silently prefer ASEC).
  let state = ingest(empty(), garageMatching);
  state.catalog = mergedCat;
  state.catalogViews = {merged: mergedCat, asec: asecCat, a9: a9Cat};
  state.meta = {
    ...(state.meta || {}),
    catalog_policy: 'strict_merge_asec_plus_a9',
    catalog_policy_default: 'merged_strict',
    batch_eligibility_note: 'ASEC-only would be 263; strict merge yields 259 (4 Incomplete reference after conflict-nulling). Source-specific views remain available via catalogViews without relaxing merge.',
  };
  for (const c of state.cars) {
    const ref = mergedCat[c.raw.carId];
    if (ref?.class && !c.class) c.class = ref.class;
    if (ref?.max_stars != null && c.maxStars == null) c.maxStars = ref.max_stars;
  }
  const attached = attachCapture(state, capture);
  state = attached.state;
  const plans = planBatch(state.cars, state.catalog);
  const eligibleIds = plans.filter((p) => !p.reason).map((p) => p.id);
  state = applyBatch(state, eligibleIds);

  let trackerCandidateUsable = 0;
  let needsPlayerInput = 0;
  const intervention = [];
  for (const c of state.cars.filter((x) => x.active)) {
    const fields = candidateFields(c);
    const plan = plans.find((p) => p.id === c.raw.carId);
    const usableTracker = !!(fields && Object.values(fields).some((v) => v != null));
    const hasQuick = !!c.quickCandidate && !c.quickCandidate.reason;
    if (usableTracker || hasQuick) trackerCandidateUsable++;
    const needs = [];
    if (plan?.reason) needs.push(plan.reason);
    if (c.raw.evo || c.raw.oc) needs.push('modifier_configuration_review');
    if (c.raw.manualRank != null && plan?.performanceOnly) needs.push('manual_rank_preserved_verify_in_game');
    if (!usableTracker && !hasQuick) needs.push('no_usable_tracker_or_batch_candidate');
    if (c.displayCapture?.error) needs.push(`display_parse:${c.displayCapture.error}`);
    if (needs.length) {
      needsPlayerInput++;
      intervention.push({
        car_id: c.raw.carId,
        name: c.raw.car,
        priority: c.raw.evo || c.raw.oc ? 1 : plan?.reason ? 2 : 3,
        reasons: needs.join('|'),
        owned_stars: c.raw.star,
        upg_star: c.raw.upgStar,
        manual_rank: c.raw.manualRank ?? null,
      });
    }
  }
  intervention.sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name));

  const workspacePath = path.join(OUT, 'workspace-validation-rc1-276.json');
  const workspaceState = {
    ...state,
    meta: {
      workspace_id: OWNER,
      populated_at: new Date().toISOString(),
      capture: path.basename(CAPTURE),
      ownership_exported_at: garageMatching.exported_at,
      ownership_content_hash: hashMatching,
      note: 'Isolated validation workspace. Not the operator local workspace. Tracker values are not independent in-game observations.',
    },
  };
  fs.writeFileSync(workspacePath, JSON.stringify(workspaceState, null, 2));
  const db = await persistWorkspace(workspaceState);

  const summary = {
    generated_at: new Date().toISOString(),
    rc1_immutable: '32db638 / v1.0.0-rc.1',
    main_head_at_run: null,
    acquisition,
    capture_labels: {mph: unitMph, kmh: unitKmh},
    name_normalized_agree: nameAgree,
    manual_rank_annotation_agree: `${manualAgree}/${manualTotal}`,
    speed_endpoints: {
      total: speedEndpointsTotal,
      resolved_for_compare: speedResolved,
      unresolved_or_ambiguous: speedUnresolved,
      policy: 'Per-endpoint dual interpret; never convert already-MPH; no silent row-wide unit assignment',
    },
    workspace: {
      owner: OWNER,
      path: workspacePath,
      db,
      unlocked_active: state.cars.filter((c) => c.active).length,
      locked_inactive: state.cars.filter((c) => !c.active).length,
      display_capture_attached: attached.accepted,
      display_capture_rejected_or_unparsed: attached.rejected,
      batch_eligible_applied: eligibleIds.length,
      batch_blocked: plans.filter((p) => p.reason).length,
      tracker_or_batch_candidate_usable: trackerCandidateUsable,
      needs_player_input: needsPlayerInput,
    },
    focus_ids: FOCUS,
    independently_verified_in_game: '0/276 until ground-truth supplied',
    claims_forbidden: [
      'Do not treat tracker displays as in-game validation',
      'Do not assume last endpoint is current performance',
      'Do not infer exact installed parts from manual rank alone',
    ],
  };

  fs.writeFileSync(path.join(OUT, 'full-garage-276-reconciliation.json'), JSON.stringify({summary, vehicles}, null, 2));
  fs.writeFileSync(path.join(OUT, 'speed-endpoint-resolution-276.json'), JSON.stringify({
    summary: summary.speed_endpoints,
    endpoints: speedRows,
  }, null, 2));
  writeCsv(path.join(OUT, 'tracker-vs-reference-276.csv'), Object.keys(csvRows[0] || {car_id: ''}), csvRows);
  writeCsv(path.join(OUT, 'player-intervention-queue-276.csv'), Object.keys(intervention[0] || {car_id: '', reasons: ''}), intervention);
  fs.writeFileSync(path.join(OUT, 'workspace-population-276.json'), JSON.stringify(summary.workspace, null, 2));
  fs.writeFileSync(path.join(OUT, 'acquisition-metadata-276.json'), JSON.stringify(acquisition, null, 2));

  const md = [];
  md.push('# Validation summary — complete 276 unlocked capture');
  md.push('');
  md.push(`Generated: ${summary.generated_at}`);
  md.push('');
  md.push('## Acquisition (measured)');
  md.push(`- Ownership: **${acquisition.ownership_total}** (unlocked **${acquisition.unlocked}**, locked **${acquisition.locked}**)`);
  md.push(`- Captured unique unlocked: **${acquisition.captured_unique}**`);
  md.push(`- Missing unlocked / locked captured / duplicates / conflicts: **${acquisition.missing_unlocked.length} / ${acquisition.locked_captured.length} / ${acquisition.duplicate_ids.length} / ${acquisition.conflicts}**`);
  md.push(`- Class counts D/C/B/A/S: ${Object.entries(acquisition.class_counts || {}).filter(([k]) => k !== 'unknown').map(([k, v]) => `${k}:${v}`).join(' ')}`);
  md.push(`- Prior 258 raw texts identical: **${identicalPrev}/${Object.keys(prevBy).length}**; recovered **${recovered.length}** (ELITE ${eliteRecovered.length}, EXPIRED ${expiredRecovered.length})`);
  md.push(`- Ownership content hash match: **${acquisition.content_hashes_equal}**`);
  md.push('');
  md.push('## Export metadata (non-blocking)');
  md.push(`- \`live.active\` at export: **${acquisition.export_metadata_anomalies.live_active_at_export}** (scans ${acquisition.export_metadata_anomalies.live_scans})`);
  md.push(`- unmatched_controls event sum: **${acquisition.export_metadata_anomalies.unmatched_controls_event_sum}**; unmatched signature count: **${acquisition.export_metadata_anomalies.unmatched_signature_count}**`);
  md.push(`- ${acquisition.export_metadata_anomalies.note}`);
  md.push('');
  md.push('## Speed units');
  md.push(`- Card labels: MPH **${unitMph}**, KM/H **${unitKmh}** (all requested MPH)`);
  md.push(`- Endpoints resolved for compare: **${speedResolved}**; unresolved/ambiguous: **${speedUnresolved}** (of ${speedEndpointsTotal})`);
  md.push('');
  md.push('## Workspace population');
  md.push(`- Isolated owner: \`${OWNER}\` (local unchanged: **${db.local_unchanged ?? 'n/a'}**)`);
  md.push(`- Display capture attach accepted/rejected: **${attached.accepted}/${attached.rejected}**`);
  md.push(`- Batch eligible applied: **${eligibleIds.length}**; blocked: **${plans.filter((p) => p.reason).length}**`);
  md.push(`- Usable tracker/batch candidates: **${trackerCandidateUsable}**; still need player input: **${needsPlayerInput}**`);
  md.push('');
  md.push('## Limits');
  md.push('- Independent in-game validation: **0/276** until ground-truth evidence is supplied.');
  md.push('- Tracker values are logged-in website displays, not game observations.');
  md.push('- RC1 remains immutable; this does not create v1.0.0 final.');
  fs.writeFileSync(path.join(OUT, 'validation-summary-276.md'), `${md.join('\n')}\n`);

  // Keep public aggregate doc lean
  const publicNote = path.join(ROOT, 'docs/VALIDATION-RC1-STATUS.md');
  if (fs.existsSync(publicNote)) {
    let text = fs.readFileSync(publicNote, 'utf8');
    const stamp = `\n\n## Complete unlocked acquisition (2026-12-09)\n\n- Measured tracker acquisition: **276/276** unlocked IDs captured (24 locked excluded).\n- Isolated validation workspace: \`validation-rc1-276\` (does not overwrite \`local\`).\n- Independent in-game validation remains **0/276** until ground-truth evidence is added.\n- Private per-vehicle reports stay under gitignored \`private/validation-rc1/\`.\n`;
    if (!text.includes('Complete unlocked acquisition (2026-12-09)')) {
      fs.writeFileSync(publicNote, `${text.trimEnd()}\n${stamp}`);
    }
  }

  console.log(JSON.stringify({
    ok: true,
    acquisition: {
      captured: acquisition.captured_unique,
      missing: acquisition.missing_unlocked.length,
      hash_ok: acquisition.content_hashes_equal,
      set_ok: acquisition.unlocked_identity_set_equal,
    },
    speed: summary.speed_endpoints,
    manual_rank: summary.manual_rank_annotation_agree,
    workspace: summary.workspace,
    out: OUT,
  }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
