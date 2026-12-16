import test from 'node:test';
import assert from 'node:assert/strict';
import {empty, ingest, save} from '../src/model.js';
import {
  planNormalizedWrite,
  exportGarageledgerState,
  exportParityReport,
  resolveStoreMode,
  metricRowsFromObservation,
  vehicleSyncKey,
} from '../server/personal-store.mjs';

function sampleState() {
  let state = ingest(empty(), {
    a9garage_export: 1,
    cars: [
      {carId: 'lotus-e-r9', car: 'Lotus E-R9', locked: false, star: 3, upgStar: 1, evo: false, oc: false, noEip: false},
      {carId: 'camaro', car: 'Camaro', locked: false, star: 2, upgStar: 0, evo: true, oc: false, noEip: true},
    ],
  });
  state = save(state, 'lotus-e-r9', {
    rank: 2500, top_speed_mph: 220, acceleration: 80, handling: 48, nitro: 30,
    stars: 3, class: 'B', maxStars: 6,
  }, true);
  state.cars[0].quickCandidate = {
    profile: 1,
    missing: {},
    stats: {rank: 2600, top_speed_mph: 221, acceleration: 81, handling: 49, nitro: 31},
    kind: 'calculated_candidate',
    source: 'quick_config',
    revision: state.cars[0].revision,
    release: 'asec:test',
    recorded: '2026-12-09T00:00:00.000Z',
  };
  state.cars[0].extraFutureField = {keep: true};
  return state;
}

test('resolveStoreMode defaults and validates', () => {
  assert.equal(resolveStoreMode({}), 'dual');
  assert.equal(resolveStoreMode({GL_PERSONAL_STORE: 'jsonb'}), 'jsonb');
  assert.throws(() => resolveStoreMode({GL_PERSONAL_STORE: 'memory'}));
});

test('planNormalizedWrite preserves observations and unsupported fields', () => {
  const plan = planNormalizedWrite('local', sampleState());
  assert.equal(plan.vehicles.length, 2);
  const lotus = plan.vehicles.find((v) => v.car_id === 'lotus-e-r9');
  assert.equal(lotus.status, 'verified');
  assert.ok(lotus.revisions.some((r) => r.is_active));
  assert.ok(lotus.candidates.length >= 1);
  assert.ok(plan.unsupported.some((u) => u.field === 'extraFutureField'));
  assert.equal(lotus.legacy_payload.extraFutureField.keep, true);
});

test('planNormalizedWrite / exportGarageledgerState preserve pins + overlays', () => {
  const original = sampleState();
  original.workspace_storage = 'pins-v1';
  original.reference_pins = {
    asec: {release_id: '1', sha256: 'a'.repeat(64), provider: 'asec'},
    a9: {release_id: '2', sha256: 'b'.repeat(64), provider: 'a9garage'},
    merged_policy: {id: 'merged_strict', version: 1},
  };
  original.catalog_overlays = {
    'lotus-e-r9': {
      base_provider: 'a9garage',
      base_sha256: 'c'.repeat(64),
      provenance: {kind: 'manual_correction', surgical: {stars: 5, metric: 'nitro', oldValue: 1, newValue: 2}},
      engine: 'catalog-overlays-v1',
    },
  };
  original.meta = {policy: 'merged_strict'};
  const plan = planNormalizedWrite('local', original);
  assert.equal(plan.legacy_payload.workspace_storage, 'pins-v1');
  assert.equal(plan.legacy_payload.reference_pins.asec.release_id, '1');
  assert.equal(plan.legacy_payload.catalog_overlays['lotus-e-r9'].engine, 'catalog-overlays-v1');
  assert.equal(plan.legacy_payload.meta.policy, 'merged_strict');
  const restored = exportGarageledgerState({
    imports: plan.imports,
    catalog_cache: plan.catalog_cache,
    legacy_payload: plan.legacy_payload,
    vehicles: plan.vehicles.map((v, i) => ({
      id: `v${i}`,
      ...v,
      revisions: v.revisions.map((r) => ({
        ...r,
        observations: [],
        observation_status: r.observation?.status || 'missing',
      })),
      candidates: [],
    })),
  });
  assert.equal(restored.workspace_storage, 'pins-v1');
  assert.equal(restored.reference_pins.a9.provider, 'a9garage');
  assert.equal(restored.catalog_overlays['lotus-e-r9'].base_provider, 'a9garage');
  assert.equal(restored.meta.policy, 'merged_strict');
});

