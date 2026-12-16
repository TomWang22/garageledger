/**
 * Pure preview planner for selective reference refresh.
 * Emits diffs + rollback stubs; never writes workspaces.
 */
import {createHash} from 'node:crypto';
import {
  approxEqualReference,
  classifyEffectiveWorkspaceStatus,
  classifyReferenceMetricDelta,
  effectiveImpactClass,
  isMaterialImpactClass,
  summarizeMultiMetricPreview,
} from './reference-refresh-classify.js';
import {activePerformanceCorrections} from './performance-corrections.js';
import {applyStarMetricOverlay} from './reference-star-metric-overlay.js';
import {resolvePerformanceSnapshot} from './resolved-performance.js';
import {resolveEffectiveEndpointProvider} from './standard-endpoint-preference.js';

/** Star-profile stats compared by the multi-metric preview. */
export const PREVIEW_PERFORMANCE_METRICS = Object.freeze([
  'rank', 'top_speed_mph', 'acceleration', 'handling', 'nitro',
]);

/** Upgrade-reference fields stored per star profile (finite numbers only). */
export const PREVIEW_UPGRADE_REFERENCE_METRICS = Object.freeze(['cumulative_cost']);

export const PREVIEW_METRICS = Object.freeze([
  ...PREVIEW_PERFORMANCE_METRICS,
  ...PREVIEW_UPGRADE_REFERENCE_METRICS,
]);

const SNAPSHOT_DYNAMICS_KEYS = Object.freeze({
  rank: 'rank',
  acceleration: 'acceleration_ground',
  handling: 'handling',
  nitro: 'nitro_basic',
});

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
  }
  return value;
}

