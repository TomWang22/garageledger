#!/usr/bin/env node
/**
 * Stage G — read-only EVO release recovery snapshot and restore comparison.
 *
 * A snapshot records, for one PostgreSQL database: account → workspace
 * ownership, every workspace revision + fingerprint, every saved personal
 * `evo_configuration` (reference selection pointer, equipped components,
 * active mode), versioned EVO catalog releases with recomputed SHA-256, the
 * runtime pointers and their event log, pin metadata (which saved selections
 * pin which retained release), and a recovery check per configuration that
 * mirrors the runtime loader (pinned release served / unavailable / component
 * ids present in the served release).
 *
 * Never writes to PostgreSQL. Sessions use default_transaction_read_only, a
 * REPEATABLE READ READ ONLY transaction, assert transaction_read_only = on,
 * and always ROLLBACK. A second session re-reads workspace digests.
 *
 *   node tools/evo-release-recovery.mjs                                    # dry run, no I/O
 *   GL_DB_PORT=5556 node tools/evo-release-recovery.mjs --snapshot --out=<dir> [--database=db] [--schema=s]
 *   GL_DB_PORT=5556 node tools/evo-release-recovery.mjs --compare --baseline=<dir> --database=gl_restore_rehearsal_x
 *
 * Port 5544 (Auction ETL) is always refused. Snapshots of any port other than
 * 5556 need --confirm-readonly-operator-db; --compare runs on 5556 only.
 * Output stays outside the public repository tree (files 0600).
 */
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import pg from 'pg';
import {EVO_SOURCE_CATEGORIES} from '../src/evo-reference.js';
import {
  EVO_RELEASE_KIND,
  EVO_RELEASE_VEHICLE_MISSING,
  evoReleaseContentBytes,
  evoReleasePinsFromSelection,
  releaseProviderForSource,
  sourceForReleaseProvider,
} from '../src/evo-catalog-release.js';
import {EVO_CONFIGURATION_SCHEMA_VERSION} from '../src/evo-configuration.js';
import {loadEvoVehicleRowFromCatalog, readEvoReleaseVehicles, sha256Hex} from '../server/evo-catalog-store.mjs';
import {workspaceFingerprint} from './evo-personal-reconciliation-audit.mjs';

export const RECOVERY_SCHEMA = 'garageledger-evo-release-recovery-1';
export const DISPOSABLE_DB_PORT = 5556;
export const FORBIDDEN_DB_PORTS = Object.freeze([5544]);
export const REHEARSAL_DATABASE_PREFIX = 'gl_restore_rehearsal_';
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const IDENTIFIER = /^[a-z_][a-z0-9_]{0,62}$/;
const ACCOUNT_WORKSPACE = /^account:([0-9a-f-]{36})$/i;

/** Every recovery status, in report order. */
export const RECOVERY_STATUSES = Object.freeze([
  'recoverable',
  'recoverable_incomplete',
  'standard_mode',
  'provider_unselected',
  'pointer_inactive',
  'catalog_not_migrated',
  'release_unavailable',
  'release_vehicle_missing',
  'component_missing',
]);

const FLAGS = new Set(['snapshot', 'compare', 'confirm-readonly-operator-db', 'no-release-content']);
const VALUES = new Set(['out', 'baseline', 'port', 'database', 'schema']);

function parseArgs(argv) {
  const flags = new Set();
  const values = {};
  for (const arg of argv) {
    const match = /^--([a-z0-9-]+)(?:=(.*))?$/.exec(arg);
    if (!match) throw new Error(`Unrecognized argument: ${arg}`);
    const [, name, value] = match;
    if (value === undefined) {
      if (!FLAGS.has(name)) throw new Error(`Unknown flag --${name}`);
      flags.add(name);
    } else {
      if (!VALUES.has(name)) throw new Error(`Unknown option --${name}`);
      values[name] = value;
    }
  }
  return {flags, values};
}

