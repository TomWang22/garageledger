import test from 'node:test';
import assert from 'node:assert/strict';
import {
  REFRESH_IMPACT_CLASSES,
  classifyEffectiveWorkspaceStatus,
  classifyReferenceMetricDelta,
  effectiveImpactClass,
  summarizeImpactClasses,
  summarizeMultiMetricPreview,
} from '../src/reference-refresh-classify.js';
import {
  PREVIEW_METRICS,
  buildMultiMetricPreview,
  previewReferenceMetricChange,
  buildRefreshPreviewDocument,
  fingerprintReferenceSlice,
  readStarProfileMetric,
  referenceRelation,
} from '../src/reference-refresh-preview.js';
import {VENOM_F5_A9_STAR5_NITRO_OVERLAY} from '../src/reference-star-metric-overlay.js';

test('classify: newly resolved field', () => {
  assert.equal(classifyReferenceMetricDelta({before: null, after: 41.09}), 'newly_resolved_field');
});

test('classify: noise rounding at or under one hundredth', () => {
  assert.equal(classifyReferenceMetricDelta({before: 41.09, after: 41.091}), 'noise_rounding');
  assert.equal(classifyReferenceMetricDelta({before: 39.8, after: 39.79}), 'noise_rounding');
  assert.equal(classifyReferenceMetricDelta({before: 43.87, after: 43.88}), 'noise_rounding');
});

test('classify: configured performance change', () => {
  assert.equal(classifyReferenceMetricDelta({
    before: 41.77,
    after: 41.09,
    configuredBefore: 41.77,
    configuredAfter: 41.09,
  }), 'configured_performance_change');
});

test('classify: target-only when configured unchanged', () => {
  assert.equal(classifyReferenceMetricDelta({
    before: 4889,
    after: 4900,
    configuredBefore: 4787,
    configuredAfter: 4787,
  }), 'target_only_change');
});

test('preview emits rollback stub without write flag', () => {
  const row = previewReferenceMetricChange({
    carId: '301',
    stars: 5,
    metric: 'nitro',
    beforeValue: 41.77,
    afterValue: 41.09,
    configuredBefore: 41.77,
    configuredAfter: 41.09,
  });
  assert.equal(row.mode, 'preview');
  assert.equal(row.wrote_workspace, false);
  assert.equal(row.class, 'configured_performance_change');
  assert.equal(row.rollback.restoreValue, 41.77);
  assert.equal(row.before_fingerprint.length, 16);
  assert.equal(fingerprintReferenceSlice({a: 1, b: 2}), fingerprintReferenceSlice({b: 2, a: 1}));
});

test('buildRefreshPreviewDocument summarizes classes', () => {
  const doc = buildRefreshPreviewDocument([
    previewReferenceMetricChange({
      carId: '301', stars: 5, metric: 'nitro',
      beforeValue: 41.77, afterValue: 41.09,
      configuredBefore: 41.77, configuredAfter: 41.09,
    }),
    previewReferenceMetricChange({
      carId: '302', stars: 5, metric: 'rank',
      beforeValue: null, afterValue: 1000,
    }),
  ], {denominators: {unlocked_configs: 276}});
  assert.equal(doc.wrote_workspace, false);
  assert.equal(doc.summary.counts.configured_performance_change, 1);
  assert.equal(doc.summary.counts.newly_resolved_field, 1);
  assert.equal(doc.denominators.unlocked_configs, 276);
});

test('summarizeImpactClasses zero-fills known classes', () => {
  const s = summarizeImpactClasses([]);
  assert.equal(s.row_count, 0);
  assert.equal(s.counts.genuine_conflict, 0);
  assert.equal(s.counts.reference_endpoint_change, 0);
  assert.equal(s.counts.already_applied, 0);
});

// --- Stage H2 multi-metric preview ---

const VENOM = 'hennessey-venom-f5';
const OTHER = 'test-other-car';

function stats({rank = 4889, top = 316.84, acc = 79.99, hand = 47.87, nitro = 41.77} = {}) {
  return {rank, top_speed_mph: top, acceleration: acc, handling: hand, nitro};
}

function unpackedCar(carId, profiles) {
  return {car_id: carId, max_stars: Object.keys(profiles).length, star_profiles: profiles};
}

