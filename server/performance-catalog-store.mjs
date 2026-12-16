/**
 * Stage I3b — immutable Standard performance catalog registration / verification.
 * Does not activate pointers, create attestations, or write personal workspaces.
 *
 * Two mutually exclusive write paths:
 *   1) Disposable — non-public schema + allowDisposableWrite + app_name
 *      gl-pcat-disposable:5556 (Docker 5432 reconciliation). Never opens public.
 *   2) Operator — schema public only + allowOperatorWrite + separate app_name
 *      gl-pcat-operator:5556 + confirmOperatorSchema. Does not weaken (1).
 *
 * Storage registration never grants redistribution / reuse / Standard-extended
 * publication; redistribution_authorized is always stored false.
 */
import {stableStringify} from '../src/shell-chrome.js';
import {
  PERFORMANCE_RELEASE_KIND,
  isPerformanceReleaseProvider,
  mergedReferenceLineageProvenance,
  performanceCatalogContentSha256,
} from '../src/performance-catalog-release.js';

const NOT_MIGRATED_CODES = new Set(['42P01', '42703']);

/** Host-forwarded disposable / accept-stack PG port. */
export const DISPOSABLE_PG_PORT = 5556;
export const FORBIDDEN_PG_PORTS = Object.freeze([5544, 5545]);
/** Startup application_name required when inet_server_port is Docker-internal 5432 (disposable path). */
export const DISPOSABLE_REGISTER_APP_NAME = `gl-pcat-disposable:${DISPOSABLE_PG_PORT}`;
/** Separate app_name for operator public registration — disposable pools cannot satisfy it. */
export const OPERATOR_REGISTER_APP_NAME = `gl-pcat-operator:${DISPOSABLE_PG_PORT}`;
/** Only schema the operator registration path may write. */
export const OPERATOR_REGISTRATION_SCHEMA = 'public';
export const PROTECTED_SCHEMAS = Object.freeze([
  'public',
  'pg_catalog',
  'information_schema',
  'pg_toast',
  'pg_temp',
  'pg_toast_temp',
]);

/** Caller-supplied provenance keys that must never grant permission/attestation. */
export const AUTHORIZATION_PROVENANCE_KEYS = Object.freeze([
  'redistribution_authorized',
  'redistribution_clearance',
  'reuse_attested',
  'reuse_attestation',
  'reuse_authorized',
  'authorized_source',
  'authorization',
  'permission',
  'permissions',
  'attested',
  'attestation',
  'published_by',
  'publication_event',
  'publication_authorized',
]);

const SCHEMA_NAME_RE = /^[a-z][a-z0-9_]*$/;

export class PerformanceCatalogError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   */
  constructor(code, message) {
    super(message);
    this.name = 'PerformanceCatalogError';
    this.code = code;
  }
}

function isNotMigrated(error) {
  return NOT_MIGRATED_CODES.has(error?.code);
}

function assertMigrated(error) {
  if (isNotMigrated(error)) {
    throw new PerformanceCatalogError(
      'not_migrated',
      'performance catalog tables missing; apply db/008_performance_catalog_releases.sql on a disposable schema',
    );
  }
}

/**
 * Normalize / validate an explicit disposable registration target.
 * Does not consult the live connection — use assertDisposableRegistrationContext.
 * @param {object} raw
 * @returns {{port: number, database: string, schema: string, allowDisposableWrite: true}}
 */
export function normalizeDisposableRegistrationTarget(raw = {}) {
  if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new PerformanceCatalogError('invalid_target', 'explicit disposable registration target required');
  }
  const port = Number(raw.port);
  if (!Number.isInteger(port) || port <= 0) {
    throw new PerformanceCatalogError('invalid_target', 'target.port required (explicit disposable PG port)');
  }
  if (FORBIDDEN_PG_PORTS.includes(port)) {
    throw new PerformanceCatalogError(
      'forbidden_target',
      `Refusing GL_DB_PORT=${port} (frozen live/ETL). Disposable registration requires port ${DISPOSABLE_PG_PORT}.`,
    );
  }
  if (port !== DISPOSABLE_PG_PORT) {
    throw new PerformanceCatalogError(
      'forbidden_target',
      `Refusing port ${port}; disposable registration requires exact port ${DISPOSABLE_PG_PORT}`,
    );
  }
  const database = raw.database;
  if (typeof database !== 'string' || !database.trim()) {
    throw new PerformanceCatalogError('invalid_target', 'target.database required (no implicit default)');
  }
  const schema = raw.schema;
  if (typeof schema !== 'string' || !schema.trim()) {
    throw new PerformanceCatalogError('invalid_target', 'target.schema required (no implicit public/search_path)');
  }
  const schemaName = schema.trim();
  if (!SCHEMA_NAME_RE.test(schemaName)) {
    throw new PerformanceCatalogError('invalid_target', `target.schema must match ${SCHEMA_NAME_RE}`);
  }
  if (PROTECTED_SCHEMAS.includes(schemaName) || schemaName.startsWith('pg_')) {
    throw new PerformanceCatalogError(
      'forbidden_target',
      `Refusing protected schema ${schemaName}; authorization flag cannot permit operator/public targets`,
    );
  }
  if (raw.allowDisposableWrite !== true) {
    throw new PerformanceCatalogError(
      'authorization_required',
      'target.allowDisposableWrite=true required for performance catalog registration',
    );
  }
  return {
    port,
    database: database.trim(),
    schema: schemaName,
    allowDisposableWrite: true,
  };
}