/** Validate arguments into an execution plan. Pure: no I/O. */
export function resolveRecoveryPlan(argv, env = {}) {
  const {flags, values} = parseArgs(argv);
  if (flags.has('snapshot') && flags.has('compare')) throw new Error('Choose --snapshot or --compare, not both');
  const action = flags.has('snapshot') ? 'snapshot' : flags.has('compare') ? 'compare' : 'dry-run';
  const plan = {
    action,
    out: values.out ?? null,
    baseline: values.baseline ?? null,
    releaseContent: !flags.has('no-release-content'),
    db: null,
  };
  if (action === 'dry-run') return plan;
  if (action === 'compare' && !plan.baseline) throw new Error('--compare requires --baseline=<snapshot dir or file>');

  const port = Number(values.port ?? env.GL_DB_PORT ?? DISPOSABLE_DB_PORT);
  if (!Number.isInteger(port) || port <= 0) throw new Error('Invalid database port');
  if (FORBIDDEN_DB_PORTS.includes(port)) throw new Error(`Refusing database port ${port} (Auction ETL)`);
  const operatorDb = port !== DISPOSABLE_DB_PORT;
  if (operatorDb && action === 'compare') throw new Error(`--compare runs on disposable port ${DISPOSABLE_DB_PORT} only`);
  if (operatorDb && !flags.has('confirm-readonly-operator-db')) {
    throw new Error(`Port ${port} is not disposable: --confirm-readonly-operator-db is required`);
  }
  const database = values.database ?? env.GL_DB_NAME ?? 'garageledger';
  if (!IDENTIFIER.test(database)) throw new Error(`Invalid --database ${database}`);
  if (values.schema != null && !IDENTIFIER.test(values.schema)) throw new Error(`Invalid --schema ${values.schema}`);
  plan.db = {
    host: env.GL_DB_HOST || '127.0.0.1',
    port,
    database,
    user: env.GL_DB_USER || 'garageledger',
    schema: values.schema ?? null,
    operatorDb,
  };
  return plan;
}

function hasSavedConfiguration(car) {
  return car?.evo_configuration?.schema === EVO_CONFIGURATION_SCHEMA_VERSION;
}

/** Personal EVO configuration pointers in one workspace state (no inference, no raw payload). */
export function evoConfigurationInventory(workspaceId, state) {
  const cars = Array.isArray(state?.cars) ? state.cars : [];
  const rows = [];
  for (const car of cars) {
    if (!hasSavedConfiguration(car)) continue;
    const config = car.evo_configuration;
    const selection = config.reference_selection ?? null;
    rows.push({
      workspace_id: workspaceId,
      car_id: car.raw?.carId ?? config.car_id ?? null,
      active_mode: config.active_mode ?? null,
      incomplete: config.incomplete ?? null,
      unlock: config.unlock ?? null,
      provider: selection?.provider ?? null,
      mode: selection?.mode ?? null,
      release_id: selection?.release_id == null || selection.release_id === '' ? null : String(selection.release_id),
      version: selection?.version ?? null,
      equipped: Object.fromEntries(EVO_SOURCE_CATEGORIES.map((category) => [category, config.equipped?.[category] ?? null])),
      ownership_recorded: EVO_SOURCE_CATEGORIES.reduce(
        (n, category) => n + Object.keys(config.ownership?.[category] ?? {}).length,
        0,
      ),
      bytes: Buffer.byteLength(JSON.stringify(config)),
    });
  }
  return rows.sort((a, b) => String(a.car_id).localeCompare(String(b.car_id)));
}

