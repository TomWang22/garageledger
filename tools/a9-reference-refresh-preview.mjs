#!/usr/bin/env node
/**
 * Dry-run selective A9 reference refresh preview (multi-metric).
 * Local files only — no network acquisition, no workspace mutation, no publish.
 *
 * Usage:
 *   node tools/a9-reference-refresh-preview.mjs \
 *     --retained-details=private/api_cars_details.json \
 *     --retained-lite=private/api_cars_lite.json \
 *     --live-details=/tmp/a9-details-live.json \
 *     --live-lite=/tmp/a9-lite-live.json \
 *     [--workspace-json=path] \
 *     [--workspace-endpoint-pref=asec|a9garage] \
 *     [--metrics=rank,top_speed_mph,acceleration,handling,nitro,cumulative_cost] \
 *     [--out=docs/superpowers/evidence/a9-packed-v1-preview/preview.json]
 *
 * --workspace-json may be a slim cars export (ownership only) or a full state
 * with catalog/catalogViews (enables the effective workspace layer and
 * resolvePerformanceSnapshot current/projected values).
 */
import fs from 'node:fs';
import path from 'node:path';
import {detectA9DetailsFormat, unpackA9Details} from '../src/a9-details.js';
import {
  PREVIEW_METRICS,
  buildMultiMetricPreview,
  buildRefreshPreviewDocument,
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
const workspaceEndpointPrefRaw = arg('workspace-endpoint-pref');
const metricsRaw = arg('metrics');

if (!retainedDetailsPath || !retainedLitePath || !liveDetailsPath || !liveLitePath) {
  console.error(`Usage: node tools/a9-reference-refresh-preview.mjs \\
  --retained-details=... --retained-lite=... --live-details=... --live-lite=... \\
  [--workspace-json=...] [--workspace-endpoint-pref=asec|a9garage] [--metrics=a,b] [--out=...] \\
  [--expected-revision=N --actual-revision=N] \\
  [--expected-fingerprint=... --actual-fingerprint=...] \\
  [--open-tab-count=N]`);
  process.exit(2);
}

if (workspaceEndpointPrefRaw != null && !['asec', 'a9garage'].includes(workspaceEndpointPrefRaw)) {
  console.error(`--workspace-endpoint-pref must be asec or a9garage (got ${workspaceEndpointPrefRaw})`);
  process.exit(2);
}
const metrics = metricsRaw ? metricsRaw.split(',').map((m) => m.trim()).filter(Boolean) : PREVIEW_METRICS;
const unknownMetrics = metrics.filter((m) => !PREVIEW_METRICS.includes(m));
if (unknownMetrics.length) {
  console.error(`Unsupported --metrics: ${unknownMetrics.join(', ')} (supported: ${PREVIEW_METRICS.join(', ')})`);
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

if (workspacePath && path.resolve(workspacePath) === path.resolve(outPath)) {
  console.error('--out must not point at --workspace-json (preview never writes workspaces)');
  process.exit(2);
}
const workspace = workspacePath ? loadJson(workspacePath) : null;

const built = buildMultiMetricPreview({
  retainedById,
  liveById,
  workspaceDoc: workspace,
  workspaceEndpointPref: workspaceEndpointPrefRaw,
  metrics,
});
const {previews} = built;
const sharedCount = built.shared_car_ids;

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
const auditNoise = taxonomy?.denominators?.noise_rounding_rows ?? null;

const doc = buildRefreshPreviewDocument(previews, {
  generated_at: new Date().toISOString(),
  workspace: {...built.workspace, endpoint_preference: workspaceEndpointPrefRaw},
  workspaceOnlyDivergence: built.workspace_only_divergence,
  denominators: {
    retained_format: retainedFormat,
    live_format: liveFormat,
    retained_car_count: retainedCars.length,
    live_car_count: liveCars.length,
    shared_car_ids: sharedCount,
    live_only_car_count: liveCars.length - sharedCount,
    metrics,
    preview_rows: previews.length,
    nitro_delta_preview_rows: previews.filter((row) => row.metric === 'nitro').length,
    preview_material_rows: previews.filter((row) => row.material).length,
    unlocked_workspace_cars: built.workspace.active_cars,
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
  'historical_source_delta = retained list vs live packed; effective_workspace_delta = workspace catalogViews.a9 (else catalog) vs retained/live.',
  'already_applied rows (e.g. Venom F5 5★ nitro 41.77→41.09 at rev 78) need no apply; they stay listed for audit.',
  'Manual configurations, corrections, and explicit provider selections are reported, never rewritten.',
];

fs.mkdirSync(path.dirname(outPath), {recursive: true});
fs.writeFileSync(outPath, `${JSON.stringify(doc, null, 2)}\n`);
const {summary} = doc;
console.log(JSON.stringify({
  out: outPath,
  wrote_workspace: false,
  apply_authorized: false,
  preview_rows: previews.length,
  counts: summary.counts,
  effective_status_counts: summary.effective_status_counts,
  unique_affected_vehicles: summary.unique_affected_vehicles.count,
  changed_fields: summary.changed_fields.count,
  material_rows: summary.material_rows.count,
  newly_resolved_metrics: summary.newly_resolved_metrics.count,
  provider_conflicts: summary.provider_conflicts.count,
  already_applied: summary.already_applied.list,
  denominators: doc.denominators,
  concurrency_guard_ok: guard.ok,
  clean_working_copy_proven: guard.clean_working_copy_proven,
}, null, 2));
