import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import pg from 'pg';
import {empty, ingest, save} from '../../src/model.js';
import {
  upsertNormalizedGarage,
  loadNormalizedDump,
  exportGarageledgerState,
  exportParityReport,
  savePersonalState,
  backfillWorkspace,
} from '../../server/personal-store.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const password = process.env.GL_DB_PASSWORD;
const port = Number(process.env.GL_DB_PORT || 5545);

function pool() {
  if (!password) throw new Error('GL_DB_PASSWORD is required for integration tests');
  return new pg.Pool({
    host: '127.0.0.1',
    port,
    database: 'garageledger',
    user: 'garageledger',
    password,
  });
}

async function applyMigrations(client) {
  await client.query(readFileSync(join(root, 'db/001.sql'), 'utf8'));
  await client.query(readFileSync(join(root, 'db/002_personal_normalized.sql'), 'utf8'));
  await client.query(readFileSync(join(root, 'db/003_persistence_hardening.sql'), 'utf8'));
}

function richState() {
  let state = ingest(empty(), {
    a9garage_export: 1,
    cars: [
      {carId: 'persist-lotus', car: 'Persist Lotus', locked: false, star: 4, upgStar: 2, evo: false, oc: false, noEip: false},
      {carId: 'persist-evo', car: 'Persist EVO', locked: false, star: 2, upgStar: 1, evo: true, oc: false, noEip: false},
    ],
  });
  state = save(state, 'persist-lotus', {
    rank: 3000, top_speed_mph: 225.5, acceleration: 82.1, handling: 55.2, nitro: 40.3,
    stars: 4, maxStars: 6, class: 'B',
  }, true);
  state.cars[0].parts = {top_speed: {stage: [1, 2], epic: [1]}};
  state.cars[0].quickCandidate = {
    stats: {rank: 3100, top_speed_mph: 226, acceleration: 83, handling: 56, nitro: 41},
    kind: 'calculated_candidate',
    source: 'quick_config',
    revision: state.cars[0].revision,
    release: 'fixture:1',
  };
  return state;
}

test('additive migrations create personal tables without dropping workspaces', async () => {
  const p = pool();
  const client = await p.connect();
  try {
    await applyMigrations(client);
    const {rows} = await client.query(`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema='public' AND table_name = ANY($1::text[])
      ORDER BY table_name
    `, [[
      'workspaces', 'personal_garages', 'owned_vehicles', 'configuration_revisions',
      'metric_observations', 'upgrade_slot_states', 'acquisition_candidates',
      'evidence_records', 'reference_release_links', 'personal_migration_runs',
    ]]);
    assert.ok(rows.find((r) => r.table_name === 'workspaces'));
    assert.equal(rows.length, 10);
  } finally {
    client.release();
    await p.end();
  }
});

test('workspace backfill is idempotent and preserves observations', async () => {
  const p = pool();
  const client = await p.connect();
  const owner = 'integration-backfill';
  try {
    await applyMigrations(client);
    const state = richState();
    await client.query(`DELETE FROM workspaces WHERE id=$1`, [owner]);
    await client.query(`DELETE FROM personal_garages WHERE owner_key=$1`, [owner]);
    await client.query(
      `INSERT INTO workspaces(id,revision,state) VALUES($1,3,$2::jsonb)`,
      [owner, JSON.stringify(state)],
    );

    const dry = await backfillWorkspace(client, owner, {dryRun: true});
    assert.equal(dry.status, 'succeeded');
    assert.equal(dry.report.vehicleCount, 2);

    const first = await backfillWorkspace(client, owner, {dryRun: false});
    assert.equal(first.status, 'succeeded');
    assert.equal(first.report.parity.ok, true, first.report.parity.issues.join('; '));

    const second = await backfillWorkspace(client, owner, {dryRun: false});
    assert.equal(second.status, 'succeeded');
    assert.equal(second.report.result.vehicleCount, 2);

    const dump = await loadNormalizedDump(client, owner);
    const lotus = dump.vehicles.find((v) => v.car_id === 'persist-lotus');
    assert.equal(lotus.status, 'verified');
    const active = lotus.revisions.find((r) => r.is_active);
    assert.ok(active);
    assert.ok(active.observations.some((o) => o.metric === 'rank' && Number(o.value) === 3000));
    assert.ok(lotus.candidates.length >= 1);

    const evo = dump.vehicles.find((v) => v.car_id === 'persist-evo');
    assert.equal(evo.evo, true);
  } finally {
    client.release();
    await p.end();
  }
});

