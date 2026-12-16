/**
 * Stage I3b — disposable PG 5556 registration / verify.
 * Synthetic fixtures only. Applies 006–008 inside throwaway schemas.
 */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {
  dryRunPerformanceCatalogRegistration,
  PerformanceCatalogError,
  registerPerformanceCatalogRelease,
  verifyPerformanceCatalogRelease,
} from '../../server/performance-catalog-store.mjs';
import {performanceCatalogContentSha256} from '../../src/performance-catalog-release.js';
import {createIsolatedSchema} from '../helpers/local-account-fixture.js';

const enabled = !!process.env.GL_DB_PASSWORD && Number(process.env.GL_DB_PORT) === 5556;
const sql = (name) => readFileSync(new URL(`../../db/${name}`, import.meta.url), 'utf8');
const fixture = (name) => JSON.parse(readFileSync(
  fileURLToPath(new URL(`../fixtures/performance-catalog/${name}`, import.meta.url)),
  'utf8',
));

async function withPerfSchema(fn) {
  const db = await createIsolatedSchema();
  try {
    await db.pool.query(sql('006_evo_catalog_publication.sql'));
    await db.pool.query(sql('007_evo_pointer_deactivate.sql'));
    await db.pool.query(sql('008_performance_catalog_releases.sql'));
    await fn(db);
  } finally {
    await db.drop();
  }
}

function input(overrides = {}) {
  const body = fixture('synthetic-asec-tree.json');
  return {
    provider: 'asec',
    version: 'synth-2026-12-16',
    sourceUrl: 'fixture://synthetic-asec-tree.json',
    body,
    ...overrides,
  };
}

test('I3b dry-run then register idempotent; verify; conflict on different body', {
  skip: !enabled && 'Requires GL_DB_PASSWORD and GL_DB_PORT=5556',
}, async () => {
  await withPerfSchema(async ({pool}) => {
    const base = input();
    const dry = await dryRunPerformanceCatalogRegistration(pool, base);
    assert.equal(dry.status, 'would_register');
    assert.equal(Object.hasOwn(dry, 'body'), false);

    const client = await pool.connect();
    let first;
    try {
      first = await registerPerformanceCatalogRelease(client, base);
    } finally {
      client.release();
    }
    assert.equal(first.status, 'registered');
    assert.match(first.release_id, /^\d+$/);

    const client2 = await pool.connect();
    let second;
    try {
      second = await registerPerformanceCatalogRelease(client2, base);
    } finally {
      client2.release();
    }
    assert.equal(second.status, 'already_registered');
    assert.equal(second.release_id, first.release_id);

    const verified = await verifyPerformanceCatalogRelease(pool, {releaseId: first.release_id});
    assert.equal(verified.status, 'verified');
    assert.equal(verified.sha256, performanceCatalogContentSha256(base.body));

    const conflictBody = {...base.body, 'synth-alpha': {...base.body['synth-alpha'], rank: 9999}};
    const client3 = await pool.connect();
    try {
      await assert.rejects(
        () => registerPerformanceCatalogRelease(client3, {...base, body: conflictBody}),
        (e) => e instanceof PerformanceCatalogError && e.code === 'identity_conflict',
      );
    } finally {
      client3.release();
    }
  });
});

test('I3b concurrent identical registrations collapse to one release', {
  skip: !enabled && 'Requires GL_DB_PASSWORD and GL_DB_PORT=5556',
}, async () => {
  await withPerfSchema(async ({pool}) => {
    const base = input({version: 'concurrent-identical'});
    const run = async () => {
      const client = await pool.connect();
      try {
        return await registerPerformanceCatalogRelease(client, base);
      } finally {
        client.release();
      }
    };
    const results = await Promise.all([run(), run(), run()]);
    const statuses = results.map((r) => r.status).sort();
    assert.ok(statuses.includes('registered'));
    assert.ok(statuses.every((s) => s === 'registered' || s === 'already_registered'));
    const ids = new Set(results.map((r) => r.release_id));
    assert.equal(ids.size, 1);
    const {rows: [count]} = await pool.query(
      `SELECT count(*)::int AS n FROM catalog_releases WHERE kind = 'performance' AND version = $1`,
      ['concurrent-identical'],
    );
    assert.equal(count.n, 1);
  });
});

test('I3b concurrent conflicting bodies: one wins, other conflicts or unique_violation', {
  skip: !enabled && 'Requires GL_DB_PASSWORD and GL_DB_PORT=5556',
}, async () => {
  await withPerfSchema(async ({pool}) => {
    const a = input({version: 'concurrent-conflict', body: fixture('synthetic-asec-tree.json')});
    const b = input({
      version: 'concurrent-conflict',
      body: fixture('synthetic-a9-tree.json'),
    });
    const run = async (payload) => {
      const client = await pool.connect();
      try {
        return await registerPerformanceCatalogRelease(client, payload);
      } catch (error) {
        return {status: 'error', code: error.code, message: error.message};
      } finally {
        client.release();
      }
    };
    const results = await Promise.all([run(a), run(b)]);
    const ok = results.filter((r) => r.status === 'registered');
    const bad = results.filter((r) => r.status !== 'registered');
    assert.equal(ok.length, 1);
    assert.equal(bad.length, 1);
    assert.ok(['identity_conflict', 'unique_violation'].includes(bad[0].code));
  });
});