/**
 * Fail-closed live check: connected port/database must match target, then pin
 * transaction-local search_path to the disposable schema only (no public fallback).
 * @param {import('pg').PoolClient} client
 * @param {object} rawTarget
 * @returns {Promise<{port: number, database: string, schema: string, allowDisposableWrite: true}>}
 */
export async function assertDisposableRegistrationContext(client, rawTarget) {
  const target = normalizeDisposableRegistrationTarget(rawTarget);
  let info;
  try {
    const {rows} = await client.query(
      `SELECT current_database() AS database, inet_server_port() AS port`,
    );
    info = rows[0];
  } catch (error) {
    throw new PerformanceCatalogError(
      'target_probe_failed',
      `unable to probe connection identity: ${error.message}`,
    );
  }
  const livePort = Number(info?.port);
  const liveDatabase = info?.database;
  if (!Number.isInteger(livePort) || livePort <= 0 || typeof liveDatabase !== 'string') {
    throw new PerformanceCatalogError('ambiguous_target', 'connection identity (database/port) ambiguous');
  }
  // Refuse live/ETL when Postgres listens directly on those host ports.
  if (FORBIDDEN_PG_PORTS.includes(livePort)) {
    throw new PerformanceCatalogError(
      'forbidden_target',
      `Refusing connected port ${livePort} (frozen live/ETL)`,
    );
  }
  // Under Docker, inet_server_port() is often 5432 while the host publishes 5556.
  // Accept that reconciliation only with the disposable app_name marker set at pool
  // connect (CLI/tests). Claimed target.port alone is never enough.
  if (livePort !== target.port) {
    if (!(livePort === 5432 && target.port === DISPOSABLE_PG_PORT)) {
      throw new PerformanceCatalogError(
        'target_mismatch',
        `connected port ${livePort} != target.port ${target.port}`,
      );
    }
    const {rows: [appRow]} = await client.query(
      `SELECT current_setting('application_name', true) AS application_name`,
    );
    if (appRow?.application_name !== DISPOSABLE_REGISTER_APP_NAME) {
      throw new PerformanceCatalogError(
        'ambiguous_target',
        `Docker-mapped port requires application_name=${DISPOSABLE_REGISTER_APP_NAME} (set at pool connect); refusing forged host-port claim`,
      );
    }
  }
  if (liveDatabase !== target.database) {
    throw new PerformanceCatalogError(
      'target_mismatch',
      `connected database ${liveDatabase} != target.database ${target.database}`,
    );
  }

  // Transaction-local schema context — no public fallback.
  // Identifier already validated by SCHEMA_NAME_RE; SET LOCAL cannot bind identifiers as params.
  await client.query(`SET LOCAL search_path TO "${target.schema}"`);
  const {rows: [sch]} = await client.query(
    `SELECT current_setting('search_path') AS search_path,
            EXISTS(
              SELECT 1 FROM pg_namespace
              WHERE nspname = $1 AND pg_catalog.has_schema_privilege(oid, 'USAGE')
            ) AS schema_usable,
            (SELECT n.nspname
               FROM pg_class c
               JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE c.oid = to_regclass('catalog_releases')) AS catalog_releases_nsp`,
    [target.schema],
  );
  const searchPath = String(sch?.search_path || '');
  // Fail closed: search_path must be exactly the disposable schema (no csv / public fallback).
  if (searchPath !== target.schema) {
    throw new PerformanceCatalogError(
      'ambiguous_target',
      `effective search_path=${searchPath} != ${target.schema}; refusing search_path fallback`,
    );
  }
  if (!sch?.schema_usable) {
    throw new PerformanceCatalogError(
      'forbidden_target',
      `schema ${target.schema} missing or not usable`,
    );
  }
  if (sch.catalog_releases_nsp != null && sch.catalog_releases_nsp !== target.schema) {
    throw new PerformanceCatalogError(
      'target_mismatch',
      `catalog_releases resolved in schema ${sch.catalog_releases_nsp}, expected ${target.schema}`,
    );
  }
  return target;
}

/**
 * Normalize / validate an explicit operator registration target (public schema only).
 * Separate from disposable — allowDisposableWrite never opens this path.
 * @param {object} raw
 * @returns {{kind: 'operator', port: number, database: string, schema: string, allowOperatorWrite: true, confirmOperatorSchema: string}}
 */