test('atomic dual-write rolls back normalized changes on revision conflict', async () => {
  const p = pool();
  const owner = 'integration-dual';
  try {
    const client = await p.connect();
    try {
      await applyMigrations(client);
      await client.query(`DELETE FROM workspaces WHERE id=$1`, [owner]);
      await client.query(`DELETE FROM personal_garages WHERE owner_key=$1`, [owner]);
    } finally {
      client.release();
    }

    const state = richState();
    const first = await savePersonalState(p, owner, 0, state, 'dual');
    assert.equal(first.revision, '1');
    assert.equal(first.normalized.vehicleCount, 2);

    await assert.rejects(
      () => savePersonalState(p, owner, 0, state, 'dual'),
      (e) => e.code === 'REVISION_CONFLICT',
    );

    const client2 = await p.connect();
    try {
      const {rows: [g]} = await client2.query(`SELECT revision FROM personal_garages WHERE owner_key=$1`, [owner]);
      assert.equal(Number(g.revision), 1);
      const {rows: [w]} = await client2.query(`SELECT revision FROM workspaces WHERE id=$1`, [owner]);
      assert.equal(Number(w.revision), 1);
    } finally {
      client2.release();
    }
  } finally {
    await p.end();
  }
});

test('referential integrity and stale candidate revision fields', async () => {
  const p = pool();
  const client = await p.connect();
  const owner = 'integration-integrity';
  try {
    await applyMigrations(client);
    await client.query(`DELETE FROM personal_garages WHERE owner_key=$1`, [owner]);
    const state = richState();
    await upsertNormalizedGarage(client, owner, state, 5);
    const dump = await loadNormalizedDump(client, owner);
    const restored = exportGarageledgerState(dump);
    const parity = exportParityReport(state, restored);
    assert.equal(parity.ok, true, parity.issues.join('; '));

    await assert.rejects(async () => {
      await client.query(
        `INSERT INTO metric_observations(revision_id, metric, value, provenance_kind, confirmation_status)
         VALUES ('00000000-0000-0000-0000-000000000099','rank',1,'manual_observation','verified')`,
      );
    });

    const lotus = dump.vehicles.find((v) => v.car_id === 'persist-lotus');
    const cand = lotus.candidates[0];
    assert.equal(cand.target_revision, state.cars.find((c) => c.raw.carId === 'persist-lotus').revision);
  } finally {
    client.release();
    await p.end();
  }
});

test('unresolved identities and unknown slot states persist', async () => {
  const p = pool();
  const client = await p.connect();
  const owner = 'integration-unresolved';
  try {
    await applyMigrations(client);
    await client.query(`DELETE FROM personal_garages WHERE owner_key=$1`, [owner]);
    const state = empty();
    state.cars.push({
      raw: {carId: 'mystery-1', car: 'Mystery', locked: false, star: 1, upgStar: 0, evo: false, oc: false},
      revision: 0,
      current: null,
      status: 'missing',
      history: [],
      class: null,
      maxStars: null,
      build: 'Unknown',
      parts: {handling: null},
      evoParts: {},
      active: true,
      identityProvisional: true,
    });
    const result = await upsertNormalizedGarage(client, owner, state, 1);
    assert.equal(result.vehicleCount, 1);
    const dump = await loadNormalizedDump(client, owner);
    assert.equal(dump.vehicles[0].identity_status, 'provisional');
  } finally {
    client.release();
    await p.end();
  }
});