function finite(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function roundedDelta(after, before) {
  return finite(after) && finite(before) ? Math.round((after - before) * 1e6) / 1e6 : null;
}

export function fingerprintReferenceSlice(value) {
  return createHash('sha256').update(JSON.stringify(canonical(value ?? null))).digest('hex').slice(0, 16);
}

/**
 * @param {{
 *   carId: string,
 *   stars: number,
 *   metric: string,
 *   beforeValue: number|null,
 *   afterValue: number|null,
 *   configuredBefore?: number|null,
 *   configuredAfter?: number|null,
 *   opposingProviderValue?: number|null,
 *   relation?: 'configured'|'target'|'reference'|'unknown'|null,
 *   providerView?: string,
 *   beforeRow?: unknown,
 *   afterRow?: unknown,
 * }} spec
 */
export function previewReferenceMetricChange(spec) {
  const impactClass = classifyReferenceMetricDelta({
    before: spec.beforeValue,
    after: spec.afterValue,
    configuredBefore: spec.configuredBefore,
    configuredAfter: spec.configuredAfter,
    opposingProviderValue: spec.opposingProviderValue,
    relation: spec.relation ?? null,
  });
  const beforeFp = fingerprintReferenceSlice(spec.beforeRow ?? {
    carId: spec.carId, stars: spec.stars, metric: spec.metric, value: spec.beforeValue,
  });
  const afterFp = fingerprintReferenceSlice(spec.afterRow ?? {
    carId: spec.carId, stars: spec.stars, metric: spec.metric, value: spec.afterValue,
  });
  return {
    mode: 'preview',
    wrote_workspace: false,
    carId: spec.carId,
    stars: spec.stars,
    metric: spec.metric,
    providerView: spec.providerView ?? 'a9',
    before: spec.beforeValue ?? null,
    after: spec.afterValue ?? null,
    configured_before: spec.configuredBefore ?? null,
    configured_after: spec.configuredAfter ?? null,
    class: impactClass,
    before_fingerprint: beforeFp,
    after_fingerprint: afterFp,
    rollback: {
      carId: spec.carId,
      stars: spec.stars,
      metric: spec.metric,
      providerView: spec.providerView ?? 'a9',
      restoreValue: spec.beforeValue ?? null,
      before_fingerprint: beforeFp,
      after_fingerprint: afterFp,
    },
  };
}

/**
 * Read one star-profile field from an unpacked provider car or a workspace
 * catalog row (merged/catalogViews rows keep profiles under `raw`).
 */
export function readStarProfileMetric(row, stars, metric) {
  if (!isObject(row)) return null;
  const profiles = isObject(row.raw?.star_profiles) ? row.raw.star_profiles : row.star_profiles;
  if (!isObject(profiles)) return null;
  const profile = profiles[stars] ?? profiles[String(stars)];
  if (!isObject(profile)) return null;
  const value = PREVIEW_UPGRADE_REFERENCE_METRICS.includes(metric) ? profile[metric] : profile.stats?.[metric];
  return finite(value) ? value : null;
}

function conflictAlternative(row, stars, metric, providerPrefix) {
  const path = PREVIEW_UPGRADE_REFERENCE_METRICS.includes(metric)
    ? `star_profiles.${stars}.${metric}`
    : `star_profiles.${stars}.stats.${metric}`;
  const conflicts = row?.raw?.conflicts ?? row?.conflicts ?? [];
  const entry = Array.isArray(conflicts) ? conflicts.find((c) => c?.path === path) : null;
  const alt = entry?.alternatives?.find((a) => typeof a?.source === 'string' && a.source.startsWith(providerPrefix));
  return finite(alt?.value) ? alt.value : null;
}

/**
 * Normalize a workspace export (bare state or `{state}` envelope). Read-only.
 */
export function normalizePreviewWorkspace(doc) {
  if (!isObject(doc)) return null;
  const state = isObject(doc.state) ? doc.state : doc;
  const catalogViews = isObject(state.catalogViews) ? state.catalogViews : null;
  return {
    revision: state.revision ?? doc.revision ?? null,
    cars: Array.isArray(state.cars) ? state.cars : null,
    catalog: isObject(state.catalog) ? state.catalog : null,
    catalogViews,
    a9View: catalogViews ? (catalogViews.a9 ?? catalogViews.a9garage ?? null) : null,
    asecView: catalogViews?.asec ?? null,
  };
}

function workspaceCarId(car) {
  return car?.raw?.carId || car?.car_id || null;
}

function workspaceOwnedStar(car) {
  const star = Number(car?.raw?.star ?? car?.stars ?? car?.ownedStars);
  return Number.isInteger(star) && star > 0 ? star : null;
}

export function indexActiveWorkspaceCars(cars) {
  const map = new Map();
  if (!Array.isArray(cars)) return null;
  for (const car of cars) {
    if (!car || car.active !== true) continue;
    const id = workspaceCarId(car);
    if (!id) continue;
    if (!map.has(id)) map.set(id, []);
    map.get(id).push(car);
  }
  return map;
}

/**
 * @returns {'configured'|'target'|'reference'|'unknown'}
 */
export function referenceRelation({ownedStars, stars, metric, hasWorkspaceCars}) {
  if (!hasWorkspaceCars) return 'unknown';
  const owned = (ownedStars ?? []).filter((star) => Number.isInteger(star));
  if (owned.length === 0) return 'reference';
  const performance = PREVIEW_PERFORMANCE_METRICS.includes(metric);
  if (performance && owned.includes(stars)) return 'configured';
  if (owned.some((star) => star < stars)) return 'target';
  return 'reference';
}

function ownershipNote(cars, workspaceEndpointPref) {
  if (!cars?.length) return null;
  return {
    owned_stars: cars.map(workspaceOwnedStar),
    cars: cars.map((car) => {
      const endpoint = resolveEffectiveEndpointProvider(car, workspaceEndpointPref);
      const corrections = activePerformanceCorrections(car);
      return {
        owned_star: workspaceOwnedStar(car),
        selected_provider: endpoint.selectedProvider,
        selected_provider_reason: endpoint.reason,
        stored_endpoint_provider: endpoint.stored,
        evo_reference_provider: car?.evo_configuration?.reference_selection?.provider ?? null,
        performance_source: car?.raw?.performance_source ?? null,
        manual_configuration: car?.raw?.performance_source === 'manual'
          || Object.keys(corrections.active).length > 0,
        active_correction_keys: Object.keys(corrections.active).sort(),
      };
    }),
  };
}

function snapshotMetric(snapshot, metric) {
  if (!snapshot) return null;
  if (metric === 'top_speed_mph') {
    const mph = snapshot.metrics?.groundTopSpeed?.valueMph;
    return finite(mph) ? mph : null;
  }
  const key = SNAPSHOT_DYNAMICS_KEYS[metric];
  if (!key) return null;
  const row = snapshot.metrics?.dynamics?.find((entry) => entry.key === key);
  return finite(row?.value) ? row.value : null;
}

function catalogSlice(workspace, carId) {
  const views = workspace.catalogViews;
  const slice = {catalog: {}, catalogViews: {}};
  if (workspace.catalog?.[carId]) slice.catalog[carId] = workspace.catalog[carId];
  for (const [name, view] of Object.entries(views ?? {})) {
    if (isObject(view) && view[carId]) slice.catalogViews[name] = {[carId]: view[carId]};
  }
  return slice;
}

/**
 * Current vs projected configured performance via the shared resolver.
 * Projection reuses the existing surgical overlay on an in-memory catalog slice.
 */
function resolvedPerformanceDelta({car, workspace, carId, stars, metric, live, workspaceEndpointPref, currentCache}) {
  if (!PREVIEW_PERFORMANCE_METRICS.includes(metric) || !workspace.catalog) return null;
  const options = {workspaceEndpointPref};
  if (!currentCache.has(car)) {
    currentCache.set(car, resolvePerformanceSnapshot(car, catalogSlice(workspace, carId).catalog, options));
  }
  const current = currentCache.get(car);
  let projectedSnapshot = null;
  let projectionError = null;
  if (!finite(live)) {
    projectionError = 'live value missing — no projection';
  } else {
    try {
      const {state} = applyStarMetricOverlay(catalogSlice(workspace, carId), {
        carId, stars, metric, oldValue: null, newValue: live, providerView: 'a9',
      });
      projectedSnapshot = resolvePerformanceSnapshot(car, state.catalog, options);
    } catch (error) {
      projectionError = error.message;
    }
  }
  const currentValue = snapshotMetric(current, metric);
  const projectedValue = snapshotMetric(projectedSnapshot, metric);
  return {
    resolver: 'resolvePerformanceSnapshot',
    configuration: current.configuration,
    source_current: current.source,
    source_projected: projectedSnapshot?.source ?? null,
    current: currentValue,
    projected: projectedSnapshot ? projectedValue : null,
    changed: projectedSnapshot ? !approxEqualReference(currentValue, projectedValue) : null,
    projection_error: projectionError,
  };
}

/**
 * One multi-metric row with both difference layers.
 */
export function previewMultiMetricRow({
  carId, stars, metric, retained, live, workspace = null, ownedCars = null,
  hasWorkspaceCars = false, workspaceEndpointPref = null, currentCache = new Map(),
}) {
  const a9Row = workspace?.a9View?.[carId] ?? null;
  const asecRow = workspace?.asecView?.[carId] ?? null;
  const catalogRow = workspace?.catalog?.[carId] ?? null;
  const opposing = asecRow ? readStarProfileMetric(asecRow, stars, metric) : null;
  const relation = referenceRelation({
    ownedStars: (ownedCars ?? []).map(workspaceOwnedStar),
    stars,
    metric,
    hasWorkspaceCars,
  });
  const base = previewReferenceMetricChange({
    carId,
    stars,
    metric,
    beforeValue: retained,
    afterValue: live,
    opposingProviderValue: opposing,
    relation,
    beforeRow: {carId, stars, metric, value: retained},
    afterRow: {carId, stars, metric, value: live},
  });
  const workspaceA9 = a9Row ? readStarProfileMetric(a9Row, stars, metric) : null;
  const workspaceCatalog = catalogRow ? readStarProfileMetric(catalogRow, stars, metric) : null;
  const effective = classifyEffectiveWorkspaceStatus({
    retained,
    live,
    candidates: [
      {source: 'catalogViews.a9', present: !!a9Row, value: workspaceA9},
      {source: 'catalog', present: !!catalogRow, value: workspaceCatalog},
    ],
  });
  const combined = effectiveImpactClass(base.class, effective.status);

  const configuredCar = relation === 'configured'
    ? ownedCars.find((car) => workspaceOwnedStar(car) === stars)
    : null;
  const resolved = configuredCar && workspace
    ? resolvedPerformanceDelta({
      car: configuredCar, workspace, carId, stars, metric, live, workspaceEndpointPref, currentCache,
    })
    : null;

  return {
    ...base,
    configured_before: resolved?.current ?? null,
    configured_after: resolved?.projected ?? null,
    class: combined.class,
    historical_class: base.class,
    class_reason: combined.reason,
    relation,
    material: isMaterialImpactClass(combined.class),
    provider_conflict: finite(opposing) && finite(live) && !approxEqualReference(opposing, live),
    opposing_provider_value: opposing,
    historical_source_delta: {
      retained: retained ?? null,
      live: live ?? null,
      delta: roundedDelta(live, retained),
      class: base.class,
    },
    effective_workspace_delta: {
      workspace_catalog_available: !!(workspace?.catalog || workspace?.a9View),
      status: effective.status,
      matched_source: effective.matched_source,
      value: effective.value,
      workspace_a9: workspaceA9,
      workspace_catalog: workspaceCatalog,
      workspace_asec: opposing,
      catalog_a9_alternative: catalogRow ? conflictAlternative(catalogRow, stars, metric, 'a9garage') : null,
      delta_vs_retained: roundedDelta(effective.value, retained),
      delta_vs_live: roundedDelta(live, effective.value),
    },
    ownership: ownershipNote(ownedCars, workspaceEndpointPref),
    resolved_performance: resolved,
  };
}

function maxStarsOf(...cars) {
  return Math.max(0, ...cars.map((car) => Number(car?.max_stars) || 0));
}

/**
 * Multi-metric refresh preview across retained ↔ live unpacked A9 cars.
 * `workspaceDoc` is read only; nothing is written back.
 *
 * @param {{
 *   retainedById: Map<string, object>,
 *   liveById: Map<string, object>,
 *   workspaceDoc?: object|null,
 *   workspaceEndpointPref?: 'asec'|'a9garage'|null,
 *   metrics?: readonly string[],
 * }} input
 */
export function buildMultiMetricPreview({
  retainedById,
  liveById,
  workspaceDoc = null,
  workspaceEndpointPref = null,
  metrics = PREVIEW_METRICS,
}) {
  const workspace = normalizePreviewWorkspace(workspaceDoc);
  const activeById = indexActiveWorkspaceCars(workspace?.cars);
  const hasWorkspaceCars = activeById != null;
  const currentCache = new Map();
  const previews = [];
  const workspaceOnlyDivergence = [];
  const sharedIds = [...liveById.keys()].filter((id) => retainedById.has(id));

  for (const carId of sharedIds) {
    const before = retainedById.get(carId);
    const after = liveById.get(carId);
    const ownedCars = activeById?.get(carId) ?? null;
    const a9Row = workspace?.a9View?.[carId] ?? null;
    const maxStars = maxStarsOf(before, after);
    for (let star = 1; star <= maxStars; star += 1) {
      for (const metric of metrics) {
        const retained = readStarProfileMetric(before, star, metric);
        const live = readStarProfileMetric(after, star, metric);
        if (retained == null && live == null) continue;
        if (retained != null && live != null && Math.abs(retained - live) < 1e-12) {
          if (a9Row) {
            const workspaceA9 = readStarProfileMetric(a9Row, star, metric);
            if (!approxEqualReference(workspaceA9, retained)) {
              workspaceOnlyDivergence.push({
                carId, stars: star, metric, retained, live, workspace_a9: workspaceA9,
              });
            }
          }
          continue;
        }
        previews.push(previewMultiMetricRow({
          carId,
          stars: star,
          metric,
          retained,
          live,
          workspace,
          ownedCars,
          hasWorkspaceCars,
          workspaceEndpointPref,
          currentCache,
        }));
      }
    }
  }

  return {
    previews,
    workspace_only_divergence: workspaceOnlyDivergence,
    shared_car_ids: sharedIds.length,
    workspace: {
      provided: !!workspace,
      revision: workspace?.revision ?? null,
      active_cars: hasWorkspaceCars ? [...activeById.values()].reduce((n, cars) => n + cars.length, 0) : null,
      catalog_available: !!workspace?.catalog,
      catalog_views_available: !!workspace?.a9View,
    },
  };
}

/**
 * @param {ReturnType<typeof previewReferenceMetricChange>[]} previews
 */
export function buildRefreshPreviewDocument(previews, meta = {}) {
  const summary = summarizeMultiMetricPreview(previews);
  return {
    mode: 'preview',
    wrote_workspace: false,
    apply_authorized: false,
    generated_at: meta.generated_at ?? new Date().toISOString(),
    denominators: meta.denominators ?? null,
    layers: {
      historical_source_delta: {
        description: 'Retained list dump vs live packed unpack (catalog source freshness).',
        row_count: summary.row_count,
        counts: summary.historical_counts,
      },
      effective_workspace_delta: {
        description: 'Personal workspace catalogViews.a9 (else catalog) vs retained and live.',
        workspace: meta.workspace ?? null,
        status_counts: summary.effective_status_counts,
        workspace_only_divergence_count: meta.workspaceOnlyDivergence?.length ?? null,
      },
    },
    summary,
    previews,
    workspace_only_divergence: meta.workspaceOnlyDivergence ?? [],
  };
}