export function normalizeOperatorRegistrationTarget(raw = {}) {
  if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new PerformanceCatalogError('invalid_target', 'explicit operator registration target required');
  }
  if (raw.allowDisposableWrite === true) {
    throw new PerformanceCatalogError(
      'forbidden_target',
      'operator registration cannot use allowDisposableWrite; use allowOperatorWrite with confirmOperatorSchema',
    );
  }
  const port = Number(raw.port);
  if (!Number.isInteger(port) || port <= 0) {
    throw new PerformanceCatalogError('invalid_target', 'target.port required (explicit operator PG host port)');
  }
  if (FORBIDDEN_PG_PORTS.includes(port)) {
    throw new PerformanceCatalogError(
      'forbidden_target',
      `Refusing GL_DB_PORT=${port} (frozen live/ETL). Operator registration requires port ${DISPOSABLE_PG_PORT}.`,
    );
  }
  if (port !== DISPOSABLE_PG_PORT) {
    throw new PerformanceCatalogError(
      'forbidden_target',
      `Refusing port ${port}; operator registration requires exact port ${DISPOSABLE_PG_PORT}`,
    );
  }
  const database = raw.database;
  if (typeof database !== 'string' || !database.trim()) {
    throw new PerformanceCatalogError('invalid_target', 'target.database required (no implicit default)');
  }
  const schema = typeof raw.schema === 'string' ? raw.schema.trim() : '';
  const confirm = typeof raw.confirmOperatorSchema === 'string' ? raw.confirmOperatorSchema.trim() : '';
  if (!schema || !confirm) {
    throw new PerformanceCatalogError(
      'invalid_target',
      'target.schema and target.confirmOperatorSchema required (must both equal public)',
    );
  }
  if (schema !== OPERATOR_REGISTRATION_SCHEMA || confirm !== OPERATOR_REGISTRATION_SCHEMA) {
    throw new PerformanceCatalogError(
      'forbidden_target',
      `operator registration schema must be exactly ${OPERATOR_REGISTRATION_SCHEMA} (confirmed); got schema=${schema} confirm=${confirm}`,
    );
  }
  if (raw.allowOperatorWrite !== true) {
    throw new PerformanceCatalogError(
      'authorization_required',
      'target.allowOperatorWrite=true required for operator performance catalog registration',
    );
  }
  return {
    kind: 'operator',
    port,
    database: database.trim(),
    schema: OPERATOR_REGISTRATION_SCHEMA,
    confirmOperatorSchema: OPERATOR_REGISTRATION_SCHEMA,
    allowOperatorWrite: true,
  };
}

/**
 * Fail-closed live check for operator public registration.
 * Requires OPERATOR_REGISTER_APP_NAME when inet_server_port is Docker 5432 —
 * disposable app_name is not accepted.
 * @param {import('pg').PoolClient} client
 * @param {object} rawTarget
 */
export async function assertOperatorRegistrationContext(client, rawTarget) {
  const target = normalizeOperatorRegistrationTarget(rawTarget);
  let info;
  try {
    const {rows} = await client.query(
      `SELECT current_database() AS database, inet_server_port() AS port`,
    );
    info = rows[0];
  } catch (error) {
    throw new PerformanceCatalogError(
      'target_probe_failed',
      `unable to probe connection identity: ${error.message}`,
    );
  }
  const livePort = Number(info?.port);
  const liveDatabase = info?.database;
  if (!Number.isInteger(livePort) || livePort <= 0 || typeof liveDatabase !== 'string') {
    throw new PerformanceCatalogError('ambiguous_target', 'connection identity (database/port) ambiguous');
  }
  if (FORBIDDEN_PG_PORTS.includes(livePort)) {
    throw new PerformanceCatalogError(
      'forbidden_target',
      `Refusing connected port ${livePort} (frozen live/ETL)`,
    );
  }
  // Always require operator app_name — disposable pools must never satisfy this path,
  // even when inet_server_port already equals the claimed host port.
  const {rows: [appRow]} = await client.query(
    `SELECT current_setting('application_name', true) AS application_name`,
  );
  if (appRow?.application_name !== OPERATOR_REGISTER_APP_NAME) {
    throw new PerformanceCatalogError(
      'ambiguous_target',
      `operator registration requires application_name=${OPERATOR_REGISTER_APP_NAME} (set at pool connect); refusing disposable or forged claim`,
    );
  }
  if (livePort !== target.port) {
    if (!(livePort === 5432 && target.port === DISPOSABLE_PG_PORT)) {
      throw new PerformanceCatalogError(
        'target_mismatch',
        `connected port ${livePort} != target.port ${target.port}`,
      );
    }
  }
  if (liveDatabase !== target.database) {
    throw new PerformanceCatalogError(
      'target_mismatch',
      `connected database ${liveDatabase} != target.database ${target.database}`,
    );
  }

  await client.query(`SET LOCAL search_path TO "${target.schema}"`);
  const {rows: [sch]} = await client.query(
    `SELECT current_setting('search_path') AS search_path,
            EXISTS(
              SELECT 1 FROM pg_namespace
              WHERE nspname = $1 AND pg_catalog.has_schema_privilege(oid, 'USAGE')
            ) AS schema_usable,
            (SELECT n.nspname
               FROM pg_class c
               JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE c.oid = to_regclass('catalog_releases')) AS catalog_releases_nsp`,
    [target.schema],
  );
  const searchPath = String(sch?.search_path || '');
  if (searchPath !== target.schema) {
    throw new PerformanceCatalogError(
      'ambiguous_target',
      `effective search_path=${searchPath} != ${target.schema}; refusing search_path fallback`,
    );
  }
  if (!sch?.schema_usable) {
    throw new PerformanceCatalogError(
      'forbidden_target',
      `schema ${target.schema} missing or not usable`,
    );
  }
  if (sch.catalog_releases_nsp != null && sch.catalog_releases_nsp !== target.schema) {
    throw new PerformanceCatalogError(
      'target_mismatch',
      `catalog_releases resolved in schema ${sch.catalog_releases_nsp}, expected ${target.schema}`,
    );
  }
  return target;
}

