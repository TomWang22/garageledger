#!/usr/bin/env node
/**
 * Dry-run selective A9 reference refresh preview.
 * Local files only — no network acquisition, no workspace mutation, no publish.
 *
 * Usage:
 *   node tools/a9-reference-refresh-preview.mjs \
 *     --retained-details=private/api_cars_details.json \
 *     --retained-lite=private/api_cars_lite.json \
 *     --live-details=/tmp/a9-details-live.json \
 *     --live-lite=/tmp/a9-lite-live.json \
 *     [--workspace-json=path] \
 *     [--out=docs/superpowers/evidence/a9-packed-v1-preview/preview.json]
 */
import fs from 'node:fs';
import path from 'node:path';
import {detectA9DetailsFormat, unpackA9Details} from '../src/a9-details.js';
import {
  buildRefreshPreviewDocument,
  previewReferenceMetricChange,
} from '../src/reference-refresh-preview.js';
import {
  evaluateConcurrencyGuards,
  parseWorkspaceRevision,
  parseOpenTabCount,
} from '../src/workspace-concurrency-guards.js';

function arg(name, fallback = null) {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  if (!hit) return fallback;
  const value = hit.slice(prefix.length);
  // Empty `--flag=` must not become Number('') === 0.
  if (value.trim() === '') return null;
  return value;
}

function loadJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function nitroAtStar(car, star) {
  const profile = car?.star_profiles?.[star] ?? car?.star_profiles?.[String(star)];
  const nitro = profile?.stats?.nitro;
  return Number.isFinite(nitro) ? nitro : null;
}

function indexByCarId(cars) {
  const map = new Map();
  for (const car of cars) map.set(car.car_id || car.id, car);
  return map;
}

const retainedDetailsPath = arg('retained-details');
const retainedLitePath = arg('retained-lite');
const liveDetailsPath = arg('live-details');
const liveLitePath = arg('live-lite');
const workspacePath = arg('workspace-json');
const outPath = arg('out', 'tmp/a9-reference-refresh-preview.json');
const expectedRevision = arg('expected-revision');
// Do not default actual=expected — that is a tautology, not an independent read.
const actualRevision = arg('actual-revision');
const openTabCountRaw = arg('open-tab-count');
const expectedFingerprint = arg('expected-fingerprint');
const actualFingerprint = arg('actual-fingerprint');
const cacheBudgetStatus = arg('cache-budget-status');

if (!retainedDetailsPath || !retainedLitePath || !liveDetailsPath || !liveLitePath) {
  console.error(`Usage: node tools/a9-reference-refresh-preview.mjs \\
  --retained-details=... --retained-lite=... --live-details=... --live-lite=... \\
  [--workspace-json=...] [--out=...] \\
  [--expected-revision=N --actual-revision=N] \\
  [--expected-fingerprint=... --actual-fingerprint=...] \\
  [--open-tab-count=N]`);
  process.exit(2);
}

const retainedDetails = loadJson(retainedDetailsPath);
const retainedLite = loadJson(retainedLitePath);
const liveDetails = loadJson(liveDetailsPath);
const liveLite = loadJson(liveLitePath);

const retainedFormat = detectA9DetailsFormat(retainedDetails);
const liveFormat = detectA9DetailsFormat(liveDetails);
const retainedCars = unpackA9Details(retainedDetails, retainedLite);
const liveCars = unpackA9Details(liveDetails, liveLite);
const retainedById = indexByCarId(retainedCars);
const liveById = indexByCarId(liveCars);

const workspace = workspacePath ? loadJson(workspacePath) : null;
const unlocked = Array.isArray(workspace?.cars)
  ? workspace.cars.filter((c) => c && c.active === true)
  : null;