function viewRow(carId, provider, profiles, extra = {}) {
  return {
    car_id: carId,
    provider,
    max_stars: Object.keys(profiles).length,
    raw: {star_profiles: structuredClone(profiles), ...extra},
  };
}

function venomProfiles(star5Nitro) {
  return {
    1: {stats: stats({rank: 3900, nitro: 30}), cumulative_cost: 100},
    2: {stats: stats({rank: 4100, nitro: 33}), cumulative_cost: 200},
    3: {stats: stats({rank: 4300, nitro: 36}), cumulative_cost: 300},
    4: {stats: stats({rank: 4600, nitro: 39}), cumulative_cost: 400},
    5: {stats: stats({nitro: star5Nitro}), cumulative_cost: 28266000},
  };
}

function venomWorkspace({a9Star5Nitro, catalog = true, views = true, car = {}} = {}) {
  const a9 = viewRow(VENOM, 'a9garage-details', venomProfiles(a9Star5Nitro));
  const asec = viewRow(VENOM, 'asec', venomProfiles(41.77));
  const merged = viewRow(VENOM, 'merged', venomProfiles(a9Star5Nitro === 41.77 ? 41.77 : null), {
    conflicts: a9Star5Nitro === 41.77 ? [] : [{
      path: 'star_profiles.5.stats.nitro',
      alternatives: [
        {source: 'asec:asec:live', value: 41.77},
        {source: 'a9garage-details:a9garage-details:observed', value: a9Star5Nitro},
      ],
    }],
  });
  return {
    revision: 78,
    cars: [{active: true, raw: {carId: VENOM, star: 5, ...car}}],
    ...(catalog ? {catalog: {[VENOM]: a9Star5Nitro === 41.77 ? a9 : merged}} : {}),
    ...(views ? {catalogViews: {a9: {[VENOM]: a9}, asec: {[VENOM]: asec}, merged: {[VENOM]: merged}}} : {}),
  };
}

function venomMaps() {
  return {
    retainedById: new Map([[VENOM, unpackedCar(VENOM, venomProfiles(41.77))]]),
    liveById: new Map([[VENOM, unpackedCar(VENOM, venomProfiles(VENOM_F5_A9_STAR5_NITRO_OVERLAY.newValue))]]),
  };
}

function venomStar5Nitro(previews) {
  return previews.find((row) => row.carId === VENOM && row.stars === 5 && row.metric === 'nitro');
}

test('PREVIEW_METRICS covers the five stats plus cumulative cost', () => {
  assert.deepEqual([...PREVIEW_METRICS], [
    'rank', 'top_speed_mph', 'acceleration', 'handling', 'nitro', 'cumulative_cost',
  ]);
  assert.ok(REFRESH_IMPACT_CLASSES.includes('reference_endpoint_change'));
  assert.ok(REFRESH_IMPACT_CLASSES.includes('already_applied'));
});

test('readStarProfileMetric reads top-level and raw star profiles, stats and cost', () => {
  const unpacked = unpackedCar(OTHER, {2: {stats: stats({acc: 70.5}), cumulative_cost: 1234}});
  const row = viewRow(OTHER, 'a9garage-details', {2: {stats: stats({hand: 60.25})}});
  assert.equal(readStarProfileMetric(unpacked, 2, 'acceleration'), 70.5);
  assert.equal(readStarProfileMetric(unpacked, 2, 'cumulative_cost'), 1234);
  assert.equal(readStarProfileMetric(row, '2', 'handling'), 60.25);
  assert.equal(readStarProfileMetric(row, 2, 'cumulative_cost'), null);
  assert.equal(readStarProfileMetric(row, 3, 'nitro'), null);
});

test('referenceRelation: configured / target / reference / unknown', () => {
  assert.equal(referenceRelation({ownedStars: [5], stars: 5, metric: 'nitro', hasWorkspaceCars: true}), 'configured');
  assert.equal(referenceRelation({ownedStars: [3], stars: 5, metric: 'rank', hasWorkspaceCars: true}), 'target');
  assert.equal(referenceRelation({ownedStars: [5], stars: 2, metric: 'handling', hasWorkspaceCars: true}), 'reference');
  assert.equal(referenceRelation({ownedStars: [], stars: 2, metric: 'handling', hasWorkspaceCars: true}), 'reference');
  assert.equal(referenceRelation({ownedStars: null, stars: 2, metric: 'handling', hasWorkspaceCars: false}), 'unknown');
  // Upgrade cost is never configured performance.
  assert.equal(referenceRelation({ownedStars: [5], stars: 5, metric: 'cumulative_cost', hasWorkspaceCars: true}), 'reference');
  assert.equal(referenceRelation({ownedStars: [4], stars: 5, metric: 'cumulative_cost', hasWorkspaceCars: true}), 'target');
});