test('incremental sync preserves stable vehicle UUIDs and soft-removes', async () => {
  const p = pool();
  const client = await p.connect();
  const owner = 'integration-stable-ids';
  try {
    await applyMigrations(client);
    await client.query(`DELETE FROM personal_garages WHERE owner_key=$1`, [owner]);
    const state = richState();
    const first = await upsertNormalizedGarage(client, owner, state, 1);
    const lotusId = first.stableIds.vehicles['persist-lotus'];
    assert.ok(lotusId);

    // Modify only EVO car name; lotus must keep UUID + created_at.
    state.cars.find((c) => c.raw.carId === 'persist-evo').raw.car = 'Persist EVO Renamed';
    const second = await upsertNormalizedGarage(client, owner, state, 2);
    assert.equal(second.stableIds.vehicles['persist-lotus'], lotusId);
    assert.equal(second.stableIds.createdAtPreserved >= 2, true);

    // Remove evo from plan → soft remove, lotus intact.
    state.cars = state.cars.filter((c) => c.raw.carId === 'persist-lotus');
    const third = await upsertNormalizedGarage(client, owner, state, 3);
    assert.equal(third.softRemoved, 1);
    assert.equal(third.stableIds.vehicles['persist-lotus'], lotusId);
    const dump = await loadNormalizedDump(client, owner);
    assert.equal(dump.vehicles.length, 1);
    assert.equal(dump.vehicles[0].car_id, 'persist-lotus');
    const {rows: soft} = await client.query(
      `SELECT sync_key, removed_at IS NOT NULL AS removed FROM owned_vehicles WHERE garage_id=$1`,
      [dump.id],
    );
    assert.ok(soft.some((r) => r.sync_key === 'persist-evo' && r.removed));
  } finally {
    client.release();
    await p.end();
  }
});

test('mixed metric provenance is stored independently', async () => {
  const p = pool();
  const client = await p.connect();
  const owner = 'integration-mixed-provenance';
  try {
    await applyMigrations(client);
    await client.query(`DELETE FROM personal_garages WHERE owner_key=$1`, [owner]);
    let state = ingest(empty(), {
      a9garage_export: 1,
      cars: [{carId: 'mix-1', car: 'Mix', locked: false, star: 3, upgStar: 1, evo: false, oc: false}],
    });
    state = save(state, 'mix-1', {
      rank: 2000, top_speed_mph: 210, acceleration: 80, handling: 50, nitro: 40,
      stars: 3, class: 'B',
    }, true);
    state.cars[0].current.metricSources = {
      rank: {kind: 'manual_observation', detail: 'manual in-game'},
      top_speed_mph: {kind: 'game_screenshot_observation', detail: 'ocr'},
      acceleration: {kind: 'tracker_displayed_value', detail: 'a9garage'},
      handling: {kind: 'calculated_candidate', detail: 'quick-config'},
      nitro: {kind: 'manual_observation', detail: 'manual in-game'},
    };
    state.cars[0].current.metricConfirmations = {
      rank: 'verified',
      top_speed_mph: 'draft',
      acceleration: 'candidate',
      handling: 'candidate',
      nitro: 'verified',
    };
    await upsertNormalizedGarage(client, owner, state, 1);
    const dump = await loadNormalizedDump(client, owner);
    const obs = dump.vehicles[0].revisions.find((r) => r.is_active).observations;
    const byMetric = Object.fromEntries(obs.map((o) => [o.metric, o]));
    assert.equal(byMetric.rank.provenance_kind, 'manual_observation');
    assert.equal(byMetric.top_speed_mph.provenance_kind, 'game_screenshot_observation');
    assert.equal(byMetric.acceleration.provenance_kind, 'tracker_displayed_value');
    assert.equal(byMetric.handling.confirmation_status, 'candidate');
    assert.equal(byMetric.nitro.confirmation_status, 'verified');
  } finally {
    client.release();
    await p.end();
  }
});