/** Which retained releases the saved selections pin, and whether each still resolves. */
export function pinMetadata(configurations, catalog) {
  const releases = new Map((catalog?.releases ?? []).map((release) => [release.release_id, release]));
  const pinned = new Map();
  let unpinned = 0;
  let withoutProvider = 0;
  for (const row of configurations) {
    if (row.provider !== 'asec' && row.provider !== 'a9garage') {
      withoutProvider += 1;
      continue;
    }
    if (row.release_id == null) {
      unpinned += 1;
      continue;
    }
    const provider = releaseProviderForSource(row.provider);
    const key = `${provider}:${row.release_id}`;
    const entry = pinned.get(key) ?? {provider, release_id: row.release_id, references: 0, versions: new Set()};
    entry.references += 1;
    if (row.version != null) entry.versions.add(row.version);
    pinned.set(key, entry);
  }
  const rows = [...pinned.values()].map((entry) => {
    const release = releases.get(entry.release_id) ?? null;
    const exists = release != null && release.provider === entry.provider;
    return {
      provider: entry.provider,
      release_id: entry.release_id,
      references: entry.references,
      exists,
      provider_mismatch: release != null && release.provider !== entry.provider,
      release_version: exists ? release.version : null,
      selection_versions: [...entry.versions].sort(),
      version_matches: exists ? [...entry.versions].every((version) => version === release.version) : null,
      sha256_verified: exists ? release.sha256_verified === true : null,
    };
  }).sort((a, b) => `${a.provider}:${a.release_id}`.localeCompare(`${b.provider}:${b.release_id}`));
  const pointers = Object.fromEntries((catalog?.pointers ?? []).map((pointer) => [pointer.provider, pointer.release_id]));
  return {
    catalog_status: catalog?.status ?? 'not_migrated',
    pinned: rows,
    unpinned_selections: unpinned,
    selections_without_provider: withoutProvider,
    pointers,
    pointer_activated: Object.keys(pointers).length > 0,
    retained_releases: releases.size,
    all_pins_resolvable: rows.every((row) => row.exists),
  };
}

/**
 * Recovery status of one saved configuration given what the runtime loader
 * serves for it (`loaded` = loadEvoVehicleRowFromCatalog result, or null when
 * the catalog is not migrated). Pure.
 */
export function recoveryCheck(config, loaded) {
  const base = {
    workspace_id: config.workspace_id,
    car_id: config.car_id,
    provider: config.provider,
    release_id: config.release_id,
    served_release_id: null,
    missing_components: [],
    unknown_slots: [],
  };
  if (config.active_mode !== 'evo') return {...base, status: 'standard_mode'};
  if (config.provider !== 'asec' && config.provider !== 'a9garage') return {...base, status: 'provider_unselected'};
  if (!loaded || loaded.status === 'not_migrated') return {...base, status: 'catalog_not_migrated'};
  const unavailable = loaded.row?.unavailable?.[config.provider];
  if (unavailable) {
    return {...base, status: unavailable.reason === EVO_RELEASE_VEHICLE_MISSING ? 'release_vehicle_missing' : 'release_unavailable'};
  }
  const bundle = loaded.row?.bundles?.[config.provider] ?? null;
  if (!bundle) return {...base, status: config.release_id ? 'release_unavailable' : 'pointer_inactive'};
  const served = bundle.acquisition?.release_id ?? null;
  if (config.release_id && served !== config.release_id) return {...base, served_release_id: served, status: 'release_unavailable'};
  const missing = [];
  const unknown = [];
  for (const category of EVO_SOURCE_CATEGORIES) {
    const id = config.equipped?.[category];
    if (id == null || id === '') unknown.push(category);
    else if (!(bundle.parts?.[category] ?? []).some((part) => part.id === id)) missing.push(`${category}:${id}`);
  }
  const status = missing.length ? 'component_missing' : unknown.length ? 'recoverable_incomplete' : 'recoverable';
  return {...base, served_release_id: served, missing_components: missing, unknown_slots: unknown, status};
}

export function summarizeRecoveryChecks(rows) {
  const summary = Object.fromEntries(RECOVERY_STATUSES.map((status) => [status, 0]));
  for (const row of rows) summary[row.status] += 1;
  return summary;
}

function shortId(id) {
  return typeof id === 'string' ? id.replace(/^(account:[0-9a-f]{8})[0-9a-f-]+$/i, '$1…') : id;
}