test('classify with relation keeps reference_endpoint_change distinct from configured/target', () => {
  const moved = {before: 79.99, after: 80.48};
  assert.equal(classifyReferenceMetricDelta({...moved, relation: 'configured'}), 'configured_performance_change');
  assert.equal(classifyReferenceMetricDelta({...moved, relation: 'target'}), 'target_only_change');
  assert.equal(classifyReferenceMetricDelta({...moved, relation: 'reference'}), 'reference_endpoint_change');
  assert.equal(classifyReferenceMetricDelta({...moved, relation: 'unknown'}), 'reference_endpoint_change');
  // Opposing provider disagreement: configured stays configured, otherwise genuine conflict.
  assert.equal(classifyReferenceMetricDelta({...moved, relation: 'configured', opposingProviderValue: 79.99}), 'configured_performance_change');
  assert.equal(classifyReferenceMetricDelta({...moved, relation: 'reference', opposingProviderValue: 79.99}), 'genuine_conflict');
  assert.equal(classifyReferenceMetricDelta({...moved, relation: 'reference', opposingProviderValue: 80.48}), 'reference_endpoint_change');
  // Noise / newly resolved win before relation.
  assert.equal(classifyReferenceMetricDelta({before: 4889, after: 4889.004, relation: 'configured'}), 'noise_rounding');
  assert.equal(classifyReferenceMetricDelta({before: null, after: 4889, relation: 'configured'}), 'newly_resolved_field');
  assert.throws(() => classifyReferenceMetricDelta({...moved, relation: 'bogus'}), /Unknown reference relation/);
});

test('effective workspace status: already_applied / pending / in_sync / diverged / unknown', () => {
  const a9 = (value) => [{source: 'catalogViews.a9', present: true, value}];
  assert.equal(classifyEffectiveWorkspaceStatus({retained: 41.77, live: 41.09, candidates: a9(41.09)}).status, 'already_applied');
  assert.equal(classifyEffectiveWorkspaceStatus({retained: 41.77, live: 41.09, candidates: a9(41.77)}).status, 'pending');
  assert.equal(classifyEffectiveWorkspaceStatus({retained: 41.09, live: 41.091, candidates: a9(41.09)}).status, 'in_sync');
  assert.equal(classifyEffectiveWorkspaceStatus({retained: 41.77, live: 41.09, candidates: a9(40)}).status, 'workspace_diverged');
  assert.equal(classifyEffectiveWorkspaceStatus({retained: null, live: 41.09, candidates: a9(null)}).status, 'pending');
  assert.equal(classifyEffectiveWorkspaceStatus({retained: 41.77, live: 41.09, candidates: []}).status, 'unknown');
  // A9 view absent → merged catalog decides.
  const fallback = classifyEffectiveWorkspaceStatus({
    retained: 41.77,
    live: 41.09,
    candidates: [
      {source: 'catalogViews.a9', present: false, value: null},
      {source: 'catalog', present: true, value: 41.09},
    ],
  });
  assert.deepEqual(fallback, {status: 'already_applied', matched_source: 'catalog', value: 41.09});
});

test('effectiveImpactClass overrides only already_applied and diverged', () => {
  assert.equal(effectiveImpactClass('configured_performance_change', 'already_applied').class, 'already_applied');
  assert.equal(effectiveImpactClass('reference_endpoint_change', 'workspace_diverged').class, 'genuine_conflict');
  assert.equal(effectiveImpactClass('target_only_change', 'pending').class, 'target_only_change');
  assert.equal(effectiveImpactClass('noise_rounding', 'in_sync').class, 'noise_rounding');
  assert.equal(effectiveImpactClass('newly_resolved_field', 'unknown').class, 'newly_resolved_field');
  assert.throws(() => effectiveImpactClass('noise_rounding', 'bogus'), /Unknown effective workspace status/);
});

