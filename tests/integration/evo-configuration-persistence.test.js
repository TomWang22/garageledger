/**
 * Disposable PG 5556: Stage B EVO configuration payload round-trip in workspace JSON.
 * Rolls back — never mutates tw5126 personal enrichment or publishes EVO catalogs.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import pg from 'pg';
import {
  createEvoConfiguration,
  setEquipped,
  setActiveMode,
  setReferenceSelection,
  evoConfigurationPersistencePayload,
  parseEvoConfiguration,
  serializeEvoConfiguration,
} from '../../src/evo-configuration.js';

const password = process.env.GL_DB_PASSWORD;
const port = Number(process.env.GL_DB_PORT || 0);

test('EVO configuration serializes and round-trips in disposable workspace state', async (t) => {
  if (!password || port !== 5556) {
    t.skip('Requires GL_DB_PASSWORD and GL_DB_PORT=5556');
    return;
  }

  let config = createEvoConfiguration({
    carId: 'ford-shelby-gt350r',
    catalogCapability: true,
    historicalRawEvo: true,
  });
  config = setReferenceSelection(config, {
    provider: 'asec',
    mode: 'asec_only',
    car_id: 'ford-shelby-gt350r',
    version: 'fixture-v1',
    release_id: 'test-release',
  });
  config = setActiveMode(config, 'evo');
  for (const [category, id] of Object.entries({
    engine: 'engine_stock',
    drivetrain: 'drivetrain_stock',
    nitroSys: 'nitroSys_stock',
    nitroGainSys: 'nitroGainSys_stock',
    specialPack: 'specialPack_stock',
  })) {
    config = setEquipped(config, category, id);
  }
  const payload = evoConfigurationPersistencePayload(config);
  assert.equal(payload.historical_raw_evo, true);
  assert.equal(payload.active_mode, 'evo');

  const pool = new pg.Pool({
    host: process.env.GL_DB_HOST || '127.0.0.1',
    port,
    database: process.env.GL_DB_NAME || 'garageledger',
    user: process.env.GL_DB_USER || 'garageledger',
    password,
  });
  const client = await pool.connect();
  const workspaceId = `stage-b-evo-config-${Date.now()}`;
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO workspaces(id, revision, state)
       VALUES($1, 1, $2::jsonb)`,
      [workspaceId, JSON.stringify({
        schema: 'garageledger-1',
        cars: [{
          raw: {carId: 'ford-shelby-gt350r', evo: true},
          evoParts: {},
          evo_configuration: payload,
        }],
      })],
    );
    const {rows} = await client.query(
      `SELECT state->'cars'->0->'raw'->>'evo' AS raw_evo,
              state->'cars'->0->'evo_configuration' AS evo_configuration,
              state->'cars'->0->'evoParts' AS evo_parts
       FROM workspaces WHERE id=$1`,
      [workspaceId],
    );
    assert.equal(rows[0].raw_evo, 'true');
    assert.deepEqual(rows[0].evo_parts, {});
    const stored = rows[0].evo_configuration;
    assert.equal(stored.schema, payload.schema);
    assert.equal(stored.reference_selection.provider, 'asec');
    const reparsed = parseEvoConfiguration(serializeEvoConfiguration({
      ...stored,
      legacy: {evo_supported: true, evoParts: {}, note: 'historical only; never infers ownership or equipped components'},
      inference_policy: config.inference_policy,
    }));
    assert.equal(reparsed.car_id, 'ford-shelby-gt350r');
    await client.query('ROLLBACK');
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* ignore */ }
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
});