/**
 * Dispatch registration context: operator vs disposable. Never lets disposable
 * authorization open public, or operator authorization open a disposable schema.
 * @param {import('pg').PoolClient} client
 * @param {object} rawTarget
 */
export async function assertRegistrationContext(client, rawTarget) {
  if (rawTarget != null && typeof rawTarget === 'object' && !Array.isArray(rawTarget)
      && (rawTarget.kind === 'operator' || rawTarget.allowOperatorWrite === true)) {
    return assertOperatorRegistrationContext(client, rawTarget);
  }
  return assertDisposableRegistrationContext(client, rawTarget);
}

/**
 * @param {object} input
 * @returns {{provider: string, version: string, sourceUrl: string, body: object, sha256: string, byteLength: number, provenance: object, treeCarCount: number}}
 */
export function normalizePerformanceRegistration(input = {}) {
  const provider = input.provider;
  if (!isPerformanceReleaseProvider(provider)) {
    throw new PerformanceCatalogError('invalid_provider', `Unsupported performance provider: ${provider}`);
  }
  const version = input.version;
  if (typeof version !== 'string' || !version.trim()) {
    throw new PerformanceCatalogError('invalid_version', 'version required');
  }
  const sourceUrl = input.sourceUrl ?? input.source_url;
  if (typeof sourceUrl !== 'string' || !sourceUrl.trim()) {
    throw new PerformanceCatalogError('invalid_source_url', 'sourceUrl required');
  }
  const body = input.body;
  if (body == null || typeof body !== 'object' || Array.isArray(body)) {
    throw new PerformanceCatalogError('invalid_body', 'body must be a plain object tree map');
  }
  const sha256 = performanceCatalogContentSha256(body);
  if (input.expectedSha256 != null || input.expected_sha256 != null) {
    const expected = input.expectedSha256 ?? input.expected_sha256;
    if (expected !== sha256) {
      throw new PerformanceCatalogError(
        'fingerprint_mismatch',
        `independent hash ${sha256} != expected ${expected}`,
      );
    }
  }

  const incoming = input.provenance && typeof input.provenance === 'object' && !Array.isArray(input.provenance)
    ? {...input.provenance}
    : {};

  for (const key of AUTHORIZATION_PROVENANCE_KEYS) {
    if (!Object.hasOwn(incoming, key)) continue;
    const value = incoming[key];
    // Any truthy / grant-shaped value is a promotion attempt — reject.
    if (value === true || value === 1 || value === 'true' || value === '1') {
      throw new PerformanceCatalogError(
        'permission_metadata_forbidden',
        `provenance.${key} cannot grant authorization or attestation during storage registration`,
      );
    }
    delete incoming[key];
  }

  let provenance = {...incoming};
  if (provider === 'merged') {
    const lineage = provenance.merged_lineage;
    if (!lineage) {
      throw new PerformanceCatalogError('merged_lineage_required', 'merged provider requires provenance.merged_lineage');
    }
    Object.assign(
      provenance,
      mergedReferenceLineageProvenance({
        asecSha256: lineage.asec_sha256,
        a9Sha256: lineage.a9_sha256,
        policyId: lineage.policy_id,
        policyVersion: lineage.policy_version,
      }),
    );
  }

  const treeCarCount = Object.keys(body).length;
  provenance = {
    ...provenance,
    kind: PERFORMANCE_RELEASE_KIND,
    content_sha256: sha256,
    tree_car_count: treeCarCount,
    registered_at: provenance.registered_at ?? null,
    // Storage registration never grants redistribution clearance (I3b).
    redistribution_authorized: false,
    storage_registration_only: true,
  };
  const byteLength = Buffer.byteLength(stableStringify(body), 'utf8');
  return {
    provider,
    version: version.trim(),
    sourceUrl: sourceUrl.trim(),
    body,
    sha256,
    byteLength,
    provenance,
    treeCarCount,
  };
}