/** Account ↔ workspace ownership and per-account EVO pointer counts. Pure. */
export function isolationSummary(accounts, workspaces, configurations) {
  const accountIds = new Set((accounts.rows ?? []).map((row) => row.account_id));
  const accountWorkspaces = workspaces.filter((ws) => ACCOUNT_WORKSPACE.test(ws.id));
  const orphans = accountWorkspaces.filter((ws) => !accountIds.has(ACCOUNT_WORKSPACE.exec(ws.id)[1].toLowerCase()));
  const byWorkspace = new Map();
  for (const row of configurations) byWorkspace.set(row.workspace_id, (byWorkspace.get(row.workspace_id) ?? 0) + 1);
  return {
    accounts: accountIds.size,
    account_workspaces: accountWorkspaces.length,
    legacy_workspaces: workspaces.length - accountWorkspaces.length,
    orphan_account_workspaces: orphans.map((ws) => shortId(ws.id)),
    by_account: (accounts.rows ?? []).map((row) => ({
      username: row.username,
      workspace_id: shortId(row.workspace_id),
      has_workspace: row.has_workspace,
      evo_configurations: byWorkspace.get(row.workspace_id) ?? 0,
    })),
    ok: orphans.length === 0,
  };
}

async function readOnlySession(db, fn) {
  const password = process.env.GL_DB_PASSWORD;
  if (!password) throw new Error('GL_DB_PASSWORD required');
  const pool = new pg.Pool({
    host: db.host,
    port: db.port,
    database: db.database,
    user: db.user,
    password,
    max: 1,
    application_name: 'gl-evo-release-recovery',
    options: [
      '-c default_transaction_read_only=on',
      '-c statement_timeout=60000',
      ...(db.schema ? [`-c search_path=${db.schema},public`] : []),
    ].join(' '),
  });
  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const {rows: [guard]} = await client.query(
      `SELECT current_setting('transaction_read_only') AS tx, current_setting('default_transaction_read_only') AS session`,
    );
    if (guard?.tx !== 'on' || guard?.session !== 'on') throw new Error('Read-only session could not be established');
    try {
      return await fn(client, {transaction_read_only: guard.tx, default_transaction_read_only: guard.session});
    } finally {
      await client.query('ROLLBACK');
    }
  } finally {
    client.release();
    await pool.end();
  }
}

async function relationsPresent(client) {
  const {rows: [row]} = await client.query(
    `SELECT to_regclass(quote_ident(current_schema()) || '.workspaces') IS NOT NULL AS workspaces,
            to_regclass(quote_ident(current_schema()) || '.accounts') IS NOT NULL AS accounts,
            to_regclass(quote_ident(current_schema()) || '.schema_migrations') IS NOT NULL AS migrations,
            to_regclass(quote_ident(current_schema()) || '.evo_reference_pointers') IS NOT NULL AS evo_catalog`,
  );
  return row;
}

async function workspaceDigests(client) {
  const {rows} = await client.query(
    `SELECT id, revision::text AS revision, md5(state::text) AS state_md5 FROM workspaces ORDER BY id`,
  );
  return rows;
}

async function readCatalog(client, present, {releaseContent}) {
  if (!present.evo_catalog) return {catalog: {status: 'not_migrated', releases: [], pointers: [], pointer_events: []}, contents: []};
  const {rows: releases} = await client.query(
    `SELECT id::text AS release_id, provider, version, sha256, imported_at, provenance
     FROM catalog_releases WHERE kind = $1 ORDER BY provider, id`,
    [EVO_RELEASE_KIND],
  );
  const {rows: pointers} = await client.query(
    `SELECT provider, release_id::text AS release_id, previous_release_id::text AS previous_release_id,
            activated_at, activated_by, note
     FROM evo_reference_pointers ORDER BY provider`,
  );
  const {rows: events} = await client.query(
    `SELECT id::text AS id, provider, action, from_release_id::text AS from_release_id,
            to_release_id::text AS to_release_id, actor, note, recorded_at
     FROM evo_reference_pointer_events ORDER BY id`,
  );
  const contents = [];
  const out = [];
  for (const release of releases) {
    const vehicles = await readEvoReleaseVehicles(client, release.release_id);
    const content = evoReleaseContentBytes({
      provider: release.provider,
      source_provider: sourceForReleaseProvider(release.provider),
      acquired_at: release.provenance?.acquired_at ?? release.version,
      vehicles,
    });
    const recomputed = sha256Hex(content);
    const partCount = vehicles.reduce(
      (n, vehicle) => n + EVO_SOURCE_CATEGORIES.reduce((m, category) => m + (vehicle.parts?.[category]?.length ?? 0), 0),
      0,
    );
    out.push({
      release_id: release.release_id,
      provider: release.provider,
      version: release.version,
      sha256: release.sha256,
      recomputed_sha256: recomputed,
      sha256_verified: recomputed === release.sha256,
      imported_at: release.imported_at,
      vehicle_count: vehicles.length,
      part_count: partCount,
      car_ids: vehicles.map((vehicle) => vehicle.car_id),
      content_bytes: Buffer.byteLength(content),
      provenance: release.provenance,
    });
    if (releaseContent) contents.push({file: `${release.provider}-${release.release_id}.json`, content});
  }
  return {catalog: {status: 'ok', releases: out, pointers, pointer_events: events}, contents};
}