test('Venom F5 5★ nitro: rev 78 A9 view at 41.09 → already_applied, not configured apply', () => {
  const workspaceDoc = venomWorkspace({a9Star5Nitro: 41.09});
  const before = structuredClone(workspaceDoc);
  const {previews} = buildMultiMetricPreview({...venomMaps(), workspaceDoc});
  const row = venomStar5Nitro(previews);
  assert.equal(previews.length, 1, 'only the moved field is previewed');
  assert.equal(row.historical_source_delta.retained, 41.77);
  assert.equal(row.historical_source_delta.live, 41.09);
  assert.equal(row.historical_source_delta.class, 'configured_performance_change');
  assert.equal(row.historical_class, 'configured_performance_change');
  assert.equal(row.class, 'already_applied');
  assert.equal(row.material, false);
  assert.equal(row.relation, 'configured');
  assert.equal(row.effective_workspace_delta.status, 'already_applied');
  assert.equal(row.effective_workspace_delta.matched_source, 'catalogViews.a9');
  assert.equal(row.effective_workspace_delta.workspace_a9, 41.09);
  assert.equal(row.effective_workspace_delta.workspace_catalog, null);
  assert.equal(row.effective_workspace_delta.catalog_a9_alternative, 41.09);
  assert.equal(row.provider_conflict, true, 'ASEC 41.77 still disagrees — reported, not hidden');
  assert.equal(row.wrote_workspace, false);
  assert.equal(row.resolved_performance.resolver, 'resolvePerformanceSnapshot');
  assert.equal(row.resolved_performance.changed, false);
  assert.deepEqual(workspaceDoc, before, 'workspace input is never mutated');

  const summary = summarizeMultiMetricPreview(previews);
  assert.equal(summary.counts.configured_performance_change, 0);
  assert.equal(summary.counts.already_applied, 1);
  assert.equal(summary.material_rows.count, 0);
  assert.equal(summary.changed_fields.count, 1);
  assert.deepEqual(summary.already_applied.list, [{
    carId: VENOM, stars: 5, metric: 'nitro', retained: 41.77, live: 41.09, matched_source: 'catalogViews.a9',
  }]);
});

test('Venom F5 detected via catalog when catalogViews are absent', () => {
  const ws = venomWorkspace({a9Star5Nitro: 41.09, views: false});
  ws.catalog[VENOM] = viewRow(VENOM, 'a9garage-details', venomProfiles(41.09));
  const row = venomStar5Nitro(buildMultiMetricPreview({...venomMaps(), workspaceDoc: ws}).previews);
  assert.equal(row.class, 'already_applied');
  assert.equal(row.effective_workspace_delta.matched_source, 'catalog');
});

test('Venom F5 still at retained 41.77 → pending configured_performance_change', () => {
  const {previews} = buildMultiMetricPreview({...venomMaps(), workspaceDoc: venomWorkspace({a9Star5Nitro: 41.77})});
  const row = venomStar5Nitro(previews);
  assert.equal(row.effective_workspace_delta.status, 'pending');
  assert.equal(row.class, 'configured_performance_change');
  assert.equal(row.material, true);
});

test('Venom F5 without workspace catalog stays unknown — never asserted applied', () => {
  const slim = {revision: 78, cars: [{car_id: VENOM, active: true, raw: {star: 5, carId: VENOM}}]};
  const row = venomStar5Nitro(buildMultiMetricPreview({...venomMaps(), workspaceDoc: slim}).previews);
  assert.equal(row.effective_workspace_delta.status, 'unknown');
  assert.equal(row.effective_workspace_delta.workspace_catalog_available, false);
  assert.equal(row.class, 'configured_performance_change');
  assert.equal(row.resolved_performance, null);
});

test('explicit provider choice and manual source are noted, not rewritten', () => {
  const workspaceDoc = venomWorkspace({
    a9Star5Nitro: 41.09,
    car: {compatible_endpoint_provider: 'a9garage', performance_source: 'manual'},
  });
  const before = structuredClone(workspaceDoc);
  const row = venomStar5Nitro(buildMultiMetricPreview({...venomMaps(), workspaceDoc}).previews);
  assert.deepEqual(row.ownership.owned_stars, [5]);
  assert.equal(row.ownership.cars[0].selected_provider, 'a9garage');
  assert.equal(row.ownership.cars[0].selected_provider_reason, 'vehicle_selection');
  assert.equal(row.ownership.cars[0].manual_configuration, true);
  assert.deepEqual(workspaceDoc, before);
});