/** Public summary — never includes body. */
export function registrationSummary(result) {
  if (!result || typeof result !== 'object') return result;
  const {body: _body, ...rest} = result;
  return rest;
}

async function rollbackQuietly(client) {
  try {
    await client.query('ROLLBACK');
  } catch {
    /* ignore */
  }
}

/**
 * Confirm an existing release is complete and hash-verified before treating it
 * as an idempotent already_registered success. Never repairs missing/corrupt rows.
 * @param {import('pg').PoolClient} client
 * @param {{id: string, sha256: string}} existing
 * @param {string} expectedSha256
 */
async function requireVerifiedExistingRelease(client, existing, expectedSha256) {
  const verified = await verifyPerformanceCatalogRelease(
    client,
    {releaseId: existing.id},
    {inTransaction: true},
  );
  if (verified.status === 'missing') {
    throw new PerformanceCatalogError(
      'missing',
      `release ${existing.id} not found during idempotent check`,
    );
  }
  if (verified.status === 'missing_payload') {
    throw new PerformanceCatalogError(
      'missing_payload',
      `release ${existing.id} has metadata but no payload; refusing already_registered and silent repair`,
    );
  }
  if (verified.status === 'corrupt' || verified.status === 'fingerprint_mismatch') {
    throw new PerformanceCatalogError(
      'fingerprint_mismatch',
      `release ${existing.id} failed independent hash verification; refusing already_registered and silent repair`,
    );
  }
  if (verified.status === 'incompatible') {
    throw new PerformanceCatalogError(
      'incompatible',
      `release ${existing.id} is not a performance catalog release`,
    );
  }
  if (verified.status !== 'verified') {
    throw new PerformanceCatalogError(
      'fingerprint_mismatch',
      `release ${existing.id} verify status ${verified.status}; refusing already_registered`,
    );
  }
  if (verified.sha256 !== expectedSha256 || existing.sha256 !== expectedSha256) {
    throw new PerformanceCatalogError(
      'identity_conflict',
      `release ${existing.id} content identity mismatch during idempotent check`,
    );
  }
  return verified;
}

/**
 * Read-only preview of what register would do.
 * @param {import('pg').Pool|import('pg').PoolClient} db
 * @param {object} input
 */
export async function dryRunPerformanceCatalogRegistration(db, input) {
  const normalized = normalizePerformanceRegistration(input);
  try {
    const {rows: [byIdentity]} = await db.query(
      `SELECT id::text AS id, sha256, kind, provider, version
       FROM catalog_releases
       WHERE kind = $1 AND provider = $2 AND version = $3`,
      [PERFORMANCE_RELEASE_KIND, normalized.provider, normalized.version],
    );
    const {rows: [bySha]} = await db.query(
      `SELECT id::text AS id, sha256, kind, provider, version
       FROM catalog_releases
       WHERE kind = $1 AND sha256 = $2`,
      [PERFORMANCE_RELEASE_KIND, normalized.sha256],
    );
    if (byIdentity) {
      if (byIdentity.sha256 === normalized.sha256) {
        const verified = await verifyPerformanceCatalogRelease(db, {releaseId: byIdentity.id});
        if (verified.status === 'missing_payload') {
          return registrationSummary({
            status: 'conflict',
            mode: 'dry_run',
            code: 'missing_payload',
            release_id: byIdentity.id,
            provider: normalized.provider,
            version: normalized.version,
            sha256: normalized.sha256,
          });
        }
        if (verified.status !== 'verified') {
          return registrationSummary({
            status: 'conflict',
            mode: 'dry_run',
            code: verified.status === 'corrupt' ? 'fingerprint_mismatch' : verified.status,
            release_id: byIdentity.id,
            provider: normalized.provider,
            version: normalized.version,
            sha256: normalized.sha256,
          });
        }
        return registrationSummary({
          status: 'already_registered',
          mode: 'dry_run',
          release_id: byIdentity.id,
          provider: normalized.provider,
          version: normalized.version,
          sha256: normalized.sha256,
          tree_car_count: normalized.treeCarCount,
          byte_length: normalized.byteLength,
        });
      }
      return registrationSummary({
        status: 'conflict',
        mode: 'dry_run',
        code: 'identity_conflict',
        release_id: byIdentity.id,
        provider: normalized.provider,
        version: normalized.version,
        existing_sha256: byIdentity.sha256,
        sha256: normalized.sha256,
      });
    }
    if (bySha) {
      const verified = await verifyPerformanceCatalogRelease(db, {releaseId: bySha.id});
      if (verified.status !== 'verified') {
        return registrationSummary({
          status: 'conflict',
          mode: 'dry_run',
          code: verified.status === 'missing_payload' ? 'missing_payload' : 'fingerprint_mismatch',
          release_id: bySha.id,
          sha256: normalized.sha256,
        });
      }
      return registrationSummary({
        status: 'already_registered',
        mode: 'dry_run',
        release_id: bySha.id,
        provider: bySha.provider,
        version: bySha.version,
        sha256: normalized.sha256,
        note: 'identical content already registered under another identity',
        requested_provider: normalized.provider,
        requested_version: normalized.version,
        tree_car_count: normalized.treeCarCount,
        byte_length: normalized.byteLength,
      });
    }
    return registrationSummary({
      status: 'would_register',
      mode: 'dry_run',
      provider: normalized.provider,
      version: normalized.version,
      sha256: normalized.sha256,
      tree_car_count: normalized.treeCarCount,
      byte_length: normalized.byteLength,
      provenance: {
        storage_registration_only: true,
        redistribution_authorized: false,
        merged_lineage: normalized.provenance.merged_lineage ?? null,
      },
    });
  } catch (error) {
    if (error instanceof PerformanceCatalogError) throw error;
    assertMigrated(error);
    throw error;
  }
}

