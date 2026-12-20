/**
 * Stage I3a — disposable PG 5556 only. DDL, constraints, immutability, grants,
 * retention holds, upgrade/rollback rehearsal. No private dataset registration,
 * no pointer activation, no personal conversion.
 */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import test from 'node:test';
import pg from 'pg';
import {
  PERFORMANCE_RELEASE_KIND,
  mergedReferenceLineageProvenance,
  performanceCatalogContentSha256,
} from '../../src/performance-catalog-release.js';
import {stableStringify} from '../../src/shell-chrome.js';
import {createIsolatedSchema} from '../helpers/local-account-fixture.js';

const enabled = !!process.env.GL_DB_PASSWORD && Number(process.env.GL_DB_PORT) === 5556;

const sql = (name) => readFileSync(new URL(`../../db/${name}`, import.meta.url), 'utf8');

async function applyEvoStack(pool) {
  await pool.query(sql('006_evo_catalog_publication.sql'));
  await pool.query(sql('007_evo_pointer_deactivate.sql'));
}

async function applyI3a(pool) {
  await pool.query(sql('008_performance_catalog_releases.sql'));
}

function tree(label) {
  return {
    [label]: {
      car_id: label,
      rank: 100,
      raw: {star_profiles: {'5': {stats: {nitro: 41.09, rank: 4889}}}},
    },
  };
}

async function insertPerformanceRelease(client, {provider, version, body, provenance = {}}) {
  const sha = performanceCatalogContentSha256(body);
  const bytes = Buffer.byteLength(stableStringify(body), 'utf8');
  const {rows: [rel]} = await client.query(
    `INSERT INTO catalog_releases(provider, version, source_url, sha256, kind, provenance)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb)
     RETURNING id::text AS id, provider, version, sha256, kind`,
    [provider, version, `operator://fixture/${provider}/${version}`, sha, PERFORMANCE_RELEASE_KIND, JSON.stringify(provenance)],
  );
  await client.query(
    `INSERT INTO performance_catalog_payloads(release_id, body, content_sha256, byte_length)
     VALUES ($1::bigint, $2::jsonb, $3, $4)`,
    [rel.id, JSON.stringify(body), sha, bytes],
  );
  return rel;
}

async function withFresh(fn) {
  const db = await createIsolatedSchema();
  try {
    await applyEvoStack(db.pool);
    await applyI3a(db.pool);
    await fn(db);
  } finally {
    await db.drop();
  }
}

test('I3a fresh install: performance kind, payloads, uniqueness (kind,provider,version)', {
  skip: !enabled && 'Requires GL_DB_PASSWORD and GL_DB_PORT=5556',
}, async () => {
  await withFresh(async ({pool}) => {
    const {rows: [mig]} = await pool.query(
      `SELECT 1 AS ok FROM schema_migrations WHERE filename = '008_performance_catalog_releases.sql'`,
    );
    assert.ok(mig);

    // Same provider+version allowed across kinds; duplicate within kind refused.
    await pool.query(
      `INSERT INTO catalog_releases(provider, version, source_url, sha256, kind)
       VALUES ('asec', 'v1', 'operator://legacy', $1, 'catalog')`,
      [createHash('sha256').update('legacy').digest('hex')],
    );
    const body = tree('alpha');
    const rel = await insertPerformanceRelease(pool, {provider: 'asec', version: 'v1', body});
    assert.equal(rel.kind, 'performance');
    assert.equal(rel.sha256, performanceCatalogContentSha256(body));

    await assert.rejects(
      () => insertPerformanceRelease(pool, {provider: 'asec', version: 'v1', body: tree('beta')}),
      /kind_provider_version|unique/i,
    );

    // Content-addressed sha uniqueness among performance rows.
    await assert.rejects(
      () => insertPerformanceRelease(pool, {provider: 'asec', version: 'v2', body}),
      /performance_catalog_sha|unique/i,
    );
  });
});

