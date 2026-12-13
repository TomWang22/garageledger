#!/usr/bin/env node
/**
 * Stage E: publish versioned EVO reference catalog releases (asec-evo /
 * a9garage-evo) from the private normalized document.
 *
 * Default is a dry run: fingerprints, provenance and payload sizes only — no
 * database connection. Writes require explicit flags and target disposable PG
 * 5556 unless --operator-db is also given. Auction ETL 5544 is always refused.
 * Publication never moves the runtime pointer; --activate / --rollback /
 * --deactivate are separate, explicitly confirmed actions.
 *
 *   node tools/evo-catalog-publish.mjs                                   # dry run
 *   GL_DB_PORT=5556 node tools/evo-catalog-publish.mjs --publish --confirm-publish --attest-reuse [--schema=gl_evo_x]
 *   node tools/evo-catalog-publish.mjs --list [--schema=...]
 *   node tools/evo-catalog-publish.mjs --activate --provider=asec --release-id=12 --confirm-activate
 *   node tools/evo-catalog-publish.mjs --rollback --provider=asec [--release-id=11] --confirm-activate
 *   node tools/evo-catalog-publish.mjs --deactivate --provider=asec                 # preview (read-only)
 *   node tools/evo-catalog-publish.mjs --deactivate --provider=asec --confirm-deactivate
 *
 * Deactivate clears only the runtime default pointer. It does not erase saved
 * personal reference_selection pins or delete immutable catalog releases.
 *
 * Raw provider JSON and the normalized payload stay off-repo; this tool only
 * reads them and writes catalog rows.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import pg from 'pg';
import {
  EVO_SOURCE_PROVIDERS,
  buildEvoReleases,
  evoReleaseContentBytes,
  evoReleaseRows,
  releaseProviderForSource,
  sourceForReleaseProvider,
} from '../src/evo-catalog-release.js';
import {
  activateEvoRelease,
  deactivateEvoRelease,
  evoReleaseSha256,
  listEvoReleases,
  publishEvoReleases,
  rollbackEvoRelease,
  sha256Hex,
} from '../server/evo-catalog-store.mjs';

export const DISPOSABLE_DB_PORT = 5556;
export const OPERATOR_DB_PORT = 5545;
export const FORBIDDEN_DB_PORTS = Object.freeze([5544]);
export const DEFAULT_REFERENCE = path.join(
  os.homedir(), 'GarageLedger-Backups', 'evo-reference', 'evo-reference-normalized.json',
);
const SCHEMA_NAME = /^[a-z_][a-z0-9_]{0,62}$/;

function parseArgs(argv) {
  const flags = new Set();
  const values = {};
  for (const arg of argv) {
    const match = /^--([a-z0-9-]+)(?:=(.*))?$/.exec(arg);
    if (!match) throw new Error(`Unrecognized argument: ${arg}`);
    if (match[2] === undefined) flags.add(match[1]);
    else values[match[1]] = match[2];
  }
  return {flags, values};
}

function normalizeSource(value) {
  if (EVO_SOURCE_PROVIDERS.includes(value)) return value;
  const source = sourceForReleaseProvider(value);
  if (source) return source;
  throw new Error(`Unknown provider ${value}; use asec or a9garage`);
}

/**
 * Validate flags into an execution plan. Pure: no I/O. Every write path must
 * name its confirmation flag; non-disposable targets need --operator-db too.
 */
export function resolveEvoPublishPlan(argv, env = {}) {
  const {flags, values} = parseArgs(argv);
  const chosen = ['publish', 'list', 'activate', 'rollback', 'deactivate'].filter((name) => flags.has(name));
  if (chosen.length > 1) throw new Error(`Choose one action, got ${chosen.join(', ')}`);
  const action = chosen[0] ?? 'dry-run';
  const known = new Set([
    'publish', 'list', 'activate', 'rollback', 'deactivate', 'dry-run',
    'confirm-publish', 'confirm-activate', 'confirm-deactivate', 'attest-reuse', 'operator-db',
  ]);
  for (const flag of flags) if (!known.has(flag)) throw new Error(`Unknown flag --${flag}`);

  const sources = values.providers
    ? [...new Set(values.providers.split(',').map((v) => normalizeSource(v.trim())))]
    : [...EVO_SOURCE_PROVIDERS];
  const plan = {
    action,
    reference: values.reference ?? env.GL_EVO_REFERENCE ?? DEFAULT_REFERENCE,
    sources,
    actor: values.actor ?? env.USER ?? 'operator',
    note: values.note ?? null,
    schema: values.schema ?? null,
    db: null,
    confirmDeactivate: flags.has('confirm-deactivate'),
  };
  if (plan.schema != null && !SCHEMA_NAME.test(plan.schema)) throw new Error(`Invalid --schema ${plan.schema}`);
  if (action === 'dry-run') return plan;

  const port = Number(values.port ?? env.GL_DB_PORT ?? DISPOSABLE_DB_PORT);
  if (!Number.isInteger(port) || port <= 0) throw new Error('Invalid database port');
  if (FORBIDDEN_DB_PORTS.includes(port)) throw new Error(`Refusing database port ${port} (Auction ETL)`);
  const operatorDb = port !== DISPOSABLE_DB_PORT;
  if (operatorDb && !flags.has('operator-db')) {
    throw new Error(`Refusing non-disposable database port ${port} without --operator-db`);
  }
  if (action === 'publish') {
    if (!flags.has('confirm-publish')) throw new Error('--publish requires --confirm-publish');
    if (!flags.has('attest-reuse')) throw new Error('--publish requires --attest-reuse (operator reuse attestation)');
  }
  if (action === 'activate' || action === 'rollback') {
    if (!flags.has('confirm-activate')) throw new Error(`--${action} requires --confirm-activate`);
    if (!values.provider) throw new Error(`--${action} requires --provider`);
    plan.provider = releaseProviderForSource(normalizeSource(values.provider));
    plan.releaseId = values['release-id'] ?? null;
    if (action === 'activate' && plan.releaseId == null) throw new Error('--activate requires --release-id');
  }
  if (action === 'deactivate') {
    if (!values.provider) throw new Error('--deactivate requires --provider');
    plan.provider = releaseProviderForSource(normalizeSource(values.provider));
  }
  plan.db = {
    host: env.GL_DB_HOST || '127.0.0.1',
    port,
    database: env.GL_DB_NAME || 'garageledger',
    user: env.GL_DB_USER || 'garageledger',
    operatorDb,
  };
  return plan;
}