const previews = [];
const sharedIds = [...liveById.keys()].filter((id) => retainedById.has(id));
for (const carId of sharedIds) {
  const before = retainedById.get(carId);
  const after = liveById.get(carId);
  const maxStars = Math.max(
    Number(before?.max_stars) || 0,
    Number(after?.max_stars) || 0,
  );
  for (let star = 1; star <= maxStars; star += 1) {
    const beforeN = nitroAtStar(before, star);
    const afterN = nitroAtStar(after, star);
    if (beforeN == null && afterN == null) continue;
    if (beforeN != null && afterN != null && Math.abs(beforeN - afterN) < 1e-12) continue;
    const installed = unlocked?.find((c) => (c.car_id || c.raw?.carId) === carId);
    const ownedStar = Number(installed?.raw?.star ?? installed?.stars ?? installed?.ownedStars);
    const hasWorkspace = Array.isArray(unlocked);
    const configuredTouches = hasWorkspace && Number.isFinite(ownedStar) && ownedStar === star;
    previews.push(previewReferenceMetricChange({
      carId,
      stars: star,
      metric: 'nitro',
      beforeValue: beforeN,
      afterValue: afterN,
      // Without a workspace, do not assert configured impact either way.
      configuredBefore: hasWorkspace ? beforeN : null,
      configuredAfter: hasWorkspace ? (configuredTouches ? afterN : beforeN) : null,
      beforeRow: {carId, stars: star, metric: 'nitro', value: beforeN},
      afterRow: {carId, stars: star, metric: 'nitro', value: afterN},
    }));
  }
}

const guard = evaluateConcurrencyGuards({
  expectedRevision: parseWorkspaceRevision(expectedRevision),
  actualRevision: parseWorkspaceRevision(actualRevision),
  expectedFingerprint: expectedFingerprint || null,
  actualFingerprint: actualFingerprint || null,
  ...(openTabCountRaw != null ? {openTabCount: parseOpenTabCount(openTabCountRaw)} : {}),
  cacheBudgetStatus: cacheBudgetStatus || null,
});

const taxonomyPath = 'docs/superpowers/evidence/venom-f5-nitro-freshness/catalog-freshness/49-vehicle-taxonomy-draft.json';
const taxonomy = fs.existsSync(taxonomyPath) ? loadJson(taxonomyPath) : null;

const starDeltaAudit = taxonomy?.denominators?.star_delta_rows ?? null;
const noiseCount = previews.filter((row) => row.class === 'noise_rounding').length;
const auditNoise = taxonomy?.denominators?.noise_rounding_rows ?? null;

const doc = buildRefreshPreviewDocument(previews, {
  generated_at: new Date().toISOString(),
  denominators: {
    retained_format: retainedFormat,
    live_format: liveFormat,
    retained_car_count: retainedCars.length,
    live_car_count: liveCars.length,
    shared_car_ids: sharedIds.length,
    live_only_car_count: liveCars.length - sharedIds.length,
    nitro_delta_preview_rows: previews.length,
    preview_material_rows: previews.length - noiseCount,
    unlocked_workspace_cars: unlocked ? unlocked.length : null,
    historical_umbrella_label: taxonomy?.denominators?.historical_umbrella_label ?? 49,
    star_delta_rows_audit: starDeltaAudit,
    unique_vehicle_identities_audit: taxonomy?.denominators?.unique_vehicle_identities ?? null,
    audit_material_star_delta_rows: Number.isFinite(starDeltaAudit) && Number.isFinite(auditNoise)
      ? starDeltaAudit - auditNoise
      : (Number.isFinite(starDeltaAudit) ? starDeltaAudit - 16 : null),
  },
});

doc.concurrency_guard = guard;
doc.concurrency_guard_inputs = {
  expected_revision: expectedRevision,
  actual_revision: actualRevision,
  expected_fingerprint: expectedFingerprint || null,
  actual_fingerprint: actualFingerprint || null,
  open_tab_count: openTabCountRaw,
  cache_budget_status: cacheBudgetStatus || null,
  note: 'actual_* must be an independent server/workspace read; matching values are evidence-only when both sides are fixture-supplied',
};
doc.apply_authorized = false;
doc.publication_authorized = false;
doc.attestation_authorized = false;
doc.notes = [
  'Preview only — wrote_workspace is always false.',
  'Do not treat this output as authorization to publish, apply, or attest.',
  'skipped_over_budget is not proof of a clean working copy.',
  'Historical umbrella “49” reconciles to audit star-delta rows / unique identities in denominators.',
];

fs.mkdirSync(path.dirname(outPath), {recursive: true});
fs.writeFileSync(outPath, `${JSON.stringify(doc, null, 2)}\n`);
console.log(JSON.stringify({
  out: outPath,
  wrote_workspace: false,
  preview_rows: previews.length,
  denominators: doc.denominators,
  concurrency_guard_ok: guard.ok,
  clean_working_copy_proven: guard.clean_working_copy_proven,
}, null, 2));