test('I3a upgrade path: 001–007 then 008; EVO constraints intact', {
  skip: !enabled && 'Requires GL_DB_PASSWORD and GL_DB_PORT=5556',
}, async () => {
  const db = await createIsolatedSchema();
  try {
    await applyEvoStack(db.pool);
    // Pre-008: evo provider on non-evo kind still refused.
    await assert.rejects(
      () => db.pool.query(
        `INSERT INTO catalog_releases(provider, version, source_url, sha256, kind)
         VALUES ('asec-evo', 'x', 'u', $1, 'catalog')`,
        [createHash('sha256').update('x').digest('hex')],
      ),
      /catalog_releases_evo_provider|check/i,
    );
    await applyI3a(db.pool);
    // Post-008: evo exclusivity still holds; performance cannot use evo providers.
    await assert.rejects(
      () => db.pool.query(
        `INSERT INTO catalog_releases(provider, version, source_url, sha256, kind)
         VALUES ('asec-evo', 'y', 'u', $1, 'performance')`,
        [createHash('sha256').update('y').digest('hex')],
      ),
      /check|performance_provider|evo_provider/i,
    );
    await assert.rejects(
      () => db.pool.query(
        `INSERT INTO catalog_releases(provider, version, source_url, sha256, kind)
         VALUES ('not-a-provider', 'y', 'u', $1, 'performance')`,
        [createHash('sha256').update('z').digest('hex')],
      ),
      /performance_provider|check/i,
    );
    // Valid evo_reference insert still works (empty body path — metadata only).
    const {rows: [evo]} = await db.pool.query(
      `INSERT INTO catalog_releases(provider, version, source_url, sha256, kind, provenance)
       VALUES ('asec-evo', 'test-i3a', 'operator://evo-fixture', $1, 'evo_reference', '{}'::jsonb)
       RETURNING id, kind, provider`,
      [createHash('sha256').update('evo-i3a').digest('hex')],
    );
    assert.equal(evo.kind, 'evo_reference');
    assert.equal(evo.provider, 'asec-evo');
  } finally {
    await db.drop();
  }
});

test('I3a mismatched fingerprint / wrong kind payload / immutability / transactional recovery', {
  skip: !enabled && 'Requires GL_DB_PASSWORD and GL_DB_PORT=5556',
}, async () => {
  await withFresh(async ({pool}) => {
    const body = tree('venom');
    const sha = performanceCatalogContentSha256(body);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const {rows: [rel]} = await client.query(
        `INSERT INTO catalog_releases(provider, version, source_url, sha256, kind)
         VALUES ('a9garage', 'venom-fix', 'operator://t', $1, 'performance') RETURNING id`,
        [sha],
      );
      await assert.rejects(
        () => client.query(
          `INSERT INTO performance_catalog_payloads(release_id, body, content_sha256, byte_length)
           VALUES ($1, $2::jsonb, $3, 1)`,
          [rel.id, JSON.stringify(body), createHash('sha256').update('wrong').digest('hex')],
        ),
        /content_sha256|!=/i,
      );
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }

    // Wrong kind parent refused by trigger.
    const {rows: [catalogRel]} = await pool.query(
      `INSERT INTO catalog_releases(provider, version, source_url, sha256, kind)
       VALUES ('fixture-i3a', 'c1', 'u', $1, 'catalog') RETURNING id`,
      [createHash('sha256').update('c1').digest('hex')],
    );
    await assert.rejects(
      () => pool.query(
        `INSERT INTO performance_catalog_payloads(release_id, body, content_sha256, byte_length)
         VALUES ($1, '{}'::jsonb, $2, 2)`,
        [catalogRel.id, createHash('sha256').update('c1').digest('hex')],
      ),
      /expected performance/i,
    );

    const rel = await insertPerformanceRelease(pool, {
      provider: 'merged',
      version: 'lineage-1',
      body: tree('merged-car'),
      provenance: mergedReferenceLineageProvenance({
        asecSha256: performanceCatalogContentSha256(tree('asec-side')),
        a9Sha256: performanceCatalogContentSha256(tree('a9-side')),
        policyId: 'merged_strict',
        policyVersion: 1,
      }),
    });
    const {rows: [stored]} = await pool.query(
      `SELECT provenance FROM catalog_releases WHERE id = $1::bigint`, [rel.id],
    );
    assert.equal(stored.provenance.merged_lineage.policy_id, 'merged_strict');

    await assert.rejects(
      () => pool.query(
        `UPDATE catalog_releases SET sha256 = $2 WHERE id = $1::bigint`,
        [rel.id, createHash('sha256').update('mutate').digest('hex')],
      ),
      /immutable/i,
    );
    await assert.rejects(
      () => pool.query(
        `UPDATE performance_catalog_payloads SET byte_length = 0 WHERE release_id = $1::bigint`,
        [rel.id],
      ),
      /immutable/i,
    );

    // Transactional failure: bad second insert rolls back leaving first intact.
    const c2 = await pool.connect();
    try {
      await c2.query('BEGIN');
      await insertPerformanceRelease(c2, {provider: 'asec', version: 'tx-ok', body: tree('tx1')});
      await assert.rejects(
        () => insertPerformanceRelease(c2, {provider: 'asec', version: 'tx-ok', body: tree('tx2')}),
      );
      await c2.query('ROLLBACK');
    } finally {
      c2.release();
    }
    const {rows: left} = await pool.query(
      `SELECT version FROM catalog_releases WHERE kind = 'performance' AND provider = 'asec' AND version LIKE 'tx-%'`,
    );
    assert.equal(left.length, 0);
  });
});