test('export parity round-trip for supported fields', () => {
  const original = sampleState();
  const plan = planNormalizedWrite('local', original);
  const dump = {
    imports: plan.imports,
    catalog_cache: plan.catalog_cache,
    vehicles: plan.vehicles.map((v, i) => ({
      id: `v${i}`,
      ...v,
      revisions: v.revisions.map((r) => ({
        ...r,
        observations: r.observation?.data
          ? ['rank', 'top_speed_mph', 'acceleration', 'handling', 'nitro'].map((m) => ({
            metric: m,
            value: r.observation.data[m],
            recorded_at: r.observation.data.recorded,
            source_detail: r.observation.data.source,
            confirmation_status: r.observation.status === 'verified' ? 'verified' : 'draft',
          }))
          : [],
        observation_status: r.observation?.status,
      })),
    })),
  };
  const restored = exportGarageledgerState(dump);
  const report = exportParityReport(original, restored);
  assert.equal(report.ok, true, report.issues.join('; '));
});

test('unresolved identity survives planning without fabricating catalog id', () => {
  const state = empty();
  state.cars.push({
    raw: {carId: 'temp-unknown', car: 'Unknown Car', locked: false, star: 1, upgStar: 0, evo: false, oc: false},
    revision: 0,
    current: null,
    status: 'missing',
    history: [],
    class: null,
    maxStars: null,
    build: 'Unknown',
    parts: {},
    evoParts: {},
    active: true,
    identityProvisional: true,
  });
  const plan = planNormalizedWrite('local', state);
  assert.equal(plan.vehicles[0].identity_status, 'provisional');
  assert.equal(plan.vehicles[0].car_id, 'temp-unknown');
});

test('mixed provenance candidates stay non-verified in plan', () => {
  const state = sampleState();
  state.cars[0].importCandidate = {
    stats: {rank: 1, top_speed_mph: 1, acceleration: 1, handling: 1, nitro: 1},
    kind: 'tracker_displayed_value',
    source: 'json_import',
    revision: state.cars[0].revision,
  };
  const plan = planNormalizedWrite('local', state);
  const lotus = plan.vehicles.find((v) => v.car_id === 'lotus-e-r9');
  assert.ok(lotus.candidates.some((c) => c.kind === 'tracker_displayed_value'));
  assert.equal(lotus.status, 'verified');
});

test('metricRowsFromObservation keeps independent provenance per metric', () => {
  const rows = metricRowsFromObservation({
    status: 'draft',
    data: {
      rank: 1, top_speed_mph: 2, acceleration: 3, handling: 4, nitro: 5,
      metricSources: {
        rank: {kind: 'manual_observation'},
        top_speed_mph: {kind: 'game_screenshot_observation'},
        acceleration: {kind: 'tracker_displayed_value'},
        handling: {kind: 'calculated_candidate'},
        nitro: {kind: 'published_reference'},
      },
      metricConfirmations: {rank: 'verified', nitro: 'candidate'},
    },
  });
  assert.equal(rows.find((r) => r.metric === 'rank').provenance_kind, 'manual_observation');
  assert.equal(rows.find((r) => r.metric === 'top_speed_mph').provenance_kind, 'game_screenshot_observation');
  assert.equal(rows.find((r) => r.metric === 'handling').provenance_kind, 'calculated_candidate');
  assert.equal(rows.find((r) => r.metric === 'rank').confirmation_status, 'verified');
  assert.equal(rows.find((r) => r.metric === 'nitro').confirmation_status, 'candidate');
});

test('vehicleSyncKey is stable for named unresolved vehicles', () => {
  const a = vehicleSyncKey({raw: {car: 'No Id Car'}});
  const b = vehicleSyncKey({display_name: 'No Id Car'});
  assert.equal(a, b);
  assert.match(a, /^unresolved:/);
});
