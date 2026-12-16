#!/usr/bin/env node
/**
 * Stage F — read-only personal EVO reconciliation audit.
 *
 * Reports, for the latest persisted workspace of one account: revision,
 * fingerprint, EVO cohort, identity mapping coverage, catalog capability /
 * eligibility, gold-max completeness, unlock, owned, equipped, provider
 * selection, calculable EVO Tuned, and unresolved vehicles. Uses the same
 * planner as My Garage Completion (src/evo-reconciliation.js).
 *
 * Never writes. Database runs open a session with default_transaction_read_only,
 * a REPEATABLE READ READ ONLY transaction, verify transaction_read_only = on,
 * and always ROLLBACK. Nothing is applied to the workspace, catalog, or pointers.
 *
 *   node tools/evo-personal-reconciliation-audit.mjs                     # dry run: plan only, no I/O
 *   node tools/evo-personal-reconciliation-audit.mjs --fixture=ws.json [--reference=doc.json|none]
 *   GL_DB_PORT=5556 node tools/evo-personal-reconciliation-audit.mjs --audit --account=<user>
 *   node --env-file=.env tools/evo-personal-reconciliation-audit.mjs --audit \
 *     --account=tw5126 --confirm-readonly-operator-audit                 # operator 5545, read-only
 *
 * --reference=<path>  private normalized EVO reference document (default when present)
 * --reference=db      published EVO catalog releases in the same database (read-only)
 * --reference=none    audit without EVO reference rows
 * --out=<dir>         private report directory (default ~/GarageLedger-Backups/evo-reference/reconciliation-audit)
 * --no-write          print the summary only
 * --schema=<name>     search_path schema (disposable isolated test schemas)
 *
 * Port 5544 (Auction ETL) is always refused. Any port other than 5556 requires
 * both --account and --confirm-readonly-operator-audit.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import pg from 'pg';
import {expandDurableWorkspaceFromClient} from '../server/expand-durable-workspace.mjs';
import {expandDurableWorkspaceState} from '../src/expand-durable-workspace.js';
import {expandCatalogMirror} from '../src/catalog-mirror.js';
import {stableStringify} from '../src/shell-chrome.js';
import {mergeReferences} from '../src/catalog-merge.js';
import {parseEvoReferenceDocument} from '../src/evo-reference.js';
import {EVO_RELEASE_PROVIDER_IDS} from '../src/evo-catalog-release.js';
import {evoReleasePinsForCar} from '../src/evo-reference-index.js';
import {inEvoReconciliationCohort, planEvoReconciliation} from '../src/evo-reconciliation.js';
import {listEvoReleases, loadEvoVehicleRowFromCatalog} from '../server/evo-catalog-store.mjs';
import {
  hasEmbeddedCatalogTrees,
  hasReferencePins,
  isPinsV1,
} from '../src/workspace-reference-pins.js';

export const AUDIT_SCHEMA = 'garageledger-evo-reconciliation-audit-1';
export const DISPOSABLE_DB_PORT = 5556;
export const FORBIDDEN_DB_PORTS = Object.freeze([5544]);
export const DEFAULT_REFERENCE = path.join(
  os.homedir(), 'GarageLedger-Backups', 'evo-reference', 'evo-reference-normalized.json',
);
export const DEFAULT_OUT = path.join(
  os.homedir(), 'GarageLedger-Backups', 'evo-reference', 'reconciliation-audit',
);
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Stage A preview (5556 copy of tw5126, revision 4). Superseded by any fresh run. */
export const HISTORICAL_BASELINE = Object.freeze({
  source: 'Stage A enrichment preview 2026-12-13T06:13Z (disposable 5556 copy, workspace revision 4)',
  historical_flags: 13,
  gold_max_recorded: 0,
  equipped_recorded: 0,
  note: 'Historical only — not current evidence. Compare against this run.',
});

const FLAGS = new Set(['audit', 'confirm-readonly-operator-audit', 'no-write']);
const VALUES = new Set(['fixture', 'account', 'workspace-id', 'reference', 'out', 'port', 'schema']);
const SCHEMA_NAME = /^[a-z_][a-z0-9_]{0,62}$/;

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

/**
 * Validate arguments into an execution plan. Pure: no I/O. Only `audit`
 * connects to a database, and only through the read-only session.
 */