/**
 * Register (or no-op) an immutable performance release.
 * Requires an explicit disposable or operator target; mutates only within that schema.
 * @param {import('pg').PoolClient} client — must be a client (transactional)
 * @param {object} input
 * @param {object} target — explicit disposable or operator registration target
 * @param {{testFailureInjection?: 'after_header_insert', inTransaction?: boolean}} [options]
 *   inTransaction: when true, caller already owns BEGIN; do not COMMIT/ROLLBACK here
 *   (required for I4a restore nested inside savePersonalState CAS).
 */
export async function registerPerformanceCatalogRelease(client, input, target, options = {}) {
  if (target == null) {
    throw new PerformanceCatalogError(
      'authorization_required',
      'explicit disposable or operator registration target required; store mutations cannot proceed without it',
    );
  }
  const normalized = normalizePerformanceRegistration(input);
  const nested = options.inTransaction === true;
  if (!nested) await client.query('BEGIN');
  try {
    const bound = await assertRegistrationContext(client, target);
    await client.query(
      `SELECT pg_advisory_xact_lock(hashtext($1))`,
      [`garageledger:performance-catalog:${bound.schema}:${normalized.provider}`],
    );

    const {rows: [byIdentity]} = await client.query(
      `SELECT id::text AS id, sha256 FROM catalog_releases
       WHERE kind = $1 AND provider = $2 AND version = $3
       FOR KEY SHARE`,
      [PERFORMANCE_RELEASE_KIND, normalized.provider, normalized.version],
    );
    if (byIdentity) {
      if (byIdentity.sha256 !== normalized.sha256) {
        throw new PerformanceCatalogError(
          'identity_conflict',
          `${normalized.provider}@${normalized.version} already registered with different content (release ${byIdentity.id})`,
        );
      }
      const verified = await requireVerifiedExistingRelease(client, byIdentity, normalized.sha256);
      if (!nested) await client.query('COMMIT');
      return registrationSummary({
        status: 'already_registered',
        release_id: verified.release_id,
        provider: normalized.provider,
        version: normalized.version,
        sha256: normalized.sha256,
        tree_car_count: normalized.treeCarCount,
        byte_length: normalized.byteLength,
        target_schema: bound.schema,
      });
    }

    const {rows: [bySha]} = await client.query(
      `SELECT id::text AS id, provider, version, sha256 FROM catalog_releases
       WHERE kind = $1 AND sha256 = $2
       FOR KEY SHARE`,
      [PERFORMANCE_RELEASE_KIND, normalized.sha256],
    );
    if (bySha) {
      const verified = await requireVerifiedExistingRelease(client, bySha, normalized.sha256);
      if (!nested) await client.query('COMMIT');
      return registrationSummary({
        status: 'already_registered',
        release_id: verified.release_id,
        provider: bySha.provider,
        version: bySha.version,
        sha256: normalized.sha256,
        note: 'identical content already registered under another identity',
        requested_provider: normalized.provider,
        requested_version: normalized.version,
        tree_car_count: normalized.treeCarCount,
        byte_length: normalized.byteLength,
        target_schema: bound.schema,
      });
    }

    const provenance = {
      ...normalized.provenance,
      registered_at: new Date().toISOString(),
      imported_from: normalized.sourceUrl,
    };
    const {rows: [created]} = await client.query(
      `INSERT INTO catalog_releases(provider, version, source_url, sha256, kind, provenance)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)
       RETURNING id::text AS id, provider, version, sha256, kind`,
      [
        normalized.provider,
        normalized.version,
        normalized.sourceUrl,
        normalized.sha256,
        PERFORMANCE_RELEASE_KIND,
        JSON.stringify(provenance),
      ],
    );

    if (options?.testFailureInjection === 'after_header_insert') {
      throw new PerformanceCatalogError(
        'test_injected_failure',
        'injected failure after header insert (transactional acceptance)',
      );
    }

    await client.query(
      `INSERT INTO performance_catalog_payloads(release_id, body, content_sha256, byte_length)
       VALUES ($1::bigint, $2::jsonb, $3, $4)`,
      [created.id, JSON.stringify(normalized.body), normalized.sha256, normalized.byteLength],
    );

    // Independent read-back verification (never trust write path alone).
    const verified = await verifyPerformanceCatalogRelease(client, {releaseId: created.id}, {inTransaction: true});
    if (verified.status !== 'verified' || verified.sha256 !== normalized.sha256) {
      throw new PerformanceCatalogError(
        'fingerprint_mismatch',
        `read-back verification failed for release ${created.id}`,
      );
    }

    if (!nested) await client.query('COMMIT');
    return registrationSummary({
      status: 'registered',
      release_id: created.id,
      provider: created.provider,
      version: created.version,
      sha256: created.sha256,
      kind: created.kind,
      tree_car_count: normalized.treeCarCount,
      byte_length: normalized.byteLength,
      target_schema: bound.schema,
    });
  } catch (error) {
    if (!nested) await rollbackQuietly(client);
    if (error instanceof PerformanceCatalogError) throw error;
    assertMigrated(error);
    if (error?.code === '23505') {
      throw new PerformanceCatalogError(
        'unique_violation',
        `concurrent registration conflict: ${error.detail || error.message}`,
      );
    }
    throw error;
  }
}