async function readSnapshot(client, guard, plan) {
  const present = await relationsPresent(client);
  if (!present.workspaces) throw new Error('No workspaces table in the target database/schema');
  const migrations = present.migrations
    ? (await client.query('SELECT filename FROM schema_migrations ORDER BY filename')).rows.map((row) => row.filename)
    : [];
  const accountRows = present.accounts
    ? (await client.query(
      `SELECT a.id::text AS account_id, a.username::text AS username, 'account:' || a.id::text AS workspace_id,
              EXISTS (SELECT 1 FROM workspaces w WHERE w.id = 'account:' || a.id::text) AS has_workspace
       FROM accounts a ORDER BY a.username`,
    )).rows
    : [];
  const accounts = {status: present.accounts ? 'ok' : 'not_migrated', rows: accountRows};

  const digests = new Map((await workspaceDigests(client)).map((row) => [row.id, row]));
  const {rows: states} = await client.query('SELECT id, revision::text AS revision, state, updated_at FROM workspaces ORDER BY id');
  const workspaces = [];
  const configurations = [];
  for (const row of states) {
    const inventory = evoConfigurationInventory(row.id, row.state);
    configurations.push(...inventory);
    workspaces.push({
      id: row.id,
      revision: row.revision,
      fingerprint: workspaceFingerprint(row.state),
      state_md5: digests.get(row.id)?.state_md5 ?? null,
      bytes: Buffer.byteLength(JSON.stringify(row.state ?? null)),
      car_count: Array.isArray(row.state?.cars) ? row.state.cars.length : 0,
      evo_configurations: inventory.length,
      evo_configuration_bytes: inventory.reduce((n, config) => n + config.bytes, 0),
      updated_at: row.updated_at,
    });
  }

  const {catalog, contents} = await readCatalog(client, present, plan);
  const checks = [];
  for (const config of configurations) {
    const loaded = present.evo_catalog && config.active_mode === 'evo' && config.car_id
      && (config.provider === 'asec' || config.provider === 'a9garage')
      ? await loadEvoVehicleRowFromCatalog(client, config.car_id, evoReleasePinsFromSelection(config))
      : null;
    checks.push(recoveryCheck(config, loaded));
  }

  return {
    snapshot: {
      schema: RECOVERY_SCHEMA,
      generated_at: new Date().toISOString(),
      target: {
        port: plan.db.port,
        database: plan.db.database,
        schema: plan.db.schema,
        operator_db: plan.db.operatorDb,
      },
      read_only: {...guard, isolation: 'repeatable read', ended_with: 'ROLLBACK'},
      migrations,
      accounts,
      workspaces,
      evo_configurations: configurations,
      catalog,
      pins: pinMetadata(configurations, catalog),
      recovery_checks: {summary: summarizeRecoveryChecks(checks), rows: checks},
      isolation: isolationSummary(accounts, workspaces, configurations),
      mutations: {
        postgresql: false,
        workspace: false,
        catalog: false,
        evo_reference_pointers: false,
      },
    },
    contents,
  };
}

/** Take a snapshot in one read-only session, then re-read workspace digests in a second. */
export async function takeRecoverySnapshot(plan) {
  const {snapshot, contents} = await readOnlySession(plan.db, (client, guard) => readSnapshot(client, guard, plan));
  const after = await readOnlySession(plan.db, (client) => workspaceDigests(client));
  const before = snapshot.workspaces.map(({id, revision, state_md5}) => ({id, revision, state_md5}));
  snapshot.post_check = {
    workspaces: after.length,
    unchanged: JSON.stringify(before) === JSON.stringify(after),
  };
  return {snapshot, contents};
}