export function resolveAuditPlan(argv, env = {}) {
  const {flags, values} = parseArgs(argv);
  if (flags.has('audit') && values.fixture) throw new Error('Choose --audit or --fixture, not both');
  const action = flags.has('audit') ? 'audit' : values.fixture ? 'fixture' : 'dry-run';
  const reference = values.reference ?? env.GL_EVO_REFERENCE ?? 'default';
  const plan = {
    action,
    reference,
    out: values.out ?? DEFAULT_OUT,
    write: !flags.has('no-write'),
    fixture: values.fixture ?? null,
    db: null,
  };
  if (action !== 'audit') {
    if (reference === 'db') throw new Error('--reference=db requires --audit');
    return plan;
  }

  const port = Number(values.port ?? env.GL_DB_PORT ?? DISPOSABLE_DB_PORT);
  if (!Number.isInteger(port) || port <= 0) throw new Error('Invalid database port');
  if (FORBIDDEN_DB_PORTS.includes(port)) throw new Error(`Refusing database port ${port} (Auction ETL)`);
  const operatorDb = port !== DISPOSABLE_DB_PORT;
  if (operatorDb) {
    if (!values.account) throw new Error(`Port ${port} is not disposable: --account is required`);
    if (!flags.has('confirm-readonly-operator-audit')) {
      throw new Error(`Port ${port} is not disposable: --confirm-readonly-operator-audit is required`);
    }
    if (values['workspace-id']) throw new Error('Operator audits select the workspace by --account only');
  } else if (!values.account && !values['workspace-id']) {
    throw new Error('--audit requires --account or --workspace-id');
  }
  if (values.schema != null && !SCHEMA_NAME.test(values.schema)) throw new Error(`Invalid --schema ${values.schema}`);
  plan.db = {
    host: env.GL_DB_HOST || '127.0.0.1',
    port,
    database: env.GL_DB_NAME || 'garageledger',
    user: env.GL_DB_USER || 'garageledger',
    operatorDb,
    account: values.account ?? null,
    workspaceId: values['workspace-id'] ?? null,
    schema: values.schema ?? null,
  };
  return plan;
}

export function workspaceFingerprint(state) {
  return createHash('sha256').update(stableStringify(state ?? null) ?? 'null').digest('hex');
}

