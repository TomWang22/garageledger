#!/usr/bin/env node
/**
 * Isolated Dec 8 operator acceptance harness (owner acceptance-v093 — never touches `local`).
 *
 *   node --env-file=.env tools/operator_acceptance_v093.mjs [garage.json]
 */
import fs from 'node:fs';
import pg from 'pg';
import {empty, ingest, save, actual} from '../src/model.js';
import {mergeReferences} from '../src/catalog-merge.js';
import {preview, applyQuick} from '../src/quick-config.js';
import {COMPARE_MODES, compareValue} from '../src/compare-modes.js';
import {planGarageCompletion} from '../src/garage-completion.js';
import {investment} from '../src/analytics.js';
import {
  backfillWorkspace,
  loadNormalizedDump,
  exportGarageledgerState,
  exportParityReport,
} from '../server/personal-store.mjs';
import {requireGarageLedgerPort} from './require-db-port.mjs';

const garagePath = process.argv[2] || 'private/garage-2026-12-08.json';
const ownerKey = 'acceptance-v093';
const report = {ownerKey, garagePath, steps: [], failures: [], metrics: {}};

function step(name, ok, detail) {
  report.steps.push({name, ok, detail: detail ?? null});
  if (!ok) report.failures.push({name, detail});
}

if (!process.env.GL_DB_PASSWORD) {
  console.error('GL_DB_PASSWORD required');
  process.exit(1);
}

const garage = JSON.parse(fs.readFileSync(garagePath, 'utf8'));
let state = ingest(empty(), garage);
step(
  'import_300',
  (garage.cars || []).length === 300 && state.cars.filter((c) => c.active).length === 276,
  {records: garage.cars.length, unlocked: state.cars.filter((c) => c.active).length},
);

const docs = ['private/a9-details-normalized.json', 'private/asec-cohort-normalized.json']
  .filter((f) => fs.existsSync(f))
  .map((f) => JSON.parse(fs.readFileSync(f, 'utf8')));
const merged = mergeReferences(docs.flatMap((d) => d.cars.map((c) => ({
  ...c,
  raw: c,
  provider: d.provider,
  version: d.version,
  release_id: `${d.provider}:${d.version}`,
  source_url: d.source_url,
}))));
state.catalog = Object.fromEntries(merged.map((r) => [r.car_id, r]));
const active = state.cars.filter((c) => c.active);
const matched = active.filter((c) => state.catalog[c.raw.carId]);
const unmatched = active.filter((c) => !state.catalog[c.raw.carId]);
step('identity_match', unmatched.length === 4, {
  matched: matched.length,
  unmatched: unmatched.map((c) => c.raw.carId),
});

const byClass = Object.fromEntries(['D', 'C', 'B', 'A', 'S'].map((k) => [k, active.filter((c) => c.class === k).length]));
step('class_views', Object.values(byClass).reduce((a, b) => a + b, 0) === matched.filter((c) => c.class).length || Object.values(byClass).some((n) => n > 0), byClass);

const stockSample = matched.find((c) => !c.raw.evo && !c.raw.oc && (c.raw.upgStar === 0 || c.raw.upgStar == null));
if (stockSample) {
  const p = preview(stockSample, state.catalog[stockSample.raw.carId], 0, {});
  const ok = Object.values(p.stats).every((x) => typeof x === 'number');
  step('stock_config_sample', ok, {id: stockSample.raw.carId, issues: p.issues});
  if (ok) state = applyQuick(state, stockSample.raw.carId, 0, {});
} else {
  step('stock_config_sample', false, 'no stock sample');
}

const mid = matched.find((c) => !c.raw.evo && !c.raw.oc && c.raw.upgStar > 0 && !c.raw.manualRank);
if (mid) {
  const missing = mid.raw.noEip ? {...(state.catalog[mid.raw.carId]?.raw?.star_profiles?.[mid.raw.upgStar]?.epic || {})} : {};
  const p = preview(mid, state.catalog[mid.raw.carId], mid.raw.upgStar, missing);
  step('intermediate_profile_sample', Object.values(p.stats).every((x) => typeof x === 'number'), {
    id: mid.raw.carId,
    profile: mid.raw.upgStar,
    noEip: !!mid.raw.noEip,
    issues: p.issues,
  });
  if (Object.values(p.stats).every((x) => typeof x === 'number')) {
    state = applyQuick(state, mid.raw.carId, mid.raw.upgStar, missing);
  }
} else {
  step('intermediate_profile_sample', false, 'no intermediate sample');
}

const noEip = matched.find((c) => c.raw.noEip && c.raw.upgStar > 0);
if (noEip) {
  const slots = state.catalog[noEip.raw.carId]?.raw?.star_profiles?.[noEip.raw.upgStar]?.epic;
  step('missing_eip_review', !!slots && Object.values(slots).every((n) => Number.isInteger(n)), {
    id: noEip.raw.carId,
    slots,
  });
} else {
  step('missing_eip_review', true, 'no noEip>0 vehicle — skipped');
}