test('multi-metric classify across rank/speed/accel/handling/nitro/cost', () => {
  const retained = unpackedCar(OTHER, {
    1: {stats: stats({rank: 1000, top: 150, acc: 60, hand: 50, nitro: 40}), cumulative_cost: 10},
    2: {stats: stats({rank: 1200, top: 160, acc: 62, hand: 52, nitro: 42}), cumulative_cost: 20},
    3: {stats: {rank: null, top_speed_mph: null, acceleration: null, handling: null, nitro: null}, cumulative_cost: 30},
  });
  const live = unpackedCar(OTHER, {
    1: {stats: stats({rank: 1000, top: 150, acc: 60.004, hand: 50, nitro: 40}), cumulative_cost: 10},
    2: {stats: stats({rank: 1250, top: 161, acc: 62, hand: 53, nitro: 42}), cumulative_cost: 25},
    3: {stats: stats({rank: 1400, top: 170, acc: 64, hand: 54, nitro: 44}), cumulative_cost: 30},
  });
  const maps = {retainedById: new Map([[OTHER, retained]]), liveById: new Map([[OTHER, live]])};

  const owned2 = buildMultiMetricPreview({
    ...maps,
    workspaceDoc: {cars: [{active: true, raw: {carId: OTHER, star: 2}}]},
  }).previews;
  const cls = (rows, stars, metric) => rows.find((r) => r.stars === stars && r.metric === metric)?.class;
  assert.equal(cls(owned2, 1, 'acceleration'), 'noise_rounding');
  assert.equal(cls(owned2, 2, 'rank'), 'configured_performance_change');
  assert.equal(cls(owned2, 2, 'top_speed_mph'), 'configured_performance_change');
  assert.equal(cls(owned2, 2, 'handling'), 'configured_performance_change');
  assert.equal(cls(owned2, 2, 'cumulative_cost'), 'reference_endpoint_change');
  assert.equal(cls(owned2, 2, 'nitro'), undefined, 'unchanged field emits no row');
  for (const metric of ['rank', 'top_speed_mph', 'acceleration', 'handling', 'nitro']) {
    assert.equal(cls(owned2, 3, metric), 'newly_resolved_field');
  }

  const owned1 = buildMultiMetricPreview({
    ...maps,
    workspaceDoc: {cars: [{active: true, raw: {carId: OTHER, star: 1}}]},
  }).previews;
  assert.equal(cls(owned1, 2, 'rank'), 'target_only_change');
  assert.equal(cls(owned1, 2, 'cumulative_cost'), 'target_only_change');

  const notOwned = buildMultiMetricPreview({...maps, workspaceDoc: {cars: []}}).previews;
  assert.equal(cls(notOwned, 2, 'rank'), 'reference_endpoint_change');
  const noWorkspace = buildMultiMetricPreview(maps).previews;
  assert.equal(cls(noWorkspace, 2, 'handling'), 'reference_endpoint_change');
  assert.equal(noWorkspace.find((r) => r.stars === 2 && r.metric === 'handling').relation, 'unknown');

  const onlyNitro = buildMultiMetricPreview({...maps, metrics: ['nitro']}).previews;
  assert.ok(onlyNitro.every((r) => r.metric === 'nitro'));
});

