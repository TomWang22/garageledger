/**
 * Stage I3b — immutable Standard performance catalog registration / verification.
 * Disposable / operator tooling only. Does not activate pointers, create
 * attestations, or write personal workspaces.
 */
import {stableStringify} from '../src/shell-chrome.js';
import {
  PERFORMANCE_RELEASE_KIND,
  isPerformanceReleaseProvider,
  mergedReferenceLineageProvenance,
  performanceCatalogContentSha256,
} from '../src/performance-catalog-release.js';

const NOT_MIGRATED_CODES = new Set(['42P01', '42703']);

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
  let provenance = {...(input.provenance && typeof input.provenance === 'object' ? input.provenance : {})};
  // Never create attestation / publication flags.
  delete provenance.reuse_attested;
  delete provenance.reuse_attestation;
  delete provenance.published_by;
  delete provenance.publication_event;
  if (provider === 'merged') {
    const lineage = provenance.merged_lineage;
    if (!lineage) {
      throw new PerformanceCatalogError('merged_lineage_required', 'merged provider requires provenance.merged_lineage');
    }
    // Re-validate through helper (throws on bad shape).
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
    // Explicit non-authorization: storage registration does not grant reuse.
    redistribution_authorized: provenance.redistribution_authorized === true ? true : false,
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
        redistribution_authorized: normalized.provenance.redistribution_authorized,
        merged_lineage: normalized.provenance.merged_lineage ?? null,
      },
    });
  } catch (error) {
    assertMigrated(error);
    throw error;
  }
}

/**
 * Register (or no-op) an immutable performance release.
 * @param {import('pg').PoolClient} client — must be a client (transactional)
 * @param {object} input
 */
export async function registerPerformanceCatalogRelease(client, input) {
  const normalized = normalizePerformanceRegistration(input);
  await client.query('BEGIN');
  try {
    await client.query(
      `SELECT pg_advisory_xact_lock(hashtext($1))`,
      [`garageledger:performance-catalog:${normalized.provider}`],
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
      await client.query('COMMIT');
      return registrationSummary({
        status: 'already_registered',
        release_id: byIdentity.id,
        provider: normalized.provider,
        version: normalized.version,
        sha256: normalized.sha256,
        tree_car_count: normalized.treeCarCount,
        byte_length: normalized.byteLength,
      });
    }

    const {rows: [bySha]} = await client.query(
      `SELECT id::text AS id, provider, version, sha256 FROM catalog_releases
       WHERE kind = $1 AND sha256 = $2
       FOR KEY SHARE`,
      [PERFORMANCE_RELEASE_KIND, normalized.sha256],
    );
    if (bySha) {
      await client.query('COMMIT');
      return registrationSummary({
        status: 'already_registered',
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

    await client.query('COMMIT');
    return registrationSummary({
      status: 'registered',
      release_id: created.id,
      provider: created.provider,
      version: created.version,
      sha256: created.sha256,
      kind: created.kind,
      tree_car_count: normalized.treeCarCount,
      byte_length: normalized.byteLength,
    });
  } catch (error) {
    await rollbackQuietly(client);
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
 * Recompute content hash from stored payload and compare to registry header.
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
                p.body, p.content_sha256
         FROM catalog_releases r
         JOIN performance_catalog_payloads p ON p.release_id = r.id
         WHERE r.id = $1::bigint`,
        [ref.releaseId],
      );
      row = rows[0];
    } else if (ref.provider && ref.version) {
      const {rows} = await db.query(
        `SELECT r.id::text AS id, r.provider, r.version, r.sha256, r.kind, r.provenance,
                p.body, p.content_sha256
         FROM catalog_releases r
         JOIN performance_catalog_payloads p ON p.release_id = r.id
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