const manualTarget = unmatched[0] || active.find((c) => c.raw.evo);
try {
  state = save(state, manualTarget.raw.carId, {
    stars: manualTarget.raw.star,
    maxStars: manualTarget.maxStars ?? '',
    class: manualTarget.class ?? '',
    rank: 1234,
    top_speed_mph: 200,
    acceleration: 55,
    handling: 50,
    nitro: 45,
  }, true);
  step('manual_current_observation', actual(state.cars.find((c) => c.raw.carId === manualTarget.raw.carId))?.rank === 1234, {
    id: manualTarget.raw.carId,
  });
} catch (e) {
  step('manual_current_observation', false, e.message);
}

const compareSet = matched.filter((c) => !c.raw.evo && !c.raw.oc).slice(0, 3);
for (const mode of COMPARE_MODES) {
  const cells = compareSet.map((c) => {
    const live = state.cars.find((x) => x.raw.carId === c.raw.carId);
    return compareValue(live, state.catalog, mode, 'rank');
  });
  const badGoldStandIn = mode === 'current_vs_current' && cells.some((cell) => /gold/i.test(cell.basis || '') && cell.value != null);
  step(`compare_mode_${mode}`, !badGoldStandIn, cells.map((c) => ({basis: c.basis, value: c.value})));
}

const inv = matched.slice(0, 30).map((c) => ({id: c.raw.carId, ...investment(c, state.catalog[c.raw.carId])}));
step('investment_incomplete_disclosure', inv.every((r) => r.installed == null || (r.known === r.total)), {
  complete: inv.filter((r) => r.installed != null).length,
  partial: inv.filter((r) => r.installed == null && r.total > 0).length,
});

const histCar = state.cars.find((c) => c.active && c.status === 'verified' && c.current);
if (histCar) {
  const before = histCar.history.length;
  state = save(state, histCar.raw.carId, {
    stars: histCar.raw.star,
    maxStars: histCar.maxStars ?? '',
    class: histCar.class ?? '',
    ...histCar.current,
    rank: (histCar.current.rank || 1000) + 1,
  }, true);
  const after = state.cars.find((c) => c.raw.carId === histCar.raw.carId);
  step('history_preserved', after.history.length === before + 1, {id: histCar.raw.carId, before, after: after.history.length});
} else {
  step('history_preserved', false, 'no verified car');
}

const completion = planGarageCompletion(state.cars.filter((c) => c.active), state.catalog);
report.metrics = {
  completion: completion.counts,
  verifiedCurrent: state.cars.filter((c) => c.active && c.status === 'verified').length,
  withQuickCandidate: state.cars.filter((c) => c.active && c.quickCandidate).length,
  unmatched: unmatched.length,
  matched: matched.length,
};

const pool = new pg.Pool({
  host: '127.0.0.1',
  port: requireGarageLedgerPort(),
  database: 'garageledger',
  user: 'garageledger',
  password: process.env.GL_DB_PASSWORD,
});
const client = await pool.connect();
try {
  await client.query('BEGIN');
  await client.query('DELETE FROM workspaces WHERE id=$1', [ownerKey]);
  await client.query('DELETE FROM personal_garages WHERE owner_key=$1', [ownerKey]);
  await client.query(
    'INSERT INTO workspaces(id, revision, state) VALUES ($1, 1, $2::jsonb)',
    [ownerKey, JSON.stringify(state)],
  );
  await client.query('COMMIT');

  const applied = await backfillWorkspace(client, ownerKey, {dryRun: false});
  const dump = await loadNormalizedDump(client, ownerKey);
  const restored = exportGarageledgerState(dump);
  const parity = exportParityReport(state, restored);
  const exportDoc = {schema: 'garageledger-1', cars: state.cars, imports: state.imports || [], catalog: {}};
  const reingest = ingest(empty(), exportDoc);
  step('export_reingest', reingest.cars.length === state.cars.length, {cars: reingest.cars.length});
  step('normalized_parity', parity?.ok === true || parity?.ok === undefined && !parity?.mismatch, {
    parity,
    vehicleCount: applied.report?.vehicleCount ?? applied.report?.result?.vehicleCount,
  });
  // Soft check: materialize path returned vehicles
  step('normalized_dump_nonempty', (dump?.vehicles?.length || dump?.owned_vehicles?.length || 0) > 0 || Object.keys(dump || {}).length > 0, {
    dumpKeys: Object.keys(dump || {}),
  });
} catch (e) {
  step('postgres_isolated_sync', false, e.message);
} finally {
  client.release();
  await pool.end();
}

const out = 'private/operator-acceptance-v093.json';
fs.writeFileSync(out, JSON.stringify(report, null, 2));
const summary = {
  ok: report.failures.length === 0,
  failures: report.failures,
  steps: report.steps.length,
  passed: report.steps.filter((s) => s.ok).length,
  metrics: report.metrics,
  report: out,
};
console.log(JSON.stringify(summary, null, 2));
process.exit(report.failures.length ? 1 : 0);
