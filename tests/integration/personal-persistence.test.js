import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import test, {before} from 'node:test';
import pg from 'pg';
import {inventoryCompatible, recordBlueprintInventory} from '../../src/blueprint-inventory.js';
import {compatibleQuickCandidate} from '../../src/collection-display.js';
import {candidateFields, parseCard} from '../../src/display-capture.js';
import {empty, ingest, save, updateBlueprintInventory} from '../../src/model.js';
import {withTenant} from '../../server/tenant-db.mjs';
import {
  upsertNormalizedGarage,
  loadNormalizedDump,
  exportGarageledgerState,
  exportParityReport,
  deletePersonalData,
  readPersonalState,
  savePersonalState,
  backfillWorkspace,
} from '../../server/personal-store.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const password = process.env.GL_DB_PASSWORD;
const port = Number(process.env.GL_DB_PORT);
if (port !== 5556) throw new Error(`personal persistence requires GL_DB_PORT=5556; got ${process.env.GL_DB_PORT || 'unset'}`);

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

before(async () => {
  const p = pool();
  try {
    await applyMigrations(p);
  } finally {
    await p.end();
  }
});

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

for (const mode of ['jsonb', 'dual', 'normalized']) {
  test(`blueprint-only account workspace save/reload (${mode}) preserves the wallet and compatible evidence`, async () => {
    const p = pool();
    const owner = `account:${randomUUID()}`;
    const read = () => withTenant(p, owner, client => readPersonalState(client, owner, mode));
    const storedCandidates = () => withTenant(p, owner, async client => (await client.query(
      `SELECT c.id, c.status, c.target_revision, c.recorded_at
       FROM acquisition_candidates c JOIN owned_vehicles v ON v.id = c.vehicle_id
       JOIN personal_garages g ON g.id = v.garage_id WHERE g.owner_key = $1 ORDER BY c.id`, [owner],
    )).rows);
    const storedObservations = () => withTenant(p, owner, async client => (await client.query(
      `SELECT o.*, o.recorded_at::text AS recorded_at FROM metric_observations o JOIN configuration_revisions r ON r.id = o.revision_id
       JOIN owned_vehicles v ON v.id = r.vehicle_id JOIN personal_garages g ON g.id = v.garage_id
       WHERE g.owner_key = $1 AND o.value IS NOT NULL ORDER BY o.id`, [owner],
    )).rows);
    try {
      const state = richState();
      const lotus = state.cars[0];
      const id = lotus.raw.carId;
      delete lotus.current.recorded; // Legacy observations can lack a supplied timestamp.
      lotus.current.metricRecorded = {rank: '2026-12-01T00:00:00.123456Z'};
      state.catalogViews = {asec: {[id]: {release_id: 'fixture:1'}}};
      state.catalog[id] = {release_id: 'merged:other'};
      lotus.configurationConfirmation = {kind: 'user_confirmed_stock'};
      lotus.quickCandidate.profile = 0;
      // Reconciled inputs can carry the same source, values and kind in multiple fields.
      lotus.importCandidate = {...lotus.quickCandidate, revision: null};
      lotus.acquisitionCandidate = {...lotus.importCandidate};
      lotus.displayCapture = {
        revision: lotus.revision, captured_at: '2026-12-11T00:00:00.000Z',
        parsed: parseCard('TOP SPEED (MPH) 100 101 ACCELERATION 20 21 HANDLING 30 31 NITRO 40 41'),
      };
      await savePersonalState(p, owner, 0, state, mode);
      if (mode === 'dual') {
        // Existing rows have an untagged candidate and a pre-wallet idempotency key.
        await withTenant(p, owner, client => client.query(
          `UPDATE acquisition_candidates c SET legacy_payload = c.legacy_payload->'candidate',
               idempotency_key = 'pre-wallet-key'
           FROM owned_vehicles v JOIN personal_garages g ON g.id = v.garage_id
           WHERE c.vehicle_id = v.id AND g.owner_key = $1 AND c.legacy_payload->>'field' = 'quickCandidate'`, [owner],
        ));
      }
      const baseline = await read();
      const candidates = mode !== 'jsonb' ? await storedCandidates() : [];
      const observations = mode !== 'jsonb' ? await storedObservations() : [];
      const edited = updateBlueprintInventory(baseline.state, id, {balance: 0, keyOwned: false});
      const index = edited.cars.findIndex(c => c.raw.carId === id);
      await savePersonalState(p, owner, baseline.revision, edited, mode);
      await assert.rejects(savePersonalState(p, owner, baseline.revision, baseline.state, mode),
        {code: 'REVISION_CONFLICT'});

      const account = await read();
      assert.equal(account.revision, '2');
      const restored = ingest(empty(), account.state);
      const car = restored.cars.find(c => c.raw.carId === id);
      assert.deepEqual(car.blueprintInventory, edited.cars[index].blueprintInventory);
      assert.equal(inventoryCompatible(car), true);
      assert.equal(Object.hasOwn(restored.cars.find(c => c.raw.carId !== id), 'blueprintInventory'), false);
      assert.deepEqual(car.configurationConfirmation, lotus.configurationConfirmation);
      assert.equal(car.revision, lotus.revision);
      assert.deepEqual(car.current, baseline.state.cars[index].current);
      assert.deepEqual(compatibleQuickCandidate(car, restored.catalogViews?.asec), lotus.quickCandidate);
      assert.deepEqual(car.importCandidate, lotus.importCandidate);
      assert.deepEqual(car.acquisitionCandidate, lotus.acquisitionCandidate);
      assert.deepEqual(candidateFields(car), candidateFields(lotus));
      if (mode !== 'jsonb') {
        assert.deepEqual(await storedObservations(), observations);
        assert.deepEqual(await storedCandidates(), candidates);
      }
    } finally {
      try { await withTenant(p, owner, client => deletePersonalData(client, owner)); }
      finally { await p.end(); }
    }
  });
}

test('switching from JSONB to normalized cannot hide a wallet behind an absent or older projection', async () => {
  const p = pool();
  const owner = `account:${randomUUID()}`;
  const read = () => withTenant(p, owner, client => readPersonalState(client, owner, 'normalized'));
  try {
    const state = richState();
    state.cars[0] = recordBlueprintInventory(state.cars[0], {balance: 0});
    await savePersonalState(p, owner, 0, state, 'jsonb');
    let loaded = await read();
    assert.equal(loaded.revision, '1');
    assert.equal(loaded.store, 'jsonb');
    assert.deepEqual(loaded.state, state);

    await savePersonalState(p, owner, loaded.revision, loaded.state, 'normalized');
    assert.equal((await read()).store, 'normalized');
    // Simulate a pre-wallet relational projection: same revision but no guarantees
    // about wallet context, candidate slots, or selected-policy releases.
    await withTenant(p, owner, client => client.query(
      `UPDATE personal_garages SET legacy_payload = '{"schema":"garageledger-1"}' WHERE owner_key = $1`, [owner],
    ));
    loaded = await read();
    assert.equal(loaded.store, 'jsonb');
    assert.deepEqual(loaded.state, state);
    state.cars[0] = recordBlueprintInventory(state.cars[0], {balance: 14});
    await savePersonalState(p, owner, 2, state, 'jsonb');
    loaded = await read();
    assert.equal(loaded.revision, '3');
    assert.equal(loaded.store, 'jsonb');
    assert.deepEqual(loaded.state, state);
  } finally {
    try { await withTenant(p, owner, client => deletePersonalData(client, owner)); }
    finally { await p.end(); }
  }
});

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