test('summary aggregations are independent', () => {
  const retained = new Map([
    [VENOM, unpackedCar(VENOM, venomProfiles(41.77))],
    [OTHER, unpackedCar(OTHER, {
      1: {stats: stats({rank: 1000, hand: 50}), cumulative_cost: 10},
      2: {stats: {rank: null, top_speed_mph: null, acceleration: null, handling: null, nitro: null}},
    })],
  ]);
  const live = new Map([
    [VENOM, unpackedCar(VENOM, venomProfiles(41.09))],
    [OTHER, unpackedCar(OTHER, {
      1: {stats: stats({rank: 1100, hand: 50.005}), cumulative_cost: 10},
      2: {stats: stats({rank: 1300})},
    })],
  ]);
  const workspaceDoc = venomWorkspace({a9Star5Nitro: 41.09});
  workspaceDoc.catalogViews.asec[OTHER] = viewRow(OTHER, 'asec', {1: {stats: stats({rank: 1000, hand: 50})}});
  const {previews} = buildMultiMetricPreview({retainedById: retained, liveById: live, workspaceDoc});
  const summary = summarizeMultiMetricPreview(previews);

  // OTHER: 1★ rank (conflict vs ASEC), 1★ handling (noise), 2★ × 5 newly resolved. VENOM: 5★ nitro.
  assert.equal(summary.row_count, 8);
  assert.equal(summary.counts.noise_rounding, 1);
  assert.equal(summary.counts.already_applied, 1);
  assert.equal(summary.counts.genuine_conflict, 1);
  assert.equal(summary.counts.newly_resolved_field, 5);
  assert.equal(summary.historical_counts.configured_performance_change, 1);
  assert.equal(summary.changed_fields.count, 7, 'noise excluded, already_applied still a source change');
  assert.equal(summary.changed_fields.by_metric.nitro, 2);
  assert.equal(summary.material_rows.count, 6, 'excludes noise and already_applied');
  assert.deepEqual(summary.material_rows.by_class, {genuine_conflict: 1, newly_resolved_field: 5});
  assert.deepEqual(summary.unique_affected_vehicles, {count: 1, list: [OTHER]});
  assert.equal(summary.newly_resolved_metrics.count, 5);
  assert.deepEqual(Object.keys(summary.newly_resolved_metrics.by_metric).sort(), [
    'acceleration', 'handling', 'nitro', 'rank', 'top_speed_mph',
  ]);
  assert.equal(summary.provider_conflicts.count, 2);
  assert.deepEqual(summary.provider_conflicts.list.map((r) => `${r.carId}:${r.stars}:${r.metric}:${r.class}`).sort(), [
    `${VENOM}:5:nitro:already_applied`,
    `${OTHER}:1:rank:genuine_conflict`,
  ]);
  assert.equal(summary.effective_status_counts.already_applied, 1);
  assert.equal(summary.effective_status_counts.unknown, 7, 'OTHER has no workspace A9/catalog row');

  const doc = buildRefreshPreviewDocument(previews, {workspaceOnlyDivergence: []});
  assert.equal(doc.wrote_workspace, false);
  assert.equal(doc.apply_authorized, false);
  assert.equal(doc.layers.historical_source_delta.row_count, 8);
  assert.equal(doc.layers.effective_workspace_delta.status_counts.already_applied, 1);
});

test('workspace-only divergence is reported when source did not move', () => {
  const profiles = {1: {stats: stats({hand: 50})}};
  const maps = {
    retainedById: new Map([[OTHER, unpackedCar(OTHER, profiles)]]),
    liveById: new Map([[OTHER, unpackedCar(OTHER, structuredClone(profiles))]]),
  };
  const workspaceDoc = {catalogViews: {a9: {[OTHER]: viewRow(OTHER, 'a9garage-details', {1: {stats: stats({hand: 55})}})}}};
  const built = buildMultiMetricPreview({...maps, workspaceDoc});
  assert.equal(built.previews.length, 0);
  assert.deepEqual(built.workspace_only_divergence, [{
    carId: OTHER, stars: 1, metric: 'handling', retained: 50, live: 50, workspace_a9: 55,
  }]);
});

test('summarizeMultiMetricPreview treats legacy rows without nested historical_source_delta', () => {
  const legacy = [
    previewReferenceMetricChange({
      carId: 'a', stars: 1, metric: 'nitro', beforeValue: null, afterValue: 40,
    }),
    previewReferenceMetricChange({
      carId: 'b', stars: 1, metric: 'nitro', beforeValue: 41.09, afterValue: 41.091,
    }),
    previewReferenceMetricChange({
      carId: 'c', stars: 1, metric: 'rank', beforeValue: 1000, afterValue: 1100,
      configuredBefore: 1000, configuredAfter: 1100,
    }),
  ];
  assert.equal(legacy[0].historical_source_delta, undefined);
  const summary = summarizeMultiMetricPreview(legacy);
  assert.equal(summary.historical_counts.newly_resolved_field, 1);
  assert.equal(summary.historical_counts.noise_rounding, 1);
  assert.equal(summary.newly_resolved_metrics.count, 1);
  assert.equal(summary.changed_fields.count, 2, 'noise excluded; newly_resolved + configured counted');
  assert.equal(summary.counts.noise_rounding, 1);
});