function indexBy(rows, key) {
  return new Map((rows ?? []).map((row) => [key(row), row]));
}

function pick(row, fields) {
  return row == null ? null : JSON.stringify(Object.fromEntries(fields.map((field) => [field, row[field] ?? null])));
}

const COMPARED_SECTIONS = Object.freeze([
  {section: 'accounts', rows: (s) => s.accounts?.rows, key: (r) => r.account_id, fields: ['username', 'workspace_id', 'has_workspace']},
  {section: 'workspaces', rows: (s) => s.workspaces, key: (r) => r.id, fields: ['revision', 'fingerprint', 'state_md5']},
  {
    section: 'evo_configurations',
    rows: (s) => s.evo_configurations,
    key: (r) => `${r.workspace_id}|${r.car_id}`,
    fields: ['active_mode', 'incomplete', 'unlock', 'provider', 'mode', 'release_id', 'version', 'equipped', 'ownership_recorded'],
  },
  {
    section: 'catalog.releases',
    rows: (s) => s.catalog?.releases,
    key: (r) => r.release_id,
    fields: ['provider', 'version', 'sha256', 'recomputed_sha256', 'vehicle_count', 'part_count'],
  },
  {section: 'catalog.pointers', rows: (s) => s.catalog?.pointers, key: (r) => r.provider, fields: ['release_id', 'previous_release_id']},
  {
    section: 'catalog.pointer_events',
    rows: (s) => s.catalog?.pointer_events,
    key: (r) => r.id,
    fields: ['provider', 'action', 'from_release_id', 'to_release_id'],
  },
  {
    section: 'pins',
    rows: (s) => s.pins?.pinned,
    key: (r) => `${r.provider}:${r.release_id}`,
    fields: ['references', 'exists', 'provider_mismatch', 'release_version', 'version_matches'],
  },
  {
    section: 'recovery_checks',
    rows: (s) => s.recovery_checks?.rows,
    key: (r) => `${r.workspace_id}|${r.car_id}`,
    fields: ['status', 'served_release_id', 'missing_components', 'unknown_slots'],
  },
]);

/** Compare a restored snapshot against its baseline. Pure. */
export function compareSnapshots(baseline, actual) {
  const differences = [];
  const compared = {};
  for (const {section, rows, key, fields} of COMPARED_SECTIONS) {
    const a = indexBy(rows(baseline), key);
    const b = indexBy(rows(actual), key);
    compared[section] = a.size;
    for (const id of new Set([...a.keys(), ...b.keys()])) {
      const left = pick(a.get(id), fields);
      const right = pick(b.get(id), fields);
      if (left !== right) differences.push({section, key: shortId(id), baseline: left, actual: right});
    }
  }
  if ((baseline.catalog?.status ?? null) !== (actual.catalog?.status ?? null)) {
    differences.push({section: 'catalog.status', key: '-', baseline: baseline.catalog?.status, actual: actual.catalog?.status});
  }
  for (const release of actual.catalog?.releases ?? []) {
    if (!release.sha256_verified) {
      differences.push({section: 'catalog.release_integrity', key: release.release_id, baseline: release.sha256, actual: release.recomputed_sha256});
    }
  }
  return {ok: differences.length === 0, compared, differences};
}

function assertPrivateDir(dir) {
  const resolved = path.resolve(dir);
  if (resolved === REPO_ROOT || (resolved.startsWith(REPO_ROOT + path.sep) && !resolved.includes(`${path.sep}private${path.sep}`))) {
    throw new Error('Refusing to write recovery snapshots into the public tree');
  }
  return resolved;
}

function writePrivateFile(file, body) {
  fs.writeFileSync(file, body, {mode: 0o600});
  fs.chmodSync(file, 0o600);
}