/**
 * Triad load for workspace pins: id + provider + kind=performance, then
 * independent content-hash verify. Returns body for expandPinsV1.
 * Read-only — does not require disposable-write authorization.
 * @param {import('pg').Pool|import('pg').PoolClient} db
 * @param {{release_id?: string, releaseId?: string, provider: string, sha256?: string, kind?: string}} pin
 */
export async function loadPerformanceCatalogRelease(db, pin = {}) {
  const releaseId = pin.release_id ?? pin.releaseId;
  const provider = pin.provider;
  if (releaseId == null || provider == null) {
    throw new PerformanceCatalogError(
      'invalid_ref',
      'loadPerformanceCatalogRelease requires release_id and provider (triad; id-only refused)',
    );
  }
  if (pin.kind != null && pin.kind !== PERFORMANCE_RELEASE_KIND) {
    return registrationSummary({
      status: 'incompatible',
      release_id: String(releaseId),
      kind: pin.kind,
      provider,
    });
  }
  try {
    const {rows} = await db.query(
      `SELECT r.id::text AS id, r.provider, r.version, r.sha256, r.kind, r.provenance,
              p.body, p.content_sha256,
              (p.release_id IS NOT NULL) AS has_payload
       FROM catalog_releases r
       LEFT JOIN performance_catalog_payloads p ON p.release_id = r.id
       WHERE r.id = $1::bigint AND r.provider = $2 AND r.kind = $3`,
      [releaseId, provider, PERFORMANCE_RELEASE_KIND],
    );
    const row = rows[0];
    if (!row) {
      // Distinguish wrong-provider/kind hit vs missing: probe by id alone.
      const {rows: [any]} = await db.query(
        `SELECT id::text AS id, provider, kind FROM catalog_releases WHERE id = $1::bigint`,
        [releaseId],
      );
      if (!any) {
        return {status: 'missing', release_id: String(releaseId), provider};
      }
      return {
        status: 'incompatible',
        release_id: any.id,
        provider: any.provider,
        kind: any.kind,
      };
    }
    if (!row.has_payload) {
      return {
        status: 'missing_payload',
        release_id: row.id,
        provider: row.provider,
        version: row.version,
        sha256: row.sha256,
        kind: row.kind,
        provenance: row.provenance,
      };
    }
    const recomputed = performanceCatalogContentSha256(row.body);
    const ok = recomputed === row.sha256 && recomputed === row.content_sha256;
    if (pin.sha256 != null && pin.sha256 !== row.sha256) {
      return {
        status: 'corrupt',
        release_id: row.id,
        provider: row.provider,
        version: row.version,
        sha256: row.sha256,
        kind: row.kind,
        provenance: row.provenance,
        body: row.body,
        payload_sha256: row.content_sha256,
        recomputed_sha256: recomputed,
      };
    }
    return {
      status: ok ? 'verified' : 'corrupt',
      release_id: row.id,
      provider: row.provider,
      version: row.version,
      sha256: row.sha256,
      kind: row.kind,
      provenance: row.provenance,
      body: row.body,
      payload_sha256: row.content_sha256,
      recomputed_sha256: recomputed,
    };
  } catch (error) {
    if (error instanceof PerformanceCatalogError) throw error;
    assertMigrated(error);
    throw error;
  }
}

/**
 * Lookup a verified performance release by content sha (+ optional provider).
 * Used by I4a restore remapping across disposable databases. Never consults
 * evo_reference_pointers or "latest" defaults.
 * @param {import('pg').Pool|import('pg').PoolClient} db
 * @param {{sha256: string, provider?: string}} query
 */