test('I3a retention holds block delete; rollback refuses while rows exist; clean rollback works', {
  skip: !enabled && 'Requires GL_DB_PASSWORD and GL_DB_PORT=5556',
}, async () => {
  await withFresh(async ({pool}) => {
    const rel = await insertPerformanceRelease(pool, {provider: 'asec', version: 'hold-1', body: tree('hold')});
    await pool.query(
      `INSERT INTO performance_catalog_retention_holds(release_id, hold_kind, holder_key)
       VALUES ($1::bigint, 'sealed_backup', 'rc1-fixture')`,
      [rel.id],
    );
    await assert.rejects(
      () => pool.query(`DELETE FROM performance_catalog_payloads WHERE release_id = $1::bigint`, [rel.id]),
      /retained by holds/i,
    );
    await assert.rejects(
      () => pool.query(`DELETE FROM catalog_releases WHERE id = $1::bigint`, [rel.id]),
      /retained by holds|still has payload/i,
    );
    await assert.rejects(() => pool.query(sql('008_performance_catalog_releases_rollback.sql')), /refusing schema rollback/i);

    await pool.query(`DELETE FROM performance_catalog_retention_holds WHERE release_id = $1::bigint`, [rel.id]);
    await pool.query(`DELETE FROM performance_catalog_payloads WHERE release_id = $1::bigint`, [rel.id]);
    await pool.query(`DELETE FROM catalog_releases WHERE id = $1::bigint`, [rel.id]);
  });

  // Clean schema: apply then rollback restores pre-008 uniqueness shape.
  const db = await createIsolatedSchema();
  try {
    await applyEvoStack(db.pool);
    await applyI3a(db.pool);
    await db.pool.query(sql('008_performance_catalog_releases_rollback.sql'));
    const {rows: [gone]} = await db.pool.query(
      `SELECT to_regclass(quote_ident(current_schema()) || '.performance_catalog_payloads') AS payloads,
              to_regclass(quote_ident(current_schema()) || '.performance_catalog_retention_holds') AS holds`,
    );
    assert.equal(gone.payloads, null);
    assert.equal(gone.holds, null);
    // kind=performance no longer accepted
    await assert.rejects(
      () => db.pool.query(
        `INSERT INTO catalog_releases(provider, version, source_url, sha256, kind)
         VALUES ('asec', 'after-rb', 'u', $1, 'performance')`,
        [createHash('sha256').update('after-rb').digest('hex')],
      ),
      /kind|check/i,
    );
  } finally {
    await db.drop();
  }
});

test('I3a app-role access: SELECT allowed; INSERT/UPDATE/DELETE denied on payloads', {
  skip: !enabled && 'Requires GL_DB_PASSWORD and GL_DB_PORT=5556',
}, async () => {
  await withFresh(async ({pool, schema}) => {
    const rel = await insertPerformanceRelease(pool, {provider: 'a9garage', version: 'acl-1', body: tree('acl')});
    const appPassword = process.env.GL_DB_PASSWORD;
    // Ensure role exists in this cluster (idempotent).
    await pool.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'garageledger_app') THEN
          CREATE ROLE garageledger_app LOGIN PASSWORD '${appPassword.replace(/'/g, "''")}';
        END IF;
      END $$;
    `);
    await pool.query(`GRANT USAGE ON SCHEMA ${schema} TO garageledger_app`);
    await pool.query(`GRANT SELECT ON catalog_releases, performance_catalog_payloads, performance_catalog_retention_holds TO garageledger_app`);
    // Explicitly no INSERT privilege on payloads.
    await pool.query(`REVOKE INSERT, UPDATE, DELETE ON performance_catalog_payloads FROM garageledger_app`);
    await pool.query(`REVOKE INSERT, UPDATE, DELETE ON catalog_releases FROM garageledger_app`);

    const app = new pg.Pool({
      host: '127.0.0.1',
      port: 5556,
      database: 'garageledger',
      user: 'garageledger_app',
      password: appPassword,
      options: `-c search_path=${schema},public`,
    });
    try {
      const {rows} = await app.query(
        `SELECT content_sha256 FROM performance_catalog_payloads WHERE release_id = $1::bigint`,
        [rel.id],
      );
      assert.equal(rows.length, 1);
      await assert.rejects(
        () => app.query(
          `INSERT INTO performance_catalog_payloads(release_id, body, content_sha256, byte_length)
           VALUES ($1::bigint, '{}'::jsonb, $2, 0)`,
          [rel.id, createHash('sha256').update('x').digest('hex')],
        ),
        /permission denied/i,
      );
      await assert.rejects(
        () => app.query(`DELETE FROM performance_catalog_payloads WHERE release_id = $1::bigint`, [rel.id]),
        /permission denied/i,
      );
    } finally {
      await app.end();
    }
  });
});