export function writeRecoverySnapshot(dir, {snapshot, contents = []}, name = 'snapshot.json') {
  const resolved = assertPrivateDir(dir);
  fs.mkdirSync(resolved, {recursive: true, mode: 0o700});
  writePrivateFile(path.join(resolved, name), `${JSON.stringify(snapshot, null, 2)}\n`);
  if (contents.length) {
    const releases = path.join(resolved, 'releases');
    fs.mkdirSync(releases, {recursive: true, mode: 0o700});
    for (const {file, content} of contents) writePrivateFile(path.join(releases, file), content);
  }
  return path.join(resolved, name);
}

export function readBaseline(location) {
  const file = fs.statSync(location).isDirectory() ? path.join(location, 'snapshot.json') : location;
  const snapshot = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (snapshot.schema !== RECOVERY_SCHEMA) throw new Error(`Unsupported baseline schema ${snapshot.schema}`);
  return snapshot;
}

/** Re-hash exported release content files against the baseline snapshot. */
export function verifyReleaseContentFiles(dir, snapshot) {
  const results = [];
  for (const release of snapshot.catalog?.releases ?? []) {
    const file = path.join(dir, 'releases', `${release.provider}-${release.release_id}.json`);
    const present = fs.existsSync(file);
    const sha = present ? createHash('sha256').update(fs.readFileSync(file)).digest('hex') : null;
    results.push({release_id: release.release_id, provider: release.provider, present, ok: sha === release.sha256});
  }
  return results;
}

export function snapshotSummary(snapshot) {
  return {
    target: snapshot.target,
    read_only: snapshot.read_only,
    post_check: snapshot.post_check ?? null,
    migrations: snapshot.migrations,
    accounts: snapshot.accounts.rows.length,
    workspaces: snapshot.workspaces.length,
    evo_configurations: snapshot.evo_configurations.length,
    catalog: {
      status: snapshot.catalog.status,
      releases: snapshot.catalog.releases.map(({release_id, provider, version, sha256_verified, vehicle_count, part_count}) => ({
        release_id, provider, version, sha256_verified, vehicle_count, part_count,
      })),
      pointer_activated: snapshot.pins.pointer_activated,
    },
    pins: {
      pinned: snapshot.pins.pinned.length,
      unpinned_selections: snapshot.pins.unpinned_selections,
      all_pins_resolvable: snapshot.pins.all_pins_resolvable,
    },
    recovery_checks: snapshot.recovery_checks.summary,
    isolation: {...snapshot.isolation, by_account: snapshot.isolation.by_account.length},
    mutations: snapshot.mutations,
  };
}

export async function runRecovery(plan) {
  if (plan.action === 'dry-run') {
    return {
      action: 'dry-run',
      note: 'No database connection. Use --snapshot --out=<dir> or --compare --baseline=<dir>.',
      mutations: 'none — this tool never writes to PostgreSQL',
    };
  }
  const taken = await takeRecoverySnapshot(plan);
  if (plan.action === 'snapshot') {
    const file = plan.out ? writeRecoverySnapshot(plan.out, plan.releaseContent ? taken : {snapshot: taken.snapshot}) : null;
    return {action: 'snapshot', out_file: file, ...snapshotSummary(taken.snapshot)};
  }
  const baseline = readBaseline(plan.baseline);
  const comparison = compareSnapshots(baseline, taken.snapshot);
  const result = {
    action: 'compare',
    baseline: {generated_at: baseline.generated_at, target: baseline.target},
    actual: snapshotSummary(taken.snapshot),
    ...comparison,
  };
  if (plan.out) {
    writeRecoverySnapshot(plan.out, {snapshot: taken.snapshot});
    const resolved = assertPrivateDir(plan.out);
    writePrivateFile(path.join(resolved, 'comparison.json'), `${JSON.stringify(result, null, 2)}\n`);
  }
  return result;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  try {
    const plan = resolveRecoveryPlan(process.argv.slice(2), process.env);
    const result = await runRecovery(plan);
    console.log(JSON.stringify(result, null, 2));
    if (result.action === 'compare' && !result.ok) process.exitCode = 1;
    if (result.action === 'snapshot' && result.post_check && !result.post_check.unchanged) process.exitCode = 1;
  } catch (error) {
    console.error(`evo-release-recovery: ${error.message}`);
    process.exitCode = 1;
  }
}