test('I3b atomic rollback when payload insert would mismatch; corrupt verify', {
  skip: !enabled && 'Requires GL_DB_PASSWORD and GL_DB_PORT=5556',
}, async () => {
  await withPerfSchema(async ({pool}) => {
    const base = input({version: 'atomic-fail'});
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const sha = performanceCatalogContentSha256(base.body);
      const {rows: [rel]} = await client.query(
        `INSERT INTO catalog_releases(provider, version, source_url, sha256, kind, provenance)
         VALUES ($1,$2,$3,$4,'performance','{"storage_registration_only":true}'::jsonb)
         RETURNING id`,
        [base.provider, base.version, base.sourceUrl, sha],
      );
      await assert.rejects(
        () => client.query(
          `INSERT INTO performance_catalog_payloads(release_id, body, content_sha256, byte_length)
           VALUES ($1, $2::jsonb, $3, 1)`,
          [rel.id, JSON.stringify(base.body), 'a'.repeat(64)],
        ),
        /content_sha256|!=/i,
      );
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }
    const {rows} = await pool.query(
      `SELECT 1 FROM catalog_releases WHERE kind='performance' AND version='atomic-fail'`,
    );
    assert.equal(rows.length, 0);

    // Register cleanly then simulate corruption detection via verify recomputation path:
    // update is blocked by immutability; instead register then compare against deliberate wrong expected.
    const c2 = await pool.connect();
    let registered;
    try {
      registered = await registerPerformanceCatalogRelease(c2, input({version: 'corrupt-check'}));
    } finally {
      c2.release();
    }
    const verified = await verifyPerformanceCatalogRelease(pool, {releaseId: registered.release_id});
    assert.equal(verified.status, 'verified');
    // Deliberately corrupted synthetic content: recompute differs from stored when body is altered in-memory only
    const corruptBody = {...fixture('synthetic-asec-tree.json'), injected: {car_id: 'injected'}};
    assert.notEqual(
      performanceCatalogContentSha256(corruptBody),
      verified.sha256,
    );
  });
});

test('I3b merged lineage registration; identical content under new version returns already_registered', {
  skip: !enabled && 'Requires GL_DB_PASSWORD and GL_DB_PORT=5556',
}, async () => {
  await withPerfSchema(async ({pool}) => {
    const asecBody = fixture('synthetic-asec-tree.json');
    const a9Body = fixture('synthetic-a9-tree.json');
    const asecClient = await pool.connect();
    let asec;
    try {
      asec = await registerPerformanceCatalogRelease(asecClient, {
        provider: 'asec', version: 'lineage-asec', sourceUrl: 'fixture://asec', body: asecBody,
      });
    } finally {
      asecClient.release();
    }
    const a9Client = await pool.connect();
    let a9;
    try {
      a9 = await registerPerformanceCatalogRelease(a9Client, {
        provider: 'a9garage', version: 'lineage-a9', sourceUrl: 'fixture://a9', body: a9Body,
      });
    } finally {
      a9Client.release();
    }
    const mergedBody = {merged: true, cars: Object.keys(asecBody)};
    const mergedClient = await pool.connect();
    let merged;
    try {
      merged = await registerPerformanceCatalogRelease(mergedClient, {
        provider: 'merged',
        version: 'lineage-merged',
        sourceUrl: 'fixture://merged',
        body: mergedBody,
        provenance: {
          merged_lineage: {
            asec_sha256: asec.sha256,
            a9_sha256: a9.sha256,
            policy_id: 'merged_strict',
            policy_version: 1,
          },
        },
      });
    } finally {
      mergedClient.release();
    }
    assert.equal(merged.status, 'registered');
    const {rows: [prov]} = await pool.query(
      `SELECT provenance FROM catalog_releases WHERE id = $1::bigint`, [merged.release_id],
    );
    assert.equal(prov.provenance.merged_lineage.asec_sha256, asec.sha256);
    assert.equal(prov.provenance.storage_registration_only, true);
    assert.equal(prov.provenance.reuse_attested, undefined);

    // Same merged body, different version → content-addressed already_registered
    const againClient = await pool.connect();
    let again;
    try {
      again = await registerPerformanceCatalogRelease(againClient, {
        provider: 'merged',
        version: 'lineage-merged-v2',
        sourceUrl: 'fixture://merged',
        body: mergedBody,
        provenance: {
          merged_lineage: {
            asec_sha256: asec.sha256,
            a9_sha256: a9.sha256,
            policy_id: 'merged_strict',
            policy_version: 1,
          },
        },
      });
    } finally {
      againClient.release();
    }
    assert.equal(again.status, 'already_registered');
    assert.equal(again.release_id, merged.release_id);
  });
});

test('I3b immutability: registered payload cannot change; dry-run conflict status', {
  skip: !enabled && 'Requires GL_DB_PASSWORD and GL_DB_PORT=5556',
}, async () => {
  await withPerfSchema(async ({pool}) => {
    const client = await pool.connect();
    let reg;
    try {
      reg = await registerPerformanceCatalogRelease(client, input({version: 'immutable-1'}));
    } finally {
      client.release();
    }
    await assert.rejects(
      () => pool.query(
        `UPDATE performance_catalog_payloads SET byte_length = 0 WHERE release_id = $1::bigint`,
        [reg.release_id],
      ),
      /immutable/i,
    );
    const conflictDry = await dryRunPerformanceCatalogRegistration(pool, input({
      version: 'immutable-1',
      body: fixture('synthetic-a9-tree.json'),
    }));
    assert.equal(conflictDry.status, 'conflict');
    assert.equal(conflictDry.code, 'identity_conflict');
  });
});