function readReference(file) {
  const stat = fs.statSync(file);
  const warnings = [];
  if ((stat.mode & 0o077) !== 0) warnings.push(`${file} is group/world accessible; expected mode 600`);
  const bytes = fs.readFileSync(file);
  return {doc: JSON.parse(bytes), sha256: sha256Hex(bytes), bytes: bytes.length, warnings};
}

/** Fingerprint, provenance and payload sizing per release (no DB). */
export function summarizeEvoReleases(releases) {
  return releases.map((release) => {
    const rows = evoReleaseRows(release);
    const perCar = release.vehicles.map((vehicle) => Buffer.byteLength(JSON.stringify(vehicle)));
    return {
      provider: release.provider,
      version: release.version,
      source_url: release.source_url,
      sha256: evoReleaseSha256(release),
      vehicles: rows.carVersions.length,
      parts: rows.parts.length,
      content_bytes: Buffer.byteLength(evoReleaseContentBytes(release)),
      per_car_bundle_bytes: {
        max: Math.max(...perCar),
        mean: Math.round(perCar.reduce((a, b) => a + b, 0) / perCar.length),
      },
      gated_car_ids: release.provenance.gated_car_ids,
      a9_only_car_ids: release.provenance.a9_only_car_ids,
    };
  });
}

async function withClient(plan, fn) {
  const password = process.env.GL_DB_PASSWORD;
  if (!password) throw new Error('GL_DB_PASSWORD required');
  const pool = new pg.Pool({
    host: plan.db.host,
    port: plan.db.port,
    database: plan.db.database,
    user: plan.db.user,
    password,
    ...(plan.schema ? {options: `-c search_path=${plan.schema},public`} : {}),
  });
  const client = await pool.connect();
  try {
    return await fn(client);
  } finally {
    client.release();
    await pool.end();
  }
}

async function previewDeactivate(client, plan) {
  const listed = await listEvoReleases(client);
  const pointer = (listed.pointers ?? []).find((row) => row.provider === plan.provider) ?? null;
  return {
    action: 'deactivate-preview',
    provider: plan.provider,
    pointer_changed: false,
    would_deactivate: pointer != null,
    current_release_id: pointer?.release_id ?? null,
    note: pointer
      ? 'Dry-run: would clear the runtime default pointer. Immutable releases and saved personal pins stay. Re-run with --confirm-deactivate to apply.'
      : 'Dry-run: provider already inactive. --confirm-deactivate would be a no-op.',
    distinction: {
      default_pointer: 'Cleared by deactivate (runtime default for unpinned lookups).',
      saved_personal_pins: 'Not modified. Explicit reference_selection.release_id still resolves against retained releases.',
    },
  };
}

export async function runEvoPublish(plan) {
  if (plan.action === 'list') return withClient(plan, (client) => listEvoReleases(client));
  if (plan.action === 'deactivate') {
    if (!plan.confirmDeactivate) {
      return withClient(plan, (client) => previewDeactivate(client, plan));
    }
    return withClient(plan, async (client) => {
      const result = await deactivateEvoRelease(client, {
        provider: plan.provider, actor: plan.actor, note: plan.note,
      });
      return {
        action: 'deactivate',
        pointer_changed: result.status === 'deactivated',
        distinction: {
          default_pointer: 'Runtime default pointer cleared or already inactive.',
          saved_personal_pins: 'Unchanged. Deactivate does not disable explicitly saved release pins.',
        },
        result,
        target: {port: plan.db.port, schema: plan.schema, operator_db: plan.db.operatorDb},
      };
    });
  }
  if (plan.action === 'activate' || plan.action === 'rollback') {
    const move = plan.action === 'activate' ? activateEvoRelease : rollbackEvoRelease;
    return withClient(plan, (client) => move(client, {
      provider: plan.provider, releaseId: plan.releaseId, actor: plan.actor, note: plan.note,
    }));
  }
  const reference = readReference(plan.reference);
  const releases = buildEvoReleases(reference.doc, plan.sources, {
    sourceDocumentSha256: reference.sha256,
    sourceDocumentName: path.basename(plan.reference),
  });
  const summary = {
    action: plan.action,
    source_document: {name: path.basename(plan.reference), sha256: reference.sha256, bytes: reference.bytes},
    warnings: reference.warnings,
    releases: summarizeEvoReleases(releases),
    pointer_changed: false,
  };
  if (plan.action === 'dry-run') return {...summary, note: 'Dry run — no database connection made'};
  const results = await withClient(plan, (client) => publishEvoReleases(client, releases, {
    publishedBy: plan.actor,
    reuseAttestation: true,
  }));
  return {...summary, target: {port: plan.db.port, schema: plan.schema, operator_db: plan.db.operatorDb}, results};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  try {
    const plan = resolveEvoPublishPlan(process.argv.slice(2), process.env);
    console.log(JSON.stringify(await runEvoPublish(plan), null, 2));
  } catch (error) {
    console.error(`evo-catalog-publish: ${error.message}`);
    process.exitCode = 1;
  }
}