export async function findPerformanceCatalogReleaseBySha(db, query = {}) {
  const sha256 = query.sha256;
  const provider = query.provider;
  if (typeof sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(sha256)) {
    throw new PerformanceCatalogError('invalid_ref', 'findPerformanceCatalogReleaseBySha requires 64-hex sha256');
  }
  try {
    const params = [PERFORMANCE_RELEASE_KIND, sha256];
    let sql = `SELECT r.id::text AS id, r.provider, r.version, r.sha256, r.kind, r.provenance,
                      p.body, p.content_sha256,
                      (p.release_id IS NOT NULL) AS has_payload
               FROM catalog_releases r
               LEFT JOIN performance_catalog_payloads p ON p.release_id = r.id
               WHERE r.kind = $1 AND r.sha256 = $2`;
    if (provider != null) {
      sql += ` AND r.provider = $3`;
      params.push(provider);
    }
    sql += ` ORDER BY r.id ASC LIMIT 1`;
    const {rows} = await db.query(sql, params);
    const row = rows[0];
    if (!row) {
      return {status: 'missing', sha256, provider: provider ?? null};
    }
    if (!row.has_payload) {
      return {
        status: 'missing_payload',
        release_id: row.id,
        provider: row.provider,
        version: row.version,
        sha256: row.sha256,
        kind: row.kind,
      };
    }
    const recomputed = performanceCatalogContentSha256(row.body);
    const ok = recomputed === row.sha256 && recomputed === row.content_sha256;
    return {
      status: ok ? 'verified' : 'corrupt',
      release_id: row.id,
      provider: row.provider,
      version: row.version,
      sha256: row.sha256,
      kind: row.kind,
      provenance: row.provenance,
      body: row.body,
      payload_sha256: row.content_sha256,
      recomputed_sha256: recomputed,
    };
  } catch (error) {
    if (error instanceof PerformanceCatalogError) throw error;
    assertMigrated(error);
    throw error;
  }
}

/**
 * Recompute content hash from stored payload and compare to registry header.
 * Distinguishes missing release, missing payload, and fingerprint mismatch.
 * @param {import('pg').Pool|import('pg').PoolClient} db
 * @param {{releaseId?: string, provider?: string, version?: string}} ref
 * @param {{inTransaction?: boolean}} [opts]
 */
export async function verifyPerformanceCatalogRelease(db, ref = {}, {inTransaction = false} = {}) {
  try {
    let row;
    if (ref.releaseId != null) {
      const {rows} = await db.query(
        `SELECT r.id::text AS id, r.provider, r.version, r.sha256, r.kind, r.provenance,
                p.body, p.content_sha256,
                (p.release_id IS NOT NULL) AS has_payload
         FROM catalog_releases r
         LEFT JOIN performance_catalog_payloads p ON p.release_id = r.id
         WHERE r.id = $1::bigint`,
        [ref.releaseId],
      );
      row = rows[0];
    } else if (ref.provider && ref.version) {
      const {rows} = await db.query(
        `SELECT r.id::text AS id, r.provider, r.version, r.sha256, r.kind, r.provenance,
                p.body, p.content_sha256,
                (p.release_id IS NOT NULL) AS has_payload
         FROM catalog_releases r
         LEFT JOIN performance_catalog_payloads p ON p.release_id = r.id
         WHERE r.kind = $1 AND r.provider = $2 AND r.version = $3`,
        [PERFORMANCE_RELEASE_KIND, ref.provider, ref.version],
      );
      row = rows[0];
    } else {
      throw new PerformanceCatalogError('invalid_ref', 'releaseId or provider+version required');
    }
    if (!row) {
      return registrationSummary({status: 'missing', ...ref});
    }
    if (row.kind !== PERFORMANCE_RELEASE_KIND) {
      return registrationSummary({
        status: 'incompatible',
        release_id: row.id,
        kind: row.kind,
      });
    }
    if (!row.has_payload) {
      return registrationSummary({
        status: 'missing_payload',
        release_id: row.id,
        provider: row.provider,
        version: row.version,
        sha256: row.sha256,
        in_transaction: inTransaction === true,
      });
    }
    const recomputed = performanceCatalogContentSha256(row.body);
    const ok = recomputed === row.sha256 && recomputed === row.content_sha256;
    return registrationSummary({
      status: ok ? 'verified' : 'corrupt',
      release_id: row.id,
      provider: row.provider,
      version: row.version,
      sha256: row.sha256,
      payload_sha256: row.content_sha256,
      recomputed_sha256: recomputed,
      tree_car_count: row.body && typeof row.body === 'object' ? Object.keys(row.body).length : 0,
      in_transaction: inTransaction === true,
    });
  } catch (error) {
    if (error instanceof PerformanceCatalogError) throw error;
    assertMigrated(error);
    throw error;
  }
}