function sha256File(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function readJson(file) {
  const bytes = fs.readFileSync(file);
  return {doc: JSON.parse(bytes), sha256: sha256File(bytes), bytes: bytes.length};
}

/** Reference rows keyed by car id from a normalized EVO reference document. */
export function referenceIndexFromDocument(doc) {
  const parsed = parseEvoReferenceDocument(doc);
  return Object.fromEntries((parsed.vehicles ?? []).map((vehicle) => [vehicle.car_id, vehicle]));
}

function loadDocumentReference(plan) {
  if (plan.reference === 'none') return {index: {}, meta: {source: 'none'}};
  const file = plan.reference === 'default' ? DEFAULT_REFERENCE : path.resolve(plan.reference);
  if (!fs.existsSync(file)) {
    if (plan.reference === 'default') return {index: {}, meta: {source: 'none', note: 'default reference document not found'}};
    throw new Error(`Reference document not found: ${file}`);
  }
  const {doc, sha256, bytes} = readJson(file);
  return {
    index: referenceIndexFromDocument(doc),
    meta: {
      source: 'document',
      name: path.basename(file),
      sha256,
      bytes,
      schema: doc.schema ?? null,
      acquired_at: doc.acquired_at ?? null,
      note: 'Document rows carry no release ids; selections pinned to a published release report release_unavailable.',
    },
  };
}

function workspaceStateFrom(doc) {
  if (Array.isArray(doc?.cars)) return doc;
  if (Array.isArray(doc?.state?.cars)) return doc.state;
  throw new Error('Fixture must be a workspace state ({cars: [...]}) or {state: {...}}');
}

function vehicleReport(row) {
  const {car: _car, ...rest} = row;
  return rest;
}

/** Build the audit report from an already-loaded workspace (no I/O). */
export function buildAuditReport({
  state,
  revision = null,
  updatedAt = null,
  catalog,
  catalogSource,
  referenceIndex,
  referenceMeta,
  target,
  /** Durable raw-row fingerprint for post_check; defaults to fingerprint(state). */
  durableFingerprint = null,
}) {
  const cars = Array.isArray(state?.cars) ? state.cars : [];
  const lookup = (carId) => referenceIndex?.[carId] ?? null;
  const plan = planEvoReconciliation(cars, catalog, {lookup});
  const inactiveCohort = cars.filter((car) => car?.active === false && inEvoReconciliationCohort(car));
  return {
    schema: AUDIT_SCHEMA,
    generated_at: new Date().toISOString(),
    target,
    workspace: {
      revision,
      // post_check compares this to a fresh raw SELECT — must be the durable blob, not expand.
      fingerprint: durableFingerprint ?? workspaceFingerprint(state),
      updated_at: updatedAt,
      car_count: cars.length,
      active_count: cars.filter((car) => car?.active !== false).length,
    },
    catalog_source: catalogSource,
    catalog_vehicles: Object.keys(catalog ?? {}).length,
    reference: {...referenceMeta, loaded_rows: Object.keys(referenceIndex ?? {}).length},
    cohort_ids: plan.rows.map((row) => row.carId),
    inactive_cohort_ids: inactiveCohort.map((car) => car.raw?.carId).filter(Boolean).sort(),
    summary: plan.summary,
    historical_baseline: HISTORICAL_BASELINE,
    vehicles: plan.rows.map(vehicleReport),
    mutations: {
      postgresql: false,
      workspace: false,
      browser_working_copy: false,
      catalog: false,
      evo_reference_pointers: false,
      inferred_parts_persisted: false,
    },
  };
}

async function readOnlySession(plan, fn) {
  const password = process.env.GL_DB_PASSWORD;
  if (!password) throw new Error('GL_DB_PASSWORD required');
  const pool = new pg.Pool({
    host: plan.db.host,
    port: plan.db.port,
    database: plan.db.database,
    user: plan.db.user,
    password,
    max: 1,
    application_name: 'gl-evo-reconciliation-audit',
    options: [
      '-c default_transaction_read_only=on',
      '-c statement_timeout=20000',
      ...(plan.db.schema ? [`-c search_path=${plan.db.schema},public`] : []),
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

async function workspaceIdFor(client, db) {
  if (db.workspaceId) return db.workspaceId;
  const {rows: [table]} = await client.query(`SELECT to_regclass('accounts') IS NOT NULL AS present`);
  if (!table?.present) {
    throw new Error(`Port ${db.port} has no accounts table (local auth mode) — account ${db.account} is not stored here`);
  }
  const {rows} = await client.query('SELECT id FROM accounts WHERE lower(username) = lower($1)', [db.account]);
  if (!rows.length) throw new Error(`Account not found: ${db.account}`);
  return `account:${rows[0].id}`;
}

async function readWorkspace(client, workspaceId) {
  const {rows} = await client.query(
    'SELECT revision::text AS revision, state, updated_at FROM workspaces WHERE id = $1',
    [workspaceId],
  );
  if (!rows.length) throw new Error('Workspace not found for the selected account');
  return rows[0];
}

async function readCatalog(client, state) {
  // Caller must pass an already-expanded state (I4b). Never treat empty pins-only
  // catalog as "missing personal catalog" and substitute the global release set.
  if (state?.catalog && Object.keys(state.catalog).length) {
    return {catalog: state.catalog, source: 'workspace_state'};
  }
  if (isPinsV1(state) || hasReferencePins(state)) {
    throw new Error('pins-v1 workspace expanded to empty catalog; refusing global catalog fallback');
  }
  const {rows} = await client.query(
    `SELECT DISTINCT ON (v.car_id,r.provider) v.*,c.name,r.provider,r.version,r.source_url
     FROM car_versions v JOIN cars c USING(car_id)
     JOIN catalog_releases r ON r.id=v.release_id
     WHERE r.provider <> ALL($1::text[])
     ORDER BY v.car_id,r.provider,r.id DESC`,
    [EVO_RELEASE_PROVIDER_IDS],
  );
  return {catalog: mergeReferences(rows), source: 'postgresql_catalog'};
}

async function readDbReference(client, cars) {
  const releases = await listEvoReleases(client);
  const index = {};
  if (releases.status === 'ok') {
    for (const car of cars.filter(inEvoReconciliationCohort)) {
      const carId = car.raw?.carId;
      if (!carId) continue;
      const loaded = await loadEvoVehicleRowFromCatalog(client, carId, evoReleasePinsForCar(car));
      if (loaded.row) index[carId] = loaded.row;
    }
  }
  return {
    index,
    meta: {
      source: 'postgresql_releases',
      status: releases.status,
      releases: releases.releases.map(({release_id, provider, version}) => ({release_id, provider, version})),
      pointers: releases.pointers.map(({provider, release_id}) => ({provider, release_id})),
    },
  };
}

function shortId(id) {
  return typeof id === 'string' ? id.replace(/^(account:[0-9a-f]{8})[0-9a-f-]+$/i, '$1…') : id;
}

export async function runAudit(plan) {
  if (plan.action === 'dry-run') {
    return {
      action: 'dry-run',
      note: 'No database connection and no files read. Use --fixture=<workspace.json> or --audit.',
      operator_runbook: 'node --env-file=.env tools/evo-personal-reconciliation-audit.mjs --audit --account=tw5126 --confirm-readonly-operator-audit',
      mutations: 'none — this tool never writes',
    };
  }
  if (plan.action === 'fixture') {
    const {doc, sha256} = readJson(path.resolve(plan.fixture));
    const raw = workspaceStateFrom(doc);
    // No DB: legacy/mirror expand normally. Pre-expanded pins exports already carry
    // catalog trees — mirror-expand only. Pins-only fixtures need --audit + registry.
    let state;
    if ((isPinsV1(raw) || hasReferencePins(raw)) && hasEmbeddedCatalogTrees(raw)) {
      state = expandCatalogMirror(raw);
    } else {
      state = await expandDurableWorkspaceState(raw, null);
    }
    const reference = loadDocumentReference(plan);
    return buildAuditReport({
      state,
      revision: doc.revision != null ? String(doc.revision) : null,
      catalog: state.catalog ?? {},
      catalogSource: 'fixture',
      referenceIndex: reference.index,
      referenceMeta: reference.meta,
      durableFingerprint: workspaceFingerprint(raw),
      target: {source: 'fixture', name: path.basename(plan.fixture), sha256},
    });
  }

  const docReference = plan.reference === 'db' ? null : loadDocumentReference(plan);
  const report = await readOnlySession(plan, async (client, guard) => {
    const workspaceId = await workspaceIdFor(client, plan.db);
    const workspace = await readWorkspace(client, workspaceId);
    const durableFingerprint = workspaceFingerprint(workspace.state);
    const state = await expandDurableWorkspaceFromClient(client, workspace.state);
    const cars = Array.isArray(state?.cars) ? state.cars : [];
    const {catalog, source} = await readCatalog(client, state);
    const reference = docReference ?? await readDbReference(client, cars);
    const built = buildAuditReport({
      state,
      revision: workspace.revision,
      updatedAt: workspace.updated_at,
      catalog,
      catalogSource: source,
      referenceIndex: reference.index,
      referenceMeta: reference.meta,
      durableFingerprint,
      target: {
        source: 'postgresql',
        port: plan.db.port,
        operator_db: plan.db.operatorDb,
        account: plan.db.account,
        workspace_id: shortId(workspaceId),
      },
    });
    return {...built, read_only: {...guard, isolation: 'repeatable read', ended_with: 'ROLLBACK'}, workspaceId};
  });

  const post = await readOnlySession(plan, async (client) => readWorkspace(client, report.workspaceId));
  const postFingerprint = workspaceFingerprint(post.state);
  const {workspaceId: _workspaceId, ...rest} = report;
  return {
    ...rest,
    post_check: {
      revision: post.revision,
      fingerprint: postFingerprint,
      unchanged: post.revision === report.workspace.revision && postFingerprint === report.workspace.fingerprint,
    },
  };
}

export function writePrivateReport(dir, report) {
  const resolved = path.resolve(dir);
  if (resolved.startsWith(REPO_ROOT + path.sep) && !resolved.includes(`${path.sep}private${path.sep}`)) {
    throw new Error('Refusing to write audit reports into the public tree');
  }
  fs.mkdirSync(resolved, {recursive: true, mode: 0o700});
  const stamp = report.generated_at.replace(/[:.]/g, '-');
  const body = `${JSON.stringify(report, null, 2)}\n`;
  const files = [path.join(resolved, `reconciliation-audit-${stamp}.json`), path.join(resolved, 'reconciliation-audit-latest.json')];
  for (const file of files) {
    fs.writeFileSync(file, body, {mode: 0o600});
    fs.chmodSync(file, 0o600);
  }
  return files[0];
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  try {
    const plan = resolveAuditPlan(process.argv.slice(2), process.env);
    const report = await runAudit(plan);
    if (plan.action === 'dry-run') {
      console.log(JSON.stringify(report, null, 2));
    } else {
      const outFile = plan.write ? writePrivateReport(plan.out, report) : null;
      console.log(JSON.stringify({
        ok: true,
        out_file: outFile,
        target: report.target,
        read_only: report.read_only ?? null,
        workspace: report.workspace,
        post_check: report.post_check ?? null,
        catalog_source: report.catalog_source,
        reference: report.reference,
        summary: report.summary,
        mutations: report.mutations,
      }, null, 2));
    }
  } catch (error) {
    console.error(`evo-personal-reconciliation-audit: ${error.message}`);
    process.exitCode = 1;
  }
}
