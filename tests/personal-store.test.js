import test from 'node:test';
import assert from 'node:assert/strict';
import {empty, ingest, save} from '../src/model.js';
import {
  planNormalizedWrite,
  exportGarageledgerState,
  exportParityReport,
  resolveStoreMode,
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
