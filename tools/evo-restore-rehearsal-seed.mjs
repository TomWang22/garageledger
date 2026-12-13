#!/usr/bin/env node
/**
 * Stage G restore rehearsal only: seed one synthetic account whose saved EVO
 * configurations pin the EVO releases published into a disposable rehearsal
 * database, so pin metadata and component recovery checks have every outcome
 * to exercise. Then verify a recovery snapshot reports the expected statuses.
 *
 * Writes are refused unless the target is port 5556 AND the database name
 * starts with gl_restore_rehearsal_ AND --confirm-disposable is given. Never
 * touches evo_reference_pointers, catalog rows, or any existing workspace.
 *
 *   GL_DB_PORT=5556 node tools/evo-restore-rehearsal-seed.mjs --seed --database=gl_restore_rehearsal_x --confirm-disposable
 *   node tools/evo-restore-rehearsal-seed.mjs --verify --snapshot=<dir>/snapshot.json --expect=<seed.json>
 */
import fs from 'node:fs';
import path from 'node:path';
import {randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import pg from 'pg';
import {EVO_SOURCE_CATEGORIES} from '../src/evo-reference.js';
import {EVO_RELEASE_KIND} from '../src/evo-catalog-release.js';
import {
  createEvoConfiguration,
  evoConfigurationPersistencePayload,
  setActiveMode,
  setEquipped,
  setReferenceSelection,
} from '../src/evo-configuration.js';
import {readEvoReleaseVehicles} from '../server/evo-catalog-store.mjs';
import {DISPOSABLE_DB_PORT, REHEARSAL_DATABASE_PREFIX} from './evo-release-recovery.mjs';

const MISSING_RELEASE_ID = '999999999';
const MISSING_PART_ID = 'stage_g_missing_component';
const DATABASE = /^[a-z_][a-z0-9_]{0,62}$/;

function parseArgs(argv) {
  const flags = new Set();
  const values = {};
  for (const arg of argv) {
    const match = /^--([a-z0-9-]+)(?:=(.*))?$/.exec(arg);
    if (!match) throw new Error(`Unrecognized argument: ${arg}`);
    if (match[2] === undefined) flags.add(match[1]);
    else values[match[1]] = match[2];
  }
  for (const flag of flags) {
    if (!['seed', 'verify', 'confirm-disposable'].includes(flag)) throw new Error(`Unknown flag --${flag}`);
  }
  for (const name of Object.keys(values)) {
    if (!['database', 'port', 'snapshot', 'expect', 'out'].includes(name)) throw new Error(`Unknown option --${name}`);
  }
  return {flags, values};
}

/** Validate arguments. Pure. */
export function resolveSeedPlan(argv, env = {}) {
  const {flags, values} = parseArgs(argv);
  if (flags.has('seed') === flags.has('verify')) throw new Error('Choose exactly one of --seed or --verify');
  if (flags.has('verify')) {
    if (!values.snapshot || !values.expect) throw new Error('--verify requires --snapshot and --expect');
    return {action: 'verify', snapshot: values.snapshot, expect: values.expect};
  }
  const port = Number(values.port ?? env.GL_DB_PORT ?? 0);
  if (port !== DISPOSABLE_DB_PORT) throw new Error(`Rehearsal seeding runs on port ${DISPOSABLE_DB_PORT} only (got ${port || 'unset'})`);
  const database = values.database ?? '';
  if (!DATABASE.test(database) || !database.startsWith(REHEARSAL_DATABASE_PREFIX)) {
    throw new Error(`--database must be a disposable ${REHEARSAL_DATABASE_PREFIX}* database`);
  }
  if (!flags.has('confirm-disposable')) throw new Error('--seed requires --confirm-disposable');
  return {
    action: 'seed',
    out: values.out ?? null,
    db: {host: env.GL_DB_HOST || '127.0.0.1', port, database, user: env.GL_DB_USER || 'garageledger'},
  };
}

function stockOf(vehicle, category) {
  const parts = vehicle.parts?.[category] ?? [];
  return (parts.find((part) => part.stock) ?? parts[0])?.id ?? null;
}

function configuration(vehicle, {provider, releaseId, version, equipped}) {
  let config = createEvoConfiguration({carId: vehicle.car_id, catalogCapability: true, historicalRawEvo: true});
  config = setReferenceSelection(config, {
    provider,
    mode: `${provider}_only`,
    car_id: vehicle.car_id,
    version,
    release_id: releaseId,
  });
  for (const category of EVO_SOURCE_CATEGORIES) config = setEquipped(config, category, equipped[category] ?? null);
  return evoConfigurationPersistencePayload(setActiveMode(config, 'evo'));
}

/**
 * Synthetic cars covering every pin/component outcome. `releases` maps
 * provider → {release_id, version, vehicles}. Pure.
 */
export function rehearsalCars({asec, a9garage}) {
  const vehicles = asec.vehicles;
  if (vehicles.length < 5) throw new Error('Rehearsal needs an asec-evo release with at least 5 vehicles');
  const stock = (vehicle) => Object.fromEntries(EVO_SOURCE_CATEGORIES.map((category) => [category, stockOf(vehicle, category)]));
  const pinned = {provider: 'asec', releaseId: asec.release_id, version: asec.version};
  const plan = [
    {vehicle: vehicles[0], expect: 'recoverable', options: {...pinned, equipped: stock(vehicles[0])}},
    {vehicle: vehicles[1], expect: 'recoverable_incomplete', options: {...pinned, equipped: {...stock(vehicles[1]), engine: null}}},
    {vehicle: vehicles[2], expect: 'component_missing', options: {...pinned, equipped: {...stock(vehicles[2]), engine: MISSING_PART_ID}}},
    {vehicle: vehicles[3], expect: 'release_unavailable', options: {...pinned, releaseId: MISSING_RELEASE_ID, equipped: stock(vehicles[3])}},
    {vehicle: vehicles[4], expect: 'pointer_inactive', options: {...pinned, releaseId: null, equipped: stock(vehicles[4])}},
    {
      vehicle: vehicles[0],
      carId: 'stage-g-rehearsal-not-in-release',
      expect: 'release_vehicle_missing',
      options: {...pinned, equipped: stock(vehicles[0])},
    },
  ];
  if (a9garage) {
    plan.push({
      vehicle: vehicles[0],
      carId: `${vehicles[0].car_id}-stage-g-cross-provider`,
      expect: 'release_unavailable',
      options: {...pinned, releaseId: a9garage.release_id, equipped: stock(vehicles[0])},
    });
  }
  return plan.map(({vehicle, carId, expect, options}) => {
    const evo = configuration(vehicle, options);
    const id = carId ?? vehicle.car_id;
    return {
      expect,
      car: {
        active: true,
        raw: {carId: id, car: `Stage G rehearsal ${id}`, evo: true, locked: false, star: 1, upgStar: 0},
        parts: {},
        evo_configuration: {...evo, car_id: id},
      },
    };
  });
}

async function latestRelease(client, provider) {
  const {rows: [release]} = await client.query(
    `SELECT id::text AS release_id, version FROM catalog_releases WHERE kind = $1 AND provider = $2 ORDER BY id DESC LIMIT 1`,
    [EVO_RELEASE_KIND, provider],
  );
  if (!release) return null;
  return {...release, vehicles: await readEvoReleaseVehicles(client, release.release_id)};
}

export async function seedRehearsal(plan) {
  const password = process.env.GL_DB_PASSWORD;
  if (!password) throw new Error('GL_DB_PASSWORD required');
  const pool = new pg.Pool({...plan.db, password, max: 1, application_name: 'gl-evo-restore-rehearsal-seed'});
  const client = await pool.connect();
  try {
    const {rows: [db]} = await client.query('SELECT current_database() AS name, inet_server_port() AS port');
    if (!db.name.startsWith(REHEARSAL_DATABASE_PREFIX)) throw new Error(`Connected to ${db.name}, not a rehearsal database`);
    const {rows: [present]} = await client.query(
      `SELECT to_regclass('accounts') IS NOT NULL AS accounts, to_regclass('evo_reference_pointers') IS NOT NULL AS evo`,
    );
    if (!present.accounts || !present.evo) throw new Error('Rehearsal database needs accounts (005) and EVO publication (006)');
    const asec = await latestRelease(client, 'asec-evo');
    if (!asec) throw new Error('Publish an asec-evo release into the rehearsal database first');
    const a9garage = await latestRelease(client, 'a9garage-evo');
    const cars = rehearsalCars({asec, a9garage});
    const username = `stage_g_rehearsal_${randomBytes(4).toString('hex')}`;
    await client.query('BEGIN');
    try {
      const {rows: [account]} = await client.query(
        `INSERT INTO accounts (username, password_hash) VALUES ($1, 'synthetic-not-a-hash') RETURNING id::text AS id`,
        [username],
      );
      const workspaceId = `account:${account.id}`;
      const state = {schema: 'garageledger-1', imports: [], catalog: {}, cars: cars.map((entry) => entry.car)};
      await client.query('INSERT INTO workspaces (id, revision, state) VALUES ($1, 1, $2::jsonb)', [workspaceId, JSON.stringify(state)]);
      await client.query('COMMIT');
      const seeded = {
        database: db.name,
        port: Number(db.port),
        username,
        workspace_id: workspaceId,
        releases: {asec: asec.release_id, a9garage: a9garage?.release_id ?? null},
        expected: Object.fromEntries(cars.map((entry) => [entry.car.raw.carId, entry.expect])),
        pointer_changed: false,
      };
      if (plan.out) fs.writeFileSync(plan.out, `${JSON.stringify(seeded, null, 2)}\n`, {mode: 0o600});
      return seeded;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    }
  } finally {
    client.release();
    await pool.end();
  }
}

/** Compare a recovery snapshot's checks for the seeded workspace with the expected statuses. Pure. */
export function verifyRehearsalChecks(snapshot, seeded) {
  const rows = (snapshot.recovery_checks?.rows ?? []).filter((row) => row.workspace_id === seeded.workspace_id);
  const actual = Object.fromEntries(rows.map((row) => [row.car_id, row.status]));
  const mismatches = Object.entries(seeded.expected)
    .filter(([carId, status]) => actual[carId] !== status)
    .map(([carId, status]) => ({car_id: carId, expected: status, actual: actual[carId] ?? null}));
  return {ok: mismatches.length === 0, checked: Object.keys(seeded.expected).length, actual, mismatches};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  try {
    const plan = resolveSeedPlan(process.argv.slice(2), process.env);
    if (plan.action === 'seed') {
      console.log(JSON.stringify(await seedRehearsal(plan), null, 2));
    } else {
      const snapshot = JSON.parse(fs.readFileSync(plan.snapshot, 'utf8'));
      const seeded = JSON.parse(fs.readFileSync(plan.expect, 'utf8'));
      const result = verifyRehearsalChecks(snapshot, seeded);
      console.log(JSON.stringify(result, null, 2));
      if (!result.ok) process.exitCode = 1;
    }
  } catch (error) {
    console.error(`evo-restore-rehearsal-seed: ${error.message}`);
    process.exitCode = 1;
  }
}
